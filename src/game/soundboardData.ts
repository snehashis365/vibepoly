export type SoundboardCategory = 'faaaah' | 'meme';

export type EventSoundSlot = 'penalty' | 'lightRent' | 'heavyRent' | 'bankrupt';

export type MatchEventSounds = Record<EventSoundSlot, string>;

export interface SoundboardClip {
  id: string;
  label: string;
  shortLabel: string;
  category: SoundboardCategory;
  file: string;
  emoji: string;
}

export const SOUNDBOARD_COOLDOWN_MS = 3000;

export const SOUNDBOARD_CLIPS: readonly SoundboardClip[] = [
  // Faaaah variants
  {
    id: 'faaaah-original',
    label: 'Faaaah (Original)',
    shortLabel: 'Faaaah',
    category: 'faaaah',
    file: '/sounds/faaaah-original.mp3',
    emoji: '😱',
  },
  {
    id: 'faaaah-bass',
    label: 'Faaaah (Bass Boosted)',
    shortLabel: 'Bass Faaaah',
    category: 'faaaah',
    file: '/sounds/faaaah-bass.mp3',
    emoji: '🔊',
  },
  {
    id: 'faaaah-reverb',
    label: 'Faaaah (Slowed Reverb)',
    shortLabel: 'Slow Faaaah',
    category: 'faaaah',
    file: '/sounds/faaaah-reverb.mp3',
    emoji: '🌊',
  },
  {
    id: 'faaaah-high',
    label: 'Faaaah (High Pitch)',
    shortLabel: 'High Faaaah',
    category: 'faaaah',
    file: '/sounds/faaaah-high.mp3',
    emoji: '⚡',
  },
  // Trending & iconic meme clips
  {
    id: 'win-shutdown',
    label: 'Windows Shutdown',
    shortLabel: 'Win Shutdown',
    category: 'meme',
    file: '/sounds/win-shutdown.mp3',
    emoji: '💻',
  },
  {
    id: 'metal-pipe',
    label: 'Metal Pipe Falling',
    shortLabel: 'Metal Pipe',
    category: 'meme',
    file: '/sounds/metal-pipe.mp3',
    emoji: '🔧',
  },
  {
    id: 'emotional-damage',
    label: 'Emotional Damage',
    shortLabel: 'Emotional Dmg',
    category: 'meme',
    file: '/sounds/emotional-damage.mp3',
    emoji: '💔',
  },
  {
    id: 'bruh',
    label: 'Bruh',
    shortLabel: 'Bruh',
    category: 'meme',
    file: '/sounds/bruh.mp3',
    emoji: '🗿',
  },
  {
    id: 'air-horn',
    label: 'MLG Air Horn',
    shortLabel: 'Air Horn',
    category: 'meme',
    file: '/sounds/air-horn.mp3',
    emoji: '📢',
  },
  {
    id: 'win-error',
    label: 'Windows Error',
    shortLabel: 'Win Error',
    category: 'meme',
    file: '/sounds/win-error.mp3',
    emoji: '⚠️',
  },
  {
    id: 'vine-boom',
    label: 'Vine Boom',
    shortLabel: 'Vine Boom',
    category: 'meme',
    file: '/sounds/vine-boom.mp3',
    emoji: '💥',
  },
  {
    id: 'skeleton-shield',
    label: 'Skeleton Shield',
    shortLabel: 'Skeleton',
    category: 'meme',
    file: '/sounds/skeleton-shield.mp3',
    emoji: '💀',
  },
  {
    id: 'steam-achievement',
    label: 'Steam Achievement',
    shortLabel: 'Achievement',
    category: 'meme',
    file: '/sounds/steam-achievement.mp3',
    emoji: '🏆',
  },
  {
    id: 'maa-ka-bhosda-aag',
    label: 'Maa Ka Bhosda Aag',
    shortLabel: 'MKB Aag',
    category: 'meme',
    file: '/sounds/maa-ka-bhosda-aag.mp3',
    emoji: '🔥',
  },
  {
    id: 'taco-bell',
    label: 'Taco Bell Bong',
    shortLabel: 'Taco Bell',
    category: 'meme',
    file: '/sounds/taco-bell.mp3',
    emoji: '🔔',
  },
  {
    id: 'gta-wasted',
    label: 'GTA Wasted',
    shortLabel: 'GTA Wasted',
    category: 'meme',
    file: '/sounds/gta-wasted.mp3',
    emoji: '🪦',
  },
  {
    id: 'huh-cat',
    label: 'Huh? Cat',
    shortLabel: 'Huh Cat',
    category: 'meme',
    file: '/sounds/huh-cat.mp3',
    emoji: '🐱',
  },
  {
    id: 'among-us',
    label: 'Among Us Role Reveal',
    shortLabel: 'Among Us',
    category: 'meme',
    file: '/sounds/among-us.mp3',
    emoji: '📮',
  },
  {
    id: 'rizz',
    label: 'Rizz',
    shortLabel: 'Rizz',
    category: 'meme',
    file: '/sounds/rizz.mp3',
    emoji: '😎',
  },
  {
    id: 'boo-womp',
    label: 'SpongeBob Boo-Womp',
    shortLabel: 'Boo-Womp',
    category: 'meme',
    file: '/sounds/boo-womp.mp3',
    emoji: '🎺',
  },
] as const;

export const DEFAULT_MATCH_EVENT_SOUNDS: MatchEventSounds = {
  penalty: 'faaaah-original',
  lightRent: 'vine-boom',
  heavyRent: 'faaaah-original',
  bankrupt: 'win-shutdown',
};

const CLIP_MAP = new Map<string, SoundboardClip>(SOUNDBOARD_CLIPS.map((c) => [c.id, c]));

export function getSoundboardClip(id: string): SoundboardClip | undefined {
  return CLIP_MAP.get(id);
}

export function isValidSoundboardClipId(id: string): boolean {
  return CLIP_MAP.has(id);
}
