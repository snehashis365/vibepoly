import { ALL_CARDS_BY_ID } from './boardData';
import { formatINR } from './currency';
import {
  DEFAULT_MATCH_EVENT_SOUNDS,
  isValidSoundboardClipId,
} from './soundboardData';
import { deriveSyncHashSeed, shuffleDeterministic } from './rng';
import {
  calculateCasinoPayout,
  calculateNetWorth,
  calculateRent,
  canBuildOnSpace,
  canMortgageSpace,
  canSellOnSpace,
  canUnmortgageSpace,
  getActivePlayer,
  getAuctionDurationSec,
  getAuctionStartBid,
  getConnectedHumanVoterIds,
  getMortgageExpiryTurns,
  getPlayerById,
  getTakenLobbyClaims,
  getUnmortgageCost,
  groupHasMortgaged,
  isBotProxiedPlayer,
  isNetworkMode,
  isSkippedOfflinePlayer,
  normalizeLobbyName,
  ownsFullGroup,
  resolveUniqueLobbyClaim,
  validateTradeOffer,
} from './rules';
import type {
  GameAction,
  GameEvent,
  GameState,
  LogEntry,
  PlayerState,
  ReduceResult,
} from './types';

function cloneState(state: GameState): GameState {
  return {
    ...state,
    turnOrder: [...state.turnOrder],
    houseRules: { ...state.houseRules },
    spaces: state.spaces.map((s) => ({ ...s })),
    players: state.players.map((p) => ({ ...p })),
    marketNewsDeck: [...state.marketNewsDeck],
    bankStatementDeck: [...state.bankStatementDeck],
    activeCard: state.activeCard
      ? {
          ...state.activeCard,
          deltas: state.activeCard.deltas ? { ...state.activeCard.deltas } : undefined,
        }
      : null,
    activeAuction: state.activeAuction
      ? {
          ...state.activeAuction,
          passedPlayerIds: [...state.activeAuction.passedPlayerIds],
        }
      : null,
    debt: state.debt ? { ...state.debt } : null,
    pendingTrades: state.pendingTrades.map((t) => ({
      ...t,
      offerSpaces: [...t.offerSpaces],
      requestSpaces: [...t.requestSpaces],
    })),
    eventLog: [...state.eventLog],
    pendingRoll: state.pendingRoll
      ? {
          ...state.pendingRoll,
          commits: { ...state.pendingRoll.commits },
          reveals: { ...state.pendingRoll.reveals },
          expectedPlayerIds: [...state.pendingRoll.expectedPlayerIds],
        }
      : null,
    disconnectPolicies: state.disconnectPolicies ? { ...state.disconnectPolicies } : {},
    activeDisconnectVote: state.activeDisconnectVote
      ? {
          ...state.activeDisconnectVote,
          votes: { ...state.activeDisconnectVote.votes },
          eligibleVoterIds: [...state.activeDisconnectVote.eligibleVoterIds],
        }
      : null,
  };
}

function pushLog(
  state: GameState,
  message: string,
  tone: LogEntry['tone'] = 'neutral',
  actorColor?: string
): void {
  state.actionSeq += 1;
  state.eventLog.unshift({
    id: `l-${state.stateVersion}-${state.actionSeq}`,
    timestamp: state.actionSeq,
    message,
    tone,
    actorColor,
  });
  if (state.eventLog.length > 60) {
    state.eventLog.length = 60;
  }
}

function fail(state: GameState, error: string): ReduceResult {
  return { state, events: [], error };
}

function alivePlayers(state: GameState): PlayerState[] {
  return state.players.filter((p) => !p.bankrupt);
}

function checkWinner(state: GameState, events: GameEvent[]): boolean {
  const remaining = alivePlayers(state);
  if (state.players.length >= 2 && remaining.length === 1) {
    state.phase = 'game_over';
    state.winnerId = remaining[0].id;
    state.turnDeadline = null;
    pushLog(state, `${remaining[0].name} wins the game!`, 'buy', remaining[0].accentColor);
    events.push({ type: 'VICTORY', winnerId: remaining[0].id });
    return true;
  }
  return false;
}

function bumpVersion(state: GameState): void {
  state.stateVersion += 1;
}

function setTurnTimer(state: GameState, now?: number): void {
  const sec = state.houseRules.turnTimerSec;
  if (sec > 0 && now !== undefined && state.phase !== 'lobby' && state.phase !== 'game_over') {
    state.turnDeadline = now + sec * 1000;
  } else {
    state.turnDeadline = null;
  }
}

function sendToTaxAudit(
  state: GameState,
  player: PlayerState,
  events: GameEvent[],
  reason?: 'corner' | 'doubles'
): void {
  const from = player.position;
  player.position = 10;
  player.inTaxAudit = true;
  player.auditTurns = 0;
  state.doublesStreak = 0;
  state.canRollAgain = false;
  state.pendingBuySpaceIndex = null;
  state.pendingCasinoPlayerId = null;
  if (!state.activeCard && reason) {
    const isDoubles = reason === 'doubles';
    state.activeCard = {
      card: {
        id: isDoubles ? 'sys-jail-doubles' : 'sys-jail-corner',
        deck: 'market_news',
        title: isDoubles ? '3 Doubles — Go to Jail!' : 'Go to Jail!',
        description: isDoubles
          ? 'You rolled three doubles in a row! Go directly to Jail without collecting Payday.'
          : 'Go directly to Jail. Do not pass Payday or collect salary.',
        effect: { type: 'go_to_audit' },
      },
      playerId: player.id,
      playerName: player.name,
      deltas: {},
    };
  }
  events.push({ type: 'TOKEN_MOVED', playerId: player.id, from, to: 10, path: [10], instant: true });
  events.push({ type: 'PLAYER_AUDITED', playerId: player.id });
  pushLog(state, `${player.name} was sent to Jail!`, 'warn', player.accentColor);
}

function chargePlayer(
  state: GameState,
  debtor: PlayerState,
  amount: number,
  creditorId: string | null,
  reason: string,
  events: GameEvent[],
  poolToCashback = false
): void {
  if (amount <= 0) return;
  if (poolToCashback) {
    events.push({ type: 'PENALTY_HIT', playerId: debtor.id, amount });
  }
  if (debtor.cash >= amount) {
    debtor.cash -= amount;
    events.push({ type: 'CASH_CHANGE', playerId: debtor.id, delta: -amount });
    if (creditorId) {
      const creditor = getPlayerById(state, creditorId);
      if (creditor && !creditor.bankrupt) {
        creditor.cash += amount;
        events.push({ type: 'CASH_CHANGE', playerId: creditor.id, delta: amount });
      }
    } else if (poolToCashback && state.houseRules.cashbackJackpot) {
      state.cashbackPot += amount;
      events.push({ type: 'TAX_POOLED', amount });
    }
    pushLog(state, `${debtor.name} paid ${formatINR(amount)} (${reason}).`, 'money', debtor.accentColor);
  } else {
    state.debt = {
      debtorId: debtor.id,
      creditorId,
      amount,
      reason,
      poolToCashback,
    };
    state.phase = 'debt';
    state.pendingBuySpaceIndex = null;
    pushLog(
      state,
      `${debtor.name} owes ${formatINR(amount)} (${reason}) — raise ${formatINR(amount - debtor.cash)} to settle.`,
      'warn',
      debtor.accentColor
    );
  }
}

function creditPaydayIfPassed(
  state: GameState,
  player: PlayerState,
  from: number,
  to: number,
  exactLandingCheck: boolean,
  events: GameEvent[]
): void {
  const passed = to < from;
  const landedExact = exactLandingCheck && to === 0;
  if (!passed && !landedExact) return;

  const isDoubled = landedExact && state.houseRules.doublePaydayExact;
  const salary = state.houseRules.paydaySalary * (isDoubled ? 2 : 1);
  player.cash += salary;
  events.push({ type: 'PAYDAY_COLLECTED', playerId: player.id, amount: salary, doubled: isDoubled });
  events.push({ type: 'CASH_CHANGE', playerId: player.id, delta: salary });
  pushLog(
    state,
    isDoubled
      ? `${player.name} landed on Payday! Collected 2× salary (${formatINR(salary)}).`
      : `${player.name} passed Payday and collected ${formatINR(salary)}.`,
    'money',
    player.accentColor
  );
}

function buildMovePath(from: number, steps: number): number[] {
  const path: number[] = [];
  if (steps >= 0) {
    for (let i = 1; i <= steps; i++) {
      path.push((from + i) % 40);
    }
  } else {
    for (let i = 1; i <= Math.abs(steps); i++) {
      path.push((from - i + 40) % 40);
    }
  }
  return path;
}

function resolveLanding(
  state: GameState,
  player: PlayerState,
  diceTotal: number,
  events: GameEvent[],
  rentMultiplier = 1,
  allowCardDraw = true
): void {
  const space = state.spaces[player.position];
  if (!space) return;

  if (space.kind === 'payday') {
    state.phase = 'action';
    return;
  }

  if (space.kind === 'audit') {
    pushLog(state, `${player.name} is just visiting Jail.`, 'neutral', player.accentColor);
    state.phase = 'action';
    return;
  }

  if (space.kind === 'cashback') {
    if (state.houseRules.cashbackJackpot && state.cashbackPot > 0) {
      const pot = state.cashbackPot;
      state.cashbackPot = 0;
      player.cash += pot;
      events.push({ type: 'CASHBACK_WON', playerId: player.id, amount: pot });
      events.push({ type: 'CASH_CHANGE', playerId: player.id, delta: pot });
      pushLog(
        state,
        `${player.name} hit the Casino Jackpot: ${formatINR(pot)}!`,
        'buy',
        player.accentColor
      );
    } else {
      pushLog(state, `${player.name} stepped into the Casino! Pick 1–3 numbers to roll.`, 'card', player.accentColor);
    }
    state.pendingCasinoPlayerId = player.id;
    state.phase = 'action';
    return;
  }

  if (space.kind === 'go_to_audit') {
    sendToTaxAudit(state, player, events, 'corner');
    state.phase = 'action';
    return;
  }

  if (space.kind === 'tax') {
    const tax = space.taxAmount ?? 1000;
    state.phase = 'action';
    chargePlayer(state, player, tax, null, space.name, events, true);
    return;
  }

  if (space.kind === 'market_news' || space.kind === 'bank_statement') {
    if (!allowCardDraw) {
      state.phase = 'action';
      return;
    }
    drawAndResolveCard(state, player, space.kind, diceTotal, events);
    return;
  }

  // Ownable space: property, payment, courier
  if (!space.ownerId) {
    state.pendingBuySpaceIndex = space.index;
    state.phase = 'action';
    pushLog(
      state,
      `${player.name} landed on ${space.name} (${formatINR(space.price)}).`,
      'neutral',
      player.accentColor
    );
    return;
  }

  if (space.ownerId === player.id) {
    pushLog(state, `${player.name} visited their own brand ${space.name}.`, 'neutral', player.accentColor);
    state.phase = 'action';
    return;
  }

  const rent = calculateRent(state, space, diceTotal, rentMultiplier);
  state.phase = 'action';
  if (rent > 0) {
    const canAutoPay = player.cash >= rent;
    chargePlayer(state, player, rent, space.ownerId, `${space.name} fee`, events, false);
    if (canAutoPay) {
      const isFullSet =
        space.kind === 'property' &&
        !!space.group &&
        space.level === 0 &&
        ownsFullGroup(state, space.ownerId, space.group) &&
        !groupHasMortgaged(state, space.group);
      events.push({
        type: 'RENT_PAID',
        payerId: player.id,
        ownerId: space.ownerId,
        spaceIndex: space.index,
        amount: rent,
        ...(isFullSet ? { isFullSet: true } : {}),
        ...(space.kind === 'courier' ? { diceTotal } : {}),
        ...(rentMultiplier > 1 ? { multiplier: rentMultiplier } : {}),
      });
    }
  } else {
    const reason = space.mortgaged ? 'mortgaged' : 'owner in Jail';
    pushLog(state, `No fee owed on ${space.name} (${reason}).`, 'neutral', player.accentColor);
  }
}

function drawAndResolveCard(
  state: GameState,
  player: PlayerState,
  deck: 'market_news' | 'bank_statement',
  diceTotal: number,
  events: GameEvent[]
): void {
  const deckArr = deck === 'market_news' ? state.marketNewsDeck : state.bankStatementDeck;
  if (deckArr.length === 0) return;

  const cardId = deckArr.shift()!;
  deckArr.push(cardId);
  const card = ALL_CARDS_BY_ID[cardId];
  if (!card) return;

  const deltas: Record<string, number> = {};
  state.activeCard = { card, playerId: player.id, playerName: player.name, deltas };
  events.push({ type: 'CARD_DRAWN', deck, title: card.title });
  pushLog(
    state,
    `${player.name} drew ${deck === 'market_news' ? 'Market News' : 'SMS Alert!'}: "${card.title}".`,
    'card',
    player.accentColor
  );

  const eff = card.effect;
  state.phase = 'action';

  if (eff.type === 'cash') {
    deltas[player.id] = eff.amount;
    state.activeCard.resolvedAmount = Math.abs(eff.amount);
    if (eff.amount >= 0) {
      player.cash += eff.amount;
      events.push({ type: 'CASH_CHANGE', playerId: player.id, delta: eff.amount });
    } else {
      chargePlayer(state, player, Math.abs(eff.amount), null, card.title, events, true);
    }
    return;
  }

  if (eff.type === 'waiver') {
    player.waiverCards += 1;
    return;
  }

  if (eff.type === 'go_to_audit') {
    sendToTaxAudit(state, player, events);
    return;
  }

  if (eff.type === 'move') {
    const from = player.position;
    const steps = (eff.target - from + 40) % 40;
    const path = buildMovePath(from, steps);
    player.position = eff.target;
    events.push({ type: 'TOKEN_MOVED', playerId: player.id, from, to: eff.target, path });
    if (eff.collectPayday) {
      creditPaydayIfPassed(state, player, from, eff.target, true, events);
    }
    resolveLanding(state, player, diceTotal, events, 1, false);
    return;
  }

  if (eff.type === 'move_rel') {
    const from = player.position;
    const to = (from + eff.delta + 40) % 40;
    const path = buildMovePath(from, eff.delta);
    player.position = to;
    events.push({ type: 'TOKEN_MOVED', playerId: player.id, from, to, path });
    resolveLanding(state, player, diceTotal, events, 1, true);
    return;
  }

  if (eff.type === 'nearest') {
    const from = player.position;
    let target = from;
    for (let step = 1; step <= 40; step++) {
      const idx = (from + step) % 40;
      if (state.spaces[idx].kind === eff.kind) {
        target = idx;
        break;
      }
    }
    const steps = (target - from + 40) % 40;
    const path = buildMovePath(from, steps);
    player.position = target;
    events.push({ type: 'TOKEN_MOVED', playerId: player.id, from, to: target, path });
    creditPaydayIfPassed(state, player, from, target, false, events);
    resolveLanding(state, player, diceTotal, events, eff.rentMult, false);
    return;
  }

  if (eff.type === 'per_upgrade') {
    let total = 0;
    for (const s of state.spaces) {
      if (s.ownerId === player.id && s.level > 0) {
        total += s.level === 5 ? eff.hqCost : s.level * eff.storeCost;
      }
    }
    if (state.activeCard) {
      state.activeCard.resolvedAmount = total;
      if (state.activeCard.deltas) state.activeCard.deltas[player.id] = -total;
    }
    if (total > 0) {
      chargePlayer(state, player, total, null, card.title, events, true);
    }
    return;
  }

  if (eff.type === 'pay_each') {
    const others = alivePlayers(state).filter((p) => p.id !== player.id);
    const total = others.length * eff.amount;
    if (state.activeCard) {
      state.activeCard.resolvedAmount = total;
      if (state.activeCard.deltas) {
        state.activeCard.deltas[player.id] = -total;
        for (const other of others) {
          state.activeCard.deltas[other.id] = eff.amount;
        }
      }
    }
    if (player.cash >= total) {
      player.cash -= total;
      if (total > 0) events.push({ type: 'PENALTY_HIT', playerId: player.id, amount: total });
      events.push({ type: 'CASH_CHANGE', playerId: player.id, delta: -total });
      for (const other of others) {
        other.cash += eff.amount;
        events.push({ type: 'CASH_CHANGE', playerId: other.id, delta: eff.amount });
      }
    } else {
      if (total > 0) events.push({ type: 'PENALTY_HIT', playerId: player.id, amount: total });
      chargePlayer(state, player, total, null, card.title, events, false);
    }
    return;
  }

  if (eff.type === 'collect_each') {
    const others = alivePlayers(state).filter((p) => p.id !== player.id);
    let collected = 0;
    for (const other of others) {
      const paid = Math.min(other.cash, eff.amount);
      other.cash -= paid;
      collected += paid;
      if (state.activeCard?.deltas) {
        state.activeCard.deltas[other.id] = -paid;
      }
      if (paid > 0) {
        events.push({ type: 'CASH_CHANGE', playerId: other.id, delta: -paid });
      }
    }
    if (state.activeCard) {
      state.activeCard.resolvedAmount = collected;
      if (state.activeCard.deltas) state.activeCard.deltas[player.id] = collected;
    }
    if (collected > 0) {
      player.cash += collected;
      events.push({ type: 'CASH_CHANGE', playerId: player.id, delta: collected });
    }
  }
}

/** Decrements mortgage turn timers for the finishing player; reverts expired spaces to the bank. */
function processMortgageExpiriesForOwner(
  state: GameState,
  ownerId: string,
  events: GameEvent[]
): void {
  const owner = getPlayerById(state, ownerId);
  for (const s of state.spaces) {
    if (s.ownerId !== ownerId || !s.mortgaged) continue;
    const current =
      typeof s.mortgageTurnsLeft === 'number' ? s.mortgageTurnsLeft : getMortgageExpiryTurns(state);
    const next = current - 1;
    if (next <= 0) {
      s.ownerId = null;
      s.mortgaged = false;
      s.level = 0;
      s.mortgageTurnsLeft = null;
      events.push({ type: 'TILE_MORTGAGED', spaceIndex: s.index, mortgaged: false });
      events.push({ type: 'MORTGAGE_FORECLOSED', spaceIndex: s.index, previousOwnerId: ownerId });
      pushLog(
        state,
        `${owner?.name ?? 'Player'}'s mortgaged ${s.name} expired and reverted to the bank!`,
        'warn',
        owner?.accentColor
      );
    } else {
      s.mortgageTurnsLeft = next;
      if (next === 1) {
        pushLog(
          state,
          `Final turn to unmortgage ${s.name} (${owner?.name ?? 'Player'}) before it reverts to the bank!`,
          'warn',
          owner?.accentColor
        );
      }
    }
  }
}

/** Auto-sends any queued trade offers drafted by this player once their turn begins, cancelling stale ones. */
function promoteQueuedTradesForPlayer(state: GameState, playerId: string): void {
  const player = getPlayerById(state, playerId);
  if (!player || player.bankrupt) return;
  for (const trade of state.pendingTrades) {
    if (trade.status !== 'queued' || trade.fromPlayerId !== playerId) continue;
    const check = validateTradeOffer(state, trade);
    if (check.ok) {
      trade.status = 'pending';
      const to = getPlayerById(state, trade.toPlayerId);
      pushLog(
        state,
        `${player.name}'s queued trade offer was sent to ${to?.name ?? 'Player'}.`,
        'trade',
        player.accentColor
      );
    } else {
      trade.status = 'cancelled';
      pushLog(
        state,
        `${player.name}'s queued trade was cancelled (${check.reason ?? 'no longer valid'}).`,
        'warn',
        player.accentColor
      );
    }
  }
}

function advanceTurn(state: GameState, events: GameEvent[], now?: number): void {
  if (checkWinner(state, events)) return;
  const finishing = getActivePlayer(state);
  if (finishing && !finishing.bankrupt) {
    processMortgageExpiriesForOwner(state, finishing.id, events);
  }

  const total = state.turnOrder.length;
  let nextIdx = state.activePlayerIndex;
  // Pass 1: find next non-bankrupt player that is NOT skipped-offline
  for (let i = 0; i < total; i++) {
    nextIdx = (nextIdx + 1) % total;
    const candidate = getPlayerById(state, state.turnOrder[nextIdx]);
    if (!candidate || candidate.bankrupt) continue;
    if (isSkippedOfflinePlayer(state, candidate)) {
      pushLog(state, `${candidate.name} is offline — turn skipped.`, 'neutral', candidate.accentColor);
      continue;
    }
    state.activePlayerIndex = nextIdx;
    state.turnNumber += 1;
    state.doublesStreak = 0;
    state.hasRolledThisTurn = false;
    state.canRollAgain = false;
    state.pendingBuySpaceIndex = null;
    state.pendingCasinoPlayerId = null;
    state.buildsThisTurn = 0;
    state.phase = 'rolling';
    setTurnTimer(state, now);
    events.push({ type: 'TURN_CHANGED', playerId: candidate.id });
    pushLog(state, `${candidate.name}'s turn.`, 'neutral', candidate.accentColor);
    promoteQueuedTradesForPlayer(state, candidate.id);
    return;
  }

  // Fallback: everyone alive is marked offline; land on next non-bankrupt seat without looping
  for (let i = 0; i < total; i++) {
    nextIdx = (nextIdx + 1) % total;
    const candidate = getPlayerById(state, state.turnOrder[nextIdx]);
    if (candidate && !candidate.bankrupt) {
      state.activePlayerIndex = nextIdx;
      state.turnNumber += 1;
      state.doublesStreak = 0;
      state.hasRolledThisTurn = false;
      state.canRollAgain = false;
      state.pendingBuySpaceIndex = null;
      state.pendingCasinoPlayerId = null;
      state.buildsThisTurn = 0;
      state.phase = 'rolling';
      setTurnTimer(state, now);
      events.push({ type: 'TURN_CHANGED', playerId: candidate.id });
      return;
    }
  }
}

/**
 * Automatically completes a turn once all post-roll actions (card reveal, Casino, Buy/Auction, Debt)
 * are resolved. Keeps the active player rolling if they earned doubles and aren't in Jail.
 */
function finishLandingStep(state: GameState, events: GameEvent[], now?: number): void {
  if (state.phase !== 'action') return;
  if (state.activeCard) return;
  if (state.pendingBuySpaceIndex !== null) return;
  if (state.pendingCasinoPlayerId) return;
  if (state.debt !== null) return;
  if (state.activeAuction !== null) return;

  const active = getActivePlayer(state);
  if (!active) return;

  if (state.canRollAgain && !active.inTaxAudit && !active.bankrupt) {
    state.canRollAgain = false;
    state.hasRolledThisTurn = false;
    state.buildsThisTurn = 0;
    state.phase = 'rolling';
    setTurnTimer(state, now);
    pushLog(state, `${active.name} rolled doubles — roll again!`, 'buy', active.accentColor);
  } else {
    advanceTurn(state, events, now);
  }
}

export function gameReducer(inputState: GameState, action: GameAction): ReduceResult {
  const state = cloneState(inputState);
  const events: GameEvent[] = [];

  switch (action.type) {
    case 'JOIN_LOBBY': {
      if (state.phase !== 'lobby') return fail(inputState, 'Match already started.');
      const existing = state.players.find((p) => p.id === action.player.id);
      if (existing) {
        const claim = resolveUniqueLobbyClaim(
          state.players,
          {
            name: action.player.name || existing.name,
            accentColor: action.player.accentColor || existing.accentColor,
            tokenShape: action.player.tokenShape || existing.tokenShape,
          },
          existing.id
        );
        if (action.player.peerId) existing.peerId = action.player.peerId;
        existing.name = claim.name;
        existing.accentColor = claim.accentColor;
        existing.tokenShape = claim.tokenShape;
        existing.avatarDataUrl = action.player.avatarDataUrl;
        existing.connectionStatus = action.player.connectionStatus ?? 'connected';
        bumpVersion(state);
        return { state, events };
      }
      if (state.players.length >= state.houseRules.maxPlayers) {
        return fail(inputState, 'Room is full.');
      }
      const claim = resolveUniqueLobbyClaim(state.players, {
        name: action.player.name || `Player ${state.players.length + 1}`,
        accentColor: action.player.accentColor,
        tokenShape: action.player.tokenShape,
      });
      const p: PlayerState = {
        id: action.player.id,
        peerId: action.player.peerId,
        name: claim.name,
        accentColor: claim.accentColor,
        tokenShape: claim.tokenShape,
        avatarDataUrl: action.player.avatarDataUrl,
        cash: state.houseRules.startingCash,
        position: 0,
        inTaxAudit: false,
        auditTurns: 0,
        waiverCards: 0,
        bankrupt: false,
        connectionStatus: action.player.connectionStatus ?? 'connected',
        lastRoll: null,
        isHost: action.player.isHost ?? state.players.length === 0,
        isBot: action.player.isBot ?? false,
        botDifficulty: action.player.botDifficulty,
      };
      // Ensure strictly one host in the lobby
      if (state.players.some((pl) => pl.isHost)) {
        p.isHost = false;
      }
      state.players.push(p);
      state.turnOrder.push(p.id);
      bumpVersion(state);
      pushLog(state, `${p.name} joined the lobby.`, 'neutral', p.accentColor);
      return { state, events };
    }

    case 'UPDATE_PROFILE': {
      const p = getPlayerById(state, action.playerId);
      if (!p) return fail(inputState, 'Player not found.');
      const taken = getTakenLobbyClaims(state.players, p.id);

      if (action.name !== undefined) {
        const cleaned = normalizeLobbyName(action.name);
        if (cleaned) {
          const owner = taken.names.get(cleaned.toLowerCase());
          if (owner) {
            return fail(inputState, `Name "${cleaned}" is already taken by ${owner}.`);
          }
          p.name = cleaned;
        }
      }
      if (action.accentColor) {
        const owner = taken.colors.get(action.accentColor.toLowerCase());
        if (owner) {
          return fail(inputState, `That color is already taken by ${owner}.`);
        }
        p.accentColor = action.accentColor;
      }
      if (action.tokenShape) {
        const owner = taken.tokens.get(action.tokenShape);
        if (owner) {
          return fail(inputState, `That 3D piece is already taken by ${owner}.`);
        }
        p.tokenShape = action.tokenShape;
      }
      if (action.avatarDataUrl !== undefined) p.avatarDataUrl = action.avatarDataUrl;
      bumpVersion(state);
      return { state, events };
    }

    case 'LEAVE_LOBBY': {
      if (state.phase !== 'lobby') return fail(inputState, 'Cannot leave lobby mid-game.');
      const idx = state.players.findIndex((p) => p.id === action.playerId);
      if (idx === -1) return { state: inputState, events };
      const [removed] = state.players.splice(idx, 1);
      state.turnOrder = state.turnOrder.filter((id) => id !== action.playerId);
      if (removed.isHost) {
        // Bots belong to the host; remove them when the host leaves
        state.players = state.players.filter((p) => !p.isBot);
        const remainingIds = new Set(state.players.map((p) => p.id));
        state.turnOrder = state.turnOrder.filter((id) => remainingIds.has(id));
        if (state.players.length > 0) {
          state.players[0].isHost = true;
        }
      }
      bumpVersion(state);
      return { state, events };
    }

    case 'UPDATE_HOUSE_RULES': {
      if (state.phase !== 'lobby') return fail(inputState, 'Rules locked once match starts.');
      const actor = getPlayerById(state, action.playerId);
      if (actor && !actor.isHost && isNetworkMode(state.mode)) {
        return fail(inputState, 'Only the host can change house rules.');
      }
      state.houseRules = { ...state.houseRules, ...action.rules };
      if (action.rules.startingCash !== undefined) {
        const cash = Math.max(10000, Math.min(50000, action.rules.startingCash));
        state.houseRules.startingCash = cash;
        for (const p of state.players) p.cash = cash;
      }
      if (action.rules.paydaySalary !== undefined) {
        state.houseRules.paydaySalary = Math.max(1000, Math.min(5000, action.rules.paydaySalary));
      }
      if (action.rules.auctionDurationSec !== undefined) {
        state.houseRules.auctionDurationSec = Math.max(
          10,
          Math.min(30, Math.round(action.rules.auctionDurationSec))
        );
      }
      if (action.rules.maxTradeValueGap !== undefined) {
        state.houseRules.maxTradeValueGap = Math.max(
          0,
          Math.min(25000, Math.round(action.rules.maxTradeValueGap))
        );
      }
      if (action.rules.mortgageExpiryTurns !== undefined) {
        state.houseRules.mortgageExpiryTurns = Math.max(
          4,
          Math.min(16, Math.round(action.rules.mortgageExpiryTurns))
        );
      }
      bumpVersion(state);
      return { state, events };
    }

    case 'SET_EVENT_SOUND': {
      const actor = getPlayerById(state, action.playerId);
      if (!actor) return fail(inputState, 'Player not in match.');
      if (!isValidSoundboardClipId(action.soundId)) {
        return fail(inputState, 'Invalid sound clip.');
      }
      state.eventSounds = {
        ...DEFAULT_MATCH_EVENT_SOUNDS,
        ...state.eventSounds,
        [action.slot]: action.soundId,
      };
      bumpVersion(state);
      return { state, events };
    }

    case 'START_GAME': {
      if (state.phase !== 'lobby' && state.phase !== 'game_over') {
        return fail(inputState, 'Game already started.');
      }
      if (state.players.length < 2) return fail(inputState, 'Need at least 2 players to start.');
      const actor = getPlayerById(state, action.playerId);
      if (actor && !actor.isHost && isNetworkMode(state.mode)) {
        return fail(inputState, 'Only the host can start the game.');
      }
      const isRematch = state.phase === 'game_over';
      const seed = action.seed ?? deriveSyncHashSeed(`${state.roomId}-${action.now ?? 1}`);
      state.rngSeed = seed;
      // Full clean board/match reset so rematches start fresh from game_over
      for (const s of state.spaces) {
        s.ownerId = null;
        s.level = 0;
        s.mortgaged = false;
        s.mortgageTurnsLeft = null;
      }
      state.cashbackPot = 0;
      state.activeCard = null;
      state.activeAuction = null;
      state.debt = null;
      state.pendingTrades = [];
      state.pendingRoll = null;
      state.winnerId = null;
      state.pendingBuySpaceIndex = null;
      state.pendingCasinoPlayerId = null;
      state.lastCasinoResult = null;
      state.buildsThisTurn = 0;
      state.lastDice = null;
      state.activeDisconnectVote = null;
      const allCards = Object.values(ALL_CARDS_BY_ID);
      state.marketNewsDeck = shuffleDeterministic(
        allCards.filter((c) => c.deck === 'market_news').map((c) => c.id),
        seed ^ 0x85ebca6b
      );
      state.bankStatementDeck = shuffleDeterministic(
        allCards.filter((c) => c.deck === 'bank_statement').map((c) => c.id),
        seed ^ 0xc2b2ae35
      );
      state.turnOrder = shuffleDeterministic(
        state.players.map((p) => p.id).sort(),
        seed ^ 0x9e3779b9
      );
      for (const p of state.players) {
        p.cash = state.houseRules.startingCash;
        p.position = 0;
        p.inTaxAudit = false;
        p.auditTurns = 0;
        p.waiverCards = 0;
        p.bankrupt = false;
        p.lastRoll = null;
      }
      state.activePlayerIndex = 0;
      state.turnNumber = 1;
      state.doublesStreak = 0;
      state.hasRolledThisTurn = false;
      state.canRollAgain = false;
      state.phase = 'rolling';
      setTurnTimer(state, action.now);
      const first = getActivePlayer(state)!;
      pushLog(
        state,
        isRematch
          ? `Rematch started! ${first.name} rolls first.`
          : `Match started! ${first.name} rolls first.`,
        'buy',
        first.accentColor
      );
      events.push({ type: 'TURN_CHANGED', playerId: first.id });
      bumpVersion(state);
      return { state, events };
    }

    case 'END_GAME': {
      if (state.phase === 'lobby' || state.phase === 'game_over') {
        return fail(inputState, 'No active match to end.');
      }
      const actor = getPlayerById(state, action.playerId);
      if (isNetworkMode(state.mode) && (!actor || !actor.isHost)) {
        return fail(inputState, 'Only the host can end the game.');
      }
      state.activeCard = null;
      state.activeAuction = null;
      state.debt = null;
      state.pendingRoll = null;
      state.pendingBuySpaceIndex = null;
      state.pendingCasinoPlayerId = null;
      state.turnDeadline = null;
      state.activeDisconnectVote = null;
      const alive = state.players.filter((p) => !p.bankrupt);
      const ranked = (alive.length > 0 ? alive : state.players)
        .map((p) => ({ id: p.id, nw: calculateNetWorth(state, p.id) }))
        .sort((a, b) => b.nw - a.nw);
      state.winnerId = ranked[0]?.id ?? null;
      state.phase = 'game_over';
      const winner = state.winnerId ? getPlayerById(state, state.winnerId) : null;
      pushLog(
        state,
        `${actor?.name ?? 'Host'} ended the match.${winner ? ` ${winner.name} leads with highest net worth!` : ''}`,
        'warn',
        winner?.accentColor
      );
      if (state.winnerId) {
        events.push({ type: 'VICTORY', winnerId: state.winnerId });
      }
      bumpVersion(state);
      return { state, events };
    }

    case 'RETURN_TO_LOBBY': {
      if (state.phase === 'lobby') {
        return fail(inputState, 'Already in lobby.');
      }
      const actor = getPlayerById(state, action.playerId);
      if (isNetworkMode(state.mode) && (!actor || !actor.isHost)) {
        return fail(inputState, 'Only the host can return the room to the lobby.');
      }
      for (const s of state.spaces) {
        s.ownerId = null;
        s.level = 0;
        s.mortgaged = false;
        s.mortgageTurnsLeft = null;
      }
      for (const p of state.players) {
        p.cash = state.houseRules.startingCash;
        p.position = 0;
        p.inTaxAudit = false;
        p.auditTurns = 0;
        p.waiverCards = 0;
        p.bankrupt = false;
        p.lastRoll = null;
      }
      state.phase = 'lobby';
      state.turnOrder = [];
      state.activePlayerIndex = 0;
      state.turnNumber = 0;
      state.doublesStreak = 0;
      state.hasRolledThisTurn = false;
      state.canRollAgain = false;
      state.lastDice = null;
      state.cashbackPot = 0;
      state.activeCard = null;
      state.activeAuction = null;
      state.debt = null;
      state.pendingTrades = [];
      state.pendingRoll = null;
      state.winnerId = null;
      state.turnDeadline = null;
      state.pendingBuySpaceIndex = null;
      state.pendingCasinoPlayerId = null;
      state.lastCasinoResult = null;
      state.buildsThisTurn = 0;
      state.activeDisconnectVote = null;
      const seed = deriveSyncHashSeed(`${state.roomId}-lobby-${action.now ?? 1}`);
      const allCards = Object.values(ALL_CARDS_BY_ID);
      state.marketNewsDeck = shuffleDeterministic(
        allCards.filter((c) => c.deck === 'market_news').map((c) => c.id),
        seed ^ 0x85ebca6b
      );
      state.bankStatementDeck = shuffleDeterministic(
        allCards.filter((c) => c.deck === 'bank_statement').map((c) => c.id),
        seed ^ 0xc2b2ae35
      );
      pushLog(state, `${actor?.name ?? 'Host'} returned the room to the lobby.`, 'neutral');
      bumpVersion(state);
      return { state, events };
    }

    case 'ROLL_RESULT': {
      if (state.phase !== 'rolling') return fail(inputState, 'Not ready to roll.');
      const active = getActivePlayer(state);
      if (!active || active.id !== action.playerId) return fail(inputState, 'Not your turn.');
      const d1 = Math.max(1, Math.min(6, Math.round(action.die1)));
      const d2 = Math.max(1, Math.min(6, Math.round(action.die2)));
      const total = d1 + d2;
      const isDoubles = d1 === d2;

      active.lastRoll = [d1, d2];
      state.lastDice = [d1, d2];
      state.hasRolledThisTurn = true;
      state.pendingRoll = null;
      state.pendingBuySpaceIndex = null;
      state.pendingCasinoPlayerId = null;
      events.push({
        type: 'DICE_ROLLED',
        die1: d1,
        die2: d2,
        playerId: active.id,
        animSeed: action.animSeed ?? state.rngSeed + state.stateVersion,
      });

      // Handle Jail roll
      if (active.inTaxAudit) {
        if (isDoubles) {
          active.inTaxAudit = false;
          active.auditTurns = 0;
          state.canRollAgain = false;
          pushLog(state, `${active.name} rolled doubles (${d1}+${d2}) and got out of Jail!`, 'buy', active.accentColor);
        } else {
          active.auditTurns += 1;
          if (active.auditTurns >= 3) {
            active.inTaxAudit = false;
            active.auditTurns = 0;
            pushLog(state, `${active.name} completed 3 turns in Jail and paid ${formatINR(500)} bail.`, 'warn', active.accentColor);
            chargePlayer(state, active, 500, null, 'Jail bail', events, true);
            if (state.debt !== null) {
              bumpVersion(state);
              return { state, events };
            }
          } else {
            state.canRollAgain = false;
            state.phase = 'action';
            pushLog(
              state,
              `${active.name} rolled ${d1}+${d2} — still in Jail (${active.auditTurns}/3).`,
              'neutral',
              active.accentColor
            );
            finishLandingStep(state, events, action.now);
            bumpVersion(state);
            return { state, events };
          }
        }
      } else {
        if (isDoubles) {
          state.doublesStreak += 1;
          if (state.doublesStreak >= 3) {
            pushLog(state, `${active.name} rolled 3 doubles in a row!`, 'warn', active.accentColor);
            sendToTaxAudit(state, active, events, 'doubles');
            state.phase = 'action';
            finishLandingStep(state, events, action.now);
            bumpVersion(state);
            return { state, events };
          }
          state.canRollAgain = true;
        } else {
          state.doublesStreak = 0;
          state.canRollAgain = false;
        }
      }

      const from = active.position;
      const to = (from + total) % 40;
      const path = buildMovePath(from, total);
      active.position = to;
      events.push({ type: 'TOKEN_MOVED', playerId: active.id, from, to, path });
      pushLog(
        state,
        `${active.name} rolled ${d1} + ${d2} = ${total}${isDoubles ? ' (Doubles!)' : ''}.`,
        'neutral',
        active.accentColor
      );

      creditPaydayIfPassed(state, active, from, to, true, events);
      resolveLanding(state, active, total, events);
      finishLandingStep(state, events, action.now);
      bumpVersion(state);
      return { state, events };
    }

    case 'DISMISS_CARD': {
      state.activeCard = null;
      finishLandingStep(state, events);
      bumpVersion(state);
      return { state, events };
    }

    case 'BUY_PROPERTY': {
      if (state.phase !== 'action') return fail(inputState, 'Cannot buy right now.');
      const active = getActivePlayer(state);
      if (!active || active.id !== action.playerId) return fail(inputState, 'Not your turn.');
      const idx = action.spaceIndex ?? state.pendingBuySpaceIndex;
      if (idx === null || idx === undefined) return fail(inputState, 'No property available to buy.');
      const space = state.spaces[idx];
      if (!space || space.ownerId !== null || space.price <= 0) {
        return fail(inputState, 'Brand is not for sale.');
      }
      if (active.cash < space.price) return fail(inputState, `Need ${formatINR(space.price)} to buy ${space.name}.`);

      active.cash -= space.price;
      space.ownerId = active.id;
      space.mortgaged = false;
      space.mortgageTurnsLeft = null;
      state.pendingBuySpaceIndex = null;
      events.push({ type: 'SPACE_BOUGHT', spaceIndex: space.index, playerId: active.id, color: active.accentColor });
      events.push({ type: 'CASH_CHANGE', playerId: active.id, delta: -space.price });
      pushLog(state, `${active.name} bought ${space.name} for ${formatINR(space.price)}.`, 'buy', active.accentColor);
      finishLandingStep(state, events, action.now);
      bumpVersion(state);
      return { state, events };
    }

    case 'DECLINE_PROPERTY': {
      if (state.phase !== 'action') return fail(inputState, 'Cannot decline right now.');
      const active = getActivePlayer(state);
      if (!active || active.id !== action.playerId) return fail(inputState, 'Not your turn.');
      const idx = state.pendingBuySpaceIndex;
      if (idx === null) return fail(inputState, 'No pending purchase.');
      const space = state.spaces[idx];
      state.pendingBuySpaceIndex = null;

      if (state.houseRules.auctionsEnabled && alivePlayers(state).length >= 2) {
        const startingBid = getAuctionStartBid(
          space.price,
          state.houseRules.auctionStartPercent ?? 10
        );
        const durationSec = getAuctionDurationSec(state);
        state.phase = 'auction';
        state.activeAuction = {
          spaceIndex: idx,
          startingBid,
          highestBid: 0,
          highestBidderId: null,
          endsAt: (action.now ?? 0) + durationSec * 1000,
          passedPlayerIds: [],
          bidCount: 0,
          lastBidSeq: state.actionSeq,
        };
        events.push({ type: 'AUCTION_SPOTLIGHT', spaceIndex: idx });
        pushLog(
          state,
          `${active.name} passed on ${space.name} — ${durationSec}s Auction started (from ${formatINR(startingBid)})!`,
          'warn',
          active.accentColor
        );
      } else {
        pushLog(state, `${active.name} passed on ${space.name}.`, 'neutral', active.accentColor);
        finishLandingStep(state, events, action.now);
      }
      bumpVersion(state);
      return { state, events };
    }

    case 'PLACE_BID': {
      if (state.phase !== 'auction' || !state.activeAuction) {
        return fail(inputState, 'No active auction.');
      }
      const bidder = getPlayerById(state, action.playerId);
      if (!bidder || bidder.bankrupt) return fail(inputState, 'Invalid bidder.');
      const amount = Math.floor(action.amount);
      const minRequired =
        state.activeAuction.highestBid > 0
          ? state.activeAuction.highestBid + 100
          : state.activeAuction.startingBid ?? 100;
      if (amount < minRequired) {
        return fail(inputState, `Bid must be at least ${formatINR(minRequired)}.`);
      }
      if (bidder.cash < amount) return fail(inputState, 'Insufficient cash for that bid.');

      state.actionSeq += 1;
      state.activeAuction.highestBid = amount;
      state.activeAuction.highestBidderId = bidder.id;
      state.activeAuction.bidCount += 1;
      state.activeAuction.lastBidSeq = state.actionSeq;
      state.activeAuction.passedPlayerIds = state.activeAuction.passedPlayerIds.filter(
        (id) => id !== bidder.id
      );
      // Slight extension if under 4s left (capped by configured auction duration)
      const extendMs = Math.min(4000, getAuctionDurationSec(state) * 1000);
      if (action.now !== undefined && state.activeAuction.endsAt - action.now < extendMs) {
        state.activeAuction.endsAt = action.now + extendMs;
      }
      pushLog(
        state,
        `${bidder.name} bid ${formatINR(amount)} for ${state.spaces[state.activeAuction.spaceIndex].name}.`,
        'money',
        bidder.accentColor
      );
      bumpVersion(state);
      return { state, events };
    }

    case 'PASS_AUCTION': {
      if (state.phase !== 'auction' || !state.activeAuction) {
        return fail(inputState, 'No active auction.');
      }
      if (!state.activeAuction.passedPlayerIds.includes(action.playerId)) {
        state.activeAuction.passedPlayerIds.push(action.playerId);
      }
      const activeIds = alivePlayers(state).map((p) => p.id);
      const remaining = activeIds.filter((id) => !state.activeAuction!.passedPlayerIds.includes(id));
      if (
        remaining.length === 0 ||
        (remaining.length === 1 && remaining[0] === state.activeAuction.highestBidderId)
      ) {
        return gameReducer(state, { type: 'RESOLVE_AUCTION', now: action.now });
      }
      bumpVersion(state);
      return { state, events };
    }

    case 'RESOLVE_AUCTION': {
      if (state.phase !== 'auction' || !state.activeAuction) {
        return fail(inputState, 'No active auction.');
      }
      const auction = state.activeAuction;
      const space = state.spaces[auction.spaceIndex];
      state.activeAuction = null;
      state.phase = 'action';

      if (auction.highestBidderId && auction.highestBid > 0) {
        const winner = getPlayerById(state, auction.highestBidderId);
        if (winner && winner.cash >= auction.highestBid) {
          winner.cash -= auction.highestBid;
          space.ownerId = winner.id;
          space.mortgaged = false;
          space.mortgageTurnsLeft = null;
          events.push({
            type: 'SPACE_BOUGHT',
            spaceIndex: space.index,
            playerId: winner.id,
            color: winner.accentColor,
          });
          events.push({ type: 'CASH_CHANGE', playerId: winner.id, delta: -auction.highestBid });
          pushLog(
            state,
            `${winner.name} won ${space.name} at auction for ${formatINR(auction.highestBid)}!`,
            'buy',
            winner.accentColor
          );
        }
      } else {
        pushLog(state, `No bids for ${space.name} — stays unowned.`, 'neutral');
      }
      finishLandingStep(state, events, action.now);
      bumpVersion(state);
      return { state, events };
    }

    case 'BUILD_UPGRADE': {
      const check = canBuildOnSpace(state, action.playerId, action.spaceIndex);
      if (!check.ok) return fail(inputState, check.reason ?? 'Cannot build.');
      const player = getPlayerById(state, action.playerId)!;
      const space = state.spaces[action.spaceIndex];
      player.cash -= space.buildCost;
      space.level += 1;
      state.buildsThisTurn = (state.buildsThisTurn ?? 0) + 1;
      events.push({ type: 'UPGRADE_BUILT', spaceIndex: space.index, level: space.level, color: space.color });
      events.push({ type: 'CASH_CHANGE', playerId: player.id, delta: -space.buildCost });
      pushLog(
        state,
        `${player.name} upgraded ${space.name} to tier ${space.level}.`,
        'buy',
        player.accentColor
      );
      bumpVersion(state);
      return { state, events };
    }

    case 'SELL_UPGRADE': {
      const check = canSellOnSpace(state, action.playerId, action.spaceIndex);
      if (!check.ok) return fail(inputState, check.reason ?? 'Cannot sell.');
      const player = getPlayerById(state, action.playerId)!;
      const space = state.spaces[action.spaceIndex];
      const refund = Math.floor(space.buildCost / 2);
      space.level -= 1;
      player.cash += refund;
      events.push({ type: 'UPGRADE_SOLD', spaceIndex: space.index, level: space.level });
      events.push({ type: 'CASH_CHANGE', playerId: player.id, delta: refund });
      pushLog(
        state,
        `${player.name} sold an upgrade on ${space.name} for ${formatINR(refund)}.`,
        'money',
        player.accentColor
      );
      bumpVersion(state);
      return { state, events };
    }

    case 'MORTGAGE_PROPERTY': {
      const check = canMortgageSpace(state, action.playerId, action.spaceIndex);
      if (!check.ok) return fail(inputState, check.reason ?? 'Cannot mortgage.');
      const player = getPlayerById(state, action.playerId)!;
      const space = state.spaces[action.spaceIndex];
      space.mortgaged = true;
      const expiryTurns = getMortgageExpiryTurns(state);
      space.mortgageTurnsLeft = expiryTurns;
      player.cash += space.mortgageValue;
      events.push({ type: 'TILE_MORTGAGED', spaceIndex: space.index, mortgaged: true });
      events.push({ type: 'CASH_CHANGE', playerId: player.id, delta: space.mortgageValue });
      pushLog(
        state,
        `${player.name} mortgaged ${space.name} for ${formatINR(space.mortgageValue)} (${expiryTurns} turns to unmortgage).`,
        'money',
        player.accentColor
      );
      bumpVersion(state);
      return { state, events };
    }

    case 'UNMORTGAGE_PROPERTY': {
      const check = canUnmortgageSpace(state, action.playerId, action.spaceIndex);
      if (!check.ok) return fail(inputState, check.reason ?? 'Cannot unmortgage.');
      const player = getPlayerById(state, action.playerId)!;
      const space = state.spaces[action.spaceIndex];
      const cost = getUnmortgageCost(space);
      player.cash -= cost;
      space.mortgaged = false;
      space.mortgageTurnsLeft = null;
      events.push({ type: 'TILE_MORTGAGED', spaceIndex: space.index, mortgaged: false });
      events.push({ type: 'CASH_CHANGE', playerId: player.id, delta: -cost });
      pushLog(
        state,
        `${player.name} unmortgaged ${space.name} for ${formatINR(cost)}.`,
        'buy',
        player.accentColor
      );
      bumpVersion(state);
      return { state, events };
    }

    case 'PAY_AUDIT_FINE': {
      const player = getPlayerById(state, action.playerId);
      if (!player || !player.inTaxAudit) return fail(inputState, 'Not in Jail.');
      if (player.cash < 500) return fail(inputState, `Need ${formatINR(500)} bail to leave Jail.`);
      player.cash -= 500;
      player.inTaxAudit = false;
      player.auditTurns = 0;
      if (state.houseRules.cashbackJackpot) {
        state.cashbackPot += 500;
        events.push({ type: 'TAX_POOLED', amount: 500 });
      }
      events.push({ type: 'CASH_CHANGE', playerId: player.id, delta: -500 });
      pushLog(state, `${player.name} paid ${formatINR(500)} bail to leave Jail.`, 'money', player.accentColor);
      bumpVersion(state);
      return { state, events };
    }

    case 'USE_AUDIT_WAIVER': {
      const player = getPlayerById(state, action.playerId);
      if (!player || !player.inTaxAudit) return fail(inputState, 'Not in Jail.');
      if (player.waiverCards <= 0) return fail(inputState, 'No Jail Pass cards.');
      player.waiverCards -= 1;
      player.inTaxAudit = false;
      player.auditTurns = 0;
      pushLog(state, `${player.name} used a Jail Pass to leave Jail.`, 'card', player.accentColor);
      bumpVersion(state);
      return { state, events };
    }

    case 'PROPOSE_TRADE': {
      const { offer } = action;
      const check = validateTradeOffer(state, offer);
      if (!check.ok) {
        return fail(inputState, check.reason ?? 'Invalid trade offer.');
      }
      const from = getPlayerById(state, offer.fromPlayerId)!;
      const to = getPlayerById(state, offer.toPlayerId)!;
      const active = getActivePlayer(state);
      const shouldQueue =
        action.queue === true ||
        (state.phase !== 'lobby' && state.phase !== 'game_over' && !!active && active.id !== from.id);

      state.actionSeq += 1;
      const tradeId = action.id ?? `tr-${state.stateVersion}-${state.actionSeq}`;
      state.pendingTrades.push({
        ...offer,
        id: tradeId,
        createdAt: action.now ?? state.actionSeq,
        status: shouldQueue ? 'queued' : 'pending',
      });
      pushLog(
        state,
        shouldQueue
          ? `${from.name} queued a trade offer for ${to.name} (sends on ${from.name}'s turn).`
          : `${from.name} proposed a trade to ${to.name}.`,
        'trade',
        from.accentColor
      );
      bumpVersion(state);
      return { state, events };
    }

    case 'RESPOND_TRADE': {
      const trade = state.pendingTrades.find(
        (t) => t.id === action.tradeId && (t.status === 'pending' || t.status === 'queued')
      );
      if (!trade) return fail(inputState, 'Trade not found or already resolved.');

      if (action.decision === 'cancel') {
        if (action.playerId !== trade.fromPlayerId) return fail(inputState, 'Only sender can cancel.');
        trade.status = 'cancelled';
        bumpVersion(state);
        return { state, events };
      }

      if (trade.status !== 'pending') {
        return fail(inputState, 'This trade has not been sent yet.');
      }

      if (action.playerId !== trade.toPlayerId) {
        return fail(inputState, 'Only recipient can respond.');
      }

      if (action.decision === 'decline') {
        trade.status = 'declined';
        const to = getPlayerById(state, trade.toPlayerId);
        pushLog(state, `${to?.name ?? 'Player'} declined the trade.`, 'trade', to?.accentColor);
        bumpVersion(state);
        return { state, events };
      }

      // Accept trade: re-validate balances, ownership, upgrades, and value gap cap atomically
      const check = validateTradeOffer(state, trade);
      if (!check.ok) {
        return fail(inputState, check.reason ?? 'Trade is no longer valid.');
      }
      const from = getPlayerById(state, trade.fromPlayerId)!;
      const to = getPlayerById(state, trade.toPlayerId)!;

      from.cash = from.cash - trade.offerCash + trade.requestCash;
      to.cash = to.cash - trade.requestCash + trade.offerCash;
      from.waiverCards = from.waiverCards - trade.offerWaivers + trade.requestWaivers;
      to.waiverCards = to.waiverCards - trade.requestWaivers + trade.offerWaivers;
      for (const idx of trade.offerSpaces) state.spaces[idx].ownerId = to.id;
      for (const idx of trade.requestSpaces) state.spaces[idx].ownerId = from.id;
      trade.status = 'accepted';

      events.push({ type: 'TRADE_COMPLETED', fromPlayerId: from.id, toPlayerId: to.id });
      pushLog(state, `${to.name} accepted ${from.name}'s trade!`, 'trade', to.accentColor);
      bumpVersion(state);
      return { state, events };
    }

    case 'SETTLE_DEBT': {
      if (state.phase !== 'debt' || !state.debt) return fail(inputState, 'No debt to settle.');
      const debtor = getPlayerById(state, state.debt.debtorId);
      if (!debtor || debtor.id !== action.playerId) return fail(inputState, 'Not your debt.');
      if (debtor.cash < state.debt.amount) {
        return fail(inputState, `Still short ${formatINR(state.debt.amount - debtor.cash)}.`);
      }

      const d = state.debt;
      debtor.cash -= d.amount;
      events.push({ type: 'CASH_CHANGE', playerId: debtor.id, delta: -d.amount });
      if (d.creditorId) {
        const creditor = getPlayerById(state, d.creditorId);
        if (creditor && !creditor.bankrupt) {
          creditor.cash += d.amount;
          events.push({ type: 'CASH_CHANGE', playerId: creditor.id, delta: d.amount });
        }
      } else if (d.poolToCashback && state.houseRules.cashbackJackpot) {
        state.cashbackPot += d.amount;
        events.push({ type: 'TAX_POOLED', amount: d.amount });
      }
      state.debt = null;
      state.phase = 'action';
      pushLog(state, `${debtor.name} settled debt of ${formatINR(d.amount)}.`, 'money', debtor.accentColor);
      finishLandingStep(state, events, action.now);
      bumpVersion(state);
      return { state, events };
    }

    case 'DECLARE_BANKRUPTCY': {
      const player = getPlayerById(state, action.playerId);
      if (!player || player.bankrupt) return fail(inputState, 'Player already bankrupt.');
      const creditorId = state.debt?.debtorId === player.id ? state.debt.creditorId : null;
      const creditor = creditorId ? getPlayerById(state, creditorId) : null;

      // Always return all properties directly to the bank unowned/unbuilt/unmortgaged
      // so other players can immediately purchase them on landing.
      let releasedCount = 0;
      for (const s of state.spaces) {
        if (s.ownerId === player.id) {
          s.ownerId = null;
          s.level = 0;
          s.mortgaged = false;
          s.mortgageTurnsLeft = null;
          releasedCount += 1;
        }
      }
      if (creditor && !creditor.bankrupt) {
        const cashLeft = Math.max(0, player.cash);
        if (cashLeft > 0) {
          creditor.cash += cashLeft;
          events.push({ type: 'CASH_CHANGE', playerId: creditor.id, delta: cashLeft });
        }
        creditor.waiverCards += player.waiverCards;
      }
      // Cancel any pending/queued trades involving the bankrupt player
      for (const t of state.pendingTrades) {
        if (
          (t.status === 'pending' || t.status === 'queued') &&
          (t.fromPlayerId === player.id || t.toPlayerId === player.id)
        ) {
          t.status = 'cancelled';
        }
      }

      player.cash = 0;
      player.waiverCards = 0;
      player.bankrupt = true;
      state.debt = null;
      state.pendingBuySpaceIndex = null;
      state.pendingCasinoPlayerId = null;
      events.push({ type: 'PLAYER_BANKRUPT', playerId: player.id });
      pushLog(
        state,
        releasedCount > 0
          ? `${player.name} declared bankruptcy — ${releasedCount} brand${releasedCount === 1 ? '' : 's'} returned to the bank!`
          : `${player.name} declared bankruptcy.`,
        'warn',
        player.accentColor
      );

      if (!checkWinner(state, events)) {
        advanceTurn(state, events, action.now);
      }
      bumpVersion(state);
      return { state, events };
    }

    case 'END_TURN': {
      if (state.phase === 'debt') return fail(inputState, 'Settle your debt first.');
      if (state.phase === 'auction') return fail(inputState, 'Finish the auction first.');
      if (state.phase === 'lobby' || state.phase === 'game_over') return fail(inputState, 'No active turn.');
      const active = getActivePlayer(state);
      if (!active || active.id !== action.playerId) return fail(inputState, 'Not your turn.');
      if (!state.hasRolledThisTurn) return fail(inputState, 'Roll the dice first.');
      if (state.pendingBuySpaceIndex !== null && state.houseRules.auctionsEnabled) {
        return gameReducer(state, { type: 'DECLINE_PROPERTY', playerId: active.id, now: action.now });
      }
      state.pendingBuySpaceIndex = null;
      state.pendingCasinoPlayerId = null;
      state.activeCard = null;

      if (state.canRollAgain && !active.inTaxAudit && !active.bankrupt) {
        state.canRollAgain = false;
        state.hasRolledThisTurn = false;
        state.buildsThisTurn = 0;
        state.phase = 'rolling';
        setTurnTimer(state, action.now);
        pushLog(state, `${active.name} gets a bonus roll for doubles!`, 'buy', active.accentColor);
      } else {
        advanceTurn(state, events, action.now);
      }
      bumpVersion(state);
      return { state, events };
    }

    case 'TURN_TIMEOUT': {
      if (state.phase === 'auction') {
        return gameReducer(state, { type: 'RESOLVE_AUCTION', now: action.now });
      }
      const active = getActivePlayer(state);
      if (!active) return { state: inputState, events };
      if (state.phase === 'action') {
        return gameReducer(state, { type: 'END_TURN', playerId: active.id, now: action.now });
      }
      return { state: inputState, events };
    }

    case 'SET_PEER_STATUS': {
      const p = getPlayerById(state, action.playerId);
      if (!p) return { state: inputState, events };
      p.connectionStatus = action.status;
      if (action.peerId !== undefined) p.peerId = action.peerId;
      if (!state.disconnectPolicies) state.disconnectPolicies = {};

      if (action.status === 'offline' || action.status === 'reconnecting') {
        if (!state.disconnectPolicies[p.id]) {
          state.disconnectPolicies[p.id] = 'skip';
        }
        // Migrate host to the next connected human in join order if the current host went offline
        if (p.isHost) {
          const nextHost = state.players.find(
            (pl) =>
              pl.id !== p.id &&
              !pl.isBot &&
              !pl.bankrupt &&
              pl.connectionStatus !== 'offline' &&
              pl.connectionStatus !== 'reconnecting'
          );
          if (nextHost) {
            p.isHost = false;
            nextHost.isHost = true;
            pushLog(
              state,
              `${nextHost.name} took over as host while ${p.name} is offline.`,
              'warn',
              nextHost.accentColor
            );
          }
        }
      } else if (action.status === 'connected') {
        delete state.disconnectPolicies[p.id];
        if (state.activeDisconnectVote?.targetPlayerId === p.id) {
          state.activeDisconnectVote = null;
        }
      }
      bumpVersion(state);
      return { state, events };
    }

    case 'RECONNECT_PLAYER': {
      const p = getPlayerById(state, action.playerId);
      if (!p) return { state: inputState, events };
      p.connectionStatus = 'connected';
      if (action.peerId !== undefined) p.peerId = action.peerId;
      if (state.disconnectPolicies) {
        delete state.disconnectPolicies[p.id];
      }
      if (state.activeDisconnectVote?.targetPlayerId === p.id) {
        state.activeDisconnectVote = null;
      }
      pushLog(state, `${p.name} reconnected and resumed control.`, 'buy', p.accentColor);
      bumpVersion(state);
      return { state, events };
    }

    case 'PROPOSE_DISCONNECT_POLICY': {
      const host = getPlayerById(state, action.hostPlayerId);
      const target = getPlayerById(state, action.targetPlayerId);
      if (!host || !host.isHost) {
        return fail(inputState, 'Only the host can propose disconnect handling.');
      }
      if (!target || target.bankrupt || target.isBot) {
        return fail(inputState, 'Target player is not eligible.');
      }
      if (target.connectionStatus !== 'offline' && target.connectionStatus !== 'reconnecting') {
        target.connectionStatus = 'reconnecting';
      }
      if (!state.disconnectPolicies) state.disconnectPolicies = {};
      if (!state.disconnectPolicies[target.id]) {
        state.disconnectPolicies[target.id] = 'skip';
      }
      const eligible = getConnectedHumanVoterIds(state, target.id);
      if (eligible.length === 0) {
        return fail(inputState, 'No connected players to vote.');
      }
      if (!state.disconnectPolicies) state.disconnectPolicies = {};

      // Single connected human host decides directly
      if (eligible.length === 1 && eligible[0] === host.id) {
        state.disconnectPolicies[target.id] = action.proposedPolicy;
        state.activeDisconnectVote = null;
        pushLog(
          state,
          action.proposedPolicy === 'bot_proxy'
            ? `Hard Bot proxy enabled for ${target.name} until they reconnect.`
            : `${target.name}'s turns will be skipped until they reconnect.`,
          'warn',
          target.accentColor
        );
        const ap = getActivePlayer(state);
        if (action.proposedPolicy === 'skip' && ap?.id === target.id && state.phase === 'rolling') {
          advanceTurn(state, events, action.now);
        }
        bumpVersion(state);
        return { state, events };
      }

      state.activeDisconnectVote = {
        targetPlayerId: target.id,
        proposedPolicy: action.proposedPolicy,
        startedByPlayerId: host.id,
        votes: { [host.id]: action.proposedPolicy },
        eligibleVoterIds: eligible,
        createdAt: action.now ?? state.actionSeq,
      };
      pushLog(
        state,
        `Vote started: ${action.proposedPolicy === 'bot_proxy' ? 'use Hard Bot proxy' : 'skip turns'} for offline player ${target.name}.`,
        'warn',
        target.accentColor
      );
      bumpVersion(state);
      return { state, events };
    }

    case 'CAST_DISCONNECT_VOTE': {
      const voteState = state.activeDisconnectVote;
      if (!voteState) return fail(inputState, 'No active vote.');
      if (!voteState.eligibleVoterIds.includes(action.voterPlayerId)) {
        return fail(inputState, 'Only connected human players can vote.');
      }
      const target = getPlayerById(state, voteState.targetPlayerId);
      if (!target || target.connectionStatus === 'connected') {
        state.activeDisconnectVote = null;
        bumpVersion(state);
        return { state, events };
      }

      voteState.votes[action.voterPlayerId] = action.vote;
      const eligibleCount = voteState.eligibleVoterIds.length;
      const majorityNeeded = Math.floor(eligibleCount / 2) + 1;

      let botVotes = 0;
      let skipVotes = 0;
      for (const vid of voteState.eligibleVoterIds) {
        const v = voteState.votes[vid];
        if (v === 'bot_proxy') botVotes += 1;
        else if (v === 'skip') skipVotes += 1;
      }

      if (!state.disconnectPolicies) state.disconnectPolicies = {};

      if (botVotes >= majorityNeeded) {
        state.disconnectPolicies[target.id] = 'bot_proxy';
        state.activeDisconnectVote = null;
        pushLog(
          state,
          `Majority voted to let Hard Bot play for ${target.name} until they reconnect.`,
          'buy',
          target.accentColor
        );
      } else if (skipVotes >= majorityNeeded || botVotes + skipVotes >= eligibleCount) {
        // Majority chose skip, or vote tied -> safe default is skip turns
        state.disconnectPolicies[target.id] = 'skip';
        state.activeDisconnectVote = null;
        pushLog(
          state,
          `Vote resolved: ${target.name}'s turns will be skipped until they reconnect.`,
          'neutral',
          target.accentColor
        );
        const ap = getActivePlayer(state);
        if (ap?.id === target.id && isSkippedOfflinePlayer(state, target) && state.phase === 'rolling') {
          advanceTurn(state, events, action.now);
        }
      }
      // Check safety: if target is no longer offline, clear stale bot_proxy policy
      if (!isBotProxiedPlayer(state, target) && state.disconnectPolicies[target.id] === 'bot_proxy' && !isSkippedOfflinePlayer(state, target)) {
        delete state.disconnectPolicies[target.id];
      }

      bumpVersion(state);
      return { state, events };
    }

    case 'CANCEL_DISCONNECT_VOTE': {
      const host = getPlayerById(state, action.hostPlayerId);
      if (!host || !host.isHost) return fail(inputState, 'Only host can cancel vote.');
      state.activeDisconnectVote = null;
      bumpVersion(state);
      return { state, events };
    }

    case 'PLAY_CASINO': {
      const player = getPlayerById(state, action.playerId);
      if (!player || player.bankrupt) return fail(inputState, 'Invalid player.');
      if (state.pendingCasinoPlayerId !== action.playerId) {
        return fail(inputState, 'Not your Casino turn.');
      }
      const uniquePicks = Array.from(
        new Set(action.chosenNumbers.filter((n) => Number.isInteger(n) && n >= 1 && n <= 6))
      ).sort((a, b) => a - b);
      if (uniquePicks.length < 1 || uniquePicks.length > 3) {
        return fail(inputState, 'Pick 1, 2, or 3 numbers from 1 to 6.');
      }
      const bet = Math.floor(action.bet);
      if (bet < 10) return fail(inputState, `Minimum Casino bet is ${formatINR(10)}.`);
      if (bet > player.cash) return fail(inputState, 'Not enough cash for that wager.');

      const rolledDie = Math.max(1, Math.min(6, Math.round(action.rolledDie)));
      const won = uniquePicks.includes(rolledDie);
      const payout = won ? calculateCasinoPayout(bet, uniquePicks.length) : 0;
      const netDelta = won ? payout - bet : -bet;

      player.cash += netDelta;
      if (!won && state.houseRules.cashbackJackpot) {
        state.cashbackPot += bet;
        events.push({ type: 'TAX_POOLED', amount: bet });
      }

      state.pendingCasinoPlayerId = null;
      state.lastCasinoResult = {
        playerId: player.id,
        playerName: player.name,
        chosenNumbers: uniquePicks,
        bet,
        rolledDie,
        won,
        payout,
        netDelta,
        timestamp: action.now ?? state.actionSeq,
      };
      events.push({ type: 'CASH_CHANGE', playerId: player.id, delta: netDelta });
      events.push({ type: 'CASINO_RESOLVED', playerId: player.id, rolledDie, won, netDelta });
      pushLog(
        state,
        won
          ? `Casino WIN! ${player.name} rolled ${rolledDie} (picked ${uniquePicks.join(', ')}) and won ${formatINR(netDelta)} profit!`
          : `Casino miss: ${player.name} rolled ${rolledDie} (picked ${uniquePicks.join(', ')}) and lost ${formatINR(bet)}.`,
        won ? 'buy' : 'warn',
        player.accentColor
      );
      finishLandingStep(state, events, action.now);
      bumpVersion(state);
      return { state, events };
    }

    case 'SKIP_CASINO': {
      if (state.pendingCasinoPlayerId !== action.playerId) {
        return { state: inputState, events };
      }
      const player = getPlayerById(state, action.playerId);
      state.pendingCasinoPlayerId = null;
      if (player) {
        pushLog(state, `${player.name} walked past the Casino tables.`, 'neutral', player.accentColor);
      }
      finishLandingStep(state, events);
      bumpVersion(state);
      return { state, events };
    }

    default:
      return { state: inputState, events };
  }
}
