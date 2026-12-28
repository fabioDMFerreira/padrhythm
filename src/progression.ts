import type { Exercise } from './types';
import { EXERCISES, PATHS, exercisesForPath } from './patterns';
import type { Store } from './storage';

export type Stars = 0 | 1 | 2 | 3;

export interface Tiers {
  target: number;
  mid: number;
  max: number;
}

/**
 * Star tiers for an exercise:
 *   ★   reach the suggested target BPM
 *   ★★  halfway between target and max BPM (+12 by default)
 *   ★★★ reach the exercise's max BPM
 */
export function tiersFor(ex: Exercise): Tiers {
  return {
    target: ex.targetBpm,
    mid: Math.round((ex.targetBpm + ex.maxBpm) / 2),
    max: ex.maxBpm,
  };
}

export function starsFor(ex: Exercise, bestBpm: number | undefined): Stars {
  const best = bestBpm ?? 0;
  const t = tiersFor(ex);
  if (best >= t.max) return 3;
  if (best >= t.mid) return 2;
  if (best >= t.target) return 1;
  return 0;
}

export function starsText(stars: Stars): string {
  return '★'.repeat(stars) + '☆'.repeat(3 - stars);
}

export const PATH_MAX_LEVEL = 5;

export interface PathExerciseProgress {
  ex: Exercise;
  stars: Stars;
  bestBpm: number;
}

export interface PathProgress {
  path: string;
  level: number;
  earned: number;
  total: number;
  passed: number;
  mastered: number;
  count: number;
  exercises: PathExerciseProgress[];
}

export function pathProgress(path: string, store: Store): PathProgress {
  const list = exercisesForPath(path);
  const exercises: PathExerciseProgress[] = list.map((ex) => {
    const bestBpm = store.progress[ex.id]?.bestBpm ?? 0;
    return { ex, stars: starsFor(ex, bestBpm), bestBpm };
  });
  const earned = exercises.reduce((acc, e) => acc + e.stars, 0);
  const total = list.length * 3;
  const passed = exercises.filter((e) => e.stars >= 1).length;
  const mastered = exercises.filter((e) => e.stars >= 3).length;
  const ratio = total > 0 ? earned / total : 0;
  const level = Math.min(PATH_MAX_LEVEL, 1 + Math.floor(ratio * PATH_MAX_LEVEL));
  return { path, level, earned, total, passed, mastered, count: list.length, exercises };
}

export function allPathProgress(store: Store): PathProgress[] {
  return PATHS.map((p) => pathProgress(p, store));
}

/** Titles for global levels 1..10. */
export const LEVEL_TITLES = [
  'First Stroke',
  'Time Keeper',
  'Pocket Builder',
  'Groove Rider',
  'Subdivision Pro',
  'Syncopation Ace',
  'Stick Scholar',
  'Groove Architect',
  'Rhythm Virtuoso',
  'Pad Rhythm Master',
];

/** Cumulative stars needed to REACH global levels 2..10. */
export const LEVEL_THRESHOLDS = [3, 8, 15, 24, 36, 50, 66, 84, 100];

export const MAX_STARS = EXERCISES.length * 3;

export interface OverallProgress {
  level: number;
  title: string;
  stars: number;
  maxStars: number;
  passed: number;
  mastered: number;
  levelFloorStars: number;
  nextLevelStars: number | null;
  nextLevelTitle: string | null;
  toNext: number;
  progressInLevel: number;
}

export function totalStars(store: Store): number {
  return EXERCISES.reduce((acc, ex) => acc + starsFor(ex, store.progress[ex.id]?.bestBpm), 0);
}

export function overallProgress(store: Store): OverallProgress {
  let stars = 0;
  let passed = 0;
  let mastered = 0;
  for (const ex of EXERCISES) {
    const s = starsFor(ex, store.progress[ex.id]?.bestBpm);
    stars += s;
    if (s >= 1) passed++;
    if (s >= 3) mastered++;
  }
  let level = 1;
  for (const threshold of LEVEL_THRESHOLDS) {
    if (stars >= threshold) level++;
  }
  const levelFloorStars = level === 1 ? 0 : LEVEL_THRESHOLDS[level - 2];
  const nextLevelStars = level >= LEVEL_TITLES.length ? null : LEVEL_THRESHOLDS[level - 1];
  const progressInLevel =
    nextLevelStars === null ? 1 : Math.max(0, Math.min(1, (stars - levelFloorStars) / (nextLevelStars - levelFloorStars)));
  return {
    level,
    title: LEVEL_TITLES[level - 1],
    stars,
    maxStars: MAX_STARS,
    passed,
    mastered,
    levelFloorStars,
    nextLevelStars,
    nextLevelTitle: level < LEVEL_TITLES.length ? LEVEL_TITLES[level] : null,
    toNext: nextLevelStars === null ? 0 : Math.max(0, nextLevelStars - stars),
    progressInLevel,
  };
}

/**
 * Suggests where the learner should go next:
 *  - while the current exercise has no star yet: stay on it (return it);
 *  - current passed: the next exercise (in curriculum order, wrapping) without a star;
 *  - everything passed: the next exercise that is not yet at 3 stars;
 *  - everything mastered: null.
 */
export function recommendedNext(store: Store, current?: Exercise): Exercise | null {
  const starsOf = (ex: Exercise): Stars => starsFor(ex, store.progress[ex.id]?.bestBpm);
  if (current && starsOf(current) === 0) return current;

  for (let step = 1; step <= EXERCISES.length; step++) {
    const cand = EXERCISES[(EXERCISES.indexOf(current ?? EXERCISES[0]) + step + EXERCISES.length) % EXERCISES.length];
    if (cand.id === current?.id) continue;
    if (starsOf(cand) === 0) return cand;
  }
  for (let step = 1; step <= EXERCISES.length; step++) {
    const cand = EXERCISES[(EXERCISES.indexOf(current ?? EXERCISES[0]) + step + EXERCISES.length) % EXERCISES.length];
    if (cand.id === current?.id) continue;
    if (starsOf(cand) < 3) return cand;
  }
  if (current && starsOf(current) < 3) return current;
  return null;
}

// ------------------------------ streak helpers ------------------------------

export interface StreakStats {
  streak: number;
  lastDay: string;
}

export function localDayString(date: Date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function dayDiff(from: string, to: string): number {
  const a = new Date(`${from}T00:00:00`);
  const b = new Date(`${to}T00:00:00`);
  return Math.round((b.getTime() - a.getTime()) / 86400000);
}

/** Registers practice for `today`; consecutive calendar days increment the streak. */
export function bumpStreak(stats: StreakStats | undefined, today: string): StreakStats {
  if (!stats || !stats.lastDay) return { streak: 1, lastDay: today };
  if (stats.lastDay === today) return { streak: Math.max(1, stats.streak), lastDay: today };
  if (dayDiff(stats.lastDay, today) === 1) return { streak: stats.streak + 1, lastDay: today };
  return { streak: 1, lastDay: today };
}

/** Streak shown to the user: still alive if practised today or yesterday. */
export function effectiveStreak(stats: StreakStats | undefined, today: string): number {
  if (!stats || !stats.lastDay) return 0;
  if (stats.lastDay === today) return stats.streak;
  if (dayDiff(stats.lastDay, today) === 1) return stats.streak;
  return 0;
}
