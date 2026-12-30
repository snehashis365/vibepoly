import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BANK_STATEMENT_CARDS,
  BOARD_SPACES,
  MARKET_NEWS_CARDS,
  PLAYER_ACCENT_COLORS,
  RULES_PRESETS,
  TOKEN_OPTIONS,
} from './boardData';
import { gameReducer } from './reducer';
import { deriveDiceFromSecrets, generateHexSecret, sha256Hex } from './rng';
import {
  computeStateHash,
  replayAndVerifyLog,
  selectVerifiedMajorityState,
  verifyRollProof,
} from './stateHash';
import type { ActionEnvelope, GameAction } from './types';
import {
  decideBotAuctionAction,
  decideBotTradeResponse,
  decideBotTurnAction,
} from './bot';
import { formatCompactINR } from './currency';
import {
  calculateCasinoPayout,
  calculateRent,
  canBuildOnSpace,
  canMortgageSpace,
  canSellOnSpace,
  createInitialGameState,
  createLocalHotseatState,
  formatActiveCardForViewer,
  getAuctionStartBid,
  getBoardSpaceFooter,
  getCasinoMultiplier,
  getCategoryRivals,
  getConnectedHumanVoterIds,
  getDebtResolutionSuggestions,
  getUnmortgageCost,
  isBotProxiedPlayer,
  isSkippedOfflinePlayer,
  mergeLobbyStates,
  shouldShowRentPopupForViewer,
  splitEventsForDialogDelay,
  summarizeTradeValue,
  validateTradeOffer,
} from './rules';
import { computeDiceLandingSpots } from '../three/boardLayout';

test('board has 40 unique indexed spaces with all requested Indian & global brands', () => {
  assert.equal(BOARD_SPACES.length, 40);
  const indices = new Set(BOARD_SPACES.map((s) => s.index));
  assert.equal(indices.size, 40);
  const names = new Set(BOARD_SPACES.map((s) => s.name));
  for (const brand of [
    'Blinkit',
    'Zomato',
    'Zara',
    'Adidas',
    'Nykaa',
    'KFC',
    "McDonald's",
    'Starbucks',
    'WhatsApp',
    'Instagram',
    'YouTube',
    'IndiGo',
    'Air India',
    'Akasa Air',
    'eBay',
    'Flipkart',
    'Amazon',
    'Maruti Suzuki',
    'Mahindra',
    'Tata Motors',
    'Nvidia',
    'Apple',
    'Visa',
    'Mastercard',
    'UPI',
    'RuPay',
    'FedEx',
    'DHL',
    'Payday',
    'Jail',
    'Casino',
    'Go to Jail',
    'Taxman Raid',
    'Bling Tax',
    'Market News',
    'SMS Alert!',
  ]) {
    assert.ok(names.has(brand), `Missing space: ${brand}`);
  }
  assert.equal(MARKET_NEWS_CARDS.length, 16);
  assert.equal(BANK_STATEMENT_CARDS.length, 16);
});

test('Commit-Reveal dice derivation is order-independent and in range 1..6', async () => {
  const s1 = 'aaaa' + '0'.repeat(60);
  const s2 = 'bbbb' + '1'.repeat(60);
  const h1 = await sha256Hex(s1);
  assert.equal(h1.length, 64);

  const a = await deriveDiceFromSecrets([s1, s2]);
  const b = await deriveDiceFromSecrets([s2, s1]);
  assert.deepEqual(a, b);
  assert.ok(a.die1 >= 1 && a.die1 <= 6);
  assert.ok(a.die2 >= 1 && a.die2 <= 6);
});

test('movement passes Payday and awards 2x salary on exact landing when enabled', () => {
  let state = createLocalHotseatState(['Alex', 'Sam'], {
    ...RULES_PRESETS.classic,
    doublePaydayExact: true,
    paydaySalary: 2000,
  });
  state.players[0].position = 35; // 5 spaces before Payday (0)
  const startCash = state.players[0].cash;

  const res = gameReducer(state, { type: 'ROLL_RESULT', playerId: 'local-p1', die1: 2, die2: 3 });
  assert.equal(res.error, undefined);
  assert.equal(res.state.players[0].position, 0);
  assert.equal(res.state.players[0].cash, startCash + 4000);
});

test('three consecutive doubles send active player directly to Jail', () => {
  let state = createLocalHotseatState(['Alex', 'Sam']);
  state = gameReducer(state, { type: 'ROLL_RESULT', playerId: 'local-p1', die1: 2, die2: 2 }).state;
  // space 4 is Taxman Raid (auto-passes back to rolling on doubles)
  assert.equal(state.phase, 'rolling');

  state = gameReducer(state, { type: 'ROLL_RESULT', playerId: 'local-p1', die1: 1, die2: 1 }).state;
  if (state.phase === 'action' && state.pendingBuySpaceIndex !== null) {
    state = gameReducer(state, { type: 'BUY_PROPERTY', playerId: 'local-p1' }).state;
  }
  assert.equal(state.phase, 'rolling');
  state = gameReducer(state, { type: 'ROLL_RESULT', playerId: 'local-p1', die1: 3, die2: 3 }).state;

  assert.equal(state.players[0].inTaxAudit, true);
  assert.equal(state.players[0].position, 10);
});

test('even-build rule blocks uneven upgrades and mortgaging sets with buildings', () => {
  let state = createLocalHotseatState(['Alex', 'Sam']);
  state.spaces[1].ownerId = 'local-p1'; // Blinkit
  state.spaces[3].ownerId = 'local-p1'; // Zomato

  // Can build level 1 on either Blinkit or Zomato
  assert.equal(canBuildOnSpace(state, 'local-p1', 1).ok, true);
  state = gameReducer(state, { type: 'BUILD_UPGRADE', playerId: 'local-p1', spaceIndex: 1 }).state;

  // Cannot build level 2 on Blinkit before Zomato has level 1
  assert.equal(canBuildOnSpace(state, 'local-p1', 1).ok, false);
  assert.equal(canBuildOnSpace(state, 'local-p1', 3).ok, true);

  // Cannot mortgage Zomato while Blinkit has an upgrade
  assert.equal(canMortgageSpace(state, 'local-p1', 3).ok, false);
  assert.equal(canSellOnSpace(state, 'local-p1', 1).ok, true);

  // Rent doubles on unbuilt monopoly, jumps sharply with upgrades
  const rentBlinkitLv1 = calculateRent(state, state.spaces[1], 7);
  assert.equal(rentBlinkitLv1, 100);
  const rentZomatoUnbuiltMonopoly = calculateRent(state, state.spaces[3], 7);
  assert.equal(rentZomatoUnbuiltMonopoly, 80);
});

test('unmortgaging charges 10% interest rounded up', () => {
  let state = createLocalHotseatState(['Alex', 'Sam']);
  state.spaces[39].ownerId = 'local-p1'; // Apple mortgageValue = 2000
  state = gameReducer(state, { type: 'MORTGAGE_PROPERTY', playerId: 'local-p1', spaceIndex: 39 }).state;
  assert.equal(state.spaces[39].mortgaged, true);
  assert.equal(getUnmortgageCost(state.spaces[39]), 2200);

  const cashBefore = state.players[0].cash;
  state = gameReducer(state, { type: 'UNMORTGAGE_PROPERTY', playerId: 'local-p1', spaceIndex: 39 }).state;
  assert.equal(state.spaces[39].mortgaged, false);
  assert.equal(state.players[0].cash, cashBefore - 2200);
});

test('payment platforms and courier services scale rent correctly', () => {
  let state = createLocalHotseatState(['Alex', 'Sam']);
  state.spaces[5].ownerId = 'local-p1'; // Visa
  state.spaces[15].ownerId = 'local-p1'; // Mastercard
  state.spaces[25].ownerId = 'local-p1'; // UPI
  assert.equal(calculateRent(state, state.spaces[5], 7), 1000);

  state.spaces[12].ownerId = 'local-p1'; // FedEx
  assert.equal(calculateRent(state, state.spaces[12], 8), 320);
  state.spaces[28].ownerId = 'local-p1'; // DHL
  assert.equal(calculateRent(state, state.spaces[12], 8), 800);
});

test('declining property launches 15s simultaneous auction and resolves highest bidder', () => {
  let state = createLocalHotseatState(['Alex', 'Sam']);
  state.players[0].position = 1; // Blinkit ₹600
  state.phase = 'action';
  state.pendingBuySpaceIndex = 1;
  state.hasRolledThisTurn = true;

  state = gameReducer(state, { type: 'DECLINE_PROPERTY', playerId: 'local-p1', now: 1000 }).state;
  assert.equal(state.phase, 'auction');
  assert.equal(state.activeAuction?.spaceIndex, 1);

  state = gameReducer(state, { type: 'PLACE_BID', playerId: 'local-p2', amount: 450, now: 2000 }).state;
  state = gameReducer(state, { type: 'PASS_AUCTION', playerId: 'local-p1', now: 3000 }).state;
  // Auto-ends turn directly to Sam's rolling phase
  assert.equal(state.phase, 'rolling');
  assert.equal(state.activePlayerIndex, 1);
  assert.equal(state.spaces[1].ownerId, 'local-p2');
  assert.equal(state.players[1].cash, RULES_PRESETS.classic.startingCash - 450);
});

test('debt resolution suggests mortgages and blocks settling until solvent', () => {
  let state = createLocalHotseatState(['Alex', 'Sam']);
  state.players[0].cash = 200;
  state.spaces[1].ownerId = 'local-p1'; // Blinkit mortgage 300
  state.spaces[39].ownerId = 'local-p2'; // Apple base rent 500

  state.players[0].position = 35;
  state = gameReducer(state, { type: 'ROLL_RESULT', playerId: 'local-p1', die1: 2, die2: 2 }).state;
  assert.equal(state.phase, 'debt');
  assert.equal(state.debt?.amount, 500);

  const help = getDebtResolutionSuggestions(state, 'local-p1');
  assert.ok(help.mortgageable.includes(1));

  // Cannot settle yet
  const failSettle = gameReducer(state, { type: 'SETTLE_DEBT', playerId: 'local-p1' });
  assert.ok(failSettle.error);

  // Mortgage Blinkit -> cash becomes 500 -> settle succeeds (doubles auto-return to rolling)
  state = gameReducer(state, { type: 'MORTGAGE_PROPERTY', playerId: 'local-p1', spaceIndex: 1 }).state;
  state = gameReducer(state, { type: 'SETTLE_DEBT', playerId: 'local-p1' }).state;
  assert.equal(state.phase, 'rolling');
  assert.equal(state.activePlayerIndex, 0);
  assert.equal(state.players[0].cash, 0);
  assert.equal(state.players[1].cash, RULES_PRESETS.classic.startingCash + 500);
});

test('two-sided trade swaps cash, brands, and Jail Pass cards atomically', () => {
  let state = createLocalHotseatState(['Alex', 'Sam']);
  state.spaces[1].ownerId = 'local-p1';
  state.spaces[39].ownerId = 'local-p2';
  state.players[0].waiverCards = 1;

  state = gameReducer(state, {
    type: 'PROPOSE_TRADE',
    id: 'tr-1',
    offer: {
      fromPlayerId: 'local-p1',
      toPlayerId: 'local-p2',
      offerCash: 3000,
      offerSpaces: [1],
      offerWaivers: 1,
      requestCash: 0,
      requestSpaces: [39],
      requestWaivers: 0,
    },
  }).state;

  state = gameReducer(state, {
    type: 'RESPOND_TRADE',
    playerId: 'local-p2',
    tradeId: 'tr-1',
    decision: 'accept',
  }).state;

  assert.equal(state.spaces[1].ownerId, 'local-p2');
  assert.equal(state.spaces[39].ownerId, 'local-p1');
  assert.equal(state.players[0].waiverCards, 0);
  assert.equal(state.players[1].waiverCards, 1);
  assert.equal(state.players[0].cash, RULES_PRESETS.classic.startingCash - 3000);
  assert.equal(state.players[1].cash, RULES_PRESETS.classic.startingCash + 3000);
});

test('Casino pays pooled taxes when enabled, opens Casino mini-game, and bankruptcy crowns winner', () => {
  let state = createLocalHotseatState(['Alex', 'Sam'], {
    ...RULES_PRESETS.classic,
    cashbackJackpot: true,
  });
  // Alex lands on Taxman Raid (4)
  state.players[0].position = 2;
  state = gameReducer(state, { type: 'ROLL_RESULT', playerId: 'local-p1', die1: 1, die2: 1 }).state;
  assert.equal(state.cashbackPot, 2000);

  // Sam lands on Casino (20)
  state.activePlayerIndex = 1;
  state.phase = 'rolling';
  state.players[1].position = 17;
  const samStart = state.players[1].cash;
  state = gameReducer(state, { type: 'ROLL_RESULT', playerId: 'local-p2', die1: 1, die2: 2 }).state;
  assert.equal(state.cashbackPot, 0);
  assert.equal(state.players[1].cash, samStart + 2000);
  assert.equal(state.pendingCasinoPlayerId, 'local-p2');

  // Skip Casino cleanly
  state = gameReducer(state, { type: 'SKIP_CASINO', playerId: 'local-p2' }).state;
  assert.equal(state.pendingCasinoPlayerId, null);

  // Bankruptcy leaves 1 survivor -> game_over
  state = gameReducer(state, { type: 'DECLARE_BANKRUPTCY', playerId: 'local-p1' }).state;
  assert.equal(state.phase, 'game_over');
  assert.equal(state.winnerId, 'local-p2');
});

test('allowMultipleBuildsPerTurn false blocks second upgrade until next turn', () => {
  let state = createLocalHotseatState(['Alex', 'Sam'], {
    ...RULES_PRESETS.classic,
    allowMultipleBuildsPerTurn: false,
  });
  state.spaces[1].ownerId = 'local-p1'; // Blinkit
  state.spaces[3].ownerId = 'local-p1'; // Zomato

  assert.equal(canBuildOnSpace(state, 'local-p1', 1).ok, true);
  state = gameReducer(state, { type: 'BUILD_UPGRADE', playerId: 'local-p1', spaceIndex: 1 }).state;
  assert.equal(state.buildsThisTurn, 1);

  const secondTry = canBuildOnSpace(state, 'local-p1', 3);
  assert.equal(secondTry.ok, false);
  assert.match(secondTry.reason ?? '', /1 upgrade per turn/i);

  // Advance through Alex's turn and Sam's turn -> resets buildsThisTurn
  state.hasRolledThisTurn = true;
  state.phase = 'action';
  state = gameReducer(state, { type: 'END_TURN', playerId: 'local-p1' }).state;
  assert.equal(state.buildsThisTurn, 0);
  state.hasRolledThisTurn = true;
  state.phase = 'action';
  state = gameReducer(state, { type: 'END_TURN', playerId: 'local-p2' }).state;
  assert.equal(state.buildsThisTurn, 0);
  assert.equal(canBuildOnSpace(state, 'local-p1', 3).ok, true);
});

test('auctionStartPercent sets starting bid floor and rejects lower bids', () => {
  assert.equal(getAuctionStartBid(4000, 10), 400);
  assert.equal(getAuctionStartBid(4000, 50), 2000);
  assert.equal(getAuctionStartBid(4000, 100), 4000);

  let state = createLocalHotseatState(['Alex', 'Sam'], {
    ...RULES_PRESETS.classic,
    auctionStartPercent: 50,
  });
  state.players[0].position = 39; // Apple ₹4,000
  state.phase = 'action';
  state.pendingBuySpaceIndex = 39;
  state.hasRolledThisTurn = true;

  state = gameReducer(state, { type: 'DECLINE_PROPERTY', playerId: 'local-p1', now: 1000 }).state;
  assert.equal(state.phase, 'auction');
  assert.equal(state.activeAuction?.startingBid, 2000);

  const tooLow = gameReducer(state, { type: 'PLACE_BID', playerId: 'local-p2', amount: 1500, now: 2000 });
  assert.ok(tooLow.error);

  const okBid = gameReducer(state, { type: 'PLACE_BID', playerId: 'local-p2', amount: 2000, now: 2000 });
  assert.equal(okBid.error, undefined);
  assert.equal(okBid.state.activeAuction?.highestBid, 2000);
});

test('summarizeTradeValue computes totals, fairness label, and monopoly completion', () => {
  const state = createLocalHotseatState(['Alex', 'Sam']);
  state.spaces[1].ownerId = 'local-p1'; // Blinkit ₹600
  state.spaces[3].ownerId = 'local-p2'; // Zomato ₹600
  state.spaces[6].ownerId = 'local-p2'; // Zara ₹1,000
  state.spaces[8].ownerId = 'local-p2'; // Adidas ₹1,000
  state.spaces[9].ownerId = 'local-p1'; // Nykaa ₹1,200
  state.players[0].waiverCards = 1;

  const summary = summarizeTradeValue(
    state,
    {
      fromPlayerId: 'local-p1',
      toPlayerId: 'local-p2',
      offerCash: 1000,
      offerSpaces: [9], // Nykaa ₹1,200
      offerWaivers: 1, // ₹500
      requestCash: 0,
      requestSpaces: [3], // Zomato ₹600
      requestWaivers: 0,
    },
    'sender'
  );

  assert.equal(summary.offerTotal, 2700);
  assert.equal(summary.requestTotal, 600);
  assert.equal(summary.netForSender, -2100);
  assert.equal(summary.fairnessLabel, 'Favors Them');
  assert.deepEqual(summary.completesForSender, ['Everyday Essentials']);
  assert.deepEqual(summary.completesForRecipient, ['Fashion & Beauty']);
});

test('bot AI handles turn actions, auctions, and trade evaluation by difficulty', () => {
  let state = createLocalHotseatState([
    { name: 'Alex' },
    { name: 'Atlas Bot', isBot: true, botDifficulty: 'hard' },
  ]);
  // Give Atlas Bot a pending buy that completes a set
  state.activePlayerIndex = 1;
  state.phase = 'action';
  state.pendingBuySpaceIndex = 3; // Zomato
  state.spaces[1].ownerId = 'local-p2'; // Blinkit
  state.players[1].cash = 1000;

  const buyDecision = decideBotTurnAction(state, 5000);
  assert.ok(buyDecision && buyDecision !== 'ROLL' && buyDecision.type === 'BUY_PROPERTY');

  // Auction bid decision respects startingBid floor
  state = createLocalHotseatState(
    [
      { name: 'Alex' },
      { name: 'Atlas Bot', isBot: true, botDifficulty: 'hard' },
    ],
    { ...RULES_PRESETS.classic, auctionStartPercent: 50 }
  );
  state.phase = 'action';
  state.pendingBuySpaceIndex = 1; // Blinkit ₹600 -> start ₹300
  state.hasRolledThisTurn = true;
  state = gameReducer(state, { type: 'DECLINE_PROPERTY', playerId: 'local-p1', now: 1000 }).state;
  const botBid = decideBotAuctionAction(state, 2000);
  assert.ok(botBid && botBid.type === 'PLACE_BID' && botBid.amount >= 300);

  // Hard bot rejects a lopsided trade that hands opponent a monopoly
  state.spaces[1].ownerId = 'local-p2'; // Blinkit
  state.spaces[3].ownerId = 'local-p1'; // Zomato
  const resp = decideBotTradeResponse(
    state,
    {
      id: 't-bot',
      fromPlayerId: 'local-p1',
      toPlayerId: 'local-p2',
      offerCash: 100,
      offerSpaces: [],
      offerWaivers: 0,
      requestCash: 0,
      requestSpaces: [1],
      requestWaivers: 0,
      createdAt: 1000,
      status: 'pending',
    },
    3000
  );
  assert.ok(resp && resp.type === 'RESPOND_TRADE' && resp.decision === 'decline');
});

test('JOIN_LOBBY auto-resolves duplicate name, color, and 3D token while keeping one host', () => {
  let state = createInitialGameState('test-room', 'p2p', RULES_PRESETS.classic);
  const sharedColor = PLAYER_ACCENT_COLORS[0];

  state = gameReducer(state, {
    type: 'JOIN_LOBBY',
    player: {
      id: 'p-1',
      peerId: 'peer-1',
      name: 'Alex',
      accentColor: sharedColor,
      tokenShape: 'sports_car',
      avatarDataUrl: null,
      isHost: true,
    },
  }).state;

  // Second player tries the exact same name (different case), color, token, and claims host
  state = gameReducer(state, {
    type: 'JOIN_LOBBY',
    player: {
      id: 'p-2',
      peerId: 'peer-2',
      name: '  alex  ',
      accentColor: sharedColor,
      tokenShape: 'sports_car',
      avatarDataUrl: null,
      isHost: true,
    },
  }).state;

  assert.equal(state.players.length, 2);
  const [p1, p2] = state.players;
  assert.equal(p1.name, 'Alex');
  assert.equal(p2.name, 'alex 2');
  assert.notEqual(p1.accentColor.toLowerCase(), p2.accentColor.toLowerCase());
  assert.notEqual(p1.tokenShape, p2.tokenShape);
  assert.equal(state.players.filter((p) => p.isHost).length, 1);
  assert.equal(p1.isHost, true);
  assert.equal(p2.isHost, false);
});

test('UPDATE_PROFILE rejects taken name, color, and 3D token but allows keeping own values', () => {
  let state = createInitialGameState('test-room', 'p2p', RULES_PRESETS.classic);
  state = gameReducer(state, {
    type: 'JOIN_LOBBY',
    player: {
      id: 'p-1',
      peerId: 'peer-1',
      name: 'Alex',
      accentColor: PLAYER_ACCENT_COLORS[0],
      tokenShape: 'sports_car',
      avatarDataUrl: null,
      isHost: true,
    },
  }).state;
  state = gameReducer(state, {
    type: 'JOIN_LOBBY',
    player: {
      id: 'p-2',
      peerId: 'peer-2',
      name: 'Sam',
      accentColor: PLAYER_ACCENT_COLORS[1],
      tokenShape: 'private_jet',
      avatarDataUrl: null,
    },
  }).state;

  // Duplicate case-insensitive name rejected
  const dupName = gameReducer(state, {
    type: 'UPDATE_PROFILE',
    playerId: 'p-2',
    name: 'ALEX',
    accentColor: PLAYER_ACCENT_COLORS[1],
    tokenShape: 'private_jet',
    avatarDataUrl: null,
  });
  assert.match(dupName.error ?? '', /already taken/i);

  // Taken color rejected
  const dupColor = gameReducer(state, {
    type: 'UPDATE_PROFILE',
    playerId: 'p-2',
    name: 'Sam',
    accentColor: PLAYER_ACCENT_COLORS[0],
    tokenShape: 'private_jet',
    avatarDataUrl: null,
  });
  assert.match(dupColor.error ?? '', /color.*already taken/i);

  // Taken 3D token rejected
  const dupToken = gameReducer(state, {
    type: 'UPDATE_PROFILE',
    playerId: 'p-2',
    name: 'Sam',
    accentColor: PLAYER_ACCENT_COLORS[1],
    tokenShape: 'sports_car',
    avatarDataUrl: null,
  });
  assert.match(dupToken.error ?? '', /piece.*already taken/i);

  // Keeping own name/color/token or switching to free ones succeeds
  const validUpdate = gameReducer(state, {
    type: 'UPDATE_PROFILE',
    playerId: 'p-2',
    name: 'Sammy',
    accentColor: PLAYER_ACCENT_COLORS[2],
    tokenShape: 'diamond',
    avatarDataUrl: null,
  });
  assert.equal(validUpdate.error, undefined);
  assert.equal(validUpdate.state.players[1].name, 'Sammy');
  assert.equal(validUpdate.state.players[1].accentColor, PLAYER_ACCENT_COLORS[2]);
  assert.equal(validUpdate.state.players[1].tokenShape, 'diamond');
});

test('mergeLobbyStates deterministically merges two concurrent v1 solo lobbies with zero duplicates', () => {
  const roomA = gameReducer(createInitialGameState('sync-room', 'p2p', RULES_PRESETS.classic), {
    type: 'JOIN_LOBBY',
    player: {
      id: 'p-aaa',
      peerId: 'peer-a',
      name: 'Alex',
      accentColor: PLAYER_ACCENT_COLORS[0],
      tokenShape: 'sports_car',
      avatarDataUrl: null,
      isHost: true,
    },
  }).state;

  const roomB = gameReducer(createInitialGameState('sync-room', 'p2p', RULES_PRESETS.classic), {
    type: 'JOIN_LOBBY',
    player: {
      id: 'p-bbb',
      peerId: 'peer-b',
      name: 'Alex',
      accentColor: PLAYER_ACCENT_COLORS[0],
      tokenShape: 'sports_car',
      avatarDataUrl: null,
      isHost: true,
    },
  }).state;

  // Normalize both to stateVersion 1 to mirror initial room creation race
  const aV1 = { ...roomA, stateVersion: 1 };
  const bV1 = { ...roomB, stateVersion: 1 };

  const mergedOnA = mergeLobbyStates(aV1, bV1);
  const mergedOnB = mergeLobbyStates(bV1, aV1);

  assert.equal(mergedOnA.players.length, 2);
  assert.equal(mergedOnB.players.length, 2);
  assert.deepEqual(
    mergedOnA.players.map((p) => ({
      id: p.id,
      name: p.name,
      accentColor: p.accentColor,
      tokenShape: p.tokenShape,
      isHost: p.isHost,
    })),
    mergedOnB.players.map((p) => ({
      id: p.id,
      name: p.name,
      accentColor: p.accentColor,
      tokenShape: p.tokenShape,
      isHost: p.isHost,
    }))
  );
  assert.equal(new Set(mergedOnA.players.map((p) => p.name.toLowerCase())).size, 2);
  assert.equal(new Set(mergedOnA.players.map((p) => p.accentColor.toLowerCase())).size, 2);
  assert.equal(new Set(mergedOnA.players.map((p) => p.tokenShape)).size, 2);
  assert.equal(mergedOnA.players.filter((p) => p.isHost).length, 1);
  assert.equal(mergedOnA.players[0].id, 'p-aaa');
  assert.ok(mergedOnA.stateVersion > 1);
});

test('Casino payouts scale with 1–3 chosen numbers, pool misses into jackpot, and validate inputs', () => {
  assert.equal(getCasinoMultiplier(1), 5);
  assert.equal(getCasinoMultiplier(2), 2.5);
  assert.equal(getCasinoMultiplier(3), 1.5);
  assert.equal(calculateCasinoPayout(200, 1), 1000);
  assert.equal(calculateCasinoPayout(200, 2), 500);
  assert.equal(calculateCasinoPayout(200, 3), 300);

  // 1-number win -> +4x profit
  let state = createLocalHotseatState(['Alex', 'Sam']);
  state.pendingCasinoPlayerId = 'local-p1';
  const startCash = state.players[0].cash;
  const win1 = gameReducer(state, {
    type: 'PLAY_CASINO',
    playerId: 'local-p1',
    chosenNumbers: [6],
    bet: 200,
    rolledDie: 6,
  });
  assert.equal(win1.error, undefined);
  assert.equal(win1.state.players[0].cash, startCash + 800);
  assert.equal(win1.state.pendingCasinoPlayerId, null);

  // 2-number win -> +1.5x profit
  state = createLocalHotseatState(['Alex', 'Sam']);
  state.pendingCasinoPlayerId = 'local-p1';
  const win2 = gameReducer(state, {
    type: 'PLAY_CASINO',
    playerId: 'local-p1',
    chosenNumbers: [2, 5],
    bet: 400,
    rolledDie: 5,
  });
  assert.equal(win2.state.players[0].cash, startCash + 600);

  // 3-number win -> +0.5x profit
  state = createLocalHotseatState(['Alex', 'Sam']);
  state.pendingCasinoPlayerId = 'local-p1';
  const win3 = gameReducer(state, {
    type: 'PLAY_CASINO',
    playerId: 'local-p1',
    chosenNumbers: [1, 3, 5],
    bet: 400,
    rolledDie: 3,
  });
  assert.equal(win3.state.players[0].cash, startCash + 200);

  // Miss deducts bet and pools into jackpot when enabled
  state = createLocalHotseatState(['Alex', 'Sam'], {
    ...RULES_PRESETS.classic,
    cashbackJackpot: true,
  });
  state.pendingCasinoPlayerId = 'local-p1';
  const miss = gameReducer(state, {
    type: 'PLAY_CASINO',
    playerId: 'local-p1',
    chosenNumbers: [1, 2],
    bet: 300,
    rolledDie: 6,
  });
  assert.equal(miss.state.players[0].cash, startCash - 300);
  assert.equal(miss.state.cashbackPot, 300);

  // Rejects >3 picks and bets over cash
  state = createLocalHotseatState(['Alex', 'Sam']);
  state.pendingCasinoPlayerId = 'local-p1';
  const badCount = gameReducer(state, {
    type: 'PLAY_CASINO',
    playerId: 'local-p1',
    chosenNumbers: [1, 2, 3, 4],
    bet: 100,
    rolledDie: 2,
  });
  assert.ok(badCount.error);
  const badBet = gameReducer(state, {
    type: 'PLAY_CASINO',
    playerId: 'local-p1',
    chosenNumbers: [1],
    bet: startCash + 100,
    rolledDie: 1,
  });
  assert.ok(badBet.error);
});

test('formatCompactINR prints ungrouped values below 5 digits and abbreviates at 10000+', () => {
  assert.equal(formatCompactINR(600), '₹600');
  assert.equal(formatCompactINR(2200), '₹2200');
  assert.equal(formatCompactINR(9500), '₹9500');
  assert.equal(formatCompactINR(10000), '₹10K');
  assert.equal(formatCompactINR(15000), '₹15K');
  assert.equal(formatCompactINR(99500), '₹99.5K');
  assert.equal(formatCompactINR(100000), '₹100K');
  assert.equal(formatCompactINR(125500), '₹125.5K');
});

test('auto-end turn passes immediately after non-double landing action resolves', () => {
  let state = createLocalHotseatState(['Alex', 'Sam']);
  // Roll 1+3 -> lands on Taxman Raid (4), non-doubles -> immediately passes to Sam in rolling
  state = gameReducer(state, { type: 'ROLL_RESULT', playerId: 'local-p1', die1: 1, die2: 3 }).state;
  assert.equal(state.phase, 'rolling');
  assert.equal(state.activePlayerIndex, 1);
  assert.equal(state.turnNumber, 2);
});

test('mortgaged properties foreclose after 8 owner turns and return to bank', () => {
  let state = createLocalHotseatState(['Alex', 'Sam']);
  state.players[0].cash = 50000;
  state.spaces[1].ownerId = 'local-p1';
  state = gameReducer(state, { type: 'MORTGAGE_PROPERTY', playerId: 'local-p1', spaceIndex: 1 }).state;
  assert.equal(state.spaces[1].mortgageTurnsLeft, 8);

  let foreclosedSeen = false;
  for (let i = 0; i < 8; i++) {
    // Force Alex's turn on Taxman Raid path (pos 0 -> 4)
    state.activePlayerIndex = 0;
    state.phase = 'rolling';
    state.players[0].position = 0;
    const res = gameReducer(state, { type: 'ROLL_RESULT', playerId: 'local-p1', die1: 1, die2: 3 });
    state = res.state;
    if (res.events.some((e) => e.type === 'MORTGAGE_FORECLOSED' && e.spaceIndex === 1)) {
      foreclosedSeen = true;
    }
  }
  assert.equal(foreclosedSeen, true);
  assert.equal(state.spaces[1].ownerId, null);
  assert.equal(state.spaces[1].mortgaged, false);
  assert.equal(state.spaces[1].mortgageTurnsLeft, null);
});

test('bankruptcy to another player returns ALL properties to bank for instant re-purchase', () => {
  let state = createLocalHotseatState(['Alex', 'Sam', 'Maya']);
  state.players[0].cash = 100;
  state.spaces[1].ownerId = 'local-p1';
  state.spaces[3].ownerId = 'local-p1';
  state.spaces[3].level = 2;
  state.spaces[1].mortgaged = true;
  state.spaces[1].mortgageTurnsLeft = 4;
  state.debt = {
    debtorId: 'local-p1',
    creditorId: 'local-p2',
    amount: 5000,
    reason: 'Rent on Apple',
  };
  state.phase = 'debt';
  const samBefore = state.players[1].cash;

  state = gameReducer(state, { type: 'DECLARE_BANKRUPTCY', playerId: 'local-p1' }).state;
  assert.equal(state.players[0].bankrupt, true);
  assert.equal(state.players[1].cash, samBefore + 100);
  // Both properties return to bank completely reset
  assert.equal(state.spaces[1].ownerId, null);
  assert.equal(state.spaces[1].mortgaged, false);
  assert.equal(state.spaces[1].mortgageTurnsLeft, null);
  assert.equal(state.spaces[3].ownerId, null);
  assert.equal(state.spaces[3].level, 0);
});

test('custom auctionDurationSec up to 30s applies and clamps values > 30', () => {
  let state = createInitialGameState('auc-room', 'p2p', RULES_PRESETS.classic);
  state = gameReducer(state, {
    type: 'JOIN_LOBBY',
    player: {
      id: 'p1',
      peerId: 'peer1',
      name: 'Alex',
      accentColor: PLAYER_ACCENT_COLORS[0],
      tokenShape: 'sports_car',
      avatarDataUrl: null,
      isHost: true,
    },
  }).state;
  state = gameReducer(state, {
    type: 'UPDATE_HOUSE_RULES',
    playerId: 'p1',
    rules: { auctionDurationSec: 45 },
  }).state;
  assert.equal(state.houseRules.auctionDurationSec, 30);

  let live = createLocalHotseatState(['Alex', 'Sam'], {
    ...RULES_PRESETS.classic,
    auctionDurationSec: 30,
  });
  live.players[0].position = 1;
  live.phase = 'action';
  live.pendingBuySpaceIndex = 1;
  live.hasRolledThisTurn = true;
  live = gameReducer(live, { type: 'DECLINE_PROPERTY', playerId: 'local-p1', now: 1000 }).state;
  assert.equal(live.activeAuction?.endsAt, 31000);
});

test('formatActiveCardForViewer personalizes SMS Alert copy per observer', () => {
  const state = createLocalHotseatState(['Alex', 'Sam', 'Maya']);
  const display = {
    card: {
      id: 'sms-1',
      deck: 'bank_statement' as const,
      title: 'Goa Trip Bill Split',
      description: 'Collect ₹500 from every player',
      effect: { type: 'collect_each' as const, amount: 500 },
    },
    playerId: 'local-p1',
    playerName: 'Alex',
    deltas: { 'local-p1': 1000, 'local-p2': -500, 'local-p3': -500 },
    resolvedAmount: 1000,
  };

  const actorView = formatActiveCardForViewer(display, 'local-p1', state.players);
  assert.match(actorView.headline, /^You received/i);
  assert.match(actorView.personalNote ?? '', /^\+₹1,000/);

  const observerView = formatActiveCardForViewer(display, 'local-p2', state.players);
  assert.match(observerView.headline, /^Alex received/i);
  assert.match(observerView.message, /you paid/i);
  assert.match(observerView.personalNote ?? '', /^-₹500/);
});

test('trade value gap blocks BOTH sides symmetrically and off-turn queue auto-sends on turn start', () => {
  let state = createLocalHotseatState(['Alex', 'Sam']);
  state.spaces[1].ownerId = 'local-p1';
  state.spaces[3].ownerId = 'local-p2';

  // Overpay by > 5000 blocked
  const overpay = validateTradeOffer(state, {
    fromPlayerId: 'local-p1',
    toPlayerId: 'local-p2',
    offerCash: 6000,
    offerSpaces: [],
    offerWaivers: 0,
    requestCash: 0,
    requestSpaces: [3], // ₹600 -> gap ₹5,400
    requestWaivers: 0,
  });
  assert.equal(overpay.ok, false);

  // Underpay by > 5000 blocked
  const underpay = validateTradeOffer(state, {
    fromPlayerId: 'local-p1',
    toPlayerId: 'local-p2',
    offerCash: 0,
    offerSpaces: [1], // ₹600
    offerWaivers: 0,
    requestCash: 6000, // gap ₹5,400
    requestSpaces: [],
    requestWaivers: 0,
  });
  assert.equal(underpay.ok, false);

  // Sam queues a valid trade while it is Alex's turn
  const qRes = gameReducer(state, {
    type: 'PROPOSE_TRADE',
    id: 'q-1',
    queue: true,
    offer: {
      fromPlayerId: 'local-p2',
      toPlayerId: 'local-p1',
      offerCash: 0,
      offerSpaces: [3],
      offerWaivers: 0,
      requestCash: 0,
      requestSpaces: [1],
      requestWaivers: 0,
    },
  });
  assert.equal(qRes.error, undefined);
  assert.equal(qRes.state.pendingTrades[0].status, 'queued');

  // When Alex finishes turn (auto-pass), Sam's queued trade auto-promotes to 'pending'
  const nextTurn = gameReducer(qRes.state, { type: 'ROLL_RESULT', playerId: 'local-p1', die1: 1, die2: 3 });
  assert.equal(nextTurn.state.activePlayerIndex, 1);
  assert.equal(nextTurn.state.pendingTrades[0].status, 'pending');

  // Category rivals QoL helper spots Sam holding Zomato in Everyday Essentials
  const rivals = getCategoryRivals(state, 'local-p1', 'essentials');
  assert.equal(rivals.length, 1);
  assert.equal(rivals[0].ownerId, 'local-p2');
});

test('human-only disconnect majority voting defaults to skip, activates Hard Bot proxy, and clears on reconnect', () => {
  let state = createInitialGameState('vote-room', 'p2p', RULES_PRESETS.classic);
  const add = (id: string, name: string, colorIdx: number, tokenIdx: number, isHost = false, isBot = false) => {
    state = gameReducer(state, {
      type: 'JOIN_LOBBY',
      player: {
        id,
        peerId: isBot ? null : `peer-${id}`,
        name,
        accentColor: PLAYER_ACCENT_COLORS[colorIdx],
        tokenShape: TOKEN_OPTIONS[tokenIdx].id,
        avatarDataUrl: null,
        isHost,
        isBot,
        botDifficulty: isBot ? 'medium' : undefined,
        connectionStatus: 'connected',
      },
    }).state;
  };
  add('p1', 'Host', 0, 0, true, false);
  add('p2', 'Bob', 1, 1, false, false);
  add('p3', 'Cara', 2, 2, false, false);
  add('p4', 'Offline', 3, 3, false, false);
  add('b1', 'BotOne', 4, 4, false, true);
  state = gameReducer(state, { type: 'START_GAME', playerId: 'p1', seed: 42 }).state;

  // Disconnect p4
  state = gameReducer(state, { type: 'SET_PEER_STATUS', playerId: 'p4', status: 'reconnecting' }).state;
  const offlineP = state.players.find((p) => p.id === 'p4')!;
  assert.equal(isSkippedOfflinePlayer(state, offlineP), true);

  // Only 3 connected real humans vote (bot excluded)
  const voters = getConnectedHumanVoterIds(state, 'p4');
  assert.deepEqual(voters.sort(), ['p1', 'p2', 'p3']);

  // Host proposes Hard Bot proxy (auto-votes for proposal: 1/2 needed)
  state = gameReducer(state, {
    type: 'PROPOSE_DISCONNECT_POLICY',
    hostPlayerId: 'p1',
    targetPlayerId: 'p4',
    proposedPolicy: 'bot_proxy',
  }).state;
  assert.equal(isSkippedOfflinePlayer(state, offlineP), true); // Still skipping until majority!

  // Second real player votes bot_proxy -> 2/3 majority -> Hard Bot proxy active
  state = gameReducer(state, {
    type: 'CAST_DISCONNECT_VOTE',
    voterPlayerId: 'p2',
    vote: 'bot_proxy',
  }).state;
  assert.equal(state.activeDisconnectVote, null);
  assert.equal(isBotProxiedPlayer(state, state.players.find((p) => p.id === 'p4')!), true);

  // Reconnect restores human control and clears policy
  state = gameReducer(state, { type: 'RECONNECT_PLAYER', playerId: 'p4', peerId: 'peer-p4-new' }).state;
  const back = state.players.find((p) => p.id === 'p4')!;
  assert.equal(back.connectionStatus, 'connected');
  assert.equal(isBotProxiedPlayer(state, back), false);
  assert.equal(state.disconnectPolicies?.['p4'], undefined);
});

test('landing on opponent space emits RENT_PAID when auto-paid and omits it when entering debt', () => {
  const state = createLocalHotseatState(['Alex', 'Sam']);
  // Give Sam the Essentials full set (Blinkit #1 and Zomato #3)
  state.spaces[1].ownerId = 'local-p2';
  state.spaces[3].ownerId = 'local-p2';
  state.players[0].position = 0;

  // Roll 1+2=3 to land on Zomato (full set -> 2x base rent)
  const expectedRent = calculateRent(state, state.spaces[3], 3);
  const res = gameReducer(state, {
    type: 'ROLL_RESULT',
    playerId: 'local-p1',
    die1: 1,
    die2: 2,
  });
  const rentEvent = res.events.find((e) => e.type === 'RENT_PAID');
  assert.ok(rentEvent, 'Expected RENT_PAID event on auto-deducted landing');
  assert.equal(rentEvent.payerId, 'local-p1');
  assert.equal(rentEvent.ownerId, 'local-p2');
  assert.equal(rentEvent.spaceIndex, 3);
  assert.equal(rentEvent.amount, expectedRent);
  assert.equal(rentEvent.isFullSet, true);

  // Low-cash player lands on opponent space -> enters debt, no RENT_PAID emitted
  const debtState = createLocalHotseatState(['Alex', 'Sam']);
  debtState.spaces[3].ownerId = 'local-p2';
  debtState.players[0].cash = 10;
  debtState.players[0].position = 0;
  const debtRes = gameReducer(debtState, {
    type: 'ROLL_RESULT',
    playerId: 'local-p1',
    die1: 1,
    die2: 2,
  });
  assert.equal(debtRes.state.phase, 'debt');
  assert.equal(debtRes.events.some((e) => e.type === 'RENT_PAID'), false);
});

test('rent popup only displays to involved players and skips unrelated spectators or bot-to-bot local payments', () => {
  const p2pState = createInitialGameState('RENTTEST', 'p2p', RULES_PRESETS.classic);
  // In P2P, only payer and owner see the rent popup; third-party spectators do not
  assert.equal(shouldShowRentPopupForViewer(p2pState, 'p1', 'p2', 'p1'), true);
  assert.equal(shouldShowRentPopupForViewer(p2pState, 'p1', 'p2', 'p2'), true);
  assert.equal(shouldShowRentPopupForViewer(p2pState, 'p1', 'p2', 'p3'), false);

  const localState = createLocalHotseatState([
    { name: 'Alex', isBot: false },
    { name: 'Sam (Bot)', isBot: true, botDifficulty: 'hard' },
    { name: 'Nova (Bot)', isBot: true, botDifficulty: 'hard' },
  ]);
  // Human payer -> Bot owner: show
  assert.equal(shouldShowRentPopupForViewer(localState, 'local-p1', 'local-p2', 'local-p1'), true);
  // Bot payer -> Human owner: show
  assert.equal(shouldShowRentPopupForViewer(localState, 'local-p2', 'local-p1', 'local-p1'), true);
  // Bot payer -> Bot owner: hide (unrelated to human player)
  assert.equal(shouldShowRentPopupForViewer(localState, 'local-p2', 'local-p3', 'local-p1'), false);
});

test('computeDiceLandingSpots is deterministic, spreads across center felt, and keeps dice separated', () => {
  const a = computeDiceLandingSpots(123456);
  const b = computeDiceLandingSpots(123456);
  assert.deepEqual(a, b);

  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let seed = 1; seed <= 200; seed++) {
    const spots = computeDiceLandingSpots(seed * 9973);
    assert.ok(Math.abs(spots.die1.x) <= 5.4 && Math.abs(spots.die1.z) <= 5.4);
    assert.ok(Math.abs(spots.die2.x) <= 5.4 && Math.abs(spots.die2.z) <= 5.4);
    const sep = Math.hypot(spots.die2.x - spots.die1.x, spots.die2.z - spots.die1.z);
    assert.ok(sep >= 1.69, `Expected dice separation >= 1.69, got ${sep} for seed ${seed}`);
    minX = Math.min(minX, spots.center.x);
    maxX = Math.max(maxX, spots.center.x);
    minZ = Math.min(minZ, spots.center.z);
    maxZ = Math.max(maxZ, spots.center.z);
  }
  assert.ok(minX < -2.5 && maxX > 2.5, 'Expected horizontal spread across center felt');
  assert.ok(minZ < -2.5 && maxZ > 2.5, 'Expected vertical spread across center felt');
});

test('splitEventsForDialogDelay holds card redirects and jail teleports until dialog closes', () => {
  const cardRedirect = splitEventsForDialogDelay([
    { type: 'DICE_ROLLED', playerId: 'p1', die1: 2, die2: 5, animSeed: 42 },
    { type: 'TOKEN_MOVED', playerId: 'p1', from: 0, to: 7, path: [1, 2, 3, 4, 5, 6, 7] },
    { type: 'CARD_DRAWN', deck: 'market_news', title: 'Move back 3' },
    { type: 'TOKEN_MOVED', playerId: 'p1', from: 7, to: 4, path: [6, 5, 4] },
  ]);
  assert.equal(cardRedirect.immediateEvents.length, 3);
  assert.equal(cardRedirect.deferredMoveEvents.length, 1);
  assert.equal(cardRedirect.heldPositions.p1, 7);

  const jailCorner = splitEventsForDialogDelay([
    { type: 'DICE_ROLLED', playerId: 'p1', die1: 2, die2: 3, animSeed: 99 },
    { type: 'TOKEN_MOVED', playerId: 'p1', from: 25, to: 30, path: [26, 27, 28, 29, 30] },
    { type: 'TOKEN_MOVED', playerId: 'p1', from: 30, to: 10, path: [10], instant: true },
    { type: 'PLAYER_AUDITED', playerId: 'p1' },
  ]);
  assert.equal(jailCorner.immediateEvents.length, 3);
  assert.equal(jailCorner.deferredMoveEvents.length, 1);
  assert.equal(jailCorner.heldPositions.p1, 30);

  const plainCashCard = splitEventsForDialogDelay([
    { type: 'DICE_ROLLED', playerId: 'p1', die1: 1, die2: 1, animSeed: 7 },
    { type: 'TOKEN_MOVED', playerId: 'p1', from: 0, to: 2, path: [1, 2] },
    { type: 'CARD_DRAWN', deck: 'bank_statement', title: 'UPI Cashback' },
    { type: 'CASH_CHANGE', playerId: 'p1', delta: 500 },
  ]);
  assert.equal(plainCashCard.deferredMoveEvents.length, 0);
  assert.deepEqual(plainCashCard.heldPositions, {});
});

test('Go to Jail corner sets activeCard dialog before DISMISS_CARD advances turn', () => {
  let state = createLocalHotseatState(['Alex', 'Sam']);
  state.players[0].position = 25;
  const res = gameReducer(state, {
    type: 'ROLL_RESULT',
    playerId: 'local-p1',
    die1: 2,
    die2: 3,
  });
  assert.ok(res.state.activeCard, 'Expected Go to Jail corner to populate activeCard');
  assert.equal(res.state.activeCard?.card.id, 'sys-jail-corner');
  assert.equal(res.state.turnOrder[res.state.activePlayerIndex], 'local-p1', 'Turn should wait for dialog dismissal');
  assert.equal(res.state.players[0].inTaxAudit, true);
  assert.equal(res.state.players[0].position, 10);

  const dismissed = gameReducer(res.state, { type: 'DISMISS_CARD', playerId: 'local-p1' });
  assert.equal(dismissed.state.activeCard, null);
  assert.equal(dismissed.state.turnOrder[dismissed.state.activePlayerIndex], 'local-p2');
});

test('getBoardSpaceFooter shows list price unowned, rent when owned/monopolized/upgraded, and MORT when mortgaged', () => {
  const state = createLocalHotseatState(['Alex', 'Sam']);
  const prop1 = state.spaces[1]; // brown group: Zomato
  const prop3 = state.spaces[3]; // brown group: Blinkit

  // Unowned -> list price
  assert.deepEqual(getBoardSpaceFooter(state, prop1), {
    label: '₹600',
    color: '#090D14',
    isRent: false,
  });

  // Owned single property -> base rent
  prop1.ownerId = 'local-p1';
  assert.deepEqual(getBoardSpaceFooter(state, prop1), {
    label: `₹${prop1.rent[0]}`,
    color: '#090D14',
    isRent: true,
  });

  // Monopoly (unimproved) -> 2x base rent
  prop3.ownerId = 'local-p1';
  assert.deepEqual(getBoardSpaceFooter(state, prop1), {
    label: `₹${prop1.rent[0] * 2}`,
    color: '#090D14',
    isRent: true,
  });

  // Upgraded -> updates to level rent (using 5-digit K formatting where applicable)
  prop1.level = 1;
  assert.equal(getBoardSpaceFooter(state, prop1)?.label, formatCompactINR(prop1.rent[1]));
  prop1.level = 5;
  assert.equal(getBoardSpaceFooter(state, prop1)?.label, formatCompactINR(prop1.rent[5]));

  // Mortgaged -> MORT
  prop1.mortgaged = true;
  assert.deepEqual(getBoardSpaceFooter(state, prop1), {
    label: 'MORT',
    color: '#991B1B',
    isRent: true,
  });

  // Payment platform scaling
  const pay1 = state.spaces[5];
  const pay2 = state.spaces[15];
  pay1.ownerId = 'local-p1';
  assert.equal(getBoardSpaceFooter(state, pay1)?.label, formatCompactINR(pay1.rent[0]));
  pay2.ownerId = 'local-p1';
  assert.equal(getBoardSpaceFooter(state, pay1)?.label, formatCompactINR(pay1.rent[1]));

  // Courier scaling
  const courier1 = state.spaces[12];
  const courier2 = state.spaces[28];
  courier1.ownerId = 'local-p1';
  assert.equal(getBoardSpaceFooter(state, courier1)?.label, '4×');
  courier2.ownerId = 'local-p1';
  assert.equal(getBoardSpaceFooter(state, courier1)?.label, '10×');

  // Tax space
  const tax = state.spaces[4];
  assert.deepEqual(getBoardSpaceFooter(state, tax), {
    label: `-${formatCompactINR(tax.taxAmount!)}`,
    color: '#991B1B',
    isRent: false,
  });
});

test('SET_EVENT_SOUND updates match-wide event sounds and rejects invalid clip IDs', () => {
  const state = createLocalHotseatState(['Alex', 'Sam']);
  const updated = gameReducer(state, {
    type: 'SET_EVENT_SOUND',
    playerId: 'local-p1',
    slot: 'heavyRent',
    soundId: 'emotional-damage',
  });
  assert.equal(updated.error, undefined);
  assert.equal(updated.state.eventSounds?.heavyRent, 'emotional-damage');
  assert.equal(updated.state.eventSounds?.lightRent, 'vine-boom');
  assert.equal(updated.state.eventSounds?.penalty, 'faaaah-original');
  assert.equal(updated.state.eventSounds?.bankrupt, 'win-shutdown');

  const updatedLight = gameReducer(updated.state, {
    type: 'SET_EVENT_SOUND',
    playerId: 'local-p1',
    slot: 'lightRent',
    soundId: 'maa-ka-bhosda-aag',
  });
  assert.equal(updatedLight.error, undefined);
  assert.equal(updatedLight.state.eventSounds?.lightRent, 'maa-ka-bhosda-aag');

  const bad = gameReducer(updated.state, {
    type: 'SET_EVENT_SOUND',
    playerId: 'local-p1',
    slot: 'bankrupt',
    soundId: 'nonexistent-clip',
  });
  assert.ok(bad.error);
});

test('PENALTY_HIT is emitted on tax spaces but NOT on property purchases or upgrades', () => {
  let state = createLocalHotseatState(['Alex', 'Sam']);
  state.players[0].cash = 20000;
  state.players[0].position = 1;
  state.pendingBuySpaceIndex = 1;
  const bought = gameReducer(state, { type: 'BUY_PROPERTY', playerId: 'local-p1', spaceIndex: 1 });
  assert.equal(bought.events.some((e) => e.type === 'PENALTY_HIT'), false);

  // Tax space (index 4) emits PENALTY_HIT
  state = bought.state;
  state.players[0].position = 0;
  state.activePlayerIndex = 0;
  state.phase = 'rolling';
  const taxed = gameReducer(state, { type: 'ROLL_RESULT', playerId: 'local-p1', die1: 1, die2: 3 });
  assert.equal(taxed.events.some((e) => e.type === 'PENALTY_HIT'), true);
});

test('computeStateHash is stable across non-canonical UI/clock fields and mutates on cash or ownership change', async () => {
  const base = createLocalHotseatState(['Alex', 'Sam']);
  const h1 = await computeStateHash(base);

  const mutatedUi = structuredClone(base);
  mutatedUi.eventLog.push({ id: 'log-extra', timestamp: 99999999, message: 'UI only', tone: 'neutral' });
  mutatedUi.turnDeadline = 123456789;
  mutatedUi.players[0].avatarDataUrl = 'data:image/jpeg;base64,AAAA';
  mutatedUi.players[0].connectionStatus = 'reconnecting';
  const h2 = await computeStateHash(mutatedUi);
  assert.equal(h1, h2);

  const mutatedCash = structuredClone(base);
  mutatedCash.players[0].cash += 1;
  assert.notEqual(await computeStateHash(mutatedCash), h1);

  const mutatedOwner = structuredClone(base);
  mutatedOwner.spaces[1].ownerId = 'local-p1';
  assert.notEqual(await computeStateHash(mutatedOwner), h1);
});

test('replayAndVerifyLog rejects tampered cash snapshot even if stateVersion is bumped', async () => {
  const initial = createLocalHotseatState(['Alex', 'Sam'], RULES_PRESETS.classic, 42);
  const rollAction: GameAction = { type: 'ROLL_RESULT', playerId: 'local-p1', die1: 1, die2: 2, now: 1000 };
  const step1 = gameReducer(initial, rollAction);
  assert.equal(step1.error, undefined);

  const env1: ActionEnvelope = {
    action: rollAction,
    version: step1.state.stateVersion,
    prevHash: await computeStateHash(initial),
    nextHash: await computeStateHash(step1.state),
  };

  const tampered = structuredClone(step1.state);
  tampered.players[0].cash += 50000;
  tampered.stateVersion += 10;
  const tamperedHash = await computeStateHash(tampered);

  const res = await replayAndVerifyLog(initial, [env1], tamperedHash);
  assert.equal(res.ok, false);
  assert.match(res.reason ?? '', /Final state hash mismatch/);
});

test('verifyRollProof rejects forged dice values that do not match commit-reveal secrets', async () => {
  const s1 = generateHexSecret();
  const s2 = generateHexSecret();
  const commits = {
    p1: await sha256Hex(s1),
    p2: await sha256Hex(s2),
  };
  const reveals = { p1: s1, p2: s2 };
  const derived = await deriveDiceFromSecrets([s1, s2]);

  const valid = await verifyRollProof({ commits, reveals }, derived.die1, derived.die2, derived.animSeed);
  assert.equal(valid.ok, true);

  const forgedDie1 = (derived.die1 % 6) + 1;
  const forged = await verifyRollProof({ commits, reveals }, forgedDie1, derived.die2, derived.animSeed);
  assert.equal(forged.ok, false);
});

test('selectVerifiedMajorityState prevents 1 tampered snapshot from overwriting 1 honest peer in 2P', async () => {
  const honest = createLocalHotseatState(['Alex', 'Sam'], RULES_PRESETS.classic, 99);
  const cheater = structuredClone(honest);
  cheater.players[1].cash = 999999;
  cheater.stateVersion = honest.stateVersion + 50;

  const decision = await selectVerifiedMajorityState(honest, [
    {
      state: cheater,
      stateHash: await computeStateHash(cheater),
      fromPeerId: 'peer-cheater',
    },
  ]);
  assert.equal(decision.chosenState, null);
});

test('end-to-end deterministic replay of a short multi-turn sequence succeeds', async () => {
  const initial = createLocalHotseatState(['Alex', 'Sam'], RULES_PRESETS.classic, 777);
  const actions: GameAction[] = [
    { type: 'ROLL_RESULT', playerId: 'local-p1', die1: 1, die2: 2, now: 1000 }, // lands on space 3 (Blinkit)
    { type: 'BUY_PROPERTY', playerId: 'local-p1', spaceIndex: 3, now: 1100 }, // auto-ends turn to local-p2
    { type: 'ROLL_RESULT', playerId: 'local-p2', die1: 1, die2: 3, now: 1300 }, // lands on space 4 (Tax)
  ];

  const log: ActionEnvelope[] = [];
  let cur = initial;
  for (const action of actions) {
    const prevHash = await computeStateHash(cur);
    const res = gameReducer(cur, action);
    assert.equal(res.error, undefined);
    const nextHash = await computeStateHash(res.state);
    log.push({ action, version: res.state.stateVersion, prevHash, nextHash });
    cur = res.state;
  }

  const expectedHash = await computeStateHash(cur);
  const replay = await replayAndVerifyLog(initial, log, expectedHash);
  assert.equal(replay.ok, true);
  assert.equal(replay.finalHash, expectedHash);
  assert.equal(replay.finalState.spaces[3].ownerId, 'local-p1');
});

test('mergeLobbyStates preserves existing host when a joiner has smaller ID or higher version, and promotes next in join order only on LEAVE_LOBBY', () => {
  const hostRoom = gameReducer(createInitialGameState('host-room', 'p2p', RULES_PRESETS.classic), {
    type: 'JOIN_LOBBY',
    player: {
      id: 'p-zzz',
      peerId: 'peer-host',
      name: 'Host',
      accentColor: PLAYER_ACCENT_COLORS[0],
      tokenShape: 'sports_car',
      avatarDataUrl: null,
      isHost: true,
    },
  }).state;

  // Joiner has alphabetically smaller id ('p-aaa') and bumped stateVersion (e.g. edited profile)
  let joinerRoom = gameReducer(createInitialGameState('host-room', 'p2p', RULES_PRESETS.classic), {
    type: 'JOIN_LOBBY',
    player: {
      id: 'p-aaa',
      peerId: 'peer-joiner',
      name: 'Joiner',
      accentColor: PLAYER_ACCENT_COLORS[1],
      tokenShape: TOKEN_OPTIONS[1].id,
      avatarDataUrl: null,
      isHost: false,
    },
  }).state;
  joinerRoom = gameReducer(joinerRoom, {
    type: 'UPDATE_PROFILE',
    playerId: 'p-aaa',
    name: 'Joiner2',
  }).state;

  const merged = mergeLobbyStates(joinerRoom, hostRoom);
  assert.equal(merged.players.length, 2);
  assert.equal(merged.players[0].id, 'p-zzz');
  assert.equal(merged.players[0].isHost, true);
  assert.equal(merged.players[1].id, 'p-aaa');
  assert.equal(merged.players[1].isHost, false);

  // Only when host leaves does the next player in join order become host
  const afterLeave = gameReducer(merged, { type: 'LEAVE_LOBBY', playerId: 'p-zzz' }).state;
  assert.equal(afterLeave.players.length, 1);
  assert.equal(afterLeave.players[0].id, 'p-aaa');
  assert.equal(afterLeave.players[0].isHost, true);
});

test('LEAVE_LOBBY by host removes host bots, promotes next human in join order, and former host rejoins as non-host', () => {
  let state = createInitialGameState('bot-host-room', 'p2p', RULES_PRESETS.classic);
  state = gameReducer(state, {
    type: 'JOIN_LOBBY',
    player: {
      id: 'p-host',
      peerId: 'peer-host',
      name: 'Host',
      accentColor: PLAYER_ACCENT_COLORS[0],
      tokenShape: 'sports_car',
      avatarDataUrl: null,
      isHost: true,
    },
  }).state;
  state = gameReducer(state, {
    type: 'JOIN_LOBBY',
    player: {
      id: 'bot-1',
      peerId: null,
      name: 'Bot 1',
      accentColor: PLAYER_ACCENT_COLORS[1],
      tokenShape: TOKEN_OPTIONS[1].id,
      avatarDataUrl: null,
      isHost: false,
      isBot: true,
      botDifficulty: 'medium',
    },
  }).state;
  state = gameReducer(state, {
    type: 'JOIN_LOBBY',
    player: {
      id: 'p-human2',
      peerId: 'peer-2',
      name: 'Sam',
      accentColor: PLAYER_ACCENT_COLORS[2],
      tokenShape: TOKEN_OPTIONS[2].id,
      avatarDataUrl: null,
      isHost: false,
    },
  }).state;

  const afterHostLeave = gameReducer(state, { type: 'LEAVE_LOBBY', playerId: 'p-host' }).state;
  assert.equal(afterHostLeave.players.length, 1);
  assert.equal(afterHostLeave.players[0].id, 'p-human2');
  assert.equal(afterHostLeave.players[0].isHost, true);

  // Former host rejoins later and must NOT reclaim host
  const afterRejoin = gameReducer(afterHostLeave, {
    type: 'JOIN_LOBBY',
    player: {
      id: 'p-host',
      peerId: 'peer-host-2',
      name: 'Host',
      accentColor: PLAYER_ACCENT_COLORS[0],
      tokenShape: 'sports_car',
      avatarDataUrl: null,
      isHost: false,
    },
  }).state;
  assert.equal(afterRejoin.players.length, 2);
  assert.equal(afterRejoin.players.find((p) => p.id === 'p-human2')?.isHost, true);
  assert.equal(afterRejoin.players.find((p) => p.id === 'p-host')?.isHost, false);
});

test('mergeLobbyStates preserves incoming host when base has no host and SET_PEER_STATUS migrates host mid-game', () => {
  // Simulate joiner receiving host's JOIN_LOBBY before sync (neither marked host in joiner's base)
  let baseNoHost = gameReducer(createInitialGameState('race-room', 'p2p', RULES_PRESETS.classic), {
    type: 'JOIN_LOBBY',
    player: {
      id: 'p-joiner',
      peerId: 'peer-j',
      name: 'Motorola',
      accentColor: PLAYER_ACCENT_COLORS[1],
      tokenShape: TOKEN_OPTIONS[1].id,
      avatarDataUrl: null,
      isHost: false,
    },
  }).state;
  baseNoHost = gameReducer(baseNoHost, {
    type: 'JOIN_LOBBY',
    player: {
      id: 'p-creator',
      peerId: 'peer-c',
      name: 'Mac',
      accentColor: PLAYER_ACCENT_COLORS[0],
      tokenShape: 'sports_car',
      avatarDataUrl: null,
      isHost: false,
    },
  }).state;

  const incomingWithHost = gameReducer(createInitialGameState('race-room', 'p2p', RULES_PRESETS.classic), {
    type: 'JOIN_LOBBY',
    player: {
      id: 'p-creator',
      peerId: 'peer-c',
      name: 'Mac',
      accentColor: PLAYER_ACCENT_COLORS[0],
      tokenShape: 'sports_car',
      avatarDataUrl: null,
      isHost: true,
    },
  }).state;

  const merged = mergeLobbyStates(baseNoHost, incomingWithHost);
  assert.equal(merged.players.find((p) => p.id === 'p-creator')?.isHost, true);
  assert.equal(merged.players.find((p) => p.id === 'p-joiner')?.isHost, false);

  // Mid-game: if host goes offline via SET_PEER_STATUS, host migrates to next connected human
  let live = gameReducer(merged, { type: 'START_GAME', playerId: 'p-creator', seed: 10 }).state;
  live = gameReducer(live, { type: 'SET_PEER_STATUS', playerId: 'p-creator', status: 'reconnecting' }).state;
  assert.equal(live.players.find((p) => p.id === 'p-creator')?.isHost, false);
  assert.equal(live.players.find((p) => p.id === 'p-joiner')?.isHost, true);
});

test('START_GAME produces identical turnOrder and stateHash regardless of lobby player join order', async () => {
  const pA = {
    id: 'p-alpha',
    peerId: 'peer-a',
    name: 'Alex',
    accentColor: PLAYER_ACCENT_COLORS[0],
    tokenShape: 'sports_car' as const,
    avatarDataUrl: null,
    isHost: true,
  };
  const pB = {
    id: 'p-beta',
    peerId: 'peer-b',
    name: 'Sam',
    accentColor: PLAYER_ACCENT_COLORS[1],
    tokenShape: TOKEN_OPTIONS[1].id,
    avatarDataUrl: null,
    isHost: false,
  };

  let lobbyAB = gameReducer(createInitialGameState('order-room', 'p2p', RULES_PRESETS.classic), {
    type: 'JOIN_LOBBY',
    player: pA,
  }).state;
  lobbyAB = gameReducer(lobbyAB, { type: 'JOIN_LOBBY', player: pB }).state;

  let lobbyBA = gameReducer(createInitialGameState('order-room', 'p2p', RULES_PRESETS.classic), {
    type: 'JOIN_LOBBY',
    player: pB,
  }).state;
  lobbyBA = gameReducer(lobbyBA, { type: 'JOIN_LOBBY', player: pA }).state;

  const startedAB = gameReducer(lobbyAB, { type: 'START_GAME', playerId: 'p-alpha', seed: 12345, now: 5000 }).state;
  const startedBA = gameReducer(lobbyBA, { type: 'START_GAME', playerId: 'p-alpha', seed: 12345, now: 5000 }).state;

  assert.deepEqual(startedAB.turnOrder, startedBA.turnOrder);
  assert.equal(await computeStateHash(startedAB), await computeStateHash(startedBA));
});
