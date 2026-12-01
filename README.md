# Slipstream

A daily lane racer against other players' recorded runs, as a Devvit Web app. The 5 cars in your field are **solid**: they hold you up, and you can draft them. Real players' runs come from the server; when there aren't 5, clearly named bots (PaceBot, BrakeBot, …) fill the grid. See [REPORT.md](REPORT.md) for the prototype's findings.

```sh
npm install
npm run dev        # local glimpse, no Reddit: http://localhost:5320/ (bots only; ?pool=N fakes N players)
npm test           # engine + app tests
npm run tune       # bot tuning report → docs/tuning/tune.txt (about 15 s)
npm run build      # Devvit build → dist/client, dist/server
npm run login      # once: devvit login
npm run playtest   # devvit playtest (set "dev": { "subreddit": "…" } in devvit.json first)
npm run deploy     # checks, build, devvit upload
```

Devvit layout:

- `devvit.json`: the feed card `inline.html` (default, light: no React or three.js) and the game `game.html` (expanded, opened by the card's Race button); a mod menu item "Post today's race" (and "Repost"); a post at 00:01 UTC every day; a post on install.
- `src/server/`: Hono. `GET /api/day` sends the day's seed, its racing lines and bots (computed once per day and kept in Redis, so a phone never runs the line search), today's real runs (everyone, or the top 8 plus a spread by rank on a busy day), the spent traps, and you. `POST /api/run` saves a run: its trap hits count for everyone; it becomes your car in others' fields only if it's your best. `GET /api/summary` is the feed card's numbers. Keys are `ss:*`, kept 8 days.
- `src/client/boot.ts`: the loading screen. The page paints a static splash at once, fetches the day and the game chunk side by side, loads the first race's car models, and fades out when the 3D view has drawn its first frame.
- The day's seed is the UTC date (stored in each post's `postData`), so everyone races the same circuit.

Controls: swipe left/right (or ← →, A/D) to change lane; hold anywhere (or Space/S) to brake; swipe down (or Enter, ↓, X) to drop the trap you carry. Enter also starts the race from the start card.

The start: the grid is behind the start line (you start 11 m back, the front row 3 m back; every run starts there, so times compare). The 5 rivals line up on it, and nobody is ever in your lane. The 2 fastest sit alongside you (in the lanes furthest from yours), and the 3 slowest are a row (8 m) ahead in the other three lanes. Within a row, cars get the lanes in the order of the lanes they head for, so nobody has to cross another car. A car a row ahead is held back 8 m / top speed, so its finishing time is still real. The rivals are solid traffic: each drives its recording's pace and moves toward its recorded lane only with a real lane change into clear space (and never before the start line), never cuts in front of a faster car, pulls out to pass a slower one, and waits behind you rather than drive through you. Time it loses in traffic it can only make back the way you can, in someone's slipstream, and the race result counts the time it really took. A car behind you never refuses your lane change (it gives way); boxing in is a valid move. The field leaves the grid bunched up, so lap 1 has no hazard in the first 150 m after the line: hazards there appear from lap 2. No drafting in the first 2.5 s. The top-3 ghosts (see-through, dashed, tinted gold, silver and bronze) start exactly on your spot, like ghosts in other racing games, and ease into their own lines. Ghosts are only ghosts: they never block, tow or refuse you, their traps never reach the road, and a run is never both a ghost and a rival (on a busy day the top 3 stay out of the field; on a quiet day a run in the field is left out of the ghosts). The racing line is painted on the road only where it asks for something, a lane change, a lift or the brakes, around each corner (green for gas, yellow for lifting, red for braking): the fastest way through it that the engine itself finds for the day's circuit (`src/shared/line.ts`). It usually comes in from the outside lane, cuts across to the inside by the apex and lets the car run back out on the exit. The red BRAKE band in your own lane still shows where you must brake at your speed for the lane you're in. The throttle is on whenever you aren't braking. In a corner the tyres put down only as much power as the grip holds, and the grip rises over the second half as the corner opens up, so you accelerate out of it. Crossing toward the inside before the apex, and back out after it, opens the corner up: the tyres grip as if it were wider, by more the further you cross and the sharper the corner (`line` in `CORNER_SPECS`); staying on the inside after the apex, that fades by the exit. Over the limit you can't steer tighter: a swipe toward the inside waits for the grip. Enter faster than the grip and the car understeers: it drifts smoothly outward (further the faster you were) and scrubs speed until it's back under the limit, then settles in the lane it ended up in; far too fast takes you onto the snow, which drags you down and spins the wheels for a second once you're back. A car beside you on the outside stops the drift with a bump. Swipe on the start card to pick your start lane.

Traps: one row of gold crates per lap, in 2 of the 4 lanes. Drive through one with empty hands to carry a trap; swipe down to drop it a car length behind you. A recorded car's trap lands on the road when that car drops it in your race, unless an earlier driver already hit it: the first driver to hit a trap spends it for everyone after. Hitting one spins you (58% of your speed kept, no throttle for 0.8 s). Each run stores the traps it dropped, the ones it hit, and the ones already spent when it started, so it still replays exactly.

URL parameters for quick looks:

| Parameter   | Values                                                                                                                                                         |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `seed`      | any string; defaults to today's date (`2026-11-29`)                                                                                                            |
| `pool`      | local glimpse only: `0` (default), `3`, `40` (any 0–40): simulated stand-in players today (their names are fake)                                              |
| `ghosts`    | `on` / `off`: the top-3 see-through layer (real runs only; none until someone has raced)                                                                                                                      |
| `theme`     | `light` (bright alpine afternoon, the default) / `dark` (dusk)                                                                                                 |
| `view`      | `results` (an autopilot run, then the results) / `champions` (Race of Champions)                                                                               |
| `moment`    | `draft` / `block` / `slide` / `trap` / `carry`: freeze the autopilot race at the first such moment (try `seed=nov-13&moment=trap`, `seed=nov-14&moment=draft`) |
| `at`        | a tick (60 per second): freeze the autopilot race there                                                                                                        |
| `drive=bot` | let the autopilot drive the live race                                                                                                                          |
| `car`       | `saloon` / `hyper` / `wing` / `gt` / `wedge` / `muscle` / `cruiser` / `hatch` / `suv` / `van`: your car (until there's a picker)                               |
| `debug=1`   | exposes the live race as `window.__slip` (for `tools/play.mjs`)                                                                                                |

- `src/shared/`: the pure, deterministic engine. Integer state only, fixed 60 Hz step, seeded RNG (lint bans `Math.random`).
  - `line.ts`: the day's racing line, found by coordinate descent with the real engine (a solo expert on a clean copy of the circuit), and the stretch of road each corner's line is painted on.
  - `track.ts`: the daily circuit from a seed: a closed loop on a 30° heading grid, from one of two layouts (a paperclip, or a rectangle with a fast sweeper), with a middle section that varies (S-bend, chicane, a chain of esses, a pair of kinks) and, on a paperclip, a hairpin or a double apex; two values solved so the loop closes exactly, never near itself, 380–650 m a lap; 4 lanes, with an extra lane and a closed lane on most days; 2 hazards and a crate row per lap.
  - `sim.ts`: the race step: lanes, braking, grip and understeer in corners, hazards, blocking, lane-change refusal, drafting, slingshot, recording at 10 Hz, replay from inputs.
  - `recording.ts`: the run format and playback; `pool.ts`: house drivers, the day's pool, field choice by pace, grid, your car's day; `driver.ts`: bot drivers; `story.ts`: the race story.
- `src/client/`: React + three.js (WebGL; without it the page says so), plain CSS tokens, synthesised WebAudio.
  - `gl.ts`: the 3D view (three.js 0.170, WebGL). The road is a set of ribbons along the circuit's true centre line (`geometry.ts`), with cosmetic hills; only the stretch near the camera is drawn. Lane lines and kerbs are mipmapped, anisotropic textures, so they stay smooth at any distance. Low-poly instanced scenery is refilled each frame from what's near; cars are low-poly groups; ghosts are see-through shells with dashed edges; a chase camera sits behind your car along its smoothed heading. Name tags, tyre smoke and speed lines are drawn on the flat overlay canvas. Past the finish the view moves back whole laps (the circuit is closed), so the road never runs out.
  - `cars.ts`: the ten car models, GLB files in `public/cars/` from "Low Poly Cars" by Cosmo (CC0), loaded on demand with three's GLTFLoader (its own chunk). Each is split into paint (recoloured per run), lamps (tail lights turn into brake lights), glass and the rest (the pack's palette baked into vertex colours), turned to face −z and scaled to the sim's 4.5 m car. `garage.html` (dev page, `/garage.html?angle=side|back|front|three|all`, `&paint=0` shows the paint in magenta) shows them all.
  - `packs.ts`: loading pack GLBs (GLTFLoader on demand), reading their palette textures, and baking roadside props into vertex-coloured geometry; the instanced scenery in `gl.ts` starts with its own shapes and swaps in the pack models when they arrive. `/garage.html?props=1` shows the props.
  - `frame.ts`: what the view draws each frame, and its colours (the `--a-*` tokens).
- `tools/shoot.mjs`, `tools/play.mjs`: headless screenshots and a scripted real-time player (need `playwright@1.57.0` outside the repo, `PW=<folder>`).

## Credits

- **Cars:** "Low Poly Cars" by Cosmo (cosmo-art.itch.io), CC0 1.0 (public domain). Ten of its twelve cars, renamed to generic names: saloon (coupe), hyper (fenyr), wing (ghini), gt (italia), wedge (lamb), muscle (kamaro), cruiser (mobil), hatch (rally), suv (armor), van. Not used: jeep (its grille is a trademark) and police.
- **Roadside:** Kenney (www.kenney.nl), CC0 1.0: Holiday Kit (snowy pines `tree-snow-a/b`, `tree`, `rocks-large`), City Kit Roads (`light-curved` street light), Racing Kit (`grandStandCovered`, as `grandstand.glb`). Files in `src/client/public/env/`, each Holiday/City set with its kit's `Textures/colormap.png`.
