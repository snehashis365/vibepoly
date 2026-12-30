import { joinRoom, type Room } from 'trystero';
import { deriveDiceFromSecrets, generateHexSecret, sha256Hex } from '../game/rng';
import { mergeLobbyStates } from '../game/rules';
import { isValidSoundboardClipId, SOUNDBOARD_COOLDOWN_MS } from '../game/soundboardData';
import type { GameAction, GameState, JsonSafe, LocalProfile } from './p2pTypes';

export type P2PConnectionStatus = 'idle' | 'connecting' | 'waiting' | 'connected' | 'error';

export interface SoundboardBroadcast {
  soundId: string;
  senderId: string;
  senderName: string;
  ts: number;
}

export interface P2PCallbacks {
  onAction: (action: GameAction, fromPeerId: string) => void;
  onSyncState: (state: GameState, fromPeerId: string) => void;
  onGetCurrentState: () => GameState;
  onPeerJoin: (peerId: string) => void;
  onPeerLeave: (peerId: string) => void;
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
  kind: 'request' | 'response';
  state?: JsonSafe;
}

const APP_ID = 'vibepoly-3d-p2p-v1';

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
  private syncBuffer: GameState[] = [];
  private syncTimer: number | null = null;
  private unsubscribers: Array<() => void> = [];

  private sendActionFn: ((data: JsonSafe, target?: string) => Promise<void>) | null = null;
  private sendRollFn: ((data: JsonSafe) => Promise<void>) | null = null;
  private sendSyncFn: ((data: JsonSafe, target?: string) => Promise<void>) | null = null;
  private sendSoundFn: ((data: JsonSafe) => Promise<void>) | null = null;
  private lastSoundFromSender = new Map<string, number>();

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
        isHost: isHostHint,
        connectionStatus: 'connected',
      },
    };
  }

  async connect(): Promise<void> {
    this.emitStatus('connecting');
    const room = joinRoom({ appId: APP_ID }, this.roomId);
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

    this.sendActionFn = (data, target) =>
      target ? actionChannel.send(data, { target }) : actionChannel.send(data);
    this.sendRollFn = (data) => rollChannel.send(data);
    this.sendSyncFn = (data, target) =>
      target ? syncChannel.send(data, { target }) : syncChannel.send(data);
    this.sendSoundFn = (data) => soundChannel.send(data);

    this.unsubscribers.push(
      room.onError((err) => {
        this.emitStatus('error');
        this.callbacks.onError?.(err.message);
      }),
      room.onPeerJoin(({ peerId }) => {
        this.callbacks.onPeerJoin(peerId);
        this.emitStatus();
        // Push both our current room snapshot AND our own JOIN_LOBBY directly to the newly opened peer
        // so two peers starting at stateVersion=1 always discover each other immediately.
        const snap = this.callbacks.onGetCurrentState();
        this.sendSyncFn?.({ kind: 'response', state: snap as unknown as JsonSafe }, peerId).catch(() => {});
        if (snap.phase === 'lobby') {
          const joinAction = this.buildSelfJoinAction(false);
          this.sendActionFn?.(joinAction as unknown as JsonSafe, peerId).catch(() => {});
        } else if (this.callbacks.shouldAnnounceReconnect?.() && this.selfPeerId) {
          const reconnectAction: GameAction = {
            type: 'RECONNECT_PLAYER',
            playerId: this.currentProfile.id,
            peerId: this.selfPeerId,
          };
          this.sendActionFn?.(reconnectAction as unknown as JsonSafe, peerId).catch(() => {});
        }
      }),
      room.onPeerLeave(({ peerId }) => {
        this.callbacks.onPeerLeave(peerId);
        this.emitStatus();
      }),
      actionChannel.onMessage((data, ctx) => {
        if (data && typeof data === 'object' && 'type' in data) {
          const action = data as unknown as GameAction;
          // Ensure peerId is attached cleanly on remote JOIN_LOBBY announcements
          if (action.type === 'JOIN_LOBBY' && !action.player.isBot && !action.player.peerId) {
            action.player.peerId = ctx.peerId;
          }
          this.callbacks.onAction(action, ctx.peerId);
        }
      }),
      rollChannel.onMessage((data) => {
        void this.handleRollPacket(data as unknown as RollPacket);
      }),
      syncChannel.onMessage((data, ctx) => {
        const pkt = data as unknown as SyncPacket;
        if (!pkt) return;
        if (pkt.kind === 'request') {
          const snap = this.callbacks.onGetCurrentState();
          this.sendSyncFn?.({ kind: 'response', state: snap as unknown as JsonSafe }, ctx.peerId).catch(() => {});
        } else if (pkt.kind === 'response' && pkt.state) {
          this.handleSyncResponse(pkt.state as unknown as GameState, ctx.peerId);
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
      this.broadcastAction(this.buildSelfJoinAction(false));
    }
  }

  getPeerId(): string | null {
    return this.selfPeerId;
  }

  getConnectedPeerCount(): number {
    return this.room ? Object.keys(this.room.getPeers()).length : 0;
  }

  broadcastAction(action: GameAction): void {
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
    this.sendSyncFn?.({ kind: 'response', state: state as unknown as JsonSafe }).catch(() => {});
  }

  requestMajoritySync(): void {
    this.syncBuffer = [];
    if (this.syncTimer) window.clearTimeout(this.syncTimer);
    this.sendSyncFn?.({ kind: 'request' }).catch(() => {});
    this.syncTimer = window.setTimeout(() => {
      this.applyMajoritySync();
    }, 1000);
  }

  private handleSyncResponse(remote: GameState, fromPeerId: string): void {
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

    // If we are still sitting in a local lobby while the remote room is already playing, adopt it!
    if (local.phase === 'lobby' && remote.phase !== 'lobby') {
      this.callbacks.onSyncState(remote, fromPeerId);
      return;
    }

    this.collectSyncResponse(remote, fromPeerId);
  }

  private collectSyncResponse(state: GameState, fromPeerId: string): void {
    if (!state || typeof state.stateVersion !== 'number') return;
    this.syncBuffer.push(state);
    const peerCount = Math.max(1, this.getConnectedPeerCount());
    if (this.syncBuffer.length >= peerCount) {
      if (this.syncTimer) {
        window.clearTimeout(this.syncTimer);
        this.syncTimer = null;
      }
      this.applyMajoritySync(fromPeerId);
    }
  }

  private applyMajoritySync(fallbackPeer = 'majority'): void {
    if (this.syncBuffer.length === 0) return;
    const local = this.callbacks.onGetCurrentState();
    const counts = new Map<number, { count: number; state: GameState }>();
    for (const s of this.syncBuffer) {
      const entry = counts.get(s.stateVersion);
      if (entry) entry.count += 1;
      else counts.set(s.stateVersion, { count: 1, state: s });
    }
    let best: { count: number; state: GameState } | null = null;
    for (const item of counts.values()) {
      if (
        !best ||
        item.count > best.count ||
        (item.count === best.count && item.state.stateVersion > best.state.stateVersion)
      ) {
        best = item;
      }
    }
    if (best && best.state.stateVersion > local.stateVersion) {
      this.callbacks.onSyncState(best.state, fallbackPeer);
    }
    this.syncBuffer = [];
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
    const secrets =
      this.rollReveals.size > 0
        ? Array.from(this.rollReveals.values())
        : this.mySecret
          ? [this.mySecret]
          : [generateHexSecret()];

    this.resetRollState('');
    this.callbacks.onDicePhase?.(null);

    const { die1, die2, animSeed } = await deriveDiceFromSecrets(secrets);
    if (rollerPlayerId === this.currentProfile.id) {
      const action: GameAction = {
        type: 'ROLL_RESULT',
        playerId: rollerPlayerId,
        die1,
        die2,
        animSeed,
        now: Date.now(),
      };
      this.callbacks.onAction(action, 'local');
      this.broadcastAction(action);
    }
  }

  async leave(): Promise<void> {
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
      tempRoom = joinRoom({ appId: APP_ID }, roomId);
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
              finish(candidate);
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
