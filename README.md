# PadRhythm

A rhythm trainer made for drummers practising on a practice pad or snare — not a general music app with a rhythm screen tacked on.

Built as an **installable PWA**: works offline, installs to the Android/iOS home screen, no account, no ads, no subscription.

**Live (HTTPS, installable):** <https://fabiodmferreira.github.io/padrhythm/>

## What it does

- **Drum notation** rendered live as SVG:
  - Practice-pad exercises with sticking letters (`R`/`L`) and accents (`>`)
  - Drum-kit grooves on a real five-line staff (× hi-hat above the top line, snare in the third space, kick in the bottom space with stems down, tom in the second space)
  - Proper stems, beams, flags, dotted notes, triplets, 32nd-note rolls and time signatures
- **Six curriculum paths** (36 exercises):
  1. **Pulse** — quarter/half notes, 3/4
  2. **Subdivision** — eighths, sixteenths, eighth+two sixteenths, dotted eighth+sixteenth, triplets
  3. **Syncopation** — offbeats, "& a" sixteenths, backbeat hits, pushes, dotted quarter+eighth, 3+3+2, eighth–quarter–eighth
  4. **Sticking** — accents, single strokes, paradiddles, double strokes, triplet singles, 32nd-note roll
  5. **Grooves** — rock beat, kick variation, sixteenth hats, half-time, syncopated kick, 3/4, 5/8 (2+3), 7/8 (2+2+3), 6/8 groove, groove + tom fill
- **Four practice modes**:
  - **Play along** — loop the exercise with the drum pattern **and** the click playing together (accented downbeat, odd-meter grouping accents). Join in on your pad; uncheck *hear pattern* to play with the click only.
  - **Echo** — listen & repeat gap mode: one loop plays the pattern, the next loop is yours (optionally with a click, optionally with the notation blurred for ears-only training).
  - **Tap** — tap the rhythm on screen; each tap is scored early/late in milliseconds against the written notes.
  - **Mic pad** — the microphone listens to your real pad hits via an AudioWorklet onset detector and scores every hit early/late against the notation, with live level meter, hit flash, per-loop hit count / % on time / average error / bias, and an optional **auto-tempo** ladder (≥85% on time → +4 BPM, <50% → −4 BPM).
- **Mic calibration** — 8 clicks at 80 BPM; hit your pad on each click and the app saves the median offset (input + output latency + your distance from the mic) and subtracts it from every scored hit. Use headphones so the click doesn't leak into the mic.
- **Tempo ladder** — `✓ +4` when you played it cleanly raises the BPM by 4 and records your best per exercise; progress is stored in `localStorage`. Target BPMs are shown as a goal.
- **Practice ergonomics** — Screen Wake Lock keeps the phone awake while you play (re-acquired when returning to the tab); app stops playback and releases the mic when hidden.
- **Synthesised drum sounds** via Web Audio (no samples to download): click, practice-pad or snare voice (selectable), hi-hat, kick, tom.
- **Installable + offline** — manifest, generated icons, service worker caching the app shell and assets.

## Run it

```bash
pnpm install
pnpm dev          # local dev server (opens on your LAN too)
pnpm test         # unit tests (pattern parser, curriculum, transport timeline)
pnpm build        # typecheck + production build into dist/
pnpm preview      # serve the production build
```

Open the printed URL on the same Wi-Fi network from your phone's browser. For the full PWA install/offline/microphone behaviour the page must be served over **HTTPS** (or `localhost`).

### Install on Android
Open <https://fabiodmferreira.github.io/padrhythm/> in Chrome → menu → **Install app** (or the Install button in the top bar). It then launches full-screen and works offline.

### Deploy
Pushes to `main` run `.github/workflows/deploy.yml` (tests → build → GitHub Pages). To deploy elsewhere, upload `dist/` to any HTTPS static host — all paths are relative (`base: './'`), so subpaths work.

### Deep links
`?ex=<exercise-id>&mode=play|echo|tap|mic` selects an exercise and mode on load, e.g. `/?ex=groove-rock&mode=mic`.

## Rhythm authoring DSL

Exercises live in `src/patterns.ts`. Each bar is a flat sequence of two-character tokens: `<glyph><duration>`.

| glyph | meaning |
|---|---|
| `x` | note |
| `X` | accented note |
| `r` / `l` | note with R / L sticking (unaccented) |
| `R` / `L` | accented note with R / L sticking |
| `-` | rest |

| duration | beats |
|---|---|
| `w` | 4 (whole) |
| `h` / `H` | 2 (half) / dotted half (3) |
| `q` / `Q` | 1 (quarter) / dotted quarter (1.5) |
| `e` / `E` | 1/2 (eighth) / dotted eighth (0.75) |
| `s` / `S` | 1/4 (sixteenth) / dotted sixteenth (0.375) |
| `t` | 1/3 (triplet eighth — use `spb: 3`) |
| `f` | 1/8 beat (thirty-second — use `spb: 8`) |

So `pad('xexsxs'.repeat(4))` is "eighth + two sixteenths" four times in 4/4, and `kit({ hat: 'xe'.repeat(8), snare: '-qxq-qxq', kick: 'xq-qxq-q' })` is a basic rock beat. For odd meters (`spb: 1, denom: 8`) one beat is the eighth-note pulse, so `xq` is one eighth note and `accents` selects the grouping (e.g. `[0, 2]` for 2+3).

The parser throws if a bar's durations do not add up to `beats`, or if a duration doesn't fit the grid — curriculum errors fail at load/test time.

## Project layout

```
src/
  types.ts      Note/bar/exercise model + flattenBar
  patterns.ts   Token parser, bar helpers, 36-exercise curriculum
  notation.ts   SVG drum-notation renderer (pad line + kit staff), beams/flags/dots, playhead
  audio.ts      Web Audio synth, lookahead cycle scheduler, tap + mic onset scoring, calibration
  storage.ts    localStorage settings + progress
  main.ts       UI wiring, mic panel, wake lock, auto-tempo
  styles.css    Dark mobile-first styling
public/
  manifest.webmanifest, sw.js, icons/
scripts/
  gen-icons.mjs Pure-JS PNG icon generator (no dependencies)
.github/workflows/
  deploy.yml    Tests, build, GitHub Pages deploy
```

## Verification

- 28 unit tests (`pnpm test`) covering the token parser, curriculum invariants, sticking accents, transport timeline (`buildPlan`/`locateElapsed`), mic/tap plan shapes, and calibration median.
- Headless Chrome CDP smoke tests: Play/Echo/Tap loops, playhead, tap scoring, service worker, zero console errors.
- Microphone pipeline verified end-to-end with Chrome's fake capture device fed a generated click WAV: onsets detected → scored/matched → per-loop summary → calibration saved (5/6 hits, −13 ms) → live meter/feedback.
- Visual notation checks via headless screenshots (pad, kit, triplets, 32nds, dotted notes, odd meters).

## Known limitations / ideas next

- Mic onset detection is transient-based (adaptive noise floor + sensitivity Low/Normal/High); a noisy room, very soft ghost notes, or speaker click bleed can still confuse it. Headphones and calibration are recommended. No Web MIDI e-kit input yet.
- No per-session history/streaks beyond best BPM + clean count per exercise.
- Android Chrome may report slightly different input latency per device — recalibrate after changing headphones/mic.
- Playback swing/shuffle feel is not implemented (straight subdivisions only).
