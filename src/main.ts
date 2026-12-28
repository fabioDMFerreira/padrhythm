import './styles.css';
import { AudioEngine, type FrameState, type Mode, type PlanOptions, type TapSummary } from './audio';
import { NotationView, legendFor } from './notation';
import { EXERCISES, PATHS, exercisesForPath } from './patterns';
import { loadStore, saveStore, type Settings } from './storage';
import type { Exercise } from './types';

const $ = <T extends HTMLElement>(selector: string): T => {
  const el = document.querySelector<T>(selector);
  if (!el) throw new Error(`Missing element ${selector}`);
  return el;
};

const app = $('#app');

app.innerHTML = `
<header class="topbar">
  <div class="brand">
    <div class="brand-mark" aria-hidden="true"><i></i></div>
    <div>
      <h1>PadRhythm</h1>
      <p>Practice-pad rhythm trainer</p>
    </div>
  </div>
  <div class="top-actions">
    <button id="install-btn" class="btn-ghost" hidden>Install</button>
    <button id="settings-btn" class="btn-ghost icon-only" aria-label="Settings">
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><line x1="4" y1="7" x2="20" y2="7"/><circle cx="9" cy="7" r="2.4"/><line x1="4" y1="17" x2="20" y2="17"/><circle cx="15" cy="17" r="2.4"/></svg>
    </button>
  </div>
</header>
<main>
  <section class="card">
    <div class="paths" id="paths" role="tablist" aria-label="Exercise path"></div>
    <div class="ex-head">
      <button class="nav-btn" id="ex-prev" aria-label="Previous exercise">‹</button>
      <div class="ex-titles">
        <h2 id="ex-title"></h2>
        <div class="ex-sub" id="ex-sub"></div>
      </div>
      <button class="nav-btn" id="ex-next" aria-label="Next exercise">›</button>
    </div>
    <div class="pills" id="ex-pills" aria-label="Exercises in this path"></div>
    <p class="desc" id="ex-desc"></p>
    <div class="notation-wrap" id="notation-wrap">
      <div class="bars" id="notation"></div>
      <div class="legend" id="legend"></div>
    </div>
  </section>

  <section class="card practice-card">
    <div class="tabs" id="mode-tabs" role="tablist" aria-label="Practice mode">
      <button data-mode="play" role="tab">Play along</button>
      <button data-mode="echo" role="tab">Listen &amp; repeat</button>
      <button data-mode="tap" role="tab">Tap</button>
    </div>
    <div class="mode-note" id="mode-note"></div>
    <div class="tap-panel" id="tap-panel" hidden>
      <button id="tap-btn" class="tap-btn" aria-label="Tap the rhythm">TAP</button>
      <div class="tap-feedback" id="tap-feedback">Hit TAP on every note</div>
      <div class="tap-summary" id="tap-summary"></div>
    </div>
    <div class="transport">
      <button id="play-btn" class="play-btn" aria-label="Play">▶</button>
      <div class="bpm-box">
        <button id="bpm-down" class="step-btn" aria-label="Slower">−</button>
        <div class="bpm-read"><span id="bpm-value">80</span><small>BPM</small></div>
        <button id="bpm-up" class="step-btn" aria-label="Faster">+</button>
      </div>
      <button id="clean-btn" class="clean-btn" title="I played it cleanly — raise the tempo">✓ +4</button>
    </div>
    <div class="status-row">
      <div class="status" id="status">Ready</div>
      <div class="loop-pill" id="loop-pill"></div>
    </div>
    <div class="progress-track"><div class="progress-fill" id="progress-fill"></div></div>
    <div class="hint" id="hint"></div>
  </section>
</main>
<dialog id="settings-dialog" class="sheet">
  <form method="dialog" class="sheet-body">
    <h3>Settings</h3>
    <label class="slider-row"><span>Click volume</span><input type="range" id="set-click" min="0" max="1" step="0.05"></label>
    <label class="slider-row"><span>Pattern volume</span><input type="range" id="set-pattern" min="0" max="1" step="0.05"></label>
    <label class="check-row"><input type="checkbox" id="set-countin"><span>Count-in bar before each loop</span></label>
    <label class="check-row"><input type="checkbox" id="set-hear"><span>Play the pattern sound while you play along</span></label>
    <label class="check-row"><input type="checkbox" id="set-clickgap"><span>Echo mode: keep the click during your bar</span></label>
    <label class="check-row"><input type="checkbox" id="set-hideecho"><span>Echo mode: hide the notation during your bar (ears only)</span></label>
    <div class="sheet-actions">
      <button type="button" id="reset-progress" class="btn-ghost danger">Reset progress</button>
      <button class="btn-primary" value="close">Done</button>
    </div>
    <p class="about">PadRhythm v0.1 · offline PWA · no account, no subscription. Install it to your home screen for full-screen play.</p>
  </form>
</dialog>
`;

// ------------------------------ elements ------------------------------
const pathsEl = $('#paths');
const pillsEl = $('#ex-pills');
const titleEl = $('#ex-title');
const subEl = $('#ex-sub');
const descEl = $('#ex-desc');
const notationEl = $('#notation');
const notationWrap = $('#notation-wrap');
const legendEl = $('#legend');
const modeTabs = $('#mode-tabs');
const modeNote = $('#mode-note');
const tapPanel = $('#tap-panel');
const tapBtn = $('#tap-btn');
const tapFeedback = $('#tap-feedback');
const tapSummaryEl = $('#tap-summary');
const playBtn = $('#play-btn');
const bpmValueEl = $('#bpm-value');
const cleanBtn = $('#clean-btn') as HTMLButtonElement;
const statusEl = $('#status');
const loopPill = $('#loop-pill');
const progressFill = $('#progress-fill');
const hintEl = $('#hint');
const settingsDialog = $('#settings-dialog') as HTMLDialogElement;
const installBtn = $('#install-btn');

// ------------------------------ state ------------------------------
const store = loadStore();
const engine = new AudioEngine();
engine.setVolumes(store.settings.clickVolume, store.settings.patternVolume);
const view = new NotationView();

const urlParams = new URLSearchParams(location.search);
const queryEx = EXERCISES.find((e) => e.id === urlParams.get('ex'));
let ex: Exercise = queryEx ?? EXERCISES.find((e) => e.id === store.lastExerciseId) ?? EXERCISES[0];
const queryMode = urlParams.get('mode');
let mode: Mode = queryMode === 'echo' || queryMode === 'tap' ? queryMode : 'play';
let playing = false;
let bpm = initialBpm(ex);

function minBpmFor(e: Exercise): number {
  return Math.max(30, e.startBpm - 30);
}

function initialBpm(e: Exercise): number {
  const best = store.progress[e.id]?.bestBpm;
  const raw = best ?? e.startBpm;
  return Math.min(e.maxBpm, Math.max(minBpmFor(e), raw));
}

function save(): void {
  saveStore(store);
}

// ------------------------------ rendering ------------------------------
function renderPaths(): void {
  pathsEl.innerHTML = PATHS.map(
    (p) => `<button class="path-chip${p === ex.path ? ' active' : ''}" data-path="${p}" role="tab" aria-selected="${p === ex.path}">${p}</button>`
  ).join('');
}

function renderPills(): void {
  const list = exercisesForPath(ex.path);
  pillsEl.innerHTML = list
    .map((item, i) => {
      const best = store.progress[item.id]?.bestBpm ?? 0;
      const done = best >= item.targetBpm;
      const active = item.id === ex.id;
      return `<button class="pill${active ? ' active' : ''}${done ? ' done' : ''}" data-id="${item.id}" aria-label="${item.title}" title="${item.title}">${done ? '✓' : i + 1}</button>`;
    })
    .join('');
}

function renderModeNote(): void {
  const toggle = (key: keyof Settings, label: string): string =>
    `<label class="mini-check"><input type="checkbox" data-setting="${key}" ${store.settings[key] ? 'checked' : ''}><span>${label}</span></label>`;
  if (mode === 'play') {
    modeNote.innerHTML = `<span>Play it on your pad with the click. Clean loop? Hit <b>✓ +4</b> to climb.</span>${toggle('hearPattern', 'hear pattern')}${toggle('countIn', 'count-in')}`;
  } else if (mode === 'echo') {
    modeNote.innerHTML = `<span>Listen to one loop, then echo it back on your pad.</span>${toggle('clickInGap', 'click in my bar')}${toggle('hideEchoNotation', 'blur notation in my bar')}${toggle('countIn', 'count-in')}`;
  } else {
    modeNote.innerHTML = `<span>No pad handy? Tap the rhythm on screen; each tap is scored against the notes.</span>`;
  }
}

function updateBpmUi(): void {
  bpmValueEl.textContent = String(bpm);
  const prog = store.progress[ex.id];
  const best = prog?.bestBpm;
  const parts: string[] = [];
  parts.push(`Target ${ex.targetBpm} BPM`);
  if (best) parts.push(`Best ${best}`);
  if (prog?.clean) parts.push(`${prog.clean} clean`);
  if (best !== undefined && best >= ex.targetBpm) parts.push('Target reached 🎉');
  else parts.push('Tap ✓ +4 after a clean loop');
  hintEl.textContent = parts.join(' · ');
  cleanBtn.disabled = bpm >= ex.maxBpm;
}

function renderExercise(): void {
  const list = exercisesForPath(ex.path);
  const index = list.findIndex((e) => e.id === ex.id);
  titleEl.textContent = ex.title;
  subEl.textContent = `${ex.path} · ${index + 1}/${list.length} · start ${ex.startBpm} → target ${ex.targetBpm} BPM`;
  descEl.textContent = ex.description;
  legendEl.innerHTML = legendFor(ex.mode);
  renderPaths();
  renderPills();
  renderModeNote();
  view.mount(notationEl, ex);
  notationWrap.classList.remove('hidden-notation');
  updateBpmUi();
}

function renderModeTabs(): void {
  modeTabs.querySelectorAll<HTMLButtonElement>('button').forEach((btn) => {
    const active = btn.dataset.mode === mode;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  tapPanel.hidden = mode !== 'tap';
  renderModeNote();
}

// ------------------------------ transport ------------------------------
function planOptions(): PlanOptions {
  return {
    mode,
    bpm,
    countIn: store.settings.countIn,
    hearPattern: mode === 'play' ? store.settings.hearPattern : true,
    clickInGap: store.settings.clickInGap,
  };
}

async function startAudio(): Promise<void> {
  const opts = planOptions();
  await engine.play(ex, opts);
  playing = true;
  playBtn.textContent = '❚❚';
  playBtn.setAttribute('aria-label', 'Stop');
  notationWrap.classList.remove('hidden-notation');
}

function stopAudio(): void {
  engine.stop();
  playing = false;
  playBtn.textContent = '▶';
  playBtn.setAttribute('aria-label', 'Play');
  view.clearPlayhead();
  notationWrap.classList.remove('hidden-notation');
  statusEl.textContent = 'Ready';
  loopPill.textContent = '';
  progressFill.style.width = '0%';
}

async function restartAudio(): Promise<void> {
  engine.stop();
  playing = false;
  if (mode === 'tap') tapSummaryEl.textContent = '';
  await startAudio();
}

async function togglePlay(): Promise<void> {
  if (playing) {
    stopAudio();
    return;
  }
  await startAudio();
}

function setBpm(next: number, restart = true): void {
  const clamped = Math.min(ex.maxBpm, Math.max(minBpmFor(ex), next));
  if (clamped === bpm) return;
  bpm = clamped;
  updateBpmUi();
  if (playing && restart) void restartAudio();
}

function markClean(): void {
  const old = bpm;
  const next = Math.min(ex.maxBpm, bpm + 4);
  bpm = next;
  const prev = store.progress[ex.id] ?? { bestBpm: 0, clean: 0 };
  store.progress[ex.id] = { bestBpm: Math.max(prev.bestBpm, bpm), clean: prev.clean + 1 };
  save();
  updateBpmUi();
  renderPills();
  if (playing) void restartAudio();
  if (old < ex.targetBpm && bpm >= ex.targetBpm) {
    statusEl.textContent = `Target ${ex.targetBpm} BPM reached 🎉`;
  }
}

function selectExercise(next: Exercise): void {
  if (next.id === ex.id) return;
  if (playing) stopAudio();
  ex = next;
  bpm = initialBpm(ex);
  store.lastExerciseId = ex.id;
  save();
  notationWrap.classList.remove('hidden-notation');
  renderExercise();
}

// ------------------------------ frame loop ------------------------------
function renderFrame(f: FrameState): void {
  if (!f.playing) return;
  let text = 'Get ready';
  if (f.section === 'countin') text = 'Count-in — get ready';
  else if (f.section === 'play') text = mode === 'play' ? 'Play along' : mode === 'echo' ? 'Listen' : 'Tap the pattern';
  else if (f.section === 'gap') text = 'Your turn — play it back!';
  statusEl.textContent = text;
  loopPill.textContent = f.loop > 0 ? `Loop ${f.loop}` : '';

  const showHead = f.section === 'play' || f.section === 'gap';
  view.setPlayhead(showHead ? f.bar : null, f.progress);
  const hideNotation = mode === 'echo' && store.settings.hideEchoNotation && f.section === 'gap';
  notationWrap.classList.toggle('hidden-notation', hideNotation);
  progressFill.style.width = `${Math.round(Math.min(1, Math.max(0, f.cycleProgress)) * 100)}%`;
}

function rafLoop(): void {
  if (playing) renderFrame(engine.frame());
  requestAnimationFrame(rafLoop);
}
requestAnimationFrame(rafLoop);

// ------------------------------ events ------------------------------
pathsEl.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('.path-chip');
  if (!btn?.dataset.path) return;
  const first = exercisesForPath(btn.dataset.path)[0];
  if (first) selectExercise(first);
});

pillsEl.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('.pill');
  const target = EXERCISES.find((item) => item.id === btn?.dataset.id);
  if (target) selectExercise(target);
});

$('#ex-prev').addEventListener('click', () => {
  const idx = EXERCISES.indexOf(ex);
  selectExercise(EXERCISES[(idx - 1 + EXERCISES.length) % EXERCISES.length]);
});

$('#ex-next').addEventListener('click', () => {
  const idx = EXERCISES.indexOf(ex);
  selectExercise(EXERCISES[(idx + 1) % EXERCISES.length]);
});

modeTabs.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-mode]');
  const next = btn?.dataset.mode as Mode | undefined;
  if (!next || next === mode) return;
  mode = next;
  tapFeedback.textContent = 'Hit TAP on every note';
  tapSummaryEl.textContent = '';
  tapBtn.className = 'tap-btn';
  renderModeTabs();
  if (playing) void restartAudio();
});

playBtn.addEventListener('click', () => {
  void togglePlay();
});

$('#bpm-down').addEventListener('click', () => setBpm(bpm - 4));
$('#bpm-up').addEventListener('click', () => setBpm(bpm + 4));
cleanBtn.addEventListener('click', markClean);

modeNote.addEventListener('change', (e) => {
  const input = e.target as HTMLInputElement;
  const key = input.dataset.setting as keyof Settings | undefined;
  if (!key) return;
  (store.settings[key] as boolean) = input.checked;
  save();
  if (playing && (key === 'hearPattern' || key === 'clickInGap' || key === 'countIn')) void restartAudio();
});

// Tap mode
tapBtn.addEventListener('pointerdown', (e) => {
  if (!playing || mode !== 'tap') return;
  e.preventDefault();
  const feedback = engine.tap();
  tapBtn.classList.remove('perfect', 'good', 'off');
  if (!feedback) {
    tapFeedback.textContent = '—';
    return;
  }
  const abs = Math.abs(feedback.deltaMs);
  const rounded = Math.round(feedback.deltaMs);
  const sign = rounded > 0 ? '+' : '';
  let label: string;
  let kind: 'perfect' | 'good' | 'off';
  if (abs <= 45) {
    label = 'Perfect';
    kind = 'perfect';
  } else if (abs <= 100) {
    label = 'Good';
    kind = 'good';
  } else {
    label = 'Off';
    kind = 'off';
  }
  const direction = feedback.deltaMs > 12 ? 'late' : feedback.deltaMs < -12 ? 'early' : 'on time';
  tapFeedback.textContent = `${label} · ${direction} ${sign}${rounded} ms`;
  tapBtn.classList.add(kind);
});

engine.onTapSummary = (summary: TapSummary) => {
  if (mode !== 'tap') return;
  if (summary.hits === 0) {
    tapSummaryEl.textContent = `Loop ${summary.loop}: no taps registered — hit TAP with each note.`;
    return;
  }
  const bias = Math.round(summary.biasMs);
  const biasWord = Math.abs(bias) <= 12 ? 'centered' : bias > 0 ? 'leaning late' : 'leaning early';
  const sign = bias > 0 ? '+' : '';
  tapSummaryEl.textContent = `Loop ${summary.loop}: ${summary.hits}/${summary.total} taps · avg ±${Math.round(summary.avgAbsMs)} ms · bias ${sign}${bias} ms (${biasWord}) · ${summary.perfect} perfect, ${summary.good} good`;
};

// Settings
$('#settings-btn').addEventListener('click', () => {
  const s = store.settings;
  ($('#set-click') as HTMLInputElement).value = String(s.clickVolume);
  ($('#set-pattern') as HTMLInputElement).value = String(s.patternVolume);
  ($('#set-countin') as HTMLInputElement).checked = s.countIn;
  ($('#set-hear') as HTMLInputElement).checked = s.hearPattern;
  ($('#set-clickgap') as HTMLInputElement).checked = s.clickInGap;
  ($('#set-hideecho') as HTMLInputElement).checked = s.hideEchoNotation;
  settingsDialog.showModal();
});

$('#set-click').addEventListener('input', (e) => {
  store.settings.clickVolume = Number((e.target as HTMLInputElement).value);
  engine.setVolumes(store.settings.clickVolume, store.settings.patternVolume);
  save();
});

$('#set-pattern').addEventListener('input', (e) => {
  store.settings.patternVolume = Number((e.target as HTMLInputElement).value);
  engine.setVolumes(store.settings.clickVolume, store.settings.patternVolume);
  save();
});

function bindSetting(id: string, key: keyof Settings): void {
  $(`#${id}`).addEventListener('change', (e) => {
    const checked = (e.target as HTMLInputElement).checked;
    (store.settings[key] as boolean) = checked;
    save();
    renderModeNote();
    if (playing && (key === 'countIn' || key === 'hearPattern' || key === 'clickInGap')) void restartAudio();
  });
}
bindSetting('set-countin', 'countIn');
bindSetting('set-hear', 'hearPattern');
bindSetting('set-clickgap', 'clickInGap');
bindSetting('set-hideecho', 'hideEchoNotation');

$('#reset-progress').addEventListener('click', () => {
  if (!confirm('Reset all best tempos and clean counts?')) return;
  store.progress = {};
  save();
  bpm = initialBpm(ex);
  renderExercise();
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden && playing) stopAudio();
});

// PWA install prompt
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}
let deferredPrompt: BeforeInstallPromptEvent | null = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e as BeforeInstallPromptEvent;
  installBtn.hidden = false;
});
installBtn.addEventListener('click', async () => {
  if (!deferredPrompt) return;
  await deferredPrompt.prompt();
  await deferredPrompt.userChoice;
  deferredPrompt = null;
  installBtn.hidden = true;
});
window.addEventListener('appinstalled', () => {
  installBtn.hidden = true;
});

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {
      // offline support is best-effort
    });
  });
}

// ------------------------------ init ------------------------------
renderExercise();
renderModeTabs();
