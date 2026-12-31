import assert from 'node:assert/strict';
import { canPlayCard, createOfficialUnoDeck, handPointValue } from './deck';
import {
  createInitialUnoState,
  getActiveUnoPlayer,
  projectUnoStateForPlayer,
  unoReducer,
} from './reducer';
import type { UnoState } from './types';

function makePlayingState(playerCount: number, rulesOverride = {}): UnoState {
  let state = createInitialUnoState('test-uno', rulesOverride);
  for (let i = 0; i < playerCount; i++) {
    const res = unoReducer(state, {
      type: 'JOIN_LOBBY',
      player: {
        id: `p${i}`,
        name: `P${i}`,
        accentColor: '#d4a14a',
        avatarDataUrl: null,
        isHost: i === 0,
      },
    });
    assert.equal(res.error, undefined);
    state = res.state;
  }
  const start = unoReducer(state, { type: 'START_GAME', playerId: 'p0', now: 1000 });
  assert.equal(start.error, undefined);
  return start.state;
}

// 1. Official 108-card deck
const deck = createOfficialUnoDeck();
assert.equal(deck.length, 108);
assert.equal(deck.filter((c) => c.kind === 'number' && c.value === 0).length, 4);
assert.equal(deck.filter((c) => c.kind === 'number' && c.value !== 0).length, 72);
assert.equal(deck.filter((c) => c.kind === 'skip').length, 8);
assert.equal(deck.filter((c) => c.kind === 'reverse').length, 8);
assert.equal(deck.filter((c) => c.kind === 'draw2').length, 8);
assert.equal(deck.filter((c) => c.kind === 'wild').length, 4);
assert.equal(deck.filter((c) => c.kind === 'wild4').length, 4);

// 2. 8-player deal & hidden-hand projection
const s8 = makePlayingState(8);
assert.equal(s8.players.length, 8);
assert.equal(s8.players.every((p) => p.hand.length === 7), true);
assert.equal(s8.drawPile.length + s8.discardPile.length, 52);

const viewP0 = projectUnoStateForPlayer(s8, 'p0');
assert.equal(viewP0.myHand.length, 7);
assert.equal('drawPile' in viewP0, false);
assert.equal('hand' in viewP0.players[1], false);
assert.equal(viewP0.players[1].handCount, 7);

// 3. Default stacking (+2 -> +2 -> +4)
let st = makePlayingState(3, { allowStacking: true, allowWild4Challenge: true });
st.phase = 'playing';
st.activePlayerIndex = 0;
st.direction = 1;
st.pendingDraw = 0;
st.pendingDrawSource = null;
st.pendingChallenge = null;
st.activeColor = 'red';
st.discardPile = [{ id: 'top-r5', color: 'red', kind: 'number', value: 5 }];
st.players[0].hand = [
  { id: 'c0-d2', color: 'red', kind: 'draw2' },
  { id: 'c0-x', color: 'blue', kind: 'number', value: 1 },
];
st.players[1].hand = [
  { id: 'c1-d2', color: 'yellow', kind: 'draw2' },
  { id: 'c1-x', color: 'green', kind: 'number', value: 2 },
];
st.players[2].hand = [
  { id: 'c2-w4', color: 'wild', kind: 'wild4' },
  { id: 'c2-x', color: 'green', kind: 'number', value: 3 },
];

let r = unoReducer(st, { type: 'PLAY_CARD', playerId: 'p0', cardId: 'c0-d2' });
assert.equal(r.error, undefined);
assert.equal(r.state.pendingDraw, 2);
assert.equal(getActiveUnoPlayer(r.state)?.id, 'p1');

r = unoReducer(r.state, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'c1-d2' });
assert.equal(r.error, undefined);
assert.equal(r.state.pendingDraw, 4);
assert.equal(getActiveUnoPlayer(r.state)?.id, 'p2');

r = unoReducer(r.state, {
  type: 'PLAY_CARD',
  playerId: 'p2',
  cardId: 'c2-w4',
  chosenColor: 'blue',
});
assert.equal(r.error, undefined);
assert.equal(r.state.pendingDraw, 8);
assert.equal(r.state.activeColor, 'blue');
assert.equal(getActiveUnoPlayer(r.state)?.id, 'p0');

// P0 cannot play +2 on a +4 stack
assert.equal(
  canPlayCard(
    { id: 'x', color: 'blue', kind: 'draw2' },
    r.state.discardPile[r.state.discardPile.length - 1],
    'blue',
    8,
    'wild4',
    r.state.rules
  ),
  false
);

// P0 draws all 8 penalty cards
const beforeDraw = r.state.players[0].hand.length;
r = unoReducer(r.state, { type: 'DRAW_CARD', playerId: 'p0' });
assert.equal(r.error, undefined);
assert.equal(r.state.players[0].hand.length, beforeDraw + 8);
assert.equal(r.state.pendingDraw, 0);

// 4. Wild +4 Bluff Challenge (caught bluff)
let ch = makePlayingState(2, { allowWild4Challenge: true, allowStacking: false });
ch.phase = 'playing';
ch.activePlayerIndex = 0;
ch.pendingDraw = 0;
ch.pendingDrawSource = null;
ch.pendingChallenge = null;
ch.activeColor = 'red';
ch.discardPile = [{ id: 'top-r1', color: 'red', kind: 'number', value: 1 }];
ch.players[0].hand = [
  { id: 'bluff-w4', color: 'wild', kind: 'wild4' },
  { id: 'secret-red', color: 'red', kind: 'number', value: 9 },
];
ch.players[1].hand = [{ id: 'p1-a', color: 'blue', kind: 'number', value: 3 }, { id: 'p1-b', color: 'green', kind: 'number', value: 4 }];

r = unoReducer(ch, {
  type: 'PLAY_CARD',
  playerId: 'p0',
  cardId: 'bluff-w4',
  chosenColor: 'green',
});
assert.equal(r.error, undefined);
assert.equal(r.state.pendingChallenge?.offenderHadColorMatch, true);
assert.equal(getActiveUnoPlayer(r.state)?.id, 'p1');

// Ensure projected view hides offenderHadColorMatch
const p1View = projectUnoStateForPlayer(r.state, 'p1');
assert.equal('offenderHadColorMatch' in (p1View.pendingChallenge ?? {}), false);

r = unoReducer(r.state, { type: 'CHALLENGE_WILD4', playerId: 'p1' });
assert.equal(r.error, undefined);
// Offender p0 draws 4 penalty cards
assert.equal(r.state.players[0].hand.length, 5);
assert.equal(getActiveUnoPlayer(r.state)?.id, 'p1');

// 5. UNO call & Catch penalty (+2)
let u = makePlayingState(2, { unoCallEnabled: true });
u.phase = 'playing';
u.activePlayerIndex = 0;
u.pendingDraw = 0;
u.pendingDrawSource = null;
u.pendingChallenge = null;
u.unoCatchTargetId = null;
u.activeColor = 'blue';
u.discardPile = [{ id: 'top-b2', color: 'blue', kind: 'number', value: 2 }];
u.players[0].hand = [
  { id: 'p0-b5', color: 'blue', kind: 'number', value: 5 },
  { id: 'p0-y9', color: 'yellow', kind: 'number', value: 9 },
];
u.players[0].saidUno = false;

r = unoReducer(u, { type: 'PLAY_CARD', playerId: 'p0', cardId: 'p0-b5' });
assert.equal(r.error, undefined);
assert.equal(r.state.unoCatchTargetId, 'p0');

r = unoReducer(r.state, { type: 'CATCH_UNO', playerId: 'p1', targetId: 'p0' });
assert.equal(r.error, undefined);
assert.equal(r.state.players[0].hand.length, 3); // 1 + 2 penalty
assert.equal(r.state.unoCatchTargetId, null);

// 6. Scoring sanity check
assert.equal(
  handPointValue([
    { id: 'a', color: 'red', kind: 'number', value: 7 },
    { id: 'b', color: 'blue', kind: 'skip' },
    { id: 'c', color: 'wild', kind: 'wild4' },
  ]),
  77
);

console.log('ALL UNO TESTS PASSED!');
