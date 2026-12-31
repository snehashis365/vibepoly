import { DurableObject } from 'cloudflare:workers';
import { UnoRoom } from './unoRoom';
export { UnoRoom };
import { RULES_PRESETS } from '../../src/game/boardData';
import {
  decideBotAuctionAction,
  decideBotTradeResponse,
  decideBotTurnAction,
} from '../../src/game/bot';
import { gameReducer } from '../../src/game/reducer';
import {
  createInitialGameState,
  getActivePlayer,
  isBotProxiedPlayer,
} from '../../src/game/rules';
import {
  isValidSoundboardClipId,
  SOUNDBOARD_COOLDOWN_MS,
} from '../../src/game/soundboardData';
import type {
  GameAction,
  GameEvent,
  GameState,
  LocalProfile,
} from '../../src/game/types';

export interface Env {
  ROOMS: DurableObjectNamespace<VibePolyRoom>;
  UNO_ROOMS: DurableObjectNamespace<UnoRoom>;
}

interface WsAttachment {
  playerId: string | null;
}

type ClientMsg =
  | { kind: 'join'; profile: LocalProfile; isCreator: boolean }
  | { kind: 'action'; action: GameAction }
  | { kind: 'roll_request'; playerId: string }
  | { kind: 'sound'; soundId: string; senderId: string; senderName: string }
  | { kind: 'ping' };

function rollServerDice(): { die1: number; die2: number; animSeed: number } {
  const bytes = new Uint32Array(3);
  crypto.getRandomValues(bytes);
  return {
    die1: (bytes[0] % 6) + 1,
    die2: (bytes[1] % 6) + 1,
    animSeed: bytes[2] & 0xfffffff,
  };
}

export class VibePolyRoom extends DurableObject<Env> {
  private stateCache: GameState | null = null;
  private soundCooldowns = new Map<string, number>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.ctx.storage.sql.exec(
      'CREATE TABLE IF NOT EXISTS room_state (id INTEGER PRIMARY KEY, json TEXT NOT NULL)'
    );
  }

  private loadState(): GameState | null {
    if (this.stateCache) return this.stateCache;
    const rows = this.ctx.storage.sql
      .exec<{ json: string }>('SELECT json FROM room_state WHERE id = 1')
      .toArray();
    if (rows.length === 0) return null;
    try {
      this.stateCache = JSON.parse(rows[0].json) as GameState;
      return this.stateCache;
    } catch {
      return null;
    }
  }

  private saveState(next: GameState): void {
    this.stateCache = next;
    this.ctx.storage.sql.exec(
      'INSERT OR REPLACE INTO room_state (id, json) VALUES (1, ?)',
      JSON.stringify(next)
    );
  }

  private broadcast(payload: unknown, exclude?: WebSocket): void {
    const raw = JSON.stringify(payload);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === exclude) continue;
      try {
        ws.send(raw);
      } catch {
        // Ignore broken sockets; close handler cleans them up
      }
    }
  }

  private async scheduleNextAlarm(state: GameState): Promise<void> {
    if (state.phase === 'lobby' || state.phase === 'game_over') {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    const now = Date.now();
    let nextAt = Number.POSITIVE_INFINITY;

    // 1. Bot / bot-proxied actions
    const hasBotTrade = state.pendingTrades.some(
      (t) =>
        t.status === 'pending' &&
        state.players.some(
          (p) =>
            p.id === t.toPlayerId &&
            (p.isBot || isBotProxiedPlayer(state, p)) &&
            !p.bankrupt
        )
    );
    if (hasBotTrade) {
      nextAt = Math.min(nextAt, now + 950);
    }

    if (state.phase === 'auction' && state.activeAuction) {
      const botBid = decideBotAuctionAction(state, now);
      if (botBid) {
        nextAt = Math.min(nextAt, now + 700);
      }
      nextAt = Math.min(nextAt, state.activeAuction.endsAt);
    }

    const ap = getActivePlayer(state);
    if (ap && (ap.isBot || isBotProxiedPlayer(state, ap)) && !ap.bankrupt) {
      const delayMs = state.activeCard
        ? 6400
        : state.phase === 'rolling'
          ? 1100
          : 1750;
      nextAt = Math.min(nextAt, now + delayMs);
    }

    if (state.turnDeadline) {
      nextAt = Math.min(nextAt, state.turnDeadline);
    }

    if (Number.isFinite(nextAt)) {
      await this.ctx.storage.setAlarm(Math.max(now + 150, nextAt));
    } else {
      await this.ctx.storage.deleteAlarm();
    }
  }

  private applyAndBroadcast(action: GameAction, senderWs?: WebSocket): boolean {
    const cur = this.loadState();
    if (!cur) return false;
    const res = gameReducer(cur, action);
    if (res.error) {
      if (senderWs) {
        try {
          senderWs.send(JSON.stringify({ kind: 'error', error: res.error }));
        } catch {
          // ignore
        }
      }
      return false;
    }
    this.saveState(res.state);
    this.broadcast({ kind: 'state', state: res.state, events: res.events });
    void this.scheduleNextAlarm(res.state);
    return true;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const roomId = url.searchParams.get('room') || 'room';
    const isCreate = url.searchParams.get('create') === '1';

    let state = this.loadState();
    if (!state) {
      if (!isCreate) {
        return new Response(JSON.stringify({ error: 'Lobby not found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
        });
      }
      state = createInitialGameState(roomId, 'cloud', RULES_PRESETS.classic);
      this.saveState(state);
    }

    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response(JSON.stringify({ ok: true, roomId, phase: state.phase }), {
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
      });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ playerId: null } satisfies WsAttachment);
    server.send(JSON.stringify({ kind: 'state', state, events: [] as GameEvent[] }));

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== 'string') return;
    let msg: ClientMsg;
    try {
      msg = JSON.parse(message) as ClientMsg;
    } catch {
      return;
    }
    if (!msg || typeof msg !== 'object') return;

    if (msg.kind === 'ping') {
      ws.send(JSON.stringify({ kind: 'pong' }));
      return;
    }

    if (msg.kind === 'sound') {
      if (!isValidSoundboardClipId(msg.soundId)) return;
      const now = Date.now();
      const prev = this.soundCooldowns.get(msg.senderId) ?? 0;
      if (now - prev < SOUNDBOARD_COOLDOWN_MS - 150) return;
      this.soundCooldowns.set(msg.senderId, now);
      this.broadcast(
        {
          kind: 'sound',
          soundId: msg.soundId,
          senderId: msg.senderId,
          senderName: msg.senderName || 'Player',
          ts: now,
        },
        ws
      );
      return;
    }

    const cur = this.loadState();
    if (!cur) return;

    if (msg.kind === 'join') {
      const p = msg.profile;
      if (!p || !p.id) return;
      ws.serializeAttachment({ playerId: p.id } satisfies WsAttachment);
      const existing = cur.players.find((pl) => pl.id === p.id);
      if (existing) {
        this.applyAndBroadcast(
          { type: 'RECONNECT_PLAYER', playerId: p.id, peerId: p.id },
          ws
        );
      } else if (cur.phase === 'lobby') {
        this.applyAndBroadcast(
          {
            type: 'JOIN_LOBBY',
            player: {
              id: p.id,
              peerId: p.id,
              name: p.name || 'Player',
              accentColor: p.accentColor,
              tokenShape: p.tokenShape,
              avatarDataUrl: p.avatarDataUrl,
              isHost: msg.isCreator && cur.players.length === 0,
              connectionStatus: 'connected',
            },
          },
          ws
        );
      }
      return;
    }

    const att = (ws.deserializeAttachment() as WsAttachment | null) ?? { playerId: null };
    const senderId = att.playerId;

    if (msg.kind === 'roll_request') {
      const ap = getActivePlayer(cur);
      const sender = senderId ? cur.players.find((p) => p.id === senderId) : undefined;
      if (!ap || !sender) return;
      if (ap.id !== sender.id && !(sender.isHost && (ap.isBot || isBotProxiedPlayer(cur, ap)))) {
        ws.send(JSON.stringify({ kind: 'error', error: 'Not your turn to roll.' }));
        return;
      }
      const { die1, die2, animSeed } = rollServerDice();
      this.applyAndBroadcast(
        {
          type: 'ROLL_RESULT',
          playerId: ap.id,
          die1,
          die2,
          animSeed,
          now: Date.now(),
        },
        ws
      );
      return;
    }

    if (msg.kind === 'action' && msg.action) {
      const action = msg.action;
      if (senderId && cur.phase !== 'lobby') {
        const actorId =
          action.type === 'PROPOSE_TRADE'
            ? action.offer.fromPlayerId
            : 'playerId' in action && typeof action.playerId === 'string'
              ? action.playerId
              : 'voterPlayerId' in action && typeof action.voterPlayerId === 'string'
                ? action.voterPlayerId
                : 'hostPlayerId' in action && typeof action.hostPlayerId === 'string'
                  ? action.hostPlayerId
                  : null;
        if (actorId && actorId !== senderId) {
          const sender = cur.players.find((p) => p.id === senderId);
          const actor = cur.players.find((p) => p.id === actorId);
          const hostAllowed =
            sender?.isHost && actor && (actor.isBot || isBotProxiedPlayer(cur, actor));
          if (!hostAllowed) {
            ws.send(JSON.stringify({ kind: 'error', error: 'Unauthorized action for seat.' }));
            return;
          }
        }
      }
      this.applyAndBroadcast(action, ws);
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    const att = (ws.deserializeAttachment() as WsAttachment | null) ?? { playerId: null };
    const playerId = att.playerId;
    if (!playerId) return;

    // Ignore if the same player still has another active socket open
    const stillConnected = this.ctx.getWebSockets().some((other) => {
      if (other === ws) return false;
      const oAtt = other.deserializeAttachment() as WsAttachment | null;
      return oAtt?.playerId === playerId;
    });
    if (stillConnected) return;

    const cur = this.loadState();
    if (!cur) return;
    const player = cur.players.find((p) => p.id === playerId);
    if (!player) return;

    if (cur.phase === 'lobby') {
      this.applyAndBroadcast({ type: 'LEAVE_LOBBY', playerId });
    } else if (cur.phase !== 'game_over') {
      this.applyAndBroadcast({
        type: 'SET_PEER_STATUS',
        playerId,
        status: 'reconnecting',
        peerId: playerId,
      });
      const after = this.loadState();
      const host = after?.players.find((p) => p.isHost);
      if (
        after &&
        host &&
        !after.activeDisconnectVote &&
        !player.isBot &&
        !player.bankrupt
      ) {
        this.applyAndBroadcast({
          type: 'PROPOSE_DISCONNECT_POLICY',
          hostPlayerId: host.id,
          targetPlayerId: playerId,
          proposedPolicy: 'bot_proxy',
          now: Date.now(),
        });
      }
    }
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws);
  }

  async alarm(): Promise<void> {
    const cur = this.loadState();
    if (!cur || cur.phase === 'lobby' || cur.phase === 'game_over') return;
    const now = Date.now();

    // 1. Auction expiry
    if (cur.phase === 'auction' && cur.activeAuction && now >= cur.activeAuction.endsAt) {
      this.applyAndBroadcast({ type: 'RESOLVE_AUCTION', now });
      return;
    }

    // 2. Bot trade responses
    const botTrade = cur.pendingTrades.find(
      (t) =>
        t.status === 'pending' &&
        cur.players.some(
          (p) =>
            p.id === t.toPlayerId &&
            (p.isBot || isBotProxiedPlayer(cur, p)) &&
            !p.bankrupt
        )
    );
    if (botTrade) {
      const decision = decideBotTradeResponse(cur, botTrade, now);
      if (decision) {
        this.applyAndBroadcast(decision);
        return;
      }
    }

    // 3. Bot auction bids
    if (cur.phase === 'auction' && cur.activeAuction) {
      const bid = decideBotAuctionAction(cur, now);
      if (bid) {
        this.applyAndBroadcast(bid);
        return;
      }
    }

    // 4. Bot / proxied active turn
    const ap = getActivePlayer(cur);
    if (ap && (ap.isBot || isBotProxiedPlayer(cur, ap)) && !ap.bankrupt) {
      const next = decideBotTurnAction(cur, now);
      if (next === 'ROLL') {
        const { die1, die2, animSeed } = rollServerDice();
        this.applyAndBroadcast({
          type: 'ROLL_RESULT',
          playerId: ap.id,
          die1,
          die2,
          animSeed,
          now,
        });
        return;
      }
      if (next) {
        this.applyAndBroadcast(next);
        return;
      }
    }

    // 5. Turn timeout
    if (cur.turnDeadline && now >= cur.turnDeadline) {
      this.applyAndBroadcast({ type: 'TURN_TIMEOUT', now });
      return;
    }

    await this.scheduleNextAlarm(cur);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, OPTIONS',
          'Access-Control-Allow-Headers': '*',
        },
      });
    }
    const url = new URL(request.url);
    const unoMatch = url.pathname.match(/^\/uno\/room\/([a-zA-Z0-9_-]+)/);
    if (unoMatch) {
      const unoRoomId = unoMatch[1];
      const id = env.UNO_ROOMS.idFromName(unoRoomId);
      const stub = env.UNO_ROOMS.get(id);
      const forwardUrl = new URL(request.url);
      forwardUrl.searchParams.set('room', unoRoomId);
      return stub.fetch(new Request(forwardUrl.toString(), request));
    }
    const match = url.pathname.match(/^\/room\/([a-zA-Z0-9_-]+)/);
    const roomId = match?.[1] || url.searchParams.get('room');
    if (!roomId) {
      return new Response(JSON.stringify({ ok: true, service: 'vibepoly-cloud' }), {
        headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
      });
    }
    const id = env.ROOMS.idFromName(roomId);
    const stub = env.ROOMS.get(id);
    const forwardUrl = new URL(request.url);
    forwardUrl.searchParams.set('room', roomId);
    return stub.fetch(new Request(forwardUrl.toString(), request));
  },
};
