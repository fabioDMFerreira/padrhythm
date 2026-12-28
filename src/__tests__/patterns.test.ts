import { describe, expect, it } from 'vitest';
import { EXERCISES, PATHS, exercisesForPath, kit, pad } from '../patterns';
import { barSteps, flattenBar } from '../types';

describe('rhythm token parser', () => {
  it('parses quarter notes with beat-based steps', () => {
    const bar = pad('xqxqxqxq');
    expect(barSteps(bar)).toBe(16);
    const notes = bar.lines[0].notes;
    expect(notes.map((n) => n.step)).toEqual([0, 4, 8, 12]);
    expect(notes.every((n) => n.durSteps === 4)).toBe(true);
  });

  it('parses rests, accents, sticking and durations', () => {
    const bar = pad('RqlqreLe-sxs-s-s');
    const notes = bar.lines[0].notes;
    expect(notes[0]).toMatchObject({ step: 0, durSteps: 4, accent: true, sticking: 'R' });
    expect(notes[1]).toMatchObject({ step: 4, durSteps: 4, sticking: 'L' });
    expect(notes[1].accent).toBeUndefined();
    // r e = step 8 (eighth), L e = step 10 (accented eighth), rest s at 12, x s at 13
    expect(notes[2]).toMatchObject({ step: 8, durSteps: 2, sticking: 'R' });
    expect(notes[3]).toMatchObject({ step: 10, durSteps: 2, accent: true, sticking: 'L' });
    expect(notes[4]).toMatchObject({ step: 13, durSteps: 1 });
  });

  it('parses triplet grids', () => {
    const bar = pad('xt'.repeat(12), { spb: 3 });
    expect(barSteps(bar)).toBe(12);
    const notes = bar.lines[0].notes;
    expect(notes).toHaveLength(12);
    expect(notes[1]).toMatchObject({ step: 1, durSteps: 1 });
  });

  it('parses odd-meter eighth pulses', () => {
    const bar = kit({ hat: 'xq'.repeat(5), kick: 'xq-q-qxq-q' }, { beats: 5, spb: 1, denom: 8, accents: [0, 2] });
    expect(bar.beatDenominator).toBe(8);
    expect(bar.accentBeats).toEqual([0, 2]);
    const kick = bar.lines.find((l) => l.voice === 'kick')!;
    expect(kick.notes.map((n) => n.step)).toEqual([0, 3]);
  });

  it('parses dotted durations and thirty-seconds', () => {
    const dotted = pad('xExs'.repeat(4));
    const notes = dotted.lines[0].notes;
    expect(notes[0]).toMatchObject({ step: 0, durSteps: 3 });
    expect(notes[1]).toMatchObject({ step: 3, durSteps: 1 });
    expect(notes[2]).toMatchObject({ step: 4, durSteps: 3 });

    const sync = pad('xQxQxq');
    expect(sync.lines[0].notes.map((n) => [n.step, n.durSteps])).toEqual([
      [0, 6],
      [6, 6],
      [12, 4],
    ]);

    const roll = pad('xf'.repeat(16), { beats: 2, spb: 8 });
    expect(roll.lines[0].notes).toHaveLength(16);
    expect(roll.lines[0].notes.every((n) => n.durSteps === 1)).toBe(true);
    expect(roll.lines[0].notes[15].step).toBe(15);
  });

  it('rejects bars whose durations do not fill the bar', () => {
    expect(() => pad('xq', { beats: 4 })).toThrow();
    expect(() => pad('xqxqxq', { beats: 4 })).toThrow();
    expect(() => pad('xexsxs'.repeat(4))).not.toThrow();
  });

  it('rejects durations that do not fit the grid', () => {
    expect(() => pad('xe'.repeat(8), { spb: 3 })).toThrow();
    expect(() => kit({ hat: 'xt' }, { beats: 1 })).toThrow();
  });

  it('rejects sticking on a kit voice', () => {
    expect(() => kit({ snare: 'Rq' })).toThrow();
  });
});

describe('curriculum', () => {
  it('has unique exercise ids and valid paths', () => {
    const ids = new Set(EXERCISES.map((e) => e.id));
    expect(ids.size).toBe(EXERCISES.length);
    for (const ex of EXERCISES) expect(PATHS).toContain(ex.path);
  });

  it('every exercise has valid tempo bounds and bars', () => {
    for (const ex of EXERCISES) {
      expect(ex.bars.length).toBeGreaterThan(0);
      expect(ex.startBpm).toBeLessThan(ex.targetBpm);
      expect(ex.targetBpm).toBeLessThan(ex.maxBpm);
      for (const bar of ex.bars) {
        expect(bar.beats).toBeGreaterThan(0);
        expect(bar.stepsPerBeat).toBeGreaterThan(0);
        for (const line of bar.lines) {
          expect(line.notes.length).toBeGreaterThan(0);
          for (const note of line.notes) {
            expect(note.step).toBeGreaterThanOrEqual(0);
            expect(note.step).toBeLessThan(barSteps(bar));
            expect(note.durSteps).toBeGreaterThan(0);
            expect(note.step + note.durSteps).toBeLessThanOrEqual(barSteps(bar));
          }
        }
        // No two notes on the same step of the same voice
        for (const line of bar.lines) {
          const steps = line.notes.map((n) => n.step);
          expect(new Set(steps).size).toBe(steps.length);
        }
      }
    }
  });

  it('covers every path with at least three exercises', () => {
    for (const path of PATHS) {
      expect(exercisesForPath(path).length).toBeGreaterThanOrEqual(3);
    }
  });

  it('includes the expanded curriculum exercises', () => {
    for (const id of [
      'sub-dotted-eighth-sixteenth',
      'sync-dotted-quarter-eighth',
      'sync-3-3-2',
      'sync-eighth-quarter-eighth',
      'stick-32nd-roll',
      'groove-6-8',
    ]) {
      expect(EXERCISES.some((e) => e.id === id)).toBe(true);
    }
    expect(EXERCISES.length).toBeGreaterThanOrEqual(36);
    const roll = exerciseById('stick-32nd-roll');
    expect(roll.bars[0].beats).toBe(2);
    expect(roll.bars[0].stepsPerBeat).toBe(8);
    expect(roll.bars[0].lines[0].notes).toHaveLength(16);
    const sixEight = exerciseById('groove-6-8');
    expect(sixEight.bars[0]).toMatchObject({ beats: 6, stepsPerBeat: 1, beatDenominator: 8, accentBeats: [0, 3] });
  });

  it('flattens kit voices into merged hits', () => {
    const rock = EXERCISES.find((e) => e.id === 'groove-rock')!;
    const flat = flattenBar(rock.bars[0]);
    const onBeat2 = flat.find((f) => f.step === 4)!;
    expect(onBeat2.voices.sort()).toEqual(['hat', 'snare']);
    expect(flat.filter((f) => f.voices.includes('kick')).map((f) => f.step)).toEqual([0, 8]);
  });

  it('uses sticking on the sticking path', () => {
    for (const ex of exercisesForPath('Sticking')) {
      const notes = ex.bars[0].lines[0].notes;
      expect(notes.some((n) => n.sticking)).toBe(true);
    }
  });

  it('accents only the intended strokes in sticking drills', () => {
    const stickingOf = (id: string): string =>
      exerciseById(id)
        .bars[0].lines[0].notes.map((n) => `${n.sticking}${n.accent ? '!' : ''}`)
        .join(' ');
    // accents on beats 1 and 3: R! L R! L
    expect(stickingOf('stick-accent-quarters')).toBe('R! L R! L');
    // R L R L eighths with the offbeat L accented
    expect(stickingOf('stick-accent-offbeats')).toBe('R L! R L! R L! R L!');
    // R L R L | R L R L ... with only beat starts accented
    const single = stickingOf('stick-single-strokes').split(' ');
    expect(single).toEqual(['R!', 'L', 'R', 'L', 'R!', 'L', 'R', 'L', 'R!', 'L', 'R', 'L', 'R!', 'L', 'R', 'L']);
    // RLRR LRRL RLRR LRRL, first stroke of each group accented
    expect(stickingOf('stick-paradiddle').replace(/ /g, '')).toBe(
      'R!LRRL!RLLR!LRRL!RLL'
    );
    // RRLL RRLL ... with the first stroke of each group accented
    expect(stickingOf('stick-double-strokes').replace(/ /g, '')).toBe(
      'R!RLLR!RLLR!RLLR!RLL'
    );
    // R L R | L R L | R L R | L R L, beat starts accented
    expect(stickingOf('stick-triplet-singles').replace(/ /g, '')).toBe(
      'R!LRL!RLR!LRL!RL'
    );
  });
});

function exerciseById(id: string) {
  const ex = EXERCISES.find((e) => e.id === id);
  if (!ex) throw new Error(`Missing exercise ${id}`);
  return ex;
}
