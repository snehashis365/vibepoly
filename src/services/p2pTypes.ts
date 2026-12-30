import type { GameAction, GameState, LocalProfile } from '../game/types';

export type JsonSafe =
  | null
  | boolean
  | number
  | string
  | JsonSafe[]
  | { [key: string]: JsonSafe };

export type { GameAction, GameState, LocalProfile };
