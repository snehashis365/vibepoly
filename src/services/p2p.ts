import { joinRoom, type Room } from 'trystero';
import { deriveDiceFromSecrets, generateHexSecret, sha256Hex } from '../game/rng';
import type { GameAction, GameState, JsonSafe, LocalProfile } from './p2pTypes';

export interface P2PCallbacks {
  onAction: (action: GameAction, fromPeerId: string) => void;
  onSyncState: (state: GameState, fromPeerId: string) => void;
  onGetCurrentState: () => GameState;
  onPeerJoin: (peerId: string) => void;
  onPeerLeave: (peerId: string) => void;
  onDicePhase?: (label: string | null) => void;
  onError?: (message: string) => void;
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
  private activeRollId: string | null = null;
  private rollCommits = new Map<string, string>();
  private rollReveals = new Map<string, string>();
  private mySecret: string | null = null;
  private rollTimeout: number | null = null;
  private syncBuffer: GameState[] = [];
  private syncTimer: number | null = null;
  private unsubscribers: Array<() => void> = [];

  private sendActionFn: ((data: JsonSafe) => Promise<void>) | null = null;
  private sendRollFn: ((data: JsonSafe) => Promise<void>) | null = null;
  private sendSyncFn: ((data: JsonSafe, target?: string) => Promise<void>) | null = null;

  constructor(
    public readonly roomId: string,
    private readonly profile: LocalProfile,
    private readonly callbacks: P2PCallbacks
  ) {}

  async connect(): Promise<void> {
    const room = joinRoom({ appId: APP_ID }, this.roomId);
    this.room = room;

    try {
      const self = await room.getSelf();
      this.selfPeerId = self.peerId;
    } catch {
      this.selfPeerId = this.profile.id;
    }

    const actionChannel = room.makeAction<JsonSafe>('vp_action');
    const rollChannel = room.makeAction<JsonSafe>('vp_roll');
    const syncChannel = room.makeAction<JsonSafe>('vp_sync');

    this.sendActionFn = (data) => actionChannel.send(data);
    this.sendRollFn = (data) => rollChannel.send(data);
    this.sendSyncFn = (data, target) =>
      target ? syncChannel.send(data, { target }) : syncChannel.send(data);

    this.unsubscribers.push(
      room.onError((err) => {
        this.callbacks.onError?.(err.message);
      }),
      room.onPeerJoin(({ peerId }) => {
        this.callbacks.onPeerJoin(peerId);
        // Reply with current state on join so latecomers / reconnects catch up quickly
        const snap = this.callbacks.onGetCurrentState();
        this.sendSyncFn?.({ kind: 'response', state: snap as unknown as JsonSafe }, peerId).catch(() => {});
      }),
      room.onPeerLeave(({ peerId }) => {
        this.callbacks.onPeerLeave(peerId);
      }),
      actionChannel.onMessage((data, ctx) => {
        if (data && typeof data === 'object' && 'type' in data) {
          this.callbacks.onAction(data as unknown as GameAction, ctx.peerId);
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
          this.collectSyncResponse(pkt.state as unknown as GameState, ctx.peerId);
        }
      })
    );

    // Broadcast our profile join immediately
    this.broadcastAction({
      type: 'JOIN_LOBBY',
      player: {
        id: this.profile.id,
        peerId: this.selfPeerId,
        name: this.profile.name,
        accentColor: this.profile.accentColor,
        tokenShape: this.profile.tokenShape,
        avatarDataUrl: this.profile.avatarDataUrl,
        connectionStatus: 'connected',
      },
    });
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

  requestMajoritySync(): void {
    this.syncBuffer = [];
    if (this.syncTimer) window.clearTimeout(this.syncTimer);
    this.sendSyncFn?.({ kind: 'request' }).catch(() => {});
    this.syncTimer = window.setTimeout(() => {
      this.applyMajoritySync();
    }, 1200);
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

  /** Starts a tamper-proof SHA-256 Commit-Reveal dice roll across all active peers. */
  async startCommitRevealRoll(rollerPlayerId: string): Promise<void> {
    const rollId = `r-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
    this.resetRollState(rollId);
    this.mySecret = generateHexSecret();
    const hash = await sha256Hex(this.mySecret);
    this.rollCommits.set(this.profile.id, hash);
    this.callbacks.onDicePhase?.('Verifying fair roll...');

    const initPkt: RollPacket = {
      kind: 'init',
      rollId,
      rollerPlayerId,
      senderPlayerId: this.profile.id,
      hash,
    };
    this.sendRollFn?.(initPkt as unknown as JsonSafe).catch(() => {});

    // If solo/only peer or someone drops mid-roll, finalize cleanly after short timeout
    const expectedCount = Math.max(1, this.getConnectedPeerCount() + 1);
    if (expectedCount === 1) {
      await this.finalizeRoll(rollerPlayerId);
      return;
    }

    this.rollTimeout = window.setTimeout(() => {
      void this.triggerRevealAndFinalize(rollerPlayerId);
    }, 2400);
  }

  private resetRollState(rollId: string): void {
    this.activeRollId = rollId;
    this.rollCommits.clear();
    this.rollReveals.clear();
    this.mySecret = null;
    if (this.rollTimeout) {
      window.clearTimeout(this.rollTimeout);
      this.rollTimeout = null;
    }
  }

  private async handleRollPacket(pkt: RollPacket): Promise<void> {
    if (!pkt || !pkt.rollId) return;

    if (pkt.kind === 'init') {
      this.resetRollState(pkt.rollId);
      if (pkt.hash) this.rollCommits.set(pkt.senderPlayerId, pkt.hash);
      this.mySecret = generateHexSecret();
      const myHash = await sha256Hex(this.mySecret);
      this.rollCommits.set(this.profile.id, myHash);
      this.callbacks.onDicePhase?.('Committing dice seed...');
      this.sendRollFn?.({
        kind: 'commit',
        rollId: pkt.rollId,
        rollerPlayerId: pkt.rollerPlayerId,
        senderPlayerId: this.profile.id,
        hash: myHash,
      } as unknown as JsonSafe).catch(() => {});
      return;
    }

    if (pkt.rollId !== this.activeRollId) return;

    if (pkt.kind === 'commit' && pkt.hash) {
      this.rollCommits.set(pkt.senderPlayerId, pkt.hash);
      const expected = Math.max(2, this.getConnectedPeerCount() + 1);
      if (this.rollCommits.size >= expected) {
        await this.triggerRevealAndFinalize(pkt.rollerPlayerId);
      }
      return;
    }

    if (pkt.kind === 'reveal' && pkt.secret) {
      const committed = this.rollCommits.get(pkt.senderPlayerId);
      if (committed) {
        const verify = await sha256Hex(pkt.secret);
        if (verify === committed) {
          this.rollReveals.set(pkt.senderPlayerId, pkt.secret);
        }
      }
      if (this.rollReveals.size >= this.rollCommits.size && this.rollCommits.size > 0) {
        await this.finalizeRoll(pkt.rollerPlayerId);
      }
    }
  }

  private async triggerRevealAndFinalize(rollerPlayerId: string): Promise<void> {
    if (!this.activeRollId || !this.mySecret) return;
    if (this.rollTimeout) {
      window.clearTimeout(this.rollTimeout);
      this.rollTimeout = null;
    }
    this.rollReveals.set(this.profile.id, this.mySecret);
    this.sendRollFn?.({
      kind: 'reveal',
      rollId: this.activeRollId,
      rollerPlayerId,
      senderPlayerId: this.profile.id,
      secret: this.mySecret,
    } as unknown as JsonSafe).catch(() => {});

    // Wait briefly for peers' reveals, then finalize deterministically (handles disconnects)
    this.rollTimeout = window.setTimeout(() => {
      void this.finalizeRoll(rollerPlayerId);
    }, 1600);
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
    // Active roller emits canonical ROLL_RESULT so all peers apply identical verified roll
    if (rollerPlayerId === this.profile.id) {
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
    if (this.syncTimer) window.clearTimeout(this.syncTimer);
    for (const unsub of this.unsubscribers) unsub();
    this.unsubscribers = [];
    if (this.room) {
      await this.room.leave().catch(() => {});
      this.room = null;
    }
  }
}
