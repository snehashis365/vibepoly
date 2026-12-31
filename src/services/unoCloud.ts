import { isValidSoundboardClipId } from '../game/soundboardData';
import type { LocalProfile } from '../game/types';
import type { UnoAction, UnoClientView, UnoLogEvent } from '../uno/types';
import type { P2PConnectionStatus, SoundboardBroadcast } from './p2p';

export interface UnoCloudCallbacks {
  onState: (state: UnoClientView, events: UnoLogEvent[]) => void;
  onSoundboard?: (msg: SoundboardBroadcast) => void;
  onStatusChange?: (status: P2PConnectionStatus, peerCount: number) => void;
  onError?: (message: string) => void;
}

type UnoServerMsg =
  | { kind: 'state'; state: UnoClientView; events?: UnoLogEvent[] }
  | { kind: 'error'; error: string }
  | { kind: 'sound'; soundId: string; senderId: string; senderName: string; ts: number }
  | { kind: 'pong' };

export class UnoCloudClient {
  private ws: WebSocket | null = null;
  private pingTimer: number | null = null;
  private closed = false;

  constructor(
    public readonly roomId: string,
    private readonly baseUrl: string,
    private profile: LocalProfile,
    private readonly callbacks: UnoCloudCallbacks
  ) {}

  updateProfile(next: LocalProfile): void {
    this.profile = { ...next };
  }

  private toHttpBase(): string {
    return this.baseUrl.replace(/^wss:/i, 'https:').replace(/^ws:/i, 'http:');
  }

  private toWsBase(): string {
    return this.baseUrl.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:');
  }

  async connect(isCreator: boolean): Promise<{ ok: boolean; reason?: 'not_found' | 'unreachable' }> {
    if (!this.baseUrl) return { ok: false, reason: 'unreachable' };
    this.callbacks.onStatusChange?.('connecting', 0);

    if (!isCreator) {
      try {
        const res = await fetch(
          `${this.toHttpBase()}/uno/room/${encodeURIComponent(this.roomId)}?create=0`
        );
        if (res.status === 404) {
          this.callbacks.onStatusChange?.('idle', 0);
          return { ok: false, reason: 'not_found' };
        }
        if (!res.ok) {
          this.callbacks.onStatusChange?.('error', 0);
          return { ok: false, reason: 'unreachable' };
        }
      } catch {
        this.callbacks.onStatusChange?.('error', 0);
        return { ok: false, reason: 'unreachable' };
      }
    }

    return new Promise((resolve) => {
      let settled = false;
      const wsUrl = `${this.toWsBase()}/uno/room/${encodeURIComponent(this.roomId)}?create=${isCreator ? 1 : 0}`;
      let ws: WebSocket;
      try {
        ws = new WebSocket(wsUrl);
      } catch {
        this.callbacks.onStatusChange?.('error', 0);
        resolve({ ok: false, reason: 'unreachable' });
        return;
      }
      this.ws = ws;

      const timer = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          this.callbacks.onStatusChange?.('error', 0);
          resolve({ ok: false, reason: 'unreachable' });
        }
      }, 6000);

      ws.addEventListener('open', () => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve({ ok: true });
        }
        this.callbacks.onStatusChange?.('connected', 1);
        ws.send(JSON.stringify({ kind: 'join', profile: this.profile, isCreator }));
        this.pingTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ kind: 'ping' }));
          }
        }, 15000);
      });

      ws.addEventListener('message', (ev) => {
        if (typeof ev.data !== 'string') return;
        let msg: UnoServerMsg;
        try {
          msg = JSON.parse(ev.data) as UnoServerMsg;
        } catch {
          return;
        }
        if (msg.kind === 'state' && msg.state) {
          const connectedHumans = msg.state.players.filter(
            (p) => !p.isBot && p.id !== this.profile.id && p.connectionStatus === 'connected'
          ).length;
          this.callbacks.onStatusChange?.(
            connectedHumans > 0 ? 'connected' : 'waiting',
            connectedHumans
          );
          this.callbacks.onState(msg.state, msg.events ?? []);
        } else if (msg.kind === 'error') {
          this.callbacks.onError?.(msg.error);
        } else if (msg.kind === 'sound' && isValidSoundboardClipId(msg.soundId)) {
          this.callbacks.onSoundboard?.({
            soundId: msg.soundId,
            senderId: msg.senderId,
            senderName: msg.senderName,
            ts: msg.ts,
          });
        }
      });

      ws.addEventListener('close', () => {
        if (this.pingTimer) {
          window.clearInterval(this.pingTimer);
          this.pingTimer = null;
        }
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          resolve({ ok: false, reason: 'unreachable' });
        }
        if (!this.closed) {
          this.callbacks.onStatusChange?.('error', 0);
        }
      });

      ws.addEventListener('error', () => {
        if (!this.closed) {
          this.callbacks.onStatusChange?.('error', 0);
        }
      });
    });
  }

  sendAction(action: UnoAction): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ kind: 'action', action }));
  }

  broadcastSoundboard(soundId: string, senderId: string, senderName: string): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    if (!isValidSoundboardClipId(soundId)) return;
    this.ws.send(JSON.stringify({ kind: 'sound', soundId, senderId, senderName }));
  }

  async leave(): Promise<void> {
    this.closed = true;
    if (this.pingTimer) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.callbacks.onStatusChange?.('idle', 0);
  }
}
