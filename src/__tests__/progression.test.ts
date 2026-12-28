import { describe, expect, it } from 'vitest';
import {
  LEVEL_THRESHOLDS,
  MAX_STARS,
  allPathProgress,
  buildActivity,
  bumpStreak,
  effectiveStreak,
  formatDuration,
  overallProgress,
  pathProgress,
  recommendedNext,
  starsFor,
  starsText,
  tiersFor,
  totalStars,
  type Stars,
} from '../progression';
import { EXERCISES, exercisesForPath } from '../patterns';
import { DEFAULT_SETTINGS, type Store } from '../storage';

function emptyStore(): Store {
  return { settings: { ...DEFAULT_SETTINGS }, progress: {} };
}

/** Builds a store where the first `stars` stars are earned across exercises in order. */
function storeWithStars(stars: number): Store {
  const store = emptyStore();
  let remaining = stars;
  for (const ex of EXERCISES) {
    if (remaining <= 0) break;
    const got = Math.min(3, remaining) as Stars;
    const t = tiersFor(ex);
    const best = got === 3 ? t.max : got === 2 ? t.mid : t.target;
    store.progress[ex.id] = { bestBpm: best, clean: 1 };
    remaining -= got;
  }
  return store;
}

describe('stars', () => {
  it('uses target, midpoint and max as the three tiers', () => {
    const ex = EXERCISES.find((e) => e.id === 'pulse-quarter')!;
    expect(tiersFor(ex)).toEqual({ target: 100, mid: 112, max: 124 });
    expect(starsFor(ex, undefined)).toBe(0);
    expect(starsFor(ex, 0)).toBe(0);
    expect(starsFor(ex, 99)).toBe(0);
    expect(starsFor(ex, 100)).toBe(1);
    expect(starsFor(ex, 111)).toBe(1);
    expect(starsFor(ex, 112)).toBe(2);
    expect(starsFor(ex, 123)).toBe(2);
    expect(starsFor(ex, 124)).toBe(3);
    expect(starsFor(ex, 999)).toBe(3);
  });

  it('formats star strings', () => {
    expect(starsText(0)).toBe('☆☆☆');
    expect(starsText(1)).toBe('★☆☆');
    expect(starsText(2)).toBe('★★☆');
    expect(starsText(3)).toBe('★★★');
  });
});

describe('path progression', () => {
  it('starts every path at level 1 with no stars', () => {
    for (const pp of allPathProgress(emptyStore())) {
      expect(pp.level).toBe(1);
      expect(pp.earned).toBe(0);
      expect(pp.passed).toBe(0);
      expect(pp.total).toBe(pp.count * 3);
    }
  });

  it('levels up as the share of earned stars grows', () => {
    const pulse = exercisesForPath('Pulse');
    expect(pulse).toHaveLength(4); // 12 stars max
    const ex = pulse[0];
    const t = tiersFor(ex);

    const s3 = emptyStore();
    s3.progress[ex.id] = { bestBpm: t.max, clean: 1 }; // 3/12 = 25%
    const pp3 = pathProgress('Pulse', s3);
    expect(pp3.earned).toBe(3);
    expect(pp3.passed).toBe(1);
    expect(pp3.mastered).toBe(1);
    expect(pp3.level).toBe(2);

    const s5 = emptyStore();
    s5.progress[pulse[0].id] = { bestBpm: tiersFor(pulse[0]).max, clean: 1 };
    s5.progress[pulse[1].id] = { bestBpm: tiersFor(pulse[1]).mid, clean: 1 };
    expect(pathProgress('Pulse', s5).earned).toBe(5);
    expect(pathProgress('Pulse', s5).level).toBe(3);

    const full = emptyStore();
    for (const item of pulse) full.progress[item.id] = { bestBpm: tiersFor(item).max, clean: 1 };
    const ppFull = pathProgress('Pulse', full);
    expect(ppFull.earned).toBe(12);
    expect(ppFull.level).toBe(5);
    expect(ppFull.exercises.every((e) => e.stars === 3)).toBe(true);
  });
});

describe('overall level', () => {
  it('maps total stars through the level thresholds', () => {
    expect(MAX_STARS).toBe(EXERCISES.length * 3);
    expect(LEVEL_THRESHOLDS).toHaveLength(9);

    const zero = overallProgress(emptyStore());
    expect(zero.level).toBe(1);
    expect(zero.title).toBe('First Stroke');
    expect(zero.nextLevelStars).toBe(3);
    expect(zero.toNext).toBe(3);
    expect(zero.progressInLevel).toBe(0);
    expect(zero.maxStars).toBe(MAX_STARS);

    const three = overallProgress(storeWithStars(3));
    expect(totalStars(storeWithStars(3))).toBe(3);
    expect(three.level).toBe(2);
    expect(three.title).toBe('Time Keeper');
    expect(three.passed).toBe(1);
    expect(three.nextLevelStars).toBe(8);
    expect(three.toNext).toBe(5);
    expect(three.progressInLevel).toBe(0);

    const five = overallProgress(storeWithStars(5));
    expect(five.level).toBe(2);
    expect(five.progressInLevel).toBeCloseTo(2 / 5);
    expect(five.mastered).toBe(1);

    for (let i = 0; i < LEVEL_THRESHOLDS.length; i++) {
      const ov = overallProgress(storeWithStars(LEVEL_THRESHOLDS[i]));
      expect(ov.level).toBe(i + 2);
    }

    const max = overallProgress(storeWithStars(MAX_STARS));
    expect(max.level).toBe(10);
    expect(max.title).toBe('Pad Rhythm Master');
    expect(max.nextLevelStars).toBeNull();
    expect(max.toNext).toBe(0);
    expect(max.progressInLevel).toBe(1);
    expect(max.mastered).toBe(EXERCISES.length);
  });
});

describe('recommendedNext', () => {
  it('stays on the current exercise until it earns a star', () => {
    const store = emptyStore();
    expect(recommendedNext(store, EXERCISES[0])?.id).toBe(EXERCISES[0].id);
  });

  it('moves to the next unpassed exercise once the current one is passed', () => {
    const store = emptyStore();
    const t = tiersFor(EXERCISES[0]);
    store.progress[EXERCISES[0].id] = { bestBpm: t.target, clean: 1 };
    expect(recommendedNext(store, EXERCISES[0])?.id).toBe(EXERCISES[1].id);
  });

  it('skips already-passed exercises and finds the frontier', () => {
    const store = emptyStore();
    store.progress[EXERCISES[0].id] = { bestBpm: tiersFor(EXERCISES[0]).target, clean: 1 };
    store.progress[EXERCISES[1].id] = { bestBpm: tiersFor(EXERCISES[1]).target, clean: 1 };
    expect(recommendedNext(store, EXERCISES[0])?.id).toBe(EXERCISES[2].id);
  });

  it('suggests boosting stars once every exercise is passed', () => {
    const store = emptyStore();
    for (const ex of EXERCISES) store.progress[ex.id] = { bestBpm: tiersFor(ex).target, clean: 1 };
    // Everything has one star; EXERCISES[3] gets a second star; next up should be EXERCISES[1]
    store.progress[EXERCISES[3].id] = { bestBpm: tiersFor(EXERCISES[3]).mid, clean: 1 };
    expect(recommendedNext(store, EXERCISES[0])?.id).toBe(EXERCISES[1].id);
  });

  it('returns null when everything is mastered', () => {
    const store = storeWithStars(MAX_STARS);
    expect(recommendedNext(store, EXERCISES[0])).toBeNull();
  });
});

describe('streak', () => {
  it('bumps on consecutive days and resets after a gap', () => {
    expect(bumpStreak(undefined, '2026-12-28')).toEqual({ streak: 1, lastDay: '2026-12-28' });
    expect(bumpStreak({ streak: 1, lastDay: '2026-12-28' }, '2026-12-28')).toEqual({ streak: 1, lastDay: '2026-12-28' });
    expect(bumpStreak({ streak: 1, lastDay: '2026-12-28' }, '2026-12-29')).toEqual({ streak: 2, lastDay: '2026-12-29' });
    expect(bumpStreak({ streak: 4, lastDay: '2026-12-28' }, '2026-12-31')).toEqual({ streak: 1, lastDay: '2026-12-31' });
  });

  it('keeps the streak alive through yesterday but not older', () => {
    expect(effectiveStreak(undefined, '2026-12-29')).toBe(0);
    expect(effectiveStreak({ streak: 3, lastDay: '2026-12-29' }, '2026-12-29')).toBe(3);
    expect(effectiveStreak({ streak: 3, lastDay: '2026-12-28' }, '2026-12-29')).toBe(3);
    expect(effectiveStreak({ streak: 3, lastDay: '2026-12-27' }, '2026-12-29')).toBe(0);
  });
});

describe('practice activity', () => {
  it('builds the last 14 days ending today with weekday letters and scaled bars', () => {
    const daily = {
      '2026-12-28': { seconds: 300, clean: 2 },
      '2026-12-27': { seconds: 90, clean: 1 },
      '2026-12-20': { seconds: 600, clean: 3 },
    };
    const act = buildActivity(daily, '2026-12-28');
    expect(act.days).toHaveLength(14);
    expect(act.days[0].day).toBe('2026-12-15');
    expect(act.days[13].day).toBe('2026-12-28');
    expect(act.days[13]).toMatchObject({ isToday: true, weekday: 'M', seconds: 300, clean: 2 });
    expect(act.days[12]).toMatchObject({ isToday: false, weekday: 'S', seconds: 90 });
    expect(act.days.filter((d) => d.isToday)).toHaveLength(1);
    expect(act.weekSeconds).toBe(390); // Dec 22..28
    expect(act.totalSeconds).toBe(990);
    expect(act.maxSeconds).toBe(600);
    expect(act.days[13].heightPct).toBe(50);
    expect(act.days[12].heightPct).toBe(15);
    expect(act.days[0].heightPct).toBe(3); // empty day stub
  });

  it('handles missing history and scales against a 60-second floor', () => {
    const act = buildActivity(undefined, '2026-12-28');
    expect(act.maxSeconds).toBe(60);
    expect(act.weekSeconds).toBe(0);
    expect(act.totalSeconds).toBe(0);
    expect(act.days.every((d) => d.seconds === 0 && d.heightPct === 3)).toBe(true);

    const small = buildActivity({ '2026-12-28': { seconds: 20, clean: 1 } }, '2026-12-28');
    expect(small.maxSeconds).toBe(60);
    expect(small.days[13].heightPct).toBe(33);
    expect(small.totalSeconds).toBe(20);
  });

  it('formats durations for the chart labels', () => {
    expect(formatDuration(0)).toBe('0s');
    expect(formatDuration(42)).toBe('42s');
    expect(formatDuration(60)).toBe('1m');
    expect(formatDuration(185)).toBe('3m');
    expect(formatDuration(3600)).toBe('1h 0m');
    expect(formatDuration(4320)).toBe('1h 12m');
  });
});
