# Slipstream (prototype)

A daily lane racer against other players' recorded runs. The 5 cars in your field are **solid**: they hold you up, and you can draft them. This is a local glimpse only: no Devvit server, Redis or upload yet. See [REPORT.md](REPORT.md) for the findings and the go/no-go.

```sh
npm install
npm run dev        # http://localhost:5320/
npm test           # engine tests (31)
npm run tune       # bot tuning report → docs/tuning/tune.txt (about 15 s)
```

Controls: swipe left/right (or ← →, A/D) to change lane; hold anywhere (or Space/S) to brake; swipe down (or Enter, ↓, X) to drop the trap you carry. Enter also starts the race from the start card.

The start: the grid is behind the start line (you start 11 m back, the front row 3 m back; every run starts there, so times compare). The 5 rivals line up on it, and nobody is ever in your lane. The 2 fastest sit alongside you (in the lanes furthest from yours), and the 3 slowest are a row (8 m) ahead in the other three lanes. Within a row, cars get the lanes in the order of the lanes they head for, so nobody has to cross another car. A car a row ahead is held back 8 m / top speed, so its finishing time is still real. The rivals are solid traffic: each drives its recording's pace and moves toward its recorded lane only with a real lane change into clear space (and never before the start line), never cuts in front of a faster car, pulls out to pass a slower one, and waits behind you rather than drive through you. Time it loses in traffic it can only make back the way you can, in someone's slipstream, and the race result counts the time it really took. A car behind you never refuses your lane change (it gives way); boxing in is a valid move. The field leaves the grid bunched up, so lap 1 has no hazard in the first 150 m after the line: hazards there appear from lap 2. No drafting in the first 2.5 s. The top-3 ghosts (see-through, dashed) start exactly on your spot, like ghosts in other racing games, and ease into their own lines. Ghosts are only ghosts: they never block, tow or refuse you, their traps never reach the road, and a run is never both a ghost and a rival (on a busy day the top 3 stay out of the field; on a quiet day a run in the field is left out of the ghosts). Brake when you reach the red BRAKE band in your lane, until your speed reaches the number shown under it ("brake to 71"), then let go. The throttle is on whenever you aren't braking. In a corner the tyres put down only as much power as the grip holds (the HUD shows "grip 71"), and the grip rises over the second half as the corner opens up, so you accelerate out of it. Enter faster than your lane's grip and the car understeers: it drifts smoothly outward (further the faster you were) and scrubs speed until it's back under the limit, then settles in the lane it ended up in; far too fast takes you onto the snow, which drags you down and spins the wheels for a second once you're back. A car beside you on the outside stops the drift with a bump. Each half of an S-bend has its own number. Swipe on the start card to pick your start lane.

Traps: one row of gold crates per lap, in 2 of the 4 lanes. Drive through one with empty hands to carry a trap; swipe down to drop it a car length behind you. A recorded car's trap lands on the road when that car drops it in your race, unless an earlier driver already hit it: the first driver to hit a trap spends it for everyone after. Hitting one spins you (58% of your speed kept, no throttle for 0.8 s). Each run stores the traps it dropped, the ones it hit, and the ones already spent when it started, so it still replays exactly.

URL parameters for quick looks:

| Parameter   | Values                                                                                                                                                         |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `seed`      | any string; defaults to today's date (`2026-11-29`)                                                                                                            |
| `pool`      | `0`, `3`, `40` (any 0–40): how many other runs exist today                                                                                                     |
| `ghosts`    | `on` / `off`: the top-3 see-through layer                                                                                                                      |
| `theme`     | `light` (bright alpine afternoon, the default) / `dark` (dusk)                                                                                                 |
| `view`      | `results` (an autopilot run, then the results) / `champions` (Race of Champions)                                                                               |
| `moment`    | `draft` / `block` / `slide` / `trap` / `carry`: freeze the autopilot race at the first such moment (try `seed=nov-13&moment=trap`, `seed=nov-14&moment=draft`) |
| `at`        | a tick (60 per second): freeze the autopilot race there                                                                                                        |
| `drive=bot` | let the autopilot drive the live race                                                                                                                          |
| `debug=1`   | exposes the live race as `window.__slip` (for `tools/play.mjs`)                                                                                                |

- `src/shared/`: the pure, deterministic engine. Integer state only, fixed 60 Hz step, seeded RNG (lint bans `Math.random`).
  - `track.ts`: the daily circuit from a seed: a closed loop (a paperclip with a hairpin at one end, a carousel at the other and an S-bend on the back straight), solved to close exactly and never come near itself; 4 lanes; 2 hazards and a crate row per lap.
  - `sim.ts`: the race step: lanes, braking, grip and understeer in corners, hazards, blocking, lane-change refusal, drafting, slingshot, recording at 10 Hz, replay from inputs.
  - `recording.ts`: the run format and playback; `pool.ts`: house drivers, the day's pool, field choice by pace, grid, your car's day; `driver.ts`: bot drivers; `story.ts`: the race story.
- `src/client/`: React + three.js (WebGL; without it the page says so), plain CSS tokens, synthesised WebAudio.
  - `gl.ts`: the 3D view (three.js 0.170, WebGL). The road is a set of ribbons along the circuit's true centre line (`geometry.ts`), with cosmetic hills; only the stretch near the camera is drawn. Lane lines and kerbs are mipmapped, anisotropic textures, so they stay smooth at any distance. Low-poly instanced scenery is refilled each frame from what's near; cars are low-poly groups; ghosts are see-through shells with dashed edges; a chase camera sits behind your car along its smoothed heading. Name tags, tyre smoke and speed lines are drawn on the flat overlay canvas. Past the finish the view moves back whole laps (the circuit is closed), so the road never runs out.
  - `frame.ts`: what the view draws each frame, and its colours (the `--a-*` tokens).
- `tools/shoot.mjs`, `tools/play.mjs`: headless screenshots and a scripted real-time player (need `playwright@1.57.0` outside the repo, `PW=<folder>`).
