import type { Bar, Exercise, Note, Sticking, Voice, VoiceLine } from './types';

/**
 * Tiny rhythm DSL used to author the exercises.
 *
 * A bar is written as a flat sequence of two-character tokens: <glyph><duration>
 *   glyph:    x = note, X = accented note, r/l = note with sticking, R/L = accented note with sticking, - = rest
 *   duration: w = whole, h = half, H = dotted half, q = quarter, Q = dotted quarter,
 *             e = eighth, E = dotted eighth, s = sixteenth, S = dotted sixteenth,
 *             t = triplet eighth, f = thirty-second
 * Whitespace is ignored, so bars can be packed as "xqxqxqxq" or "xe-e xe-e ...".
 *
 * A duration counts in beats: q = 1 beat, e = 0.5, s = 0.25, t = 1/3, f = 0.125.
 * In odd meters (spb = 1, denominator 8) one "beat" is the eighth-note pulse, so "xq" is one eighth note.
 */

const DUR_BEATS: Record<string, number> = {
  w: 4,
  h: 2,
  H: 3,
  q: 1,
  Q: 1.5,
  e: 0.5,
  E: 0.75,
  s: 0.25,
  S: 0.375,
  t: 1 / 3,
  f: 0.125,
};
const TOKEN = /([xXrRlL-])([whqestfQEHS])/g;
const EPS = 1e-6;

export interface BarSpec {
  beats?: number;
  spb?: number;
  denom?: 4 | 8;
  accents?: number[];
}

interface ParseOpts {
  beats: number;
  spb: number;
  voice: Voice;
  allowSticking?: boolean;
}

function parseTokens(tokens: string, opts: ParseOpts): VoiceLine {
  const clean = tokens.replace(/\s+/g, '');
  const notes: Note[] = [];
  let cursor = 0;
  let stepCursor = 0;
  let match: RegExpExecArray | null;
  TOKEN.lastIndex = 0;

  while ((match = TOKEN.exec(clean)) !== null) {
    if (match.index !== cursor) {
      throw new Error(`Invalid token syntax in "${clean}" at char ${cursor}`);
    }
    cursor = TOKEN.lastIndex;
    const glyph = match[1];
    const durCode = match[2];
    const durBeats = DUR_BEATS[durCode];
    const durStepsRaw = durBeats * opts.spb;
    const durSteps = Math.round(durStepsRaw);
    if (Math.abs(durStepsRaw - durSteps) > EPS) {
      throw new Error(`Duration "${durCode}" does not fit a grid of ${opts.spb} steps/beat in "${clean}"`);
    }
    if (glyph !== '-') {
      const hasSticking = glyph === 'r' || glyph === 'R' || glyph === 'l' || glyph === 'L';
      if (hasSticking && !opts.allowSticking) {
        throw new Error(`Sticking glyph "${glyph}" is not allowed on voice "${opts.voice}"`);
      }
      const note: Note = { step: stepCursor, durSteps };
      if (glyph === 'X' || glyph === 'R' || glyph === 'L') note.accent = true;
      if (glyph === 'r' || glyph === 'R') note.sticking = 'R' as Sticking;
      if (glyph === 'l' || glyph === 'L') note.sticking = 'L' as Sticking;
      notes.push(note);
    }
    stepCursor += durSteps;
  }

  if (cursor !== clean.length) {
    throw new Error(`Could not parse remainder of "${clean}" at char ${cursor}`);
  }
  const expected = opts.beats * opts.spb;
  if (stepCursor !== expected) {
    throw new Error(`Bar "${clean}" spans ${stepCursor} steps but ${opts.beats} beats × ${opts.spb} = ${expected}`);
  }
  return { voice: opts.voice, notes };
}

/** Builds a single-voice practice-pad bar (snare line, sticking + accents allowed). */
export function pad(tokens: string, spec: BarSpec = {}): Bar {
  const beats = spec.beats ?? 4;
  const spb = spec.spb ?? 4;
  return {
    beats,
    stepsPerBeat: spb,
    beatDenominator: spec.denom ?? 4,
    lines: [parseTokens(tokens, { beats, spb, voice: 'snare', allowSticking: true })],
    accentBeats: spec.accents,
  };
}

const KIT_VOICES: Voice[] = ['hat', 'snare', 'tom', 'kick'];

/** Builds a multi-voice drum-kit bar. Each voice is a token string spanning the same bar. */
export function kit(lines: Partial<Record<Voice, string>>, spec: BarSpec = {}): Bar {
  const beats = spec.beats ?? 4;
  const spb = spec.spb ?? 4;
  const out: VoiceLine[] = [];
  for (const voice of KIT_VOICES) {
    const tokens = lines[voice];
    if (tokens !== undefined) out.push(parseTokens(tokens, { beats, spb, voice }));
  }
  if (out.length === 0) throw new Error('kit() needs at least one voice');
  return {
    beats,
    stepsPerBeat: spb,
    beatDenominator: spec.denom ?? 4,
    lines: out,
    accentBeats: spec.accents,
  };
}

export interface ExerciseSpec {
  id: string;
  path: string;
  title: string;
  description: string;
  mode: 'pad' | 'kit';
  bars: Bar[];
  startBpm: number;
  targetBpm: number;
  maxBpm?: number;
}

function makeEx(spec: ExerciseSpec): Exercise {
  return { ...spec, maxBpm: spec.maxBpm ?? spec.targetBpm + 24 };
}

/** Token helper for odd meters: one pulse per entry, hits at the given pulse indices. */
function pulses(total: number, hitIndices: number[]): string {
  const out: string[] = [];
  for (let i = 0; i < total; i++) out.push(hitIndices.includes(i) ? 'xq' : '-q');
  return out.join('');
}

const rep = (token: string, times: number): string => token.repeat(times);

// ---------------------------------------------------------------------------
// Curriculum
// ---------------------------------------------------------------------------

const PAD_BARS = (tokens: string, spec?: BarSpec): Bar[] => [pad(tokens, spec)];

export const PATHS = ['Pulse', 'Subdivision', 'Syncopation', 'Sticking', 'Grooves'] as const;

export const EXERCISES: Exercise[] = [
  // ------------------------------ Pulse ------------------------------
  makeEx({
    id: 'pulse-quarter',
    path: 'Pulse',
    title: 'Quarter pulse',
    description: 'Steady quarter notes on the pad. Count 1 2 3 4 out loud while you play.',
    mode: 'pad',
    bars: PAD_BARS(rep('xq', 4)),
    startBpm: 60,
    targetBpm: 100,
  }),
  makeEx({
    id: 'pulse-half',
    path: 'Pulse',
    title: 'Half notes',
    description: 'Two long notes per bar. Let each stroke ring while you count 1-2, 3-4.',
    mode: 'pad',
    bars: PAD_BARS(rep('xh', 2)),
    startBpm: 55,
    targetBpm: 90,
  }),
  makeEx({
    id: 'pulse-quarter-half',
    path: 'Pulse',
    title: 'Quarters into a half',
    description: 'Two quarter notes, then one half note. Feel the third beat pass without a stroke.',
    mode: 'pad',
    bars: PAD_BARS('xqxqxh'),
    startBpm: 60,
    targetBpm: 96,
  }),
  makeEx({
    id: 'pulse-3-4',
    path: 'Pulse',
    title: '3/4 pulse',
    description: 'Three quarter notes per bar. Count 1 2 3.',
    mode: 'pad',
    bars: PAD_BARS(rep('xq', 3), { beats: 3 }),
    startBpm: 60,
    targetBpm: 100,
  }),

  // --------------------------- Subdivision ---------------------------
  makeEx({
    id: 'sub-eighths',
    path: 'Subdivision',
    title: 'Eighth pulse',
    description: 'Eight even strokes per bar. Count 1 & 2 & 3 & 4 &.',
    mode: 'pad',
    bars: PAD_BARS(rep('xe', 8)),
    startBpm: 60,
    targetBpm: 110,
  }),
  makeEx({
    id: 'sub-eighths-rest',
    path: 'Subdivision',
    title: 'Eighth + rest',
    description: 'Play on the beat, leave the "&" empty. Keep the click going in your head.',
    mode: 'pad',
    bars: PAD_BARS(rep('xe-e', 4)),
    startBpm: 60,
    targetBpm: 110,
  }),
  makeEx({
    id: 'sub-sixteenths',
    path: 'Subdivision',
    title: 'Sixteenth pulse',
    description: 'Sixteen even strokes per bar. Count 1 e & a, 2 e & a…',
    mode: 'pad',
    bars: PAD_BARS(rep('xs', 16)),
    startBpm: 50,
    targetBpm: 95,
  }),
  makeEx({
    id: 'sub-eighth-two-sixteenths',
    path: 'Subdivision',
    title: 'Eighth + two sixteenths',
    description: 'Long-short-short inside every beat: 1, & a, 2, & a…',
    mode: 'pad',
    bars: PAD_BARS(rep('xexsxs', 4)),
    startBpm: 50,
    targetBpm: 95,
  }),
  makeEx({
    id: 'sub-two-sixteenths-eighth',
    path: 'Subdivision',
    title: 'Two sixteenths + eighth',
    description: 'Short-short-long inside every beat: 1 e &, 2 e &…',
    mode: 'pad',
    bars: PAD_BARS(rep('xsxsxe', 4)),
    startBpm: 50,
    targetBpm: 95,
  }),
  makeEx({
    id: 'sub-triplets',
    path: 'Subdivision',
    title: 'Triplet pulse',
    description: 'Three even strokes per beat. Count 1-trip-let, 2-trip-let…',
    mode: 'pad',
    bars: PAD_BARS(rep('xt', 12), { spb: 3 }),
    startBpm: 45,
    targetBpm: 80,
  }),
  makeEx({
    id: 'sub-triplets-rest',
    path: 'Subdivision',
    title: 'Triplet pair + rest',
    description: 'Two triplet eighths, then a triplet rest. Count 1-trip-(let).',
    mode: 'pad',
    bars: PAD_BARS(rep('xtxt-t', 4), { spb: 3 }),
    startBpm: 45,
    targetBpm: 80,
  }),
  makeEx({
    id: 'sub-dotted-eighth-sixteenth',
    path: 'Subdivision',
    title: 'Dotted eighth + sixteenth',
    description: 'Long-short inside every beat: "1---a, 2---a…". The dot adds half the note value.',
    mode: 'pad',
    bars: PAD_BARS(rep('xExs', 4)),
    startBpm: 45,
    targetBpm: 85,
  }),

  // --------------------------- Syncopation ---------------------------
  makeEx({
    id: 'sync-offbeat-eighths',
    path: 'Syncopation',
    title: 'Offbeat eighths',
    description: 'Rest on the beat, play on the "&". The click stays steady while you push against it.',
    mode: 'pad',
    bars: PAD_BARS(rep('-exe', 4)),
    startBpm: 60,
    targetBpm: 105,
  }),
  makeEx({
    id: 'sync-and-a-sixteenths',
    path: 'Syncopation',
    title: '"and-a" sixteenths',
    description: 'Rest on "1 e", play two sixteenths on the "& a" of every beat.',
    mode: 'pad',
    bars: PAD_BARS(rep('-s-sxsxs', 4)),
    startBpm: 45,
    targetBpm: 85,
  }),
  makeEx({
    id: 'sync-eighth-skip-sixteenth',
    path: 'Syncopation',
    title: 'Eighth, skip, sixteenth',
    description: 'Eighth note, skip the "&", catch the "a". x . . x on every beat.',
    mode: 'pad',
    bars: PAD_BARS(rep('xe-sxs', 4)),
    startBpm: 50,
    targetBpm: 95,
  }),
  makeEx({
    id: 'sync-backbeat',
    path: 'Syncopation',
    title: 'Hits on 2 and 4',
    description: 'Rest on 1 and 3; play a quarter on 2 and 4. Feel the silence on the downbeats.',
    mode: 'pad',
    bars: PAD_BARS('-qxq-qxq'),
    startBpm: 60,
    targetBpm: 110,
  }),
  makeEx({
    id: 'sync-push',
    path: 'Syncopation',
    title: 'Push on the offbeats',
    description: 'Quarter on 1, offbeat eighths through beats 2 and 3, quarter on 4.',
    mode: 'pad',
    bars: PAD_BARS(['xq', '-exe', '-exe', 'xq'].join('')),
    startBpm: 50,
    targetBpm: 95,
  }),
  makeEx({
    id: 'sync-dotted-quarter-eighth',
    path: 'Syncopation',
    title: 'Dotted quarter + eighth',
    description: 'Dotted quarter on 1, eighth on the "and" of 2 — then the same push across beats 3 and 4.',
    mode: 'pad',
    bars: PAD_BARS(['xQ', 'xe', 'xQ', 'xe'].join('')),
    startBpm: 50,
    targetBpm: 95,
  }),
  makeEx({
    id: 'sync-3-3-2',
    path: 'Syncopation',
    title: '3 + 3 + 2 (dotted quarters)',
    description: 'Three dotted quarters and a quarter: 3 + 3 + 2 eighths across the bar. Count 1-2-3, 4-5-6, 7-8.',
    mode: 'pad',
    bars: PAD_BARS('xQxQxq'),
    startBpm: 50,
    targetBpm: 95,
  }),
  makeEx({
    id: 'sync-eighth-quarter-eighth',
    path: 'Syncopation',
    title: 'Eighth–quarter–eighth push',
    description: 'Eighth, quarter, eighth, eighth, quarter, eighth — the 3+3+2 feel written with different note values.',
    mode: 'pad',
    bars: PAD_BARS(['xe', 'xq', 'xe', 'xe', 'xq', 'xe'].join('')),
    startBpm: 50,
    targetBpm: 95,
  }),

  // ----------------------------- Sticking -----------------------------
  makeEx({
    id: 'stick-accent-quarters',
    path: 'Sticking',
    title: 'Accent quarters',
    description: 'Alternate R L R L; accent the quarters on 1 and 3.',
    mode: 'pad',
    bars: PAD_BARS('RqlqRqlq'),
    startBpm: 55,
    targetBpm: 100,
  }),
  makeEx({
    id: 'stick-accent-offbeats',
    path: 'Sticking',
    title: 'Accent the offbeats',
    description: 'Eighth-note R L sticking; accent every offbeat ("&").',
    mode: 'pad',
    bars: PAD_BARS(rep('reLe', 4)),
    startBpm: 50,
    targetBpm: 95,
  }),
  makeEx({
    id: 'stick-single-strokes',
    path: 'Sticking',
    title: 'Single strokes',
    description: 'Continuous sixteenths alternating R L; accent the first stroke of each beat.',
    mode: 'pad',
    bars: PAD_BARS(rep('Rslsrsls', 4)),
    startBpm: 45,
    targetBpm: 85,
  }),
  makeEx({
    id: 'stick-paradiddle',
    path: 'Sticking',
    title: 'Paradiddles',
    description: 'RLRR LRRL — accent the first stroke of every group of four.',
    mode: 'pad',
    bars: PAD_BARS(rep('RslsrsrsLsrslsls', 2)),
    startBpm: 45,
    targetBpm: 80,
  }),
  makeEx({
    id: 'stick-double-strokes',
    path: 'Sticking',
    title: 'Double strokes',
    description: 'RRLL RRLL — accent the first R of each group of four.',
    mode: 'pad',
    bars: PAD_BARS(rep('Rsrslsls', 4)),
    startBpm: 45,
    targetBpm: 80,
  }),
  makeEx({
    id: 'stick-triplet-singles',
    path: 'Sticking',
    title: 'Triplet singles',
    description: 'Triplet eighths alternating R L; accent each beat start.',
    mode: 'pad',
    bars: PAD_BARS(['Rtltrt', 'Ltrtlt', 'Rtltrt', 'Ltrtlt'].join(''), { spb: 3 }),
    startBpm: 40,
    targetBpm: 72,
  }),
  makeEx({
    id: 'stick-32nd-roll',
    path: 'Sticking',
    title: '32nd-note roll (singles)',
    description: 'Two beats of continuous thirty-second notes in 2/4. Stay relaxed and let the bounce do the work.',
    mode: 'pad',
    bars: PAD_BARS(rep('Rflfrflfrflfrflf', 2), { beats: 2, spb: 8 }),
    startBpm: 36,
    targetBpm: 64,
  }),

  // ----------------------------- Grooves -----------------------------
  makeEx({
    id: 'groove-rock',
    path: 'Grooves',
    title: 'Basic rock beat',
    description: 'Hi-hat on eighths, snare on 2 and 4, kick on 1 and 3. Play the hands on the pad and count the kick out loud.',
    mode: 'kit',
    bars: [
      kit({
        hat: rep('xe', 8),
        snare: '-qxq-qxq',
        kick: 'xq-qxq-q',
      }),
    ],
    startBpm: 70,
    targetBpm: 120,
  }),
  makeEx({
    id: 'groove-kick-variation',
    path: 'Grooves',
    title: 'Kick on the "&" of 2',
    description: 'Same backbeat, but the kick also catches the offbeat eighth in beat 2.',
    mode: 'kit',
    bars: [
      kit({
        hat: rep('xe', 8),
        snare: '-qxq-qxq',
        kick: ['xq', '-exe', 'xq', '-q'].join(''),
      }),
    ],
    startBpm: 65,
    targetBpm: 110,
  }),
  makeEx({
    id: 'groove-sixteenth-hats',
    path: 'Grooves',
    title: 'Sixteenth-note hats',
    description: 'Rock beat with sixteenth notes on the hi-hat. Keep the hands even.',
    mode: 'kit',
    bars: [
      kit({
        hat: rep('xs', 16),
        snare: '-qxq-qxq',
        kick: 'xq-qxq-q',
      }),
    ],
    startBpm: 55,
    targetBpm: 100,
  }),
  makeEx({
    id: 'groove-half-time',
    path: 'Grooves',
    title: 'Half-time feel',
    description: 'Snare lands on beat 3 instead of 2 and 4. Count the slow backbeat.',
    mode: 'kit',
    bars: [
      kit({
        hat: rep('xe', 8),
        snare: ['-q', '-q', 'xq', '-q'].join(''),
        kick: ['xq', '-exe', '-q', '-q'].join(''),
      }),
    ],
    startBpm: 60,
    targetBpm: 105,
  }),
  makeEx({
    id: 'groove-funk-kick',
    path: 'Grooves',
    title: 'Syncopated kick',
    description: 'Sixteenth hats, backbeat snare, and offbeat kicks on the "&" of 2 and 4.',
    mode: 'kit',
    bars: [
      kit({
        hat: rep('xs', 16),
        snare: '-qxq-qxq',
        kick: ['xq', '-s-sxs-s', 'xq', '-s-sxs-s'].join(''),
      }),
    ],
    startBpm: 55,
    targetBpm: 95,
  }),
  makeEx({
    id: 'groove-3-4',
    path: 'Grooves',
    title: '3/4 rock feel',
    description: 'Three beats per bar: kick on 1 and 3, snare on 2, eighth-note hats.',
    mode: 'kit',
    bars: [
      kit(
        {
          hat: rep('xe', 6),
          snare: '-qxq-q',
          kick: 'xq-qxq',
        },
        { beats: 3 }
      ),
    ],
    startBpm: 65,
    targetBpm: 110,
  }),
  makeEx({
    id: 'groove-5-8',
    path: 'Grooves',
    title: '5/8 groove (2+3)',
    description: 'Five eighth-note pulses grouped 2+3. BPM counts the eighth pulse.',
    mode: 'kit',
    bars: [
      kit(
        {
          hat: pulses(5, [0, 1, 2, 3, 4]),
          snare: pulses(5, [2]),
          kick: pulses(5, [0, 3]),
        },
        { beats: 5, spb: 1, denom: 8, accents: [0, 2] }
      ),
    ],
    startBpm: 90,
    targetBpm: 140,
  }),
  makeEx({
    id: 'groove-7-8',
    path: 'Grooves',
    title: '7/8 groove (2+2+3)',
    description: 'Seven eighth-note pulses grouped 2+2+3. Accents on pulses 1, 3 and 5.',
    mode: 'kit',
    bars: [
      kit(
        {
          hat: pulses(7, [0, 1, 2, 3, 4, 5, 6]),
          snare: pulses(7, [2, 6]),
          kick: pulses(7, [0, 4]),
        },
        { beats: 7, spb: 1, denom: 8, accents: [0, 2, 4] }
      ),
    ],
    startBpm: 90,
    targetBpm: 140,
  }),
  makeEx({
    id: 'groove-6-8',
    path: 'Grooves',
    title: '6/8 groove',
    description: 'Six eighth pulses grouped 3+3. BPM counts the eighth pulse; the click accents land on pulses 1 and 4.',
    mode: 'kit',
    bars: [
      kit(
        {
          hat: pulses(6, [0, 1, 2, 3, 4, 5]),
          snare: pulses(6, [3]),
          kick: pulses(6, [0, 3]),
        },
        { beats: 6, spb: 1, denom: 8, accents: [0, 3] }
      ),
    ],
    startBpm: 90,
    targetBpm: 140,
  }),
  makeEx({
    id: 'groove-fill',
    path: 'Grooves',
    title: 'Groove + tom fill',
    description: 'One bar of rock, then a fill: snare on 1 and the eighth-note 2&, sixteenths on the tom for beats 3 and 4.',
    mode: 'kit',
    bars: [
      kit({
        hat: rep('xe', 8),
        snare: '-qxq-qxq',
        kick: 'xq-qxq-q',
      }),
      kit({
        snare: ['xq', 'xexe', '-q', '-q'].join(''),
        tom: ['-q', '-q', rep('xs', 8)].join(''),
        kick: 'xq-q-q-q',
      }),
    ],
    startBpm: 60,
    targetBpm: 100,
  }),
];

export function exercisesForPath(path: string): Exercise[] {
  return EXERCISES.filter((ex) => ex.path === path);
}
