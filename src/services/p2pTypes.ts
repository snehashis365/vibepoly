import type { ActionEnvelope, GameAction, GameState, LocalProfile, RollProof } from '../game/types';

export type JsonSafe =
  | null
  | boolean
  | number
  | string
  | JsonSafe[]
  | { [key: string]: JsonSafe };

export type { ActionEnvelope, GameAction, GameState, LocalProfile, RollProof };
