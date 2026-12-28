import { describe, expect, it } from 'vitest';
import { buildPlan, locateElapsed, median, type PlanOptions } from '../audio';
import { EXERCISES } from '../patterns';
import type { Exercise } from '../types';

function exerciseById(id: string): Exercise {
  const ex = EXERCISES.find((e) => e.id === id);
  if (!ex) throw new Error(`Missing exercise ${id}`);
  return ex;
}

const base: PlanOptions = {
  mode: 'play',
  bpm: 60,
  countIn: false,
  hearPattern: false,
  clickInGap: false,
};

describe('buildPlan', () => {
  it('times a 4/4 bar at 60 BPM as 4 seconds with clicks on the beats', () => {
    const plan = buildPlan(exerciseById('pulse-quarter'), base);
    expect(plan.totalSec).toBeCloseTo(4);
    expect(plan.sections).toHaveLength(1);
    expect(plan.sections[0]).toMatchObject({ kind: 'play', start: 0, dur: 4 });
    const clicks = plan.cues.filter((c) => c.kind === 'click');
    expect(clicks.map((c) => c.time)).toEqual([0, 1, 2, 3]);
    expect(clicks.map((c) => c.accent)).toEqual([true, false, false, false]);
    expect(plan.expected.map((e) => e.t)).toEqual([0, 1, 2, 3]);
    expect(plan.cues.some((c) => c.kind === 'voice')).toBe(false);
  });

  it('adds a count-in bar and shifts the pattern', () => {
    const plan = buildPlan(exerciseById('pulse-quarter'), { ...base, countIn: true });
    expect(plan.totalSec).toBeCloseTo(8);
    expect(plan.sections.map((s) => s.kind)).toEqual(['countin', 'play']);
    expect(plan.sections[0]).toMatchObject({ start: 0, dur: 4 });
    expect(plan.sections[1]).toMatchObject({ start: 4, dur: 4 });
    expect(plan.expected.map((e) => e.t)).toEqual([4, 5, 6, 7]);
    expect(plan.cues.filter((c) => c.kind === 'click')).toHaveLength(8);
  });

  it('plays the pattern sound when hearPattern is on', () => {
    const plan = buildPlan(exerciseById('pulse-quarter'), { ...base, hearPattern: true });
    const voices = plan.cues.filter((c) => c.kind === 'voice');
    expect(voices.map((v) => v.time)).toEqual([0, 1, 2, 3]);
    expect(voices.every((v) => v.voice === 'snare')).toBe(true);
  });

  it('echo mode adds a gap section with no cue by default', () => {
    const plan = buildPlan(exerciseById('sub-eighths'), { ...base, mode: 'echo', bpm: 120 });
    expect(plan.sections.map((s) => s.kind)).toEqual(['play', 'gap']);
    // 8 eighth notes in 4/4 at 120 BPM = 2 seconds per bar, gap = 2 seconds
    expect(plan.sections[1]).toMatchObject({ start: 2, dur: 2 });
    expect(plan.totalSec).toBeCloseTo(4);
    expect(plan.expected).toHaveLength(8);
    const voices = plan.cues.filter((c) => c.kind === 'voice');
    expect(voices).toHaveLength(8);
    expect(voices.every((v) => v.time < 2)).toBe(true);
    // click cues only in the listen bar
    expect(plan.cues.filter((c) => c.kind === 'click').every((c) => c.time < 2)).toBe(true);
  });

  it('echo mode can keep the click during the gap', () => {
    const noClick = buildPlan(exerciseById('pulse-quarter'), { ...base, mode: 'echo' });
    const withClick = buildPlan(exerciseById('pulse-quarter'), { ...base, mode: 'echo', clickInGap: true });
    expect(withClick.cues.filter((c) => c.kind === 'click')).toHaveLength(8);
    expect(noClick.cues.filter((c) => c.kind === 'click')).toHaveLength(4);
    expect(withClick.cues.filter((c) => c.kind === 'voice')).toHaveLength(4);
  });

  it('tap mode never schedules pattern voices', () => {
    const plan = buildPlan(exerciseById('pulse-quarter'), { ...base, mode: 'tap', hearPattern: true });
    expect(plan.cues.some((c) => c.kind === 'voice')).toBe(false);
    expect(plan.expected).toHaveLength(4);
  });

  it('mic mode schedules clicks and expected notes but no pattern voices', () => {
    const plan = buildPlan(exerciseById('pulse-quarter'), { ...base, mode: 'mic', hearPattern: true });
    expect(plan.cues.filter((c) => c.kind === 'click')).toHaveLength(4);
    expect(plan.cues.some((c) => c.kind === 'voice')).toBe(false);
    expect(plan.expected).toHaveLength(4);
    expect(plan.expected.map((e) => e.t)).toEqual([0, 1, 2, 3]);
  });

  it('computes the median for calibration offsets', () => {
    expect(median([])).toBe(0);
    expect(median([5])).toBe(5);
    expect(median([10, -20, 30])).toBe(10);
    expect(median([40, 10, 30, 20])).toBe(25);
    expect(median([-5, -30, -10, 100])).toBe(-7.5);
  });

  it('handles triplet timing', () => {
    const plan = buildPlan(exerciseById('sub-triplets'), base);
    expect(plan.totalSec).toBeCloseTo(4);
    expect(plan.expected).toHaveLength(12);
    expect(plan.expected[1].t).toBeCloseTo(1 / 3);
    expect(plan.expected[11].t).toBeCloseTo(11 / 3);
  });

  it('uses eighth pulses as beats in odd meters', () => {
    const plan = buildPlan(exerciseById('groove-5-8'), { ...base, bpm: 120 });
    // 5 eighth pulses at 120 BPM = 2.5 seconds
    expect(plan.totalSec).toBeCloseTo(2.5);
    const clicks = plan.cues.filter((c) => c.kind === 'click');
    expect(clicks).toHaveLength(5);
    expect(clicks.filter((c) => c.accent).map((c) => c.step)).toEqual([0, 2]);
  });

  it('spans multiple bars with per-bar durations', () => {
    const plan = buildPlan(exerciseById('groove-fill'), { ...base, bpm: 60, hearPattern: true });
    expect(plan.totalSec).toBeCloseTo(8);
    expect(plan.sections[0].dur).toBeCloseTo(8);
    expect(plan.barDurs).toEqual([4, 4]);
    expect(plan.barRels).toEqual([0, 4]);
    // hats in bar 1 have 8 hits; bar 2 has no hats
    const voiceCues = plan.cues.filter((c) => c.kind === 'voice' && c.voice === 'hat');
    expect(voiceCues).toHaveLength(8);
    expect(voiceCues.every((c) => c.bar === 0)).toBe(true);
  });
});

describe('locateElapsed', () => {
  it('maps elapsed seconds to sections and bar positions', () => {
    const plan = buildPlan(exerciseById('sub-eighths'), { ...base, mode: 'echo', countIn: true, bpm: 120 });
    // countin 2s, play 2s, gap 2s
    expect(locateElapsed(plan, 1)).toEqual({ section: 'countin', bar: -1, progress: 0 });
    const play = locateElapsed(plan, 3)!;
    expect(play.section).toBe('play');
    expect(play.bar).toBe(0);
    expect(play.progress).toBeCloseTo(0.5);
    const gap = locateElapsed(plan, 5)!;
    expect(gap.section).toBe('gap');
    expect(gap.progress).toBeCloseTo(0.5);
    expect(locateElapsed(plan, 6.5)).toBeNull();
  });

  it('maps positions inside multi-bar exercises', () => {
    const plan = buildPlan(exerciseById('groove-fill'), { ...base, bpm: 60 });
    const first = locateElapsed(plan, 2)!;
    expect(first).toMatchObject({ section: 'play', bar: 0, progress: 0.5 });
    const second = locateElapsed(plan, 5)!;
    expect(second).toMatchObject({ section: 'play', bar: 1 });
    expect(second.progress).toBeCloseTo(0.25);
  });
});
