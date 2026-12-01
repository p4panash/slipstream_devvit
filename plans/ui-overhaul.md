# Slipstream: UI overhaul plan (1 Dec 2026, revised after the user's answers)

Deadline: Tue 8 Dec, 6 pm PT. This plan covers the screens around the race and the one rule
change they need (one ranked race a day). It doesn't cover the race rules or the 3D scenery
(that's `plans/codex/slipstream-3d-visual-pass.md`).

## Decisions (the user, 1 Dec)

1. **One ranked race a day; every later race is practice.** Unlimited ranked retries would defeat
   the Game of the Day idea.
2. **Race of Champions is dropped for now** (moved to TODO.md).
3. **The menus follow Reddit's light or dark mode.** The race scene is separate: dusk and night
   become **environments** of future races, not a colour switch.
4. **Customize car only after a race, and only when logged in.** Its screen explains that your
   car's look is what other players will race against.
5. **Hints are saved on the server, per platform.** A player who has seen the touch hints sees the
   key hints the first time they play on desktop (and the other way round).
6. **Start screen copy:** no "Today · 3 laps · corner names" line; the tagline is about racing
   today's redditors.
7. No tutorial before the race; racing-game lap, position and time; no Top 3 button; no day/night
   button (from the first brief).

## What changes, screen by screen

| Screen                         | Today                                   | After                                                                                                                                      |
| ------------------------------ | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Feed card (`inline.html`)      | Title, tagline, circuit line, Race      | **Start screen**: circuit map (no text), "race today's redditors", the day's board line, RACE (or PRACTICE once you've raced), How to play |
| Loading (`game.html` splash)   | Three dashes and a thin bar             | Spinning wheel, wordmark, today's circuit as the progress bar, chequered wipe into the grid                                                |
| Grid (start card in `App.tsx`) | A card of rules and controls            | **No tutorial.** Lane picker and START; a PRACTICE badge on practice races; start lights instead of "3, 2, 1"                              |
| In-race HUD (`Stage.tsx`)      | Pills: Lap 1/3, P6/6, time, Top 3, ♪, ◐ | Racing HUD: position, lap pips, timer and splits, pace-note callout; only a sound button                                                   |
| In-race help                   | Toasts only                             | Contextual hints at the moment they matter, once per platform                                                                              |
| Results                        | A long card of text and a board         | Culori-style finish screen over the race still running: place, time, day rank, Leaderboard, Practice, Customize car                        |
| Leaderboard                    | Rows inside the results card            | Its own screen: Today and Yesterday                                                                                                        |
| Desktop                        | Locked to a 520 px column               | The whole viewport                                                                                                                         |

## 1. Identity (do first: every screen uses it)

**Direction: "Winter Grand Prix."** Race-control panels, signal orange (your car's colour,
`--a-me`), chequered black and white, red and white kerbs. Speed is shown with italic type,
slanted shapes and motion lines, never with logos or a real series' look (hard rule).

- **Type:** one self-hosted family, **Barlow Condensed** (OFL), 600 and 800 italic, Latin subset,
  woff2 (~25 KB each), licence file beside it, as Culori does (`src/client/fonts/`). Display and
  HUD numbers use it with `tabular-nums`; body text stays system UI.
- **Two layers of tokens** (today one `data-theme` drives both, so they have to be split):
  - **UI tokens** (`--ui-*`: panel, line, text, muted, accent, gold, silver, bronze, good, bad;
    `--ui-skew`, `--font-race`) follow Reddit's mode through `prefers-color-scheme`: dark glass
    panels in dark mode, light frosted panels in light mode. Orange stays the accent in both.
  - **Scene tokens** (`--a-*`, read by `gl.ts`) belong to the race's environment
    (`data-env="day"` today; `dusk` and `night` later). They don't follow Reddit's mode.
  - `devvit.json` already sets `backgroundColor` and `backgroundColorDark`; they match the new
    panels.
- **Motifs (CSS and inline SVG only):** a chequered strip (`repeating-conic-gradient`) on panel
  edges and the finish banner; slanted parallelogram buttons with a racing stripe on the primary;
  a **race-number plate** for places (P1, #6), gold, silver or bronze on the podium; **start
  lights**; a **wheel** for loading.
- **Icons** (`icons.tsx`, inline SVG): wheel, flag, trophy, car, paint, sound on/off, question
  mark, chevron, keycap, hand (tap, hold, swipe).
- **Shared bits:** `Button` (primary, secondary, icon), `Plate`, `Panel` (bottom sheet on mobile,
  side panel on desktop), `Keycap`, `Gesture`.

## 2. Full screen on desktop

- `app.css`: drop `.app { max-width: 520px }`. Canvas, tags and HUD fill the viewport.
- **Camera** (`gl.ts`, around line 1766): horizontal FOV is fixed at 64°, so on 16:9 the vertical
  FOV drops to about 39°. Use a vertical FOV floor on landscape (more scenery at the sides), car at
  the same screen height. Check 390×844, 844×390, 1440×900, 1920×1080.
- **Pixel budget:** cap the render size by pixel count (about 3.5 MP, lowering DPR on big screens)
  for the 3D and tags canvases.
- **HUD and panels** scale with `clamp()`, anchored to corners, with safe-area insets. Mobile:
  bottom sheets. Wide (≥ 900 px, landscape): a right side panel (~420 px), race visible to the
  left.
- **Feed card** on a wide post: two columns (circuit map left, text and button right).
- Mouse drag still works as a swipe; keys are the main input on desktop.

## 3. One ranked race a day, then practice (server and client)

Today `submitRun` (`src/server/core/day.ts`) keeps your **best** of unlimited attempts. It becomes
your **first** finished race.

- **Ranked race:** your first race of the day. It goes on the board, becomes your car in later
  drivers' fields, its traps are left for others and its trap hits are spent, and it counts for
  every car's day, all as today.
- **When it's used up: at the finish** (the user, 1 Dec). The first run the server accepts is your
  ranked race; until one arrives, the next race is still ranked. Known gap, accepted for the
  hackathon: a player can quit a bad start and go again. Patch later if needed (e.g. mark it taken
  at `/api/start`).
- **Practice races:** the same race against a fresh field, with your ranked run as a ghost. Never
  sent to the server: no board, no car, no traps for others, no trap hits spent. The results show
  "Practice" and your time against your ranked time.
- **Logged out:** every race is practice (as today, nothing is saved), and the start screen says
  "Log in to put your time on the board".
- **Server:** `submitRun` refuses a second ranked run for the day; `/api/day` and `/api/summary`
  return `me.ranked` (`null`, or your run with its rank); the board stays one row per player.
  Tests in `devvit.test.ts`: second run refused, the first stays on the board unchanged, a quit
  race (started, never sent) leaves the ranked race open.
- **Client:** `App.tsx` knows whether the next race is ranked or practice; `again` becomes
  `practice`.

## 4. Loading screen (`game.html`, `boot.css`, `boot.ts`)

Static first paint stays (about 60 ms): inline SVG and CSS, under 4 KB.

- **Colours follow Reddit's mode** (light or dark panel tokens), with a faint chequered floor
  fading to the horizon.
- **Wheel:** a tyre with a 5-spoke rim spinning, streak lines behind; it spins up and blurs when
  the race is ready.
- **Wordmark:** `SLIPSTREAM` in 800 italic with speed lines, the new tagline under it.
- **Progress is a lap:** a generic paperclip outline; a car dot travels round it with the progress,
  a chequered flag at the line. Once the day arrives, the outline becomes **today's real circuit**
  (`makeTrack`, already light enough for the feed card).
- **Labels:** "Fetching today's redditors…", "Warming the tyres…", "Rolling out to the grid…",
  "Lights about to go…".
- **Hand-over:** a chequered wipe to the grid on the first real frame
  (`slipstream:first-frame`).
- `prefers-reduced-motion`: no spin or wipe; the dot still moves.

## 5. Start screen = the feed card (`inline.html`, `inline.ts`)

- **Hero:** today's circuit as an SVG mini-map, chequered start line, a little car lapping it
  (`offset-path`, paused while the post is scrolled away, as Culori does). No corner names, no
  laps line.
- **Wordmark and tagline:** "Today's redditors are already on the grid. Catch them." (the
  user's pick, 1 Dec; also on the loading screen).
- **Board line:** "23 redditors raced today · fastest u/x 1:02.04".
- **Your line**, when you've raced: "Your race today: #7 · 1:03.11".
- **Button:** **RACE** before your ranked race; **PRACTICE** after it (with "Your time is in;
  practise for tomorrow" under it).
- **How to play** (text button) → a card in the post (not a modal), 4 lines with small drawings,
  worded for the platform:

  |            | Touch                                                                                              | Keys                           |
  | ---------- | -------------------------------------------------------------------------------------------------- | ------------------------------ |
  | Lanes      | Swipe ← → to change lane; slide on to cross two                                                    | ← → or A D; Shift to cross two |
  | Brake      | Hold anywhere to brake before a corner                                                             | Hold Space or ↓                |
  | Slipstream | Tuck in behind a car, then change lane to slingshot past                                           | same                           |
  | The field  | Every car is a real redditor's race from earlier today. They're solid, and yours joins later races | same                           |

  Traps are taught in the race (section 8). A `?` icon in the game's corner opens the same card,
  only on demand.

## 6. Grid and start (`App.tsx` start card)

- The rules card goes. A slim bottom bar: lane picker (`‹ LANE 2/4 ›`, swipe or arrows) and
  **START** (Enter on desktop). On a real day, one short line: "5 of 6 cars are redditors from
  earlier today". A **PRACTICE** badge on practice races.
- **Start lights:** five red lights at the top, one by one, then all out: GO. Same total time as
  today (about 2.3 s), same beeps, same `/api/start` call.

## 7. In-race HUD (`Stage.tsx`, `app.css`)

- **Position** (top left): `POS` and a big `3` with a small `/6`; flashes green on a gain, red on
  a loss.
- **Lap** (top centre): `LAP 2/3` with three segments filling; a "FINAL LAP" banner on lap 3.
- **Time** (top right): race time; the lap split flashes under it at each line ("L1 0:21.34").
- **Sound** (far top right): the only button during the race. The Top 3 and ◐ buttons are gone;
  ghosts show whenever there are any.
- **Pace note** (under the lap counter): the corner callout as a rally pace note: arrow for the
  corner's direction, name, distance, flashing red **BRAKE**.
- **Bottom:** digital speedometer (big number, km/h), the slipstream meter as a segmented bar,
  the trap slot.
- **Toasts** become short, colour-coded race-control messages in one fixed place.
- The "N inputs" count moves behind `debug=1`.

## 8. Contextual hints (new: `hints.ts`, a `Hint` overlay in `Stage.tsx`)

A hint appears when its moment arrives, says one thing, and leaves when you do it.

| Hint      | When                                                                              | Touch                                 | Keys                     | Gone when                              |
| --------- | --------------------------------------------------------------------------------- | ------------------------------------- | ------------------------ | -------------------------------------- |
| Lane      | Lap 1, start straight, if the racing line enters the first corner in another lane | "Swipe → onto the line", hand swiping | "Press →", keycap        | you change lane, or the corner arrives |
| Brake     | Lap 1, first braking point: the pace note turns amber and you aren't braking      | "Hold to brake", hand pressing        | "Hold Space"             | you brake                              |
| Slingshot | First time the meter is ready                                                     | "Change lane to slingshot!"           | "← or → to slingshot!"   | you slingshot, or the draft ends       |
| Trap      | First crate you drive through                                                     | "Swipe ↓ to drop a trap behind you"   | "Press Enter to drop it" | you drop it, or 4 s                    |
| Boxed in  | First time you're held over a second                                              | "Blocked: swipe to find a gap"        | "← → to find a gap"      | you change lane                        |

**Platform** (`platform.ts`): a first guess from `(pointer: coarse)` and touch support, then what
you actually use (a game key means keys, a touch means touch).

**Saved on the server, per platform:**

- `user:{id}` hash fields `hint:{platform}:{hint}` (`touch` or `keys`), written with `hSetNX`
  when you've done the hint's action; `plat:{platform}` = the date you first raced on it.
- `/api/day` returns `me.hints: { touch: string[], keys: string[] }`; a new `POST /api/hint`
  `{ platform, hint }` saves one.
- So the first race on desktop shows the key hints even after many races on a phone.
- **Logged out:** the same record in `localStorage` (`ss:hints`, in try/catch).

**Rules:** never pause, never a modal, nothing to dismiss; one at a time, at least 1.5 s apart; a
small pill with an animated gesture or keycap in the lower middle, above the bottom HUD, clear of
your car, ignoring pointer events. A hint not acted on shows at most twice. None in quick looks
(`at`, `moment`, `view`) or `drive=bot`. Triggers are pure functions of the race state
(`hintDue(race, seen, platform)`), with Vitest tests.

## 9. Finish screen (`App.tsx` `Results`)

Modelled on Culori's result card: one hero, one row into the leaderboard, few clear actions. The
race keeps going behind it.

- **Behind:** after the line the camera eases into a broadcast view (slow orbit round your car,
  low and to the side) while the field keeps racing to the line. A chequered flag waves on the
  gantry.
- **Entry (about 1 s):** a "FINISH" chequered banner sweeps across, then the panel rises
  (mobile: bottom sheet over the lower ~55%; desktop: right side panel).
- **Panel, ranked race:**
  1. **Plate:** your race place (`P2` in silver; gold, silver, bronze on the podium), your time
     big, "#6 of 41 today · +1.85 to #1".
  2. **One highlight** from the race story (the rest behind "More").
  3. **Leaderboard row:** the top 3 drivers' colours or avatars, "You're #6 today ›".
  4. **Your car's day** in one line, the save status in small text.
  5. **Actions:** **PRACTICE** (primary) and **Customize car** (logged in only).
- **Panel, practice race:** a PRACTICE plate, your time and "+0.42 to your race today" (or
  "faster than your race today: it doesn't count, but tomorrow will"), the highlight, the
  leaderboard row, the same actions.
- **Logged out:** "Log in to race for the board" in place of Customize car.
- Space or Enter starts a practice race on desktop; Esc closes the leaderboard.

## 10. Leaderboard screen (new)

- A panel (full-height sheet on mobile, centred panel on desktop) with tabs **Today** and
  **Yesterday**.
- Rows: rank, the driver's car colour (Reddit avatar later), `u/name` or BOT, time. Top 3 on gold,
  silver and bronze plates; your row highlighted, pinned at the bottom when it's off screen.
- **Server:** `GET /api/board?day=today|yesterday`: top 25, the 5 rows around yours, and the board
  size, from `ss:board:{seed}`. Tests in `devvit.test.ts`.
- Reachable from the finish screen and the feed card's board line.

## 11. Customize car (after a race, logged in)

The full screen comes later; this plan builds the entry point and the explanation.

- **Where:** a button on the finish screen only, only when logged in. Never before your first race.
- **What it says** (top of the screen): "This is the car other redditors will race against. Your
  look goes with your race into their grids, today and every day after."
- **Building blocks:** ten car models (`cars.ts`), recolouring per run, the `garage.html` dev page.
- **To define later:** which models and colours, whether a look applies to today's ranked race or
  from tomorrow, and storage (likely on `user:{id}`, sent with the runs in `/api/day`).

## Order of work

| #   | Step                                                             | Size  | Depends on |
| --- | ---------------------------------------------------------------- | ----- | ---------- |
| 1   | Identity: fonts, split UI and scene tokens, icons, shared bits   | ½ day |            |
| 2   | Full screen on desktop: layout, camera, pixel budget             | ½ day |            |
| 3   | One ranked race a day, practice after it (server, client, tests) | ½ day |            |
| 4   | Loading screen                                                   | ½ day | 1          |
| 5   | Grid, start lights, HUD                                          | 1 day | 1, 2       |
| 6   | Contextual hints (server per platform), How to play              | 1 day | 5          |
| 7   | Finish screen and broadcast camera                               | 1 day | 1, 2, 3    |
| 8   | Leaderboard screen and `/api/board`                              | ½ day | 7          |
| 9   | Feed card start screen                                           | ½ day | 1, 3       |
| 10  | Customize car entry and explanation screen (no garage yet)       | ¼ day | 7          |

About 6 days. Steps 1 to 7 are the must-haves; 8 to 10 can shrink (e.g. only the Today tab).

## Checks after each step

- Screenshots with `tools/shoot.mjs` (Playwright in a scratch folder, as in HANDOFF) at 390×844,
  390×512, 844×390, 1440×900, 1920×1080, in light and dark mode (`colorScheme` in Playwright);
  states: loading, grid, `moment=draft`, a lap-1 braking point with no hints seen, `view=results`
  (ranked and practice), the leaderboard.
- Frame time at 1920×1080 against today's build on the same machine.
- `npm run type-check`, `npm run lint`, `npm test`, Prettier on changed files, before every
  commit. A phone check on r/SlipstreamRace_dev (`npm run playtest`) before calling it done.
- Hard rules unchanged: `src/shared` stays pure and deterministic (hints only read race state); no
  casts; no trademarked looks; don't touch `culori_devvit`.

## Settled (1 Dec)

- The ranked race is used up at the finish, not at the lights.
- Tagline: "Today's redditors are already on the grid. Catch them."
- The circuit map stays on the start screen for this round; the user will judge it in the next
  feedback round.
