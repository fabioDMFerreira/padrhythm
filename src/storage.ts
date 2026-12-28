export type MicSensitivity = 'low' | 'normal' | 'high';

export interface Settings {
  clickVolume: number;
  patternVolume: number;
  countIn: boolean;
  clickInGap: boolean;
  hearPattern: boolean;
  hideEchoNotation: boolean;
  /** Keep the screen on while practising (Screen Wake Lock API). */
  keepAwake: boolean;
  micSensitivity: MicSensitivity;
  /** Calibration offset in ms, subtracted from (onset - expected) when scoring mic hits. */
  micOffsetMs: number;
  /** Automatically nudge the tempo after each loop based on microphone accuracy. */
  autoTempo: boolean;
  /** Synth voice used for pad/snare notes: a tight practice-pad thud or a brighter snare. */
  patternSound: 'pad' | 'snare';
}

export interface ExerciseProgress {
  bestBpm: number;
  clean: number;
}

export interface Store {
  settings: Settings;
  progress: Record<string, ExerciseProgress>;
  lastExerciseId?: string;
}

export const DEFAULT_SETTINGS: Settings = {
  clickVolume: 0.6,
  patternVolume: 0.8,
  countIn: true,
  clickInGap: false,
  hearPattern: false,
  hideEchoNotation: false,
  keepAwake: true,
  micSensitivity: 'normal',
  micOffsetMs: 0,
  autoTempo: false,
  patternSound: 'pad',
};

const KEY = 'padrhythm:v1';

export function loadStore(): Store {
  const fallback: Store = { settings: { ...DEFAULT_SETTINGS }, progress: {} };
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<Store>;
    return {
      settings: { ...DEFAULT_SETTINGS, ...(parsed.settings ?? {}) },
      progress: parsed.progress ?? {},
      lastExerciseId: parsed.lastExerciseId,
    };
  } catch {
    return fallback;
  }
}

export function saveStore(store: Store): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(store));
  } catch {
    // storage unavailable (private mode) — progress simply is not persisted
  }
}
