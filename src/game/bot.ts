import {
  canBuildOnSpace,
  canMortgageSpace,
  canSellOnSpace,
  getActivePlayer,
  getGroupSpaces,
  getPlayerById,
  isBotProxiedPlayer,
  summarizeTradeValue,
  validateTradeOffer,
} from './rules';
import type { BotDifficulty, GameAction, GameState, PlayerState, TradeOffer } from './types';

export const BOT_NAME_POOL = [
  'Atlas Bot',
  'Nova Bot',
  'Pixel Bot',
  'Cipher Bot',
  'Orbit Bot',
  'Vector Bot',
  'Pulse Bot',
];

function getDifficulty(state: GameState, player: PlayerState): BotDifficulty {
  if (isBotProxiedPlayer(state, player)) return 'hard';
  return player.botDifficulty ?? 'medium';
}

function isBotControlled(state: GameState, player: PlayerState | null | undefined): boolean {
  if (!player || player.bankrupt) return false;
  return !!player.isBot || isBotProxiedPlayer(state, player);
}

function getReserveCash(diff: BotDifficulty): number {
  if (diff === 'easy') return 2600;
  if (diff === 'hard') return 1100;
  return 1800;
}

/** Counts how many brands a player already owns in a space's color group or category. */
function countOwnedInSet(state: GameState, playerId: string, spaceIndex: number): { owned: number; total: number } {
  const space = state.spaces[spaceIndex];
  if (!space) return { owned: 0, total: 1 };
  if (space.kind === 'property' && space.group) {
    const members = getGroupSpaces(state, space.group);
    return {
      owned: members.filter((m) => m.ownerId === playerId).length,
      total: members.length,
    };
  }
  if (space.kind === 'payment' || space.kind === 'courier') {
    const members = state.spaces.filter((s) => s.kind === space.kind);
    return {
      owned: members.filter((m) => m.ownerId === playerId).length,
      total: members.length,
    };
  }
  return { owned: 0, total: 1 };
}

/** Checks if buying/winning this space blocks another player from completing a monopoly. */
function blocksOpponentMonopoly(state: GameState, botId: string, spaceIndex: number): boolean {
  const space = state.spaces[spaceIndex];
  if (!space || space.kind !== 'property' || !space.group) return false;
  const members = getGroupSpaces(state, space.group);
  const others = state.players.filter((p) => !p.bankrupt && p.id !== botId);
  return others.some(
    (opp) => members.filter((m) => m.ownerId === opp.id).length === members.length - 1
  );
}

/** Computes a bot's max willingness-to-pay for a space during an auction. */
export function getBotAuctionMaxBid(
  state: GameState,
  bot: PlayerState,
  spaceIndex: number
): number {
  const space = state.spaces[spaceIndex];
  if (!space || space.price <= 0) return 0;
  const diff = getDifficulty(state, bot);
  const { owned, total } = countOwnedInSet(state, bot.id, spaceIndex);
  const completesSet = owned === total - 1 && total >= 2;
  const blocks = blocksOpponentMonopoly(state, bot.id, spaceIndex);

  let mult = diff === 'easy' ? 0.65 : diff === 'hard' ? 1.05 : 0.85;
  if (completesSet) {
    mult += diff === 'hard' ? 0.45 : diff === 'medium' ? 0.25 : 0.1;
  } else if (blocks && diff !== 'easy') {
    mult += diff === 'hard' ? 0.3 : 0.15;
  }
  if (space.kind === 'payment' && owned >= 1) {
    mult += 0.15;
  }

  const reserve = getReserveCash(diff);
  const maxSpend = Math.max(0, bot.cash - (completesSet && diff === 'hard' ? 400 : reserve));
  const valCap = Math.round((space.price * mult) / 100) * 100;
  return Math.min(maxSpend, valCap);
}

/** Returns the next auction action for a single eligible bot bidder, or null if no bot wants to act. */
export function decideBotAuctionAction(
  state: GameState,
  now: number
): GameAction | null {
  const auction = state.activeAuction;
  if (state.phase !== 'auction' || !auction) return null;

  const bots = state.players.filter(
    (p) =>
      isBotControlled(state, p) &&
      !p.bankrupt &&
      !auction.passedPlayerIds.includes(p.id) &&
      auction.highestBidderId !== p.id
  );
  if (bots.length === 0) return null;

  const minNextBid =
    auction.highestBid > 0 ? auction.highestBid + 100 : auction.startingBid ?? 100;

  // Deterministic turn-by-turn pick so bots never collide
  const bot = bots[auction.bidCount % bots.length];
  const cap = getBotAuctionMaxBid(state, bot, auction.spaceIndex);

  if (cap >= minNextBid && bot.cash >= minNextBid) {
    const step = getDifficulty(state, bot) === 'hard' && cap - minNextBid >= 600 ? 200 : 100;
    const bid = Math.min(cap, minNextBid + (auction.bidCount === 0 ? 0 : step - 100));
    return {
      type: 'PLACE_BID',
      playerId: bot.id,
      amount: Math.max(minNextBid, Math.round(bid / 100) * 100),
      now,
    };
  }
  return { type: 'PASS_AUCTION', playerId: bot.id, now };
}

/** Decides whether a bot accepts or declines an incoming trade offer. */
export function decideBotTradeResponse(
  state: GameState,
  trade: TradeOffer,
  now: number
): GameAction | null {
  const bot = getPlayerById(state, trade.toPlayerId);
  if (!bot || !isBotControlled(state, bot) || bot.bankrupt || trade.status !== 'pending') return null;

  // Respect trade value gap limit strictly
  if (!validateTradeOffer(state, trade).ok) {
    return {
      type: 'RESPOND_TRADE',
      playerId: bot.id,
      tradeId: trade.id,
      decision: 'decline',
      now,
    };
  }

  const diff = getDifficulty(state, bot);
  const summary = summarizeTradeValue(state, trade, 'recipient');
  let score = summary.netForRecipient;

  // Bonus for completing a color set, heavy penalty for handing a monopoly to an opponent
  if (summary.completesForRecipient.length > 0) {
    score += diff === 'hard' ? 2200 : 1400;
  }
  if (summary.completesForSender.length > 0) {
    score -= diff === 'hard' ? 3200 : diff === 'medium' ? 1800 : 600;
  }

  const threshold = diff === 'easy' ? -600 : diff === 'medium' ? 0 : 400;
  return {
    type: 'RESPOND_TRADE',
    playerId: bot.id,
    tradeId: trade.id,
    decision: score >= threshold ? 'accept' : 'decline',
    now,
  };
}

/** Picks the next best non-roll action for the active bot player (buy/upgrade/debt/end turn). */
export function decideBotTurnAction(
  state: GameState,
  now: number
): GameAction | 'ROLL' | null {
  const active = getActivePlayer(state);
  if (!active || !isBotControlled(state, active) || active.bankrupt) return null;
  const diff = getDifficulty(state, active);

  if (state.activeCard) {
    return { type: 'DISMISS_CARD', playerId: active.id };
  }

  // Interactive Casino mini-game
  if (state.pendingCasinoPlayerId === active.id) {
    if (active.cash < 1500) {
      return { type: 'SKIP_CASINO', playerId: active.id };
    }
    const seed = (state.turnNumber * 31 + active.cash) % 6;
    const pickCount = diff === 'easy' ? 1 : diff === 'hard' ? 3 : 2;
    const picks: number[] = [];
    for (let i = 0; i < pickCount; i++) {
      picks.push(((seed + i * 2) % 6) + 1);
    }
    const rawBet = Math.min(1000, Math.max(200, Math.round((active.cash * (diff === 'easy' ? 0.08 : 0.05)) / 100) * 100));
    const rolledDie = Math.floor(Math.random() * 6) + 1;
    return {
      type: 'PLAY_CASINO',
      playerId: active.id,
      chosenNumbers: picks,
      bet: rawBet,
      rolledDie,
      now,
    };
  }

  // Rolling phase: build upgrades before rolling, consider leaving Jail early
  if (state.phase === 'rolling') {
    const buildReserve = diff === 'easy' ? 4200 : diff === 'medium' ? 2400 : 1200;
    const candidates = state.spaces
      .filter(
        (s) =>
          s.ownerId === active.id &&
          canBuildOnSpace(state, active.id, s.index).ok &&
          active.cash - s.buildCost >= buildReserve
      )
      .sort((a, b) => {
        if (diff === 'hard') {
          const aSweet = a.level < 3 ? 1 : 0;
          const bSweet = b.level < 3 ? 1 : 0;
          if (aSweet !== bSweet) return bSweet - aSweet;
        }
        return b.price - a.price;
      });
    if (candidates.length > 0 && !(diff === 'easy' && state.buildsThisTurn >= 1)) {
      return { type: 'BUILD_UPGRADE', playerId: active.id, spaceIndex: candidates[0].index };
    }

    if (active.inTaxAudit) {
      const hasMonopoly = state.spaces.some(
        (s) => s.ownerId === active.id && s.level > 0
      );
      if (active.waiverCards > 0 && (diff === 'hard' || (diff === 'medium' && active.auditTurns >= 1))) {
        return { type: 'USE_AUDIT_WAIVER', playerId: active.id, now };
      }
      const unownedCount = state.spaces.filter((s) => s.price > 0 && !s.ownerId).length;
      if (
        diff === 'hard' &&
        active.cash >= 2600 &&
        (unownedCount >= 6 || (hasMonopoly && active.auditTurns === 0))
      ) {
        return { type: 'PAY_AUDIT_FINE', playerId: active.id, now };
      }
      if (diff === 'medium' && active.cash >= 4000 && unownedCount >= 10) {
        return { type: 'PAY_AUDIT_FINE', playerId: active.id, now };
      }
    }
    return 'ROLL';
  }

  // Debt resolution phase
  if (state.phase === 'debt' && state.debt?.debtorId === active.id) {
    if (active.cash >= state.debt.amount) {
      return { type: 'SETTLE_DEBT', playerId: active.id, now };
    }
    // Sell upgrades first
    for (const s of state.spaces) {
      if (s.ownerId === active.id && canSellOnSpace(state, active.id, s.index).ok) {
        return { type: 'SELL_UPGRADE', playerId: active.id, spaceIndex: s.index };
      }
    }
    // Mortgage lowest-priced unmonopolized property next
    const mortgageCandidates = state.spaces
      .filter((s) => s.ownerId === active.id && canMortgageSpace(state, active.id, s.index).ok)
      .sort((a, b) => a.price - b.price);
    if (mortgageCandidates.length > 0) {
      return {
        type: 'MORTGAGE_PROPERTY',
        playerId: active.id,
        spaceIndex: mortgageCandidates[0].index,
      };
    }
    return { type: 'DECLARE_BANKRUPTCY', playerId: active.id, now };
  }

  // Action phase: handle buy/decline
  if (state.phase === 'action' && state.pendingBuySpaceIndex !== null) {
    const space = state.spaces[state.pendingBuySpaceIndex];
    if (space && active.cash >= space.price) {
      const { owned, total } = countOwnedInSet(state, active.id, space.index);
      const completes = owned === total - 1 && total >= 2;
      const blocks = blocksOpponentMonopoly(state, active.id, space.index);
      const reserve = getReserveCash(diff);
      const comfortableBuy = active.cash - space.price >= reserve;

      const shouldBuy =
        completes ||
        (blocks && diff !== 'easy' && active.cash >= space.price + 400) ||
        (diff === 'hard' && active.cash - space.price >= 600) ||
        (diff === 'medium' && comfortableBuy) ||
        (diff === 'easy' && (active.cash - space.price >= 2400 || (state.turnNumber + space.index) % 3 !== 0));

      if (shouldBuy) {
        return { type: 'BUY_PROPERTY', playerId: active.id, spaceIndex: space.index, now };
      }
    }
    return { type: 'DECLINE_PROPERTY', playerId: active.id, now };
  }

  // Action phase: consider building upgrades before ending turn
  if (state.phase === 'action' && state.pendingBuySpaceIndex === null) {
    const buildReserve = diff === 'easy' ? 4200 : diff === 'medium' ? 2400 : 1200;
    const candidates = state.spaces
      .filter(
        (s) =>
          s.ownerId === active.id &&
          canBuildOnSpace(state, active.id, s.index).ok &&
          active.cash - s.buildCost >= buildReserve
      )
      .sort((a, b) => {
        // Hard bots target sweet-spot level 3 first
        if (diff === 'hard') {
          const aSweet = a.level < 3 ? 1 : 0;
          const bSweet = b.level < 3 ? 1 : 0;
          if (aSweet !== bSweet) return bSweet - aSweet;
        }
        return b.price - a.price;
      });
    if (candidates.length > 0 && !(diff === 'easy' && state.buildsThisTurn >= 1)) {
      return { type: 'BUILD_UPGRADE', playerId: active.id, spaceIndex: candidates[0].index };
    }
    return { type: 'END_TURN', playerId: active.id, now };
  }

  return null;
}
