# Slipstream (prototype)

A daily lane racer against other players' recorded runs. The 5 cars in your field are **solid**: they hold you up, and you can draft them. This is a local glimpse only: no Devvit server, Redis or upload yet. See [REPORT.md](REPORT.md) for the findings and the go/no-go.

```sh
npm install
npm run dev        # http://localhost:5320/
npm test           # engine tests (24)
npm run tune       # bot tuning report → docs/tuning/tune.txt (about 15 s)
```

Controls: swipe left/right (or ← →, A/D) to change lane; hold anywhere (or Space/↓) to brake. Brake when you reach the red BRAKE band in your lane, until your speed reaches the number shown under it ("brake to 71"), then let go: the car holds that speed through the corner. Swipe on the start card to pick your start lane.

URL parameters for quick looks:

| Parameter | Values |
|---|---|
| `seed` | any string; defaults to today's date (`2026-11-29`) |
| `pool` | `0`, `3`, `40` (any 0–40): how many other runs exist today |
| `ghosts` | `on` / `off`: the top-3 see-through layer |
| `theme` | `dark` (winter dusk) / `light` |
| `view` | `results` (an autopilot run, then the results) / `champions` (Race of Champions) |
| `moment` | `draft` / `block` / `slide`: freeze the autopilot race at the first such moment |
| `at` | a tick (60 per second): freeze the autopilot race there |
| `drive=bot` | let the autopilot drive the live race |
| `debug=1` | exposes the live race as `window.__slip` (for `tools/play.mjs`) |

- `src/shared/`: the pure, deterministic engine. Integer state only, fixed 60 Hz step, seeded RNG (lint bans `Math.random`).
  - `track.ts`: the daily circuit from a seed (each lap: a hairpin, an S-bend and a medium or gentle bend; 4 lanes; 2 hazards).
  - `sim.ts`: the race step: lanes, braking, corner slides, hazards, blocking, lane-change refusal, drafting, slingshot, recording at 10 Hz, replay from inputs.
  - `recording.ts`: the run format and playback; `pool.ts`: house drivers, the day's pool, field choice by pace, grid, your car's day; `driver.ts`: bot drivers; `story.ts`: the race story.
- `src/client/`: React + canvas, plain CSS tokens, synthesised WebAudio. No other libraries.
- `tools/shoot.mjs`, `tools/play.mjs`: headless screenshots and a scripted real-time player (need `playwright@1.57.0` outside the repo, `PW=<folder>`).
