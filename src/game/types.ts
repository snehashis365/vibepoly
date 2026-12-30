export type PropertyGroup =
  | 'essentials'
  | 'fashion'
  | 'food'
  | 'social'
  | 'airlines'
  | 'ecommerce'
  | 'luxury_cars'
  | 'tech_ai';

export type SpaceKind =
  | 'property'
  | 'payment'
  | 'courier'
  | 'payday'
  | 'audit'
  | 'cashback'
  | 'go_to_audit'
  | 'tax'
  | 'market_news'
  | 'bank_statement';

export type TokenShape =
  | 'sports_car'
  | 'private_jet'
  | 'espresso_cup'
  | 'shopping_bag'
  | 'card_stack'
  | 'courier_box'
  | 'smartphone'
  | 'diamond';

export type GamePhase =
  | 'lobby'
  | 'rolling'
  | 'moving'
  | 'action'
  | 'auction'
  | 'debt'
  | 'game_over';

export type GraphicsTier = 'auto' | 'high' | 'balanced' | 'eco';
export type CameraPreset = 'overview' | 'follow' | 'topdown' | 'dice';
export type ConnectionStatus = 'connected' | 'reconnecting' | 'offline' | 'local';
export type RulesPreset = 'classic' | 'turbo' | 'chaos' | 'custom';
export type GameMode = 'local' | 'p2p';
export type BotDifficulty = 'easy' | 'medium' | 'hard';

export interface SpaceDef {
  index: number;
  kind: SpaceKind;
  name: string;
  shortName: string;
  category: string;
  group?: PropertyGroup;
  color: string;
  price: number;
  /** [base, 1-store, 2-store, 3-store, 4-hub, 5-hq] for properties; [1,2,3,4] for payments */
  rent: number[];
  buildCost: number;
  mortgageValue: number;
  taxAmount?: number;
  monogram: string;
}

export interface SpaceState extends SpaceDef {
  ownerId: string | null;
  level: number; // 0..5
  mortgaged: boolean;
}

export interface CardDef {
  id: string;
  deck: 'market_news' | 'bank_statement';
  title: string;
  description: string;
  effect:
    | { type: 'cash'; amount: number }
    | { type: 'move'; target: number; collectPayday?: boolean }
    | { type: 'move_rel'; delta: number }
    | { type: 'nearest'; kind: 'payment' | 'courier'; rentMult: number }
    | { type: 'go_to_audit' }
    | { type: 'waiver' }
    | { type: 'per_upgrade'; storeCost: number; hqCost: number }
    | { type: 'pay_each'; amount: number }
    | { type: 'collect_each'; amount: number };
}

export interface HouseRules {
  preset: RulesPreset;
  maxPlayers: number;
  startingCash: number;
  paydaySalary: number;
  doublePaydayExact: boolean;
  cashbackJackpot: boolean;
  auctionsEnabled: boolean;
  evenBuildRule: boolean;
  taxAuditRent: boolean;
  allowMultipleBuildsPerTurn: boolean;
  auctionStartPercent: number;
  turnTimerSec: 0 | 30 | 60 | 90;
}

export interface PlayerState {
  id: string;
  peerId: string | null;
  name: string;
  accentColor: string;
  tokenShape: TokenShape;
  avatarDataUrl: string | null;
  cash: number;
  position: number;
  inTaxAudit: boolean;
  auditTurns: number;
  waiverCards: number;
  bankrupt: boolean;
  connectionStatus: ConnectionStatus;
  lastRoll: [number, number] | null;
  isHost?: boolean;
  isBot?: boolean;
  botDifficulty?: BotDifficulty;
}

export interface DebtState {
  debtorId: string;
  creditorId: string | null; // null = bank / tax pool
  amount: number;
  reason: string;
  poolToCashback?: boolean;
}

export interface AuctionState {
  spaceIndex: number;
  startingBid: number;
  highestBid: number;
  highestBidderId: string | null;
  endsAt: number;
  passedPlayerIds: string[];
  /** Used in local hotseat bidding or ordering tie-breaks */
  bidCount: number;
  lastBidSeq: number;
}

export interface TradeOffer {
  id: string;
  fromPlayerId: string;
  toPlayerId: string;
  offerCash: number;
  offerSpaces: number[];
  offerWaivers: number;
  requestCash: number;
  requestSpaces: number[];
  requestWaivers: number;
  createdAt: number;
  status: 'pending' | 'accepted' | 'declined' | 'cancelled';
}

export interface LogEntry {
  id: string;
  timestamp: number;
  message: string;
  tone: 'neutral' | 'money' | 'buy' | 'warn' | 'card' | 'trade';
  actorColor?: string;
}

export interface ActiveCardDisplay {
  card: CardDef;
  playerId: string;
  playerName: string;
}

export interface PendingRollState {
  rollId: string;
  playerId: string;
  status: 'committing' | 'revealing';
  commits: Record<string, string>;
  reveals: Record<string, string>;
  expectedPlayerIds: string[];
  startedAt: number;
}

export interface GameState {
  roomId: string;
  mode: GameMode;
  stateVersion: number;
  phase: GamePhase;
  turnOrder: string[];
  activePlayerIndex: number;
  turnNumber: number;
  doublesStreak: number;
  hasRolledThisTurn: boolean;
  canRollAgain: boolean;
  lastDice: [number, number] | null;
  houseRules: HouseRules;
  cashbackPot: number;
  spaces: SpaceState[];
  players: PlayerState[];
  marketNewsDeck: string[];
  bankStatementDeck: string[];
  activeCard: ActiveCardDisplay | null;
  activeAuction: AuctionState | null;
  debt: DebtState | null;
  pendingTrades: TradeOffer[];
  eventLog: LogEntry[];
  pendingRoll: PendingRollState | null;
  winnerId: string | null;
  rngSeed: number;
  turnDeadline: number | null;
  pendingBuySpaceIndex: number | null;
  pendingCasinoPlayerId?: string | null;
  lastCasinoResult?: {
    playerId: string;
    playerName: string;
    chosenNumbers: number[];
    bet: number;
    rolledDie: number;
    won: boolean;
    payout: number;
    netDelta: number;
    timestamp: number;
  } | null;
  buildsThisTurn: number;
  actionSeq: number;
}

export type GameEvent =
  | { type: 'DICE_ROLLED'; die1: number; die2: number; playerId: string; animSeed: number }
  | { type: 'TOKEN_MOVED'; playerId: string; from: number; to: number; path: number[]; instant?: boolean }
  | { type: 'UPGRADE_BUILT'; spaceIndex: number; level: number; color: string }
  | { type: 'UPGRADE_SOLD'; spaceIndex: number; level: number }
  | { type: 'TILE_MORTGAGED'; spaceIndex: number; mortgaged: boolean }
  | { type: 'SPACE_BOUGHT'; spaceIndex: number; playerId: string; color: string }
  | { type: 'CARD_DRAWN'; deck: 'market_news' | 'bank_statement'; title: string }
  | { type: 'PLAYER_AUDITED'; playerId: string }
  | { type: 'PAYDAY_COLLECTED'; playerId: string; amount: number; doubled: boolean }
  | { type: 'CASHBACK_WON'; playerId: string; amount: number }
  | { type: 'TAX_POOLED'; amount: number }
  | { type: 'AUCTION_SPOTLIGHT'; spaceIndex: number }
  | { type: 'PLAYER_BANKRUPT'; playerId: string }
  | { type: 'TRADE_COMPLETED'; fromPlayerId: string; toPlayerId: string }
  | { type: 'TURN_CHANGED'; playerId: string }
  | { type: 'VICTORY'; winnerId: string }
  | { type: 'CASH_CHANGE'; playerId: string; delta: number }
  | { type: 'CASINO_RESOLVED'; playerId: string; rolledDie: number; won: boolean; netDelta: number };

export type GameAction =
  | {
      type: 'JOIN_LOBBY';
      player: {
        id: string;
        peerId: string | null;
        name: string;
        accentColor: string;
        tokenShape: TokenShape;
        avatarDataUrl: string | null;
        isHost?: boolean;
        isBot?: boolean;
        botDifficulty?: BotDifficulty;
        connectionStatus?: ConnectionStatus;
      };
    }
  | {
      type: 'UPDATE_PROFILE';
      playerId: string;
      name?: string;
      accentColor?: string;
      tokenShape?: TokenShape;
      avatarDataUrl?: string | null;
    }
  | { type: 'LEAVE_LOBBY'; playerId: string }
  | { type: 'UPDATE_HOUSE_RULES'; playerId: string; rules: Partial<HouseRules> }
  | { type: 'START_GAME'; playerId: string; seed?: number; now?: number }
  | {
      type: 'ROLL_RESULT';
      playerId: string;
      die1: number;
      die2: number;
      animSeed?: number;
      now?: number;
    }
  | { type: 'DISMISS_CARD'; playerId: string }
  | { type: 'BUY_PROPERTY'; playerId: string; spaceIndex?: number; now?: number }
  | { type: 'DECLINE_PROPERTY'; playerId: string; now?: number }
  | { type: 'PLACE_BID'; playerId: string; amount: number; now?: number }
  | { type: 'PASS_AUCTION'; playerId: string; now?: number }
  | { type: 'RESOLVE_AUCTION'; now?: number }
  | { type: 'BUILD_UPGRADE'; playerId: string; spaceIndex: number }
  | { type: 'SELL_UPGRADE'; playerId: string; spaceIndex: number }
  | { type: 'MORTGAGE_PROPERTY'; playerId: string; spaceIndex: number }
  | { type: 'UNMORTGAGE_PROPERTY'; playerId: string; spaceIndex: number }
  | { type: 'PAY_AUDIT_FINE'; playerId: string; now?: number }
  | { type: 'USE_AUDIT_WAIVER'; playerId: string; now?: number }
  | {
      type: 'PROPOSE_TRADE';
      offer: Omit<TradeOffer, 'id' | 'createdAt' | 'status'>;
      id?: string;
      now?: number;
    }
  | {
      type: 'RESPOND_TRADE';
      playerId: string;
      tradeId: string;
      decision: 'accept' | 'decline' | 'cancel';
      now?: number;
    }
  | { type: 'SETTLE_DEBT'; playerId: string; now?: number }
  | { type: 'DECLARE_BANKRUPTCY'; playerId: string; now?: number }
  | { type: 'END_TURN'; playerId: string; now?: number }
  | { type: 'TURN_TIMEOUT'; now?: number }
  | { type: 'SET_PEER_STATUS'; playerId: string; status: ConnectionStatus; peerId?: string | null }
  | {
      type: 'PLAY_CASINO';
      playerId: string;
      chosenNumbers: number[];
      bet: number;
      rolledDie: number;
      now?: number;
    }
  | { type: 'SKIP_CASINO'; playerId: string };

export interface ReduceResult {
  state: GameState;
  events: GameEvent[];
  error?: string;
}

export interface LocalProfile {
  id: string;
  name: string;
  accentColor: string;
  tokenShape: TokenShape;
  avatarDataUrl: string | null;
}
