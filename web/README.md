# Styx — web port

Browser port of the 1984 DOS game *Styx* (Windmill Software, a Qix clone),
built from the decompilation in `../decomp/`. Static, dependency-free,
no build step — plain HTML/CSS/ES modules.

## Run locally

```sh
python3 -m http.server 8000 --directory web
# then open http://localhost:8000/
```

ES modules require http/https — opening `index.html` via `file://` will not work.
Append `?autostart=1` to skip the title screen (used for screenshots/tests).

## Deploy (GitHub Pages)

Push to `main`; `.github/workflows/pages.yml` publishes the `web/` folder.
First use: repo **Settings → Pages → Build and deployment → Source: GitHub Actions**.

## Controls

| Input | Effect |
|---|---|
| Arrow keys / `W A S D` | Steer (hold two keys for diagonals) |
| Hold `Shift` or `F1` + direction | Leave the wall and cut across the field |
| Direction reversal while on the wall | Toggle wall-follow handedness |
| `P` | Pause / resume |
| `M` | Sound on/off |
| `V` | Toggle spark ("worm") style: high-visibility (default) / original |

On touch devices (portrait or landscape) an 8-way thumbstick (left thumb) and
a hold-to-<strong>CUT</strong> button (right thumb) appear, along with
<strong>STICK/SWIPE</strong>, <strong>FULL</strong> (fullscreen, when supported
by the browser), <strong>PAUSE</strong>, <strong>SFX</strong>, and <strong>?</strong>
buttons (with the <strong>WORM</strong> visibility toggle inside <strong>?</strong>)
and an on-screen initials input for high scores. In <strong>Swipe</strong>
mode the graphical stick and CUT button hide so you can swipe anywhere to move
and cut continuously until the next swipe or until the cut seals; swipes bias
strongly toward orthogonal directions (`±36°`) to avoid accidental diagonals.
Tap the screen to start or resume. Append `?touch=1` on desktop to preview the
touch layout (or `?touch=1&controls=swipe` for swipe mode, `?spark=original` for
the classic spark look).

Release the steer key to stall in mid-cut — stalling for too long (or hitting
your own trail) charges the fuse timer and is fatal, as in the original.
Touching a wall seals the cut: the side away from the Styx is filled and scored.

## Game rules (from the decompilation)

- **Field:** 160×100 CGA cells; interior 154×86 = 13,244 cells.
- **Capture:** flood-fill from the Styx centre; the unreachable side is
  filled in the current multiplier colour. Percent = captured / 13,244.
- **Scoring:** percentage delta × multiplier. The multiplier cycles
  **×1** (18 ticks) → **×5** (12 ticks) → **×10** (8 ticks).
- **Level complete:** over 80.0% filled; bonus of 1000 points per whole
  percent over 80%. Levels 1–9; 3 lives.
- **Styx (Qix):** colourful 8-segment trailing ribbon whose bar length
  dynamically expands/contracts (`cos/sin / sizeDivisor / 2`, shrinking when
  bouncing off walls) and shifts colour every 8 updates across 5 CGA colours
  (cyan, magenta, brown, light blue, light green); count 1 below level 3, else 2.
  Touching your exposed trail or colliding with you while drawing kills you.
- **Sparks:** wall-followers crawling along the perimeter with a trail
  growing up to 60 cells; count 1 below level 2, else 2. Getting within
  3 cells kills you. Rendered with a high-visibility yellow/magenta trail
  and pulsing cross head by default (toggleable back to the original dark-gray
  dashed trail and single white head via `V` or the **WORM** button).
- High scores (10 entries, initials entry) persist in `localStorage`
  — the disk routines in the original dump were stubs, so the port
  improves on persistence deliberately.

## Architecture

| File | Role |
|---|---|
| `src/constants.js` | Grid, palette, directions, sine table, tuning constants |
| `src/engine.js` | Pure game logic (no DOM) — 2-phase wall-following, cuts, flood fill, 8-segment Styx, sparks, scoring |
| `src/render.js` | 640×400 canvas renderer (4×4 px per cell, CGA 16-colour palette, XOR player sprite, death burst) |
| `src/audio.js` | PC-speaker-style square-wave effects via WebAudio (8253 PIT divisor frequencies) |
| `src/highscores.js` | Pure high-score persistence and initials entry flow (`localStorage` + mobile input support) |
| `src/input.js` | Pure keyboard + 8-way thumbstick direction/steering helpers |
| `src/main.js` | Input (keyboard + pointer-captured touch), fixed-timestep loop (8 Hz iterations × 5 interleaved sub-steps = 40 Hz: player 5 / Styx 3 / spark 4), UI chrome |
| `tests/*.test.js` | `node --test` unit tests for engine, high-score flow, and input helpers |

## Tests

```sh
node --test "web/tests/*.test.js"
```

## Fidelity notes / deliberate simplifications

- The original had no fixed delay (pacing came from CGA horizontal retrace waits);
  8 Hz main-loop iterations interleaved across 5 sub-steps (40 Hz) preserve the
  exact `0x1556a` sub-step schedule and original IBM PC feel.
- The joystick path, Ctrl+arrow CRTC monitor-centering, and the
  copy-protection disk check are not ported.
