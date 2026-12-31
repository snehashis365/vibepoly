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
  Volume2,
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
import { DebtModal } from './components/DebtModal';
import { DeedModal } from './components/DeedModal';
import { LobbyModal } from './components/LobbyModal';
import { MobileFocusSpaceCard } from './components/MobileFocusSpaceCard';
import { PropertyPromptBar } from './components/PropertyPromptBar';
import { RentModal, type RentPopupData } from './components/RentModal';
import { SoundboardPane } from './components/SoundboardPane';
import { RosterTradeDrawer } from './components/RosterTradeDrawer';
import { TradeModal } from './components/TradeModal';
import { UnoShell } from './components/uno/UnoShell';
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
import {
  deriveDiceFromSecrets,
  generateHexSecret,
  generateRoomSlug,
  sha256Hex,
} from './game/rng';
import {
  calculateNetWorth,
  createInitialGameState,
  createLocalHotseatState,
  formatMoney,
  getActivePlayer,
  getConnectedHumanVoterIds,
  getDebtResolutionSuggestions,
  getSpaceTradeValue,
  isBotProxiedPlayer,
  isNetworkMode,
  shouldShowRentPopupForViewer,
  splitEventsForDialogDelay,
  summarizeTradeValue,
  type LocalSeatConfig,
} from './game/rules';
import {
  DEFAULT_MATCH_EVENT_SOUNDS,
  getSoundboardClip,
  SOUNDBOARD_COOLDOWN_MS,
  type EventSoundSlot,
  type MatchEventSounds,
} from './game/soundboardData';
import {
  computeStateHash,
  replayAndVerifyLog,
  verifyRollProof,
} from './game/stateHash';
import type {
  ActionEnvelope,
  BotDifficulty,
  CameraPreset,
  DisconnectPolicy,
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
  CloudRoomClient,
  getDefaultCloudServerUrl,
  saveCloudServerUrl,
} from './services/cloud';
import {
  P2PRoomClient,
  probeRoomLive,
  type P2PConnectionStatus,
} from './services/p2p';
import {
  clearActiveP2PSession,
  exportGameJson,
  getCloudRoomIdFromHash,
  getRoomIdFromHash,
  getUnoRoomIdFromHash,
  shouldOpenUnoFromUrl,
  loadActiveP2PSession,
  loadAutoFollowPref,
  loadFastModePref,
  loadGraphicsTier,
  loadLocalProfile,
  parseImportedGameJson,
  saveActiveP2PSession,
  saveAutoFollowPref,
  saveFastModePref,
  saveGameSnapshot,
  saveGraphicsTier,
  saveLocalProfile,
  setRoomHash,
  verifySavedSnapshot,
  type ActiveP2PSession,
} from './services/profile';

const DEFAULT_NAMES = ['Alex', 'Sam', 'Maya', 'Jordan'];

function resolveEventMemeClip(
  events: GameEvent[],
  eventSounds?: MatchEventSounds
): { clipId: string; waitForRentModal: boolean } | null {
  if (!soundEngine.isPenaltySoundEnabled()) return null;
  const resolved = { ...DEFAULT_MATCH_EVENT_SOUNDS, ...eventSounds };
  const hasBankrupt = events.some((e) => e.type === 'PLAYER_BANKRUPT');
  const hasHeavyRent = events.some((e) => e.type === 'RENT_PAID' && e.amount >= 1000);
  const hasLightRent = events.some((e) => e.type === 'RENT_PAID' && e.amount < 1000);
  const hasPenalty = events.some((e) => e.type === 'PLAYER_AUDITED' || e.type === 'PENALTY_HIT');

  if (hasBankrupt) {
    return { clipId: resolved.bankrupt, waitForRentModal: false };
  }
  if (hasHeavyRent) {
    return { clipId: resolved.heavyRent, waitForRentModal: true };
  }
  if (hasLightRent) {
    return { clipId: resolved.lightRent, waitForRentModal: true };
  }
  if (hasPenalty) {
    return { clipId: resolved.penalty, waitForRentModal: false };
  }
  return null;
}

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
  const initialHashUno = useMemo(() => getUnoRoomIdFromHash(), []);
  const [activeGame, setActiveGame] = useState<'vibepoly' | 'uno'>(() =>
    shouldOpenUnoFromUrl() ? 'uno' : 'vibepoly'
  );

  useEffect(() => {
    const onHashChange = () => {
      if (shouldOpenUnoFromUrl()) setActiveGame('uno');
      else setActiveGame('vibepoly');
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);
  const initialHashCloud = useMemo(() => getCloudRoomIdFromHash(), []);
  const initialRoomSlug = useMemo(
    () => initialHashRoom ?? initialHashCloud ?? generateRoomSlug(),
    [initialHashRoom, initialHashCloud]
  );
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
  const [autoFollowMove, setAutoFollowMove] = useState(() => loadAutoFollowPref());
  const [fastMode, setFastMode] = useState(() => loadFastModePref());
  const [view2D, setView2D] = useState(false);
  const [webglLost, setWebglLost] = useState(false);
  const [muted, setMuted] = useState(false);
  const [hudHidden, setHudHidden] = useState(false);
  const [soundboardOpen, setSoundboardOpen] = useState(false);
  const [soundCooldownUntil, setSoundCooldownUntil] = useState(0);
  const [penaltySoundEnabled, setPenaltySoundEnabled] = useState(() =>
    soundEngine.isPenaltySoundEnabled()
  );
  const [lastSoundBanner, setLastSoundBanner] = useState<{
    senderName: string;
    label: string;
    ts: number;
  } | null>(null);
  const [pendingMemeClip, setPendingMemeClip] = useState<{
    clipId: string;
    waitForRentModal: boolean;
  } | null>(null);

  const [assetsOpen, setAssetsOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1200 : false
  );
  const [rosterOpen, setRosterOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1200 : false
  );

  const [selectedSpaceIndex, setSelectedSpaceIndex] = useState<number | null>(null);
  const [confirmReturnOpen, setConfirmReturnOpen] = useState(false);
  const [tradeTarget, setTradeTarget] = useState<{
    toPlayerId: string;
    initialOffer?: TradeOffer | null;
    initialRequestSpaceIndex?: number;
  } | null>(null);
  const [diceStatusLabel, setDiceStatusLabel] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [timerTick, setTimerTick] = useState(() => Date.now());
  const [isAnimatingMove, setIsAnimatingMove] = useState(false);
  const [debtModalOpen, setDebtModalOpen] = useState(false);
  const [rentPopup, setRentPopup] = useState<RentPopupData | null>(null);
  const [heldTokenPositions, setHeldTokenPositions] = useState<Record<string, number>>({});
  const [rejoinCandidate, setRejoinCandidate] = useState<{
    session: ActiveP2PSession;
    snapshot: GameState;
  } | null>(null);
  const [repeatOffender, setRepeatOffender] = useState<{
    playerId: string;
    playerName: string;
    count: number;
  } | null>(null);
  const [p2pSearchState, setP2pSearchState] = useState<{
    status: 'searching' | 'not_found';
    slug: string;
  } | null>(null);
  const [cloudServerUrl, setCloudServerUrl] = useState(() => getDefaultCloudServerUrl());

  const stateRef = useRef<GameState>(gameState);
  stateRef.current = gameState;

  const profileRef = useRef<LocalProfile>(profile);
  profileRef.current = profile;

  const show3DRef = useRef(true);
  show3DRef.current = !view2D && !webglLost;

  const lastNonBirdPresetRef = useRef<CameraPreset>('overview');
  const isReconnectingRef = useRef(false);
  const moveTimerRef = useRef<number | null>(null);
  const handleRollRef = useRef<() => void>(() => {});
  const pendingRedirectRef = useRef<GameEvent[] | null>(null);
  const p2pRef = useRef<P2PRoomClient | null>(null);
  const cloudRef = useRef<CloudRoomClient | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const lastRollWarnRef = useRef<number | null>(null);
  const rentPopupIdRef = useRef(0);
  const baseStateRef = useRef<GameState | null>(null);
  const baseHashRef = useRef<string | undefined>(undefined);
  const actionLogRef = useRef<ActionEnvelope[]>([]);
  const peerMismatchCountsRef = useRef<Map<string, number>>(new Map());

  const recordMatchStart = useCallback((startedState: GameState) => {
    baseStateRef.current = startedState;
    actionLogRef.current = [];
    void computeStateHash(startedState)
      .then((h) => {
        baseHashRef.current = h;
      })
      .catch(() => {});
  }, []);

  const dismissRentPopup = useCallback(() => {
    setRentPopup(null);
  }, []);

  const finishMovement = useCallback(() => {
    if (moveTimerRef.current) {
      window.clearTimeout(moveTimerRef.current);
      moveTimerRef.current = null;
    }
    setIsAnimatingMove(false);
  }, []);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 4200);
  }, []);

  const applyAction = useCallback(
    (action: GameAction, broadcast = true) => {
      const prevState = stateRef.current;
      const res = gameReducer(prevState, action);
      if (res.error) {
        if (broadcast) showToast(res.error);
        return false;
      }
      stateRef.current = res.state;
      setGameState(res.state);
      if (action.type === 'START_GAME') {
        recordMatchStart(res.state);
      }
      if (action.type === 'ROLL_RESULT') {
        setDiceStatusLabel(null);
        p2pRef.current?.clearPendingRoll();
      }
      // Release any deferred card/jail teleport move right when its dialog is dismissed
      if (action.type === 'DISMISS_CARD' && pendingRedirectRef.current) {
        const deferred = [...pendingRedirectRef.current, ...res.events];
        pendingRedirectRef.current = null;
        setHeldTokenPositions({});
        playEventSounds(deferred);
        const meme = resolveEventMemeClip(deferred, res.state.eventSounds);
        if (meme) setPendingMemeClip(meme);
        setEventBatch((prev) => ({ events: deferred, version: prev.version + 1 }));
        const hopSteps = deferred.reduce(
          (sum, e) => (e.type === 'TOKEN_MOVED' ? sum + e.path.length : sum),
          0
        );
        const fallbackMs = show3DRef.current
          ? Math.min(4800, 180 + hopSteps * 180 + 450)
          : Math.min(900, 120 + hopSteps * 45);
        setIsAnimatingMove(true);
        if (moveTimerRef.current) window.clearTimeout(moveTimerRef.current);
        moveTimerRef.current = window.setTimeout(() => {
          moveTimerRef.current = null;
          setIsAnimatingMove(false);
        }, fallbackMs);
      } else if (res.events.length > 0) {
        const { immediateEvents, deferredMoveEvents, heldPositions } =
          splitEventsForDialogDelay(res.events);
        if (deferredMoveEvents.length > 0) {
          pendingRedirectRef.current = deferredMoveEvents;
          setHeldTokenPositions(heldPositions);
        }
        playEventSounds(immediateEvents);
        const meme = resolveEventMemeClip(immediateEvents, res.state.eventSounds);
        if (meme) setPendingMemeClip(meme);
        setEventBatch((prev) => ({ events: immediateEvents, version: prev.version + 1 }));

        // Gate post-roll modals & prompts until dice tumble + initial piece hop complete
        const hasMove = immediateEvents.some(
          (e) => e.type === 'DICE_ROLLED' || e.type === 'TOKEN_MOVED'
        );
        if (hasMove) {
          const hopSteps = immediateEvents.reduce(
            (sum, e) => (e.type === 'TOKEN_MOVED' ? sum + e.path.length : sum),
            0
          );
          const hasDice = immediateEvents.some((e) => e.type === 'DICE_ROLLED');
          const fallbackMs = show3DRef.current
            ? Math.min(4800, (hasDice ? 1200 : 120) + hopSteps * 180 + 450)
            : Math.min(900, 120 + hopSteps * 45);
          setIsAnimatingMove(true);
          if (moveTimerRef.current) window.clearTimeout(moveTimerRef.current);
          moveTimerRef.current = window.setTimeout(() => {
            moveTimerRef.current = null;
            setIsAnimatingMove(false);
          }, fallbackMs);
        }

        // Context-aware foreclosure & doubles notifications
        const viewerId =
          res.state.mode === 'local'
            ? getActivePlayer(res.state)?.id ?? ''
            : profileRef.current.id;
        for (const ev of res.events) {
          if (ev.type === 'RENT_PAID') {
            if (
              shouldShowRentPopupForViewer(
                res.state,
                ev.payerId,
                ev.ownerId,
                profileRef.current.id
              )
            ) {
              rentPopupIdRef.current += 1;
              setRentPopup({
                id: rentPopupIdRef.current,
                payerId: ev.payerId,
                ownerId: ev.ownerId,
                spaceIndex: ev.spaceIndex,
                amount: ev.amount,
                isFullSet: ev.isFullSet,
                diceTotal: ev.diceTotal,
                multiplier: ev.multiplier,
              });
            }
          } else if (ev.type === 'MORTGAGE_FORECLOSED') {
            const sp = res.state.spaces[ev.spaceIndex];
            const prevOwner = res.state.players.find((p) => p.id === ev.previousOwnerId);
            if (sp) {
              showToast(
                ev.previousOwnerId === viewerId
                  ? `Your ${sp.name} reverted to the bank.`
                  : `${prevOwner?.name ?? 'Player'}'s ${sp.name} reverted to the bank.`
              );
            }
          }
        }
      }

      if (res.state.phase !== 'lobby') {
        saveGameSnapshot(res.state);
        if (res.state.mode === 'p2p' && res.state.phase !== 'game_over') {
          saveActiveP2PSession({
            roomId: res.state.roomId,
            playerId: profileRef.current.id,
            playerName: profileRef.current.name,
            turnNumber: res.state.turnNumber,
            savedAt: Date.now(),
          });
        } else if (res.state.phase === 'game_over') {
          clearActiveP2PSession();
        }
      }

      if (broadcast && res.state.mode === 'p2p' && p2pRef.current) {
        p2pRef.current.broadcastAction(action, prevState, res.state);
      } else if (broadcast && res.state.mode === 'cloud' && cloudRef.current) {
        cloudRef.current.sendAction(action);
      }
      return true;
    },
    [showToast, recordMatchStart]
  );

  const applyServerState = useCallback(
    (nextState: GameState, events: GameEvent[]) => {
      const prevState = stateRef.current;
      stateRef.current = nextState;
      setGameState(nextState);

      if (events.some((e) => e.type === 'DICE_ROLLED')) {
        setDiceStatusLabel(null);
      }
      if (prevState.activeCard && !nextState.activeCard && pendingRedirectRef.current) {
        const deferred = [...pendingRedirectRef.current, ...events];
        pendingRedirectRef.current = null;
        setHeldTokenPositions({});
        playEventSounds(deferred);
        const meme = resolveEventMemeClip(deferred, nextState.eventSounds);
        if (meme) setPendingMemeClip(meme);
        setEventBatch((prev) => ({ events: deferred, version: prev.version + 1 }));
      } else if (events.length > 0) {
        const { immediateEvents, deferredMoveEvents, heldPositions } =
          splitEventsForDialogDelay(events);
        if (deferredMoveEvents.length > 0) {
          pendingRedirectRef.current = deferredMoveEvents;
          setHeldTokenPositions(heldPositions);
        }
        playEventSounds(immediateEvents);
        const meme = resolveEventMemeClip(immediateEvents, nextState.eventSounds);
        if (meme) setPendingMemeClip(meme);
        setEventBatch((prev) => ({ events: immediateEvents, version: prev.version + 1 }));

        const hasMove = immediateEvents.some(
          (e) => e.type === 'DICE_ROLLED' || e.type === 'TOKEN_MOVED'
        );
        if (hasMove) {
          const hopSteps = immediateEvents.reduce(
            (sum, e) => (e.type === 'TOKEN_MOVED' ? sum + e.path.length : sum),
            0
          );
          const hasDice = immediateEvents.some((e) => e.type === 'DICE_ROLLED');
          const fallbackMs = show3DRef.current
            ? Math.min(4800, (hasDice ? 1200 : 120) + hopSteps * 180 + 450)
            : Math.min(900, 120 + hopSteps * 45);
          setIsAnimatingMove(true);
          if (moveTimerRef.current) window.clearTimeout(moveTimerRef.current);
          moveTimerRef.current = window.setTimeout(() => {
            moveTimerRef.current = null;
            setIsAnimatingMove(false);
          }, fallbackMs);
        }

        for (const ev of events) {
          if (ev.type === 'RENT_PAID') {
            if (
              shouldShowRentPopupForViewer(
                nextState,
                ev.payerId,
                ev.ownerId,
                profileRef.current.id
              )
            ) {
              rentPopupIdRef.current += 1;
              setRentPopup({
                id: rentPopupIdRef.current,
                payerId: ev.payerId,
                ownerId: ev.ownerId,
                spaceIndex: ev.spaceIndex,
                amount: ev.amount,
                isFullSet: ev.isFullSet,
                diceTotal: ev.diceTotal,
                multiplier: ev.multiplier,
              });
            }
          } else if (ev.type === 'MORTGAGE_FORECLOSED') {
            const sp = nextState.spaces[ev.spaceIndex];
            const prevOwner = nextState.players.find((p) => p.id === ev.previousOwnerId);
            if (sp) {
              showToast(
                ev.previousOwnerId === profileRef.current.id
                  ? `Your ${sp.name} reverted to the bank.`
                  : `${prevOwner?.name ?? 'Player'}'s ${sp.name} reverted to the bank.`
              );
            }
          }
        }
      }

      if (nextState.phase !== 'lobby') {
        saveGameSnapshot(nextState);
      }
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

  // Auto-open DebtModal once movement finishes when entering debt phase
  useEffect(() => {
    if (gameState.phase === 'debt' && !isAnimatingMove) {
      setDebtModalOpen(true);
    } else if (gameState.phase !== 'debt') {
      setDebtModalOpen(false);
    }
  }, [gameState.phase, isAnimatingMove]);

  // Play queued event meme sound only once movement finishes and the target dialog is visible
  useEffect(() => {
    if (!pendingMemeClip || isAnimatingMove) return;
    if (pendingMemeClip.waitForRentModal && gameState.activeCard) return;
    if (gameState.phase === 'debt' && !debtModalOpen) return;
    soundEngine.playSoundboardClip(pendingMemeClip.clipId);
    setPendingMemeClip(null);
  }, [pendingMemeClip, isAnimatingMove, gameState.activeCard, gameState.phase, debtModalOpen]);

  // Silently probe localStorage's last active P2P session on startup (works for base URL & #room= link)
  useEffect(() => {
    if (isAutoStart) return;
    const saved = loadActiveP2PSession();
    if (!saved) return;
    let cancelled = false;
    void probeRoomLive(saved.roomId, 2800).then((snapshot) => {
      if (cancelled || !snapshot) return;
      const inMatch = snapshot.players.some((p) => p.id === saved.playerId && !p.bankrupt);
      if (inMatch && snapshot.phase !== 'game_over') {
        setRejoinCandidate({ session: saved, snapshot });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isAutoStart]);

  // Bot automation driver (bots + majority-voted Hard Bot proxy; Cloud DO runs its own alarms)
  useEffect(() => {
    if (
      gameState.phase === 'lobby' ||
      gameState.phase === 'game_over' ||
      gameState.mode === 'cloud' ||
      !isHostClient
    ) {
      return;
    }

    // 1. Check incoming trades targeted at bots (or bot-proxied offline players)
    const botTrade = gameState.pendingTrades.find(
      (t) =>
        t.status === 'pending' &&
        gameState.players.some(
          (p) =>
            p.id === t.toPlayerId &&
            (p.isBot || isBotProxiedPlayer(gameState, p)) &&
            !p.bankrupt
        )
    );
    if (botTrade) {
      const tId = window.setTimeout(() => {
        const decision = decideBotTradeResponse(stateRef.current, botTrade, Date.now());
        if (decision) applyAction(decision, stateRef.current.mode === 'p2p');
      }, fastMode ? 450 : 950);
      return () => window.clearTimeout(tId);
    }

    // 2. Check active auctions with eligible bots
    if (gameState.phase === 'auction' && gameState.activeAuction) {
      const auctionAction = decideBotAuctionAction(gameState, Date.now());
      if (auctionAction) {
        const tId = window.setTimeout(() => {
          const fresh = decideBotAuctionAction(stateRef.current, Date.now());
          if (fresh) applyAction(fresh, stateRef.current.mode === 'p2p');
        }, fastMode ? 350 : 700);
        return () => window.clearTimeout(tId);
      }
      return;
    }

    // 3. Drive active bot or bot-proxied player turn (wait for movement animations & visible rent popup to finish)
    if (isAnimatingMove || (rentPopup && !gameState.activeCard)) return;
    const ap = getActivePlayer(gameState);
    if (!ap || (!ap.isBot && !isBotProxiedPlayer(gameState, ap)) || ap.bankrupt) return;

    const delayMs = gameState.activeCard
      ? fastMode ? 2800 : 4600
      : gameState.phase === 'rolling'
        ? fastMode ? 450 : 950
        : fastMode ? 750 : 1450;

    const tId = window.setTimeout(() => {
      const cur = stateRef.current;
      const curAp = getActivePlayer(cur);
      if (!curAp || (!curAp.isBot && !isBotProxiedPlayer(cur, curAp)) || curAp.bankrupt) return;
      const next = decideBotTurnAction(cur, Date.now());
      if (next === 'ROLL') {
        if (cur.mode === 'p2p') {
          void (async () => {
            const secret = generateHexSecret();
            const commit = await sha256Hex(secret);
            const { die1, die2, animSeed } = await deriveDiceFromSecrets([secret]);
            const fresh = stateRef.current;
            const freshAp = getActivePlayer(fresh);
            if (!freshAp || freshAp.id !== curAp.id || fresh.phase !== 'rolling') return;
            applyAction(
              {
                type: 'ROLL_RESULT',
                playerId: curAp.id,
                die1,
                die2,
                animSeed,
                now: Date.now(),
                proof: {
                  commits: { [curAp.id]: commit },
                  reveals: { [curAp.id]: secret },
                },
              },
              true
            );
          })();
        } else {
          const bytes = new Uint32Array(3);
          globalThis.crypto.getRandomValues(bytes);
          const die1 = (bytes[0] % 6) + 1;
          const die2 = (bytes[1] % 6) + 1;
          const animSeed = bytes[2] & 0xfffffff;
          applyAction(
            { type: 'ROLL_RESULT', playerId: curAp.id, die1, die2, animSeed, now: Date.now() },
            false
          );
        }
      } else if (next) {
        applyAction(next, cur.mode === 'p2p');
      }
    }, delayMs);

    return () => window.clearTimeout(tId);
  }, [gameState, isHostClient, isAnimatingMove, rentPopup, fastMode, applyAction]);

  // Tab title notification for P2P turn changes
  useEffect(() => {
    if (isNetworkMode(gameState.mode) && isMyTurn) {
      document.title = '[YOUR TURN] VibePoly 3D';
    } else {
      document.title = 'VibePoly 3D';
    }
  }, [gameState.mode, isMyTurn]);

  // Turn timer tick & automatic timeout (Cloud mode runs its own DO alarms)
  useEffect(() => {
    if (
      gameState.phase === 'lobby' ||
      gameState.phase === 'game_over' ||
      gameState.mode === 'cloud' ||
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
      const cur = stateRef.current;
      const ap = getActivePlayer(cur);
      const isActiveOffline =
        ap &&
        !ap.isBot &&
        (ap.connectionStatus === 'offline' || ap.connectionStatus === 'reconnecting');
      const isHostNow = Boolean(cur.players.find((p) => p.id === profileRef.current.id)?.isHost);
      if (now >= deadline || (isHostNow && isActiveOffline && !cur.activeDisconnectVote)) {
        const canFire =
          cur.mode === 'local' ||
          ap?.id === profileRef.current.id ||
          (isHostNow && (ap?.isBot || isActiveOffline || now >= deadline + 1200));
        if (canFire) {
          applyAction({ type: 'TURN_TIMEOUT', now }, true);
        }
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [gameState.phase, gameState.turnDeadline, applyAction]);

  // Keyboard shortcuts: H hides/shows HUD, Escape closes/minimizes overlays, Space/Enter runs primary CTA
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
        else if (gameState.activeCard && !isAnimatingMove) {
          applyAction(
            { type: 'DISMISS_CARD', playerId: actingPlayerId ?? gameState.activeCard.playerId },
            isNetworkMode(gameState.mode)
          );
        } else if (rentPopup) setRentPopup(null);
        else if (debtModalOpen) setDebtModalOpen(false);
        return;
      }
      if (!typing && gameState.phase !== 'lobby' && (e.key === 'h' || e.key === 'H')) {
        setHudHidden((prev) => !prev);
        return;
      }
      if (!typing && (e.key === ' ' || e.key === 'Enter') && gameState.phase !== 'lobby' && gameState.phase !== 'game_over') {
        // Never hijack keyboard activation when focus is already on a button/link
        if (target && (target.tagName === 'BUTTON' || target.tagName === 'A')) return;
        if (isAnimatingMove) return;
        if (gameState.activeCard) {
          e.preventDefault();
          applyAction(
            { type: 'DISMISS_CARD', playerId: actingPlayerId ?? gameState.activeCard.playerId },
            isNetworkMode(gameState.mode)
          );
        } else if (rentPopup) {
          e.preventDefault();
          setRentPopup(null);
        } else if (isMyTurn && gameState.phase === 'rolling' && !diceStatusLabel) {
          e.preventDefault();
          handleRollRef.current();
        } else if (isMyTurn && gameState.phase === 'action' && gameState.pendingBuySpaceIndex !== null && actingPlayerId) {
          const sp = gameState.spaces[gameState.pendingBuySpaceIndex];
          const me = gameState.players.find((p) => p.id === actingPlayerId);
          if (sp && me && me.cash >= sp.price) {
            e.preventDefault();
            applyAction({ type: 'BUY_PROPERTY', playerId: actingPlayerId, now: Date.now() }, true);
          }
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    gameState,
    selectedSpaceIndex,
    tradeTarget,
    rentPopup,
    debtModalOpen,
    isAnimatingMove,
    isMyTurn,
    diceStatusLabel,
    actingPlayerId,
    applyAction,
  ]);

  // Auto-collapse side drawers when viewport shrinks/rotates below desktop width (1200px)
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(min-width: 1200px)');
    const onChange = (e: MediaQueryListEvent) => {
      if (!e.matches) {
        setAssetsOpen(false);
        setRosterOpen(false);
      }
    };
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Keep screen awake during an active match (mobile & laptop)
  useEffect(() => {
    if (
      typeof navigator === 'undefined' ||
      !('wakeLock' in navigator) ||
      gameState.phase === 'lobby' ||
      gameState.phase === 'game_over'
    ) {
      return;
    }
    let released = false;
    let sentinel: WakeLockSentinel | null = null;
    const acquire = async () => {
      try {
        if (released || document.visibilityState !== 'visible') return;
        sentinel = await navigator.wakeLock.request('screen');
      } catch {
        // Ignore if unsupported or blocked by battery saver
      }
    };
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        void acquire();
      }
    };
    void acquire();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      released = true;
      document.removeEventListener('visibilitychange', onVis);
      void sentinel?.release().catch(() => {});
    };
  }, [gameState.phase]);

  // Re-sync P2P state when returning to a backgrounded mobile tab
  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      const client = p2pRef.current;
      const cur = stateRef.current;
      if (!client || cur.mode !== 'p2p' || cur.phase === 'lobby' || cur.phase === 'game_over') return;
      const peerId = client.getPeerId();
      client.sendHeartbeatNow();
      if (peerId) {
        applyAction({ type: 'RECONNECT_PLAYER', playerId: profileRef.current.id, peerId }, true);
      }
      client.requestMajoritySync();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [applyAction]);

  // Cleanup P2P room on unmount
  useEffect(() => {
    return () => {
      void p2pRef.current?.leave();
      p2pRef.current = null;
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (moveTimerRef.current) window.clearTimeout(moveTimerRef.current);
    };
  }, []);

  const toggleAssetsDrawer = useCallback(() => {
    setAssetsOpen((prev) => {
      const next = !prev;
      if (next && typeof window !== 'undefined' && window.innerWidth < 1024) {
        setRosterOpen(false);
      }
      return next;
    });
  }, []);

  const toggleRosterDrawer = useCallback(() => {
    setRosterOpen((prev) => {
      const next = !prev;
      if (next && typeof window !== 'undefined' && window.innerWidth < 1024) {
        setAssetsOpen(false);
      }
      return next;
    });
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
      cloudRef.current?.updateProfile(next);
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
    if (cloudRef.current) {
      await cloudRef.current.leave();
      cloudRef.current = null;
    }
    isReconnectingRef.current = false;
    clearActiveP2PSession();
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

  const connectP2PRoom = useCallback(
    async (slugRaw: string, isCreator: boolean, existingSnapshot?: GameState) => {
      const slug = slugRaw.trim() || generateRoomSlug();
      setP2pSearchState(null);
      setRoomSlug(slug);
      setRoomHash(slug);
      setRejoinCandidate(null);

      if (p2pRef.current) {
        await p2pRef.current.leave();
        p2pRef.current = null;
      }

      const initialState = existingSnapshot ?? createInitialGameState(slug, 'p2p', RULES_PRESETS.classic);
      isReconnectingRef.current = Boolean(existingSnapshot);
      stateRef.current = initialState;
      setGameState(initialState);
      setInP2PRoom(true);
      peerMismatchCountsRef.current.clear();
      setRepeatOffender(null);
      if (!existingSnapshot) {
        baseStateRef.current = null;
        baseHashRef.current = undefined;
        actionLogRef.current = [];
      }

      const client = new P2PRoomClient(slug, profileRef.current, {
        onAction: async (action, fromPeerId, envelope) => {
          if (fromPeerId === 'local') {
            applyAction(action, false);
            return;
          }

          const cur = stateRef.current;
          const getActorId = (): string | null => {
            if (action.type === 'PROPOSE_TRADE') return action.offer.fromPlayerId;
            if ('playerId' in action && typeof action.playerId === 'string') return action.playerId;
            if ('fromPlayerId' in action && typeof action.fromPlayerId === 'string') return action.fromPlayerId;
            if ('voterPlayerId' in action && typeof action.voterPlayerId === 'string') return action.voterPlayerId;
            if ('hostPlayerId' in action && typeof action.hostPlayerId === 'string') return action.hostPlayerId;
            return null;
          };
          const actingId = getActorId();
          const actor = actingId ? cur.players.find((p) => p.id === actingId) : undefined;
          const senderPlayer = cur.players.find((p) => p.peerId === fromPeerId) ?? actor;

          const rejectRemote = (reason: string) => {
            const name = senderPlayer?.name ?? 'Peer';
            showToast(`Rejected invalid action from ${name} (${reason}) — sent state correction`);
            const nextCount = (peerMismatchCountsRef.current.get(fromPeerId) ?? 0) + 1;
            peerMismatchCountsRef.current.set(fromPeerId, nextCount);
            if (nextCount >= 3 && senderPlayer && !senderPlayer.isBot) {
              setRepeatOffender({
                playerId: senderPlayer.id,
                playerName: senderPlayer.name,
                count: nextCount,
              });
            }
            client.sendReject(fromPeerId, reason);
          };

          // 1. Validate sender seat ownership in live match
          if (action.type === 'RECONNECT_PLAYER' && action.peerId && action.peerId !== fromPeerId) {
            rejectRemote('Spoofed peerId on reconnect');
            return;
          }
          if (
            cur.phase !== 'lobby' &&
            actingId &&
            action.type !== 'RECONNECT_PLAYER' &&
            action.type !== 'SET_PEER_STATUS'
          ) {
            if (actor) {
              if (actor.isBot || isBotProxiedPlayer(cur, actor)) {
                const host = cur.players.find((p) => p.isHost);
                if (host?.peerId && host.peerId !== fromPeerId) {
                  rejectRemote('Only host can act for bot/proxied seat');
                  return;
                }
              } else if (actor.peerId && actor.peerId !== fromPeerId) {
                rejectRemote('Spoofed playerId for peer');
                return;
              }
            }
          }

          // 2. Verify prevHash in live match
          if (cur.phase !== 'lobby' && action.type !== 'RECONNECT_PLAYER') {
            if (!envelope || !envelope.prevHash || !envelope.nextHash) {
              rejectRemote('Missing action hash envelope');
              return;
            }
            const localHash = await computeStateHash(cur);
            if (envelope.prevHash !== localHash) {
              rejectRemote('prevHash mismatch');
              return;
            }
          }

          // 3. Verify Commit-Reveal dice proof on ROLL_RESULT
          if (action.type === 'ROLL_RESULT') {
            if (!action.proof) {
              rejectRemote('Missing commit-reveal dice proof');
              return;
            }
            const proofCheck = await verifyRollProof(
              action.proof,
              action.die1,
              action.die2,
              action.animSeed
            );
            if (!proofCheck.ok) {
              rejectRemote(proofCheck.reason ?? 'Forged dice proof');
              return;
            }
          }

          // 4. Run pure reducer and never silently drop errors
          const checkRes = gameReducer(cur, action);
          if (checkRes.error) {
            rejectRemote(checkRes.error);
            return;
          }

          // 5. Verify post-action nextHash in live match (and verify START_GAME matches host hash)
          if (action.type === 'START_GAME' && envelope?.nextHash) {
            const localStartHash = await computeStateHash(checkRes.state);
            if (localStartHash !== envelope.nextHash) {
              applyAction(action, false);
              recordMatchStart(stateRef.current);
              client.requestMajoritySync();
              return;
            }
          } else if (cur.phase !== 'lobby' && action.type !== 'RECONNECT_PLAYER' && envelope) {
            const localNextHash = await computeStateHash(checkRes.state);
            if (localNextHash !== envelope.nextHash) {
              rejectRemote('nextHash mismatch');
              return;
            }
          }

          // 6. Apply verified action
          const prevCount = cur.players.length;
          const ok = applyAction(action, false);
          if (ok) {
            if (action.type === 'START_GAME') {
              recordMatchStart(stateRef.current);
            } else if (envelope && envelope.prevHash && stateRef.current.phase !== 'lobby') {
              actionLogRef.current.push(envelope);
            }
            if (stateRef.current.phase === 'lobby') {
              reconcileOwnProfileFromState(stateRef.current);
              if (action.type === 'JOIN_LOBBY' && stateRef.current.players.length > prevCount) {
                showToast(`${action.player.name} joined the lobby.`);
              }
            }
          }
        },
        onEnvelopeSent: (env) => {
          if (stateRef.current.phase !== 'lobby') {
            actionLogRef.current.push(env);
          }
        },
        onGetSyncPayload: () => ({
          state: stateRef.current,
          baseState: baseStateRef.current,
          actionLog: actionLogRef.current,
          baseHash: baseHashRef.current,
        }),
        onSyncState: (synced, fromPeerId) => {
          const prev = stateRef.current;
          const prevCount = prev.players.length;
          void (async () => {
            const wasLive = prev.phase !== 'lobby' && synced.phase !== 'lobby';
            const prevHash = wasLive ? await computeStateHash(prev) : '';
            const nextHash = wasLive ? await computeStateHash(synced) : '';
            stateRef.current = synced;
            setGameState(synced);
            reconcileOwnProfileFromState(synced);
            if (synced.phase !== 'lobby') {
              if (!baseStateRef.current || (wasLive && prevHash !== nextHash)) {
                baseStateRef.current = synced;
                baseHashRef.current = nextHash || (await computeStateHash(synced));
                actionLogRef.current = [];
              }
              saveGameSnapshot(synced);
              if (wasLive && prevHash !== nextHash && fromPeerId === 'majority') {
                showToast(`Local state did not match the room — reverted to v${synced.stateVersion}`);
              } else {
                showToast(`Synced live match (v${synced.stateVersion}).`);
              }
            } else if (synced.players.length > prevCount) {
              showToast(`Lobby synced — ${synced.players.length} players in room.`);
            }
          })();
        },
        onSyncReject: (notice) => {
          void (async () => {
            if (notice.baseState && Array.isArray(notice.actionLog)) {
              const replay = await replayAndVerifyLog(
                notice.baseState,
                notice.actionLog,
                notice.stateHash
              );
              if (replay.ok) {
                const localHash = await computeStateHash(stateRef.current);
                if (
                  replay.finalHash !== localHash &&
                  replay.finalState.stateVersion > stateRef.current.stateVersion
                ) {
                  baseStateRef.current = notice.baseState;
                  baseHashRef.current = await computeStateHash(notice.baseState);
                  actionLogRef.current = [...notice.actionLog];
                  stateRef.current = replay.finalState;
                  setGameState(replay.finalState);
                  saveGameSnapshot(replay.finalState);
                  showToast(
                    `Local state did not match the room — reverted to v${replay.finalState.stateVersion}`
                  );
                  return;
                }
              }
            }
            client.requestMajoritySync();
          })();
        },
        onSyncWarning: (message) => {
          showToast(message);
        },
        onGetCurrentState: () => stateRef.current,
        onPeerJoin: () => {
          showToast('Connected to a peer in the room.');
        },
        onPeerLeave: (peerId, explicitBye) => {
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
              const loserId = loser.id;
              const graceMs = explicitBye ? 1500 : 7500;
              window.setTimeout(() => {
                if (p2pRef.current !== client) return;
                const afterGrace = stateRef.current;
                const target = afterGrace.players.find((p) => p.id === loserId);
                const amHostNow = Boolean(
                  afterGrace.players.find((p) => p.id === profileRef.current.id)?.isHost
                );
                if (
                  amHostNow &&
                  afterGrace.phase !== 'lobby' &&
                  afterGrace.phase !== 'game_over' &&
                  !afterGrace.activeDisconnectVote &&
                  target &&
                  !target.isBot &&
                  !target.bankrupt &&
                  (target.connectionStatus === 'reconnecting' ||
                    target.connectionStatus === 'offline')
                ) {
                  applyAction(
                    {
                      type: 'PROPOSE_DISCONNECT_POLICY',
                      hostPlayerId: profileRef.current.id,
                      targetPlayerId: target.id,
                      proposedPolicy: 'bot_proxy',
                      now: Date.now(),
                    },
                    true
                  );
                }
              }, graceMs);
            }
          }
        },
        onStatusChange: (status, count) => {
          setP2pStatus(status);
          setP2pPeerCount(count);
        },
        onDicePhase: (label) => setDiceStatusLabel(label),
        onSoundboard: (msg) => {
          soundEngine.playSoundboardClip(msg.soundId);
          const clip = getSoundboardClip(msg.soundId);
          if (clip) {
            setLastSoundBanner({ senderName: msg.senderName, label: clip.shortLabel, ts: msg.ts });
            showToast(`${clip.emoji} ${msg.senderName}: ${clip.label}`);
          }
        },
        onError: (msg) => showToast(`P2P: ${msg}`),
        shouldAnnounceReconnect: () => isReconnectingRef.current,
      });

      p2pRef.current = client;

      if (!existingSnapshot) {
        // Only mark isHost when explicitly creating a room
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
              isHost: isCreator,
              connectionStatus: 'connected',
            },
          },
          false
        );
      }

      try {
        await client.connect();
        if (existingSnapshot) {
          const peerId = client.getPeerId();
          if (peerId) {
            applyAction(
              { type: 'RECONNECT_PLAYER', playerId: profileRef.current.id, peerId },
              true
            );
          }
          const intact = await verifySavedSnapshot(existingSnapshot);
          if (!intact) {
            showToast('Saved local snapshot failed integrity check — syncing with room...');
          } else {
            showToast(`Rejoined room #${slug}!`);
          }
        }
        client.requestMajoritySync();
      } catch {
        showToast('Could not reach WebRTC relay. You can still play Local Pass-and-Play.');
      }
      return client;
    },
    [applyAction, reconcileOwnProfileFromState, showToast, recordMatchStart]
  );

  const handleCreateP2P = useCallback(
    (slugRaw: string) => {
      void connectP2PRoom(slugRaw, true);
    },
    [connectP2PRoom]
  );

  const handleJoinP2P = useCallback(
    async (slugRaw: string, existingSnapshot?: GameState) => {
      if (existingSnapshot) {
        await connectP2PRoom(slugRaw, false, existingSnapshot);
        return;
      }
      const slug = slugRaw.trim() || generateRoomSlug();
      setP2pSearchState({ status: 'searching', slug });
      const client = await connectP2PRoom(slug, false);
      const deadline = Date.now() + 6000;
      while (Date.now() < deadline) {
        if (p2pRef.current !== client) return;
        if (client.getConnectedPeerCount() > 0 || stateRef.current.players.length > 1) {
          setP2pSearchState(null);
          return;
        }
        await new Promise((r) => window.setTimeout(r, 200));
      }
      if (p2pRef.current === client && client.getConnectedPeerCount() === 0 && stateRef.current.players.length <= 1) {
        await handleLeaveP2P();
        setP2pSearchState({ status: 'not_found', slug });
      } else {
        setP2pSearchState(null);
      }
    },
    [connectP2PRoom, handleLeaveP2P]
  );

  const connectCloudRoom = useCallback(
    async (slugRaw: string, isCreator: boolean) => {
      const serverUrl = cloudServerUrl.trim();
      if (!serverUrl) {
        showToast('Enter your Cloudflare Worker URL first (or set VITE_CLOUD_WS_URL).');
        return;
      }
      const slug = slugRaw.trim() || generateRoomSlug();
      if (p2pRef.current) {
        await p2pRef.current.leave();
        p2pRef.current = null;
      }
      if (cloudRef.current) {
        await cloudRef.current.leave();
        cloudRef.current = null;
      }
      if (!isCreator) {
        setP2pSearchState({ status: 'searching', slug });
      } else {
        setP2pSearchState(null);
      }

      const client = new CloudRoomClient(slug, serverUrl, profileRef.current, {
        onState: (nextState, events) => {
          applyServerState(nextState, events);
          reconcileOwnProfileFromState(nextState);
        },
        onSoundboard: (msg) => {
          soundEngine.playSoundboardClip(msg.soundId);
          const clip = getSoundboardClip(msg.soundId);
          if (clip) {
            setLastSoundBanner({ senderName: msg.senderName, label: clip.shortLabel, ts: msg.ts });
            showToast(`${clip.emoji} ${msg.senderName}: ${clip.label}`);
          }
        },
        onStatusChange: (status, count) => {
          setP2pStatus(status);
          setP2pPeerCount(count);
        },
        onError: (msg) => showToast(msg),
      });
      cloudRef.current = client;

      const res = await client.connect(isCreator);
      if (!res.ok) {
        cloudRef.current = null;
        if (res.reason === 'not_found') {
          setP2pSearchState({ status: 'not_found', slug });
        } else {
          setP2pSearchState(null);
          showToast('Could not reach Cloudflare Worker WebSocket.');
        }
        return;
      }

      setP2pSearchState(null);
      setRoomSlug(slug);
      setRoomHash(slug, 'cloud');
      setRejoinCandidate(null);
      setInP2PRoom(true);
    },
    [cloudServerUrl, showToast, applyServerState, reconcileOwnProfileFromState]
  );

  const handleCreateCloud = useCallback(
    (slugRaw: string) => {
      void connectCloudRoom(slugRaw, true);
    },
    [connectCloudRoom]
  );

  const handleJoinCloud = useCallback(
    (slugRaw: string) => {
      void connectCloudRoom(slugRaw, false);
    },
    [connectCloudRoom]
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

    if (cur.mode === 'cloud' && cloudRef.current) {
      setDiceStatusLabel('Rolling on server…');
      cloudRef.current.requestRoll(ap.id);
      return;
    }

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

  const handleTogglePenaltySound = useCallback(() => {
    setPenaltySoundEnabled((prev) => {
      const next = !prev;
      soundEngine.setPenaltySoundEnabled(next);
      return next;
    });
  }, []);

  const handlePlaySoundboard = useCallback(
    (soundId: string) => {
      const now = Date.now();
      if (now < soundCooldownUntil) return;
      const clip = getSoundboardClip(soundId);
      if (!clip) return;
      setSoundCooldownUntil(now + SOUNDBOARD_COOLDOWN_MS);
      soundEngine.playSoundboardClip(soundId);
      const senderName = profileRef.current.name || 'Player';
      setLastSoundBanner({ senderName, label: clip.shortLabel, ts: now });
      if (gameState.mode === 'p2p') {
        p2pRef.current?.broadcastSoundboard(soundId, profileRef.current.id, senderName);
      } else if (gameState.mode === 'cloud') {
        cloudRef.current?.broadcastSoundboard(soundId, profileRef.current.id, senderName);
      }
    },
    [soundCooldownUntil, gameState.mode]
  );

  const handleSetEventSound = useCallback(
    (slot: EventSoundSlot, soundId: string) => {
      const actorId =
        gameState.players.find((p) => p.id === profileRef.current.id)?.id ??
        actingPlayerId ??
        gameState.players[0]?.id;
      if (!actorId) return;
      applyAction({ type: 'SET_EVENT_SOUND', playerId: actorId, slot, soundId }, true);
    },
    [applyAction, gameState.players, actingPlayerId]
  );

  const handleCameraPreset = useCallback((preset: CameraPreset) => {
    if (preset !== 'topdown') {
      lastNonBirdPresetRef.current = preset;
    }
    setCameraPreset(preset);
    setCameraTrigger((prev) => prev + 1);
  }, []);

  const handleToggleBirdEye = useCallback(() => {
    setCameraPreset((prev) => {
      if (prev === 'topdown') {
        return lastNonBirdPresetRef.current || 'overview';
      }
      lastNonBirdPresetRef.current = prev;
      return 'topdown';
    });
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
    const kind = stateRef.current.mode === 'cloud' ? 'cloud' : 'room';
    const url = `${window.location.origin}${window.location.pathname}#${kind}=${encodeURIComponent(roomSlug)}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedInvite(true);
    window.setTimeout(() => setCopiedInvite(false), 1800);
  }, [roomSlug]);

  const handleReturnToLobby = useCallback(async () => {
    if (p2pRef.current) {
      await p2pRef.current.leave();
      p2pRef.current = null;
    }
    if (cloudRef.current) {
      await cloudRef.current.leave();
      cloudRef.current = null;
    }
    isReconnectingRef.current = false;
    clearActiveP2PSession();
    setInP2PRoom(false);
    setSelectedSpaceIndex(null);
    setTradeTarget(null);
    setRentPopup(null);
    setDiceStatusLabel(null);
    const nextSlug = generateRoomSlug();
    setRoomSlug(nextSlug);
    const fresh = createInitialGameState(nextSlug, 'p2p', gameState.houseRules);
    stateRef.current = fresh;
    setGameState(fresh);
  }, [gameState.houseRules]);

  const handleKeepLobby = useCallback(() => {
    const actorId =
      gameState.mode === 'local'
        ? (gameState.players[0]?.id ?? actingPlayerId)
        : profileRef.current.id;
    if (!actorId) return;
    setConfirmReturnOpen(false);
    setSelectedSpaceIndex(null);
    setTradeTarget(null);
    setRentPopup(null);
    setDiceStatusLabel(null);
    setDebtModalOpen(false);
    applyAction({ type: 'RETURN_TO_LOBBY', playerId: actorId, now: Date.now() }, true);
  }, [gameState.mode, gameState.players, actingPlayerId, applyAction]);

  const handleHostEndGame = useCallback(() => {
    const actorId =
      gameState.mode === 'local'
        ? (gameState.players[0]?.id ?? actingPlayerId)
        : profileRef.current.id;
    if (!actorId) return;
    setConfirmReturnOpen(false);
    setSelectedSpaceIndex(null);
    setTradeTarget(null);
    setRentPopup(null);
    setDiceStatusLabel(null);
    setDebtModalOpen(false);
    applyAction({ type: 'END_GAME', playerId: actorId, now: Date.now() }, true);
  }, [gameState.mode, gameState.players, actingPlayerId, applyAction]);

  const handlePlayAgain = useCallback(() => {
    if (gameState.mode === 'local') {
      const seats: LocalSeatConfig[] = gameState.players.map((p) => ({
        name: p.name,
        isBot: p.isBot,
        botDifficulty: p.botDifficulty,
      }));
      handleStartLocal(seats, gameState.houseRules);
    } else if (profileRef.current.id) {
      applyAction(
        {
          type: 'START_GAME',
          playerId: profileRef.current.id,
          seed: Date.now() & 0xfffffff,
          now: Date.now(),
        },
        true
      );
    }
  }, [gameState, handleStartLocal, applyAction]);

  const handleAuctionExpire = useCallback(() => {
    const cur = stateRef.current;
    if (!cur.activeAuction) return;
    if (cur.mode === 'p2p') {
      const me = cur.players.find((p) => p.id === profileRef.current.id);
      const host = cur.players.find((p) => p.isHost);
      if (!me?.isHost && host && host.connectionStatus === 'connected') {
        return;
      }
    }
    applyAction({ type: 'RESOLVE_AUCTION', now: Date.now() }, cur.mode === 'p2p');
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

  // Immediately clear movement lock if user switches to 2D or WebGL context is lost mid-hop
  useEffect(() => {
    if (!show3D && isAnimatingMove) {
      finishMovement();
    }
  }, [show3D, isAnimatingMove, finishMovement]);

  handleRollRef.current = handleRoll;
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
      {/* Live 3D Stage or 2D Fallback (unmount while in UNO to avoid dual WebGL contexts) */}
      {activeGame === 'vibepoly' && (show3D ? (
        <BoardStageCanvas
          gameState={gameState}
          events={eventBatch.events}
          eventVersion={eventBatch.version}
          debtHighlightIndices={debtHighlightIndices}
          heldTokenPositions={heldTokenPositions}
          graphicsTier={graphicsTier}
          cameraPreset={cameraPreset}
          cameraTrigger={cameraTrigger}
          titleOrbit={gameState.phase === 'lobby'}
          selectedSpaceIndex={selectedSpaceIndex}
          autoFollowMove={autoFollowMove}
          fastMode={fastMode}
          onSelectSpace={(idx) => setSelectedSpaceIndex(idx)}
          onWebGLContextLost={() => {
            setWebglLost(true);
            showToast('3D graphics context paused — switched to 2D view.');
          }}
          onMovementComplete={finishMovement}
        />
      ) : (
        <Board2DFallback
          state={gameState}
          debtHighlightIndices={debtHighlightIndices}
          selectedSpaceIndex={selectedSpaceIndex}
          onSelectSpace={(idx) => setSelectedSpaceIndex(idx)}
        />
      ))}

      {/* Lobby Overlay */}
      {activeGame === 'uno' && (
        <div className="fixed inset-0 z-50">
          <UnoShell
            profile={profile}
            cloudServerUrl={cloudServerUrl}
            initialRoomId={initialHashUno}
            onUpdateProfile={(patch) => handleUpdateProfile({ ...profile, ...patch })}
            onExitToVibePoly={() => {
              setActiveGame('vibepoly');
              if (typeof window !== 'undefined') {
                window.history.replaceState(null, '', window.location.pathname);
              }
            }}
          />
        </div>
      )}
      {activeGame === 'vibepoly' && gameState.phase === 'lobby' && (
        <>
          <div className="fixed top-3 left-3 z-40 flex items-center gap-1 p-1 rounded-full bg-[#151920]/90 border border-[#2D333D] shadow-lg">
            <button
              type="button"
              className="px-3 py-1 rounded-full text-xs font-semibold bg-[#D4A14A] text-[#151920]"
            >
              VibePoly
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveGame('uno');
                if (typeof window !== 'undefined' && !window.location.hash.startsWith('#uno')) {
                  window.history.replaceState(null, '', `${window.location.pathname}#uno`);
                }
              }}
              className="px-3 py-1 rounded-full text-xs font-black italic text-[#f6c416] hover:bg-white/10 transition cursor-pointer"
            >
              UNO
            </button>
          </div>
          <button
            type="button"
            onClick={() => setSoundboardOpen((prev) => !prev)}
            className="fixed top-3 right-3 z-40 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#151920]/90 border border-[#2D333D] text-xs font-semibold text-[#F2F4F7] hover:border-[#D4A14A] shadow-lg cursor-pointer"
          >
            <Volume2 className="w-3.5 h-3.5 text-[#D4A14A]" />
            <span>Soundboard</span>
          </button>
          <LobbyModal
          profile={profile}
          roomState={gameState}
          inP2PRoom={inP2PRoom}
          p2pStatus={p2pStatus}
          p2pPeerCount={p2pPeerCount}
          invitedSlug={initialHashRoom}
          invitedCloudSlug={initialHashCloud}
          roomSlug={roomSlug}
          p2pSearchState={p2pSearchState}
          cloudServerUrl={cloudServerUrl}
          onChangeCloudServerUrl={(url) => {
            setCloudServerUrl(url);
            saveCloudServerUrl(url);
          }}
          onClearP2PSearch={() => setP2pSearchState(null)}
          onUpdateProfile={handleUpdateProfile}
          onCreateP2P={handleCreateP2P}
          onJoinP2P={(slug) => void handleJoinP2P(slug)}
          onCreateCloud={handleCreateCloud}
          onJoinCloud={handleJoinCloud}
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
        </>
      )}

      {/* Active Match HUD */}
      {gameState.phase !== 'lobby' && (
        <>
          {/* Slim Top Status Strip */}
          {!hudHidden && (
            <header className="fixed top-[max(0.625rem,env(safe-area-inset-top))] md:top-2.5 left-1/2 -translate-x-1/2 z-20 max-w-[96vw] flex items-center gap-2 md:gap-3 px-2.5 md:px-3.5 py-1.5 rounded-xl bg-[#151920]/94 border border-[#2D333D] shadow-lg text-xs pointer-events-auto">
              <span className="font-display font-extrabold tracking-tight text-sm whitespace-nowrap">
                VibePoly <span className="text-[#D4A14A] hidden sm:inline">3D</span>
              </span>

              <span className="h-3.5 w-px bg-[#2D333D] shrink-0" />

              <span className="font-mono text-[#9DA5B4] tabular-nums whitespace-nowrap shrink-0">
                <span className="sm:hidden">T{gameState.turnNumber}</span>
                <span className="hidden sm:inline">Turn {gameState.turnNumber}</span>
              </span>

              {activePlayer && (
                <div className="flex items-center gap-1.5 min-w-0 whitespace-nowrap">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: activePlayer.accentColor }}
                  />
                  <span className="font-semibold text-[#F2F4F7] max-w-[96px] sm:max-w-none truncate">
                    {activePlayer.name}
                  </span>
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

              {isNetworkMode(gameState.mode) && (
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
                onClick={() => setSoundboardOpen((prev) => !prev)}
                title="Meme Soundboard"
                aria-label="Toggle Meme Soundboard"
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-md cursor-pointer transition-colors whitespace-nowrap ${
                  soundboardOpen
                    ? 'bg-[#D4A14A]/20 text-[#D4A14A]'
                    : 'bg-[#212630] text-[#CBD5E1] hover:text-[#F2F4F7]'
                }`}
              >
                <Volume2 className="w-3.5 h-3.5" />
                <span>Soundboard</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (gameState.phase === 'game_over') {
                    void handleReturnToLobby();
                  } else {
                    setConfirmReturnOpen(true);
                  }
                }}
                title="Return to Lobby"
                aria-label="Return to Lobby"
                className="p-1 rounded-md text-[#9DA5B4] hover:text-[#F2F4F7] hover:bg-[#212630] cursor-pointer"
              >
                <Home className="w-3.5 h-3.5" />
              </button>
            </header>
          )}

          {/* Portrait-Mobile Live Space Focus Strip + Toast Stack (hidden >= 768px) */}
          {!hudHidden && gameState.phase !== 'game_over' && (
            <div className="md:hidden fixed top-[max(3.6rem,calc(env(safe-area-inset-top)+3rem))] inset-x-0 z-20 flex flex-col items-center gap-2 px-3 pointer-events-none">
              {!assetsOpen &&
                !rosterOpen &&
                selectedSpaceIndex === null &&
                !tradeTarget &&
                !rentPopup &&
                !gameState.activeCard &&
                !debtModalOpen &&
                !gameState.pendingCasinoPlayerId &&
                !gameState.activeAuction &&
                !gameState.activeDisconnectVote &&
                incomingTrades.length === 0 && (
                  <MobileFocusSpaceCard
                    state={gameState}
                    actingPlayerId={actingPlayerId}
                    onInspect={(idx) => setSelectedSpaceIndex(idx)}
                    onTradeWithOwner={(ownerId, idx) =>
                      setTradeTarget({ toPlayerId: ownerId, initialRequestSpaceIndex: idx })
                    }
                  />
                )}
              {toast && (
                <div
                  role="status"
                  className="max-w-[92vw] text-center px-4 py-2 rounded-lg bg-[#1E242E] border border-[#D4A14A]/60 text-xs font-medium text-[#F2F4F7] shadow-xl pointer-events-none"
                >
                  {toast}
                </div>
              )}
            </div>
          )}

          {/* Sidebars / Mobile Bottom Sheets */}
          {!hudHidden && (
            <>
              {(assetsOpen || rosterOpen) && (
                <div
                  aria-hidden="true"
                  onClick={() => {
                    setAssetsOpen(false);
                    setRosterOpen(false);
                  }}
                  className="md:hidden fixed inset-0 z-[24] bg-black/55 pointer-events-auto"
                />
              )}

              <AssetsDrawer
                state={gameState}
                playerId={actingPlayerId}
                open={assetsOpen}
                onToggleOpen={toggleAssetsDrawer}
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
                onOpenTrade={(opponentId) => setTradeTarget({ toPlayerId: opponentId })}
              />

              <RosterTradeDrawer
                state={gameState}
                selfPlayerId={profile.id}
                isHost={isHostClient}
                open={rosterOpen}
                onToggleOpen={toggleRosterDrawer}
                onOpenTrade={(opponentId) => setTradeTarget({ toPlayerId: opponentId })}
                onProposeDisconnectPolicy={(targetPlayerId: string, policy: DisconnectPolicy) =>
                  applyAction(
                    {
                      type: 'PROPOSE_DISCONNECT_POLICY',
                      hostPlayerId: profile.id,
                      targetPlayerId,
                      proposedPolicy: policy,
                      now: Date.now(),
                    },
                    true
                  )
                }
                onEditQueuedTrade={(trade) =>
                  setTradeTarget({ toPlayerId: trade.toPlayerId, initialOffer: trade })
                }
                onCancelQueuedTrade={(tradeId) =>
                  actingPlayerId &&
                  applyAction(
                    {
                      type: 'RESPOND_TRADE',
                      playerId: actingPlayerId,
                      tradeId,
                      decision: 'cancel',
                      now: Date.now(),
                    },
                    true
                  )
                }
              />
            </>
          )}

          {/* Disconnect Policy Majority Vote Banner */}
          {!hudHidden && isNetworkMode(gameState.mode) && gameState.activeDisconnectVote && (() => {
            const vote = gameState.activeDisconnectVote;
            const target = gameState.players.find((p) => p.id === vote.targetPlayerId);
            const voters = getConnectedHumanVoterIds(gameState, vote.targetPlayerId);
            const needed = Math.floor(voters.length / 2) + 1;
            const yesCount = Object.values(vote.votes).filter((v) => v === vote.proposedPolicy).length;
            const canVote = voters.includes(profile.id);
            const myVote = vote.votes[profile.id];
            return (
              <div className="fixed top-14 left-1/2 -translate-x-1/2 z-30 w-[min(500px,94vw)] rounded-xl bg-[#1C212B]/96 border border-[#F59E0B]/70 shadow-2xl px-4 py-3 text-xs space-y-2 pointer-events-auto">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-display font-bold text-[#FEF3C7]">
                    Vote: {vote.proposedPolicy === 'bot_proxy' ? 'Hard Bot Proxy' : 'Skip Turns'} for {target?.name ?? 'Player'}
                  </span>
                  <span className="font-mono text-[11px] text-[#FCD34D]">
                    {yesCount}/{needed} needed
                  </span>
                </div>
                <p className="text-[11px] text-[#CBD5E1]">
                  Turns skip automatically while voting is open or tied. Real players only.
                </p>
                <div className="flex items-center justify-between gap-2">
                  {canVote ? (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          applyAction(
                            { type: 'CAST_DISCONNECT_VOTE', voterPlayerId: profile.id, vote: 'skip' },
                            true
                          )
                        }
                        className={`px-3 py-1 rounded-md font-semibold cursor-pointer border ${
                          myVote === 'skip'
                            ? 'bg-[#334155] border-[#94A3B8] text-white'
                            : 'bg-[#151920] border-[#2D333D] text-[#CBD5E1] hover:text-white'
                        }`}
                      >
                        Skip Turns
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          applyAction(
                            { type: 'CAST_DISCONNECT_VOTE', voterPlayerId: profile.id, vote: 'bot_proxy' },
                            true
                          )
                        }
                        className={`px-3 py-1 rounded-md font-semibold cursor-pointer border ${
                          myVote === 'bot_proxy'
                            ? 'bg-[#D4A14A] border-[#FDE047] text-[#16191F]'
                            : 'bg-[#151920] border-[#2D333D] text-[#FDE68A] hover:border-[#D4A14A]'
                        }`}
                      >
                        Hard Bot Proxy
                      </button>
                    </div>
                  ) : (
                    <span className="text-[11px] text-[#9DA5B4]">Waiting for votes…</span>
                  )}
                  {isHostClient && (
                    <button
                      type="button"
                      onClick={() =>
                        applyAction({ type: 'CANCEL_DISCONNECT_VOTE', hostPlayerId: profile.id }, true)
                      }
                      className="text-[11px] text-[#9DA5B4] hover:text-[#FCA5A5] cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </div>
            );
          })()}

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
                          summary.netForRecipient > 300
                            ? 'text-[#86EFAC]'
                            : summary.netForRecipient < -300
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
                          <div>{trade.offerWaivers}× Jail Pass ({formatMoney(500)} est.)</div>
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
                          <div>{trade.requestWaivers}× Jail Pass ({formatMoney(500)} est.)</div>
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

          {/* Prominent Centered Landed Property Decision Card */}
          {!isAnimatingMove &&
            !hudHidden &&
            gameState.phase === 'action' &&
            gameState.pendingBuySpaceIndex !== null &&
            isMyTurn &&
            selectedSpaceIndex === null &&
            !gameState.activeCard &&
            !rentPopup &&
            actingPlayerId && (
              <PropertyPromptBar
                state={gameState}
                onInspect={(idx) => setSelectedSpaceIndex(idx)}
                onBuy={() =>
                  applyAction(
                    { type: 'BUY_PROPERTY', playerId: actingPlayerId, now: Date.now() },
                    true
                  )
                }
                onDecline={() =>
                  applyAction(
                    { type: 'DECLINE_PROPERTY', playerId: actingPlayerId, now: Date.now() },
                    true
                  )
                }
              />
            )}

          {/* Auction Overlay Bar (waits until piece finishes hopping) */}
          {!isAnimatingMove && gameState.phase === 'auction' && gameState.activeAuction && actingPlayerId && (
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
            isAnimatingMove={isAnimatingMove}
            diceStatusLabel={diceStatusLabel}
            graphicsTier={graphicsTier}
            cameraPreset={cameraPreset}
            autoFollowMove={autoFollowMove}
            fastMode={fastMode}
            view2D={!show3D}
            muted={muted}
            hudHidden={hudHidden}
            actingPlayerCash={
              actingPlayerId
                ? (gameState.players.find((p) => p.id === actingPlayerId)?.cash ?? null)
                : null
            }
            pendingBadgeCount={
              incomingTrades.length + (gameState.activeDisconnectVote ? 1 : 0)
            }
            assetsOpen={assetsOpen}
            rosterOpen={rosterOpen}
            onToggleAssets={toggleAssetsDrawer}
            onToggleRoster={toggleRosterDrawer}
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
            onOpenDebtModal={() => setDebtModalOpen(true)}
            onSettleDebt={() =>
              actingPlayerId &&
              applyAction(
                { type: 'SETTLE_DEBT', playerId: actingPlayerId, now: Date.now() },
                true
              )
            }
            onToggleBirdEye={handleToggleBirdEye}
            onToggleAutoFollow={() =>
              setAutoFollowMove((prev) => {
                const next = !prev;
                saveAutoFollowPref(next);
                return next;
              })
            }
            onToggleFastMode={() =>
              setFastMode((prev) => {
                const next = !prev;
                saveFastModePref(next);
                return next;
              })
            }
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

      {/* Card Reveal Modal (waits until piece finishes hopping; observer-aware copy) */}
      {!isAnimatingMove && gameState.activeCard && (() => {
        const cardPlayer = gameState.players.find(
          (p) => p.id === gameState.activeCard!.playerId
        );
        const cardAutoCloseMs =
          cardPlayer && (cardPlayer.isBot || isBotProxiedPlayer(gameState, cardPlayer))
            ? fastMode ? 2800 : 4600
            : undefined;
        return (
          <CardModal
            key={`${gameState.activeCard.playerId}-${gameState.activeCard.card.id}-${gameState.turnNumber}`}
            activeCard={gameState.activeCard}
            viewerPlayerId={
              gameState.mode === 'local'
                ? gameState.activeCard.playerId
                : profile.id
            }
            players={gameState.players}
            autoCloseMs={cardAutoCloseMs}
            onDismiss={() =>
              applyAction(
                { type: 'DISMISS_CARD', playerId: actingPlayerId ?? gameState.activeCard!.playerId },
                isNetworkMode(gameState.mode)
              )
            }
          />
        );
      })()}

      {/* Dramatic Rent Payment Modal (waits until piece finishes hopping & any card reveal closes) */}
      {!isAnimatingMove && !gameState.activeCard && rentPopup && (() => {
        const rentSpace = gameState.spaces[rentPopup.spaceIndex];
        if (!rentSpace) return null;
        if (
          !shouldShowRentPopupForViewer(
            gameState,
            rentPopup.payerId,
            rentPopup.ownerId,
            profile.id
          )
        ) {
          return null;
        }
        const payer = gameState.players.find((p) => p.id === rentPopup.payerId);
        const owner = gameState.players.find((p) => p.id === rentPopup.ownerId);
        const viewerId =
          isNetworkMode(gameState.mode)
            ? profile.id
            : payer && !payer.isBot
              ? payer.id
              : owner && !owner.isBot
                ? owner.id
                : '';
        return (
          <RentModal
            key={rentPopup.id}
            data={rentPopup}
            space={rentSpace}
            players={gameState.players}
            viewerPlayerId={viewerId}
            autoCloseMs={6500}
            onDismiss={dismissRentPopup}
          />
        );
      })()}

      {/* Interactive Casino Dice Mini-Game (waits until piece finishes hopping) */}
      {!isAnimatingMove && gameState.pendingCasinoPlayerId && !gameState.activeCard && (() => {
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
                isNetworkMode(gameState.mode)
              );
              if (ok) {
                const won = chosenNumbers.includes(rolledDie);
                const isSelf =
                  gameState.mode === 'local' || casinoPlayer.id === profile.id;
                showToast(
                  won
                    ? `${isSelf ? 'You won' : `${casinoPlayer.name} won`} at the Casino! Rolled ${rolledDie}.`
                    : `${isSelf ? 'Casino miss' : `${casinoPlayer.name} missed at Casino`}: rolled ${rolledDie}.`
                );
              }
            }}
            onSkip={() =>
              applyAction(
                { type: 'SKIP_CASINO', playerId: casinoPlayer.id },
                isNetworkMode(gameState.mode)
              )
            }
          />
        );
      })()}

      {/* Dedicated Debt Settlement Modal (waits until piece finishes hopping) */}
      {!isAnimatingMove && gameState.phase === 'debt' && gameState.debt && debtModalOpen && (
        <DebtModal
          state={gameState}
          canAct={
            gameState.mode === 'local' ||
            gameState.debt.debtorId === profile.id
          }
          onSell={(idx) =>
            applyAction(
              { type: 'SELL_UPGRADE', playerId: gameState.debt!.debtorId, spaceIndex: idx },
              true
            )
          }
          onMortgage={(idx) =>
            applyAction(
              { type: 'MORTGAGE_PROPERTY', playerId: gameState.debt!.debtorId, spaceIndex: idx },
              true
            )
          }
          onSettleDebt={() =>
            applyAction(
              { type: 'SETTLE_DEBT', playerId: gameState.debt!.debtorId, now: Date.now() },
              true
            )
          }
          onDeclareBankruptcy={() =>
            applyAction(
              { type: 'DECLARE_BANKRUPTCY', playerId: gameState.debt!.debtorId, now: Date.now() },
              true
            )
          }
          onClose={() => setDebtModalOpen(false)}
        />
      )}

      {/* Host End Game / Return to Lobby Dialog */}
      {confirmReturnOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0C0F14]/70 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
          aria-label="End game or return to lobby"
        >
          <div className="vp-modal-in w-full max-w-[390px] rounded-2xl bg-[#151920] border border-[#2D333D] shadow-2xl p-5 space-y-4">
            <div className="space-y-1">
              <h2 className="font-display font-bold text-lg text-[#F2F4F7]">
                {isHostClient ? 'End current match?' : 'Leave current match?'}
              </h2>
              <p className="text-xs text-[#9DA5B4] leading-relaxed">
                {isHostClient
                  ? 'You can keep everyone in the current lobby, jump straight to final standings, or disband the room completely.'
                  : 'Leaving will disconnect you from this match and return you to the main menu.'}
              </p>
            </div>

            {isHostClient ? (
              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  onClick={handleHostEndGame}
                  className="w-full px-4 py-2.5 rounded-lg text-xs font-bold bg-[#D4A14A] text-[#16191F] hover:bg-[#E0B15E] cursor-pointer"
                >
                  End Match &amp; Show Standings
                </button>
                <button
                  type="button"
                  onClick={handleKeepLobby}
                  className="w-full px-4 py-2.5 rounded-lg text-xs font-semibold bg-[#212630] border border-[#2D333D] text-[#F2F4F7] hover:border-[#D4A14A]/60 cursor-pointer"
                >
                  Return to Lobby (Keep Players)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmReturnOpen(false);
                    void handleReturnToLobby();
                  }}
                  className="w-full px-4 py-2.5 rounded-lg text-xs font-bold bg-[#7F1D1D] text-[#FEE2E2] hover:bg-[#991B1B] cursor-pointer"
                >
                  Disband &amp; Main Menu
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReturnOpen(false)}
                  className="w-full px-4 py-2 rounded-lg text-xs font-semibold text-[#9DA5B4] hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmReturnOpen(false)}
                  className="px-3.5 py-2 rounded-lg text-xs font-semibold bg-[#262C37] text-[#CBD5E1] hover:text-white cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setConfirmReturnOpen(false);
                    void handleReturnToLobby();
                  }}
                  className="px-3.5 py-2 rounded-lg text-xs font-bold bg-[#DC2626] text-white hover:bg-[#EF4444] cursor-pointer"
                >
                  Leave Match
                </button>
              </div>
            )}
          </div>
        </div>
      )}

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
          onTradeWithOwner={(ownerId, idx) => {
            setSelectedSpaceIndex(null);
            setTradeTarget({ toPlayerId: ownerId, initialRequestSpaceIndex: idx });
          }}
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
          initialRequestSpaceIndex={tradeTarget.initialRequestSpaceIndex}
          isMyTurn={isMyTurn}
          isEditingQueued={tradeTarget.initialOffer?.status === 'queued'}
          onPropose={(offer, queue) => {
            if (tradeTarget.initialOffer?.status === 'queued') {
              applyAction(
                {
                  type: 'RESPOND_TRADE',
                  playerId: actingPlayerId,
                  tradeId: tradeTarget.initialOffer.id,
                  decision: 'cancel',
                  now: Date.now(),
                },
                true
              );
            }
            const ok = applyAction(
              {
                type: 'PROPOSE_TRADE',
                offer,
                id: `tr-${Date.now()}-${Math.floor(Math.random() * 1e5)}`,
                now: Date.now(),
                queue,
              },
              true
            );
            if (ok && queue) {
              showToast('Trade queued — it will auto-send when your turn starts.');
            }
          }}
          onClose={() => setTradeTarget(null)}
        />
      )}

      {/* Rejoin Last Active P2P Match Modal */}
      {rejoinCandidate && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#0C0F14]/75 backdrop-blur-[2px] p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Rejoin last match"
        >
          <div className="w-full max-w-[400px] rounded-2xl bg-[#151920] border-2 border-[#D4A14A]/80 shadow-2xl overflow-hidden text-center p-6 space-y-4">
            <h2 className="font-display font-extrabold text-xl text-[#F2F4F7]">
              Rejoin Last Match?
            </h2>
            <p className="text-xs text-[#CBD5E1] leading-relaxed">
              Your previous room{' '}
              <strong className="font-mono text-[#D4A14A]">#{rejoinCandidate.session.roomId}</strong>{' '}
              is still active (Turn {rejoinCandidate.snapshot.turnNumber},{' '}
              {rejoinCandidate.snapshot.players.length} players). Want to jump back in?
            </p>
            <div className="flex items-center justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  clearActiveP2PSession();
                  setRejoinCandidate(null);
                }}
                className="px-4 py-2 rounded-lg text-xs font-semibold bg-[#212630] border border-[#2D333D] text-[#CBD5E1] hover:text-white cursor-pointer"
              >
                Start Fresh
              </button>
              <button
                type="button"
                onClick={() =>
                  void handleJoinP2P(rejoinCandidate.session.roomId, rejoinCandidate.snapshot)
                }
                className="px-5 py-2 rounded-lg text-xs font-bold bg-[#D4A14A] text-[#16191F] hover:bg-[#E0B15E] cursor-pointer"
              >
                Rejoin Match
              </button>
            </div>
          </div>
        </div>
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
            <div className="px-5 py-4 border-t border-[#2D333D] space-y-2.5">
              {isHostClient ? (
                <>
                  <button
                    type="button"
                    data-start="true"
                    onClick={handlePlayAgain}
                    className="w-full flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-lg text-xs font-bold bg-[#D4A14A] text-[#16191F] hover:bg-[#E0B15E] cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>Rematch (Current Lobby)</span>
                  </button>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={handleKeepLobby}
                      className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-[#212630] border border-[#2D333D] text-[#F2F4F7] hover:border-[#D4A14A]/60 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Keep Lobby</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleReturnToLobby()}
                      className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-[#7F1D1D]/85 text-[#FEE2E2] hover:bg-[#991B1B] cursor-pointer"
                    >
                      <span>Disband &amp; Menu</span>
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="text-[11px] text-[#9DA5B4]">
                    Waiting for host to start a rematch or return the room to the lobby.
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleReturnToLobby()}
                    className="w-full flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#212630] border border-[#2D333D] text-[#CBD5E1] hover:text-[#F2F4F7] cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Main Menu</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      <SoundboardPane
        open={soundboardOpen}
        onClose={() => setSoundboardOpen(false)}
        cooldownUntil={soundCooldownUntil}
        penaltySoundEnabled={penaltySoundEnabled}
        onTogglePenaltySound={handleTogglePenaltySound}
        matchEventSounds={gameState.eventSounds}
        onSetEventSound={handleSetEventSound}
        onPlaySound={handlePlaySoundboard}
        lastPlayedBanner={lastSoundBanner}
      />

      {/* Repeat-offender integrity warning (host vote trigger) */}
      {repeatOffender && gameState.phase !== 'lobby' && gameState.phase !== 'game_over' && (
        <div className="fixed top-14 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 px-3 py-2 rounded-xl bg-[#7F1D1D]/95 border border-[#FCA5A5]/40 text-xs text-[#FEE2E2] shadow-xl">
          <span>
            <strong>{repeatOffender.playerName}</strong> sent {repeatOffender.count} invalid actions.
          </span>
          {isHostClient && (
            <>
              <button
                type="button"
                onClick={() => {
                  applyAction(
                    {
                      type: 'PROPOSE_DISCONNECT_POLICY',
                      hostPlayerId: profile.id,
                      targetPlayerId: repeatOffender.playerId,
                      proposedPolicy: 'skip',
                      now: Date.now(),
                    },
                    true
                  );
                  setRepeatOffender(null);
                }}
                className="px-2 py-1 rounded bg-[#991B1B] hover:bg-[#B91C1C] font-semibold cursor-pointer"
              >
                Vote Skip
              </button>
              <button
                type="button"
                onClick={() => {
                  applyAction(
                    {
                      type: 'PROPOSE_DISCONNECT_POLICY',
                      hostPlayerId: profile.id,
                      targetPlayerId: repeatOffender.playerId,
                      proposedPolicy: 'bot_proxy',
                      now: Date.now(),
                    },
                    true
                  );
                  setRepeatOffender(null);
                }}
                className="px-2 py-1 rounded bg-[#991B1B] hover:bg-[#B91C1C] font-semibold cursor-pointer"
              >
                Vote Bot Proxy
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => setRepeatOffender(null)}
            aria-label="Dismiss warning"
            className="p-0.5 text-[#FCA5A5] hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Brief Validation / Notification Toast (desktop/tablet >= 768px, plus lobby/hudHidden fallback on mobile) */}
      {toast && (
        <div
          role="status"
          className={`${
            gameState.phase !== 'lobby' && gameState.phase !== 'game_over' && !hudHidden
              ? 'hidden md:block'
              : 'block'
          } fixed top-[max(3.6rem,calc(env(safe-area-inset-top)+3rem))] bottom-auto md:top-auto md:bottom-18 left-1/2 -translate-x-1/2 z-50 max-w-[92vw] text-center px-4 py-2 rounded-lg bg-[#1E242E] border border-[#D4A14A]/60 text-xs font-medium text-[#F2F4F7] shadow-xl pointer-events-none`}
        >
          {toast}
        </div>
      )}
    </div>
  );
}
