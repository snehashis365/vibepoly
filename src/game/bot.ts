import {
  canBuildOnSpace,
  canMortgageSpace,
  canSellOnSpace,
  getActivePlayer,
  getGroupSpaces,
  getPlayerById,
  summarizeTradeValue,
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

function getDifficulty(player: PlayerState): BotDifficulty {
  return player.botDifficulty ?? 'medium';
}

function getReserveCash(diff: BotDifficulty): number {
  if (diff === 'easy') return 260;
  if (diff === 'hard') return 110;
  return 180;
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
  const diff = getDifficulty(bot);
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
  const maxSpend = Math.max(0, bot.cash - (completesSet && diff === 'hard' ? 40 : reserve));
  const valCap = Math.round((space.price * mult) / 10) * 10;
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
      p.isBot &&
      !p.bankrupt &&
      !auction.passedPlayerIds.includes(p.id) &&
      auction.highestBidderId !== p.id
  );
  if (bots.length === 0) return null;

  const minNextBid =
    auction.highestBid > 0 ? auction.highestBid + 10 : auction.startingBid ?? 10;

  // Deterministic turn-by-turn pick so bots never collide
  const bot = bots[auction.bidCount % bots.length];
  const cap = getBotAuctionMaxBid(state, bot, auction.spaceIndex);

  if (cap >= minNextBid && bot.cash >= minNextBid) {
    const step = getDifficulty(bot) === 'hard' && cap - minNextBid >= 60 ? 20 : 10;
    const bid = Math.min(cap, minNextBid + (auction.bidCount === 0 ? 0 : step - 10));
    return {
      type: 'PLACE_BID',
      playerId: bot.id,
      amount: Math.max(minNextBid, Math.round(bid / 10) * 10),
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
  if (!bot || !bot.isBot || bot.bankrupt || trade.status !== 'pending') return null;

  const diff = getDifficulty(bot);
  const summary = summarizeTradeValue(state, trade, 'recipient');
  let score = summary.netForRecipient;

  // Bonus for completing a color set, heavy penalty for handing a monopoly to an opponent
  if (summary.completesForRecipient.length > 0) {
    score += diff === 'hard' ? 220 : 140;
  }
  if (summary.completesForSender.length > 0) {
    score -= diff === 'hard' ? 320 : diff === 'medium' ? 180 : 60;
  }

  const threshold = diff === 'easy' ? -60 : diff === 'medium' ? 0 : 40;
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
  if (!active || !active.isBot || active.bankrupt) return null;
  const diff = getDifficulty(active);

  if (state.activeCard) {
    return { type: 'DISMISS_CARD', playerId: active.id };
  }

  // Rolling phase: consider leaving Jail early
  if (state.phase === 'rolling') {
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
        active.cash >= 260 &&
        (unownedCount >= 6 || (hasMonopoly && active.auditTurns === 0))
      ) {
        return { type: 'PAY_AUDIT_FINE', playerId: active.id, now };
      }
      if (diff === 'medium' && active.cash >= 400 && unownedCount >= 10) {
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
        (blocks && diff !== 'easy' && active.cash >= space.price + 40) ||
        (diff === 'hard' && active.cash - space.price >= 60) ||
        (diff === 'medium' && comfortableBuy) ||
        (diff === 'easy' && (active.cash - space.price >= 240 || (state.turnNumber + space.index) % 3 !== 0));

      if (shouldBuy) {
        return { type: 'BUY_PROPERTY', playerId: active.id, spaceIndex: space.index, now };
      }
    }
    return { type: 'DECLINE_PROPERTY', playerId: active.id, now };
  }

  // Action phase: consider building upgrades before ending turn
  if (state.phase === 'action' && state.pendingBuySpaceIndex === null) {
    const buildReserve = diff === 'easy' ? 420 : diff === 'medium' ? 240 : 120;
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
