import { MAX_SONG_SECONDS as MAX_SONG, MIN_SONG_SECONDS as MIN_SONG } from '../shared/limits.js';

export const TITLE = 'STROBE';
export const LANES = 4;
/** mody 5 i 6 linii: więcej torów mają tylko kafle */
export const MAX_LANES = 6;
/** domyślne klawisze dla 5 i 6 torów (gracz może je zmienić w ustawieniach) */
export const LANE_KEYS: Record<number, string[]> = {
  5: ['KeyD', 'KeyF', 'Space', 'KeyJ', 'KeyK'],
  6: ['KeyS', 'KeyD', 'KeyF', 'KeyJ', 'KeyK', 'KeyL'],
};

/** Wspólne limity z serwerem (Worker / plugin dev): 15 s – 6 min. */
export const MAX_SONG_SECONDS = MAX_SONG;
export const MIN_SONG_SECONDS = MIN_SONG;

export const DIFFICULTIES = ['EASY', 'NORMAL', 'HARD', 'INSANE', 'DEMON', 'PSYCHO'] as const;
export type Difficulty = 0 | 1 | 2 | 3 | 4 | 5;

/** Judgement windows in seconds (absolute timing error). */
export const WINDOWS = { perfect: 0.065, great: 0.125, good: 0.185, miss: 0.22 };

export const JUDGE_WEIGHT = { perfect: 1, great: 0.75, good: 0.4, miss: 0 } as const;
export const JUDGE_SCORE = { perfect: 1000, great: 750, good: 400, miss: 0 } as const;

export const COLORS = {
  bg: 0x050507,
  ink: 0xe9e9ee,
  dim: 0x6b6b78,
};
