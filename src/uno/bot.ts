import { canPlayCard, isWildCard, pickMostCommonColor } from './deck';
import { getActiveUnoPlayer } from './reducer';
import type { UnoAction, UnoCard, UnoState } from './types';

function scoreCardForBot(card: UnoCard): number {
  if (card.kind === 'draw2') return 35;
  if (card.kind === 'skip') return 28;
  if (card.kind === 'reverse') return 26;
  if (card.kind === 'number') return 15 + (card.value ?? 0);
  if (card.kind === 'wild') return 6; // save wilds when normal cards work
  return 2; // wild4 last resort unless stacking
}

export function decideUnoBotAction(state: UnoState, now: number): UnoAction | null {
  if (state.phase === 'lobby' || state.phase === 'round_over' || state.phase === 'game_over') {
    return null;
  }

  // Bots occasionally catch humans who forgot UNO
  if (
    state.phase === 'playing' &&
    state.rules.unoCallEnabled &&
    state.unoCatchTargetId
  ) {
    const catcher = state.players.find((p) => p.isBot && p.id !== state.unoCatchTargetId);
    if (catcher) {
      return { type: 'CATCH_UNO', playerId: catcher.id, targetId: state.unoCatchTargetId, now };
    }
  }

  const ap = getActiveUnoPlayer(state);
  if (!ap || !ap.isBot) return null;

  if (state.phase === 'choosing_initial_color') {
    return {
      type: 'CHOOSE_INITIAL_COLOR',
      playerId: ap.id,
      color: pickMostCommonColor(ap.hand),
      now,
    };
  }

  // Remember UNO most of the time (small chance to forget so players can catch bots!)
  if (
    state.rules.unoCallEnabled &&
    ap.hand.length === 2 &&
    !ap.saidUno
  ) {
    const topDiscard = state.discardPile[state.discardPile.length - 1] ?? null;
    const hasPlayable = ap.hand.some((c) =>
      canPlayCard(c, topDiscard, state.activeColor, state.pendingDraw, state.pendingDrawSource, state.rules, ap.hand.length)
    );
    if (hasPlayable && Math.random() < 0.82) {
      return { type: 'SAY_UNO', playerId: ap.id, now };
    }
  }

  // If bot drew a playable card, play it right away
  if (state.drawnCardId) {
    const drawn = ap.hand.find((c) => c.id === state.drawnCardId);
    if (drawn) {
      return {
        type: 'PLAY_CARD',
        playerId: ap.id,
        cardId: drawn.id,
        ...(isWildCard(drawn) ? { chosenColor: pickMostCommonColor(ap.hand) } : {}),
        now,
      };
    }
    return { type: 'PASS_TURN', playerId: ap.id, now };
  }

  const topDiscard = state.discardPile[state.discardPile.length - 1] ?? null;
  const playable = ap.hand.filter((c) =>
    canPlayCard(c, topDiscard, state.activeColor, state.pendingDraw, state.pendingDrawSource, state.rules, ap.hand.length)
  );

  // Wild +4 challenge decision
  if (state.pendingChallenge && state.pendingChallenge.victimId === ap.id) {
    if (playable.length > 0 && state.rules.allowStacking) {
      const stackCard = playable[0];
      return {
        type: 'PLAY_CARD',
        playerId: ap.id,
        cardId: stackCard.id,
        ...(isWildCard(stackCard) ? { chosenColor: pickMostCommonColor(ap.hand) } : {}),
        now,
      };
    }
    // Challenge ~30% of the time for fun unpredictability
    if (Math.random() < 0.3) {
      return { type: 'CHALLENGE_WILD4', playerId: ap.id, now };
    }
    return { type: 'ACCEPT_WILD4', playerId: ap.id, now };
  }

  if (playable.length > 0) {
    playable.sort((a, b) => scoreCardForBot(b) - scoreCardForBot(a));
    const pick = playable[0];
    return {
      type: 'PLAY_CARD',
      playerId: ap.id,
      cardId: pick.id,
      ...(isWildCard(pick) ? { chosenColor: pickMostCommonColor(ap.hand.filter((c) => c.id !== pick.id)) } : {}),
      now,
    };
  }

  return { type: 'DRAW_CARD', playerId: ap.id, now };
}
