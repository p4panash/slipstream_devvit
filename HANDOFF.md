# Slipstream: handoff (state at 30 Nov 2026)

Read this first, then `REPORT.md` (findings and numbers) and `README.md` (commands and URL parameters).

## What it is

A daily lane racer for Reddit's Game of the Day Hackathon (Devvit Web). The deadline is **Tue 8 Dec 2026, 6 pm PT**; judging runs 9–16 Dec. It's a possible **second entry** next to the main one, Culori (`~/Personal Projects/culori_devvit`), which must not be changed.

**Hook:** "Every day, race real redditors. They drove earlier; their cars still race." The cars in your field are **solid recorded runs**: they hold you up, and you can draft them. Ghost racers in the hackathon field (Ghost Run, Updraft, Skyline Gauntlet, Maist) all use harmless pass-through ghosts. Solid, draftable recorded cars are the difference.

**Two tests every idea must pass:**

1. It's fun with no one else around.
2. A stranger's action changes my next move.

Today it is a **local prototype only**: a Vite page, with no Devvit server, Redis or upload. The user played it on a phone, liked it ("I can see it having a good chance"), and has more feedback coming.

## UI overhaul, first pass (1 Dec)

Plan and the user's decisions: `plans/ui-overhaul.md`. Done in this pass:

- **Identity:** "Winter Grand Prix": Barlow Condensed (self-hosted, OFL), orange accent, chequered strips, slanted buttons, race-number plates (gold, silver, bronze). Tokens split in two: the **UI follows Reddit's light or dark mode** (`prefers-color-scheme`); the **scene** colours (`--a-*`) belong to the race's environment (`data-env="day"`; the dusk scheme is kept for dusk and night races later, `?theme=dark` shows it). The ◐ and Top 3 buttons are gone (ghosts always show when there are any).
- **Loading screen:** spinning wheel, wordmark, tagline "Today's redditors are already on the grid. Catch them.", progress as a car going round a lap of today's circuit (`circuit.ts`), chequered wipe into the grid.
- **Feed card (start screen):** today's circuit with four cars lapping it (SVG `animateMotion`, paused off screen), the board line, RACE (PRACTICE once your race is in), How to play (a card in the post, worded for touch or keys: `howto.ts`, `platform.ts`). No circuit/laps text line.
- **Grid:** no rules card. A bar with a "Today's race" or "Practice" badge, one line, a lane picker and START. **Start lights:** a row of three, lit like a traffic light: red, yellow (1 s each), then green and GO (2 s; was five red lights, changed 2 Dec). **BRAKE label:** a small red BRAKE pill over your lane's brake band (overlay canvas, sized to the lane; it pulses with the band when braking is urgent). Meant to go on harder days later.
- **HUD:** POS (big, flashes green or red on a place gained or lost), LAP with pips and a FINAL LAP banner, TIME with the lap split under it, segmented slipstream meter, race-control toasts under the HUD (slid, hit by, held up…). The rally-style pace note (arrow, corner, distance, BRAKE) was removed 2 Dec at the user's request: the brake band and its BRAKE label do that job.
- **Hints** (`hints.ts`, 6 tests): lane (the racing line's lane before the first corner), brake (the first braking point on lap 1; it takes over from any other hint), slingshot, item (id `trap`), boxed in. Never pause, one at a time, gone when done, at most twice a session if ignored. Done hints are saved **per platform** on the server (`POST /api/hint`, `ss:user:{id}` `hint:{touch|keys}:{id}`), on the device when logged out.
- **One ranked race a day** (server, 6 tests in `src/server/core/day.test.ts` with an in-memory Redis): the first race that arrives and checks out is ranked; the server refuses a second (`hSetNX`). It's used up at the finish, not at the lights (the user's call; quitting a bad start gives another try, accepted for the hackathon). Practice races are never sent. `me.best` became `me.ranked` (+ `me.rank`, `me.hints`); `Summary` has `loggedIn`, `myTimeMs`, `myRank`; `SubmitResult.improved` is gone.
- **Finish screen** (`Finish.tsx`): a chequered FINISH band, then a panel (bottom sheet on a phone, side panel on a wide screen) with (practice only) a PRACTICE badge and "Doesn't count on the leaderboard" on top, the race place plate, time, rank today and gap to #1 (practice: against your ranked race), a leaderboard row, your car's day, PRACTICE (or RACE AGAIN if your ranked race didn't save) and Customize car (logged in only). Behind it the race keeps going under a **broadcast camera** circling your car (`Frame.orbit`, framed into the space the panel leaves: `Frame.clear`).
- **Leaderboard** (`Leaderboard.tsx`, `GET /api/board`): Today and Yesterday, top 25 plus the rows around yours.
- **Customize car** (`CustomizeCar.tsx`, plan in `plans/customize-car.md`): model (10), paint (12), decal (none, twin stripes, centre stripe, side stripe, two-tone, chequered tail, roundel) and decal colour (the paints plus white and black). Your car behind the panel wears each pick (`tryLook` in `visuals.ts`; the camera frames it higher on a phone), Save (a sticky bar; on a phone the content fades into it with a down chevron while there's more to scroll) sends `POST /api/look`, closes the panel and shows a toast ("Car saved · others will see it"); closing without saving puts the saved look back. Stored per player (`ss:looks`, by username), so it applies at once to all your runs, today's ranked race too. Others see it from their next race: `DayPack.looks` → `lookFor` (players without a look, and bots, keep a model and colour from their name, no decal). Ghosts keep the medal tint (your model only). Decals are drawn in the paint's shader (`decals.ts`), fitted to each model's width and height; check them with `/garage.html?angle=all&decal=<id>`. Your own car wears your look; before you save one it's the orange Saloon.
- **Desktop:** the 520 px column is gone; the chase camera sits further back on wide screens; a pixel budget (3.6 MP) for the 3D and tags canvases.
- **Race of Champions:** dropped from the UI (TODO "Later"); `?view=champions` still works.
- **Not done yet:** your ranked run as a ghost in practice; avatars on the leaderboard (colour discs for now); a phone check of all of it; `docs/screens` are from before the overhaul.

## The week: difficulty, week boards, past races, demo data (2 Dec)

Plan: `plans/week-boards-demo.md` (the user's choices: 3-step difficulty, Day + Sunset, week board by points, past-date posts standalone).

- **Each day from its seed** (`dayOf`, `src/shared/day.ts`): the difficulty by weekday (UTC): **Easy Mon–Tue, Medium Wed–Thu, Hard Fri–Sun**. The place and time (40% Sunset) are random per date (the Alpine → Coast → City rotation and `SCENE_OFFSET` are gone). A past-date post's seed names its own settings: `2026-11-20~hard.city.sunset`.
- **Difficulty** (Medium is exactly as before):
  - Easy: no chicane or double apex, one hazard a lap, house bots a tier slower; the road shows the racing line, brake bands and BRAKE labels.
  - Medium: the line and bands, no BRAKE labels.
  - Hard: double apex and chicanes more often, up to three hazards (the third after the crate row, 15 m from the others; about half the Hard days have room for it), house bots as on Medium (a tier faster made Hard hopeless in tuning, see `docs/tuning/difficulty.md`); no line, no bands, no labels.
  - Player-facing text never says the aids go at weekends (the user's call): the difficulty chip says it.
  - `ss:parts` is now `ss:parts:v2:{seed}` (lines and house bots cached before were for the old circuits).
- **Time:** a Sunset day is the dusk scene whatever Reddit's theme (`data-env`); the menus still follow Reddit. `?time=day|sunset` and `?difficulty=` on the local page (`?theme=dark` no longer changes the scene).
- **Labels:** Track · Time · difficulty chip under the feed card's circuit and on the start card (`dayTags.ts`).
- **Standings** (`src/server/core/standings.ts`, rules in `src/shared/standings.ts`):
  - A day closes at the end of its date (UTC): the midnight job closes yesterday; reading the standings closes any of the last 8 days it missed (`ss:closed`). Top 10 get week points 25, 18, 15, 12, 10, 8, 6, 4, 2, 1; top 3 a gold, silver or bronze.
  - **This week:** closed days plus today's top 10 as provisional points ("+N today"); ties by wins, then podiums. `ss:week:{monday}` (5 weeks).
  - **Hall of fame:** like a medal table. `ss:fame` (counts), `ss:fame:rank` (sort), `ss:names`.
  - A finished day's post still opens, but every race is practice (`DayPack.closed`; the server refuses ranked runs on it). This replaced "a post can be ranked for 8 days".
  - Leaderboard tabs: Today, This week, Hall of fame (Yesterday went). The local glimpse shows the cast as sample week and fame boards.
- **"Post a past race"** (subreddit menu, moderators): a form with the date (last 30 days), difficulty (that weekday's or one), track and time (one or random). Its own board, open to ranked races, never in the week or fame. Title: "Slipstream · Friday 20 November rerun: Hard, City at sunset".
- **Demo data** (subreddit menu, `_dev` subreddits only; `src/server/core/demo.ts`, cast in `src/shared/cast.ts`):
  - "Load demo data": 16 made-up drivers (Reddit default avatars, their own cars) race this week's days so far as real runs (the server's sim, against the runs already in), one day per scheduler job (`demo-day`). Missing posts are created. Today gets about half the cast. Finished days close with them; the hall of fame gets their earlier trophies.
  - "Clear demo data": everything listed in `ss:demo` comes off; finished days are reopened and closed again (`reopenDay`), so real players' points and trophies come out as if the cast never raced; tyre marks are rebuilt from the remaining runs. The posts stay.
- **Tests:** `scene.test.ts` (day settings, difficulty), `standings.test.ts`, `cast.test.ts`, server tests for closing, provisional points, finished days, past races, demo load and clear.
- **Deploy:** most dates now have a different circuit. Deploy just after 00:00 UTC, or runs stored for today replay on another circuit.

## Three places: Alpine, Coast, City (3 Dec)

Plans: `plans/env-coast.md`, `plans/env-city.md` (the user's ask: a tropical place with palms, and an urban street circuit with a short tunnel).

- **One place per day, the same for everyone** (`sceneOf(seed)` in `src/shared/track.ts`): Alpine, Coast, City in turn by the UTC date; **8 Dec 2026 (the deadline) is a Coast day**, 9 Dec City, 10 Dec Alpine (`SCENE_OFFSET`; the user hasn't picked the launch-day scene yet). A seed that isn't a date is Alpine (tests, tools). `?scene=alpine|coast|city` overrides it on the local glimpse and dev pages (`pickScene`).
- **The driving is identical everywhere:** the same circuits, run-off drag, hazards and rules, so nothing about verification changed. Corner and straight names come from the scene (`NAMES`; lists the same length, so the random stream and the circuit are unchanged). The off-road toast says snow, sand or run-off.
- **Looks** (`src/client/scenes.ts`, `sceneLook`, day and dusk): sky, fog, light, the verge and ground (snow banks / a low dune / a flat street), the far ring (`alpineRidges` takes a `RidgeStyle`: snowy peaks; low green islands sinking into the sea; green hills specked with houses), and the sea for Coast and City (the land is an island round the circuit: a sand or paving disc, a Phong sea and surf at the shore). The palette tokens weren't renamed (the plan's rename was skipped as needless risk); scene colours live in `scenes.ts`.
- **Props** (`src/client/props.ts`, drawn in code like the pines; `gl.ts` places them, only the kinds a scene uses get a mesh):
  - **Coast:** palms, agaves, beach huts in pastel colours (instance colours), parasols toward the sea, a lifeguard tower by the start, white rope fences in the corners, a lighthouse on the shore.
  - **City** (its own random stream `city-props:`): steel barriers all the way round 2.8 m past the kerb (past the furthest a car can run wide), red-and-white concrete blocks through the corners, a pavement with lamps and planters, and two rows of buildings (a unit box scaled per instance; windows, shutters and roofs drawn in its shader from the world position, so they never stretch; lit windows at dusk).
  - Alpine is unchanged (the same random sequence; the pack models still replace the pines there only).
- **The City tunnel** (`tunnelOf`, own stream `tunnel:`): 24–60 m over a straight other than the start straight, 4 m in, 6 m before its end, 10 m clear of lane changes; most days have one (more than 40 of 60). Concrete walls and ceiling past the barriers, portals, two rows of ceiling lights, buildings on top. Inside, the light dims (hemisphere ×0.45, sun ×0.15) and the camera comes down to 4.8 m under the 7.2 m ceiling (it eases down 16 m before the entrance); the engine gets a short echo (`updateLoops`' `echo01`, from `GlView.tunnel()`). Lamps and planters skip the tunnel.
- **Feed card:** "Today: Alpine / Coast / City streets" under the tagline.
- **Tests:** `src/shared/scene.test.ts` (rotation, non-date seeds, names), `src/client/scenes.test.ts` (tunnel placement over 60 days, looks).
- **Sound:** Coast days have a gentle surf under the engine (low noise swelling every 6–7 s).
- **Not done:** gulls for Coast; a harbour with boats for City (the sea is there, no boats); tyre marks on the off-road ground.

## Tyre marks (2–3 Dec)

Plan: `plans/tyre-marks.md` (the user's idea: something on the map that grows as real players race).

- **Every accepted ranked run lays rubber** on one lap of today's road (laps folded together, the grid left out): `wearOf` in `src/shared/wear.ts`, from the server's own replay, so only checked runs count (practice is never sent; bots never count). Cells are 2 m along by 0.5 m across (48 columns, from a lane left of lane 0 to past the extra lane); two counts per cell, each run counted once: **line** (both rear wheel tracks, every metre between position samples) and **marks** (while braking, and 0.6 s after a slide, a run-off, a trap or oil).
- **Server:** `ss:wear:{seed}` holds the counts (16-bit, base64, JSON with `runs` and `rows`); `layRubber` adds a run in `submitRun` after it's saved, in a transaction (`watch`/`multi`/`exec`, 3 tries; a failure only loses that run's marks). `DayPack.wear` is a sparse pack: base64 of [cell u16, line level, marks level] for every cell with rubber, levels on a log scale against the day's busiest cell (never below 12 runs, so one run stays faint).
- **Client:** `setWear` (`visuals.ts`) unpacks it once; `gl.ts` draws an overlay ribbon on the road (not the snow) with a `DataTexture` (red = line, green = marks) and a small shader: the line a soft darkening up to 26%, marks as streaks along the road up to 60%, faded with the fog, under the racing line, hazards and live skids. Colour `--a-rubber` (day and dusk). Start card: "Rubber down from N redditors today: their lines are on the road."
- **Local glimpse:** `?wear=1` lays the simulated pool's runs (the bots without `pool`); `?wear=N` lays them N times (a busy day), e.g. `?pool=20&wear=20`.
- **Tests:** `src/shared/wear.test.ts` (4: wheel tracks folded over laps, each cell once; grid empty and braking marks; store, read back, levels rising with counts; base64), and a server test (none before a run, accepted runs add up, a refused one adds nothing).

## Race items (2 Dec)

Plan and the user's decisions: `plans/race-items.md`. Why: a friend was walled in by bots on a long corner in his first race; bots ignored cones and oil; oil played like cones; the user wanted the line to change from run to run.

- **Boxes give a random item** (the gold boxes, one row per lap, with a gold "?" on the lid and every side): **Ghost** (2 s driving through cars, see-through, no slipstream; it never ends inside a car: it stretches until clear, and once its 4 s are up a car still inside drops back behind), **Trap** (as before: 58% of speed kept, 0.8 s without throttle) or **Oil** (dropped a car length behind you). One item at a time; `T` (swipe down, Enter) uses it.
- **Odds follow the traffic** (`ITEM_ODDS` in `physics.ts`): a car within 3 car lengths ahead in your lane or right beside you: Ghost 60 / Trap 20 / Oil 20; one close behind: 10 / 45 / 45; both: 40 / 30 / 30; open road: 34 / 33 / 33.
- **Luck:** each race has a `luck` string; every draw hashes it with the car, box and lap (`luckInt`; the race stays plain data for `structuredClone`). Ranked: `rankedLuck(seed, prefix)` (`api.ts`), worked out by the server for `verifyRun`, so the client can't pick it and a restart draws the same. Practice: a session value plus the race count. Quick looks: `?luck=` (default `glimpse`). `Recording.luck` is stored with each run.
- **Rivals use items too** (bots and redditors alike, in your race): through a box in its lane a rival gets an item from the same odds; it drops a trap or oil after 0.5–3 s, or at once with a car 2 lengths behind it; it uses a Ghost when held up 20 ticks, or after 10 s anyway. A Ghost rival isn't held and holds nobody up.
- **Hazards and items hit everyone.** A rival crossing a track hazard its recording didn't drive over (it's off its recorded line there; `recXAt`) or any dropped item drops back (`Rival.slow`, paid at up to a third of its speed): cone 10 m, oil 2.5 m plus a slide toward the middle if that lane is clear, trap 24 m. A little under what the same hit costs you on a clear straight (14 m, 3 m, 33 m; tested). Rivals sliding or spinning wobble and leave skid marks; you hear hits within 40 m.
- **Oil** (the track's and dropped): 90% of your speed kept, 0.3 s without throttle, and a slide one lane toward the middle of the road (lanes 0–1 right, 2+ left, so never off the road), no steering for 0.5 s; a car alongside there stops the slide (doors touch).
- **Carry-over traps are retired** (agreed 2 Dec): `ss:spent`, `DayPack.spent`, `Recording.traps/hits/spent`, trap ids and `roadTraps` are gone; items last one race. `parseRecording` still reads older runs. The car's day counts each trap or oil from your car (as a rival in someone's race) that hit them (`itemHits`).
- **Screen:** the item slot shows the item's icon and name (pink trap, blue Ghost, dark oil); toasts for picking up ("Ghost! Swipe down to use"), using, hitting (`Slid on u/x's oil!`) and catching a rival (`u/x hit your trap!`). The `trap` hint keeps its id (saved flags stay done) and now says "Use it". How to play: "Boxes". Dropped oil is a smaller slick (`gl.ts`).
- **Measured** (4 days, 8 races each, quick autopilot): rivals drop 4–7 traps and oil and use about 3 Ghosts per race, and hit 3–5 things; the quick autopilot sees and dodges most of what's on the road.
- **Tests (11 new):** box pickup, odds by traffic, replay by luck (another luck plays out differently), drop, Ghost (passes through, no draft, solid only once clear), oil slide (all lanes, locked steering, blocked by a car alongside), rival cost vs yours, a rival off its line charged and one on it not, a rival using its item, your trap spinning a rival and a rival's counting for its car's day, items over a day; verify uses its luck. The solid-traffic test skips Ghosts.
- `?moment=ghost|drop|spin` freeze a quick look at a Ghost, a dropped item, or a rival spinning, near you.

## Hints, second pass (2 Dec)

Testers found the hints unclear, and on desktop the racing-line hint ("← for the racing line") kept coming back. Now only the three controls, each a big card: a moving hand (touch) or the keys (desktop), the action in big letters, and a short why.

- **Change lane** (`lanes`, a new id: old `lane` flags are ignored): 2 s after GO on the start straight ("Find a gap and pass the cars ahead"), or the first time you're held behind a car for 0.75 s ("Stuck behind a car? Pull out and pass"). Any lane change counts as done.
- **Brake**: the first braking point on lap 1 (about 1.6 s before you must brake). Not within 1 s of the corner (it would only flash).
- **Use an item** (id `trap`): when you pick one up.
- **Slingshot** (`sling`, added back 2 Dec at the user's request): when you're drafting and the slingshot is ready ("Change lane to slingshot"); firing it is done.
- **Brake, lap 1 only:** once it has shown in a race, it's saved as done when lap 1 ends, braked or not, so it never comes back on that platform. (Briefly it came back after sliding wide twice; the user found it showed too much, 2 Dec.)
- **A queue, never a cut-off** (user feedback 2 Dec: hints overlapped and dismissed each other): a hint due while another is up (or in the 1 s quiet after one) waits in `HintState.queue`, in the order it came due (braking first), and shows after, if it still makes sense then (re-checked). While the brake hint is still to come, no other hint starts if a braking point is within about 3 s at full speed, so the brake hint isn't stuck behind one.
- **Done stays a moment:** when you do the action, the card stays 1.5 s, green with a tick and a well done ("Nice braking: do it before every red band"; `HintStep.ok`, `data-ok` on `.hint`), then goes. A hint that goes without being done rests 10 s before it can come back.
- Gone: the racing-line and boxed-in hints. A hint not acted on shows at most twice a **session** (was per race). Phone: the card is under your car; a wide screen: beside the road on the right.
- How to play lines: change lane, brake, slipstream, boxes, real redditors.
- **Testing resets** (post menu, moderators): "Reset my race today" (`resetMyRace`: off the board and out of later fields, car's day cleared; the run stays in `ss:recs` and the attempt count stays, so the next run gets a new id) and "Reset my tutorials" (`resetMyHints`: every `hint:*` flag). Close and reopen the post after either. Local glimpse: `?reset=hints`.

## UI feedback round 1 (1 Dec)

- **Red, not orange:** the brand accent is racing red (`--accent`; buttons, wordmark, badges, stripes, the loading lap). Orange stays only for your own car and "you" (`--me`), so it still stands out. The user: orange "gives such a Claude feeling".
- **Feed card on a wide post:** the map and the text block share the same middle line; the text, the board lines and the Race/Practice + How to play group share one left edge.
- **Avatars:** `reddit.getSnoovatarUrl` cached in `ss:avatars` (username → URL) when a race is saved, and for you on your first `/api/day`. Shown on leaderboard rows and the finish screen's top 3 (`Avatar` in `ui.tsx`, colour disc with an initial as the fallback), on the 3D name tags of real players and ghosts (cropped to the head, `avatars.ts`), and on the feed card's map (today's fastest 3 and you; bots are plain dots). `?avatars=1` gives the local glimpse's fake players stand-in avatars.
- The toolbar hides while the leaderboard or your-car panel is open (it covered the close button on a phone).

## Devvit packaging (1 Dec)

The user asked for the Devvit packaging before a UI overhaul, with three things: (1) loading took up to 9 s, so a loading screen plus real speed-ups; (2) with no players yet, rivals must be bots, with names that are obviously not Reddit names; (3) no ghosts unless there are real top runs.

- **Devvit Web app** (`devvit.json`, name `slipstreamrace`, Reddit dropped the hyphen; v0.0.1 uploaded 1 Dec, installed on r/SlipstreamRace_dev until Reddit banned that subreddit under rule 2 on 2 Dec; testing moved to r/slipstreamrace_dev2, which the CLI made on first upload). Server in `src/server/` (Hono, Redis); see README "Devvit layout". Feed card `inline.html` (about 8 KB gzip) → Race → `game.html` in expanded mode. `npm run dev` stays the local glimpse (`vite.local.config.ts`, port 5320), so `tools/shoot.mjs` and `play.mjs` still work.
- **Why it was slow:** the client simulated a whole fake day at load (`simulateDay` with 40 Reddit-named bots: 0.7 s on a laptop, about 3 s on a phone), plus the racing-line search (0.3 s / about 1.2 s), all before the first paint, then the car models popped in. Now: no fake day; the server finds the lines and races the bots once a day and sends them (`primeLines`); the splash paints in about 60 ms; the first race's car models load behind the bar; shaders compile with `compileAsync` before the first frame; the splash fades on the first real frame. Measured with Chromium at 4× CPU throttle on the production build: playable at 3.3–3.9 s (was 6.2–6.6 s on the old dev page), of which about 2 s is one native task right after the first render (shader compile and upload on headless software GL; a real phone GPU should be much quicker). **Not yet measured on a phone.**
- **Bots:** `HOUSE` in `pool.ts` is now PaceBot, BrakeBot, SteadyBot, HopBot, WideBot, SundayBot, RookieBot (house: true, never `u/`). They fill the field after real runs (`src/shared/lineup.ts`). The fake usernames (`USERNAMES`) only appear in tests, tuning and `?pool=N` on the local glimpse.
- **Ghosts:** only real runs (others' and your own); none at all until someone has raced. The quiet-day rule still holds: a real run in your field isn't also a ghost, so with fewer than 8 runs there are often no ghosts. The Top 3 toggle hides when there are none.
- **Results card:** "Your car's day" no longer simulates; it says whether the run was saved (or why not: logged out, other day), and that your car joins later fields.
- **Runs:** best per player per day (`ss:runs:{seed}`, board `ss:board:{seed}`); every run that was ever someone's best is kept by id (`ss:recs:{seed}`), so any field can be rebuilt; run ids are `{userId}.{attempt}`. (Spent traps, `ss:spent`, were retired 2 Dec with the race items.)
- **Anti-cheat (second pass, 1 Dec):** the server trusts only the inputs. `POST /api/start` at the countdown stores the server's clock; a run must arrive no sooner than 95% of its own race time after it (no computed-offline runs posted instantly), and within 20 min. Each field id must be a bot or a run the server stored; the race's luck is the server's own (`rankedLuck`, since 2 Dec). Then `verifyRun` (`src/shared/verify.ts`) replays the inputs against that field from the start lane in `x[0]`: the finish tick and time must match exactly, and the server stores its own replay (with the Reddit username), not the client's. Refusals are logged with the reason. Not covered: a scripted player driving in real time (inputs look human); picking a favourable field among stored runs.
- **Car's day (real, 1 Dec):** each verified run gives every real car in its field a race on its owner's tally (`ss:carday:{seed}`: raced, won, podium, towed, held up, who it beat, whose car its traps and oil hit), from the server's replay (`carRaces`, `addRace`). `/api/day` sends today's tally and yesterday's (rank, board size, best, tally); the start card shows "Yesterday" and "Today so far", the results card "So far". It fills in as later drivers race: check back later the same day or the next.
- **Tests:** `src/shared/devvit.test.ts` (bot names, all-bot field, ghosts real-only, parse round trip, replay check: honest passes, faked time / edited inputs / other field refused, tallies). 71 pass.
- **Next:** user: pick a dev subreddit, `npm run login`, `npm run playtest`, phone check of load time and feel. Then the UI overhaul.

## Latest session (29 Nov, late): arcade chase view and traps

(The traps that carried over into later races were replaced on 2 Dec by race items: see "Race items" above.)

The user asked for (1) a 3D arcade vibe in the spirit of a modern arcade racer (behind-the-car, curvy road, kerbs; no sun or skyline needed; "the way we handle the race is good", so the rules stay) and (2) traps you leave behind, which carry into later players' runs while nobody has hit them.

- **Chase view** (`src/client/chase.ts`, now the default; `cam=top` keeps the old view): a pitched pseudo-3D camera (5.5 m up, 6.5 m back, solved so your car sits at 75% of the screen height), road strips every 2 m out to 320 m, curvature from the corners (capped at 1/29 m), cosmetic seeded hills, red/white kerbs, chevron boards on the outside of corners, pines, birches, lamps, chalets, a far ridge that slides with the heading, a start gantry and chequered line. Cars are drawn from behind with a flank sliver, brake lights, and a stripe and spoiler on yours. Cars behind you are see-through, ghosts behind you are hidden, the draft is a cyan tunnel on the road, spins rock the car with tyre smoke, and the slingshot adds speed lines. The light scheme (bright alpine day) is now the default; dark is a vivid dusk. Tokens are `--a-*`.
- **Traps** (engine, pure and deterministic, 5 new tests): `Track.crates` (one row per lap, 2 of 4 lanes, its own RNG stream so circuits and hazards didn't change); input `T` drops the trap you carry a car length behind you; `Race.traps` are the field's still-live traps (landing at their drop tick + grid delay); a hit keeps 58% of speed with 0.8 s of no throttle and spends the trap. `Recording` gained `traps`, `hits`, `spent`. `simulateDay` spends traps in arrival order (`Day.spent`). Bots: quick/expert drop on the run-in to a corner, rookie/club about a second after pickup; bots dodge traps they see like hazards. Your car's day reports who your traps spun.
- **Measured** (pool 40): 0.9–2.4 traps dropped per run, 0.3–1.0 hits per run, 2.5–7.6 live traps on the road in later runs, a mean 0.13–0.36 s lost to traps per race.
- **Inputs:** traps add up to 3 more inputs per race (already over target).

## Feedback round 3 (29 Nov, night)

- **Start on your spot:** `placeField(recs, startLane)` gives every car offset 0, delay 0 and `fromX` = your start lane; `placedPos` eases x from `fromX` into the recorded line over `MERGE_TICKS` (90). `Race.phased[i]` starts true for cars within a car length (+0.5 m) of you and turns false for good once that gap opens; phased cars don't block, refuse lane changes or tow. Drawn see-through. The top-3 ghosts start on your spot too. The Race of Champions starts each car in its own lane. Tune after: drafting changes the finishing position in 60% of races; blocking mean cost 0.23 s (was 0.88), costs over 0.3 s in 32% (was 67%); best line changes on 4 of 7 circuits with 3 strangers' runs, 7 of 7 at pool 40.
- **Flashing:** road strips now start 4 m behind the camera (the bottom band used to flip between road and snow every 2 m), the road and snow are flat colours (alternating shades strobed), kerb blocks are 4 m, the chevrons no longer blink, the brake band pulses gently, and name tags keep their place frame to frame.
- **Camera:** it turns toward the road 18 m ahead (smoothed yaw), so hairpins stay on screen. The start gantry fades out close to the camera.
- **Keys:** Enter drops the trap (↓ and X still work), Enter starts from the start card, and Space/Enter never trigger a focused button mid-race.

## Feedback round 4 (29 Nov, night): corrections

The user said round 3 got two things wrong: the **ghosts** (the top 3, each its own see-through recording) start on your spot, but **the drivers you race** start on a grid. And the camera flashed in curves.

- **Grid:** `placeField(recs, startLane)`: the 2 fastest alongside you (lanes furthest from yours first, offset 0), the rest in rows of 3 ahead (ROW_GAP 8 m) in the lanes that aren't yours, slowest at the front; `fromX` = slot lane, easing into the recorded line over MERGE_TICKS. `Race.phased` is gone. `DRAFT_FROM_TICK` = 150: no drafting in the first 2.5 s. Ghosts: `asGhost(rec, startLane)`. Champions: everyone on the line in their own lane.
- **Tune after:** drafting changes the finishing position in 59% of races; blocking mean 1.09 s, over 0.3 s in 64%; net effect of the field −1.01 s (the slow front row holds bots up); best line changes on 3 of 7 circuits with 3 strangers' runs, 4 of 7 at pool 40. If blocking feels heavy, options: fastest at the front, or a wider row gap.
- **Curve flashing:** the road's sideways shape was integrated on the 2 m strip grid, so in curves the whole bend wobbled as strips passed (and the camera's turn read the same jittery point; the ridge read the heading in whole metres). Now the shape is the integral of an interpolated heading on whole world metres, so it moves continuously; the ridge uses the interpolated heading too. Measured frame to frame 30 m ahead through a hairpin: mean wobble 0.40 m before, 0.01 m after.

## Feedback round 5 (29 Nov, night)

- **Smooth motion:** the sim steps at a fixed 60 Hz, but phones refresh at 120 Hz or unevenly, so drawing the latest step made the road (and the lane stripes most visibly) judder. Stage now draws each frame between the last two steps (`alpha` = leftover time × 60) for you, the field, the ghosts and the camera, and the Race of Champions too. The camera's smoothing in chase.ts is frame-rate independent (`ease`).
- **Ghosts are only ghosts:** they were never in the sim (no blocking, towing or traps). Now a run is never both a ghost and a rival: with 8+ runs in the pool, the top 3 are excluded from `chooseField`; on a quieter day, a run picked as a rival is dropped from the ghosts.
- **Grid behind the line:** `START_BACK` = 11 m. `createRace` starts you at −11 m (every run, so times compare; races are about 1 s longer). The front row is 3 m behind the line. Crossing the line off the grid isn't logged as a lap. New test.

## The 3D view (29 Nov, late night)

The user still saw the lane stripes flash in the 2D view and chose to move the road to WebGL with three.js. The hackathon rules name three.js as a welcome technology ("React, Phaser, three.js"). `src/client/gl.ts` is now the default view (`cam=3d`); `cam=chase` (2D, also the automatic fallback without WebGL) and `cam=top` remain. The engine, React screens and tests are unchanged.

- The road follows the circuit's true shape, so hairpins are real; cosmetic hills of ±2.2 m; verges slope away from the road so close hairpin legs never cover it.
- Smoothness comes from mipmapped, anisotropic textures for the lane lines and kerbs (no sub-pixel shimmer), plus the existing drawing between engine steps.
- Bundle: 834 KB min / 236 KB gzip (was about 87 KB gzip). For the Devvit inline entry, consider loading three.js lazily or keeping the inline view light.
- Not verified on a phone yet: smoothness and frame rate.

## Closed circuits (30 Nov)

The user saw a road crossing the start and snow on the road in the 3D view. Cause: the circuit didn't close, so laps were laid out one after another and crossed earlier stretches; hills were along the lap, so close stretches could sit at different heights.

- **Engine:** `makeTrack` now builds the paperclip above. New tests: 60 days all build, close (to 5 cm by integration) and have one hairpin, one carousel, the S-bend and a crate row.
- **3D view:** `buildGeo` wraps before the line to the end of the lap; `gl.ts` builds a lap back and draws exactly one lap at a time (340 m ahead, the rest behind), with gantries, markings, hazards and crates copied from lap −1 to lap 3. Hills are a height field over the map (slopes ≤ 3%), and the snow banks fall 1.6 m in the first 8 m, so a nearby stretch can't poke through.
- **Tune after:** expert race about 67.7 s (was 62.3); drafting changes the finishing position in 53% of races; blocking mean 0.78 s, over 0.3 s in 57%; best line changes on 2 of 7 circuits with 3 strangers' runs (fewer line choices on a paperclip), 4 of 7 at pool 40.

## Solid rivals (30 Nov)

The user's screen recording showed three things: rivals **swapping places just before the start line**, u/lumen_ray **driving through** the player's car from behind, and the player **boxed into cones** ("is alongside" refusals).

- **Cause:** rivals were pure replays (`placedPos`). Every recording starts from the back of its own grid, and most start in the lane of the first corner (in most fields 4–5 of 5 head for the same lane). The grid put them in different slots, then eased each one into its recorded lane over 1.5 s without looking at anyone, so they converged through each other and through you at the line. A faster recording also drove through you from behind. And `alongside()` counted a car up to 5 m behind your nose, so cars you could barely see refused your dodge.
- **Fix, in the engine (`sim.ts`, pure, integer-only, deterministic):** each rival is a `Rival` (lane, lane change, `lag` behind its recording). `moveField` moves the field front to back with you in the order: every car is held behind the car ahead in its lane. A rival moves toward its recorded lane only with a real 18-tick lane change into clear space (`RIVAL_GAP` = 6 m, plus 1.5 s of closing speed for a faster car behind: no cutting in), never before the start line; held 20 ticks behind a slower car, it pulls out to pass (not into a hazard). Time lost in traffic (`lag`) comes back only in a slipstream (+1.8 m/s while drafting, as for you): the user rejected a free catch-up. `alongside()` now only counts cars beside you or just ahead (a car behind gives way). Boxing in is a valid move (the user rejected a "give room" rule): the real problem was that it happened right after the start, before the race had developed. Rival traps land under the car. Race places use `rivalTimeMs` (its time in this race). The Race of Champions runs as a race too (`createReplay`), 4 abreast. `placeField` sorts each row's lanes by where its cars head. Ghosts are unchanged (still pure replays from your spot).
- **A clear start:** since the closed circuits, the start straight was the only straight long enough for hazards, so both sat 30–100 m after the line, where the field is still bunched off the grid. Now hazards go on any straight with room (15 m in, 30 m after the line, 20 m before the braking zone), and one in the first `HAZARD_FROM_LINE` (150 m) is on the road only from lap 2 (`hazardOn`, used by the sim, the bots and the 3D view). 185 of 200 days get 2 hazards, the rest 1.
- **Tests (9 new, 41 in all):** 24 full bot races (6 days × 4 grids × 4 skills), every tick: no two cars ever overlap, nobody changes lane before the line, everyone finishes, no refusal from a car behind; a clear lap-1 start; lost time comes back only in a slipstream; grid row order; a held rival's race time; replay stays exact.
- **Tune after:** blocking mean 0.55 s (was 0.78), costs over 0.3 s in 54% (was 57%); drafting changes the finishing position in 51% (was 53%); net effect of the field −0.84 s (was −0.82); best line changes on 4 of 7 circuits with only 3 strangers' runs (was 2), 7 of 7 at pool 40. Expert over naive in a field shrank to 1.29 s (was 2.82 s; solo 2.80 s): traffic now weighs more against skill.

## 3D only, and no void after the finish (30 Nov)

- **The 2D views are gone** (the user's call: "Why do we still offer support for the 2D logic"). `chase.ts` (2D chase view) and `render.ts` (top-down view) are deleted, along with the `cam` URL parameter, the canvas tilt maths in Stage, `buildScenery`, and the unused `--c-*` tokens. The types and palette the 3D view needs live in `frame.ts`. Without WebGL the stage says so instead of falling back.
- **The void after the finish:** the road was built to 290 m past the finish while the view draws 340 m ahead, and your car keeps rolling behind the results. Now the road is built to 420 m past it, and beyond that `gl.ts` draws the frame whole laps back (`lapBack`/`frameBack`; the circuit is closed, so it's the same road); the chase camera's heading smoothing wraps angles (`turnTo`), so the lap jump doesn't spin it. Checked at 150, 400 and 900 m past the line.

## Driving feel (30 Nov)

The user: the car should accelerate whenever it isn't braking (the throttle hold and the in-corner speed cap felt wrong), and the slide (an instant one-lane jump with a speed cut to 55%) didn't feel natural.

- **Throttle:** on whenever you aren't braking. `COAST_ZONE` and the in-corner cap are gone. In a corner the tyres put down only as much power as the grip holds (`gripAt`: each lane's safe speed blended by lateral position), and the grip rises by up to `EXIT_GAIN` (25%) over the second half as the corner opens up, so you accelerate out of every corner (not on S halves). The HUD shows "grip N" in corners.
- **Understeer instead of the slide:** over `SLIDE_TOLERANCE` (103%) of the grip where you are, the car runs wide: `Car.wide` (lane-hundredths) drifts outward at (‰ over − 30) / 12 a tick (1–12), the tyres scrub (‰ over) / 2 mm/s a tick (at most 300, less than the brakes), no throttle. Drifting outward raises the grip, so a little too fast is a small drift that corrects itself; past halfway you're in the next lane. Back under the limit it settles to the middle of its lane (3 a tick). Past the outer lane is the snow: 800 mm/s a tick of drag, then 1 s with no throttle once back on the road. A car beside you on the outside stops the drift at 25 with a bump (92% kept): never through it. A swipe while drifted brings you back to the middle of your lane first. Corner progress uses the lane length at your lateral position, so drifting wide is a longer way round.
- **S-bends:** without the throttle hold, the car accelerates on the straight between the halves, so each half has its own number (`Corner.hold` is gone); one more brake per lap.
- **Tests (6 new):** the car accelerates through a corner under the limit; at the limit it holds its lane; a little too fast it drifts smoothly (no step over 12) and settles in a lane; far too fast it ends on the snow; a car on the outside stops the drift; running wide is slower than a clean line, even one in the faster outer lane; the car accelerates out of the second half.
- **Tune after:** expert race 62.4 s (was 67.7: cars now accelerate out of corners); best line changes on 7 of 7 circuits with only 3 strangers' runs (was 4); expert over naive in a field 2.21 s (was 1.29); blocking mean 0.41 s, over 0.3 s in 48%; drafting changes the finishing position in 52%. Bot inputs rose to 29–38 per race (was 22–26), mostly the extra S-bend brake; humans will make fewer, but it's further from the 6–10 target.

## Car animation (30 Nov)

The user asked for a better drift animation and a lane-change animation (the old one was a 6° nose turn that switched on and off). All client-side in `gl.ts`; the engine only gained `Car.drift` (how far the car ran wide this tick, for drawing).

- **Pose per car** (`poseOf`): the drawn sideways position follows the engine's through a critically damped spring (20 rad/s), so a lane change eases in and out; the nose points along the car's actual path (sideways speed against forward speed, up to about 18°), and the body rolls away from the turn. Rivals get it too.
- **Drift:** `DrawCar.drift` (yours from `Car.drift`; rivals when their recording slid) swings the tail out, nose into the corner (up to about 24°), easing in fast and out slowly; tyre smoke from both rear wheels grows with it.
- **Skid marks:** the 3D view now draws `Frame.skids` as an instanced layer of dark streaks under the rear wheels that fade back to tarmac over 5 s; they're laid only while sliding (running wide, or spinning on a trap or oil).
- Name tags follow the drawn position. Checked on recorded clips: lane changes steer, a flat-out hairpin entry drifts tail-out with curved skid marks.

**Next:** see `TODO.md` (braking lines instead of grip/hold numbers).

## Racing line (30 Nov)

The user asked for braking lines instead of the grip/hold numbers, then: "The racing line should be over multiple lanes, because there will be curves that will be better to attack them from lane 3 then move gradually to the first 1". Inside lane was always quickest before (grip depended only on your lane), so the engine had to reward a crossing line first. The user chose outside-in-outside.

- **Engine:** each car remembers where across the road it turned in and how far in it got before the apex (`Car.lineAt/lineFrom/lineApex`). `lineCredit`: before the apex, how far in you've come since turn-in; after it, what you crossed in is kept only as far as you move back out, fading by the exit if you stay inside. `lineGrip` raises the lane grip by `CORNER_SPECS[type].line` ‰ for crossing the whole road (hairpin 450, medium 300, gentle/esse 250, carousel 200). Over the limit, a swipe toward the inside stalls (`lc` doesn't advance) until the grip is back: without that, chaining swipes dodged the understeer and a line could carry 79 km/h into a 39 km/h hairpin.
- **Bug fixed:** `gripAt` was given the race position, so on laps 2 and 3 every corner had its full exit grip (+25%) from turn-in. It takes the lap position now (test: over the limit on lap 2 runs wide).
- **`src/shared/line.ts`:** `findLines` runs a solo expert on a clean copy of the circuit (no hazards or crates) and, corner by corner on lap 2, does coordinate descent over entry/apex/exit lane, when the swipes start (‰ of the corner), the gap between swipes and the braking speed, from 8 starts (each lane held, each outside lane cut to the inside), timed from just after the previous corner to a little way down the next straight (snapshots with `structuredClone`). About 200 ms per circuit; cached per seed (`racingLines`). `guidesOf` records lap 2 of the run on the lines: the path and braking zone per corner, for painting. `brakeTarget`: the line's speed when you're in its entry lane, else your lane's grip.
- **Driver:** `CornerLine` and `Skill.lines` (per race corner, like `plan`). A bot on a line moves to its entry lane, swipes toward the apex from `inAt`, toward the exit from `outAt`; kept out of the entry lane by traffic, it brakes for the lane it's in. `expertSkill(track, tier)` in `pool.ts`; house experts, pool bots that know the line and the autopilot use it. The old lane-plan descent (`expertPlan`) is now the line's entry lanes.
- **View:** the road numbers, the callout's lane numbers and the HUD's "brake to"/"grip" are gone. `gl.ts` paints each corner's guide as a ribbon (smoothed, cut into 8 m pieces for culling); colours: see the follow-up below. Tokens `--a-line`, `--a-line-warn`, `--a-line-brake`. The BRAKE band, lane tint and brake lights are unchanged; the band and the callout's BRAKE use `brakeTarget`.
- **Tests (5 new, 50 total):** grip on lap 2 = lap 1; the credit rules; the stalled swipe; on the test hairpin the found line comes in from outside, cuts to the inside and beats every single lane; the day's lines are deterministic, stay on the road and brake before turn-in.
- **Tune after:** expert solo 58.6 s (the lap fix made single-lane driving slower: the same middle-lane bot is 64–69 s); the line is worth about 7 s a race solo. Bot inputs about 60 per race (was 29–38). In a field the expert loses 3–5 s and often finishes last: rivals hold the lanes the line needs. Drafting changes the place in 53%; blocking mean 0.41 s. See TODO.md "Open".

### Follow-up (30 Nov): looser bots, line only near corners, pedal colours

- **Bots don't follow the line religiously any more:** `Skill.lineFaith` (% of corners they drive the line at all; otherwise they hold its entry lane) and `Skill.lineSlop` (± ‰ jitter on when they swipe, and a lineSlop/3 % chance per step of stopping a lane short of the apex or the exit). Rookie 45/150, club 65/110, quick 80/70, expert 90/40; decided once per corner from the bot's seed. The line search drives with 100/0. Tune after: rookie 66.4, club 63.4, quick 61.8, expert 59.7 s (before, all tiers sat within 2 s); inputs 41–55.
- **Only where it's needed** (second pass, after the user saw long green stretches on the straights): each guide covers only where the line asks for something, a lane change, a lift or the brakes, counted from 40 m before the braking (or turn-in) to the exit, plus 10 m before the first and 8 m after the last. Plain gas in one lane has no paint, so a corner taken flat in its lane shows nothing. In practice the line starts 15–50 m before a corner and ends about 7 m past the exit.
- **Colours:** each sample of the guide records the pedal on the reference run (`Pedal`: gas, lift = no gain on the grip limit, brake); the paint is green for gas, yellow for lift (and the 10 m before the brakes), red for braking, blended. Tokens `--a-line` (green), `--a-line-warn` (yellow), `--a-line-brake` (red).
- **TODO:** show the line only on easy rounds.

## Contact, second pass (1 Dec)

The user: a slide shouldn't cost as much as a deliberate lane change; a hit from behind should push the car in front and slow the one that hit.

- **Slide into a car** (running wide onto a car on the outside): `BUMP_KEEP` 96% (was 92%); a swipe into a car alongside stays `CONTACT_KEEP` 92%.
- **You hit a car ahead:** you still bounce to 92% of its speed; it's pushed `REAR_PUSH` (0.5 m) forward, gained over about half a second (`Rival.push`). A rival's `lag` can now be negative (ahead of its recording); `rivalTimeMs` counts that as time gained.
- **A rival hits you from behind:** you're shoved forward `RAMMED_PUSH_V` (+1.5 m/s; no more wobble); it's knocked back `CONTACT_LAG` (1 m).
- **Once per car every 2 s** for both rear hits: the throttle is always on, so the car behind kept ramming every half second (8 hits behind a slow car; 4 rams from a faster one). In between, closing fast just slots in behind.

## Contact between cars (1 Dec)

The user: "Add the ability to collide with others." Cars were solid but never touched: a swipe toward a car alongside was refused, and catching a car (or being caught) slotted in smoothly behind it.

- **Swipe into a car alongside** (`sideContact`): doors touch instead of a refusal. You keep `CONTACT_KEEP` (92%) of your speed and lurch `CONTACT_LURCH` toward it, then settle back in your lane; it drops back `CONTACT_LAG` (1 m, made back only in a slipstream). Once per car per half second. A carried-on swipe into a car does the same. Bots still look before they swipe.
- **You run into a car ahead** (`holdMe`): closing faster than `REAR_HIT` (2.5 m/s) is a hit: you bounce to 92% of its speed; it's knocked back 0.5 m.
- **A rival runs into you from behind** (`moveField`): closing faster than `REAR_HIT`, you wobble: no throttle for `RAMMED_TICKS` (⅓ s); it's held behind you as before.
- **Knock-back is spread out** (`Rival.knock`): a rival loses the distance at about ⅛ of its pace over about half a second. Applied in one tick, it froze the rival and stopped you dead behind it.
- **Log and view:** `contact` (you hit car) and `rammed` (car hit you); fx `bump`; a thud (`sfx.hit`) and toasts "Hit X" / "X hit you"; the car you touched flashes; the race story says "Traded paint with X" or "X ran into you".
- **Fixed on the way:** a carried-on swipe now checks the next lane at the start of the next tick, before anything moves (like a swipe and the forced merge): checked after your move, a car 4.2 m behind looked clear and you merged into it (`nov-13`, lane 3).
- **Tests:** side contact (both lose time, you stay in your lane, no double charge); being run into from behind; running into a slow car (one hit, then held at its speed). The racing-line test allows a brake press up to a tick's travel past turn-in.

## Corners after famous ones (30 Nov)

A friend's idea: borrow corners from F1 circuits. The user agreed to generic pieces (no real names: trademarks), and said the inputs per race are fine as they are (21–40 for bots).

- **New corner kinds (`CORNER_SPECS`):** `chicane` (two 60° flicks, r 12 m, opposite ways, 2–5 m apart: slow, a brake), `double` (a double apex: two 90° bends the same way, r 24 m, 8–14 m apart), `sweeper` (90°, r 55 m: the inside needs a lift, the outside is nearly flat), `kink` (30°, r 40 m, a pair on the back straight). An esses chain is four esse halves. `linked(kind)` (esse, chicane, kink): no exit gain on the first half (was esse only).
- **Generator (`track.ts`):** a layout is a list of `Part`s (straights and corners), two of them free (a straight's length or a corner's radius). `solve` closes the loop: the lap's end point is linear in each length and radius, so three walks and a 2×2 solve give them (+ − × ÷ and the √3 table: the same on every machine); bounds, a 380–650 m lap and `selfClear` decide. `layoutOf` (its own stream `layout:<seed>`): the paperclip (60%: start straight, the tight end (hairpin 70%, double apex 30%), the back straight with its middle, the carousel, solved: start length and carousel radius) or the rectangle (40%: start straight, sweeper, side, 90°, back straight with its middle, 90°, the short side (solved, with the start length), 90°); the middle: S-bend 40%, chicane, esses chain, kinks 20% each. A layout that fails 30 tries falls back to the classic paperclip. Classic paperclip days draw from `track:<seed>` in the same order as before.
- **Over 120 days:** every corner kind shows up; rectangles about 45%; no rectangle with an esses chain (too long). Expert solo times: paperclip with S-bend 57–68 s, chicane 58–62, kinks 52–57, esses chain 73; rectangle 64–70.
- **Fixed on the way:** the forced merge (lane ends) now runs at the start of the tick, before anything moves, like a swipe: run after your move, it let a car 4 m behind look clear and you merged into it (seen on `dec-01`).
- **Tests:** the circuits tests now check paired bends (opposite for esses, chicanes and kinks, the same way for a double apex, close together), every day closes within 5 cm at 380–650 m with a crate row, and every corner kind turns up in 60 days; the racing-line test brakes for the slowest corner (today's circuit is a rectangle).

## A lane more, a lane fewer; one swipe across lanes (30 Nov)

The user: rivals on the racing line fill the road, so there's no room to pass. "Add some sections with an additional lane. Also, one with one less." And cut the inputs per race. The line losing places in traffic is intended (most racing games).

- **Engine (`track.ts`, `sim.ts`, pure and integer):** `Track.spans: LaneSpan[]`: `extra` opens lane 4 (`EXTRA_LANE`, beside lane 3; `MAX_LANES` = 5) from `from` to `to`; `narrow` closes lane 0 or 3. `laneOpen`, `closesAhead`, `mergeLane`. Corners, the grid and the racing line stay 4 lanes. `laneSpans` (own random stream `lanes:<seed>`, so circuits, hazards and crates are unchanged unless a hazard would sit in a closed lane): a closed lane (12–35 m) on a straight other than the longest, 10 m in to 25 m before its end; an extra lane (20–45 m) on the longest straight (the start straight, from 30 m after the line, ending 45 m before the hairpin or carousel); with no other straight long enough, the closed lane follows the extra lane on the start straight. 60 days: 56 have an extra lane, 43 a closed lane; a few with a short start straight have neither. No hazard or crate where a lane is closed or where the extra lane ends.
- **Rules:** you can't swipe into a lane that's closed a car length ahead. Still in a lane where it ends: you hit the cones once (`CONE_KEEP`, a 'cone' event) and merge toward the middle as soon as nobody is alongside; until then you scrub `BRAKE` a tick (`mergeIfClosed`). Rivals won't move into a lane closing within 30 m, merge out of one before it ends, and wait at the cones if they can't (held). Bots treat a lane ending within 60 m as a hazard and use the extra lane to dodge or pass (someone is in it about 2% of race time).
- **One swipe across lanes:** new keys `l`/`r` carry the current swipe one lane further (`Car.more`, not counted as an input; each lane needs to be open and free when the car gets there, otherwise it stops and logs a refusal). Touch: after the swipe fires (22 px), each further 70 px the same way adds a lane. Keys: Shift+arrow crosses the road. Bots cross to their target lane in one gesture; the racing-line search uses the same driver, so lines re-optimise around it.
- **Inputs:** bot races now 21–40 inputs (were 26–56); swipes about halved; about 12 brakes a race (one per corner). The 6–10 target needs fewer corners or laps: open (TODO).
- **View (`gl.ts`):** the extra lane is a tarmac strip outside lane 3 that opens and closes over 20 m, with a dashed line and an edge line; the right kerb, verges and props move out with it. Where a lane ends: six cones angling in from the closing point; a closed lane is hatched with a row of cones along it. `fixed` objects can run along the road (`to`).
- **Tests (6 new):** one input for a carried-on swipe; a car alongside stops it; open/close/merge rules; swiping into the extra lane only where it's open; the cones once and the merge; 60 days of spans on straights, clear of the corners, no hazard or crate in a closed lane.

## Other maps (proposal, 30 Nov)

How I'd generate circuits beyond the paperclip, keeping what makes this one work (closed exactly with integer-safe maths, never near itself, hairpin/carousel/esses as named moments):

- **Templates, solved to close.** Each layout is a list of pieces on the 30° heading grid with two or three free lengths (and maybe one free radius) solved so the loop closes, as `makeTrack` does now. Candidates: the paperclip; a triangle (three ends: 120° bends); a kidney (one long sweeping carousel, a hairpin on the inside); an L (a 90° pair and a hairpin); a figure-8 with a bridge (the one place the road may cross itself, drawn as an overpass). The seed picks the template on a weekly rhythm (e.g. Sunday the long one) and the parameters per day.
- **Pieces, not just shapes:** corner kinds (gentle, medium, hairpin, esse, carousel) and straights with spans (extra lane, closed lane, later a pit-style split); `selfClear` stays the gate.
- **Themes per map:** a theme is a scenery set plus a palette: snowy mountain (today), forest, lakeside town, a race circuit (the grandstands, `SCENERY.stands`), night. Chosen with the template, so a "track day" gets stands and barriers, a "village" gets houses and street lights.
- **Fair by construction:** every template gets the same tests as today (closes, never near itself, every day builds, crates and hazards placed, line found), and the tune numbers per template (expert time 55–70 s, drafting and blocking matter) before it joins the rotation.

## Ghosts on your car (30 Nov)

The user saw the ghosts wrapped around their car on the grid (every ghost starts from your spot, and its model can be bigger than yours). `gl.ts` now hides a ghost while it overlaps your car: within a car length along the road and 0.6 lane across. It shows once either of you moves out of the other's path, and also hides if a ghost later runs right through you. Its tag already showed only 4 m ahead or more.

## Roadside from packs (30 Nov)

The user: "the rest should match the cars". First pass, from the packs in `poly assets/` (all CC0; see TODO for what each holds):

- **Swapped in:** pines → Kenney Holiday Kit snowy pines in two variants (`pine`, new `pineB`), birch → Holiday's plain pine, snow banks → Holiday's snowy rocks, lamps → City Kit Roads' curved street light. **New:** Racing Kit covered grandstands along the start straight (`stand`: 70 m before the line to 30 m after, 11 m apart, both sides, seats toward the road; trees are kept out of that stretch). Where the paperclip's other leg runs close, the clear-of-road rule drops them (usually the inside). **Off on this map** (the user: too much for the snowy circuit): `SCENERY.stands` in `gl.ts` is false, so none are placed and trees fill the start straight again; the model, its loading and the placement stay for a track-themed map.
- **How:** `packs.ts` loads each GLB once (`loadProps`), bakes it into one geometry with vertex colours (palette texture or material colour), base on the ground, scaled to a height and turned so the side that faces the road is +x. `gl.ts` keeps its procedural shapes as the first paint and sets each instanced pool's geometry when the models arrive. The models are shared across views, not disposed by them.
- **Unchanged:** chevron boards, the SLIPSTREAM gantry, chalets, hazard cones, crates and the far mountains (the two loose mountain GLBs have no confirmed licence).
- **Size:** 228 KB in `public/env/` (cars 1.6 MB).
- **Check:** `/garage.html?props=1` shows the props in a row with +x (road side) to the right.

## Cosmo cars (30 Nov)

The user chose "Low Poly Cars" by Cosmo (CC0) over Quaternius and Kenney Car Kit; the roadside should match its look. The procedural lofted cars are gone (`cars.ts` rewritten; history has them).

- **Files:** ten GLBs in `src/client/public/cars/` (1.6 MB), renamed to generic ids: saloon (coupe), hyper (fenyr), wing (ghini), gt (italia), wedge (lamb), muscle (kamaro), cruiser (mobil), hatch (rally), suv (armor), van. Left out: jeep (its seven-slot grille is a trademark) and police. The pack's only texture is a plain colour-swatch palette (1000×720, identical in all 12): no badges or text anywhere.
- **Loading:** `loadCar(id)` / `carGeos(id)` in `cars.ts` import three's GLTFLoader on demand (its own 13 KB gzip chunk) and build each model once, shared by every view. `gl.ts` skips a car or ghost until its model has loaded (a moment on first sight). The main bundle is about the same size as before (241 KB gzip).
- **Split for drawing:** each triangle is classed by its material and palette swatch: `glass`; `light` → tail (back half, drawn in `--a-tail`/`--a-brake`, so brake lights work as before) or head (front half, `--a-headlight`); the model's paint swatches (`PAINT` in `cars.ts`, never on wheel nodes) → paint, a glossy Phong material recoloured per run; everything else keeps the pack's colours as vertex colours (Lambert). The shell (all triangles) is the ghost and see-through shape, so the depth pre-pass and gold/silver/bronze ghosts are unchanged.
- **Fit:** the pack's cars face +z; they're turned to −z, centred, wheels on the road, and scaled so every car is 4.5 m long (the sim's `CAR_LEN`), so gaps on screen match the race.
- **Garage:** `/garage.html?angle=back|side|front|three|all`; `&paint=0` shows the pack's colours with the paint in magenta, to check `PAINT`.
- **Known:** the wedge's tail lights are two small dots in the pack, so its brake lights are faint. The cabin/roof contrast and the `--a-tyre`, `--a-rim`, `--a-roof-contrast` tokens are gone. Wheels don't spin (they're merged into the detail mesh; they could be kept apart later).
- **Tools:** `tools/shoot.mjs` takes a path when the query starts with `/` (e.g. `/garage.html?angle=side`).

## Car models (30 Nov)

The user found the cars too boxy and asked for shapes like a BMW E46 coupé, a Mustang, an Audi TT and a VW Beetle, plus other iconic shapes; later the player will choose a car, and runs and ghosts will carry it. The game uses generic names only (no brands): Coupé, Muscle, Dome, Bug, Hatch, Wedge (`src/client/cars.ts`).

- Each model is lofted, not extruded (second pass, 30 Nov, after "still too boxy"): along the car, at 64 stations (denser at the ends), the side outline gives the bottom and top, and the cross-section is a superellipse (`section`: 2 round … 4 squarer) whose sides lean in toward the top (`tumble`); seen from above the nose and tail round off over `planR`. The wheel arches come from a second outline: they flatten the underside over each wheel, keeping a thin skin (`cut`). Smooth normals. The greenhouse is lofted the same way, narrower and leaning in more, in the roof colour; a glass skin (grown 12 mm) covers it below the roof and is pinched away at the pillars (`capAt`). Lamps sit on the body's end face at their height. Extras (scoop, wing, the bug's lofted fenders and running boards) and dark trim as before.
- `gl.ts` builds each model's geometry once (`geosOf`); `DrawCar.model` and `DrawGhost.model` pick it. Ghosts are the model's shell with dashed edges, tinted by rank: gold, silver, bronze (`--a-ghost-gold/-silver/-bronze`), 60% opaque and lit (the user couldn't tell what they were at 22–30%); their tags say "1st ghost · name" on the medal colour. Only a car between the camera and yours (1–10 m behind your tail, within 0.9 lane of you) goes see-through; cars beside you stay solid. See-through cars and ghosts are drawn into the depth buffer first (`depthOnly`, render order 5/7) and then tinted only where their nearest surface is (6/8), so you see the shape, never their wheels or far side. Ghosts have no outline any more. Rivals get a model from their name (`recModel`), your runs and your car from `?car=` (`myModel`, default coupé). Tokens `--a-roof-contrast`, `--a-rim`, `--a-headlight` (`--a-me-stripe` is gone, with the old stripe and spoiler on your car).
- `garage.html` (dev only): all six from the back, the side and three-quarters.

## Assets: licences and the contest (30 Nov)

Contest rules (saved copy: `~/Personal Projects/culori_devvit/.claude/worktrees/rules-md/RULES.md`, read only): use only materials you own or have licences for; third-party SDKs/data must be used under their terms; the Devvit rules forbid external logos and trademarks; a public repo is optional. So CC0 or game-use-allowed packs are fine, credited in the write-up; models of real branded cars are not. Candidates and their status: `TODO.md` → Next.

## Where things are

- **Repo:** `~/Personal Projects/slipstream_devvit`, its own local git repo on `main`.
- **Dev server:** `npm run dev` on port 5320. Vite runs with `host: true`, so the phone can reach it at `http://192.168.1.227:5320/`. It may still be running from the last session.

## Hard rules (from the user)

- **Don't change `culori_devvit`** (or `fogbound_devvit` / `rink_devvit`).
- **Don't push**, create a GitHub repo, upload or publish the app, or post to Reddit. Commit locally as you go.
- **Stack:** React 19, Vite, TypeScript, plain CSS with tokens (no Tailwind), Vitest. The tooling was copied from `rink_devvit`.
- **Code style:** type aliases, named exports, never cast (no `as`, not even `as const`).
- **Run `npm run type-check`, `npm run lint` and `npm test` before every commit.** Run Prettier on changed files.
- **The race simulation lives in `src/shared`:** pure and deterministic. Fixed 60 Hz step, integer state only, seeded RNG (lint bans `Math.random` there). A server must be able to replay a run to the same millisecond.
- **Never use a trademarked game's name, cars, tracks or look.**
- **Keep runs short and readable;** this lesson comes from the Rink prototype (`~/Personal Projects/rink_devvit/REPORT.md`). The target is about 6–10 inputs per race. The current count is about 17–22, which is a known issue.
- **The crowd layer must matter with only 3 players.**
- **Screenshots:** `tools/shoot.mjs` with playwright@1.57.0 installed in a scratch folder, not the repo (`PW=<folder>`). The cached Chromium is `~/Library/Caches/ms-playwright/chromium_headless_shell-1255`.

## The game as it stands

### Circuit (`src/shared/track.ts`)

- **Daily from a seed:** `?seed=` or today's date. 3 laps, about 68 s for a good run, laps of about 440–570 m.
- **4 lanes**, 4 m each.
- **A closed loop** (since 30 Nov), so every lap is the same road. It's a paperclip:
  - the start straight, then a 180° bend at each end: the **hairpin** (r 17 m) and a wider **carousel** (r 36–45 m, solved);
  - an **S-bend** on the back straight: two 60° "esse" bends in opposite directions, 10–24 m apart. Its sideways step makes up the difference between the two ends' widths;
  - the run to the line.

  Seeded: the turn direction, which end comes first, the lengths. The carousel radius, the S-bend's middle straight and the start straight are solved so the loop closes exactly, using only √3 (deterministic on every machine), and the road never comes within 24 m of itself. 3 braking corners per lap, as before. A convex loop with a 17 m hairpin and 90° bends can't close; that's why it's a paperclip. **2 hazards** per lap (oil or cones) and a crate row on a straight of 35 m or more.

- **Corners:** each lane has its own length and safe speed (2.45 × r^0.625, built from square roots only).
  - The inside lane is shorter but slower.
  - Over 103% of the grip limit where you are across the road, the car **runs wide** (see "Driving feel" above).
  - (`corner.hold` was removed on 30 Nov; each corner uses its lane grip, raised by the racing line.)

### Car (`src/shared/sim.ts`, `physics.ts`)

- **Speed:** auto-acceleration to 32 m/s.
- **Brake:** **hold** anywhere or Space, at 20 m/s².
- **Lane change:** **swipe** or the arrow keys; a change takes 0.3 s (18 ticks).
- **Throttle:** on whenever you aren't braking (the old throttle hold is gone, see "Driving feel" above).

### The solid field

- **5 cars on the grid:** a few redditors, then bots (never you). `lineup` → `pickRivals` + `chooseField`.
  - **How many redditors** (`rivalSlots`): one for every 4 who raced today: 1-4 → 1, 5-8 → 2, 9-12 → 3, 13-16 → 4, 17+ → 5. A newcomer stands a chance; the grid fills with real cars as the day gets busy.
  - **Which:** drawn at random (seeded per attempt) from the runs closest to your pace (a window of twice the slots), **at most one from today's top 5**, near-duplicates (within 0.25 s) passed over while others are left.
  - **Your pace:** your ranked time; a newcomer's is the slow end of the day's bots (their 75th percentile, `newcomerPace`). Bots fill the rest, closest to that pace.
  - History (2 Dec): first 3 by pace + 2 random with the top 3 kept off busy grids; then briefly all 5 at random from the whole board; now this (the user: "a newbie player wouldn't stand a chance").
  - **Ghosts:** today's top 3 real runs (yours too) that aren't on the grid; one of them on the grid, the other two are ghosts, and so on. Leading, you're never on your own grid in practice, but your ghost is.
  - **House drivers** fill the field when the pool is small. They are labelled bots ("Pace car", "Rookie" …), 7 in all.
- **Recorded cars** follow their recording exactly and never react. They pass through each other; overlapping ones are drawn see-through.
- **Blocking:**
  - A recorded car in front, in a lane you occupy, **holds you at its speed**.
  - You **can't change into a lane where a car is alongside**: the change is refused with a toast and honk.
  - A faster recorded car that catches you from behind passes through you.
- **Drafting:**
  - Within 2 car lengths behind a car on a straight: +1.8 m/s top speed, and a slingshot meter charges in about 1 s.
  - **Changing lane fires the slingshot** (up to +5 m/s for 1.5 s).
- **The grid:**
  - You start at the back. Recorded cars start ahead in their own start lane, slowest at the front.
  - A car starting d metres ahead is held back d / top-speed seconds, so its finishing time is its real time.
  - The start-jam problem from 3 lanes / 7 cars is mostly gone now.
- **A run stores:** inputs, cosmetic fx, lane and distance sampled at 10 Hz, the finish time, and its field's run ids. `replayInputs()` reproduces it exactly; tests cover this.

### The day (`src/shared/pool.ts`)

- **The pool:** `simulateDay` builds 40 bot runs with fake usernames, raced in arrival order (each later run had earlier runs in its field). Bots come in 4 skill tiers (`driver.ts`).
- **Expert line:** found by coordinate descent over each corner's lane.
- **"Your car's day" (simulated):** after your run, every pool bot re-races with your run in its field. Results show "Your car raced N times: won X, podium Y, towed others for Z s". On a real server this would be counted from real replays instead.
- **Race of Champions:** the top 5 runs of the day replayed together.

### Client (`src/client`)

- **Rendering:** React plus the three.js view (`gl.ts`) and a flat overlay canvas for name tags. (The old tilted top-down canvas described below was removed on 30 Nov.)
  - Cars, trees, lamps and cabins get height by being drawn along the screen's "up" direction.
  - Name tags go on a second, flat canvas, positioned with the same projection maths (`Stage.tsx` `project`).
  - The draw range is 70 m behind and 240 m ahead.
  - Two schemes: **winter dusk** (dark) and a snowy afternoon (light), as CSS tokens `--c-*` in `styles/tokens.css`.
- **Readability:**
  - The day's **racing line** is painted on the road through every corner (cyan, amber then red where it brakes). No speed numbers anywhere (30 Nov).
  - A corner callout at the top shows the corner's name, the distance and a BRAKE flash.
  - A **red BRAKE band across your lane** marks where to start braking at your current speed, and your lane is tinted red up to the corner.
  - Wind lines show behind every car on straights, and a cyan tunnel lights up while you draft.
  - The slingshot meter shows "Swipe to slingshot".
  - The car holding you gets a red name tag, and brake lights show.
  - Toasts announce events.
- **Labels:** cars carry their **day rank by time** ("#16 u/icicle_ivo"); house drivers show BOT. Ghosts are the **top 3** day runs, see-through with dashed outlines and no shadow, and can be toggled.
- **Results:** they lead with **your rank by time today** ("#7 of 41 today"), the gap to #1, and "Race: Nth of 6". Below that: a 3-line race story ("Drafted u/x and slingshotted past on the start straight on lap 1"), a board (top 3 plus the runs around you), your car's day, and buttons for Race again and Race of Champions.
- **Sound:** synthesised WebAudio for the engine, draft wind, swipe, brake, holds, refusals, slingshot, skids, cones, oil, passes, laps, the countdown and the finish.
- **URL parameters:** `seed`, `pool=0|3|40`, `ghosts=on|off`, `theme=dark|light`, `view=results|champions`, `moment=draft|block|slide`, `at=<tick>`, `drive=bot`, `debug=1`. See the README.

### Tests and tools

- **Tests:** 30 Vitest tests in `src/shared/sim.test.ts`: determinism, lane timing, corner safe speed and slides, blocking and refusal, drafting and slingshot, recording playback and replay, field choice (by pace, house fill, random mix), and the S-bend shape.
- **`npm run tune`:** the bot tuning report, written to `docs/tuning/tune.txt` in about 15 s.
- **`tools/play.mjs`:** a real-time scripted player with a 180 ms reaction time. Its `sighted` mode reads car positions through `?debug=1`. Use it as a smoke test, not a judge of fun.
- **Screenshots:** `docs/screens/`, numbered 01–11 at 390×844 and 20–27 at 390×512.

## Latest numbers (5 cars, 4 lanes, S-bends)

| Measure                                        | Value                                                                                                 |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Expert race time                               | about 62.3 s                                                                                          |
| Drafting changes the finishing position        | 66% of races                                                                                          |
| Blocking: mean cost / costs over 0.3 s         | 0.88 s / 67% of races                                                                                 |
| Net effect of the field                        | about 0 s                                                                                             |
| Expert line over naive line, solo / in a field | 2.5 s / 2.7 s                                                                                         |
| Best line changed by the field                 | 7 of 7 circuits with pool 3 or 40; 5 of 7 with only 3 strangers' runs; 1 of 7 with house drivers only |
| Inputs per race                                | 17–22 (scripted human-like player)                                                                    |

## Known issues and open questions

- **Inputs** are well above the 6–10 target. Options: 2 laps, fewer forced brakes, or a gentler S.
- **An empty day** (house drivers only) barely changes your line now. Empty-day play is close to a solo time trial.
- **One-way collisions:** a faster recorded car passes through you from behind, which may look like a bug.
- **Feel on a phone** has been checked by the user only once. Swipe threshold 22 px, hold-to-brake delay 80 ms.
- **The Race of Champions** has no share text or post yet.
- **Recommendation in REPORT.md:** a conditional go as a lean build (about 5–7 days) next to Culori, gated on the phone test. The user now likes it, so the next step is their new feedback, then a Devvit build plan:
  - Devvit scaffold from Culori, daily post;
  - server replay of submitted runs;
  - a Redis run pool with field matching;
  - a real "your car's day" counted from replays;
  - a Race of Champions result post at day rollover.

## Git

Commits so far, newest first:

- `33f15c4` Report and README: update after the phone feedback
- S-bend hold speed, start-card fixes, screenshots and tune refresh
- Phone feedback: 4 lanes, S-bends, field of 5, day ranks, results by time, tilted view, brake line
- Dev server on the network
- Earlier: engine, tuning, client, play tool, report
