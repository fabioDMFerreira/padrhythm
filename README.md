# PadRhythm

A rhythm trainer made for drummers practising on a practice pad or snare — not a general music app with a rhythm screen tacked on.

Built as an **installable PWA**: works offline, installs to the Android/iOS home screen, no account, no ads, no subscription.

## What it does

- **Drum notation** rendered live as SVG:
  - Practice-pad exercises with sticking letters (`R`/`L`) and accents (`>`)
  - Drum-kit grooves on a real five-line staff (× hi-hat above the top line, snare in the third space, kick in the bottom space with stems down, tom in the second space)
  - Proper stems, beams, flags, triplets and time signatures
- **Five curriculum paths** (30 exercises):
  1. **Pulse** — quarter/half notes, 3/4
  2. **Subdivision** — eighths, sixteenths, eighth+two sixteenths, triplets
  3. **Syncopation** — offbeats, "& a" sixteenths, backbeat hits, pushes
  4. **Sticking** — accents, single strokes, paradiddles, double strokes, triplet singles
  5. **Grooves** — rock beat, kick variation, sixteenth hats, half-time, syncopated kick, 3/4, 5/8, 7/8, groove + tom fill
- **Three practice modes**:
  - **Play along** — loop the exercise with a click (accented downbeat, odd-meter grouping accents). Read the notation and play it on your pad.
  - **Listen & repeat** — echo/gap mode: one loop plays the pattern, the next loop is yours (optionally with a click, optionally with the notation blurred for ears-only training).
  - **Tap** — tap the rhythm on screen; each tap is scored early/late in milliseconds against the written notes, with per-loop average error and bias.
- **Tempo ladder** — `✓ +4` when you played it cleanly raises the BPM by 4 and records your best per exercise; progress is stored in `localStorage`. Target BPMs are shown as a goal.
- **Synthesised drum sounds** via Web Audio (no samples to download): click, snare/pad, hi-hat, kick, tom.
- **Installable + offline** — manifest, icons, and a service worker that caches the app shell and assets.

## Run it

```bash
pnpm install
pnpm dev          # local dev server (opens on your LAN too)
pnpm test         # unit tests (pattern parser, curriculum, transport timeline)
pnpm build        # typecheck + production build into dist/
pnpm preview      # serve the production build
```

Open the printed URL on the same Wi-Fi network from your phone's browser. For the full PWA install/offline behaviour the page must be served over **HTTPS** (or `localhost`). Easiest options:

- Deploy the static `dist/` folder to any HTTPS static host (GitHub Pages, Cloudflare Pages, Netlify, your homelab reverse proxy).
- Or run a tunnel to `pnpm preview --host` (e.g. `cloudflared tunnel --url http://localhost:4173`).

On Android Chrome: menu → **Install app** (or the Install button that appears in the top bar). On iOS Safari: Share → Add to Home Screen.

## Rhythm authoring DSL

Exercises live in `src/patterns.ts`. Each bar is a flat sequence of two-character tokens: `<glyph><duration>`.

| glyph | meaning |
|---|---|
| `x` | note |
| `X` | accented note |
| `r` / `l` | note with R / L sticking |
| `R` / `L` | accented note with sticking |
| `-` | rest |

| duration | beats |
|---|---|
| `w` | 4 |
| `h` | 2 |
| `q` | 1 |
| `e` | 1/2 |
| `s` | 1/4 |
| `t` | 1/3 (triplet eighth) |

So `pad('xexsxs'.repeat(4))` is "eighth + two sixteenths" four times in 4/4, and `kit({ hat: 'xe'.repeat(8), snare: '-qxq-qxq', kick: 'xq-qxq-q' })` is a basic rock beat. For odd meters (`spb: 1, denom: 8`) one beat is the eighth-note pulse, so `xq` is one eighth note and `accents` selects the grouping (e.g. `[0, 2]` for 2+3).

The parser throws if a bar's durations do not add up to `beats`, or if a duration doesn't fit the grid — curriculum errors fail at load/test time.

## Project layout

```
src/
  types.ts      Note/bar/exercise model + flattenBar
  patterns.ts   Token parser, bar helpers, 30-exercise curriculum
  notation.ts   SVG drum-notation renderer (pad line + kit staff) and playhead
  audio.ts      Web Audio synth, lookahead cycle scheduler, tap scoring
  storage.ts    localStorage settings + progress
  main.ts       UI wiring and state
  styles.css    Dark mobile-first styling
public/
  manifest.webmanifest, sw.js, icons/
scripts/
  gen-icons.mjs Pure-JS PNG icon generator (no dependencies)
```

## Known limitations / ideas next

- No microphone/onset detection yet — for pad+sticks the feedback loop is the click + optional self-rated `✓ +4` ladder; tap mode is the only automatic timing measurement.
- No swing/shuffle playback, no ties/dotted notation authoring yet (dotted durations render if authored).
- Add per-exercise "eye training" mode (notation hidden until after you play) and a metronome-only screen.
- Optional: USB-MIDI e-kit input (Web MIDI) and mic onset detection (Web Audio + calibration) for real-hit timing.
