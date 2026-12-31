import { UNO_COLORS, type UnoCard, type UnoColor, type UnoRules } from './types';

/** Official 108-card UNO deck. */
export function createOfficialUnoDeck(): UnoCard[] {
  const deck: UnoCard[] = [];
  let idx = 0;
  const nextId = (prefix: string) => `u-${prefix}-${idx++}`;

  for (const color of UNO_COLORS) {
    // One 0 per color
    deck.push({ id: nextId(`${color}-0`), color, kind: 'number', value: 0 });
    // Two of each 1..9
    for (let v = 1; v <= 9; v++) {
      deck.push({ id: nextId(`${color}-${v}`), color, kind: 'number', value: v });
      deck.push({ id: nextId(`${color}-${v}`), color, kind: 'number', value: v });
    }
    // Two Skip, two Reverse, two Draw Two
    for (let i = 0; i < 2; i++) {
      deck.push({ id: nextId(`${color}-skip`), color, kind: 'skip' });
      deck.push({ id: nextId(`${color}-rev`), color, kind: 'reverse' });
      deck.push({ id: nextId(`${color}-d2`), color, kind: 'draw2' });
    }
  }

  // Four Wild, four Wild Draw Four
  for (let i = 0; i < 4; i++) {
    deck.push({ id: nextId('wild'), color: 'wild', kind: 'wild' });
    deck.push({ id: nextId('wild4'), color: 'wild', kind: 'wild4' });
  }

  return deck;
}

/** Fisher-Yates shuffle using Web Crypto API for fair server shuffling. */
export function cryptoShuffle<T>(items: readonly T[]): T[] {
  const copy = [...items];
  if (copy.length <= 1) return copy;
  const bytes = new Uint32Array(copy.length);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 0xffffffff);
    }
  }
  for (let i = copy.length - 1; i > 0; i--) {
    const j = bytes[i] % (i + 1);
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function getCardPoints(card: UnoCard): number {
  if (card.kind === 'number') return card.value ?? 0;
  if (card.kind === 'skip' || card.kind === 'reverse' || card.kind === 'draw2') return 20;
  return 50; // wild or wild4
}

export function handPointValue(hand: readonly UnoCard[]): number {
  let total = 0;
  for (const c of hand) total += getCardPoints(c);
  return total;
}

export function isWildCard(card: UnoCard): boolean {
  return card.kind === 'wild' || card.kind === 'wild4';
}

export function isPowerCard(card: UnoCard): boolean {
  return card.kind !== 'number';
}

export function canPlayCard(
  card: UnoCard,
  topDiscard: UnoCard | null,
  activeColor: UnoColor,
  pendingDraw: number,
  pendingDrawSource: 'draw2' | 'wild4' | null,
  rules: UnoRules,
  handLength?: number
): boolean {
  if (!topDiscard) return true;

  // House rule: cannot finish the game by playing a power card as your last card
  if (rules.disallowPowerCardFinish && handLength === 1 && isPowerCard(card) && pendingDraw === 0) {
    return false;
  }

  // When a draw penalty is pending, only stacking cards are legal (if stacking enabled)
  if (pendingDraw > 0) {
    if (!rules.allowStacking) return false;
    if (pendingDrawSource === 'draw2') {
      return card.kind === 'draw2' || card.kind === 'wild4';
    }
    if (pendingDrawSource === 'wild4') {
      return card.kind === 'wild4';
    }
    return false;
  }

  // Wild and Wild Draw Four are always playable on a normal turn
  if (card.kind === 'wild' || card.kind === 'wild4') return true;

  // Color match
  if (card.color === activeColor) return true;

  // Number match
  if (card.kind === 'number' && topDiscard.kind === 'number' && card.value === topDiscard.value) {
    return true;
  }

  // Action symbol match
  if (card.kind !== 'number' && card.kind === topDiscard.kind) {
    return true;
  }

  return false;
}

export function hasMatchingColorCard(hand: readonly UnoCard[], color: UnoColor): boolean {
  return hand.some((c) => c.color === color);
}

export function formatCardLabel(card: UnoCard): string {
  const colorName =
    card.color === 'wild'
      ? ''
      : card.color.charAt(0).toUpperCase() + card.color.slice(1) + ' ';
  switch (card.kind) {
    case 'number':
      return `${colorName}${card.value ?? 0}`;
    case 'skip':
      return `${colorName}Skip`;
    case 'reverse':
      return `${colorName}Reverse`;
    case 'draw2':
      return `${colorName}+2`;
    case 'wild':
      return 'Wild';
    case 'wild4':
      return 'Wild +4';
  }
}

export function colorSortOrder(color: UnoColor | 'wild'): number {
  switch (color) {
    case 'red':
      return 0;
    case 'yellow':
      return 1;
    case 'green':
      return 2;
    case 'blue':
      return 3;
    case 'wild':
      return 4;
  }
}

export function cardKindSortOrder(card: UnoCard): number {
  if (card.kind === 'number') return card.value ?? 0;
  if (card.kind === 'skip') return 10;
  if (card.kind === 'reverse') return 11;
  if (card.kind === 'draw2') return 12;
  if (card.kind === 'wild') return 13;
  return 14;
}

export function sortUnoHand(hand: readonly UnoCard[]): UnoCard[] {
  return [...hand].sort((a, b) => {
    const cd = colorSortOrder(a.color) - colorSortOrder(b.color);
    if (cd !== 0) return cd;
    return cardKindSortOrder(a) - cardKindSortOrder(b);
  });
}

export function pickMostCommonColor(hand: readonly UnoCard[]): UnoColor {
  const counts: Record<UnoColor, number> = { red: 0, yellow: 0, green: 0, blue: 0 };
  for (const c of hand) {
    if (c.color !== 'wild') counts[c.color]++;
  }
  let best: UnoColor = 'red';
  let bestCount = -1;
  for (const col of UNO_COLORS) {
    if (counts[col] > bestCount) {
      bestCount = counts[col];
      best = col;
    }
  }
  return best;
}
