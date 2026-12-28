export type Voice = 'snare' | 'hat' | 'kick' | 'tom';
export type Sticking = 'R' | 'L';

export interface Note {
  /** Step index inside the bar (0 .. beats * stepsPerBeat - 1). */
  step: number;
  /** Duration in steps. */
  durSteps: number;
  accent?: boolean;
  sticking?: Sticking;
}

export interface VoiceLine {
  voice: Voice;
  notes: Note[];
}

export interface Bar {
  /** Beats (pulses) per bar. */
  beats: number;
  /** Smallest grid steps per beat (e.g. 4 = sixteenth-note grid, 3 = triplet grid, 1 = eighth pulse). */
  stepsPerBeat: number;
  /** Note-value denominator for the displayed time signature (4 = quarter, 8 = eighth). */
  beatDenominator: 4 | 8;
  lines: VoiceLine[];
  /** Beat indices that get an accented click (defaults to [0]). Used for odd-meter groupings. */
  accentBeats?: number[];
}

export interface Exercise {
  id: string;
  path: string;
  title: string;
  description: string;
  mode: 'pad' | 'kit';
  bars: Bar[];
  startBpm: number;
  targetBpm: number;
  maxBpm: number;
}

export function barSteps(bar: Bar): number {
  return bar.beats * bar.stepsPerBeat;
}

export interface FlatEvent {
  step: number;
  voices: Voice[];
  accent: boolean;
}

/** Merges all voice lines of a bar into a time-ordered list of hit events. */
export function flattenBar(bar: Bar): FlatEvent[] {
  const map = new Map<number, FlatEvent>();
  for (const line of bar.lines) {
    for (const note of line.notes) {
      const current = map.get(note.step) ?? { step: note.step, voices: [], accent: false };
      if (!current.voices.includes(line.voice)) current.voices.push(line.voice);
      if (note.accent) current.accent = true;
      map.set(note.step, current);
    }
  }
  return [...map.values()].sort((a, b) => a.step - b.step);
}
