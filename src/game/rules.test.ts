import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BANK_STATEMENT_CARDS,
  BOARD_SPACES,
  MARKET_NEWS_CARDS,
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
  calculateRent,
  canBuildOnSpace,
  canMortgageSpace,
  canSellOnSpace,
  createLocalHotseatState,
  getAuctionStartBid,
  getDebtResolutionSuggestions,
  getUnmortgageCost,
  summarizeTradeValue,
} from './rules';

test('board has 40 unique indexed spaces with all requested real-world brands', () => {
  assert.equal(BOARD_SPACES.length, 40);
  const indices = new Set(BOARD_SPACES.map((s) => s.index));
  assert.equal(indices.size, 40);
  const names = new Set(BOARD_SPACES.map((s) => s.name));
  for (const brand of [
    'Walmart',
    'Costco',
    'Zara',
    'Adidas',
    'Nike',
    'KFC',
    "McDonald's",
    'Starbucks',
    'TikTok',
    'Instagram',
    'YouTube',
    'Delta',
    'Singapore Airlines',
    'Emirates',
    'eBay',
    'Shopify',
    'Amazon',
    'Mercedes-Benz',
    'Porsche',
    'Ferrari',
    'Nvidia',
    'Apple',
    'Visa',
    'Mastercard',
    'PayPal',
    'Amex',
    'FedEx',
    'DHL',
    'Payday',
    'Jail',
    'Cashback Lounge',
    'Go to Jail',
    'Income Tax',
    'Luxury Tax',
    'Market News',
    'Bank Statement',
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
    paydaySalary: 200,
  });
  state.players[0].position = 35; // 5 spaces before Payday (0)
  const startCash = state.players[0].cash;

  const res = gameReducer(state, { type: 'ROLL_RESULT', playerId: 'local-p1', die1: 2, die2: 3 });
  assert.equal(res.error, undefined);
  assert.equal(res.state.players[0].position, 0);
  assert.equal(res.state.players[0].cash, startCash + 400);
});

test('three consecutive doubles send active player directly to Jail', () => {
  let state = createLocalHotseatState(['Alex', 'Sam']);
  state = gameReducer(state, { type: 'ROLL_RESULT', playerId: 'local-p1', die1: 2, die2: 2 }).state;
  state = gameReducer(state, { type: 'END_TURN', playerId: 'local-p1' }).state;
  // Pass auction if triggered on Income Tax? space 4 is Income Tax (no auction)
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
  state.spaces[1].ownerId = 'local-p1'; // Walmart
  state.spaces[3].ownerId = 'local-p1'; // Costco

  // Can build level 1 on either Walmart or Costco
  assert.equal(canBuildOnSpace(state, 'local-p1', 1).ok, true);
  state = gameReducer(state, { type: 'BUILD_UPGRADE', playerId: 'local-p1', spaceIndex: 1 }).state;

  // Cannot build level 2 on Walmart before Costco has level 1
  assert.equal(canBuildOnSpace(state, 'local-p1', 1).ok, false);
  assert.equal(canBuildOnSpace(state, 'local-p1', 3).ok, true);

  // Cannot mortgage Costco while Walmart has an upgrade
  assert.equal(canMortgageSpace(state, 'local-p1', 3).ok, false);
  assert.equal(canSellOnSpace(state, 'local-p1', 1).ok, true);

  // Rent doubles on unbuilt monopoly, jumps sharply with upgrades
  const rentWalmartLv1 = calculateRent(state, state.spaces[1], 7);
  assert.equal(rentWalmartLv1, 10);
  const rentCostcoUnbuiltMonopoly = calculateRent(state, state.spaces[3], 7);
  assert.equal(rentCostcoUnbuiltMonopoly, 8);
});

test('unmortgaging charges 10% interest rounded up', () => {
  let state = createLocalHotseatState(['Alex', 'Sam']);
  state.spaces[39].ownerId = 'local-p1'; // Apple mortgageValue = 200
  state = gameReducer(state, { type: 'MORTGAGE_PROPERTY', playerId: 'local-p1', spaceIndex: 39 }).state;
  assert.equal(state.spaces[39].mortgaged, true);
  assert.equal(getUnmortgageCost(state.spaces[39]), 220);

  const cashBefore = state.players[0].cash;
  state = gameReducer(state, { type: 'UNMORTGAGE_PROPERTY', playerId: 'local-p1', spaceIndex: 39 }).state;
  assert.equal(state.spaces[39].mortgaged, false);
  assert.equal(state.players[0].cash, cashBefore - 220);
});

test('payment platforms and courier services scale rent correctly', () => {
  let state = createLocalHotseatState(['Alex', 'Sam']);
  state.spaces[5].ownerId = 'local-p1'; // Visa
  state.spaces[15].ownerId = 'local-p1'; // Mastercard
  state.spaces[25].ownerId = 'local-p1'; // PayPal
  assert.equal(calculateRent(state, state.spaces[5], 7), 100);

  state.spaces[12].ownerId = 'local-p1'; // FedEx
  assert.equal(calculateRent(state, state.spaces[12], 8), 32);
  state.spaces[28].ownerId = 'local-p1'; // DHL
  assert.equal(calculateRent(state, state.spaces[12], 8), 80);
});

test('declining property launches 15s simultaneous auction and resolves highest bidder', () => {
  let state = createLocalHotseatState(['Alex', 'Sam']);
  state.players[0].position = 1; // Walmart $60
  state.phase = 'action';
  state.pendingBuySpaceIndex = 1;
  state.hasRolledThisTurn = true;

  state = gameReducer(state, { type: 'DECLINE_PROPERTY', playerId: 'local-p1', now: 1000 }).state;
  assert.equal(state.phase, 'auction');
  assert.equal(state.activeAuction?.spaceIndex, 1);

  state = gameReducer(state, { type: 'PLACE_BID', playerId: 'local-p2', amount: 45, now: 2000 }).state;
  state = gameReducer(state, { type: 'PASS_AUCTION', playerId: 'local-p1', now: 3000 }).state;
  assert.equal(state.phase, 'action');
  assert.equal(state.spaces[1].ownerId, 'local-p2');
  assert.equal(state.players[1].cash, RULES_PRESETS.classic.startingCash - 45);
});

test('debt resolution suggests mortgages and blocks settling until solvent', () => {
  let state = createLocalHotseatState(['Alex', 'Sam']);
  state.players[0].cash = 20;
  state.spaces[1].ownerId = 'local-p1'; // Walmart mortgage 30
  state.spaces[39].ownerId = 'local-p2'; // Apple base rent 50

  state.players[0].position = 35;
  state = gameReducer(state, { type: 'ROLL_RESULT', playerId: 'local-p1', die1: 2, die2: 2 }).state;
  assert.equal(state.phase, 'debt');
  assert.equal(state.debt?.amount, 50);

  const help = getDebtResolutionSuggestions(state, 'local-p1');
  assert.ok(help.mortgageable.includes(1));

  // Cannot settle yet
  const failSettle = gameReducer(state, { type: 'SETTLE_DEBT', playerId: 'local-p1' });
  assert.ok(failSettle.error);

  // Mortgage Walmart -> cash becomes 50 -> settle succeeds
  state = gameReducer(state, { type: 'MORTGAGE_PROPERTY', playerId: 'local-p1', spaceIndex: 1 }).state;
  state = gameReducer(state, { type: 'SETTLE_DEBT', playerId: 'local-p1' }).state;
  assert.equal(state.phase, 'action');
  assert.equal(state.players[0].cash, 0);
  assert.equal(state.players[1].cash, RULES_PRESETS.classic.startingCash + 50);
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
      offerCash: 300,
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
  assert.equal(state.players[0].cash, RULES_PRESETS.classic.startingCash - 300);
  assert.equal(state.players[1].cash, RULES_PRESETS.classic.startingCash + 300);
});

test('Cashback Lounge pays pooled taxes when enabled and bankruptcy crowns winner', () => {
  let state = createLocalHotseatState(['Alex', 'Sam'], {
    ...RULES_PRESETS.classic,
    cashbackJackpot: true,
  });
  // Alex lands on Income Tax (4)
  state.players[0].position = 2;
  state = gameReducer(state, { type: 'ROLL_RESULT', playerId: 'local-p1', die1: 1, die2: 1 }).state;
  assert.equal(state.cashbackPot, 200);

  // Sam lands on Cashback Lounge (20)
  state.activePlayerIndex = 1;
  state.phase = 'rolling';
  state.players[1].position = 17;
  const samStart = state.players[1].cash;
  state = gameReducer(state, { type: 'ROLL_RESULT', playerId: 'local-p2', die1: 1, die2: 2 }).state;
  assert.equal(state.cashbackPot, 0);
  assert.equal(state.players[1].cash, samStart + 200);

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
  state.spaces[1].ownerId = 'local-p1'; // Walmart
  state.spaces[3].ownerId = 'local-p1'; // Costco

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
  assert.equal(getAuctionStartBid(400, 10), 40);
  assert.equal(getAuctionStartBid(400, 50), 200);
  assert.equal(getAuctionStartBid(400, 100), 400);

  let state = createLocalHotseatState(['Alex', 'Sam'], {
    ...RULES_PRESETS.classic,
    auctionStartPercent: 50,
  });
  state.players[0].position = 39; // Apple $400
  state.phase = 'action';
  state.pendingBuySpaceIndex = 39;
  state.hasRolledThisTurn = true;

  state = gameReducer(state, { type: 'DECLINE_PROPERTY', playerId: 'local-p1', now: 1000 }).state;
  assert.equal(state.phase, 'auction');
  assert.equal(state.activeAuction?.startingBid, 200);

  const tooLow = gameReducer(state, { type: 'PLACE_BID', playerId: 'local-p2', amount: 150, now: 2000 });
  assert.ok(tooLow.error);

  const okBid = gameReducer(state, { type: 'PLACE_BID', playerId: 'local-p2', amount: 200, now: 2000 });
  assert.equal(okBid.error, undefined);
  assert.equal(okBid.state.activeAuction?.highestBid, 200);
});

test('summarizeTradeValue computes totals, fairness label, and monopoly completion', () => {
  const state = createLocalHotseatState(['Alex', 'Sam']);
  state.spaces[1].ownerId = 'local-p1'; // Walmart $60
  state.spaces[3].ownerId = 'local-p2'; // Costco $60
  state.spaces[6].ownerId = 'local-p2'; // Zara $100
  state.spaces[8].ownerId = 'local-p2'; // Adidas $100
  state.spaces[9].ownerId = 'local-p1'; // Nike $120
  state.players[0].waiverCards = 1;

  const summary = summarizeTradeValue(
    state,
    {
      fromPlayerId: 'local-p1',
      toPlayerId: 'local-p2',
      offerCash: 100,
      offerSpaces: [9], // Nike $120
      offerWaivers: 1, // $50
      requestCash: 0,
      requestSpaces: [3], // Costco $60
      requestWaivers: 0,
    },
    'sender'
  );

  assert.equal(summary.offerTotal, 270);
  assert.equal(summary.requestTotal, 60);
  assert.equal(summary.netForSender, -210);
  assert.equal(summary.fairnessLabel, 'Favors Them');
  assert.deepEqual(summary.completesForSender, ['Everyday Essentials']);
  assert.deepEqual(summary.completesForRecipient, ['Clothing & Shoes']);
});

test('bot AI handles turn actions, auctions, and trade evaluation by difficulty', () => {
  let state = createLocalHotseatState([
    { name: 'Alex' },
    { name: 'Atlas Bot', isBot: true, botDifficulty: 'hard' },
  ]);
  // Give Atlas Bot a pending buy that completes a set
  state.activePlayerIndex = 1;
  state.phase = 'action';
  state.pendingBuySpaceIndex = 3; // Costco
  state.spaces[1].ownerId = 'local-p2'; // Walmart
  state.players[1].cash = 100;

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
  state.pendingBuySpaceIndex = 1; // Walmart $60 -> start $30
  state.hasRolledThisTurn = true;
  state = gameReducer(state, { type: 'DECLINE_PROPERTY', playerId: 'local-p1', now: 1000 }).state;
  const botBid = decideBotAuctionAction(state, 2000);
  assert.ok(botBid && botBid.type === 'PLACE_BID' && botBid.amount >= 30);

  // Hard bot rejects a lopsided trade that hands opponent a monopoly
  state.spaces[1].ownerId = 'local-p2'; // Walmart
  state.spaces[3].ownerId = 'local-p1'; // Costco
  const resp = decideBotTradeResponse(
    state,
    {
      id: 't-bot',
      fromPlayerId: 'local-p1',
      toPlayerId: 'local-p2',
      offerCash: 10,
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

