import { PLAYER_ACCENT_COLORS, TOKEN_OPTIONS } from '../game/boardData';
import { computeStateHash } from '../game/stateHash';
import type { GameState, GraphicsTier, LocalProfile } from '../game/types';

const PROFILE_KEY = 'vibepoly_profile_v1';
const SNAPSHOT_KEY = 'vibepoly_snapshot_v1';
const SNAPSHOT_HASH_KEY = 'vibepoly_snapshot_hash_v1';
const QUALITY_KEY = 'vibepoly_quality_v1';
const AUTO_FOLLOW_KEY = 'vibepoly_autofollow_v1';
const FAST_MODE_KEY = 'vibepoly_fastmode_v1';
const ACTIVE_SESSION_KEY = 'vibepoly_active_p2p_v1';
let snapshotSaveSeq = 0;

export interface ActiveP2PSession {
  roomId: string;
  playerId: string;
  playerName: string;
  turnNumber: number;
  savedAt: number;
}

function randomId(): string {
  const bytes = new Uint8Array(8);
  globalThis.crypto.getRandomValues(bytes);
  return 'p-' + Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function loadLocalProfile(): LocalProfile {
  try {
    const raw = localStorage.getItem(PROFILE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LocalProfile>;
      if (parsed.id && parsed.name) {
        return {
          id: parsed.id,
          name: parsed.name.slice(0, 20),
          accentColor: parsed.accentColor || PLAYER_ACCENT_COLORS[0],
          tokenShape: parsed.tokenShape || TOKEN_OPTIONS[0].id,
          avatarDataUrl: parsed.avatarDataUrl ?? null,
        };
      }
    }
  } catch {
    // ignore storage errors
  }
  const fresh: LocalProfile = {
    id: randomId(),
    name: 'Player',
    accentColor: PLAYER_ACCENT_COLORS[0],
    tokenShape: TOKEN_OPTIONS[0].id,
    avatarDataUrl: null,
  };
  saveLocalProfile(fresh);
  return fresh;
}

export function saveLocalProfile(profile: LocalProfile): void {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // ignore storage quota errors
  }
}

export function loadGraphicsTier(): GraphicsTier {
  try {
    const val = localStorage.getItem(QUALITY_KEY);
    if (val === 'auto' || val === 'high' || val === 'balanced' || val === 'eco') return val;
  } catch {
    // ignore
  }
  return 'auto';
}

export function saveGraphicsTier(tier: GraphicsTier): void {
  try {
    localStorage.setItem(QUALITY_KEY, tier);
  } catch {
    // ignore
  }
}

export function loadAutoFollowPref(): boolean {
  try {
    const val = localStorage.getItem(AUTO_FOLLOW_KEY);
    if (val === '0' || val === 'false') return false;
    if (val === '1' || val === 'true') return true;
  } catch {
    // ignore
  }
  return true;
}

export function saveAutoFollowPref(enabled: boolean): void {
  try {
    localStorage.setItem(AUTO_FOLLOW_KEY, enabled ? '1' : '0');
  } catch {
    // ignore
  }
}

export function loadFastModePref(): boolean {
  try {
    const val = localStorage.getItem(FAST_MODE_KEY);
    return val === '1' || val === 'true';
  } catch {
    // ignore
  }
  return false;
}

export function saveFastModePref(enabled: boolean): void {
  try {
    localStorage.setItem(FAST_MODE_KEY, enabled ? '1' : '0');
  } catch {
    // ignore
  }
}

export function saveGameSnapshot(state: GameState): void {
  const seq = ++snapshotSaveSeq;
  try {
    localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(state));
  } catch {
    // ignore
  }
  void computeStateHash(state)
    .then((hash) => {
      if (seq !== snapshotSaveSeq) return;
      try {
        localStorage.setItem(SNAPSHOT_HASH_KEY, hash);
      } catch {
        // ignore
      }
    })
    .catch(() => {});
}

export async function verifySavedSnapshot(state: GameState): Promise<boolean> {
  try {
    const storedHash = localStorage.getItem(SNAPSHOT_HASH_KEY);
    if (!storedHash) return true; // Legacy snapshot without companion hash
    const actual = await computeStateHash(state);
    return actual === storedHash;
  } catch {
    return false;
  }
}

export function loadGameSnapshot(expectedRoomId?: string): GameState | null {
  try {
    const raw = localStorage.getItem(SNAPSHOT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GameState;
    if (!parsed || !Array.isArray(parsed.spaces) || parsed.spaces.length !== 40) return null;
    if (expectedRoomId && parsed.roomId !== expectedRoomId) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearGameSnapshot(): void {
  snapshotSaveSeq += 1;
  try {
    localStorage.removeItem(SNAPSHOT_KEY);
    localStorage.removeItem(SNAPSHOT_HASH_KEY);
  } catch {
    // ignore
  }
}

export function saveActiveP2PSession(session: ActiveP2PSession): void {
  try {
    localStorage.setItem(ACTIVE_SESSION_KEY, JSON.stringify(session));
  } catch {
    // ignore
  }
}

export function loadActiveP2PSession(): ActiveP2PSession | null {
  try {
    const raw = localStorage.getItem(ACTIVE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ActiveP2PSession>;
    if (!parsed || !parsed.roomId || !parsed.playerId) return null;
    return {
      roomId: parsed.roomId,
      playerId: parsed.playerId,
      playerName: parsed.playerName || 'Player',
      turnNumber: typeof parsed.turnNumber === 'number' ? parsed.turnNumber : 1,
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
    };
  } catch {
    return null;
  }
}

export function clearActiveP2PSession(): void {
  try {
    localStorage.removeItem(ACTIVE_SESSION_KEY);
  } catch {
    // ignore
  }
}

/** Compresses an uploaded image file to a small 128x128 JPEG data URL for fast P2P broadcast. */
export async function compressAvatarFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose an image file.');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image.'));
      el.src = objectUrl;
    });
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable.');

    const scale = Math.max(size / img.width, size / img.height);
    const drawW = img.width * scale;
    const drawH = img.height * scale;
    const offsetX = (size - drawW) / 2;
    const offsetY = (size - drawH) / 2;
    ctx.drawImage(img, offsetX, offsetY, drawW, drawH);
    return canvas.toDataURL('image/jpeg', 0.72);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function exportGameJson(state: GameState): void {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `vibepoly-${state.roomId}-v${state.stateVersion}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export async function parseImportedGameJson(file: File): Promise<GameState> {
  const text = await file.text();
  const parsed = JSON.parse(text) as GameState;
  if (
    !parsed ||
    !Array.isArray(parsed.spaces) ||
    parsed.spaces.length !== 40 ||
    !Array.isArray(parsed.players)
  ) {
    throw new Error('Invalid VibePoly save file.');
  }
  return parsed;
}

export function getRoomIdFromHash(): string | null {
  if (typeof window === 'undefined') return null;
  const match = window.location.hash.match(/room=([a-zA-Z0-9_-]{3,40})/);
  return match ? match[1] : null;
}

export function getCloudRoomIdFromHash(): string | null {
  if (typeof window === 'undefined') return null;
  const match = window.location.hash.match(/cloud=([a-zA-Z0-9_-]{3,40})/);
  return match ? match[1] : null;
}

export function getUnoRoomIdFromHash(): string | null {
  if (typeof window === 'undefined') return null;
  const match = window.location.hash.match(/uno=([a-zA-Z0-9_-]{3,40})/);
  return match ? match[1] : null;
}

export function shouldOpenUnoFromUrl(): boolean {
  if (typeof window === 'undefined') return false;
  const hash = window.location.hash.toLowerCase();
  if (hash === '#uno' || hash.startsWith('#uno=') || hash.startsWith('#uno/')) return true;
  const params = new URLSearchParams(window.location.search);
  return params.get('game')?.toLowerCase() === 'uno';
}

export function setRoomHash(roomId: string, kind: 'room' | 'cloud' | 'uno' = 'room'): void {
  if (typeof window === 'undefined') return;
  const next = `#${kind}=${encodeURIComponent(roomId)}`;
  if (window.location.hash !== next) {
    window.history.replaceState(null, '', next);
  }
}
