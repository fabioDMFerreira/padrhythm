import './styles.css';
import { AudioEngine, type FrameState, type Mode, type PlanOptions, type TapSummary } from './audio';
import { NotationView, legendFor } from './notation';
import { EXERCISES, PATHS, exercisesForPath } from './patterns';
import {
  LEVEL_TITLES,
  allPathProgress,
  buildActivity,
  bumpStreak,
  effectiveStreak,
  formatDuration,
  localDayString,
  overallProgress,
  pathProgress,
  recommendedNext,
  starsFor,
  starsText,
  tiersFor,
  type Stars,
} from './progression';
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
    <button id="progress-btn" class="btn-ghost level-chip" aria-label="Progress, levels and stars" title="Progress and levels"><b id="hdr-level">Lv 1</b><span id="hdr-stars">★ 0</span></button>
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
    <button id="next-up" class="next-up" hidden></button>
    <p class="desc" id="ex-desc"></p>
    <div class="notation-wrap" id="notation-wrap">
      <div class="bars" id="notation"></div>
      <div class="legend" id="legend"></div>
    </div>
  </section>

  <section class="card practice-card">
    <div class="tabs" id="mode-tabs" role="tablist" aria-label="Practice mode">
      <button data-mode="play" role="tab" title="Play along with the click">Play along</button>
      <button data-mode="echo" role="tab" title="Listen &amp; repeat (gap mode)">Echo</button>
      <button data-mode="tap" role="tab" title="Tap the rhythm on screen">Tap</button>
      <button data-mode="mic" role="tab" title="Microphone hears your pad hits">Mic pad</button>
    </div>
    <div class="mode-note" id="mode-note"></div>
    <div class="tap-panel" id="tap-panel" hidden>
      <button id="tap-btn" class="tap-btn" aria-label="Tap the rhythm">TAP</button>
      <div class="tap-feedback" id="tap-feedback">Hit TAP on every note</div>
      <div class="tap-summary" id="tap-summary"></div>
    </div>
    <div class="tap-panel" id="mic-panel" hidden>
      <div class="mic-controls">
        <button id="mic-enable-btn" class="btn-ghost">Enable mic</button>
        <button id="mic-calibrate-btn" class="btn-ghost" hidden>Calibrate</button>
        <button id="mic-offset-btn" class="btn-ghost" hidden>Reset offset</button>
        <span class="mic-dot" id="mic-dot" aria-hidden="true"></span>
      </div>
      <div class="mic-meter" id="mic-meter" aria-hidden="true"><i></i></div>
      <div class="mic-status" id="mic-status">Microphone is off.</div>
      <div class="tap-feedback" id="mic-feedback">Put your pad near the phone and hit it on every note.</div>
      <div class="tap-summary" id="mic-summary"></div>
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
    <label class="check-row"><input type="checkbox" id="set-wake"><span>Keep the screen awake while practising</span></label>
    <label class="slider-row">
      <span>Pad / snare sound</span>
      <select id="set-sound">
        <option value="pad">Practice pad</option>
        <option value="snare">Snare drum</option>
      </select>
    </label>
    <label class="slider-row">
      <span>Mic sensitivity</span>
      <select id="set-micsens">
        <option value="low">Low — noisy room</option>
        <option value="normal">Normal</option>
        <option value="high">High — quiet hits / far pad</option>
      </select>
    </label>
    <label class="check-row"><input type="checkbox" id="set-autotempo"><span>Mic mode: auto-tempo after each loop (≥85% on time → +4 BPM, &lt;50% → −4 BPM)</span></label>
    <p class="about" id="set-mic-offset"></p>
    <div class="sheet-actions">
      <button type="button" id="reset-progress" class="btn-ghost danger">Reset progress</button>
      <button class="btn-primary" value="close">Done</button>
    </div>
    <p class="about">PadRhythm v0.4.0 · offline PWA · no account, no subscription. Install it to your home screen for full-screen play.</p>
  </form>
</dialog>
<dialog id="progress-dialog" class="sheet sheet-wide">
  <div class="sheet-body">
    <div class="progress-head">
      <div class="lvl-badge" id="prog-level-badge">Lv 1</div>
      <div class="progress-head-text">
        <h3 id="prog-level-title">First Stroke</h3>
        <div class="prog-sub" id="prog-level-sub"></div>
      </div>
    </div>
    <div class="progress-track big"><div class="progress-fill" id="prog-level-fill"></div></div>
    <div class="stat-grid" id="prog-stats"></div>
    <button id="prog-next-btn" class="btn-primary wide" type="button"></button>
    <div id="prog-activity" class="activity"></div>
    <div id="prog-paths" class="prog-paths"></div>
    <div class="sheet-actions"><span></span><button type="button" id="prog-close" class="btn-primary">Done</button></div>
  </div>
</dialog>
<div id="toast" class="toast" role="status" aria-live="polite"></div>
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
const micPanel = $('#mic-panel');
const micEnableBtn = $('#mic-enable-btn') as HTMLButtonElement;
const micCalibrateBtn = $('#mic-calibrate-btn') as HTMLButtonElement;
const micOffsetBtn = $('#mic-offset-btn') as HTMLButtonElement;
const micStatusEl = $('#mic-status');
const micFeedbackEl = $('#mic-feedback');
const micSummaryEl = $('#mic-summary');
const micMeterFill = document.querySelector<HTMLElement>('#mic-meter i')!;
const micDot = $('#mic-dot');
const playBtn = $('#play-btn');
const bpmValueEl = $('#bpm-value');
const cleanBtn = $('#clean-btn') as HTMLButtonElement;
const statusEl = $('#status');
const loopPill = $('#loop-pill');
const progressFill = $('#progress-fill');
const hintEl = $('#hint');
const settingsDialog = $('#settings-dialog') as HTMLDialogElement;
const installBtn = $('#install-btn');
const nextUpBtn = $('#next-up') as HTMLButtonElement;
const toastEl = $('#toast');
const progressDialog = $('#progress-dialog') as HTMLDialogElement;
const hdrLevelEl = $('#hdr-level');
const hdrStarsEl = $('#hdr-stars');
const progLevelBadge = $('#prog-level-badge');
const progLevelTitle = $('#prog-level-title');
const progLevelSub = $('#prog-level-sub');
const progLevelFill = $('#prog-level-fill');
const progStatsEl = $('#prog-stats');
const progNextBtn = $('#prog-next-btn') as HTMLButtonElement;
const progActivityEl = $('#prog-activity');
const progPathsEl = $('#prog-paths');

// ------------------------------ state ------------------------------
const store = loadStore();
const engine = new AudioEngine();
engine.setVolumes(store.settings.clickVolume, store.settings.patternVolume);
engine.setMicSensitivity(store.settings.micSensitivity);
engine.setCalibrationOffsetMs(store.settings.micOffsetMs);
engine.setPatternSound(store.settings.patternSound);
const view = new NotationView();

// Screen Wake Lock: keeps the phone awake while practising.
let wakeLock: WakeLockSentinel | null = null;

async function acquireWakeLock(): Promise<void> {
  if (!store.settings.keepAwake || wakeLock) return;
  if (!('wakeLock' in navigator)) return;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.addEventListener('release', () => {
      wakeLock = null;
    });
  } catch {
    // denied or unsupported — practice still works, the screen may just dim
  }
}

function releaseWakeLock(): void {
  if (!wakeLock) return;
  const lock = wakeLock;
  wakeLock = null;
  lock.release().catch(() => {});
}

const urlParams = new URLSearchParams(location.search);
const queryEx = EXERCISES.find((e) => e.id === urlParams.get('ex'));
let ex: Exercise = queryEx ?? EXERCISES.find((e) => e.id === store.lastExerciseId) ?? EXERCISES[0];
const queryMode = urlParams.get('mode');
let mode: Mode = queryMode === 'echo' || queryMode === 'tap' || queryMode === 'mic' ? queryMode : 'play';
let playing = false;
let calibrating = false;
let micErr = '';
let micLevel = 0;
let sessionStartedAt: number | null = null;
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
function updateHeaderLevel(): void {
  const ov = overallProgress(store);
  hdrLevelEl.textContent = `Lv ${ov.level}`;
  hdrStarsEl.textContent = `★ ${ov.stars}`;
  $('#progress-btn').setAttribute('title', `Level ${ov.level} — ${ov.title} · ${ov.stars}/${ov.maxStars} ★`);
}

function renderPaths(): void {
  const byPath = new Map(allPathProgress(store).map((pp) => [pp.path, pp]));
  pathsEl.innerHTML = PATHS.map((p) => {
    const pp = byPath.get(p)!;
    return `<button class="path-chip${p === ex.path ? ' active' : ''}" data-path="${p}" role="tab" aria-selected="${p === ex.path}" title="${p} — Lv ${pp.level}, ${pp.earned}/${pp.total} ★"><span>${p}</span><i class="chip-lv">Lv ${pp.level}</i></button>`;
  }).join('');
}

function renderPills(): void {
  const list = exercisesForPath(ex.path);
  pillsEl.innerHTML = list
    .map((item, i) => {
      const best = store.progress[item.id]?.bestBpm ?? 0;
      const stars = starsFor(item, store.progress[item.id]?.bestBpm);
      const active = item.id === ex.id;
      return `<button class="pill stars-${stars}${active ? ' active' : ''}" data-id="${item.id}" aria-label="${item.title}, ${stars} of 3 stars" title="${item.title} — ${starsText(stars)}${best ? ` · best ${best} BPM` : ''}">${i + 1}</button>`;
    })
    .join('');
}

function renderNextUp(): void {
  const rec = recommendedNext(store, ex);
  if (!rec || rec.id === ex.id) {
    nextUpBtn.hidden = true;
    return;
  }
  const stars = starsFor(rec, store.progress[rec.id]?.bestBpm);
  nextUpBtn.hidden = false;
  nextUpBtn.dataset.id = rec.id;
  nextUpBtn.innerHTML = `Up next · <b>${rec.title}</b> <span class="stars s${stars}">${starsText(stars)}</span> →`;
}

function renderModeNote(): void {
  const toggle = (key: keyof Settings, label: string): string =>
    `<label class="mini-check"><input type="checkbox" data-setting="${key}" ${store.settings[key] ? 'checked' : ''}><span>${label}</span></label>`;
  if (mode === 'play') {
    modeNote.innerHTML = `<span>Drum pattern and click play together — join in on your pad. Clean loop? Hit <b>✓ +4</b> to climb.</span>${toggle('hearPattern', 'hear pattern')}${toggle('countIn', 'count-in')}`;
  } else if (mode === 'echo') {
    modeNote.innerHTML = `<span>Listen to one loop, then echo it back on your pad.</span>${toggle('clickInGap', 'click in my bar')}${toggle('hideEchoNotation', 'blur notation in my bar')}${toggle('countIn', 'count-in')}`;
  } else if (mode === 'tap') {
    modeNote.innerHTML = `<span>No pad handy? Tap the rhythm on screen; each tap is scored against the notes.</span>`;
  } else {
    modeNote.innerHTML = `<span>Hit the pad on every note — the mic hears each hit and scores it early/late. Click only here (no pattern sound); use headphones so the click doesn't leak in.</span>${toggle('autoTempo', 'auto-tempo')}${toggle('countIn', 'count-in')}`;
  }
}

function nextStarLabel(e: Exercise, stars: Stars): string {
  const t = tiersFor(e);
  if (stars === 0) return `next ★ at ${t.target} BPM`;
  if (stars === 1) return `next ★★ at ${t.mid} BPM`;
  if (stars === 2) return `next ★★★ at ${t.max} BPM`;
  return 'all ★★★ earned';
}

function updateBpmUi(): void {
  bpmValueEl.textContent = String(bpm);
  const prog = store.progress[ex.id];
  const best = prog?.bestBpm;
  const stars = starsFor(ex, best);
  const parts: string[] = [];
  parts.push(`<span class="stars s${stars}">${starsText(stars)}</span>`);
  parts.push(best ? `Best ${best} BPM` : `Start ${ex.startBpm} BPM`);
  parts.push(nextStarLabel(ex, stars));
  if (prog?.clean) parts.push(`${prog.clean} clean`);
  hintEl.innerHTML = parts.join(' · ');
  cleanBtn.disabled = bpm >= ex.maxBpm;
}

function updateExerciseSub(): void {
  const list = exercisesForPath(ex.path);
  const index = list.findIndex((e) => e.id === ex.id);
  const pp = pathProgress(ex.path, store);
  subEl.textContent = `${ex.path} Lv ${pp.level} · exercise ${index + 1}/${list.length} · ${ex.startBpm}→${ex.targetBpm} BPM`;
}

function renderExercise(): void {
  titleEl.textContent = ex.title;
  updateExerciseSub();
  descEl.textContent = ex.description;
  legendEl.innerHTML = legendFor(ex.mode);
  renderPaths();
  renderPills();
  renderNextUp();
  renderModeNote();
  view.mount(notationEl, ex);
  notationWrap.classList.remove('hidden-notation');
  updateBpmUi();
  updateHeaderLevel();
}

// ------------------------------ levels & progress UI ------------------------------
let toastTimer = 0;

function showToast(message: string): void {
  toastEl.textContent = message;
  toastEl.classList.add('show');
  window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => toastEl.classList.remove('show'), 3600);
}

function touchStreak(): void {
  const next = bumpStreak(store.stats, localDayString());
  store.stats = next;
  save();
}

function logDaily(deltaSeconds: number, cleanDelta: number): void {
  const day = localDayString();
  const daily = store.daily ?? {};
  const cur = daily[day] ?? { seconds: 0, clean: 0 };
  daily[day] = {
    seconds: cur.seconds + Math.max(0, Math.round(deltaSeconds)),
    clean: cur.clean + cleanDelta,
  };
  store.daily = daily;
}

function stopSessionTimer(): void {
  if (sessionStartedAt === null) return;
  const seconds = (performance.now() - sessionStartedAt) / 1000;
  sessionStartedAt = null;
  if (seconds < 1 || seconds > 7200) return;
  logDaily(seconds, 0);
  save();
}

function recordCleanResult(newBpm: number): void {
  const beforeStars = starsFor(ex, store.progress[ex.id]?.bestBpm);
  const beforeLevel = overallProgress(store).level;
  const prev = store.progress[ex.id] ?? { bestBpm: 0, clean: 0 };
  store.progress[ex.id] = { bestBpm: Math.max(prev.bestBpm, newBpm), clean: prev.clean + 1 };
  logDaily(0, 1);
  save();
  const afterStars = starsFor(ex, store.progress[ex.id].bestBpm);
  const afterLevel = overallProgress(store).level;
  updateBpmUi();
  updateExerciseSub();
  renderPills();
  renderPaths();
  renderNextUp();
  updateHeaderLevel();
  if (afterLevel > beforeLevel) {
    showToast(`Level up! Lv ${afterLevel} — ${LEVEL_TITLES[afterLevel - 1]} 🎉`);
  } else if (afterStars > beforeStars) {
    const suffix = afterStars === 3 ? ' — mastered!' : afterStars === 2 ? ' — two stars!' : ' — star earned!';
    showToast(`${starsText(afterStars)} · ${ex.title}${suffix}`);
  }
}

function renderProgressSheet(): void {
  const ov = overallProgress(store);
  progLevelBadge.textContent = `Lv ${ov.level}`;
  progLevelTitle.textContent = ov.title;
  progLevelSub.textContent =
    ov.nextLevelStars === null
      ? `Top level reached — every star collected (${ov.stars}/${ov.maxStars} ★)`
      : `${ov.toNext} ★ to Level ${ov.level + 1} — ${ov.nextLevelTitle} · ${ov.stars}/${ov.maxStars} ★ total`;
  progLevelFill.style.width = `${Math.round(ov.progressInLevel * 100)}%`;

  const streak = effectiveStreak(store.stats, localDayString());
  const cleanTotal = Object.values(store.progress).reduce((acc, p) => acc + p.clean, 0);
  progStatsEl.innerHTML = `
    <div class="stat"><b>${ov.stars}/${ov.maxStars}</b><span>Stars</span></div>
    <div class="stat"><b>${ov.passed}/${EXERCISES.length}</b><span>Passed</span></div>
    <div class="stat"><b>${ov.mastered}/${EXERCISES.length}</b><span>Mastered</span></div>
    <div class="stat" title="${cleanTotal} clean reps recorded"><b>${streak > 0 ? `🔥 ${streak}d` : '—'}</b><span>Streak</span></div>`;

  const rec = recommendedNext(store, ex);
  if (!rec) {
    progNextBtn.disabled = true;
    progNextBtn.removeAttribute('data-id');
    progNextBtn.textContent = 'All exercises mastered ★★★';
  } else {
    progNextBtn.disabled = false;
    progNextBtn.dataset.id = rec.id;
    progNextBtn.textContent = rec.id === ex.id ? `Continue: ${rec.title}` : `Up next: ${rec.title} →`;
  }

  const today = localDayString();
  const activity = buildActivity(store.daily, today);
  progActivityEl.innerHTML = `
    <div class="activity-head"><span>Last 14 days</span><span>${activity.weekSeconds > 0 ? `${formatDuration(activity.weekSeconds)} this week` : 'No practice logged yet'}</span></div>
    <div class="activity-bars" role="img" aria-label="Practice time over the last 14 days">
      ${activity.days.map((d) => `<div class="day${d.seconds > 0 ? ' has' : ''}${d.isToday ? ' today' : ''}" title="${d.day} — ${formatDuration(d.seconds)}"><i style="height:${d.heightPct}%"></i></div>`).join('')}
    </div>
    <div class="activity-labels">${activity.days.map((d) => `<span${d.isToday ? ' class="today"' : ''}>${d.weekday}</span>`).join('')}</div>
    <div class="activity-foot">${activity.totalSeconds > 0 ? `Total practice time: ${formatDuration(activity.totalSeconds)}` : 'Press ▶ on any exercise — practice time is logged per day.'}</div>`;

  progPathsEl.innerHTML = allPathProgress(store)
    .map((pp) => {
      const pct = Math.round((pp.earned / pp.total) * 100);
      const rows = pp.exercises
        .map((item, i) => {
          const current = item.ex.id === ex.id;
          return `<button type="button" class="prog-ex${current ? ' current' : ''}" data-id="${item.ex.id}">
            <span class="prog-ex-name">${i + 1}. ${item.ex.title}</span>
            <span class="stars s${item.stars}">${starsText(item.stars)}</span>
            <span class="prog-ex-best">${item.bestBpm ? `${item.bestBpm} BPM` : '—'}</span>
          </button>`;
        })
        .join('');
      return `<section class="prog-path">
        <div class="prog-path-head">
          <span class="prog-path-name">${pp.path}</span>
          <span class="badge">Lv ${pp.level}</span>
          <span class="prog-path-stars">${pp.earned}/${pp.total} ★ · ${pp.passed}/${pp.count} passed</span>
        </div>
        <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
        <div class="prog-ex-list">${rows}</div>
      </section>`;
    })
    .join('');
}

function renderModeTabs(): void {
  modeTabs.querySelectorAll<HTMLButtonElement>('button').forEach((btn) => {
    const active = btn.dataset.mode === mode;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  tapPanel.hidden = mode !== 'tap';
  micPanel.hidden = mode !== 'mic';
  renderModeNote();
  renderMicPanel();
}

// ------------------------------ microphone ------------------------------
async function enableMic(): Promise<boolean> {
  if (engine.micActive) {
    micErr = '';
    renderMicPanel();
    return true;
  }
  micErr = '';
  micStatusEl.textContent = 'Requesting microphone…';
  try {
    await engine.enableMic();
    renderMicPanel();
    return true;
  } catch (err) {
    micErr = err instanceof Error ? err.message : 'Microphone unavailable';
    renderMicPanel();
    return false;
  }
}

function disableMic(): void {
  if (engine.micActive) engine.disableMic();
  micLevel = 0;
  micMeterFill.style.width = '0%';
  micDot.className = 'mic-dot';
  renderMicPanel();
}

function renderMicPanel(): void {
  const active = engine.micActive;
  micEnableBtn.textContent = active ? 'Turn mic off' : 'Enable mic';
  micEnableBtn.disabled = calibrating;
  micCalibrateBtn.hidden = !active;
  micCalibrateBtn.disabled = calibrating;
  micOffsetBtn.hidden = store.settings.micOffsetMs === 0;
  micOffsetBtn.disabled = calibrating;
  if (calibrating) {
    micStatusEl.textContent = 'Calibrating — hit your pad on each click (8 clicks at 80 BPM).';
  } else if (micErr) {
    micStatusEl.textContent = `${micErr}. The mic needs HTTPS and microphone permission.`;
  } else if (active) {
    const offset = store.settings.micOffsetMs;
    const off = offset === 0 ? 'not calibrated yet' : `offset ${offset > 0 ? '+' : ''}${offset} ms`;
    micStatusEl.textContent = `Listening — ${off}. Use headphones so the click doesn't leak into the mic.`;
  } else {
    micStatusEl.textContent = 'Microphone is off. Enable it to let the app hear your pad hits.';
  }
  micEnableBtn.classList.toggle('active', active);
}

async function startCalibrationFlow(): Promise<void> {
  if (playing) stopAudio();
  calibrating = true;
  micSummaryEl.textContent = '';
  micFeedbackEl.textContent = 'Hit your pad on each click…';
  renderMicPanel();
  try {
    await engine.startCalibration();
    playing = true;
    playBtn.textContent = '❚❚';
    playBtn.setAttribute('aria-label', 'Stop');
    void acquireWakeLock();
  } catch (err) {
    calibrating = false;
    micErr = err instanceof Error ? err.message : 'Microphone unavailable';
    renderMicPanel();
    return;
  }
  renderMicPanel();
}

/** Splits a hit delta into the displayed label/kind/direction. */
function describeHit(deltaMs: number): { label: string; kind: 'perfect' | 'good' | 'off'; direction: string; signed: string } {
  const abs = Math.abs(deltaMs);
  const rounded = Math.round(deltaMs);
  const kind: 'perfect' | 'good' | 'off' = abs <= 45 ? 'perfect' : abs <= 100 ? 'good' : 'off';
  const label = kind === 'perfect' ? 'Perfect' : kind === 'good' ? 'Good' : 'Off';
  const direction = deltaMs > 12 ? 'late' : deltaMs < -12 ? 'early' : 'on time';
  const signed = `${rounded > 0 ? '+' : ''}${rounded} ms`;
  return { label, kind, direction, signed };
}

function applyAutoTempo(summary: TapSummary): void {
  const onTime = summary.perfect + summary.good;
  const accuracy = summary.total > 0 ? onTime / summary.total : 0;
  const pct = Math.round(accuracy * 100);
  if (summary.hits >= summary.total && accuracy >= 0.85) {
    if (bpm < ex.maxBpm) {
      bpm = Math.min(ex.maxBpm, bpm + 4);
      recordCleanResult(bpm);
      void restartAudio();
      micFeedbackEl.textContent = `Auto-tempo: ${pct}% on time → raised to ${bpm} BPM`;
    }
  } else if (accuracy < 0.5 && bpm > minBpmFor(ex)) {
    bpm = Math.max(minBpmFor(ex), bpm - 4);
    updateBpmUi();
    void restartAudio();
    micFeedbackEl.textContent = `Auto-tempo: ${pct}% on time → dropped to ${bpm} BPM`;
  }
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
  if (mode === 'mic') {
    const ok = await enableMic();
    if (!ok) return;
  }
  const opts = planOptions();
  await engine.play(ex, opts);
  playing = true;
  sessionStartedAt = performance.now();
  touchStreak();
  void acquireWakeLock();
  playBtn.textContent = '❚❚';
  playBtn.setAttribute('aria-label', 'Stop');
  notationWrap.classList.remove('hidden-notation');
}

function stopAudio(): void {
  stopSessionTimer();
  engine.stop();
  releaseWakeLock();
  if (calibrating) {
    calibrating = false;
    renderMicPanel();
  }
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
  stopSessionTimer();
  engine.stop();
  playing = false;
  if (mode === 'tap') tapSummaryEl.textContent = '';
  if (mode === 'mic') micSummaryEl.textContent = '';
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
  recordCleanResult(bpm);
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
  if (calibrating) {
    statusEl.textContent = 'Calibration — hit your pad on each click';
    loopPill.textContent = '';
    view.setPlayhead(null, 0);
    notationWrap.classList.remove('hidden-notation');
    progressFill.style.width = `${Math.round(Math.min(1, Math.max(0, f.cycleProgress)) * 100)}%`;
    return;
  }
  let text = 'Get ready';
  if (f.section === 'countin') text = 'Count-in — get ready';
  else if (f.section === 'play') {
    text = mode === 'play' ? 'Play along' : mode === 'echo' ? 'Listen' : mode === 'tap' ? 'Tap the pattern' : 'Hit the pad with every note';
  } else if (f.section === 'gap') text = 'Your turn — play it back!';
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
  if (mode === 'mic' && engine.micActive) {
    // peak-hold with decay so short stick transients stay visible on the meter
    micLevel *= 0.9;
    if (micLevel < 0.01) micLevel = 0;
    micMeterFill.style.width = `${Math.round(Math.min(1, micLevel) * 100)}%`;
  }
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

nextUpBtn.addEventListener('click', () => {
  const target = EXERCISES.find((item) => item.id === nextUpBtn.dataset.id);
  if (target) selectExercise(target);
});

$('#progress-btn').addEventListener('click', () => {
  renderProgressSheet();
  progressDialog.showModal();
});

$('#prog-close').addEventListener('click', () => {
  progressDialog.close();
});

progNextBtn.addEventListener('click', () => {
  const target = EXERCISES.find((item) => item.id === progNextBtn.dataset.id);
  if (target) selectExercise(target);
  progressDialog.close();
});

progPathsEl.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('.prog-ex');
  const target = EXERCISES.find((item) => item.id === btn?.dataset.id);
  if (target) selectExercise(target);
  progressDialog.close();
});

modeTabs.addEventListener('click', (e) => {
  const btn = (e.target as HTMLElement).closest<HTMLButtonElement>('button[data-mode]');
  const next = btn?.dataset.mode as Mode | undefined;
  if (!next || next === mode) return;
  const wasCalibrating = calibrating;
  if (wasCalibrating) {
    engine.stop();
    releaseWakeLock();
    calibrating = false;
    playing = false;
    playBtn.textContent = '▶';
    playBtn.setAttribute('aria-label', 'Play');
    statusEl.textContent = 'Ready';
    progressFill.style.width = '0%';
  }
  const leavingMic = mode === 'mic' && next !== 'mic';
  mode = next;
  tapFeedback.textContent = 'Hit TAP on every note';
  tapSummaryEl.textContent = '';
  tapBtn.className = 'tap-btn';
  micSummaryEl.textContent = '';
  micDot.className = 'mic-dot';
  if (leavingMic) disableMic();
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
  const { label, kind, direction, signed } = describeHit(feedback.deltaMs);
  tapFeedback.textContent = `${label} · ${direction} ${signed}`;
  tapBtn.classList.add(kind);
});

// Mic mode
micEnableBtn.addEventListener('click', () => {
  if (engine.micActive) {
    if (playing) stopAudio();
    disableMic();
  } else {
    void enableMic();
  }
});

micCalibrateBtn.addEventListener('click', () => {
  void startCalibrationFlow();
});

micOffsetBtn.addEventListener('click', () => {
  store.settings.micOffsetMs = 0;
  engine.setCalibrationOffsetMs(0);
  save();
  micFeedbackEl.textContent = 'Offset reset to 0 ms. Run Calibrate again to measure it.';
  renderMicPanel();
});

engine.onHitFeedback = (feedback) => {
  if (mode !== 'mic' || calibrating) return;
  if (feedback.deltaMs === null) return;
  const { label, kind, direction, signed } = describeHit(feedback.deltaMs);
  micFeedbackEl.textContent = `${label} · ${direction} ${signed}`;
  micDot.className = `mic-dot ${kind}`;
  window.setTimeout(() => {
    if (micDot.classList.contains(kind)) micDot.className = 'mic-dot';
  }, 140);
};

engine.onMicLevel = (level) => {
  if (mode === 'mic') micLevel = Math.max(micLevel, level);
};

engine.onCalibration = (result) => {
  calibrating = false;
  playing = false;
  releaseWakeLock();
  playBtn.textContent = '▶';
  playBtn.setAttribute('aria-label', 'Play');
  view.clearPlayhead();
  statusEl.textContent = 'Ready';
  loopPill.textContent = '';
  progressFill.style.width = '0%';
  if (result.ok) {
    store.settings.micOffsetMs = result.offsetMs;
    engine.setCalibrationOffsetMs(result.offsetMs);
    save();
    const sign = result.offsetMs > 0 ? '+' : '';
    micFeedbackEl.textContent = `Calibrated from ${result.hits}/${result.total} hits: offset ${sign}${result.offsetMs} ms saved.`;
  } else {
    micFeedbackEl.textContent = `Calibration failed — only ${result.hits}/${result.total} pad hits detected. Move the pad closer to the mic or raise sensitivity in settings.`;
  }
  renderMicPanel();
};

engine.onTapSummary = (summary: TapSummary) => {
  if (mode === 'tap') {
    if (summary.hits === 0) {
      tapSummaryEl.textContent = `Loop ${summary.loop}: no taps registered — hit TAP with each note.`;
      return;
    }
    const bias = Math.round(summary.biasMs);
    const biasWord = Math.abs(bias) <= 12 ? 'centered' : bias > 0 ? 'leaning late' : 'leaning early';
    const sign = bias > 0 ? '+' : '';
    tapSummaryEl.textContent = `Loop ${summary.loop}: ${summary.hits}/${summary.total} taps · avg ±${Math.round(summary.avgAbsMs)} ms · bias ${sign}${bias} ms (${biasWord}) · ${summary.perfect} perfect, ${summary.good} good`;
    return;
  }
  if (mode !== 'mic' || calibrating) return;
  if (summary.hits === 0) {
    micSummaryEl.textContent = `Loop ${summary.loop}: no pad hits heard — move the pad closer to the mic or raise mic sensitivity.`;
    return;
  }
  const onTime = summary.perfect + summary.good;
  const pct = Math.round((onTime / summary.total) * 100);
  const bias = Math.round(summary.biasMs);
  const sign = bias > 0 ? '+' : '';
  micSummaryEl.textContent = `Loop ${summary.loop}: ${summary.hits}/${summary.total} hits · ${pct}% on time · avg ±${Math.round(summary.avgAbsMs)} ms · bias ${sign}${bias} ms`;
  if (store.settings.autoTempo) applyAutoTempo(summary);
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
  ($('#set-wake') as HTMLInputElement).checked = s.keepAwake;
  ($('#set-autotempo') as HTMLInputElement).checked = s.autoTempo;
  ($('#set-micsens') as HTMLSelectElement).value = s.micSensitivity;
  ($('#set-sound') as HTMLSelectElement).value = s.patternSound;
  $('#set-mic-offset').textContent = `Mic calibration offset: ${s.micOffsetMs > 0 ? '+' : ''}${s.micOffsetMs} ms — run Calibrate in the Mic pad tab to measure it.`;
  settingsDialog.showModal();
});

$('#set-sound').addEventListener('change', (e) => {
  store.settings.patternSound = (e.target as HTMLSelectElement).value as Settings['patternSound'];
  engine.setPatternSound(store.settings.patternSound);
  save();
});

$('#set-micsens').addEventListener('change', (e) => {
  store.settings.micSensitivity = (e.target as HTMLSelectElement).value as Settings['micSensitivity'];
  engine.setMicSensitivity(store.settings.micSensitivity);
  save();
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
    if (key === 'keepAwake') {
      if (checked) {
        if (playing) void acquireWakeLock();
      } else {
        releaseWakeLock();
      }
      return;
    }
    if (playing && (key === 'countIn' || key === 'hearPattern' || key === 'clickInGap')) void restartAudio();
  });
}
bindSetting('set-countin', 'countIn');
bindSetting('set-hear', 'hearPattern');
bindSetting('set-clickgap', 'clickInGap');
bindSetting('set-hideecho', 'hideEchoNotation');
bindSetting('set-wake', 'keepAwake');
bindSetting('set-autotempo', 'autoTempo');

$('#reset-progress').addEventListener('click', () => {
  if (!confirm('Reset all best tempos and clean counts?')) return;
  store.progress = {};
  save();
  bpm = initialBpm(ex);
  renderExercise();
});

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (playing) stopAudio();
    if (mode === 'mic') disableMic();
    return;
  }
  // The browser releases wake locks when the page is hidden; re-acquire if still playing.
  if (playing) void acquireWakeLock();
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

// Tap on the backdrop closes either sheet.
for (const dialog of [progressDialog, settingsDialog]) {
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) dialog.close();
  });
}

// Debug handle for the console / e2e checks (harmless, no secrets).
(window as unknown as { __padrhythm?: unknown }).__padrhythm = { engine, store };

// ------------------------------ init ------------------------------
renderExercise();
renderModeTabs();
