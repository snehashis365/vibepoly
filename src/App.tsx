import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Check,
  Copy,
  Home,
  Play,
  RotateCcw,
  Sparkles,
  Trophy,
  X,
} from 'lucide-react';
import { AssetsDrawer } from './components/AssetsDrawer';
import { AuctionBar } from './components/AuctionBar';
import { Board2DFallback } from './components/Board2DFallback';
import { BoardStageCanvas } from './components/BoardStageCanvas';
import { BottomDock } from './components/BottomDock';
import { BrandLogo } from './components/BrandLogo';
import { CardModal } from './components/CardModal';
import { CasinoModal } from './components/CasinoModal';
import { DeedModal } from './components/DeedModal';
import { LobbyModal } from './components/LobbyModal';
import { RosterTradeDrawer } from './components/RosterTradeDrawer';
import { TradeModal } from './components/TradeModal';
import {
  PLAYER_ACCENT_COLORS,
  RULES_PRESETS,
  TOKEN_OPTIONS,
} from './game/boardData';
import {
  BOT_NAME_POOL,
  decideBotAuctionAction,
  decideBotTradeResponse,
  decideBotTurnAction,
} from './game/bot';
import { gameReducer } from './game/reducer';
import { generateRoomSlug } from './game/rng';
import {
  calculateNetWorth,
  createInitialGameState,
  createLocalHotseatState,
  formatMoney,
  getActivePlayer,
  getDebtResolutionSuggestions,
  getSpaceTradeValue,
  summarizeTradeValue,
  type LocalSeatConfig,
} from './game/rules';
import type {
  BotDifficulty,
  CameraPreset,
  GameAction,
  GameEvent,
  GameState,
  GraphicsTier,
  HouseRules,
  LocalProfile,
  TradeOffer,
} from './game/types';
import { soundEngine } from './services/audio';
import {
  P2PRoomClient,
  type P2PConnectionStatus,
} from './services/p2p';
import {
  exportGameJson,
  getRoomIdFromHash,
  loadGraphicsTier,
  loadLocalProfile,
  parseImportedGameJson,
  saveGameSnapshot,
  saveGraphicsTier,
  saveLocalProfile,
  setRoomHash,
} from './services/profile';

const DEFAULT_NAMES = ['Alex', 'Sam', 'Maya', 'Jordan'];

function playEventSounds(events: GameEvent[]) {
  let hops = 0;
  for (const ev of events) {
    switch (ev.type) {
      case 'DICE_ROLLED':
        soundEngine.playDiceRoll();
        break;
      case 'TOKEN_MOVED':
        if (!ev.instant && ev.path.length > 0) {
          const steps = Math.min(ev.path.length, 6);
          for (let i = 0; i < steps; i++) {
            window.setTimeout(() => soundEngine.playHop(hops++), 1100 + i * 130);
          }
        }
        break;
      case 'SPACE_BOUGHT':
        soundEngine.playBuy();
        break;
      case 'UPGRADE_BUILT':
        soundEngine.playBuild();
        break;
      case 'UPGRADE_SOLD':
      case 'CASHBACK_WON':
      case 'PAYDAY_COLLECTED':
        soundEngine.playCash(true);
        break;
      case 'CASH_CHANGE':
        soundEngine.playCash(ev.delta >= 0);
        break;
      case 'CASINO_RESOLVED':
        soundEngine.playCash(ev.won);
        break;
      case 'CARD_DRAWN':
        soundEngine.playCard();
        break;
      case 'PLAYER_AUDITED':
        soundEngine.playAudit();
        break;
      case 'TURN_CHANGED':
        soundEngine.playTurnAlert();
        break;
      case 'VICTORY':
        soundEngine.playVictory();
        break;
      default:
        break;
    }
  }
}

function buildInitialState(profile: LocalProfile, initialSlug: string, autoStart: boolean): GameState {
  if (autoStart) {
    const names = [profile.name || DEFAULT_NAMES[0], ...DEFAULT_NAMES.slice(1)];
    const local = createLocalHotseatState(names, RULES_PRESETS.classic, Date.now() & 0xfffffff);
    if (local.players[0]) {
      local.players[0] = {
        ...local.players[0],
        accentColor: profile.accentColor,
        tokenShape: profile.tokenShape,
        avatarDataUrl: profile.avatarDataUrl,
      };
    }
    return local;
  }
  return createInitialGameState(initialSlug, 'p2p', RULES_PRESETS.classic);
}

export default function App() {
  const initialProfile = useMemo(() => loadLocalProfile(), []);
  const initialHashRoom = useMemo(() => getRoomIdFromHash(), []);
  const initialRoomSlug = useMemo(() => initialHashRoom ?? generateRoomSlug(), [initialHashRoom]);
  const isAutoStart = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('autostart') === '1';
  }, []);

  const [profile, setProfile] = useState<LocalProfile>(initialProfile);
  const [roomSlug, setRoomSlug] = useState<string>(initialRoomSlug);
  const [inP2PRoom, setInP2PRoom] = useState(false);
  const [p2pStatus, setP2pStatus] = useState<P2PConnectionStatus>('idle');
  const [p2pPeerCount, setP2pPeerCount] = useState(0);
  const [gameState, setGameState] = useState<GameState>(() =>
    buildInitialState(initialProfile, initialRoomSlug, isAutoStart)
  );
  const [eventBatch, setEventBatch] = useState<{ events: GameEvent[]; version: number }>({
    events: [],
    version: 0,
  });

  const [graphicsTier, setGraphicsTier] = useState<GraphicsTier>(() => loadGraphicsTier());
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('overview');
  const [cameraTrigger, setCameraTrigger] = useState(0);
  const [view2D, setView2D] = useState(false);
  const [webglLost, setWebglLost] = useState(false);
  const [muted, setMuted] = useState(false);
  const [hudHidden, setHudHidden] = useState(false);

  const [assetsOpen, setAssetsOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1200 : false
  );
  const [rosterOpen, setRosterOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1200 : false
  );

  const [selectedSpaceIndex, setSelectedSpaceIndex] = useState<number | null>(null);
  const [tradeTarget, setTradeTarget] = useState<{
    toPlayerId: string;
    initialOffer?: TradeOffer | null;
  } | null>(null);
  const [diceStatusLabel, setDiceStatusLabel] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [timerTick, setTimerTick] = useState(() => Date.now());

  const stateRef = useRef<GameState>(gameState);
  stateRef.current = gameState;

  const profileRef = useRef<LocalProfile>(profile);
  profileRef.current = profile;

  const p2pRef = useRef<P2PRoomClient | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const lastRollWarnRef = useRef<number | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2800);
  }, []);

  const applyAction = useCallback(
    (action: GameAction, broadcast = true) => {
      const res = gameReducer(stateRef.current, action);
      if (res.error) {
        if (broadcast) showToast(res.error);
        return false;
      }
      stateRef.current = res.state;
      setGameState(res.state);
      if (res.events.length > 0) {
        playEventSounds(res.events);
        setEventBatch((prev) => ({ events: res.events, version: prev.version + 1 }));
      }
      if (res.state.phase !== 'lobby') {
        saveGameSnapshot(res.state);
      }
      if (broadcast && res.state.mode === 'p2p' && p2pRef.current) {
        p2pRef.current.broadcastAction(action);
      }
      return true;
    },
    [showToast]
  );

  // Mirror phase to document.body.dataset.state
  useEffect(() => {
    document.body.dataset.state =
      gameState.phase === 'lobby'
        ? 'title'
        : gameState.phase === 'game_over'
          ? 'gameover'
          : 'playing';
  }, [gameState.phase]);

  const activePlayer = getActivePlayer(gameState);
  const isHostClient =
    gameState.mode === 'local' ||
    !!gameState.players.find((p) => p.id === profile.id)?.isHost;
  const actingPlayerId =
    gameState.mode === 'local' ? (activePlayer?.id ?? null) : profile.id;
  const isMyTurn =
    gameState.phase !== 'lobby' &&
    gameState.phase !== 'game_over' &&
    !!activePlayer &&
    !activePlayer.isBot &&
    (gameState.mode === 'local' || activePlayer.id === profile.id);

  // Bot automation driver (active bot turns, auctions, and trade responses; host-driven in P2P)
  useEffect(() => {
    if (
      gameState.phase === 'lobby' ||
      gameState.phase === 'game_over' ||
      !isHostClient
    ) {
      return;
    }

    // 1. Check incoming trades targeted at bots
    const botTrade = gameState.pendingTrades.find(
      (t) => t.status === 'pending' && gameState.players.some((p) => p.id === t.toPlayerId && p.isBot && !p.bankrupt)
    );
    if (botTrade) {
      const tId = window.setTimeout(() => {
        const decision = decideBotTradeResponse(stateRef.current, botTrade, Date.now());
        if (decision) applyAction(decision, stateRef.current.mode === 'p2p');
      }, 950);
      return () => window.clearTimeout(tId);
    }

    // 2. Check active auctions with eligible bots
    if (gameState.phase === 'auction' && gameState.activeAuction) {
      const auctionAction = decideBotAuctionAction(gameState, Date.now());
      if (auctionAction) {
        const tId = window.setTimeout(() => {
          const fresh = decideBotAuctionAction(stateRef.current, Date.now());
          if (fresh) applyAction(fresh, stateRef.current.mode === 'p2p');
        }, 700);
        return () => window.clearTimeout(tId);
      }
      return;
    }

    // 3. Drive active bot turn
    const ap = getActivePlayer(gameState);
    if (!ap?.isBot || ap.bankrupt) return;

    const delayMs = gameState.activeCard
      ? 1400
      : gameState.phase === 'rolling'
        ? 950
        : 1950;

    const tId = window.setTimeout(() => {
      const cur = stateRef.current;
      const curAp = getActivePlayer(cur);
      if (!curAp?.isBot || curAp.bankrupt) return;
      const next = decideBotTurnAction(cur, Date.now());
      if (next === 'ROLL') {
        const bytes = new Uint32Array(3);
        globalThis.crypto.getRandomValues(bytes);
        const die1 = (bytes[0] % 6) + 1;
        const die2 = (bytes[1] % 6) + 1;
        const animSeed = bytes[2] & 0xfffffff;
        applyAction(
          { type: 'ROLL_RESULT', playerId: curAp.id, die1, die2, animSeed, now: Date.now() },
          cur.mode === 'p2p'
        );
      } else if (next) {
        applyAction(next, cur.mode === 'p2p');
      }
    }, delayMs);

    return () => window.clearTimeout(tId);
  }, [gameState, isHostClient, applyAction]);

  // Tab title notification for P2P turn changes
  useEffect(() => {
    if (gameState.mode === 'p2p' && isMyTurn) {
      document.title = '[YOUR TURN] VibePoly 3D';
    } else {
      document.title = 'VibePoly 3D';
    }
  }, [gameState.mode, isMyTurn]);

  // Turn timer tick & automatic timeout
  useEffect(() => {
    if (
      gameState.phase === 'lobby' ||
      gameState.phase === 'game_over' ||
      !gameState.turnDeadline
    ) {
      return;
    }
    const id = window.setInterval(() => {
      const now = Date.now();
      setTimerTick(now);
      const deadline = stateRef.current.turnDeadline;
      if (!deadline) return;
      const secsLeft = Math.ceil((deadline - now) / 1000);
      if (secsLeft <= 5 && secsLeft > 0 && lastRollWarnRef.current !== secsLeft) {
        lastRollWarnRef.current = secsLeft;
        soundEngine.playTick();
      }
      if (now >= deadline) {
        const cur = stateRef.current;
        const ap = getActivePlayer(cur);
        const canFire =
          cur.mode === 'local' ||
          ap?.id === profileRef.current.id ||
          cur.players.find((p) => p.id === profileRef.current.id)?.isHost;
        if (canFire) {
          applyAction({ type: 'TURN_TIMEOUT', now }, true);
        }
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [gameState.phase, gameState.turnDeadline, applyAction]);

  // Keyboard shortcuts: H hides/shows HUD, Escape closes overlays
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (e.key === 'Escape') {
        if (selectedSpaceIndex !== null) setSelectedSpaceIndex(null);
        else if (tradeTarget) setTradeTarget(null);
        return;
      }
      if (!typing && gameState.phase !== 'lobby' && (e.key === 'h' || e.key === 'H')) {
        setHudHidden((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [gameState.phase, selectedSpaceIndex, tradeTarget]);

  // Cleanup P2P room on unmount
  useEffect(() => {
    return () => {
      void p2pRef.current?.leave();
      p2pRef.current = null;
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const debtHighlightIndices = useMemo(() => {
    if (gameState.phase !== 'debt' || !gameState.debt || !actingPlayerId) return [];
    if (gameState.debt.debtorId !== actingPlayerId) return [];
    const help = getDebtResolutionSuggestions(gameState, actingPlayerId);
    return [...new Set([...help.sellable, ...help.mortgageable])];
  }, [gameState, actingPlayerId]);

  const incomingTrades = useMemo(() => {
    if (gameState.phase === 'lobby' || gameState.phase === 'game_over' || !actingPlayerId) {
      return [];
    }
    return gameState.pendingTrades.filter(
      (t) => t.status === 'pending' && t.toPlayerId === actingPlayerId
    );
  }, [gameState.phase, gameState.pendingTrades, actingPlayerId]);

  const reconcileOwnProfileFromState = useCallback((state: GameState) => {
    const me = state.players.find((p) => p.id === profileRef.current.id);
    if (!me) return;
    const cur = profileRef.current;
    if (
      me.name !== cur.name ||
      me.accentColor !== cur.accentColor ||
      me.tokenShape !== cur.tokenShape
    ) {
      const updated: LocalProfile = {
        ...cur,
        name: me.name,
        accentColor: me.accentColor,
        tokenShape: me.tokenShape,
      };
      profileRef.current = updated;
      setProfile(updated);
      saveLocalProfile(updated);
      p2pRef.current?.updateProfile(updated);
      showToast('Some choices were already taken — assigned free ones.');
    }
  }, [showToast]);

  const handleUpdateProfile = useCallback(
    (next: LocalProfile) => {
      if (inP2PRoom && stateRef.current.phase === 'lobby') {
        const ok = applyAction(
          {
            type: 'UPDATE_PROFILE',
            playerId: next.id,
            name: next.name,
            accentColor: next.accentColor,
            tokenShape: next.tokenShape,
            avatarDataUrl: next.avatarDataUrl,
          },
          true
        );
        if (!ok) return false;
      }
      profileRef.current = next;
      setProfile(next);
      saveLocalProfile(next);
      p2pRef.current?.updateProfile(next);
      return true;
    },
    [inP2PRoom, applyAction]
  );

  const handleLeaveP2P = useCallback(async () => {
    if (p2pRef.current) {
      applyAction({ type: 'LEAVE_LOBBY', playerId: profileRef.current.id }, true);
      await p2pRef.current.leave();
      p2pRef.current = null;
    }
    setInP2PRoom(false);
    setP2pStatus('idle');
    setP2pPeerCount(0);
    setDiceStatusLabel(null);
    const freshSlug = generateRoomSlug();
    setRoomSlug(freshSlug);
    const fresh = createInitialGameState(freshSlug, 'p2p', RULES_PRESETS.classic);
    stateRef.current = fresh;
    setGameState(fresh);
  }, [applyAction]);

  const handleJoinP2P = useCallback(
    async (slugRaw: string) => {
      const slug = slugRaw.trim() || generateRoomSlug();
      setRoomSlug(slug);
      setRoomHash(slug);

      if (p2pRef.current) {
        await p2pRef.current.leave();
        p2pRef.current = null;
      }

      const freshLobby = createInitialGameState(slug, 'p2p', RULES_PRESETS.classic);
      stateRef.current = freshLobby;
      setGameState(freshLobby);
      setInP2PRoom(true);

      const client = new P2PRoomClient(slug, profileRef.current, {
        onAction: (action) => {
          const prevCount = stateRef.current.players.length;
          const ok = applyAction(action, false);
          if (ok && stateRef.current.phase === 'lobby') {
            reconcileOwnProfileFromState(stateRef.current);
            if (action.type === 'JOIN_LOBBY' && stateRef.current.players.length > prevCount) {
              showToast(`${action.player.name} joined the lobby.`);
            }
          }
        },
        onSyncState: (synced) => {
          const prevCount = stateRef.current.players.length;
          stateRef.current = synced;
          setGameState(synced);
          reconcileOwnProfileFromState(synced);
          if (synced.phase !== 'lobby') {
            saveGameSnapshot(synced);
            showToast(`Synced live match (v${synced.stateVersion}).`);
          } else if (synced.players.length > prevCount) {
            showToast(`Lobby synced — ${synced.players.length} players in room.`);
          }
        },
        onGetCurrentState: () => stateRef.current,
        onPeerJoin: () => {
          showToast('Connected to a peer in the room.');
        },
        onPeerLeave: (peerId) => {
          const loser = stateRef.current.players.find((p) => p.peerId === peerId);
          if (loser) {
            if (stateRef.current.phase === 'lobby') {
              applyAction({ type: 'LEAVE_LOBBY', playerId: loser.id }, false);
              showToast(`${loser.name} left the lobby.`);
            } else {
              applyAction(
                {
                  type: 'SET_PEER_STATUS',
                  playerId: loser.id,
                  status: 'reconnecting',
                  peerId,
                },
                false
              );
            }
          }
        },
        onStatusChange: (status, count) => {
          setP2pStatus(status);
          setP2pPeerCount(count);
        },
        onDicePhase: (label) => setDiceStatusLabel(label),
        onError: (msg) => showToast(`P2P: ${msg}`),
      });

      p2pRef.current = client;

      // Join ourselves as initial player/host right away so Lobby populates immediately
      applyAction(
        {
          type: 'JOIN_LOBBY',
          player: {
            id: profileRef.current.id,
            peerId: null,
            name: profileRef.current.name || 'Player',
            accentColor: profileRef.current.accentColor,
            tokenShape: profileRef.current.tokenShape,
            avatarDataUrl: profileRef.current.avatarDataUrl,
            isHost: true,
            connectionStatus: 'connected',
          },
        },
        false
      );

      try {
        await client.connect();
        client.requestMajoritySync();
      } catch {
        showToast('Could not reach WebRTC relay. You can still play Local Pass-and-Play.');
      }
    },
    [applyAction, showToast]
  );

  const handleAddBotP2P = useCallback(
    (difficulty: BotDifficulty) => {
      const cur = stateRef.current;
      if (cur.players.length >= cur.houseRules.maxPlayers) {
        showToast('Room is already full.');
        return;
      }
      const existingCount = cur.players.filter((p) => p.isBot).length;
      const usedColors = new Set(cur.players.map((p) => p.accentColor));
      const color =
        PLAYER_ACCENT_COLORS.find((c) => !usedColors.has(c)) ??
        PLAYER_ACCENT_COLORS[cur.players.length % PLAYER_ACCENT_COLORS.length];
      const usedTokens = new Set(cur.players.map((p) => p.tokenShape));
      const tokenShape =
        TOKEN_OPTIONS.find((t) => !usedTokens.has(t.id))?.id ??
        TOKEN_OPTIONS[cur.players.length % TOKEN_OPTIONS.length].id;
      const name = BOT_NAME_POOL[existingCount % BOT_NAME_POOL.length];
      applyAction(
        {
          type: 'JOIN_LOBBY',
          player: {
            id: `bot-${Date.now()}-${existingCount}`,
            peerId: null,
            name,
            accentColor: color,
            tokenShape,
            avatarDataUrl: null,
            isHost: false,
            isBot: true,
            botDifficulty: difficulty,
            connectionStatus: 'connected',
          },
        },
        true
      );
    },
    [applyAction, showToast]
  );

  const handleRemovePlayerP2P = useCallback(
    (playerId: string) => {
      applyAction({ type: 'LEAVE_LOBBY', playerId }, true);
    },
    [applyAction]
  );

  const handleStartLocal = useCallback(
    (seats: LocalSeatConfig[], rules: HouseRules) => {
      const local = createLocalHotseatState(seats, rules, Date.now() & 0xfffffff);
      if (local.players[0]) {
        local.players[0] = {
          ...local.players[0],
          accentColor: profileRef.current.accentColor,
          tokenShape: profileRef.current.tokenShape,
          avatarDataUrl: profileRef.current.avatarDataUrl,
        };
      }
      stateRef.current = local;
      setGameState(local);
      setEventBatch((prev) => ({ events: [], version: prev.version + 1 }));
      saveGameSnapshot(local);
      setSelectedSpaceIndex(null);
      setTradeTarget(null);
      setHudHidden(false);
    },
    []
  );

  const handleRoll = useCallback(() => {
    const cur = stateRef.current;
    const ap = getActivePlayer(cur);
    if (!ap) return;

    if (cur.mode === 'p2p' && p2pRef.current) {
      void p2pRef.current.startCommitRevealRoll(ap.id);
      return;
    }

    // Local cryptographic CSPRNG dice roll
    const bytes = new Uint32Array(3);
    globalThis.crypto.getRandomValues(bytes);
    const die1 = (bytes[0] % 6) + 1;
    const die2 = (bytes[1] % 6) + 1;
    const animSeed = bytes[2] & 0xfffffff;
    applyAction(
      { type: 'ROLL_RESULT', playerId: ap.id, die1, die2, animSeed, now: Date.now() },
      false
    );
  }, [applyAction]);

  const handleEndTurnOrRollAgain = useCallback(() => {
    const cur = stateRef.current;
    const ap = getActivePlayer(cur);
    if (!ap) return;
    const shouldRollImmediately =
      cur.phase === 'action' &&
      cur.pendingBuySpaceIndex === null &&
      cur.canRollAgain &&
      !ap.inTaxAudit &&
      !ap.bankrupt;

    applyAction({ type: 'END_TURN', playerId: ap.id, now: Date.now() }, true);

    if (shouldRollImmediately) {
      if (cur.mode === 'p2p') {
        window.setTimeout(() => {
          const next = stateRef.current;
          if (next.phase === 'rolling' && !getActivePlayer(next)?.inTaxAudit) {
            handleRoll();
          }
        }, 80);
      } else if (
        stateRef.current.phase === 'rolling' &&
        !getActivePlayer(stateRef.current)?.inTaxAudit
      ) {
        handleRoll();
      }
    }
  }, [applyAction, handleRoll]);

  const handleGraphicsTierChange = useCallback((tier: GraphicsTier) => {
    setGraphicsTier(tier);
    saveGraphicsTier(tier);
  }, []);

  const handleToggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      soundEngine.setMuted(next);
      return next;
    });
  }, []);

  const handleCameraPreset = useCallback((preset: CameraPreset) => {
    setCameraPreset(preset);
    setCameraTrigger((prev) => prev + 1);
  }, []);

  const handleImportJson = useCallback(
    async (file: File) => {
      try {
        const imported = await parseImportedGameJson(file);
        stateRef.current = imported;
        setGameState(imported);
        saveGameSnapshot(imported);
        setInP2PRoom(false);
        setSelectedSpaceIndex(null);
        setTradeTarget(null);
        showToast('Save loaded.');
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to load save.');
      }
    },
    [showToast]
  );

  const handleCopyInvite = useCallback(() => {
    const url = `${window.location.origin}${window.location.pathname}#room=${encodeURIComponent(roomSlug)}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedInvite(true);
    window.setTimeout(() => setCopiedInvite(false), 1800);
  }, [roomSlug]);

  const handleReturnToLobby = useCallback(async () => {
    if (p2pRef.current) {
      await p2pRef.current.leave();
      p2pRef.current = null;
    }
    setInP2PRoom(false);
    setSelectedSpaceIndex(null);
    setTradeTarget(null);
    setDiceStatusLabel(null);
    const nextSlug = generateRoomSlug();
    setRoomSlug(nextSlug);
    const fresh = createInitialGameState(nextSlug, 'p2p', gameState.houseRules);
    stateRef.current = fresh;
    setGameState(fresh);
  }, [gameState.houseRules]);

  const handlePlayAgain = useCallback(() => {
    if (gameState.mode === 'local') {
      const seats: LocalSeatConfig[] = gameState.players.map((p) => ({
        name: p.name,
        isBot: p.isBot,
        botDifficulty: p.botDifficulty,
      }));
      handleStartLocal(seats, gameState.houseRules);
    } else if (actingPlayerId) {
      applyAction(
        {
          type: 'START_GAME',
          playerId: actingPlayerId,
          seed: Date.now() & 0xfffffff,
          now: Date.now(),
        },
        true
      );
    }
  }, [gameState, actingPlayerId, handleStartLocal, applyAction]);

  const handleAuctionExpire = useCallback(() => {
    if (!stateRef.current.activeAuction) return;
    applyAction({ type: 'RESOLVE_AUCTION', now: Date.now() }, stateRef.current.mode === 'p2p');
  }, [applyAction]);

  const handleCounterTrade = useCallback((trade: TradeOffer) => {
    setTradeTarget({
      toPlayerId: trade.fromPlayerId,
      initialOffer: {
        ...trade,
        fromPlayerId: trade.toPlayerId,
        toPlayerId: trade.fromPlayerId,
        offerCash: trade.requestCash,
        offerSpaces: trade.requestSpaces,
        offerWaivers: trade.requestWaivers,
        requestCash: trade.offerCash,
        requestSpaces: trade.offerSpaces,
        requestWaivers: trade.offerWaivers,
      },
    });
  }, []);

  const show3D = !view2D && !webglLost;
  const secondsLeft = gameState.turnDeadline
    ? Math.max(0, Math.ceil((gameState.turnDeadline - timerTick) / 1000))
    : null;

  const standings = useMemo(() => {
    if (gameState.phase !== 'game_over') return [];
    return [...gameState.players]
      .map((p) => ({ player: p, netWorth: calculateNetWorth(gameState, p.id) }))
      .sort((a, b) => {
        if (a.player.bankrupt !== b.player.bankrupt) return a.player.bankrupt ? 1 : -1;
        return b.netWorth - a.netWorth;
      });
  }, [gameState]);

  const winner = gameState.winnerId
    ? gameState.players.find((p) => p.id === gameState.winnerId)
    : standings[0]?.player;

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#16191F] text-[#F2F4F7] select-none">
      {/* Live 3D Stage or 2D Fallback */}
      {show3D ? (
        <BoardStageCanvas
          gameState={gameState}
          events={eventBatch.events}
          eventVersion={eventBatch.version}
          debtHighlightIndices={debtHighlightIndices}
          graphicsTier={graphicsTier}
          cameraPreset={cameraPreset}
          cameraTrigger={cameraTrigger}
          titleOrbit={gameState.phase === 'lobby'}
          onSelectSpace={(idx) => setSelectedSpaceIndex(idx)}
          onWebGLContextLost={() => {
            setWebglLost(true);
            showToast('3D graphics context paused — switched to 2D view.');
          }}
        />
      ) : (
        <Board2DFallback
          state={gameState}
          debtHighlightIndices={debtHighlightIndices}
          onSelectSpace={(idx) => setSelectedSpaceIndex(idx)}
        />
      )}

      {/* Lobby Overlay */}
      {gameState.phase === 'lobby' && (
        <LobbyModal
          profile={profile}
          roomState={gameState}
          inP2PRoom={inP2PRoom}
          p2pStatus={p2pStatus}
          p2pPeerCount={p2pPeerCount}
          invitedSlug={initialHashRoom}
          roomSlug={roomSlug}
          onUpdateProfile={handleUpdateProfile}
          onCreateOrJoinP2P={(slug) => void handleJoinP2P(slug)}
          onLeaveP2P={() => void handleLeaveP2P()}
          onAddBotP2P={handleAddBotP2P}
          onRemovePlayerP2P={handleRemovePlayerP2P}
          onStartLocal={handleStartLocal}
          onUpdateRules={(rules) =>
            applyAction(
              { type: 'UPDATE_HOUSE_RULES', playerId: profile.id, rules },
              true
            )
          }
          onStartP2P={() =>
            applyAction(
              {
                type: 'START_GAME',
                playerId: profile.id,
                seed: Date.now() & 0xfffffff,
                now: Date.now(),
              },
              true
            )
          }
          onImportJson={(file) => void handleImportJson(file)}
        />
      )}

      {/* Active Match HUD */}
      {gameState.phase !== 'lobby' && (
        <>
          {/* Slim Top Status Strip */}
          {!hudHidden && (
            <header className="fixed top-2.5 left-1/2 -translate-x-1/2 z-20 max-w-[96vw] flex items-center gap-3 px-3.5 py-1.5 rounded-xl bg-[#151920]/94 border border-[#2D333D] shadow-lg text-xs pointer-events-auto">
              <span className="font-display font-extrabold tracking-tight text-sm whitespace-nowrap">
                VibePoly <span className="text-[#D4A14A]">3D</span>
              </span>

              <span className="h-3.5 w-px bg-[#2D333D]" />

              <span className="font-mono text-[#9DA5B4] tabular-nums whitespace-nowrap">
                Turn {gameState.turnNumber}
              </span>

              {activePlayer && (
                <div className="flex items-center gap-1.5 whitespace-nowrap">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: activePlayer.accentColor }}
                  />
                  <span className="font-semibold text-[#F2F4F7]">{activePlayer.name}</span>
                </div>
              )}

              {gameState.houseRules.cashbackJackpot && (
                <span className="hidden sm:inline font-mono tabular-nums text-[#86EFAC] whitespace-nowrap">
                  Casino Pot {formatMoney(gameState.cashbackPot)}
                </span>
              )}

              {secondsLeft !== null && (
                <span
                  className={`font-mono font-bold tabular-nums px-1.5 py-0.5 rounded whitespace-nowrap ${
                    secondsLeft <= 10
                      ? 'bg-[#7F1D1D] text-[#FEE2E2]'
                      : 'bg-[#212630] text-[#D4A14A]'
                  }`}
                >
                  {secondsLeft}s
                </span>
              )}

              {gameState.mode === 'p2p' && (
                <button
                  type="button"
                  onClick={handleCopyInvite}
                  className="hidden sm:flex items-center gap-1 px-2 py-1 rounded-md bg-[#212630] text-[#CBD5E1] hover:text-[#F2F4F7] cursor-pointer whitespace-nowrap"
                >
                  {copiedInvite ? (
                    <Check className="w-3 h-3 text-[#10B981]" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  <span>{copiedInvite ? 'Copied' : 'Invite'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => void handleReturnToLobby()}
                title="Return to Lobby"
                aria-label="Return to Lobby"
                className="p-1 rounded-md text-[#9DA5B4] hover:text-[#F2F4F7] hover:bg-[#212630] cursor-pointer"
              >
                <Home className="w-3.5 h-3.5" />
              </button>
            </header>
          )}

          {/* Sidebars */}
          {!hudHidden && (
            <>
              <AssetsDrawer
                state={gameState}
                playerId={actingPlayerId}
                open={assetsOpen}
                onToggleOpen={() => setAssetsOpen((o) => !o)}
                onSelectSpace={(idx) => setSelectedSpaceIndex(idx)}
                onBuild={(idx) =>
                  actingPlayerId &&
                  applyAction(
                    { type: 'BUILD_UPGRADE', playerId: actingPlayerId, spaceIndex: idx },
                    true
                  )
                }
                onSell={(idx) =>
                  actingPlayerId &&
                  applyAction(
                    { type: 'SELL_UPGRADE', playerId: actingPlayerId, spaceIndex: idx },
                    true
                  )
                }
                onMortgage={(idx) =>
                  actingPlayerId &&
                  applyAction(
                    { type: 'MORTGAGE_PROPERTY', playerId: actingPlayerId, spaceIndex: idx },
                    true
                  )
                }
                onUnmortgage={(idx) =>
                  actingPlayerId &&
                  applyAction(
                    { type: 'UNMORTGAGE_PROPERTY', playerId: actingPlayerId, spaceIndex: idx },
                    true
                  )
                }
              />

              <RosterTradeDrawer
                state={gameState}
                selfPlayerId={profile.id}
                open={rosterOpen}
                onToggleOpen={() => setRosterOpen((o) => !o)}
                onOpenTrade={(opponentId) => setTradeTarget({ toPlayerId: opponentId })}
              />
            </>
          )}

          {/* Incoming Trade Response Prompt with Live Value Comparison */}
          {!hudHidden && incomingTrades.length > 0 && (
            <div className="fixed top-14 left-1/2 -translate-x-1/2 z-30 w-[min(520px,94vw)] rounded-xl bg-[#151920]/96 border border-[#3B82F6]/70 shadow-2xl p-4 text-xs space-y-2.5 pointer-events-auto">
              {incomingTrades.slice(0, 1).map((trade) => {
                const sender = gameState.players.find((p) => p.id === trade.fromPlayerId);
                const summary = summarizeTradeValue(gameState, trade, 'recipient');
                const totalCombined = summary.offerTotal + summary.requestTotal;
                const receiveShare =
                  totalCombined > 0 ? Math.round((summary.offerTotal / totalCombined) * 100) : 50;
                return (
                  <div key={trade.id} className="space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 font-display font-bold text-sm text-[#93C5FD]">
                        <ArrowLeftRight className="w-3.5 h-3.5" />
                        <span>Trade offer from {sender?.name ?? 'Player'}</span>
                      </span>
                      <span
                        className={`font-mono text-[11px] font-bold tabular-nums ${
                          summary.netForRecipient > 3000
                            ? 'text-[#86EFAC]'
                            : summary.netForRecipient < -3000
                              ? 'text-[#FCA5A5]'
                              : 'text-[#D4A14A]'
                        }`}
                      >
                        {summary.fairnessLabel} ({summary.netForRecipient >= 0 ? '+' : ''}
                        {formatMoney(summary.netForRecipient)})
                      </span>
                    </div>

                    <div className="h-1.5 rounded-full bg-[#2A3140] overflow-hidden flex">
                      <div
                        className="h-full bg-[#10B981]/85"
                        style={{ width: `${receiveShare}%` }}
                      />
                      <div
                        className="h-full bg-[#EF4444]/85"
                        style={{ width: `${100 - receiveShare}%` }}
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 text-[11px] text-[#CBD5E1]">
                      <div className="bg-[#1C212B] rounded-lg p-2.5 border border-[#2D333D] space-y-1">
                        <div className="flex items-center justify-between text-[10px] uppercase text-[#9DA5B4]">
                          <span>You Receive</span>
                          <strong className="font-mono text-[#86EFAC] tabular-nums">
                            {formatMoney(summary.offerTotal)}
                          </strong>
                        </div>
                        {trade.offerCash > 0 && (
                          <div className="font-mono text-[#86EFAC] tabular-nums">
                            Cash: {formatMoney(trade.offerCash)}
                          </div>
                        )}
                        {trade.offerSpaces.map((idx) => {
                          const sp = gameState.spaces[idx];
                          return sp ? (
                            <div key={idx} className="flex items-center gap-1.5">
                              <BrandLogo spaceIndex={idx} size={18} />
                              <span className="truncate flex-1">{sp.name}</span>
                              <span className="font-mono text-[10px] text-[#9DA5B4] tabular-nums">
                                {formatMoney(getSpaceTradeValue(sp))}
                              </span>
                            </div>
                          ) : null;
                        })}
                        {trade.offerWaivers > 0 && (
                          <div>{trade.offerWaivers}× Jail Pass ({formatMoney(5000)} est.)</div>
                        )}
                      </div>
                      <div className="bg-[#1C212B] rounded-lg p-2.5 border border-[#2D333D] space-y-1">
                        <div className="flex items-center justify-between text-[10px] uppercase text-[#9DA5B4]">
                          <span>You Give</span>
                          <strong className="font-mono text-[#FCA5A5] tabular-nums">
                            {formatMoney(summary.requestTotal)}
                          </strong>
                        </div>
                        {trade.requestCash > 0 && (
                          <div className="font-mono text-[#FCA5A5] tabular-nums">
                            Cash: {formatMoney(trade.requestCash)}
                          </div>
                        )}
                        {trade.requestSpaces.map((idx) => {
                          const sp = gameState.spaces[idx];
                          return sp ? (
                            <div key={idx} className="flex items-center gap-1.5">
                              <BrandLogo spaceIndex={idx} size={18} />
                              <span className="truncate flex-1">{sp.name}</span>
                              <span className="font-mono text-[10px] text-[#9DA5B4] tabular-nums">
                                {formatMoney(getSpaceTradeValue(sp))}
                              </span>
                            </div>
                          ) : null;
                        })}
                        {trade.requestWaivers > 0 && (
                          <div>{trade.requestWaivers}× Jail Pass ({formatMoney(5000)} est.)</div>
                        )}
                      </div>
                    </div>

                    {(summary.completesForRecipient.length > 0 || summary.completesForSender.length > 0) && (
                      <div className="flex flex-wrap gap-1.5 text-[10px]">
                        {summary.completesForRecipient.map((g) => (
                          <span
                            key={`rec-${g}`}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#14532D]/60 border border-[#22C55E]/40 text-[#86EFAC]"
                          >
                            <Sparkles className="w-2.5 h-2.5" />
                            Completes {g} for you
                          </span>
                        ))}
                        {summary.completesForSender.map((g) => (
                          <span
                            key={`snd-${g}`}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#78350F]/55 border border-[#F59E0B]/40 text-[#FDE68A]"
                          >
                            <Sparkles className="w-2.5 h-2.5" />
                            Completes {g} for {sender?.name ?? 'them'}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          applyAction(
                            {
                              type: 'RESPOND_TRADE',
                              playerId: trade.toPlayerId,
                              tradeId: trade.id,
                              decision: 'decline',
                              now: Date.now(),
                            },
                            true
                          );
                          handleCounterTrade(trade);
                        }}
                        className="px-3 py-1.5 rounded-md bg-[#262C37] text-[#CBD5E1] hover:text-[#F2F4F7] font-semibold cursor-pointer"
                      >
                        Counter
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          applyAction(
                            {
                              type: 'RESPOND_TRADE',
                              playerId: trade.toPlayerId,
                              tradeId: trade.id,
                              decision: 'decline',
                              now: Date.now(),
                            },
                            true
                          )
                        }
                        className="flex items-center gap-1 px-3 py-1.5 rounded-md bg-[#7F1D1D] text-[#FEE2E2] hover:bg-[#991B1B] font-semibold cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                        <span>Decline</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          applyAction(
                            {
                              type: 'RESPOND_TRADE',
                              playerId: trade.toPlayerId,
                              tradeId: trade.id,
                              decision: 'accept',
                              now: Date.now(),
                            },
                            true
                          )
                        }
                        className="flex items-center gap-1 px-3 py-1.5 rounded-md bg-[#2E8555] text-white hover:bg-[#256D46] font-semibold cursor-pointer"
                      >
                        <Check className="w-3 h-3" />
                        <span>Accept</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Auction Overlay Bar */}
          {gameState.phase === 'auction' && gameState.activeAuction && actingPlayerId && (
            <AuctionBar
              state={gameState}
              actingPlayerId={actingPlayerId}
              onBid={(bidderId, amount) =>
                applyAction(
                  { type: 'PLACE_BID', playerId: bidderId, amount, now: Date.now() },
                  true
                )
              }
              onPass={(bidderId) =>
                applyAction(
                  { type: 'PASS_AUCTION', playerId: bidderId, now: Date.now() },
                  true
                )
              }
              onExpire={handleAuctionExpire}
            />
          )}

          {/* Bottom Dock */}
          <BottomDock
            state={gameState}
            isMyTurn={isMyTurn}
            diceStatusLabel={diceStatusLabel}
            graphicsTier={graphicsTier}
            cameraPreset={cameraPreset}
            view2D={!show3D}
            muted={muted}
            hudHidden={hudHidden}
            onRoll={handleRoll}
            onBuy={() =>
              actingPlayerId &&
              applyAction(
                { type: 'BUY_PROPERTY', playerId: actingPlayerId, now: Date.now() },
                true
              )
            }
            onDecline={() =>
              actingPlayerId &&
              applyAction(
                { type: 'DECLINE_PROPERTY', playerId: actingPlayerId, now: Date.now() },
                true
              )
            }
            onPayAuditFine={() =>
              actingPlayerId &&
              applyAction(
                { type: 'PAY_AUDIT_FINE', playerId: actingPlayerId, now: Date.now() },
                true
              )
            }
            onUseWaiver={() =>
              actingPlayerId &&
              applyAction(
                { type: 'USE_AUDIT_WAIVER', playerId: actingPlayerId, now: Date.now() },
                true
              )
            }
            onSettleDebt={() =>
              actingPlayerId &&
              applyAction(
                { type: 'SETTLE_DEBT', playerId: actingPlayerId, now: Date.now() },
                true
              )
            }
            onDeclareBankruptcy={() =>
              actingPlayerId &&
              applyAction(
                { type: 'DECLARE_BANKRUPTCY', playerId: actingPlayerId, now: Date.now() },
                true
              )
            }
            onEndTurn={handleEndTurnOrRollAgain}
            onCameraPreset={handleCameraPreset}
            onGraphicsTier={handleGraphicsTierChange}
            onToggle2D={() => {
              if (webglLost) {
                showToast('WebGL is unavailable on this device.');
                return;
              }
              setView2D((prev) => !prev);
            }}
            onToggleMute={handleToggleMute}
            onToggleHud={() => setHudHidden((prev) => !prev)}
            onExportJson={() => exportGameJson(gameState)}
            onImportJson={(file) => void handleImportJson(file)}
          />
        </>
      )}

      {/* Card Reveal Modal */}
      {gameState.activeCard && (
        <CardModal
          activeCard={gameState.activeCard}
          onDismiss={() =>
            applyAction(
              { type: 'DISMISS_CARD', playerId: actingPlayerId ?? gameState.activeCard!.playerId },
              gameState.mode === 'p2p'
            )
          }
        />
      )}

      {/* Interactive Casino Dice Mini-Game */}
      {gameState.pendingCasinoPlayerId && !gameState.activeCard && (() => {
        const casinoPlayer = gameState.players.find(
          (p) => p.id === gameState.pendingCasinoPlayerId
        );
        if (!casinoPlayer || casinoPlayer.bankrupt) return null;
        const canActCasino =
          !casinoPlayer.isBot &&
          (gameState.mode === 'local' || casinoPlayer.id === profile.id);
        return (
          <CasinoModal
            key={`${casinoPlayer.id}-${gameState.turnNumber}`}
            player={casinoPlayer}
            canAct={canActCasino}
            onPlay={(chosenNumbers, bet, rolledDie) => {
              const ok = applyAction(
                {
                  type: 'PLAY_CASINO',
                  playerId: casinoPlayer.id,
                  chosenNumbers,
                  bet,
                  rolledDie,
                  now: Date.now(),
                },
                gameState.mode === 'p2p'
              );
              if (ok) {
                const won = chosenNumbers.includes(rolledDie);
                showToast(
                  won
                    ? `Casino WIN! Rolled ${rolledDie} — lucky hit!`
                    : `Casino miss: rolled ${rolledDie}.`
                );
              }
            }}
            onSkip={() =>
              applyAction(
                { type: 'SKIP_CASINO', playerId: casinoPlayer.id },
                gameState.mode === 'p2p'
              )
            }
          />
        );
      })()}

      {/* 2D Title Deed Inspector Modal */}
      {selectedSpaceIndex !== null && (
        <DeedModal
          state={gameState}
          spaceIndex={selectedSpaceIndex}
          actingPlayerId={actingPlayerId}
          onBuild={(idx) =>
            actingPlayerId &&
            applyAction(
              { type: 'BUILD_UPGRADE', playerId: actingPlayerId, spaceIndex: idx },
              true
            )
          }
          onSell={(idx) =>
            actingPlayerId &&
            applyAction(
              { type: 'SELL_UPGRADE', playerId: actingPlayerId, spaceIndex: idx },
              true
            )
          }
          onMortgage={(idx) =>
            actingPlayerId &&
            applyAction(
              { type: 'MORTGAGE_PROPERTY', playerId: actingPlayerId, spaceIndex: idx },
              true
            )
          }
          onUnmortgage={(idx) =>
            actingPlayerId &&
            applyAction(
              { type: 'UNMORTGAGE_PROPERTY', playerId: actingPlayerId, spaceIndex: idx },
              true
            )
          }
          onClose={() => setSelectedSpaceIndex(null)}
        />
      )}

      {/* Trade Builder Modal */}
      {tradeTarget && actingPlayerId && (
        <TradeModal
          state={gameState}
          fromPlayerId={actingPlayerId}
          toPlayerId={tradeTarget.toPlayerId}
          initialOffer={tradeTarget.initialOffer}
          onPropose={(offer) =>
            applyAction(
              {
                type: 'PROPOSE_TRADE',
                offer,
                id: `tr-${Date.now()}-${Math.floor(Math.random() * 1e5)}`,
                now: Date.now(),
              },
              true
            )
          }
          onClose={() => setTradeTarget(null)}
        />
      )}

      {/* Game Over / Victory Modal */}
      {gameState.phase === 'game_over' && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0C0F14]/80 p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Match complete"
        >
          <div className="w-full max-w-[420px] rounded-2xl bg-[#151920] border border-[#D4A14A]/70 shadow-2xl overflow-hidden text-center">
            <div className="px-6 py-6 bg-[#1C212B] border-b border-[#2D333D] space-y-2">
              <div className="w-12 h-12 mx-auto rounded-full bg-[#D4A14A]/20 flex items-center justify-center text-[#D4A14A]">
                <Trophy className="w-6 h-6" />
              </div>
              <h2 className="font-display font-extrabold text-2xl">
                {winner ? `${winner.name} Wins` : 'Match Complete'}
              </h2>
              <p className="text-xs text-[#9DA5B4]">
                Final standings after {gameState.turnNumber} turns
              </p>
            </div>
            <div className="p-5 space-y-2 max-h-[42vh] overflow-y-auto vp-scroll text-xs">
              {standings.map(({ player, netWorth }, rank) => (
                <div
                  key={player.id}
                  className={`flex items-center justify-between px-3.5 py-2 rounded-lg border ${
                    rank === 0
                      ? 'bg-[#262C38] border-[#D4A14A]/70'
                      : 'bg-[#1C212B] border-[#2D333D]'
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="font-mono text-[#9DA5B4] w-4">#{rank + 1}</span>
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: player.accentColor }}
                    />
                    <span className="font-semibold truncate">{player.name}</span>
                  </div>
                  <span className="font-mono font-bold tabular-nums text-[#D4A14A]">
                    {player.bankrupt ? 'Bankrupt' : formatMoney(netWorth)}
                  </span>
                </div>
              ))}
            </div>
            <div className="px-5 py-4 border-t border-[#2D333D] flex items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => void handleReturnToLobby()}
                className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#212630] text-[#CBD5E1] hover:text-[#F2F4F7] cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Lobby</span>
              </button>
              <button
                type="button"
                data-start="true"
                onClick={handlePlayAgain}
                className="flex items-center gap-1.5 px-5 py-2 rounded-lg text-xs font-bold bg-[#D4A14A] text-[#16191F] hover:bg-[#E0B15E] cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>Play Again</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Brief Validation / Notification Toast */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-18 left-1/2 -translate-x-1/2 z-50 px-4 py-2 rounded-lg bg-[#1E242E] border border-[#D4A14A]/60 text-xs font-medium text-[#F2F4F7] shadow-xl pointer-events-none"
        >
          {toast}
        </div>
      )}
    </div>
  );
}
