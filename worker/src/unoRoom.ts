import { DurableObject } from 'cloudflare:workers';
import { isValidSoundboardClipId, SOUNDBOARD_COOLDOWN_MS } from '../../src/game/soundboardData';
import type { LocalProfile } from '../../src/game/types';
import { decideUnoBotAction } from '../../src/uno/bot';
import {
  createInitialUnoState,
  getActiveUnoPlayer,
  projectUnoStateForPlayer,
  unoReducer,
} from '../../src/uno/reducer';
import type { UnoAction, UnoLogEvent, UnoState } from '../../src/uno/types';

export interface UnoEnv {
  UNO_ROOMS: DurableObjectNamespace<UnoRoom>;
}

interface WsAttachment {
  playerId: string | null;
}

type UnoClientMsg =
  | { kind: 'join'; profile: LocalProfile; isCreator: boolean }
  | { kind: 'action'; action: UnoAction }
  | { kind: 'sound'; soundId: string; senderId: string; senderName: string }
  | { kind: 'ping' };

export class UnoRoom extends DurableObject<UnoEnv> {
  private stateCache: UnoState | null = null;
  private soundCooldowns = new Map<string, number>();

  constructor(ctx: DurableObjectState, env: UnoEnv) {
    super(ctx, env);
    this.ctx.storage.sql.exec(
      'CREATE TABLE IF NOT EXISTS uno_room_state (id INTEGER PRIMARY KEY, json TEXT NOT NULL)'
    );
  }

  private loadState(): UnoState | null {
    if (this.stateCache) return this.stateCache;
    const rows = this.ctx.storage.sql
      .exec<{ json: string }>('SELECT json FROM uno_room_state WHERE id = 1')
      .toArray();
    if (rows.length === 0) return null;
    try {
      this.stateCache = JSON.parse(rows[0].json) as UnoState;
      return this.stateCache;
    } catch {
      return null;
    }
  }

  private saveState(next: UnoState): void {
    this.stateCache = next;
    this.ctx.storage.sql.exec(
      'INSERT OR REPLACE INTO uno_room_state (id, json) VALUES (1, ?)',
      JSON.stringify(next)
    );
  }

  private sendProjectedState(ws: WebSocket, state: UnoState, events: UnoLogEvent[]): void {
    const att = (ws.deserializeAttachment() as WsAttachment | null) ?? { playerId: null };
    const view = projectUnoStateForPlayer(state, att.playerId);
    try {
      ws.send(JSON.stringify({ kind: 'state', state: view, events }));
    } catch {
      // Ignore broken sockets; close handler cleans them up
    }
  }

  private broadcastProjected(state: UnoState, events: UnoLogEvent[]): void {
    for (const ws of this.ctx.getWebSockets()) {
      this.sendProjectedState(ws, state, events);
    }
  }

  private broadcastRaw(payload: unknown, exclude?: WebSocket): void {
    const raw = JSON.stringify(payload);
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === exclude) continue;
      try {
        ws.send(raw);
      } catch {
        // ignore
      }
    }
  }

  private async scheduleNextAlarm(state: UnoState): Promise<void> {
    if (state.phase === 'lobby' || state.phase === 'round_over' || state.phase === 'game_over') {
      await this.ctx.storage.deleteAlarm();
      return;
    }
    const now = Date.now();
    let nextAt = Number.POSITIVE_INFINITY;

    // Give human players ~2.4s to press Catch before a bot does it
    if (
      state.unoCatchTargetId &&
      state.players.some((p) => p.isBot && p.id !== state.unoCatchTargetId)
    ) {
      const target = state.players.find((p) => p.id === state.unoCatchTargetId);
      nextAt = Math.min(nextAt, now + (target?.isBot ? 1800 : 2400));
    }

    const ap = getActiveUnoPlayer(state);
    if (ap?.isBot) {
      const lastEv = state.events[state.events.length - 1];
      const heavyLast =
        lastEv &&
        (lastEv.kind === 'draw2' ||
          lastEv.kind === 'wild4' ||
          lastEv.kind === 'stack' ||
          lastEv.kind === 'reverse' ||
          lastEv.kind === 'skip' ||
          (lastEv.kind === 'draw' && (lastEv.amount ?? 1) >= 2));
      const delay = state.drawnCardId ? 1250 : heavyLast ? 2400 : 1850;
      nextAt = Math.min(nextAt, now + delay);
    }

    if (state.turnDeadline) {
      nextAt = Math.min(nextAt, state.turnDeadline);
    }

    if (Number.isFinite(nextAt)) {
      await this.ctx.storage.setAlarm(Math.max(now + 180, nextAt));
    } else {
      await this.ctx.storage.deleteAlarm();
    }
  }

  private applyAndBroadcast(action: UnoAction, senderWs?: WebSocket): boolean {
    const cur = this.loadState();
    if (!cur) return false;
    const res = unoReducer(cur, action);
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
    this.broadcastProjected(res.state, res.newEvents);
    void this.scheduleNextAlarm(res.state);
    return true;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const roomId = url.searchParams.get('room') || 'uno-room';
    const isCreate = url.searchParams.get('create') === '1';

    let state = this.loadState();
    if (!state) {
      if (!isCreate) {
        return new Response(JSON.stringify({ error: 'UNO lobby not found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' },
        });
      }
      state = createInitialUnoState(roomId);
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
    this.sendProjectedState(server, state, []);

    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    if (typeof message !== 'string') return;
    let msg: UnoClientMsg;
    try {
      msg = JSON.parse(message) as UnoClientMsg;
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
      this.broadcastRaw(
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
        this.applyAndBroadcast({ type: 'SET_PLAYER_STATUS', playerId: p.id, status: 'connected' }, ws);
      } else if (cur.phase === 'lobby') {
        this.applyAndBroadcast(
          {
            type: 'JOIN_LOBBY',
            player: {
              id: p.id,
              name: p.name || 'Player',
              accentColor: p.accentColor,
              avatarDataUrl: p.avatarDataUrl,
              isHost: msg.isCreator && cur.players.length === 0,
            },
          },
          ws
        );
      } else {
        // Late observer / reconnect fallback
        this.sendProjectedState(ws, cur, []);
      }
      return;
    }

    if (msg.kind === 'action' && msg.action) {
      const att = (ws.deserializeAttachment() as WsAttachment | null) ?? { playerId: null };
      const senderId = att.playerId;
      const action = msg.action;

      if (senderId) {
        const sender = cur.players.find((p) => p.id === senderId);
        // Allow host to add/remove bots in lobby
        if (
          cur.phase === 'lobby' &&
          (action.type === 'JOIN_LOBBY' || action.type === 'LEAVE_LOBBY')
        ) {
          const isBotTarget =
            action.type === 'JOIN_LOBBY'
              ? Boolean(action.player.isBot)
              : Boolean(cur.players.find((p) => p.id === action.playerId)?.isBot);
          if (isBotTarget && !sender?.isHost) {
            ws.send(JSON.stringify({ kind: 'error', error: 'Only the host can manage bots.' }));
            return;
          }
        } else if ('playerId' in action && typeof action.playerId === 'string' && action.playerId !== senderId) {
          ws.send(JSON.stringify({ kind: 'error', error: 'Unauthorized action for seat.' }));
          return;
        }
      }

      this.applyAndBroadcast(action, ws);
    }
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    const att = (ws.deserializeAttachment() as WsAttachment | null) ?? { playerId: null };
    const playerId = att.playerId;
    if (!playerId) return;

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
      this.applyAndBroadcast({ type: 'SET_PLAYER_STATUS', playerId, status: 'reconnecting' });
    }
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws);
  }

  async alarm(): Promise<void> {
    const cur = this.loadState();
    if (!cur || cur.phase === 'lobby' || cur.phase === 'round_over' || cur.phase === 'game_over') {
      return;
    }
    const now = Date.now();

    const botAction = decideUnoBotAction(cur, now);
    if (botAction) {
      this.applyAndBroadcast(botAction);
      return;
    }

    if (cur.turnDeadline && now >= cur.turnDeadline) {
      this.applyAndBroadcast({ type: 'TURN_TIMEOUT', now });
      return;
    }

    await this.scheduleNextAlarm(cur);
  }
}
