import type { Bar, Exercise, Voice } from './types';
import { barSteps, flattenBar } from './types';

export type Mode = 'play' | 'echo' | 'tap' | 'mic';
export type SectionKind = 'countin' | 'play' | 'gap';
export type MicSensitivity = 'low' | 'normal' | 'high';

export interface PlanOptions {
  mode: Mode;
  bpm: number;
  countIn: boolean;
  hearPattern: boolean;
  clickInGap: boolean;
}

export interface Cue {
  time: number;
  kind: 'click' | 'voice';
  voice?: Voice;
  accent?: boolean;
  bar: number;
  step: number;
}

export interface PlanSection {
  kind: SectionKind;
  start: number;
  dur: number;
}

export interface ExpectedEvent {
  t: number;
  bar: number;
  step: number;
  voices: Voice[];
}

export interface CyclePlan {
  sections: PlanSection[];
  cues: Cue[];
  expected: ExpectedEvent[];
  totalSec: number;
  barRels: number[];
  barDurs: number[];
  barStepsArr: number[];
}

/** Builds the timeline for one loop cycle (count-in → play [→ gap]). All times are seconds. */
export function buildPlan(ex: Exercise, opts: PlanOptions): CyclePlan {
  const beatSec = 60 / opts.bpm;
  const cues: Cue[] = [];
  const expected: ExpectedEvent[] = [];
  const sections: PlanSection[] = [];

  const barDurs = ex.bars.map((bar) => bar.beats * beatSec);
  const barRels: number[] = [];
  let playDur = 0;
  for (const d of barDurs) {
    barRels.push(playDur);
    playDur += d;
  }
  const barStepsArr = ex.bars.map((bar) => barSteps(bar));

  const addClicks = (bar: Bar, barStart: number): void => {
    const accents = bar.accentBeats ?? [0];
    for (let k = 0; k < bar.beats; k++) {
      cues.push({
        time: barStart + k * beatSec,
        kind: 'click',
        accent: accents.includes(k),
        bar: -1,
        step: k * bar.stepsPerBeat,
      });
    }
  };

  let cursor = 0;
  if (opts.countIn) {
    const bar0 = ex.bars[0];
    const dur = barDurs[0];
    sections.push({ kind: 'countin', start: 0, dur });
    addClicks(bar0, 0);
    cursor = dur;
  }

  const playStart = cursor;
  for (let i = 0; i < ex.bars.length; i++) {
    const bar = ex.bars[i];
    const barStart = playStart + barRels[i];
    addClicks(bar, barStart);
    const stepSec = barDurs[i] / barStepsArr[i];
    for (const ev of flattenBar(bar)) {
      const t = barStart + ev.step * stepSec;
      expected.push({ t, bar: i, step: ev.step, voices: ev.voices });
      const hear = opts.mode === 'echo' ? true : opts.mode === 'play' ? opts.hearPattern : false;
      if (hear) {
        for (const voice of ev.voices) {
          cues.push({ time: t, kind: 'voice', voice, accent: ev.accent, bar: i, step: ev.step });
        }
      }
    }
  }
  sections.push({ kind: 'play', start: playStart, dur: playDur });
  let totalSec = playStart + playDur;

  if (opts.mode === 'echo') {
    const gapStart = totalSec;
    sections.push({ kind: 'gap', start: gapStart, dur: playDur });
    if (opts.clickInGap) {
      for (let i = 0; i < ex.bars.length; i++) {
        addClicks(ex.bars[i], gapStart + barRels[i]);
      }
    }
    totalSec = gapStart + playDur;
  }

  cues.sort((a, b) => a.time - b.time);
  expected.sort((a, b) => a.t - b.t);

  return { sections, cues, expected, totalSec, barRels, barDurs, barStepsArr };
}

export interface PlanLocation {
  section: SectionKind;
  bar: number;
  progress: number;
}

/** Maps elapsed seconds (from the cycle start) to a section and bar position. */
export function locateElapsed(plan: CyclePlan, elapsed: number): PlanLocation | null {
  if (elapsed < 0 || elapsed >= plan.totalSec) return null;
  const section = plan.sections.find((s) => elapsed >= s.start && elapsed < s.start + s.dur);
  if (!section) return null;
  if (section.kind === 'countin') return { section: 'countin', bar: -1, progress: 0 };
  const rel = elapsed - section.start;
  let bar = 0;
  for (let i = 0; i < plan.barDurs.length; i++) {
    if (rel >= plan.barRels[i] && rel < plan.barRels[i] + plan.barDurs[i]) {
      bar = i;
      break;
    }
  }
  const progress = Math.min(1, Math.max(0, (rel - plan.barRels[bar]) / plan.barDurs[bar]));
  return { section: section.kind, bar, progress };
}

export interface FrameState {
  playing: boolean;
  section: SectionKind | 'idle';
  loop: number;
  bar: number;
  progress: number;
  cycleProgress: number;
}

export interface TapSummary {
  loop: number;
  hits: number;
  total: number;
  avgAbsMs: number;
  biasMs: number;
  perfect: number;
  good: number;
}

export interface TapFeedback {
  eventIndex: number;
  deltaMs: number;
}

export interface HitFeedback {
  source: 'tap' | 'mic';
  /** null when the hit did not land near any expected note. */
  deltaMs: number | null;
  eventIndex: number;
}

export interface CalibrationResult {
  ok: boolean;
  offsetMs: number;
  hits: number;
  total: number;
}

/** Median of a numeric list (0 for an empty list). Used for calibration offsets. */
export function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

const ONSET_WORKLET = `
class PadRhythmOnset extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const cfg = (options && options.processorOptions) || {};
    this.floor = 0.0015;
    this.armed = true;
    this.lastOnset = -1;
    this.prevSample = 0;
    this.minThreshold = cfg.minThreshold || 0.02;
    this.factor = cfg.factor || 3.5;
    this.levelBlocks = 0;
  }
  process(inputs, outputs) {
    const out = outputs[0];
    if (out && out[0]) out[0].fill(0);
    const input = inputs[0];
    const ch = input && input[0];
    if (!ch || ch.length === 0) return true;

    let peak = 0;
    let sum = 0;
    let maxD = 0;
    let maxIdx = 0;
    const prev0 = this.prevSample;
    let prev = prev0;
    for (let i = 0; i < ch.length; i++) {
      const v = ch[i];
      const a = v < 0 ? -v : v;
      if (a > peak) peak = a;
      sum += v * v;
      const d = Math.abs(v - prev);
      if (d > maxD) { maxD = d; maxIdx = i; }
      prev = v;
    }
    this.prevSample = prev;
    const score = maxD;
    const threshold = Math.max(this.minThreshold, this.floor * this.factor);
    const t = currentFrame / sampleRate;

    if (this.armed && score > threshold && t - this.lastOnset > 0.055) {
      let idx = maxIdx;
      while (idx > 0) {
        const before = idx > 0 ? ch[idx - 1] : prev0;
        const d = Math.abs(ch[idx] - before);
        if (d < maxD * 0.2) break;
        idx--;
      }
      this.lastOnset = t;
      this.armed = false;
      this.port.postMessage({ type: 'onset', t: (currentFrame + idx) / sampleRate, peak: peak });
    } else if (!this.armed && score < threshold * 0.45) {
      this.armed = true;
    }
    if (score < threshold) {
      this.floor = Math.min(0.05, this.floor * 0.995 + score * 0.005);
    }
    this.levelBlocks++;
    if (this.levelBlocks >= 3) {
      this.levelBlocks = 0;
      this.port.postMessage({ type: 'level', v: Math.min(1, Math.sqrt(sum / ch.length) * 9) });
    }
    return true;
  }
}
registerProcessor('padrhythm-onset', PadRhythmOnset);
`;

const MIC_PRESETS: Record<MicSensitivity, { minThreshold: number; factor: number }> = {
  low: { minThreshold: 0.04, factor: 5 },
  normal: { minThreshold: 0.02, factor: 3.5 },
  high: { minThreshold: 0.008, factor: 2.5 },
};

interface CycleStamp {
  start: number;
  index: number;
}

interface QueuedCue extends Cue {
  absTime: number;
  cycle: number;
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private noise: AudioBuffer | null = null;
  private master!: GainNode;
  private clickBus!: GainNode;
  private patternBus!: GainNode;
  private timer: number | null = null;
  private active = new Set<AudioScheduledSourceNode>();

  private plan: CyclePlan | null = null;
  private opts: PlanOptions | null = null;
  private nextCycleStart = 0;
  private nextCycleIndex = 0;
  private pending: QueuedCue[] = [];
  private cycleHistory: CycleStamp[] = [];
  private matched = new Map<number, Set<number>>();
  private tapResults = new Map<number, number[]>();
  private summaryCycle: number | null = null;

  private volumes = { click: 0.6, pattern: 0.8 };
  private lookahead = 0.16;

  // Synth voices
  private patternSound: 'pad' | 'snare' = 'pad';

  // Microphone / onset detection
  private calibrationOffsetSec = 0;
  private micSensitivity: MicSensitivity = 'normal';
  private micStream: MediaStream | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private micNode: AudioWorkletNode | null = null;
  private micSink: GainNode | null = null;
  private micWorkletLoaded = false;
  private micWorkletUrl: string | null = null;
  private micEnabling: Promise<void> | null = null;
  private calibrating = false;
  private calibHits: { beat: number; deltaMs: number }[] = [];

  onTapSummary: ((summary: TapSummary) => void) | null = null;
  onHitFeedback: ((feedback: HitFeedback) => void) | null = null;
  onMicLevel: ((level: number) => void) | null = null;
  onCalibration: ((result: CalibrationResult) => void) | null = null;

  private ensureContext(): AudioContext {
    if (this.ctx) return this.ctx;
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctor({ latencyHint: 'interactive' });
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 1;
    this.master.connect(ctx.destination);
    this.clickBus = ctx.createGain();
    this.clickBus.gain.value = this.volumes.click;
    this.clickBus.connect(this.master);
    this.patternBus = ctx.createGain();
    this.patternBus.gain.value = this.volumes.pattern;
    this.patternBus.connect(this.master);

    const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    this.noise = buffer;
    return ctx;
  }

  get isPlaying(): boolean {
    return this.timer !== null;
  }

  setVolumes(click: number, pattern: number): void {
    this.volumes = { click, pattern };
    if (this.ctx) {
      this.clickBus.gain.value = click;
      this.patternBus.gain.value = pattern;
    }
  }

  setPatternSound(sound: 'pad' | 'snare'): void {
    this.patternSound = sound;
  }

  setCalibrationOffsetMs(ms: number): void {
    this.calibrationOffsetSec = ms / 1000;
  }

  setMicSensitivity(level: MicSensitivity): void {
    this.micSensitivity = level;
    if (this.micNode) {
      this.micNode.port.postMessage({ type: 'config', ...MIC_PRESETS[level] });
    }
  }

  get micActive(): boolean {
    return this.micStream !== null;
  }

  get isCalibrating(): boolean {
    return this.calibrating;
  }

  /** Opens the microphone and wires an onset detector into the shared audio clock. */
  async enableMic(): Promise<void> {
    if (this.micStream) return;
    if (!this.micEnabling) {
      this.micEnabling = this.enableMicInternal().finally(() => {
        this.micEnabling = null;
      });
    }
    return this.micEnabling;
  }

  private async enableMicInternal(): Promise<void> {
    if (this.micStream) return;
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') await ctx.resume();
    if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
      throw new Error('Microphone is not available in this browser');
    }
    if (!ctx.audioWorklet) {
      throw new Error('AudioWorklet is not supported in this browser');
    }
    if (!this.micWorkletLoaded) {
      if (!this.micWorkletUrl) {
        const blob = new Blob([ONSET_WORKLET], { type: 'application/javascript' });
        this.micWorkletUrl = URL.createObjectURL(blob);
      }
      await ctx.audioWorklet.addModule(this.micWorkletUrl);
      this.micWorkletLoaded = true;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
          channelCount: 1,
        },
      });
    } catch {
      throw new Error('Microphone permission was denied or no input device was found');
    }
    const source = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, 'padrhythm-onset', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      channelCount: 1,
      channelCountMode: 'explicit',
      processorOptions: MIC_PRESETS[this.micSensitivity],
    });
    const sink = ctx.createGain();
    sink.gain.value = 0;
    source.connect(node);
    node.connect(sink);
    sink.connect(ctx.destination);
    node.port.onmessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; t?: number; peak?: number; v?: number };
      if (data.type === 'onset' && typeof data.t === 'number') this.handleOnset(data.t);
      else if (data.type === 'level' && typeof data.v === 'number') this.onMicLevel?.(data.v);
    };
    this.micStream = stream;
    this.micSource = source;
    this.micNode = node;
    this.micSink = sink;
  }

  disableMic(): void {
    if (this.micNode) {
      this.micNode.port.onmessage = null;
      try {
        this.micNode.disconnect();
      } catch {
        // already disconnected
      }
    }
    if (this.micSource) {
      try {
        this.micSource.disconnect();
      } catch {
        // already disconnected
      }
    }
    if (this.micSink) {
      try {
        this.micSink.disconnect();
      } catch {
        // already disconnected
      }
    }
    if (this.micStream) {
      for (const track of this.micStream.getTracks()) track.stop();
    }
    this.micNode = null;
    this.micSource = null;
    this.micSink = null;
    this.micStream = null;
    if (this.calibrating) this.finishCalibration();
  }

  /** Runs an 8-click calibration pass at 80 BPM and reports the median hit offset. */
  async startCalibration(): Promise<void> {
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') await ctx.resume();
    await this.enableMic();
    this.stop();
    const beatSec = 60 / 80;
    const beats = 8;
    const startDelay = 0.6;
    const cues: Cue[] = [];
    const expected: ExpectedEvent[] = [];
    for (let i = 0; i < beats; i++) {
      const t = startDelay + i * beatSec;
      cues.push({ time: t, kind: 'click', accent: i === 0, bar: 0, step: i });
      expected.push({ t, bar: 0, step: i, voices: [] });
    }
    const total = startDelay + beats * beatSec + 0.5;
    this.plan = {
      sections: [{ kind: 'play', start: 0, dur: total }],
      cues,
      expected,
      totalSec: total,
      barRels: [0],
      barDurs: [total],
      barStepsArr: [1],
    };
    this.opts = { mode: 'tap', bpm: 80, countIn: false, hearPattern: false, clickInGap: false };
    this.calibrating = true;
    this.calibHits = [];
    this.matched.clear();
    this.tapResults.clear();
    this.summaryCycle = null;
    this.cycleHistory = [];
    this.pending = [];
    this.nextCycleIndex = 0;
    this.nextCycleStart = ctx.currentTime + 0.12;
    this.timer = window.setInterval(() => this.tick(), 25);
    this.tick();
  }

  private finishCalibration(): void {
    if (!this.calibrating) return;
    this.calibrating = false;
    const total = this.plan?.expected.length ?? 0;
    // Skip the first two clicks as warm-up.
    const hits = this.calibHits.filter((h) => h.beat >= 2).map((h) => h.deltaMs);
    let result: CalibrationResult;
    if (hits.length >= 3) {
      result = { ok: true, offsetMs: Math.round(median(hits)), hits: hits.length, total: Math.max(0, total - 2) };
    } else {
      result = { ok: false, offsetMs: 0, hits: hits.length, total: Math.max(0, total - 2) };
    }
    this.stop();
    this.onCalibration?.(result);
  }

  private handleOnset(t: number): void {
    if (this.calibrating) {
      const fb = this.scoreTime(t, false);
      if (fb) {
        this.calibHits.push({ beat: fb.eventIndex, deltaMs: fb.deltaMs });
        this.onHitFeedback?.({ source: 'mic', deltaMs: fb.deltaMs, eventIndex: fb.eventIndex });
      }
      return;
    }
    if (!this.plan || !this.opts || this.opts.mode !== 'mic') return;
    const fb = this.scoreTime(t, true);
    this.onHitFeedback?.({
      source: 'mic',
      deltaMs: fb ? fb.deltaMs : null,
      eventIndex: fb ? fb.eventIndex : -1,
    });
  }

  async play(ex: Exercise, opts: PlanOptions): Promise<void> {
    const ctx = this.ensureContext();
    if (ctx.state === 'suspended') await ctx.resume();
    this.stop();
    this.plan = buildPlan(ex, opts);
    this.opts = opts;
    this.pending = [];
    this.cycleHistory = [];
    this.matched.clear();
    this.tapResults.clear();
    this.summaryCycle = null;
    this.nextCycleIndex = 0;
    this.nextCycleStart = ctx.currentTime + 0.12;
    this.timer = window.setInterval(() => this.tick(), 25);
    this.tick();
  }

  stop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.stopSources();
    this.plan = null;
    this.opts = null;
    this.pending = [];
    this.cycleHistory = [];
    this.matched.clear();
    this.tapResults.clear();
    this.summaryCycle = null;
    this.nextCycleIndex = 0;
    this.calibrating = false;
    this.calibHits = [];
  }

  private stopSources(): void {
    for (const src of this.active) {
      try {
        src.stop();
      } catch {
        // already stopped
      }
      try {
        src.disconnect();
      } catch {
        // already disconnected
      }
    }
    this.active.clear();
  }

  private tick(): void {
    const ctx = this.ctx;
    const plan = this.plan;
    if (!ctx || !plan) return;
    const now = ctx.currentTime;
    const horizon = now + this.lookahead;

    // Calibration runs a single pass; everything else loops forever.
    while (this.nextCycleStart <= horizon && (!this.calibrating || this.nextCycleIndex === 0)) {
      const cycleStart = this.nextCycleStart;
      const cycleIdx = this.nextCycleIndex;
      for (const cue of plan.cues) {
        this.pending.push({ ...cue, absTime: cue.time + cycleStart, cycle: cycleIdx });
      }
      this.cycleHistory.push({ start: cycleStart, index: cycleIdx });
      if (cycleIdx > 0) this.summaryCycle = cycleIdx - 1;
      this.matched.set(cycleIdx, new Set());
      this.nextCycleStart += plan.totalSec;
      this.nextCycleIndex++;
    }
    while (this.cycleHistory.length > 4) this.cycleHistory.shift();

    while (this.pending.length > 0 && this.pending[0].absTime <= horizon) {
      const cue = this.pending.shift()!;
      const when = Math.max(cue.absTime, now + 0.004);
      this.fire(cue, when);
    }

    if (this.calibrating) {
      const first = this.cycleHistory[0];
      if (first && now > first.start + plan.totalSec) {
        this.finishCalibration();
        return;
      }
    }

    if (this.summaryCycle !== null) {
      const prev = this.cycleHistory.find((c) => c.index === this.summaryCycle);
      if (prev && now > prev.start + plan.totalSec + 0.25) {
        const idx = this.summaryCycle;
        this.summaryCycle = null;
        this.emitTapSummary(idx);
      }
    }
  }

  private fire(cue: QueuedCue, when: number): void {
    if (cue.kind === 'click') this.playClick(when, !!cue.accent);
    else if (cue.voice) this.playVoice(when, cue.voice, !!cue.accent);
  }

  // ------------------------------ synth ------------------------------

  private noiseSource(when: number, dur: number): AudioBufferSourceNode {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise!;
    src.loop = true;
    src.addEventListener('ended', () => this.active.delete(src));
    this.active.add(src);
    src.start(when);
    src.stop(when + dur);
    return src;
  }

  private playClick(when: number, accent: boolean): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = accent ? 1700 : 1150;
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(accent ? 0.9 : 0.55, when + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.055);
    osc.connect(gain).connect(this.clickBus);
    osc.start(when);
    osc.stop(when + 0.07);
    osc.addEventListener('ended', () => this.active.delete(osc));
    this.active.add(osc);
  }

  private playVoice(when: number, voice: Voice, accent: boolean): void {
    if (voice === 'snare') {
      if (this.patternSound === 'pad') this.playPad(when, accent);
      else this.playSnare(when, accent);
    } else if (voice === 'hat') this.playHat(when, accent);
    else if (voice === 'kick') this.playKick(when, accent);
    else this.playTom(when, accent);
  }

  /** Practice-pad voice: tight thud with a short attack click, far less sizzle than a snare. */
  private playPad(when: number, accent: boolean): void {
    const ctx = this.ctx!;
    const noise = this.noiseSource(when, 0.12);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = accent ? 1500 : 1100;
    bp.Q.value = 0.7;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(accent ? 0.85 : 0.6, when);
    ng.gain.exponentialRampToValueAtTime(0.001, when + 0.05);
    noise.connect(bp).connect(ng).connect(this.patternBus);

    const click = this.noiseSource(when, 0.04);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 4200;
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(accent ? 0.3 : 0.2, when);
    cg.gain.exponentialRampToValueAtTime(0.001, when + 0.012);
    click.connect(hp).connect(cg).connect(this.patternBus);

    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(215, when);
    osc.frequency.exponentialRampToValueAtTime(150, when + 0.05);
    const og = ctx.createGain();
    og.gain.setValueAtTime(accent ? 0.7 : 0.48, when);
    og.gain.exponentialRampToValueAtTime(0.001, when + 0.07);
    osc.connect(og).connect(this.patternBus);
    osc.start(when);
    osc.stop(when + 0.09);
    osc.addEventListener('ended', () => this.active.delete(osc));
    this.active.add(osc);
  }

  private playSnare(when: number, accent: boolean): void {
    const ctx = this.ctx!;
    const noise = this.noiseSource(when, 0.2);
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = accent ? 2400 : 1900;
    bp.Q.value = 0.8;
    const ng = ctx.createGain();
    ng.gain.setValueAtTime(accent ? 0.85 : 0.6, when);
    ng.gain.exponentialRampToValueAtTime(0.001, when + 0.09);
    noise.connect(bp).connect(ng).connect(this.patternBus);

    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(200, when);
    osc.frequency.exponentialRampToValueAtTime(150, when + 0.06);
    const og = ctx.createGain();
    og.gain.setValueAtTime(accent ? 0.5 : 0.32, when);
    og.gain.exponentialRampToValueAtTime(0.001, when + 0.06);
    osc.connect(og).connect(this.patternBus);
    osc.start(when);
    osc.stop(when + 0.08);
    osc.addEventListener('ended', () => this.active.delete(osc));
    this.active.add(osc);
  }

  private playHat(when: number, accent: boolean): void {
    const ctx = this.ctx!;
    const dur = accent ? 0.08 : 0.055;
    const noise = this.noiseSource(when, dur + 0.05);
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 7000;
    hp.Q.value = 0.7;
    const g = ctx.createGain();
    g.gain.setValueAtTime(accent ? 0.55 : 0.4, when);
    g.gain.exponentialRampToValueAtTime(0.001, when + dur);
    noise.connect(hp).connect(g).connect(this.patternBus);
  }

  private playKick(when: number, accent: boolean): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(130, when);
    osc.frequency.exponentialRampToValueAtTime(46, when + 0.12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(accent ? 1 : 0.85, when);
    g.gain.exponentialRampToValueAtTime(0.001, when + 0.18);
    osc.connect(g).connect(this.patternBus);
    osc.start(when);
    osc.stop(when + 0.2);
    osc.addEventListener('ended', () => this.active.delete(osc));
    this.active.add(osc);
  }

  private playTom(when: number, accent: boolean): void {
    const ctx = this.ctx!;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(175, when);
    osc.frequency.exponentialRampToValueAtTime(92, when + 0.14);
    const g = ctx.createGain();
    g.gain.setValueAtTime(accent ? 0.8 : 0.62, when);
    g.gain.exponentialRampToValueAtTime(0.001, when + 0.17);
    osc.connect(g).connect(this.patternBus);
    osc.start(when);
    osc.stop(when + 0.19);
    osc.addEventListener('ended', () => this.active.delete(osc));
    this.active.add(osc);
  }

  // ------------------------------ state ------------------------------

  private currentCycle(now: number): CycleStamp | null {
    let cur: CycleStamp | null = null;
    for (const c of this.cycleHistory) if (c.start <= now) cur = c;
    return cur;
  }

  frame(): FrameState {
    const idle: FrameState = { playing: false, section: 'idle', loop: 0, bar: -1, progress: 0, cycleProgress: 0 };
    const ctx = this.ctx;
    const plan = this.plan;
    if (!ctx || !plan) return idle;
    const now = ctx.currentTime;
    const cur = this.currentCycle(now);
    if (!cur) return { ...idle, playing: true };
    const elapsed = now - cur.start;
    const loop = cur.index + 1;
    if (elapsed < 0 || elapsed >= plan.totalSec) {
      return { playing: true, section: 'idle', loop, bar: -1, progress: 0, cycleProgress: 1 };
    }
    const loc = locateElapsed(plan, elapsed);
    if (!loc) return { playing: true, section: 'idle', loop, bar: -1, progress: 0, cycleProgress: 1 };
    return {
      playing: true,
      section: loc.section,
      loop,
      bar: loc.bar,
      progress: loc.progress,
      cycleProgress: elapsed / plan.totalSec,
    };
  }

  /**
   * Compares a hit time (in AudioContext seconds) against the nearest unmatched expected note.
   * Shared by screen taps and microphone onsets.
   */
  private scoreTime(time: number, applyOffset: boolean): TapFeedback | null {
    const plan = this.plan;
    if (!plan) return null;
    let cur: CycleStamp | null = null;
    for (const c of this.cycleHistory) if (c.start <= time) cur = c;
    if (!cur) return null;
    const elapsed = time - cur.start;
    if (elapsed < 0 || elapsed > plan.totalSec + 0.1) return null;
    const matchedSet = this.matched.get(cur.index) ?? new Set<number>();
    let best = -1;
    let bestAbs = Infinity;
    for (let i = 0; i < plan.expected.length; i++) {
      if (matchedSet.has(i)) continue;
      const abs = Math.abs(plan.expected[i].t - elapsed);
      if (abs < bestAbs && abs <= 0.24) {
        best = i;
        bestAbs = abs;
      }
    }
    if (best < 0) return null;
    matchedSet.add(best);
    this.matched.set(cur.index, matchedSet);
    const delta = elapsed - plan.expected[best].t - (applyOffset ? this.calibrationOffsetSec : 0);
    const list = this.tapResults.get(cur.index) ?? [];
    list.push(delta);
    this.tapResults.set(cur.index, list);
    return { eventIndex: best, deltaMs: delta * 1000 };
  }

  /** Records a finger tap in tap mode and compares it to the nearest unmatched expected hit. */
  tap(): TapFeedback | null {
    const ctx = this.ctx;
    if (!ctx || !this.plan || !this.opts || this.opts.mode !== 'tap') return null;
    return this.scoreTime(ctx.currentTime, false);
  }

  private emitTapSummary(cycleIdx: number): void {
    const plan = this.plan;
    if (!plan) return;
    const deltas = this.tapResults.get(cycleIdx) ?? [];
    const total = plan.expected.length;
    if (total === 0) return;
    const hits = deltas.length;
    const sumAbs = deltas.reduce((acc, d) => acc + Math.abs(d), 0);
    const sum = deltas.reduce((acc, d) => acc + d, 0);
    const perfect = deltas.filter((d) => Math.abs(d) <= 0.045).length;
    const good = deltas.filter((d) => Math.abs(d) > 0.045 && Math.abs(d) <= 0.1).length;
    this.onTapSummary?.({
      loop: cycleIdx + 1,
      hits,
      total,
      avgAbsMs: hits ? (sumAbs / hits) * 1000 : 0,
      biasMs: hits ? (sum / hits) * 1000 : 0,
      perfect,
      good,
    });
    // keep only the latest two cycles of data
    for (const key of [...this.tapResults.keys()]) {
      if (key < cycleIdx - 1) this.tapResults.delete(key);
    }
    for (const key of [...this.matched.keys()]) {
      if (key < cycleIdx - 1) this.matched.delete(key);
    }
  }
}
