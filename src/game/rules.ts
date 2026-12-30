import {
  BANK_STATEMENT_CARDS,
  BOARD_SPACES,
  MARKET_NEWS_CARDS,
  PLAYER_ACCENT_COLORS,
  RULES_PRESETS,
  TOKEN_OPTIONS,
} from './boardData';
import { GROUP_LABELS } from './boardData';
import { formatINR } from './currency';
import type {
  BotDifficulty,
  GameMode,
  GameState,
  HouseRules,
  PlayerState,
  PropertyGroup,
  SpaceState,
  TokenShape,
  TradeOffer,
} from './types';

export function createFreshSpaces(): SpaceState[] {
  return BOARD_SPACES.map((space) => ({
    ...space,
    ownerId: null,
    level: 0,
    mortgaged: false,
  }));
}

export function createInitialGameState(
  roomId: string,
  mode: GameMode = 'p2p',
  rules: HouseRules = RULES_PRESETS.classic
): GameState {
  return {
    roomId,
    mode,
    stateVersion: 1,
    phase: 'lobby',
    turnOrder: [],
    activePlayerIndex: 0,
    turnNumber: 1,
    doublesStreak: 0,
    hasRolledThisTurn: false,
    canRollAgain: false,
    lastDice: null,
    houseRules: { ...rules },
    cashbackPot: 0,
    spaces: createFreshSpaces(),
    players: [],
    marketNewsDeck: MARKET_NEWS_CARDS.map((c) => c.id),
    bankStatementDeck: BANK_STATEMENT_CARDS.map((c) => c.id),
    activeCard: null,
    activeAuction: null,
    debt: null,
    pendingTrades: [],
    eventLog: [],
    pendingRoll: null,
    winnerId: null,
    rngSeed: 1337,
    turnDeadline: null,
    pendingBuySpaceIndex: null,
    pendingCasinoPlayerId: null,
    lastCasinoResult: null,
    buildsThisTurn: 0,
    actionSeq: 0,
  };
}

export interface LocalSeatConfig {
  name: string;
  isBot?: boolean;
  botDifficulty?: BotDifficulty;
}

export function createLocalHotseatState(
  playerSeats: Array<string | LocalSeatConfig> = ['Alex', 'Sam', 'Maya', 'Jordan'],
  rules: HouseRules = RULES_PRESETS.classic,
  seed = 4242
): GameState {
  const base = createInitialGameState('local-table', 'local', rules);
  const players: PlayerState[] = playerSeats.slice(0, 8).map((seat, i) => {
    const cfg = typeof seat === 'string' ? { name: seat } : seat;
    const isBot = !!cfg.isBot;
    return {
      id: `local-p${i + 1}`,
      peerId: null,
      name: cfg.name.trim() || (isBot ? `Bot ${i + 1}` : `Player ${i + 1}`),
      accentColor: PLAYER_ACCENT_COLORS[i % PLAYER_ACCENT_COLORS.length],
      tokenShape: TOKEN_OPTIONS[i % TOKEN_OPTIONS.length].id,
      avatarDataUrl: null,
      cash: rules.startingCash,
      position: 0,
      inTaxAudit: false,
      auditTurns: 0,
      waiverCards: 0,
      bankrupt: false,
      connectionStatus: 'local',
      lastRoll: null,
      isHost: i === 0,
      isBot,
      botDifficulty: isBot ? cfg.botDifficulty ?? 'medium' : undefined,
    };
  });

  return {
    ...base,
    players,
    turnOrder: players.map((p) => p.id),
    activePlayerIndex: 0,
    phase: 'rolling',
    rngSeed: seed,
    eventLog: [
      {
        id: 'log-start',
        timestamp: 0,
        message: `Local match ready with ${players.length} players. ${players[0].name} rolls first.`,
        tone: 'neutral',
        actorColor: players[0].accentColor,
      },
    ],
  };
}

export function getActivePlayer(state: GameState): PlayerState | null {
  const activeId = state.turnOrder[state.activePlayerIndex];
  if (!activeId) return null;
  return state.players.find((p) => p.id === activeId) ?? null;
}

export function getPlayerById(state: GameState, playerId: string | null): PlayerState | null {
  if (!playerId) return null;
  return state.players.find((p) => p.id === playerId) ?? null;
}

export function getGroupSpaces(state: GameState, group: PropertyGroup): SpaceState[] {
  return state.spaces.filter((s) => s.kind === 'property' && s.group === group);
}

export function ownsFullGroup(state: GameState, playerId: string, group: PropertyGroup): boolean {
  const groupSpaces = getGroupSpaces(state, group);
  return groupSpaces.length > 0 && groupSpaces.every((s) => s.ownerId === playerId);
}

export function groupHasMortgaged(state: GameState, group: PropertyGroup): boolean {
  return getGroupSpaces(state, group).some((s) => s.mortgaged);
}

export function groupHasUpgrades(state: GameState, group: PropertyGroup): boolean {
  return getGroupSpaces(state, group).some((s) => s.level > 0);
}

export function canBuildOnSpace(
  state: GameState,
  playerId: string,
  spaceIndex: number
): { ok: boolean; reason?: string } {
  const space = state.spaces[spaceIndex];
  const player = getPlayerById(state, playerId);
  if (!space || !player || player.bankrupt) return { ok: false, reason: 'Invalid player or space' };
  if (space.kind !== 'property' || !space.group) return { ok: false, reason: 'Not upgradeable' };
  if (space.ownerId !== playerId) return { ok: false, reason: 'You do not own this brand' };
  if (!ownsFullGroup(state, playerId, space.group)) {
    return { ok: false, reason: 'Own the full color set first' };
  }
  if (groupHasMortgaged(state, space.group)) {
    return { ok: false, reason: 'Unmortgage all brands in this set first' };
  }
  if (space.level >= 5) return { ok: false, reason: 'Global HQ already built' };
  if (player.cash < space.buildCost) return { ok: false, reason: `Need $${space.buildCost}` };

  const allowMultiple = state.houseRules.allowMultipleBuildsPerTurn !== false;
  if (!allowMultiple && (state.buildsThisTurn ?? 0) >= 1) {
    return { ok: false, reason: 'Limit: 1 upgrade per turn' };
  }

  if (state.houseRules.evenBuildRule) {
    const minLevel = Math.min(...getGroupSpaces(state, space.group).map((s) => s.level));
    if (space.level > minLevel) {
      return { ok: false, reason: 'Build evenly across this set' };
    }
  }
  return { ok: true };
}

export function canSellOnSpace(
  state: GameState,
  playerId: string,
  spaceIndex: number
): { ok: boolean; reason?: string } {
  const space = state.spaces[spaceIndex];
  const player = getPlayerById(state, playerId);
  if (!space || !player || player.bankrupt) return { ok: false, reason: 'Invalid player or space' };
  if (space.kind !== 'property' || !space.group) return { ok: false, reason: 'No upgrades here' };
  if (space.ownerId !== playerId) return { ok: false, reason: 'Not your brand' };
  if (space.level <= 0) return { ok: false, reason: 'Nothing to sell' };

  if (state.houseRules.evenBuildRule) {
    const maxLevel = Math.max(...getGroupSpaces(state, space.group).map((s) => s.level));
    if (space.level < maxLevel) {
      return { ok: false, reason: 'Sell evenly across this set' };
    }
  }
  return { ok: true };
}

export function canMortgageSpace(
  state: GameState,
  playerId: string,
  spaceIndex: number
): { ok: boolean; reason?: string } {
  const space = state.spaces[spaceIndex];
  const player = getPlayerById(state, playerId);
  if (!space || !player || player.bankrupt) return { ok: false, reason: 'Invalid' };
  if (space.ownerId !== playerId) return { ok: false, reason: 'Not your brand' };
  if (space.mortgaged) return { ok: false, reason: 'Already mortgaged' };
  if (space.price <= 0) return { ok: false, reason: 'Cannot mortgage' };
  if (space.kind === 'property' && space.group && groupHasUpgrades(state, space.group)) {
    return { ok: false, reason: 'Sell upgrades in this set first' };
  }
  return { ok: true };
}

export function getUnmortgageCost(space: SpaceState): number {
  return space.mortgageValue + Math.ceil(space.mortgageValue / 10);
}

export function canUnmortgageSpace(
  state: GameState,
  playerId: string,
  spaceIndex: number
): { ok: boolean; reason?: string } {
  const space = state.spaces[spaceIndex];
  const player = getPlayerById(state, playerId);
  if (!space || !player || player.bankrupt) return { ok: false, reason: 'Invalid' };
  if (space.ownerId !== playerId) return { ok: false, reason: 'Not your brand' };
  if (!space.mortgaged) return { ok: false, reason: 'Not mortgaged' };
  const cost = getUnmortgageCost(space);
  if (player.cash < cost) return { ok: false, reason: `Need $${cost}` };
  return { ok: true };
}

export function canTradeSpace(state: GameState, playerId: string, spaceIndex: number): boolean {
  const space = state.spaces[spaceIndex];
  if (!space || space.ownerId !== playerId || space.price <= 0) return false;
  if (space.kind === 'property' && space.group && groupHasUpgrades(state, space.group)) {
    return false;
  }
  return true;
}

export function calculateRent(
  state: GameState,
  space: SpaceState,
  diceTotal: number,
  rentMultiplier = 1
): number {
  if (!space.ownerId || space.mortgaged) return 0;
  const owner = getPlayerById(state, space.ownerId);
  if (!owner || owner.bankrupt) return 0;
  if (owner.inTaxAudit && !state.houseRules.taxAuditRent) return 0;

  if (space.kind === 'property' && space.group) {
    let base = space.rent[space.level] ?? space.rent[0] ?? 0;
    if (space.level === 0 && ownsFullGroup(state, owner.id, space.group) && !groupHasMortgaged(state, space.group)) {
      base *= 2;
    }
    return base * rentMultiplier;
  }

  if (space.kind === 'payment') {
    const ownedCount = state.spaces.filter(
      (s) => s.kind === 'payment' && s.ownerId === owner.id && !s.mortgaged
    ).length;
    const base = space.rent[Math.max(0, ownedCount - 1)] ?? 2500;
    return base * rentMultiplier;
  }

  if (space.kind === 'courier') {
    const ownedCount = state.spaces.filter(
      (s) => s.kind === 'courier' && s.ownerId === owner.id && !s.mortgaged
    ).length;
    const factor = ownedCount >= 2 ? 10 : 4;
    return diceTotal * Math.max(factor, rentMultiplier > 1 ? rentMultiplier : factor) * 100;
  }

  return 0;
}

export function calculateNetWorth(state: GameState, playerId: string): number {
  const player = getPlayerById(state, playerId);
  if (!player || player.bankrupt) return 0;
  let total = player.cash;
  for (const s of state.spaces) {
    if (s.ownerId === playerId) {
      total += s.mortgaged ? Math.floor(s.mortgageValue * 0.5) : s.price;
      if (s.level > 0) {
        total += s.level * s.buildCost;
      }
    }
  }
  return total;
}

export function calculateLiquidatableValue(state: GameState, playerId: string): number {
  const player = getPlayerById(state, playerId);
  if (!player || player.bankrupt) return 0;
  let total = player.cash;
  for (const s of state.spaces) {
    if (s.ownerId === playerId) {
      if (s.level > 0) {
        total += s.level * Math.floor(s.buildCost / 2);
      }
      if (!s.mortgaged && s.price > 0) {
        total += s.mortgageValue;
      }
    }
  }
  return total;
}

/** Suggests upgrade sales and mortgages to help a player clear a debt fast. */
export function getDebtResolutionSuggestions(
  state: GameState,
  playerId: string
): { sellable: number[]; mortgageable: number[] } {
  const sellable: number[] = [];
  const mortgageable: number[] = [];
  for (const s of state.spaces) {
    if (s.ownerId !== playerId) continue;
    if (canSellOnSpace(state, playerId, s.index).ok) {
      sellable.push(s.index);
    }
    if (canMortgageSpace(state, playerId, s.index).ok) {
      mortgageable.push(s.index);
    }
  }
  return { sellable, mortgageable };
}

export function getAuctionStartBid(price: number, startPercent: number): number {
  const clamped = Math.max(10, Math.min(100, Math.round(startPercent / 10) * 10));
  return Math.max(1000, Math.round((price * clamped) / 100 / 1000) * 1000);
}

export const CASINO_MIN_BET = 1000;
export const CASINO_MAX_BET = 50000;

/** Total return multiplier based on how many numbers (1–3) are chosen on a 1–6 die roll. */
export function getCasinoMultiplier(pickCount: number): number {
  if (pickCount === 1) return 5;
  if (pickCount === 2) return 2.5;
  return 1.5;
}

/** Gross payout returned when a Casino pick matches the rolled die. */
export function calculateCasinoPayout(bet: number, pickCount: number): number {
  return Math.round(bet * getCasinoMultiplier(pickCount));
}

export function calculateCasinoWinChancePercent(pickCount: number): number {
  return Math.round((Math.max(1, Math.min(3, pickCount)) / 6) * 100);
}

export interface TradeValueSummary {
  offerTotal: number;
  requestTotal: number;
  offerPropValue: number;
  requestPropValue: number;
  offerWaiverValue: number;
  requestWaiverValue: number;
  /** Positive means sender gains value; negative means sender gives more value. */
  netForSender: number;
  /** Positive means recipient gains value; negative means recipient gives more value. */
  netForRecipient: number;
  completesForSender: string[];
  completesForRecipient: string[];
  fairnessLabel: 'Balanced' | 'Favors You' | 'Favors Them';
}

const JAIL_PASS_VALUE = 5000;

export function getSpaceTradeValue(space: SpaceState): number {
  return space.mortgaged ? Math.round(space.mortgageValue * 0.65) : space.price;
}

function getSetsCompletedByTrade(
  state: GameState,
  playerId: string,
  gainedIndices: number[],
  lostIndices: number[]
): string[] {
  const completed: string[] = [];
  const gainedSet = new Set(gainedIndices);
  const lostSet = new Set(lostIndices);
  const groups = new Set<PropertyGroup>();
  for (const idx of gainedIndices) {
    const s = state.spaces[idx];
    if (s?.kind === 'property' && s.group) groups.add(s.group);
  }
  for (const group of groups) {
    const members = getGroupSpaces(state, group);
    const alreadyOwned = members.every((m) => m.ownerId === playerId);
    if (alreadyOwned) continue;
    const ownsAfter = members.every(
      (m) => (m.ownerId === playerId && !lostSet.has(m.index)) || gainedSet.has(m.index)
    );
    if (ownsAfter) {
      completed.push(GROUP_LABELS[group]);
    }
  }
  return completed;
}

/** Summarizes total cash, deed, and Jail Pass value plus monopoly completions for trade comparisons. */
export function summarizeTradeValue(
  state: GameState,
  offer: Pick<
    TradeOffer,
    | 'fromPlayerId'
    | 'toPlayerId'
    | 'offerCash'
    | 'offerSpaces'
    | 'offerWaivers'
    | 'requestCash'
    | 'requestSpaces'
    | 'requestWaivers'
  >,
  viewerPerspective: 'sender' | 'recipient' = 'sender'
): TradeValueSummary {
  const offerPropValue = offer.offerSpaces.reduce((acc, idx) => {
    const s = state.spaces[idx];
    return acc + (s ? getSpaceTradeValue(s) : 0);
  }, 0);
  const requestPropValue = offer.requestSpaces.reduce((acc, idx) => {
    const s = state.spaces[idx];
    return acc + (s ? getSpaceTradeValue(s) : 0);
  }, 0);
  const offerWaiverValue = offer.offerWaivers * JAIL_PASS_VALUE;
  const requestWaiverValue = offer.requestWaivers * JAIL_PASS_VALUE;

  const offerTotal = offer.offerCash + offerPropValue + offerWaiverValue;
  const requestTotal = offer.requestCash + requestPropValue + requestWaiverValue;
  const netForSender = requestTotal - offerTotal;
  const netForRecipient = offerTotal - requestTotal;

  const completesForSender = getSetsCompletedByTrade(
    state,
    offer.fromPlayerId,
    offer.requestSpaces,
    offer.offerSpaces
  );
  const completesForRecipient = getSetsCompletedByTrade(
    state,
    offer.toPlayerId,
    offer.offerSpaces,
    offer.requestSpaces
  );

  const viewerNet = viewerPerspective === 'sender' ? netForSender : netForRecipient;
  const fairnessLabel =
    Math.abs(viewerNet) <= 3000
      ? 'Balanced'
      : viewerNet > 0
        ? 'Favors You'
        : 'Favors Them';

  return {
    offerTotal,
    requestTotal,
    offerPropValue,
    requestPropValue,
    offerWaiverValue,
    requestWaiverValue,
    netForSender,
    netForRecipient,
    completesForSender,
    completesForRecipient,
    fairnessLabel,
  };
}

export function formatMoney(amount: number): string {
  return formatINR(amount);
}

export function normalizeLobbyName(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ').slice(0, 20);
}

export interface TakenLobbyClaims {
  names: Map<string, string>;
  colors: Map<string, string>;
  tokens: Map<TokenShape, string>;
}

/** Collects display names, accent colors, and 3D pieces already claimed by other players in a lobby. */
export function getTakenLobbyClaims(
  players: PlayerState[],
  excludePlayerId?: string
): TakenLobbyClaims {
  const names = new Map<string, string>();
  const colors = new Map<string, string>();
  const tokens = new Map<TokenShape, string>();
  for (const p of players) {
    if (excludePlayerId && p.id === excludePlayerId) continue;
    const normName = normalizeLobbyName(p.name).toLowerCase();
    if (normName) names.set(normName, p.name);
    if (p.accentColor) colors.set(p.accentColor.toLowerCase(), p.name);
    if (p.tokenShape) tokens.set(p.tokenShape, p.name);
  }
  return { names, colors, tokens };
}

/**
 * Resolves a player's desired name, color, and 3D token so zero duplicates exist in the lobby.
 * Used when new players join or when merging concurrent P2P lobby states.
 */
export function resolveUniqueLobbyClaim(
  existingPlayers: PlayerState[],
  desired: { name: string; accentColor: string; tokenShape: TokenShape },
  excludePlayerId?: string
): { name: string; accentColor: string; tokenShape: TokenShape; adjusted: boolean } {
  const taken = getTakenLobbyClaims(existingPlayers, excludePlayerId);
  let adjusted = false;

  const baseName = normalizeLobbyName(desired.name) || `Player ${existingPlayers.length + 1}`;
  let name = baseName;
  if (taken.names.has(name.toLowerCase())) {
    adjusted = true;
    let suffix = 2;
    while (suffix < 100) {
      const candidate = `${baseName.slice(0, 20 - String(suffix).length - 1)} ${suffix}`;
      if (!taken.names.has(candidate.toLowerCase())) {
        name = candidate;
        break;
      }
      suffix += 1;
    }
  }

  let accentColor = desired.accentColor;
  if (!accentColor || taken.colors.has(accentColor.toLowerCase())) {
    const freeColor = PLAYER_ACCENT_COLORS.find((c) => !taken.colors.has(c.toLowerCase()));
    if (freeColor) {
      accentColor = freeColor;
      adjusted = true;
    }
  }

  let tokenShape = desired.tokenShape;
  if (!tokenShape || taken.tokens.has(tokenShape)) {
    const freeToken = TOKEN_OPTIONS.find((t) => !taken.tokens.has(t.id));
    if (freeToken) {
      tokenShape = freeToken.id;
      adjusted = true;
    }
  }

  return { name, accentColor, tokenShape, adjusted };
}

/**
 * Deterministically merges two concurrent P2P lobby states so peers never silently drop each other
 * when both initialize at stateVersion = 1. Keeps the larger/newer/lowest-ID host roster first and
 * auto-resolves any name/color/token collisions from the merged side.
 */
export function mergeLobbyStates(local: GameState, remote: GameState): GameState {
  if (local.phase !== 'lobby' || remote.phase !== 'lobby') {
    return remote.stateVersion > local.stateVersion ? remote : local;
  }

  const localHostId = local.players.find((p) => p.isHost)?.id ?? local.players[0]?.id ?? 'zzz';
  const remoteHostId = remote.players.find((p) => p.isHost)?.id ?? remote.players[0]?.id ?? 'zzz';

  let base: GameState;
  let incoming: GameState;
  if (remote.players.length > local.players.length) {
    base = remote;
    incoming = local;
  } else if (local.players.length > remote.players.length) {
    base = local;
    incoming = remote;
  } else if (remote.stateVersion > local.stateVersion) {
    base = remote;
    incoming = local;
  } else if (local.stateVersion > remote.stateVersion) {
    base = local;
    incoming = remote;
  } else if (remoteHostId < localHostId) {
    base = remote;
    incoming = local;
  } else {
    base = local;
    incoming = remote;
  }

  const mergedPlayers: PlayerState[] = base.players.map((p) => ({ ...p }));
  const seenIds = new Set(mergedPlayers.map((p) => p.id));
  const maxPlayers = base.houseRules.maxPlayers;

  for (const p of incoming.players) {
    if (seenIds.has(p.id)) continue;
    if (mergedPlayers.length >= maxPlayers) break;
    const claim = resolveUniqueLobbyClaim(mergedPlayers, {
      name: p.name,
      accentColor: p.accentColor,
      tokenShape: p.tokenShape,
    });
    mergedPlayers.push({
      ...p,
      name: claim.name,
      accentColor: claim.accentColor,
      tokenShape: claim.tokenShape,
      cash: base.houseRules.startingCash,
      isHost: false,
    });
    seenIds.add(p.id);
  }

  // Ensure exactly one host
  let hostAssigned = false;
  for (const p of mergedPlayers) {
    if (p.isHost && !hostAssigned) {
      hostAssigned = true;
    } else {
      p.isHost = false;
    }
  }
  if (!hostAssigned && mergedPlayers.length > 0) {
    mergedPlayers[0].isHost = true;
  }

  const unchanged =
    base === local &&
    mergedPlayers.length === local.players.length &&
    mergedPlayers.every((p, i) => p.id === local.players[i]?.id);

  return {
    ...base,
    players: mergedPlayers,
    turnOrder: mergedPlayers.map((p) => p.id),
    stateVersion: unchanged ? local.stateVersion : Math.max(local.stateVersion, remote.stateVersion) + 1,
    spaces: base.spaces.map((s) => ({ ...s })),
    houseRules: { ...base.houseRules },
    eventLog: [...base.eventLog],
  };
}
