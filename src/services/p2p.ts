import { getRelaySockets, joinRoom, type Room } from 'trystero';
import { deriveDiceFromSecrets, generateHexSecret, sha256Hex } from '../game/rng';
import { mergeLobbyStates } from '../game/rules';
import { isValidSoundboardClipId, SOUNDBOARD_COOLDOWN_MS } from '../game/soundboardData';
import {
  computeStateHash,
  replayAndVerifyLog,
  selectVerifiedMajorityState,
  type SyncCandidate,
} from '../game/stateHash';
import type {
  ActionEnvelope,
  GameAction,
  GameState,
  JsonSafe,
  LocalProfile,
} from './p2pTypes';

export type P2PConnectionStatus = 'idle' | 'connecting' | 'waiting' | 'connected' | 'error';

export interface SoundboardBroadcast {
  soundId: string;
  senderId: string;
  senderName: string;
  ts: number;
}

export interface SyncRejectNotice {
  reason: string;
  state: GameState;
  stateHash?: string;
  baseState?: GameState;
  actionLog?: ActionEnvelope[];
  fromPeerId: string;
}

export interface P2PCallbacks {
  onAction: (action: GameAction, fromPeerId: string, envelope?: ActionEnvelope) => Promise<void> | void;
  onSyncState: (state: GameState, fromPeerId: string) => void;
  onGetCurrentState: () => GameState;
  onGetSyncPayload?: () => {
    state: GameState;
    baseState: GameState | null;
    actionLog: ActionEnvelope[];
    baseHash?: string;
  };
  onEnvelopeSent?: (env: ActionEnvelope) => void;
  onSyncReject?: (notice: SyncRejectNotice) => void;
  onSyncWarning?: (message: string, fromPeerId?: string) => void;
  onPeerJoin: (peerId: string) => void;
  onPeerLeave: (peerId: string, explicitBye?: boolean) => void;
  onStatusChange?: (status: P2PConnectionStatus, peerCount: number) => void;
  onDicePhase?: (label: string | null) => void;
  onSoundboard?: (msg: SoundboardBroadcast) => void;
  onError?: (message: string) => void;
  shouldAnnounceReconnect?: () => boolean;
}

interface RollPacket {
  kind: 'init' | 'commit' | 'reveal';
  rollId: string;
  rollerPlayerId: string;
  senderPlayerId: string;
  hash?: string;
  secret?: string;
}

interface SyncPacket {
  kind: 'request' | 'response' | 'reject';
  state?: JsonSafe;
  stateHash?: string;
  baseState?: JsonSafe;
  actionLog?: ActionEnvelope[];
  reason?: string;
}

const APP_ID = 'vibepoly-3d-p2p-v1';
const HEARTBEAT_INTERVAL_MS = 3000;
const HEARTBEAT_TIMEOUT_MS = 10500;

const P2P_ROOM_CONFIG = {
  appId: APP_ID,
  relayRedundancy: 5,
  relayUrls: [
    'wss://relay.damus.io',
    'wss://nos.lol',
    'wss://relay.primal.net',
    'wss://relay.snort.social',
    'wss://nostr-pub.wellorder.net',
    'wss://relay.nostr.net',
    'wss://yabu.me',
  ],
  rtcConfig: {
    iceServers: [
      { urls: 'stun:stun.l.google.com:19302' },
      { urls: 'stun:stun1.l.google.com:19302' },
      { urls: 'stun:stun.cloudflare.com:3478' },
    ],
  },
};

export class P2PRoomClient {
  private room: Room | null = null;
  private selfPeerId: string | null = null;
  private currentProfile: LocalProfile;
  private activeRollId: string | null = null;
  private rollCommits = new Map<string, string>();
  private rollReveals = new Map<string, string>();
  private mySecret: string | null = null;
  private hasRevealed = false;
  private rollTimeout: number | null = null;
  private rollFallbackTimer: number | null = null;
  private syncBuffer: SyncCandidate[] = [];
  private syncTimer: number | null = null;
  private unsubscribers: Array<() => void> = [];
  private actionSendQueue: Promise<void> = Promise.resolve();
  private actionRecvQueue: Promise<void> = Promise.resolve();

  private sendActionFn: ((data: JsonSafe, target?: string) => Promise<void>) | null = null;
  private sendRollFn: ((data: JsonSafe) => Promise<void>) | null = null;
  private sendSyncFn: ((data: JsonSafe, target?: string) => Promise<void>) | null = null;
  private sendSoundFn: ((data: JsonSafe) => Promise<void>) | null = null;
  private lastSoundFromSender = new Map<string, number>();
  private lastRejectToPeer = new Map<string, number>();
  private lastRejectFromPeer = new Map<string, number>();
  private lastSyncRespToPeer = new Map<string, number>();
  private peerLastSeen = new Map<string, number>();
  private offlineTriggeredPeers = new Set<string>();
  private heartbeatTimer: number | null = null;
  private sendHbFn: ((data: JsonSafe) => Promise<void>) | null = null;

  constructor(
    public readonly roomId: string,
    profile: LocalProfile,
    private readonly callbacks: P2PCallbacks
  ) {
    this.currentProfile = { ...profile };
  }

  updateProfile(next: LocalProfile): void {
    this.currentProfile = { ...next };
  }

  private emitStatus(forced?: P2PConnectionStatus): void {
    const count = this.getConnectedPeerCount();
    const status: P2PConnectionStatus = forced ?? (count > 0 ? 'connected' : 'waiting');
    this.callbacks.onStatusChange?.(status, count);
  }

  private buildSelfJoinAction(isHostHint?: boolean): GameAction {
    const snap = this.callbacks.onGetCurrentState();
    const selfInRoom = snap.players.find((p) => p.id === this.currentProfile.id);
    return {
      type: 'JOIN_LOBBY',
      player: {
        id: this.currentProfile.id,
        peerId: this.selfPeerId,
        name: selfInRoom?.name || this.currentProfile.name || 'Player',
        accentColor: selfInRoom?.accentColor || this.currentProfile.accentColor,
        tokenShape: selfInRoom?.tokenShape || this.currentProfile.tokenShape,
        avatarDataUrl: this.currentProfile.avatarDataUrl,
        isHost: isHostHint ?? selfInRoom?.isHost ?? false,
        connectionStatus: 'connected',
      },
    };
  }

  async connect(): Promise<void> {
    this.emitStatus('connecting');
    const room = joinRoom(P2P_ROOM_CONFIG, this.roomId);
    this.room = room;

    try {
      const self = await room.getSelf();
      this.selfPeerId = self.peerId;
    } catch {
      this.selfPeerId = this.currentProfile.id;
    }

    const actionChannel = room.makeAction<JsonSafe>('vp_action');
    const rollChannel = room.makeAction<JsonSafe>('vp_roll');
    const syncChannel = room.makeAction<JsonSafe>('vp_sync');
    const soundChannel = room.makeAction<JsonSafe>('vp_sound');
    const hbChannel = room.makeAction<JsonSafe>('vp_hb');

    this.sendActionFn = (data, target) =>
      target ? actionChannel.send(data, { target }) : actionChannel.send(data);
    this.sendRollFn = (data) => rollChannel.send(data);
    this.sendSyncFn = (data, target) =>
      target ? syncChannel.send(data, { target }) : syncChannel.send(data);
    this.sendSoundFn = (data) => soundChannel.send(data);
    this.sendHbFn = (data) => hbChannel.send(data);

    const markSeen = (peerId: string) => {
      this.peerLastSeen.set(peerId, Date.now());
      this.offlineTriggeredPeers.delete(peerId);
    };

    const onPageHide = () => {
      this.sendHbFn?.({ playerId: this.currentProfile.id, bye: true }).catch(() => {});
    };
    if (typeof window !== 'undefined') {
      window.addEventListener('pagehide', onPageHide);
      this.unsubscribers.push(() => window.removeEventListener('pagehide', onPageHide));
    }

    this.heartbeatTimer = window.setInterval(() => {
      const now = Date.now();
      this.sendHbFn?.({ playerId: this.currentProfile.id, ts: now }).catch(() => {});
      for (const [peerId, lastSeen] of this.peerLastSeen.entries()) {
        if (now - lastSeen >= HEARTBEAT_TIMEOUT_MS && !this.offlineTriggeredPeers.has(peerId)) {
          this.offlineTriggeredPeers.add(peerId);
          this.peerLastSeen.delete(peerId);
          this.callbacks.onPeerLeave(peerId, false);
          this.emitStatus();
        }
      }
    }, HEARTBEAT_INTERVAL_MS);

    this.unsubscribers.push(
      room.onError((err) => {
        const sockets = Object.values(getRelaySockets());
        const hasLiveRelay = sockets.some(
          (ws) => ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)
        );
        if (this.getConnectedPeerCount() > 0 || hasLiveRelay) {
          this.emitStatus();
          return;
        }
        this.emitStatus('error');
        this.callbacks.onError?.(err.message);
      }),
      room.onPeerJoin(({ peerId }) => {
        markSeen(peerId);
        this.callbacks.onPeerJoin(peerId);
        this.emitStatus();
        // Push both our current room snapshot AND our own JOIN_LOBBY directly to the newly opened peer
        // so two peers starting at stateVersion=1 always discover each other immediately.
        void this.pushSyncResponse(peerId, true);
        const snap = this.callbacks.onGetCurrentState();
        if (snap.phase === 'lobby') {
          const joinAction = this.buildSelfJoinAction();
          this.sendActionFn?.(joinAction as unknown as JsonSafe, peerId).catch(() => {});
        } else if (this.callbacks.shouldAnnounceReconnect?.() && this.selfPeerId) {
          const reconnectAction: GameAction = {
            type: 'RECONNECT_PLAYER',
            playerId: this.currentProfile.id,
            peerId: this.selfPeerId,
          };
          this.broadcastAction(reconnectAction, snap, snap);
        }
      }),
      room.onPeerLeave(({ peerId }) => {
        if (!this.offlineTriggeredPeers.has(peerId)) {
          this.offlineTriggeredPeers.add(peerId);
          this.peerLastSeen.delete(peerId);
          this.callbacks.onPeerLeave(peerId, false);
          this.emitStatus();
        }
      }),
      hbChannel.onMessage((data, ctx) => {
        if (data && typeof data === 'object' && 'bye' in data && (data as { bye?: boolean }).bye === true) {
          if (!this.offlineTriggeredPeers.has(ctx.peerId)) {
            this.offlineTriggeredPeers.add(ctx.peerId);
            this.peerLastSeen.delete(ctx.peerId);
            this.callbacks.onPeerLeave(ctx.peerId, true);
            this.emitStatus();
          }
          return;
        }
        markSeen(ctx.peerId);
      }),
      actionChannel.onMessage((data, ctx) => {
        markSeen(ctx.peerId);
        this.actionRecvQueue = this.actionRecvQueue.then(async () => {
          if (!data || typeof data !== 'object') return;
          let action: GameAction;
          let envelope: ActionEnvelope | undefined;
          if ('action' in data && 'prevHash' in data && 'nextHash' in data) {
            envelope = data as unknown as ActionEnvelope;
            action = envelope.action;
          } else if ('type' in data) {
            action = data as unknown as GameAction;
          } else {
            return;
          }
          if (!action || typeof action !== 'object' || !('type' in action)) return;
          // Ensure peerId is attached cleanly on remote JOIN_LOBBY announcements
          if (action.type === 'JOIN_LOBBY' && !action.player.isBot && !action.player.peerId) {
            action.player.peerId = ctx.peerId;
          }
          await this.callbacks.onAction(action, ctx.peerId, envelope);
        }).catch(() => {});
      }),
      rollChannel.onMessage((data) => {
        void this.handleRollPacket(data as unknown as RollPacket);
      }),
      syncChannel.onMessage((data, ctx) => {
        const pkt = data as unknown as SyncPacket;
        if (!pkt) return;
        if (pkt.kind === 'request') {
          void this.pushSyncResponse(ctx.peerId, false);
        } else if (pkt.kind === 'response' && pkt.state) {
          void this.handleSyncResponse(pkt, ctx.peerId);
        } else if (pkt.kind === 'reject' && pkt.state) {
          const now = Date.now();
          const prev = this.lastRejectFromPeer.get(ctx.peerId) ?? 0;
          if (now - prev < 1500) return;
          this.lastRejectFromPeer.set(ctx.peerId, now);
          this.callbacks.onSyncReject?.({
            reason: pkt.reason || 'State mismatch reported by peer',
            state: pkt.state as unknown as GameState,
            stateHash: pkt.stateHash,
            baseState: pkt.baseState as unknown as GameState | undefined,
            actionLog: pkt.actionLog,
            fromPeerId: ctx.peerId,
          });
        }
      }),
      soundChannel.onMessage((data, ctx) => {
        if (!data || typeof data !== 'object') return;
        const msg = data as unknown as Partial<SoundboardBroadcast>;
        if (typeof msg.soundId !== 'string' || !isValidSoundboardClipId(msg.soundId)) return;
        const senderKey = typeof msg.senderId === 'string' && msg.senderId ? msg.senderId : ctx.peerId;
        const now = Date.now();
        const prev = this.lastSoundFromSender.get(senderKey) ?? 0;
        if (now - prev < SOUNDBOARD_COOLDOWN_MS - 150) return;
        this.lastSoundFromSender.set(senderKey, now);
        this.callbacks.onSoundboard?.({
          soundId: msg.soundId,
          senderId: senderKey,
          senderName: typeof msg.senderName === 'string' && msg.senderName ? msg.senderName : 'Player',
          ts: now,
        });
      })
    );

    this.emitStatus();

    // Announce immediately to any peers already present
    if (this.getConnectedPeerCount() > 0) {
      this.broadcastAction(this.buildSelfJoinAction());
    }
  }

  getPeerId(): string | null {
    return this.selfPeerId;
  }

  getConnectedPeerCount(): number {
    return this.room ? Object.keys(this.room.getPeers()).length : 0;
  }

  private async pushSyncResponse(targetPeerId: string, bypassRateLimit: boolean): Promise<void> {
    const now = Date.now();
    if (!bypassRateLimit) {
      const prev = this.lastSyncRespToPeer.get(targetPeerId) ?? 0;
      if (now - prev < 1500) return;
    }
    this.lastSyncRespToPeer.set(targetPeerId, now);

    const payload = this.callbacks.onGetSyncPayload?.() ?? {
      state: this.callbacks.onGetCurrentState(),
      baseState: null,
      actionLog: [],
    };
    const stateHash = await computeStateHash(payload.state);
    this.sendSyncFn?.(
      {
        kind: 'response',
        state: payload.state as unknown as JsonSafe,
        stateHash,
        ...(payload.baseState ? { baseState: payload.baseState as unknown as JsonSafe } : {}),
        ...(payload.actionLog.length > 0 ? { actionLog: payload.actionLog } : {}),
      } as unknown as JsonSafe,
      targetPeerId
    ).catch(() => {});
  }

  sendReject(targetPeerId: string, reason: string): void {
    const now = Date.now();
    const prev = this.lastRejectToPeer.get(targetPeerId) ?? 0;
    if (now - prev < 2000) return;
    this.lastRejectToPeer.set(targetPeerId, now);

    void (async () => {
      const payload = this.callbacks.onGetSyncPayload?.() ?? {
        state: this.callbacks.onGetCurrentState(),
        baseState: null,
        actionLog: [],
      };
      const stateHash = await computeStateHash(payload.state);
      await this.sendSyncFn?.(
        {
          kind: 'reject',
          reason,
          state: payload.state as unknown as JsonSafe,
          stateHash,
          ...(payload.baseState ? { baseState: payload.baseState as unknown as JsonSafe } : {}),
          ...(payload.actionLog.length > 0 ? { actionLog: payload.actionLog } : {}),
        } as unknown as JsonSafe,
        targetPeerId
      );
    })().catch(() => {});
  }

  broadcastAction(action: GameAction, prevState?: GameState, nextState?: GameState): void {
    if (prevState && nextState) {
      this.actionSendQueue = this.actionSendQueue
        .then(async () => {
          const prevHash = await computeStateHash(prevState);
          const nextHash = await computeStateHash(nextState);
          const env: ActionEnvelope = {
            action,
            version: nextState.stateVersion,
            prevHash,
            nextHash,
          };
          this.callbacks.onEnvelopeSent?.(env);
          await this.sendActionFn?.(env as unknown as JsonSafe);
        })
        .catch(() => {});
      return;
    }
    this.sendActionFn?.(action as unknown as JsonSafe).catch(() => {});
  }

  broadcastSoundboard(soundId: string, senderId: string, senderName: string): void {
    if (!isValidSoundboardClipId(soundId)) return;
    const pkt: SoundboardBroadcast = {
      soundId,
      senderId,
      senderName,
      ts: Date.now(),
    };
    this.sendSoundFn?.(pkt as unknown as JsonSafe).catch(() => {});
  }

  broadcastLobbySnapshot(state: GameState): void {
    void (async () => {
      const stateHash = await computeStateHash(state);
      await this.sendSyncFn?.({
        kind: 'response',
        state: state as unknown as JsonSafe,
        stateHash,
      });
    })().catch(() => {});
  }

  requestMajoritySync(): void {
    this.syncBuffer = [];
    if (this.syncTimer) window.clearTimeout(this.syncTimer);
    this.sendSyncFn?.({ kind: 'request' }).catch(() => {});
    this.syncTimer = window.setTimeout(() => {
      void this.applyMajoritySync();
    }, 1000);
  }

  private async handleSyncResponse(pkt: SyncPacket, fromPeerId: string): Promise<void> {
    const remote = pkt.state as unknown as GameState;
    if (!remote || typeof remote.stateVersion !== 'number') return;
    const local = this.callbacks.onGetCurrentState();

    // During lobby phase, deterministically merge rosters immediately instead of dropping equal versions
    if (local.phase === 'lobby' && remote.phase === 'lobby') {
      const merged = mergeLobbyStates(local, remote);
      const changed =
        merged.stateVersion !== local.stateVersion ||
        merged.players.length !== local.players.length ||
        merged.players.some(
          (p, i) =>
            p.id !== local.players[i]?.id ||
            p.name !== local.players[i]?.name ||
            p.accentColor !== local.players[i]?.accentColor ||
            p.tokenShape !== local.players[i]?.tokenShape ||
            p.isHost !== local.players[i]?.isHost
        );
      if (changed) {
        this.callbacks.onSyncState(merged, fromPeerId);
        // Share merged state back if we gained players remote didn't know about
        if (merged.players.length > remote.players.length) {
          this.broadcastLobbySnapshot(merged);
        }
      }
      return;
    }

    const candidate: SyncCandidate = {
      state: remote,
      stateHash: pkt.stateHash,
      baseState: pkt.baseState as unknown as GameState | undefined,
      actionLog: pkt.actionLog,
      fromPeerId,
    };

    // If we are still sitting in a local lobby while the remote room is already playing,
    // verify the candidate before adopting it.
    if (local.phase === 'lobby' && remote.phase !== 'lobby') {
      const decision = await selectVerifiedMajorityState(local, [candidate]);
      if (decision.rejectedPeers.length > 0) {
        this.callbacks.onSyncWarning?.(
          `Rejected unverified live match snapshot (${decision.rejectedPeers[0].reason})`,
          fromPeerId
        );
        return;
      }
      if (decision.chosenState) {
        this.callbacks.onSyncState(decision.chosenState, fromPeerId);
      }
      return;
    }

    this.collectSyncResponse(candidate);
  }

  private collectSyncResponse(candidate: SyncCandidate): void {
    this.syncBuffer.push(candidate);
    const peerCount = Math.max(1, this.getConnectedPeerCount());
    if (this.syncBuffer.length >= peerCount) {
      if (this.syncTimer) {
        window.clearTimeout(this.syncTimer);
        this.syncTimer = null;
      }
      void this.applyMajoritySync();
    }
  }

  private async applyMajoritySync(): Promise<void> {
    if (this.syncBuffer.length === 0) return;
    const candidates = this.syncBuffer;
    this.syncBuffer = [];
    const payload = this.callbacks.onGetSyncPayload?.();
    const local = payload?.state ?? this.callbacks.onGetCurrentState();
    const decision = await selectVerifiedMajorityState(local, candidates, payload?.baseHash);
    for (const rej of decision.rejectedPeers) {
      this.callbacks.onSyncWarning?.(`Rejected sync from peer (${rej.reason})`, rej.peerId);
    }
    if (decision.chosenState) {
      this.callbacks.onSyncState(decision.chosenState, 'majority');
    }
  }

  /** Clears any in-flight commit-reveal dice state (e.g. when ROLL_RESULT arrives). */
  clearPendingRoll(): void {
    if (!this.activeRollId) return;
    this.resetRollState('');
    this.callbacks.onDicePhase?.(null);
  }

  /** Starts a tamper-proof SHA-256 Commit-Reveal dice roll across all active peers. */
  async startCommitRevealRoll(rollerPlayerId: string): Promise<void> {
    if (this.activeRollId) return;
    const rollId = `r-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
    this.resetRollState(rollId);
    const secret = generateHexSecret();
    this.mySecret = secret;
    this.callbacks.onDicePhase?.('Verifying fair roll...');
    const hash = await sha256Hex(secret);
    if (this.activeRollId !== rollId) return;
    this.rollCommits.set(this.currentProfile.id, hash);

    const initPkt: RollPacket = {
      kind: 'init',
      rollId,
      rollerPlayerId,
      senderPlayerId: this.currentProfile.id,
      hash,
    };
    this.sendRollFn?.(initPkt as unknown as JsonSafe).catch(() => {});

    const expectedCount = Math.max(1, this.getConnectedPeerCount() + 1);
    if (expectedCount === 1) {
      await this.finalizeRoll(rollerPlayerId);
      return;
    }

    this.rollTimeout = window.setTimeout(() => {
      void this.triggerRevealAndFinalize(rollerPlayerId);
    }, 2000);

    // Hard safety net so the roller never stays stuck if peers drop
    this.rollFallbackTimer = window.setTimeout(() => {
      void this.finalizeRoll(rollerPlayerId);
    }, 3800);
  }

  private resetRollState(rollId: string): void {
    this.activeRollId = rollId || null;
    this.rollCommits.clear();
    this.rollReveals.clear();
    this.mySecret = null;
    this.hasRevealed = false;
    if (this.rollTimeout) {
      window.clearTimeout(this.rollTimeout);
      this.rollTimeout = null;
    }
    if (this.rollFallbackTimer) {
      window.clearTimeout(this.rollFallbackTimer);
      this.rollFallbackTimer = null;
    }
  }

  private async handleRollPacket(pkt: RollPacket): Promise<void> {
    if (!pkt || !pkt.rollId) return;

    if (pkt.kind === 'init') {
      const rollId = pkt.rollId;
      this.resetRollState(rollId);
      if (pkt.hash) this.rollCommits.set(pkt.senderPlayerId, pkt.hash);
      const secret = generateHexSecret();
      this.mySecret = secret;
      this.callbacks.onDicePhase?.('Committing dice seed...');
      const myHash = await sha256Hex(secret);
      if (this.activeRollId !== rollId) return;
      this.rollCommits.set(this.currentProfile.id, myHash);
      this.sendRollFn?.({
        kind: 'commit',
        rollId,
        rollerPlayerId: pkt.rollerPlayerId,
        senderPlayerId: this.currentProfile.id,
        hash: myHash,
      } as unknown as JsonSafe).catch(() => {});

      // Safety timeout so non-roller peers never stay stuck on "Committing dice seed..."
      this.rollFallbackTimer = window.setTimeout(() => {
        if (this.activeRollId === rollId) {
          this.clearPendingRoll();
        }
      }, 3600);
      return;
    }

    const rollId = pkt.rollId;
    if (rollId !== this.activeRollId) return;

    if (pkt.kind === 'commit' && pkt.hash) {
      this.rollCommits.set(pkt.senderPlayerId, pkt.hash);
      const expected = Math.max(2, this.getConnectedPeerCount() + 1);
      if (!this.hasRevealed && this.rollCommits.size >= expected) {
        await this.triggerRevealAndFinalize(pkt.rollerPlayerId);
      }
      return;
    }

    if (pkt.kind === 'reveal' && pkt.secret) {
      const committed = this.rollCommits.get(pkt.senderPlayerId);
      if (committed) {
        const verify = await sha256Hex(pkt.secret);
        if (this.activeRollId !== rollId) return;
        if (verify === committed) {
          this.rollReveals.set(pkt.senderPlayerId, pkt.secret);
        }
      }
      if (!this.hasRevealed) {
        await this.triggerRevealAndFinalize(pkt.rollerPlayerId);
      }
      if (this.activeRollId !== rollId) return;
      if (this.rollReveals.size >= this.rollCommits.size && this.rollCommits.size > 0) {
        await this.finalizeRoll(pkt.rollerPlayerId);
      }
    }
  }

  private async triggerRevealAndFinalize(rollerPlayerId: string): Promise<void> {
    if (!this.activeRollId || !this.mySecret || this.hasRevealed) return;
    this.hasRevealed = true;
    if (this.rollTimeout) {
      window.clearTimeout(this.rollTimeout);
      this.rollTimeout = null;
    }
    this.rollReveals.set(this.currentProfile.id, this.mySecret);
    this.sendRollFn?.({
      kind: 'reveal',
      rollId: this.activeRollId,
      rollerPlayerId,
      senderPlayerId: this.currentProfile.id,
      secret: this.mySecret,
    } as unknown as JsonSafe).catch(() => {});

    this.rollTimeout = window.setTimeout(() => {
      void this.finalizeRoll(rollerPlayerId);
    }, 1400);
  }

  private async finalizeRoll(rollerPlayerId: string): Promise<void> {
    if (!this.activeRollId) return;

    // Capture commit-reveal maps before resetting roll state so ROLL_RESULT carries a verifiable proof
    const commits: Record<string, string> = {};
    const reveals: Record<string, string> = {};
    for (const [id, hash] of this.rollCommits.entries()) {
      commits[id] = hash;
    }
    for (const [id, secret] of this.rollReveals.entries()) {
      if (commits[id]) {
        reveals[id] = secret;
      }
    }
    if (Object.keys(reveals).length === 0 && this.mySecret) {
      const selfId = this.currentProfile.id;
      if (!commits[selfId]) {
        commits[selfId] = await sha256Hex(this.mySecret);
      }
      reveals[selfId] = this.mySecret;
    }

    const secrets = Object.values(reveals);
    this.resetRollState('');
    this.callbacks.onDicePhase?.(null);

    const { die1, die2, animSeed } = await deriveDiceFromSecrets(secrets);
    if (rollerPlayerId === this.currentProfile.id) {
      const prevState = this.callbacks.onGetCurrentState();
      const action: GameAction = {
        type: 'ROLL_RESULT',
        playerId: rollerPlayerId,
        die1,
        die2,
        animSeed,
        now: Date.now(),
        proof: { commits, reveals },
      };
      await this.callbacks.onAction(action, 'local');
      const nextState = this.callbacks.onGetCurrentState();
      if (nextState.stateVersion !== prevState.stateVersion) {
        this.broadcastAction(action, prevState, nextState);
      }
    }
  }

  sendHeartbeatNow(): void {
    this.sendHbFn?.({ playerId: this.currentProfile.id, ts: Date.now() }).catch(() => {});
  }

  async leave(): Promise<void> {
    if (this.heartbeatTimer) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    this.sendHbFn?.({ playerId: this.currentProfile.id, bye: true }).catch(() => {});
    if (this.rollTimeout) window.clearTimeout(this.rollTimeout);
    if (this.rollFallbackTimer) window.clearTimeout(this.rollFallbackTimer);
    if (this.syncTimer) window.clearTimeout(this.syncTimer);
    for (const unsub of this.unsubscribers) unsub();
    this.unsubscribers = [];
    this.emitStatus('idle');
    if (this.room) {
      await this.room.leave().catch(() => {});
      this.room = null;
    }
  }
}

/** Silently probes a P2P room to check whether a live match snapshot responds. */
export async function probeRoomLive(roomId: string, timeoutMs = 2800): Promise<GameState | null> {
  let tempRoom: Room | null = null;
  let settled = false;
  const unsubs: Array<() => void> = [];
  let timer: number | null = null;

  return new Promise<GameState | null>((resolve) => {
    const finish = (state: GameState | null) => {
      if (settled) return;
      settled = true;
      if (timer) window.clearTimeout(timer);
      for (const u of unsubs) {
        try {
          u();
        } catch {
          // ignore
        }
      }
      if (tempRoom) {
        tempRoom.leave().catch(() => {});
        tempRoom = null;
      }
      resolve(state);
    };

    try {
      tempRoom = joinRoom(P2P_ROOM_CONFIG, roomId);
      const syncChannel = tempRoom.makeAction<JsonSafe>('vp_sync');
      unsubs.push(
        tempRoom.onPeerJoin(({ peerId }) => {
          syncChannel.send({ kind: 'request' }, { target: peerId }).catch(() => {});
        }),
        syncChannel.onMessage((data) => {
          const pkt = data as unknown as SyncPacket;
          if (pkt && pkt.kind === 'response' && pkt.state) {
            const candidate = pkt.state as unknown as GameState;
            if (
              candidate &&
              candidate.roomId === roomId &&
              Array.isArray(candidate.spaces) &&
              candidate.spaces.length === 40 &&
              Array.isArray(candidate.players) &&
              candidate.phase !== 'game_over'
            ) {
              void (async () => {
                if (pkt.baseState && Array.isArray(pkt.actionLog)) {
                  const replay = await replayAndVerifyLog(
                    pkt.baseState as unknown as GameState,
                    pkt.actionLog,
                    pkt.stateHash
                  );
                  if (!replay.ok) return;
                } else if (pkt.stateHash) {
                  const actual = await computeStateHash(candidate);
                  if (actual !== pkt.stateHash) return;
                }
                finish(candidate);
              })();
            }
          }
        })
      );
      timer = window.setTimeout(() => finish(null), timeoutMs);
    } catch {
      finish(null);
    }
  });
}
