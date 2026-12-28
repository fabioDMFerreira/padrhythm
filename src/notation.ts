import type { Bar, Exercise, Note, Voice } from './types';
import { barSteps } from './types';

const INK = '#e9edf7';
const MUTED = '#7f88a3';
const STAFF = '#3d4560';
const ACCENT = '#ffb86b';

const STAFF_Y = [40, 48, 56, 64, 72];
const PAD_Y = 56;
const VIEW_H = 122;
const LEFT_PAD = 56;
const RIGHT_PAD = 16;
const KIT_Y: Record<Voice, number> = { hat: 36, snare: 60, kick: 68, tom: 52 };

const r = (n: number): string => (Math.round(n * 10) / 10).toString();

function line(x1: number, y1: number, x2: number, y2: number, color: string, width: number, cap = 'butt'): string {
  return `<line x1="${r(x1)}" y1="${r(y1)}" x2="${r(x2)}" y2="${r(y2)}" stroke="${color}" stroke-width="${width}" stroke-linecap="${cap}"/>`;
}

export interface BarGeom {
  width: number;
  leftPad: number;
  usable: number;
}

function barGeom(bar: Bar): BarGeom {
  let beatW: number;
  if (bar.stepsPerBeat >= 8) beatW = 90;
  else if (bar.stepsPerBeat >= 3) beatW = 72;
  else if (bar.stepsPerBeat === 1) beatW = bar.beats >= 7 ? 44 : 50;
  else beatW = 66;
  const usable = bar.beats * beatW;
  return { width: LEFT_PAD + usable + RIGHT_PAD, leftPad: LEFT_PAD, usable };
}

interface NoteShape {
  beamLevel: number;
  triplet: boolean;
  open: boolean;
  whole: boolean;
  dotted: boolean;
}

/** Converts a note duration in grid steps to quarter-note beats (the unit beamInfo expects). */
function noteDurBeats(bar: Bar, durSteps: number): number {
  return (durSteps / bar.stepsPerBeat) * (4 / bar.beatDenominator);
}

/** Beam grouping: one group per beat, or one per odd-meter pulse group (from accentBeats). */
function beamGroupIndex(bar: Bar, step: number): number {
  if (bar.stepsPerBeat !== 1) return Math.floor(step / bar.stepsPerBeat);
  const accents = [...(bar.accentBeats ?? [0])].sort((a, b) => a - b);
  let group = 0;
  for (let i = 0; i < accents.length; i++) {
    if (step >= accents[i]) group = i;
  }
  return group;
}

function beamInfo(durBeats: number): NoteShape {
  const close = (a: number, b: number): boolean => Math.abs(a - b) < 0.02;
  if (close(durBeats, 1 / 3)) return { beamLevel: 1, triplet: true, open: false, whole: false, dotted: false };
  if (close(durBeats, 0.125) || close(durBeats, 0.1875)) {
    return { beamLevel: 3, triplet: false, open: false, whole: false, dotted: close(durBeats, 0.1875) };
  }
  if (close(durBeats, 0.25) || close(durBeats, 0.375)) {
    return { beamLevel: 2, triplet: false, open: false, whole: false, dotted: close(durBeats, 0.375) };
  }
  if (close(durBeats, 0.5) || close(durBeats, 0.75)) {
    return { beamLevel: 1, triplet: false, open: false, whole: false, dotted: close(durBeats, 0.75) };
  }
  return {
    beamLevel: 0,
    triplet: false,
    open: durBeats >= 1.9 && durBeats < 3.9,
    whole: durBeats >= 3.9,
    dotted: close(durBeats, 1.5) || close(durBeats, 3),
  };
}

function beatNumbers(bar: Bar, geom: BarGeom): string[] {
  const out: string[] = [];
  for (let k = 0; k < bar.beats; k++) {
    const x = geom.leftPad + (k / bar.beats) * geom.usable;
    out.push(`<text x="${r(x)}" y="113" text-anchor="middle" font-size="9" fill="${MUTED}">${k + 1}</text>`);
  }
  return out;
}

function staffBase(bar: Bar, mode: 'pad' | 'kit', geom: BarGeom): string[] {
  const parts: string[] = [];
  const x0 = 4;
  const x1 = geom.width - 8;

  if (mode === 'kit') {
    for (const y of STAFF_Y) parts.push(line(x0, y, x1, y, STAFF, 1));
    parts.push(`<rect x="12" y="39" width="3.2" height="34" rx="1.2" fill="${MUTED}"/>`);
    parts.push(`<rect x="18" y="39" width="3.2" height="34" rx="1.2" fill="${MUTED}"/>`);
    parts.push(`<text x="39" y="53" text-anchor="middle" font-size="14" font-weight="700" fill="${INK}">${bar.beats}</text>`);
    parts.push(`<text x="39" y="71" text-anchor="middle" font-size="14" font-weight="700" fill="${INK}">${bar.beatDenominator}</text>`);
    parts.push(line(x1, STAFF_Y[0], x1, STAFF_Y[4], MUTED, 1.4));
  } else {
    parts.push(line(x0, PAD_Y, x1, PAD_Y, STAFF, 1));
    parts.push(`<rect x="12" y="44" width="3.2" height="24" rx="1.2" fill="${MUTED}"/>`);
    parts.push(`<rect x="18" y="44" width="3.2" height="24" rx="1.2" fill="${MUTED}"/>`);
    parts.push(`<text x="39" y="51" text-anchor="middle" font-size="14" font-weight="700" fill="${INK}">${bar.beats}</text>`);
    parts.push(`<text x="39" y="69" text-anchor="middle" font-size="14" font-weight="700" fill="${INK}">${bar.beatDenominator}</text>`);
    parts.push(line(x1, PAD_Y - 12, x1, PAD_Y + 12, MUTED, 1.4));
  }
  parts.push(...beatNumbers(bar, geom));
  return parts;
}

interface BeamItem {
  step: number;
  x: number;
  stemTop: number;
  beamLevel: number;
}

function beamStrings(group: BeamItem[], isTripletGroup: boolean): string[] {
  const out: string[] = [];
  group.sort((a, b) => a.step - b.step);
  if (group.length === 1) {
    const it = group[0];
    for (let lv = 1; lv <= it.beamLevel; lv++) {
      const y = it.stemTop + (lv - 1) * 5.5;
      out.push(
        `<path d="M ${r(it.x + 4)} ${r(y)} q 6 4 7 10" fill="none" stroke="${INK}" stroke-width="2" stroke-linecap="round"/>`
      );
    }
    return out;
  }
  const maxLv = Math.max(...group.map((g) => g.beamLevel));
  for (let lv = 1; lv <= maxLv; lv++) {
    let run: BeamItem[] = [];
    const flush = (): void => {
      if (run.length >= 2) {
        const y = Math.min(...run.map((g) => g.stemTop)) + (lv - 1) * 5.5;
        out.push(line(run[0].x + 4, y, run[run.length - 1].x + 4, y, INK, 3));
      } else if (run.length === 1) {
        const it = run[0];
        const y = it.stemTop + (lv - 1) * 5.5;
        // First note in the group: partial beam stub points forward; otherwise back toward the beam.
        if (group[0] === it) out.push(line(it.x + 4, y, it.x + 11, y, INK, 2.4));
        else out.push(line(it.x - 3, y, it.x + 4, y, INK, 2.4));
      }
      run = [];
    };
    for (const g of group) {
      if (g.beamLevel >= lv) run.push(g);
      else flush();
    }
    flush();
  }
  if (isTripletGroup) {
    const xs = group.map((g) => g.x);
    const x = (Math.min(...xs) + Math.max(...xs)) / 2;
    const y = Math.min(...group.map((g) => g.stemTop)) - 9;
    out.push(
      `<text x="${r(x)}" y="${r(y)}" text-anchor="middle" font-size="11" font-style="italic" font-weight="600" fill="${ACCENT}">3</text>`
    );
  }
  return out;
}

function renderPadNotes(bar: Bar, geom: BarGeom): string[] {
  const lineData = bar.lines[0];
  const totalSteps = barSteps(bar);
  const xOf = (step: number): number => geom.leftPad + (step / totalSteps) * geom.usable;
  const headY = PAD_Y;
  const stemTop = headY - 30;
  const parts: string[] = [];
  const beamItems: BeamItem[] = [];
  let tripletInBar = false;

  for (const n of lineData.notes) {
    const x = xOf(n.step);
    const shape = beamInfo(noteDurBeats(bar, n.durSteps));
    if (shape.triplet) tripletInBar = true;
    beamItems.push({ step: n.step, x, stemTop, beamLevel: shape.beamLevel });

    if (shape.whole) {
      parts.push(`<ellipse cx="${r(x)}" cy="${headY}" rx="6.2" ry="3.6" fill="none" stroke="${INK}" stroke-width="1.6"/>`);
    } else if (shape.open) {
      parts.push(
        `<ellipse cx="${r(x)}" cy="${headY}" rx="4.6" ry="3.3" transform="rotate(-20 ${r(x)} ${headY})" fill="none" stroke="${INK}" stroke-width="1.7"/>`
      );
    } else {
      parts.push(
        `<ellipse cx="${r(x)}" cy="${headY}" rx="4.6" ry="3.3" transform="rotate(-20 ${r(x)} ${headY})" fill="${INK}"/>`
      );
    }
    if (!shape.whole) parts.push(line(x + 4, headY - 2, x + 4, stemTop, INK, 1.4));
    if (shape.dotted) parts.push(`<circle cx="${r(x + 11)}" cy="${headY - 6}" r="1.6" fill="${INK}"/>`);
    if (n.accent) {
      const ay = shape.whole ? headY - 20 : stemTop - 7;
      parts.push(
        `<path d="M ${r(x - 3)} ${r(ay - 4)} L ${r(x + 2)} ${r(ay)} L ${r(x - 3)} ${r(ay + 4)}" fill="none" stroke="${ACCENT}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`
      );
    }
    if (n.sticking) {
      const color = n.accent ? ACCENT : MUTED;
      parts.push(
        `<text x="${r(x)}" y="95" text-anchor="middle" font-size="11" font-weight="700" fill="${color}">${n.sticking}</text>`
      );
    }
  }

  const byBeat = new Map<number, BeamItem[]>();
  for (const it of beamItems) {
    if (it.beamLevel <= 0) continue;
    const beat = beamGroupIndex(bar, it.step);
    const arr = byBeat.get(beat) ?? [];
    arr.push(it);
    byBeat.set(beat, arr);
  }
  for (const group of byBeat.values()) {
    parts.push(...beamStrings(group, tripletInBar));
  }
  return parts;
}

interface HandStep {
  hat?: Note;
  snare?: Note;
  tom?: Note;
}

function renderKitNotes(bar: Bar, geom: BarGeom): string[] {
  const totalSteps = barSteps(bar);
  const xOf = (step: number): number => geom.leftPad + (step / totalSteps) * geom.usable;
  const parts: string[] = [];

  const handSteps = new Map<number, HandStep>();
  const kickNotes: Note[] = [];
  for (const lineData of bar.lines) {
    if (lineData.voice === 'kick') {
      kickNotes.push(...lineData.notes);
      continue;
    }
    for (const n of lineData.notes) {
      const cur = handSteps.get(n.step) ?? {};
      if (lineData.voice === 'hat') cur.hat = n;
      else if (lineData.voice === 'snare') cur.snare = n;
      else if (lineData.voice === 'tom') cur.tom = n;
      handSteps.set(n.step, cur);
    }
  }

  const beamItems: BeamItem[] = [];
  const sortedSteps = [...handSteps.keys()].sort((a, b) => a - b);
  for (const step of sortedSteps) {
    const hs = handSteps.get(step)!;
    const x = xOf(step);
    const ys: number[] = [];

    if (hs.hat) {
      const y = KIT_Y.hat;
      ys.push(y);
      parts.push(line(x - 3.6, y - 3.6, x + 3.6, y + 3.6, INK, 1.6, 'round'));
      parts.push(line(x + 3.6, y - 3.6, x - 3.6, y + 3.6, INK, 1.6, 'round'));
    }
    if (hs.snare) {
      const y = KIT_Y.snare;
      ys.push(y);
      parts.push(`<ellipse cx="${r(x)}" cy="${y}" rx="4.6" ry="3.3" transform="rotate(-20 ${r(x)} ${y})" fill="${INK}"/>`);
    }
    if (hs.tom) {
      const y = KIT_Y.tom;
      ys.push(y);
      parts.push(`<ellipse cx="${r(x)}" cy="${y}" rx="4.6" ry="3.3" transform="rotate(-20 ${r(x)} ${y})" fill="${INK}"/>`);
    }

    const topY = Math.min(...ys);
    const bottomY = Math.max(...ys);
    const top = topY - 32;
    parts.push(line(x + 4, bottomY - 2, x + 4, top, INK, 1.4));

    // The shortest hand note on this step decides beaming (hi-hat 8ths, snare 16ths, a tom fill...).
    let beamLevel = 0;
    for (const candidate of [hs.hat, hs.snare, hs.tom]) {
      if (!candidate) continue;
      const shape = beamInfo(noteDurBeats(bar, candidate.durSteps));
      const level = shape.triplet ? 0 : shape.beamLevel;
      if (level > beamLevel) beamLevel = level;
    }
    beamItems.push({ step, x, stemTop: top, beamLevel });
  }

  const byBeat = new Map<number, BeamItem[]>();
  for (const it of beamItems) {
    if (it.beamLevel <= 0) continue;
    const beat = beamGroupIndex(bar, it.step);
    const arr = byBeat.get(beat) ?? [];
    arr.push(it);
    byBeat.set(beat, arr);
  }
  for (const group of byBeat.values()) {
    parts.push(...beamStrings(group, false));
  }

  for (const n of kickNotes) {
    const x = xOf(n.step);
    const y = KIT_Y.kick;
    parts.push(`<ellipse cx="${r(x)}" cy="${y}" rx="4.6" ry="3.3" transform="rotate(-20 ${r(x)} ${y})" fill="${INK}"/>`);
    parts.push(line(x - 4, y + 2, x - 4, y + 28, INK, 1.4));
  }

  return parts;
}

function playheadRect(): string {
  return `<rect class="playhead" x="0" y="4" width="12" height="100" rx="4" opacity="0" transform="translate(-50,0)"></rect>`;
}

function barSvg(bar: Bar, mode: 'pad' | 'kit', geom: BarGeom): string {
  const parts = staffBase(bar, mode, geom);
  parts.push(...(mode === 'pad' ? renderPadNotes(bar, geom) : renderKitNotes(bar, geom)));
  parts.push(playheadRect());
  return `<svg viewBox="0 0 ${geom.width} ${VIEW_H}" role="img" aria-label="Exercise notation">${parts.join('')}</svg>`;
}

export function legendFor(mode: 'pad' | 'kit'): string {
  if (mode === 'kit') {
    return '<span><b>×</b> hi-hat</span><span><b>●</b> snare</span><span><b>●</b> tom</span><span><b>●</b> kick (stem down)</span>';
  }
  return '<span><b>R / L</b> sticking</span><span><b>&gt;</b> accent</span><span>letters below the line are hands</span>';
}

export class NotationView {
  private container: HTMLElement | null = null;
  private geoms: BarGeom[] = [];

  mount(container: HTMLElement, ex: Exercise): void {
    this.container = container;
    this.geoms = ex.bars.map(barGeom);
    container.innerHTML = ex.bars
      .map((bar, i) => {
        const geom = this.geoms[i];
        return `<div class="bar" data-bar="${i}" style="flex: 0 1 ${geom.width}px; max-width: 100%;">${barSvg(bar, ex.mode, geom)}</div>`;
      })
      .join('');
  }

  setPlayhead(bar: number | null, progress: number): void {
    if (!this.container) return;
    const svgs = this.container.querySelectorAll<SVGSVGElement>('.bar svg');
    svgs.forEach((svg, i) => {
      const ph = svg.querySelector<SVGRectElement>('.playhead');
      if (!ph) return;
      if (bar === null || i !== bar) {
        ph.setAttribute('opacity', '0');
        return;
      }
      const geom = this.geoms[i];
      const x = geom.leftPad + Math.min(1, Math.max(0, progress)) * geom.usable;
      ph.setAttribute('opacity', '0.22');
      ph.setAttribute('transform', `translate(${(x - 6).toFixed(2)},0)`);
    });
  }

  clearPlayhead(): void {
    this.setPlayhead(null, 0);
  }
}
