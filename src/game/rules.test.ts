import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BANK_STATEMENT_CARDS,
  BOARD_SPACES,
  MARKET_NEWS_CARDS,
  PLAYER_ACCENT_COLORS,
  RULES_PRESETS,
} from './boardData';
import { gameReducer } from './reducer';
import { deriveDiceFromSecrets, sha256Hex } from './rng';
import {
  decideBotAuctionAction,
  decideBotTradeResponse,
  decideBotTurnAction,
} from './bot';
import {
  calculateCasinoPayout,
  calculateRent,
  canBuildOnSpace,
  canMortgageSpace,
  canSellOnSpace,
  createInitialGameState,
  createLocalHotseatState,
  getAuctionStartBid,
  getCasinoMultiplier,
  getDebtResolutionSuggestions,
  getUnmortgageCost,
  mergeLobbyStates,
  summarizeTradeValue,
} from './rules';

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
    paydaySalary: 20000,
  });
  state.players[0].position = 35; // 5 spaces before Payday (0)
  const startCash = state.players[0].cash;

  const res = gameReducer(state, { type: 'ROLL_RESULT', playerId: 'local-p1', die1: 2, die2: 3 });
  assert.equal(res.error, undefined);
  assert.equal(res.state.players[0].position, 0);
  assert.equal(res.state.players[0].cash, startCash + 40000);
});

test('three consecutive doubles send active player directly to Jail', () => {
  let state = createLocalHotseatState(['Alex', 'Sam']);
  state = gameReducer(state, { type: 'ROLL_RESULT', playerId: 'local-p1', die1: 2, die2: 2 }).state;
  state = gameReducer(state, { type: 'END_TURN', playerId: 'local-p1' }).state;
  // space 4 is Taxman Raid (no auction)
  assert.equal(state.phase, 'rolling');

  state = gameReducer(state, { type: 'ROLL_RESULT', playerId: 'local-p1', die1: 1, die2: 1 }).state;
  if (state.phase === 'action' && state.pendingBuySpaceIndex !== null) {
    state = gameReducer(state, { type: 'BUY_PROPERTY', playerId: 'local-p1' }).state;
  }
  state = gameReducer(state, { type: 'END_TURN', playerId: 'local-p1' }).state;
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
  assert.equal(rentBlinkitLv1, 1000);
  const rentZomatoUnbuiltMonopoly = calculateRent(state, state.spaces[3], 7);
  assert.equal(rentZomatoUnbuiltMonopoly, 800);
});

test('unmortgaging charges 10% interest rounded up', () => {
  let state = createLocalHotseatState(['Alex', 'Sam']);
  state.spaces[39].ownerId = 'local-p1'; // Apple mortgageValue = 20000
  state = gameReducer(state, { type: 'MORTGAGE_PROPERTY', playerId: 'local-p1', spaceIndex: 39 }).state;
  assert.equal(state.spaces[39].mortgaged, true);
  assert.equal(getUnmortgageCost(state.spaces[39]), 22000);

  const cashBefore = state.players[0].cash;
  state = gameReducer(state, { type: 'UNMORTGAGE_PROPERTY', playerId: 'local-p1', spaceIndex: 39 }).state;
  assert.equal(state.spaces[39].mortgaged, false);
  assert.equal(state.players[0].cash, cashBefore - 22000);
});

test('payment platforms and courier services scale rent correctly', () => {
  let state = createLocalHotseatState(['Alex', 'Sam']);
  state.spaces[5].ownerId = 'local-p1'; // Visa
  state.spaces[15].ownerId = 'local-p1'; // Mastercard
  state.spaces[25].ownerId = 'local-p1'; // UPI
  assert.equal(calculateRent(state, state.spaces[5], 7), 10000);

  state.spaces[12].ownerId = 'local-p1'; // FedEx
  assert.equal(calculateRent(state, state.spaces[12], 8), 3200);
  state.spaces[28].ownerId = 'local-p1'; // DHL
  assert.equal(calculateRent(state, state.spaces[12], 8), 8000);
});

test('declining property launches 15s simultaneous auction and resolves highest bidder', () => {
  let state = createLocalHotseatState(['Alex', 'Sam']);
  state.players[0].position = 1; // Blinkit ₹6,000
  state.phase = 'action';
  state.pendingBuySpaceIndex = 1;
  state.hasRolledThisTurn = true;

  state = gameReducer(state, { type: 'DECLINE_PROPERTY', playerId: 'local-p1', now: 1000 }).state;
  assert.equal(state.phase, 'auction');
  assert.equal(state.activeAuction?.spaceIndex, 1);

  state = gameReducer(state, { type: 'PLACE_BID', playerId: 'local-p2', amount: 4500, now: 2000 }).state;
  state = gameReducer(state, { type: 'PASS_AUCTION', playerId: 'local-p1', now: 3000 }).state;
  assert.equal(state.phase, 'action');
  assert.equal(state.spaces[1].ownerId, 'local-p2');
  assert.equal(state.players[1].cash, RULES_PRESETS.classic.startingCash - 4500);
});

test('debt resolution suggests mortgages and blocks settling until solvent', () => {
  let state = createLocalHotseatState(['Alex', 'Sam']);
  state.players[0].cash = 2000;
  state.spaces[1].ownerId = 'local-p1'; // Blinkit mortgage 3000
  state.spaces[39].ownerId = 'local-p2'; // Apple base rent 5000

  state.players[0].position = 35;
  state = gameReducer(state, { type: 'ROLL_RESULT', playerId: 'local-p1', die1: 2, die2: 2 }).state;
  assert.equal(state.phase, 'debt');
  assert.equal(state.debt?.amount, 5000);

  const help = getDebtResolutionSuggestions(state, 'local-p1');
  assert.ok(help.mortgageable.includes(1));

  // Cannot settle yet
  const failSettle = gameReducer(state, { type: 'SETTLE_DEBT', playerId: 'local-p1' });
  assert.ok(failSettle.error);

  // Mortgage Blinkit -> cash becomes 5000 -> settle succeeds
  state = gameReducer(state, { type: 'MORTGAGE_PROPERTY', playerId: 'local-p1', spaceIndex: 1 }).state;
  state = gameReducer(state, { type: 'SETTLE_DEBT', playerId: 'local-p1' }).state;
  assert.equal(state.phase, 'action');
  assert.equal(state.players[0].cash, 0);
  assert.equal(state.players[1].cash, RULES_PRESETS.classic.startingCash + 5000);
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
      offerCash: 30000,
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
  assert.equal(state.players[0].cash, RULES_PRESETS.classic.startingCash - 30000);
  assert.equal(state.players[1].cash, RULES_PRESETS.classic.startingCash + 30000);
});

test('Casino pays pooled taxes when enabled, opens Casino mini-game, and bankruptcy crowns winner', () => {
  let state = createLocalHotseatState(['Alex', 'Sam'], {
    ...RULES_PRESETS.classic,
    cashbackJackpot: true,
  });
  // Alex lands on Taxman Raid (4)
  state.players[0].position = 2;
  state = gameReducer(state, { type: 'ROLL_RESULT', playerId: 'local-p1', die1: 1, die2: 1 }).state;
  assert.equal(state.cashbackPot, 20000);

  // Sam lands on Casino (20)
  state.activePlayerIndex = 1;
  state.phase = 'rolling';
  state.players[1].position = 17;
  const samStart = state.players[1].cash;
  state = gameReducer(state, { type: 'ROLL_RESULT', playerId: 'local-p2', die1: 1, die2: 2 }).state;
  assert.equal(state.cashbackPot, 0);
  assert.equal(state.players[1].cash, samStart + 20000);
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
  assert.equal(getAuctionStartBid(40000, 10), 4000);
  assert.equal(getAuctionStartBid(40000, 50), 20000);
  assert.equal(getAuctionStartBid(40000, 100), 40000);

  let state = createLocalHotseatState(['Alex', 'Sam'], {
    ...RULES_PRESETS.classic,
    auctionStartPercent: 50,
  });
  state.players[0].position = 39; // Apple ₹40,000
  state.phase = 'action';
  state.pendingBuySpaceIndex = 39;
  state.hasRolledThisTurn = true;

  state = gameReducer(state, { type: 'DECLINE_PROPERTY', playerId: 'local-p1', now: 1000 }).state;
  assert.equal(state.phase, 'auction');
  assert.equal(state.activeAuction?.startingBid, 20000);

  const tooLow = gameReducer(state, { type: 'PLACE_BID', playerId: 'local-p2', amount: 15000, now: 2000 });
  assert.ok(tooLow.error);

  const okBid = gameReducer(state, { type: 'PLACE_BID', playerId: 'local-p2', amount: 20000, now: 2000 });
  assert.equal(okBid.error, undefined);
  assert.equal(okBid.state.activeAuction?.highestBid, 20000);
});

test('summarizeTradeValue computes totals, fairness label, and monopoly completion', () => {
  const state = createLocalHotseatState(['Alex', 'Sam']);
  state.spaces[1].ownerId = 'local-p1'; // Blinkit ₹6,000
  state.spaces[3].ownerId = 'local-p2'; // Zomato ₹6,000
  state.spaces[6].ownerId = 'local-p2'; // Zara ₹10,000
  state.spaces[8].ownerId = 'local-p2'; // Adidas ₹10,000
  state.spaces[9].ownerId = 'local-p1'; // Nykaa ₹12,000
  state.players[0].waiverCards = 1;

  const summary = summarizeTradeValue(
    state,
    {
      fromPlayerId: 'local-p1',
      toPlayerId: 'local-p2',
      offerCash: 10000,
      offerSpaces: [9], // Nykaa ₹12,000
      offerWaivers: 1, // ₹5,000
      requestCash: 0,
      requestSpaces: [3], // Zomato ₹6,000
      requestWaivers: 0,
    },
    'sender'
  );

  assert.equal(summary.offerTotal, 27000);
  assert.equal(summary.requestTotal, 6000);
  assert.equal(summary.netForSender, -21000);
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
  state.players[1].cash = 10000;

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
  state.pendingBuySpaceIndex = 1; // Blinkit ₹6,000 -> start ₹3,000
  state.hasRolledThisTurn = true;
  state = gameReducer(state, { type: 'DECLINE_PROPERTY', playerId: 'local-p1', now: 1000 }).state;
  const botBid = decideBotAuctionAction(state, 2000);
  assert.ok(botBid && botBid.type === 'PLACE_BID' && botBid.amount >= 3000);

  // Hard bot rejects a lopsided trade that hands opponent a monopoly
  state.spaces[1].ownerId = 'local-p2'; // Blinkit
  state.spaces[3].ownerId = 'local-p1'; // Zomato
  const resp = decideBotTradeResponse(
    state,
    {
      id: 't-bot',
      fromPlayerId: 'local-p1',
      toPlayerId: 'local-p2',
      offerCash: 1000,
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
  assert.equal(calculateCasinoPayout(2000, 1), 10000);
  assert.equal(calculateCasinoPayout(2000, 2), 5000);
  assert.equal(calculateCasinoPayout(2000, 3), 3000);

  // 1-number win -> +4x profit
  let state = createLocalHotseatState(['Alex', 'Sam']);
  state.pendingCasinoPlayerId = 'local-p1';
  const startCash = state.players[0].cash;
  const win1 = gameReducer(state, {
    type: 'PLAY_CASINO',
    playerId: 'local-p1',
    chosenNumbers: [6],
    bet: 2000,
    rolledDie: 6,
  });
  assert.equal(win1.error, undefined);
  assert.equal(win1.state.players[0].cash, startCash + 8000);
  assert.equal(win1.state.pendingCasinoPlayerId, null);

  // 2-number win -> +1.5x profit
  state = createLocalHotseatState(['Alex', 'Sam']);
  state.pendingCasinoPlayerId = 'local-p1';
  const win2 = gameReducer(state, {
    type: 'PLAY_CASINO',
    playerId: 'local-p1',
    chosenNumbers: [2, 5],
    bet: 4000,
    rolledDie: 5,
  });
  assert.equal(win2.state.players[0].cash, startCash + 6000);

  // 3-number win -> +0.5x profit
  state = createLocalHotseatState(['Alex', 'Sam']);
  state.pendingCasinoPlayerId = 'local-p1';
  const win3 = gameReducer(state, {
    type: 'PLAY_CASINO',
    playerId: 'local-p1',
    chosenNumbers: [1, 3, 5],
    bet: 4000,
    rolledDie: 3,
  });
  assert.equal(win3.state.players[0].cash, startCash + 2000);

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
    bet: 3000,
    rolledDie: 6,
  });
  assert.equal(miss.state.players[0].cash, startCash - 3000);
  assert.equal(miss.state.cashbackPot, 3000);

  // Rejects >3 picks and bets over cash
  state = createLocalHotseatState(['Alex', 'Sam']);
  state.pendingCasinoPlayerId = 'local-p1';
  const badCount = gameReducer(state, {
    type: 'PLAY_CASINO',
    playerId: 'local-p1',
    chosenNumbers: [1, 2, 3, 4],
    bet: 1000,
    rolledDie: 2,
  });
  assert.ok(badCount.error);
  const badBet = gameReducer(state, {
    type: 'PLAY_CASINO',
    playerId: 'local-p1',
    chosenNumbers: [1],
    bet: startCash + 1000,
    rolledDie: 1,
  });
  assert.ok(badBet.error);
});
