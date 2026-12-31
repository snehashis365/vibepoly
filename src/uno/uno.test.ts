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

const p0PreAuto = r.state.players[0].hand.length;
r = unoReducer(r.state, {
  type: 'PLAY_CARD',
  playerId: 'p2',
  cardId: 'c2-w4',
  chosenColor: 'blue',
});
assert.equal(r.error, undefined);
// p0 has no +4 counter -> reducer auto-deals all 8 penalty cards and skips straight to p1!
assert.equal(r.state.pendingDraw, 0);
assert.equal(r.state.players[0].hand.length, p0PreAuto + 8);
assert.equal(r.state.activeColor, 'blue');
assert.equal(getActiveUnoPlayer(r.state)?.id, 'p1');

// P0 has no counter (+2/+4) -> reducer AUTO-DEALS all 8 penalty cards immediately & skips P0!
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

// Verify auto-deal + skip when victim has NO counter
let stAuto = makePlayingState(3, { allowStacking: true, allowWild4Challenge: true });
stAuto.phase = 'playing';
stAuto.activePlayerIndex = 0;
stAuto.direction = 1;
stAuto.pendingDraw = 0;
stAuto.pendingDrawSource = null;
stAuto.pendingChallenge = null;
stAuto.activeColor = 'red';
stAuto.discardPile = [{ id: 'top-r5a', color: 'red', kind: 'number', value: 5 }];
stAuto.players[0].hand = [
  { id: 'a0-d2', color: 'red', kind: 'draw2' },
  { id: 'a0-x', color: 'blue', kind: 'number', value: 1 },
];
stAuto.players[1].hand = [
  { id: 'a1-x1', color: 'green', kind: 'number', value: 2 },
  { id: 'a1-x2', color: 'blue', kind: 'number', value: 7 },
];
stAuto.players[2].hand = [
  { id: 'a2-x1', color: 'yellow', kind: 'number', value: 3 },
];

const rAuto2 = unoReducer(stAuto, { type: 'PLAY_CARD', playerId: 'p0', cardId: 'a0-d2' });
assert.equal(rAuto2.error, undefined);
assert.equal(rAuto2.state.pendingDraw, 0);
assert.equal(rAuto2.state.players[1].hand.length, 4); // 2 + 2 auto-dealt!
assert.equal(getActiveUnoPlayer(rAuto2.state)?.id, 'p2'); // skipped straight past p1!
assert.equal(rAuto2.newEvents.some((e) => e.kind === 'draw' && e.actorId === 'p1' && e.amount === 2), true);

// Verify stacked +4 auto-deals when next player has NO +4 counter (and pauses when they DO)
stAuto.players[1].hand = [{ id: 'a1-d2', color: 'yellow', kind: 'draw2' }, { id: 'a1-y', color: 'green', kind: 'number', value: 4 }];
stAuto.players[2].hand = [{ id: 'a2-w4', color: 'wild', kind: 'wild4' }, { id: 'a2-y', color: 'green', kind: 'number', value: 9 }];
let rChain = unoReducer(stAuto, { type: 'PLAY_CARD', playerId: 'p0', cardId: 'a0-d2' });
assert.equal(rChain.state.pendingDraw, 2);
assert.equal(getActiveUnoPlayer(rChain.state)?.id, 'p1');
rChain = unoReducer(rChain.state, { type: 'PLAY_CARD', playerId: 'p1', cardId: 'a1-d2' });
assert.equal(rChain.state.pendingDraw, 4);
assert.equal(getActiveUnoPlayer(rChain.state)?.id, 'p2');
const p0Before = rChain.state.players[0].hand.length;
rChain = unoReducer(rChain.state, { type: 'PLAY_CARD', playerId: 'p2', cardId: 'a2-w4', chosenColor: 'green' });
// p0 has NO +4 -> auto-deals 8 and skips straight to p1!
assert.equal(rChain.state.pendingDraw, 0);
assert.equal(rChain.state.players[0].hand.length, p0Before + 8);
assert.equal(getActiveUnoPlayer(rChain.state)?.id, 'p1');

// Verify 2P, 4P, 6P, 8P full setup & Reverse-as-Skip in 2P
for (const count of [2, 4, 6, 8]) {
  const s = makePlayingState(count);
  assert.equal(s.players.length, count);
  assert.equal(s.players.every((p) => p.hand.length === 7), true);
  assert.equal(s.drawPile.length + s.discardPile.length + count * 7, 108);
}

const s2Rev = makePlayingState(2);
s2Rev.phase = 'playing';
s2Rev.activePlayerIndex = 0;
s2Rev.direction = 1;
s2Rev.pendingDraw = 0;
s2Rev.pendingDrawSource = null;
s2Rev.pendingChallenge = null;
s2Rev.activeColor = 'blue';
s2Rev.discardPile = [{ id: 'top-rev-b', color: 'blue', kind: 'number', value: 4 }];
s2Rev.players[0].hand = [
  { id: 'rev-0', color: 'blue', kind: 'reverse' },
  { id: 'rev-1', color: 'red', kind: 'number', value: 1 },
];
const r2Rev = unoReducer(s2Rev, { type: 'PLAY_CARD', playerId: 'p0', cardId: 'rev-0' });
assert.equal(r2Rev.error, undefined);
assert.equal(getActiveUnoPlayer(r2Rev.state)?.id, 'p0'); // 2P Reverse returns turn to p0!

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

// 7. House rule: disallow power card finish (+2 penalty if calling UNO with only a power card)
let pf = makePlayingState(2, { disallowPowerCardFinish: true, unoCallEnabled: true });
pf.phase = 'playing';
pf.activePlayerIndex = 0;
pf.activeColor = 'red';
pf.pendingDraw = 0;
pf.pendingDrawSource = null;
pf.pendingChallenge = null;
pf.unoCatchTargetId = null;
pf.discardPile = [{ id: 'top-pf', color: 'red', kind: 'number', value: 3 }];
pf.players[0].hand = [{ id: 'only-skip', color: 'red', kind: 'skip' }];
pf.players[1].hand = [{ id: 'p1-safe', color: 'blue', kind: 'number', value: 9 }];

// Trying to play Skip as last card must fail!
const pfFail = unoReducer(pf, { type: 'PLAY_CARD', playerId: 'p0', cardId: 'only-skip' });
assert.notEqual(pfFail.error, undefined);

// Calling UNO while holding ONLY a power card incurs +2 penalty!
const pfPen = unoReducer(pf, { type: 'SAY_UNO', playerId: 'p0' });
assert.equal(pfPen.error, undefined);
assert.equal(pfPen.state.players[0].hand.length, 3); // 1 + 2 penalty
assert.equal(pfPen.newEvents.some((e) => e.kind === 'power_penalty'), true);

// 8. Reshuffle event emitted when draw pile hits 0
let rs = makePlayingState(2);
rs.phase = 'playing';
rs.activePlayerIndex = 0;
rs.pendingDraw = 0;
rs.pendingDrawSource = null;
rs.pendingChallenge = null;
rs.drawPile = [];
rs.discardPile = [
  { id: 'd1', color: 'red', kind: 'number', value: 1 },
  { id: 'd2', color: 'yellow', kind: 'number', value: 2 },
  { id: 'd3', color: 'green', kind: 'number', value: 3 },
];
rs.activeColor = 'green';
const rsRes = unoReducer(rs, { type: 'DRAW_CARD', playerId: 'p0' });
assert.equal(rsRes.error, undefined);
assert.equal(rsRes.newEvents.some((e) => e.kind === 'reshuffle'), true);
assert.equal(rsRes.state.discardPile.length, 1);

console.log('ALL UNO TESTS PASSED!');
