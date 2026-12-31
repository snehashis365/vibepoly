import {
  canPlayCard,
  createOfficialUnoDeck,
  cryptoShuffle,
  formatCardLabel,
  handPointValue,
  hasMatchingColorCard,
  isPowerCard,
  isWildCard,
  sortUnoHand,
} from './deck';
import {
  DEFAULT_UNO_RULES,
  UNO_COLORS,
  type UnoAction,
  type UnoCard,
  type UnoClientView,
  type UnoColor,
  type UnoLogEvent,
  type UnoPlayerServer,
  type UnoReduceResult,
  type UnoRules,
  type UnoState,
} from './types';

export function createInitialUnoState(roomId: string, rules?: Partial<UnoRules>): UnoState {
  return {
    roomId,
    stateVersion: 1,
    phase: 'lobby',
    rules: { ...DEFAULT_UNO_RULES, ...rules },
    players: [],
    turnOrder: [],
    activePlayerIndex: 0,
    direction: 1,
    roundNumber: 0,
    drawPile: [],
    discardPile: [],
    activeColor: 'red',
    pendingDraw: 0,
    pendingDrawSource: null,
    drawnCardId: null,
    pendingChallenge: null,
    unoCatchTargetId: null,
    turnDeadline: null,
    lastRoundSummary: null,
    winnerId: null,
    events: [],
    seq: 0,
  };
}

export function getActiveUnoPlayer(state: UnoState): UnoPlayerServer | null {
  const id = state.turnOrder[state.activePlayerIndex];
  if (!id) return null;
  return state.players.find((p) => p.id === id) ?? null;
}

function nextIndex(state: UnoState, steps = 1): number {
  const len = state.turnOrder.length;
  if (len === 0) return 0;
  return (state.activePlayerIndex + state.direction * steps + len * 16) % len;
}

function computeDeadline(rules: UnoRules, now: number): number | null {
  if (!rules.turnTimerSec || rules.turnTimerSec <= 0) return null;
  return now + rules.turnTimerSec * 1000;
}

function cloneState(state: UnoState): UnoState {
  return {
    ...state,
    rules: { ...state.rules },
    players: state.players.map((p) => ({ ...p, hand: [...p.hand] })),
    turnOrder: [...state.turnOrder],
    drawPile: [...state.drawPile],
    discardPile: [...state.discardPile],
    events: [...state.events],
    pendingChallenge: state.pendingChallenge ? { ...state.pendingChallenge } : null,
    lastRoundSummary: state.lastRoundSummary
      ? {
          ...state.lastRoundSummary,
          scoresByPlayer: { ...state.lastRoundSummary.scoresByPlayer },
          remainingCounts: { ...state.lastRoundSummary.remainingCounts },
        }
      : null,
  };
}

function pushEvent(
  state: UnoState,
  out: UnoLogEvent[],
  ev: Omit<UnoLogEvent, 'id' | 'ts'>,
  now: number
): void {
  state.seq += 1;
  const full: UnoLogEvent = {
    ...ev,
    id: `ue-${state.seq}`,
    ts: now,
  };
  out.push(full);
  state.events.push(full);
  if (state.events.length > 40) {
    state.events = state.events.slice(-40);
  }
}

function reshuffleIfNeeded(state: UnoState, out?: UnoLogEvent[], now?: number): void {
  if (state.drawPile.length > 0) return;
  if (state.discardPile.length <= 1) return;
  const top = state.discardPile[state.discardPile.length - 1];
  const rest = state.discardPile.slice(0, -1);
  state.drawPile = cryptoShuffle(rest);
  state.discardPile = [top];
  if (out) {
    pushEvent(
      state,
      out,
      {
        kind: 'reshuffle',
        amount: state.drawPile.length,
        message: 'Reshuffling discard pile into draw deck!',
      },
      now ?? Date.now()
    );
  }
}

function drawCardsIntoHand(
  state: UnoState,
  player: UnoPlayerServer,
  count: number,
  out?: UnoLogEvent[],
  now?: number
): UnoCard[] {
  const drawn: UnoCard[] = [];
  for (let i = 0; i < count; i++) {
    reshuffleIfNeeded(state, out, now);
    const card = state.drawPile.pop();
    if (!card) break;
    player.hand.push(card);
    drawn.push(card);
  }
  if (drawn.length > 0) {
    player.saidUno = false;
  }
  return drawn;
}

function finishRound(
  state: UnoState,
  out: UnoLogEvent[],
  winner: UnoPlayerServer,
  now: number
): void {
  let points = 0;
  const remainingCounts: Record<string, number> = {};
  for (const p of state.players) {
    remainingCounts[p.id] = p.hand.length;
    if (p.id !== winner.id) {
      points += handPointValue(p.hand);
    }
  }
  winner.score += points;

  const scoresByPlayer: Record<string, number> = {};
  for (const p of state.players) scoresByPlayer[p.id] = p.score;

  state.lastRoundSummary = {
    winnerId: winner.id,
    winnerName: winner.name,
    pointsAwarded: points,
    scoresByPlayer,
    remainingCounts,
  };
  state.pendingDraw = 0;
  state.pendingDrawSource = null;
  state.pendingChallenge = null;
  state.drawnCardId = null;
  state.unoCatchTargetId = null;
  state.turnDeadline = null;

  const matchOver = state.rules.scoreTarget === 0 || winner.score >= state.rules.scoreTarget;
  if (matchOver) {
    state.phase = 'game_over';
    state.winnerId = winner.id;
    pushEvent(
      state,
      out,
      {
        kind: 'game_over',
        actorId: winner.id,
        actorName: winner.name,
        amount: points,
        message:
          state.rules.scoreTarget === 0
            ? `${winner.name} wins the game!`
            : `${winner.name} wins the match with ${winner.score} pts!`,
      },
      now
    );
  } else {
    state.phase = 'round_over';
    pushEvent(
      state,
      out,
      {
        kind: 'round_over',
        actorId: winner.id,
        actorName: winner.name,
        amount: points,
        message: `${winner.name} wins Round ${state.roundNumber} (+${points} pts)!`,
      },
      now
    );
  }
}

function setupRound(state: UnoState, out: UnoLogEvent[], now: number, resetScores: boolean): void {
  if (resetScores) {
    for (const p of state.players) p.score = 0;
    state.roundNumber = 1;
    state.winnerId = null;
  } else {
    state.roundNumber += 1;
  }

  state.lastRoundSummary = null;
  state.turnOrder = state.players.map((p) => p.id);
  state.direction = 1;
  state.activePlayerIndex = 0;
  state.pendingDraw = 0;
  state.pendingDrawSource = null;
  state.drawnCardId = null;
  state.pendingChallenge = null;
  state.unoCatchTargetId = null;

  const deck = cryptoShuffle(createOfficialUnoDeck());
  for (const p of state.players) {
    p.hand = [];
    p.saidUno = false;
  }

  // Deal 7 cards each
  for (let round = 0; round < 7; round++) {
    for (const p of state.players) {
      const c = deck.pop();
      if (c) p.hand.push(c);
    }
  }

  // Flip starting card (Wild Draw Four is never allowed as starting card)
  let starter = deck.pop()!;
  let guard = 0;
  while (starter.kind === 'wild4' && guard < 20) {
    deck.unshift(starter);
    starter = deck.pop()!;
    guard++;
  }

  state.drawPile = deck;
  state.discardPile = [starter];

  pushEvent(
    state,
    out,
    {
      kind: 'start',
      message: `Round ${state.roundNumber} started — ${formatCardLabel(starter)} on top!`,
    },
    now
  );

  if (starter.kind === 'wild') {
    state.activeColor = UNO_COLORS[0];
    state.phase = 'choosing_initial_color';
    state.turnDeadline = computeDeadline(state.rules, now);
    return;
  }

  state.activeColor = starter.color === 'wild' ? 'red' : starter.color;
  state.phase = 'playing';

  if (starter.kind === 'skip') {
    const skipped = getActiveUnoPlayer(state);
    state.activePlayerIndex = nextIndex(state, 1);
    pushEvent(
      state,
      out,
      {
        kind: 'skip',
        targetId: skipped?.id,
        targetName: skipped?.name,
        message: `Starting Skip! ${skipped?.name ?? 'First player'} is skipped.`,
      },
      now
    );
  } else if (starter.kind === 'reverse') {
    state.direction = -1;
    if (state.turnOrder.length === 2) {
      state.activePlayerIndex = nextIndex(state, 1);
    } else {
      state.activePlayerIndex = state.turnOrder.length - 1;
    }
    pushEvent(
      state,
      out,
      { kind: 'reverse', message: 'Starting Reverse! Play goes counter-clockwise.' },
      now
    );
  } else if (starter.kind === 'draw2') {
    const first = getActiveUnoPlayer(state);
    if (state.rules.allowStacking) {
      state.pendingDraw = 2;
      state.pendingDrawSource = 'draw2';
    } else if (first) {
      drawCardsIntoHand(state, first, 2);
      state.activePlayerIndex = nextIndex(state, 1);
      pushEvent(
        state,
        out,
        {
          kind: 'draw2',
          targetId: first.id,
          targetName: first.name,
          amount: 2,
          message: `Starting +2! ${first.name} draws 2 and is skipped.`,
        },
        now
      );
    }
  }

  state.turnDeadline = computeDeadline(state.rules, now);
}

function advanceTurn(state: UnoState, steps: number, now: number): void {
  state.activePlayerIndex = nextIndex(state, steps);
  state.drawnCardId = null;
  state.turnDeadline = computeDeadline(state.rules, now);
}

export function unoReducer(input: UnoState, action: UnoAction): UnoReduceResult {
  const now = ('now' in action && typeof action.now === 'number' ? action.now : Date.now());
  const state = cloneState(input);
  const newEvents: UnoLogEvent[] = [];

  const fail = (error: string): UnoReduceResult => ({ state: input, newEvents: [], error });

  switch (action.type) {
    case 'JOIN_LOBBY': {
      if (state.phase !== 'lobby') return fail('Game already in progress.');
      const existing = state.players.find((p) => p.id === action.player.id);
      if (existing) {
        existing.connectionStatus = 'connected';
        existing.name = action.player.name || existing.name;
        existing.accentColor = action.player.accentColor || existing.accentColor;
        existing.avatarDataUrl = action.player.avatarDataUrl;
        state.stateVersion += 1;
        return { state, newEvents };
      }
      if (state.players.length >= state.rules.maxPlayers) {
        return fail('Room is full.');
      }
      const isHost = Boolean(action.player.isHost) || state.players.length === 0;
      state.players.push({
        id: action.player.id,
        name: (action.player.name || 'Player').slice(0, 20),
        accentColor: action.player.accentColor || '#d4a14a',
        avatarDataUrl: action.player.avatarDataUrl ?? null,
        hand: [],
        score: 0,
        saidUno: false,
        connectionStatus: action.player.isBot ? 'local' : 'connected',
        isHost,
        isBot: Boolean(action.player.isBot),
        botDifficulty: action.player.botDifficulty,
      });
      state.stateVersion += 1;
      return { state, newEvents };
    }

    case 'LEAVE_LOBBY': {
      if (state.phase !== 'lobby') return fail('Cannot leave lobby mid-game.');
      const idx = state.players.findIndex((p) => p.id === action.playerId);
      if (idx === -1) return { state: input, newEvents };
      const wasHost = state.players[idx].isHost;
      state.players.splice(idx, 1);
      if (wasHost && state.players.length > 0) {
        const nextHuman = state.players.find((p) => !p.isBot) ?? state.players[0];
        nextHuman.isHost = true;
      }
      state.stateVersion += 1;
      return { state, newEvents };
    }

    case 'UPDATE_PROFILE': {
      const p = state.players.find((pl) => pl.id === action.playerId);
      if (!p) return fail('Player not found.');
      if (action.name !== undefined) p.name = action.name.slice(0, 20);
      if (action.accentColor !== undefined) p.accentColor = action.accentColor;
      if (action.avatarDataUrl !== undefined) p.avatarDataUrl = action.avatarDataUrl;
      state.stateVersion += 1;
      return { state, newEvents };
    }

    case 'UPDATE_RULES': {
      if (state.phase !== 'lobby') return fail('Rules can only be changed in the lobby.');
      const sender = state.players.find((p) => p.id === action.playerId);
      if (!sender?.isHost) return fail('Only the host can change rules.');
      state.rules = {
        ...state.rules,
        ...action.rules,
        maxPlayers: Math.min(8, Math.max(2, action.rules.maxPlayers ?? state.rules.maxPlayers)),
      };
      state.stateVersion += 1;
      return { state, newEvents };
    }

    case 'SET_PLAYER_STATUS': {
      const p = state.players.find((pl) => pl.id === action.playerId);
      if (!p) return { state: input, newEvents };
      p.connectionStatus = action.status;
      state.stateVersion += 1;
      return { state, newEvents };
    }

    case 'START_GAME': {
      if (state.phase !== 'lobby') return fail('Game already started.');
      const sender = state.players.find((p) => p.id === action.playerId);
      if (!sender?.isHost) return fail('Only the host can start.');
      if (state.players.length < 2) return fail('Need at least 2 players to start.');
      setupRound(state, newEvents, now, true);
      state.stateVersion += 1;
      return { state, newEvents };
    }

    case 'START_NEXT_ROUND': {
      if (state.phase !== 'round_over') return fail('Not between rounds.');
      const sender = state.players.find((p) => p.id === action.playerId);
      if (!sender?.isHost) return fail('Only the host can start the next round.');
      setupRound(state, newEvents, now, false);
      state.stateVersion += 1;
      return { state, newEvents };
    }

    case 'RETURN_TO_LOBBY': {
      const sender = state.players.find((p) => p.id === action.playerId);
      if (!sender?.isHost) return fail('Only the host can return to the lobby.');
      state.phase = 'lobby';
      state.turnOrder = [];
      state.activePlayerIndex = 0;
      state.drawPile = [];
      state.discardPile = [];
      state.pendingDraw = 0;
      state.pendingDrawSource = null;
      state.drawnCardId = null;
      state.pendingChallenge = null;
      state.unoCatchTargetId = null;
      state.turnDeadline = null;
      state.lastRoundSummary = null;
      state.winnerId = null;
      for (const p of state.players) {
        p.hand = [];
        p.score = 0;
        p.saidUno = false;
      }
      state.stateVersion += 1;
      return { state, newEvents };
    }

    case 'CHOOSE_INITIAL_COLOR': {
      if (state.phase !== 'choosing_initial_color') return fail('Not choosing initial color.');
      const ap = getActiveUnoPlayer(state);
      if (!ap || ap.id !== action.playerId) return fail('Not your turn.');
      if (!UNO_COLORS.includes(action.color)) return fail('Invalid color.');
      state.activeColor = action.color;
      state.phase = 'playing';
      state.turnDeadline = computeDeadline(state.rules, now);
      pushEvent(
        state,
        newEvents,
        {
          kind: 'wild',
          actorId: ap.id,
          actorName: ap.name,
          color: action.color,
          message: `${ap.name} chose ${action.color.toUpperCase()}.`,
        },
        now
      );
      state.stateVersion += 1;
      return { state, newEvents };
    }

    case 'SAY_UNO': {
      if (state.phase !== 'playing') return fail('Game is not active.');
      if (!state.rules.unoCallEnabled) return { state: input, newEvents };
      const player = state.players.find((p) => p.id === action.playerId);
      if (!player) return fail('Player not found.');
      if (player.hand.length > 2) return fail('You can only call UNO with 1 or 2 cards.');

      // House rule: calling UNO while holding ONLY a power card incurs a +2 penalty
      if (
        state.rules.disallowPowerCardFinish &&
        player.hand.length === 1 &&
        isPowerCard(player.hand[0])
      ) {
        drawCardsIntoHand(state, player, 2, newEvents, now);
        state.unoCatchTargetId = null;
        pushEvent(
          state,
          newEvents,
          {
            kind: 'power_penalty',
            actorId: player.id,
            actorName: player.name,
            amount: 2,
            message: `${player.name} can't finish on a power card! +2 penalty.`,
          },
          now
        );
        state.stateVersion += 1;
        return { state, newEvents };
      }

      player.saidUno = true;
      if (state.unoCatchTargetId === player.id) {
        state.unoCatchTargetId = null;
      }
      pushEvent(
        state,
        newEvents,
        {
          kind: 'uno',
          actorId: player.id,
          actorName: player.name,
          message: `${player.name} yelled UNO!`,
        },
        now
      );
      state.stateVersion += 1;
      return { state, newEvents };
    }

    case 'CATCH_UNO': {
      if (state.phase !== 'playing') return fail('Game is not active.');
      if (!state.rules.unoCallEnabled) return fail('UNO penalty is disabled.');
      if (!state.unoCatchTargetId || state.unoCatchTargetId !== action.targetId) {
        return fail('No player to catch right now.');
      }
      if (action.playerId === action.targetId) return fail('Cannot catch yourself.');
      const catcher = state.players.find((p) => p.id === action.playerId);
      const target = state.players.find((p) => p.id === action.targetId);
      if (!catcher || !target) return fail('Player not found.');

      drawCardsIntoHand(state, target, 2, newEvents, now);
      state.unoCatchTargetId = null;
      pushEvent(
        state,
        newEvents,
        {
          kind: 'catch',
          actorId: catcher.id,
          actorName: catcher.name,
          targetId: target.id,
          targetName: target.name,
          amount: 2,
          message: `${catcher.name} caught ${target.name} without UNO! +2 cards.`,
        },
        now
      );
      state.stateVersion += 1;
      return { state, newEvents };
    }

    case 'PLAY_CARD': {
      if (state.phase !== 'playing') return fail('Not in play phase.');
      const ap = getActiveUnoPlayer(state);
      if (!ap || ap.id !== action.playerId) return fail('Not your turn.');
      const cardIdx = ap.hand.findIndex((c) => c.id === action.cardId);
      if (cardIdx === -1) return fail('Card not in your hand.');
      const card = ap.hand[cardIdx];

      // If player drew a playable card this turn, only that drawn card may be played
      if (state.drawnCardId && card.id !== state.drawnCardId) {
        return fail('Play the card you just drew, or press Pass.');
      }

      const topDiscard = state.discardPile[state.discardPile.length - 1] ?? null;
      if (
        !canPlayCard(
          card,
          topDiscard,
          state.activeColor,
          state.pendingDraw,
          state.pendingDrawSource,
          state.rules,
          ap.hand.length
        )
      ) {
        if (
          state.rules.disallowPowerCardFinish &&
          ap.hand.length === 1 &&
          isPowerCard(card) &&
          state.pendingDraw === 0
        ) {
          return fail("Can't finish on a power card — draw a card instead.");
        }
        return fail('That card cannot be played right now.');
      }

      if (isWildCard(card) && (!action.chosenColor || !UNO_COLORS.includes(action.chosenColor))) {
        return fail('Choose a color for your Wild card.');
      }

      // Close previous player's UNO catch window once the next player takes an action
      if (state.unoCatchTargetId && state.unoCatchTargetId !== ap.id) {
        state.unoCatchTargetId = null;
      }

      // Snapshot whether offender had a matching-color card BEFORE removing played card
      const hadColorMatchBeforePlay = hasMatchingColorCard(ap.hand, state.activeColor);
      const previousColor = state.activeColor;
      const wasStacking = state.pendingDraw > 0;

      // Remove card & place on discard pile
      ap.hand.splice(cardIdx, 1);
      state.discardPile.push(card);
      state.pendingChallenge = null;
      state.drawnCardId = null;

      if (isWildCard(card)) {
        state.activeColor = action.chosenColor!;
      } else {
        state.activeColor = card.color as UnoColor;
      }

      // Check win immediately (last card played!)
      if (ap.hand.length === 0) {
        // Note: if final card is +2 or +4, we still just end the round cleanly after scoring
        pushEvent(
          state,
          newEvents,
          {
            kind: 'play',
            actorId: ap.id,
            actorName: ap.name,
            color: state.activeColor,
            message: `${ap.name} played ${formatCardLabel(card)}.`,
          },
          now
        );
        finishRound(state, newEvents, ap, now);
        state.stateVersion += 1;
        return { state, newEvents };
      }

      // Track UNO catch window if player dropped to 1 card without calling UNO
      if (state.rules.unoCallEnabled && ap.hand.length === 1) {
        if (!ap.saidUno) {
          state.unoCatchTargetId = ap.id;
        }
      } else if (ap.hand.length > 1) {
        ap.saidUno = false;
      }

      // Apply card effect
      if (card.kind === 'skip') {
        const skippedIdx = nextIndex(state, 1);
        const skipped = state.players.find((p) => p.id === state.turnOrder[skippedIdx]);
        pushEvent(
          state,
          newEvents,
          {
            kind: 'skip',
            actorId: ap.id,
            actorName: ap.name,
            targetId: skipped?.id,
            targetName: skipped?.name,
            color: state.activeColor,
            message: `${ap.name} skipped ${skipped?.name ?? 'next player'}!`,
          },
          now
        );
        advanceTurn(state, 2, now);
      } else if (card.kind === 'reverse') {
        state.direction = state.direction === 1 ? -1 : 1;
        pushEvent(
          state,
          newEvents,
          {
            kind: 'reverse',
            actorId: ap.id,
            actorName: ap.name,
            color: state.activeColor,
            message:
              state.turnOrder.length === 2
                ? `${ap.name} reversed (acts as Skip!).`
                : `${ap.name} reversed direction!`,
          },
          now
        );
        if (state.turnOrder.length === 2) {
          advanceTurn(state, 2, now);
        } else {
          advanceTurn(state, 1, now);
        }
      } else if (card.kind === 'draw2') {
        const victimIdx = nextIndex(state, 1);
        const victim = state.players.find((p) => p.id === state.turnOrder[victimIdx]);
        const newPending = wasStacking ? state.pendingDraw + 2 : 2;
        const victimCanCounter = Boolean(
          state.rules.allowStacking &&
            victim &&
            victim.hand.some((c) => c.kind === 'draw2' || c.kind === 'wild4')
        );

        if (victimCanCounter) {
          state.pendingDraw = newPending;
          state.pendingDrawSource = 'draw2';
          pushEvent(
            state,
            newEvents,
            {
              kind: wasStacking ? 'stack' : 'draw2',
              actorId: ap.id,
              actorName: ap.name,
              color: state.activeColor,
              amount: newPending,
              message: wasStacking
                ? `${ap.name} stacked +2! Penalty is now +${newPending}.`
                : `${ap.name} played +2!`,
            },
            now
          );
          advanceTurn(state, 1, now);
        } else {
          if (victim) drawCardsIntoHand(state, victim, newPending, newEvents, now);
          state.pendingDraw = 0;
          state.pendingDrawSource = null;
          pushEvent(
            state,
            newEvents,
            {
              kind: wasStacking ? 'stack' : 'draw2',
              actorId: ap.id,
              actorName: ap.name,
              targetId: victim?.id,
              targetName: victim?.name,
              color: state.activeColor,
              amount: newPending,
              message: `${ap.name} played +2! ${victim?.name ?? 'Next player'} draws ${newPending}.`,
            },
            now
          );
          if (victim) {
            pushEvent(
              state,
              newEvents,
              {
                kind: 'draw',
                actorId: victim.id,
                actorName: victim.name,
                amount: newPending,
                message: `${victim.name} couldn't counter — drew ${newPending}!`,
              },
              now
            );
          }
          advanceTurn(state, 2, now);
        }
      } else if (card.kind === 'wild4') {
        const nextVictimIdx = nextIndex(state, 1);
        const victim = state.players.find((p) => p.id === state.turnOrder[nextVictimIdx]);
        const newPending = wasStacking ? state.pendingDraw + 4 : 4;
        const victimCanStack4 = Boolean(
          state.rules.allowStacking && victim && victim.hand.some((c) => c.kind === 'wild4')
        );

        if (!wasStacking && state.rules.allowWild4Challenge && victim) {
          state.pendingDraw = 4;
          state.pendingDrawSource = 'wild4';
          state.pendingChallenge = {
            offenderId: ap.id,
            offenderName: ap.name,
            victimId: victim.id,
            previousColor,
            offenderHadColorMatch: hadColorMatchBeforePlay,
            drawCount: 4,
          };
          pushEvent(
            state,
            newEvents,
            {
              kind: 'wild4',
              actorId: ap.id,
              actorName: ap.name,
              color: state.activeColor,
              amount: 4,
              message: `${ap.name} played Wild +4 → ${state.activeColor.toUpperCase()}!`,
            },
            now
          );
          advanceTurn(state, 1, now);
        } else if (victimCanStack4) {
          state.pendingDraw = newPending;
          state.pendingDrawSource = 'wild4';
          pushEvent(
            state,
            newEvents,
            {
              kind: wasStacking ? 'stack' : 'wild4',
              actorId: ap.id,
              actorName: ap.name,
              color: state.activeColor,
              amount: newPending,
              message: wasStacking
                ? `${ap.name} stacked Wild +4 → ${state.activeColor.toUpperCase()}! (+${newPending})`
                : `${ap.name} played Wild +4 → ${state.activeColor.toUpperCase()}!`,
            },
            now
          );
          advanceTurn(state, 1, now);
        } else {
          if (victim) drawCardsIntoHand(state, victim, newPending, newEvents, now);
          state.pendingDraw = 0;
          state.pendingDrawSource = null;
          pushEvent(
            state,
            newEvents,
            {
              kind: wasStacking ? 'stack' : 'wild4',
              actorId: ap.id,
              actorName: ap.name,
              targetId: victim?.id,
              targetName: victim?.name,
              color: state.activeColor,
              amount: newPending,
              message: `${ap.name} played Wild +4 → ${state.activeColor.toUpperCase()}!`,
            },
            now
          );
          if (victim) {
            pushEvent(
              state,
              newEvents,
              {
                kind: 'draw',
                actorId: victim.id,
                actorName: victim.name,
                amount: newPending,
                message: `${victim.name} couldn't counter — drew ${newPending}!`,
              },
              now
            );
          }
          advanceTurn(state, 2, now);
        }
      } else if (card.kind === 'wild') {
        pushEvent(
          state,
          newEvents,
          {
            kind: 'wild',
            actorId: ap.id,
            actorName: ap.name,
            color: state.activeColor,
            message: `${ap.name} played Wild → ${state.activeColor.toUpperCase()}.`,
          },
          now
        );
        advanceTurn(state, 1, now);
      } else {
        pushEvent(
          state,
          newEvents,
          {
            kind: 'play',
            actorId: ap.id,
            actorName: ap.name,
            color: state.activeColor,
            message: `${ap.name} played ${formatCardLabel(card)}.`,
          },
          now
        );
        advanceTurn(state, 1, now);
      }

      state.stateVersion += 1;
      return { state, newEvents };
    }

    case 'ACCEPT_WILD4':
    case 'DRAW_CARD': {
      if (state.phase !== 'playing') return fail('Not in play phase.');
      const ap = getActiveUnoPlayer(state);
      if (!ap || ap.id !== action.playerId) return fail('Not your turn.');
      if (state.drawnCardId) return fail('You already drew a card — play it or pass.');

      // Close previous player's UNO catch window
      if (state.unoCatchTargetId && state.unoCatchTargetId !== ap.id) {
        state.unoCatchTargetId = null;
      }

      // Penalty draw (from +2 / +4)
      if (state.pendingDraw > 0) {
        const count = state.pendingDraw;
        drawCardsIntoHand(state, ap, count, newEvents, now);
        state.pendingDraw = 0;
        state.pendingDrawSource = null;
        state.pendingChallenge = null;
        pushEvent(
          state,
          newEvents,
          {
            kind: 'draw',
            actorId: ap.id,
            actorName: ap.name,
            amount: count,
            message: `${ap.name} drew ${count} penalty cards.`,
          },
          now
        );
        advanceTurn(state, 1, now);
        state.stateVersion += 1;
        return { state, newEvents };
      }

      // Normal draw (1 card, or draw-until-playable if enabled)
      const topDiscard = state.discardPile[state.discardPile.length - 1] ?? null;
      let totalDrawn = 0;
      let lastDrawn: UnoCard | null = null;
      const maxDraw = state.rules.drawUntilPlayable ? 24 : 1;

      for (let i = 0; i < maxDraw; i++) {
        const drawn = drawCardsIntoHand(state, ap, 1, newEvents, now);
        if (drawn.length === 0) break;
        lastDrawn = drawn[0];
        totalDrawn += 1;
        if (canPlayCard(lastDrawn, topDiscard, state.activeColor, 0, null, state.rules)) {
          break;
        }
      }

      if (
        lastDrawn &&
        canPlayCard(lastDrawn, topDiscard, state.activeColor, 0, null, state.rules)
      ) {
        state.drawnCardId = lastDrawn.id;
        state.turnDeadline = computeDeadline(state.rules, now);
        pushEvent(
          state,
          newEvents,
          {
            kind: 'draw',
            actorId: ap.id,
            actorName: ap.name,
            amount: totalDrawn,
            message:
              totalDrawn === 1
                ? `${ap.name} drew a card.`
                : `${ap.name} drew ${totalDrawn} cards.`,
          },
          now
        );
      } else {
        pushEvent(
          state,
          newEvents,
          {
            kind: 'draw',
            actorId: ap.id,
            actorName: ap.name,
            amount: totalDrawn,
            message:
              totalDrawn === 1
                ? `${ap.name} drew a card and passed.`
                : `${ap.name} drew ${totalDrawn} cards and passed.`,
          },
          now
        );
        advanceTurn(state, 1, now);
      }

      state.stateVersion += 1;
      return { state, newEvents };
    }

    case 'PASS_TURN': {
      if (state.phase !== 'playing') return fail('Not in play phase.');
      const ap = getActiveUnoPlayer(state);
      if (!ap || ap.id !== action.playerId) return fail('Not your turn.');
      if (!state.drawnCardId) return fail('You must draw a card first.');
      pushEvent(
        state,
        newEvents,
        { kind: 'pass', actorId: ap.id, actorName: ap.name, message: `${ap.name} passed.` },
        now
      );
      advanceTurn(state, 1, now);
      state.stateVersion += 1;
      return { state, newEvents };
    }

    case 'CHALLENGE_WILD4': {
      if (state.phase !== 'playing') return fail('Not in play phase.');
      const ap = getActiveUnoPlayer(state);
      const ch = state.pendingChallenge;
      if (!ap || !ch || ch.victimId !== ap.id) return fail('No Wild +4 to challenge.');
      const offender = state.players.find((p) => p.id === ch.offenderId);
      state.pendingChallenge = null;
      state.pendingDraw = 0;
      state.pendingDrawSource = null;

      if (ch.offenderHadColorMatch && offender) {
        // Challenge succeeded! Offender draws 4, challenger plays normally.
        drawCardsIntoHand(state, offender, 4, newEvents, now);
        pushEvent(
          state,
          newEvents,
          {
            kind: 'challenge_win',
            actorId: ap.id,
            actorName: ap.name,
            targetId: offender.id,
            targetName: offender.name,
            amount: 4,
            message: `${ap.name} caught ${offender.name} bluffing! ${offender.name} draws 4.`,
          },
          now
        );
        state.turnDeadline = computeDeadline(state.rules, now);
      } else {
        // Challenge failed! Challenger draws 6 and loses turn.
        drawCardsIntoHand(state, ap, 6, newEvents, now);
        pushEvent(
          state,
          newEvents,
          {
            kind: 'challenge_fail',
            actorId: ap.id,
            actorName: ap.name,
            targetId: offender?.id,
            targetName: offender?.name,
            amount: 6,
            message: `Legal Wild +4! ${ap.name}'s challenge failed — draws 6!`,
          },
          now
        );
        advanceTurn(state, 1, now);
      }
      state.stateVersion += 1;
      return { state, newEvents };
    }

    case 'TURN_TIMEOUT': {
      if (state.phase === 'choosing_initial_color') {
        const ap = getActiveUnoPlayer(state);
        if (!ap) return { state: input, newEvents };
        return unoReducer(input, {
          type: 'CHOOSE_INITIAL_COLOR',
          playerId: ap.id,
          color: UNO_COLORS[0],
          now,
        });
      }
      if (state.phase !== 'playing') return { state: input, newEvents };
      const ap = getActiveUnoPlayer(state);
      if (!ap) return { state: input, newEvents };
      if (state.drawnCardId) {
        return unoReducer(input, { type: 'PASS_TURN', playerId: ap.id, now });
      }
      return unoReducer(input, { type: 'DRAW_CARD', playerId: ap.id, now });
    }
  }
}

/** Projects the authoritative server state into a safe, hidden-hand view for one player. */
export function projectUnoStateForPlayer(state: UnoState, viewerId: string | null): UnoClientView {
  const viewer = viewerId ? state.players.find((p) => p.id === viewerId) : null;
  const topDiscard =
    state.discardPile.length > 0 ? state.discardPile[state.discardPile.length - 1] : null;
  const recentDiscards = state.discardPile.slice(-4);

  return {
    roomId: state.roomId,
    stateVersion: state.stateVersion,
    phase: state.phase,
    rules: { ...state.rules },
    players: state.players.map((p) => ({
      id: p.id,
      name: p.name,
      accentColor: p.accentColor,
      avatarDataUrl: p.avatarDataUrl,
      handCount: p.hand.length,
      score: p.score,
      saidUno: p.saidUno,
      connectionStatus: p.connectionStatus,
      isHost: p.isHost,
      isBot: p.isBot,
      botDifficulty: p.botDifficulty,
    })),
    myHand: viewer ? sortUnoHand(viewer.hand) : [],
    turnOrder: [...state.turnOrder],
    activePlayerIndex: state.activePlayerIndex,
    direction: state.direction,
    roundNumber: state.roundNumber,
    drawCount: state.drawPile.length,
    topDiscard,
    recentDiscards,
    activeColor: state.activeColor,
    pendingDraw: state.pendingDraw,
    pendingDrawSource: state.pendingDrawSource,
    drawnCardId: viewer && state.turnOrder[state.activePlayerIndex] === viewer.id ? state.drawnCardId : null,
    pendingChallenge: state.pendingChallenge
      ? {
          offenderId: state.pendingChallenge.offenderId,
          offenderName: state.pendingChallenge.offenderName,
          victimId: state.pendingChallenge.victimId,
          previousColor: state.pendingChallenge.previousColor,
          drawCount: state.pendingChallenge.drawCount,
        }
      : null,
    unoCatchTargetId: state.unoCatchTargetId,
    turnDeadline: state.turnDeadline,
    lastRoundSummary: state.lastRoundSummary,
    winnerId: state.winnerId,
    events: state.events.slice(-10),
    seq: state.seq,
  };
}
