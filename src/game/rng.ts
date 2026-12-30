/** Deterministic Mulberry32 PRNG returning floats in [0, 1). */
export function createPrng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffleDeterministic<T>(items: readonly T[], seed: number): T[] {
  const rng = createPrng(seed);
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/** Generate a 256-bit hex secret using Web Crypto API (safe in browser & Node 22+). */
export function generateHexSecret(): string {
  const bytes = new Uint8Array(32);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Compute SHA-256 hex digest using Web Crypto API. */
export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', data);
  const bytes = new Uint8Array(hashBuffer);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Deterministically combine sorted Commit-Reveal secrets into two dice (1-6) + animation seed. */
export async function deriveDiceFromSecrets(
  secrets: string[]
): Promise<{ die1: number; die2: number; animSeed: number; combinedHash: string }> {
  const sorted = [...secrets].sort();
  const combinedHash = await sha256Hex(sorted.join('|'));
  const b0 = parseInt(combinedHash.slice(0, 8), 16) >>> 0;
  const b1 = parseInt(combinedHash.slice(8, 16), 16) >>> 0;
  const b2 = parseInt(combinedHash.slice(16, 24), 16) >>> 0;
  const die1 = (b0 % 6) + 1;
  const die2 = (b1 % 6) + 1;
  return { die1, die2, animSeed: b2, combinedHash };
}

/** Synchronous fast fallback hash for pure unit tests / local hotseat roll seeds. */
export function deriveSyncHashSeed(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

export function generateRoomSlug(): string {
  const words = [
    'brass',
    'amber',
    'atlas',
    'delta',
    'ridge',
    'haven',
    'prime',
    'metro',
    'plaza',
    'crest',
  ];
  const bytes = new Uint8Array(3);
  globalThis.crypto.getRandomValues(bytes);
  const w = words[bytes[0] % words.length];
  const num = ((bytes[1] << 8) | bytes[2]) % 9000 + 1000;
  return `${w}-${num}`;
}
