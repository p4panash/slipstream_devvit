# The week: random places and times, harder weekends, week boards, past posts, demo data

Proposed 2 Dec 2026, from the user's feedback round after v0.0.14. Decisions the user made:
3-step difficulty, Day + Sunset only, week board by points, past-date posts standalone.

**Done 2 Dec** (see HANDOFF "The week"). Changes: Hard days get up to three hazards (about half
have room for the third); the Yesterday tab went; the local glimpse shows the cast as sample week
and fame boards; finished days are reopened and closed again by the demo, so real totals stay
right. Tuned (`docs/tuning/difficulty.md`): Hard's house bots now drive as on Medium (a tier faster
made Hard hopeless without the line).

## 1. What a day is

- **Every day has four things, the same for everyone:** the circuit, the place (Alpine, Coast,
  City), the time (Day, Sunset) and the difficulty (Easy, Medium, Hard).
- **The place and time are random per date**, from their own random streams (`place:{date}`,
  `time:{date}`), replacing the Alpine → Coast → City rotation. Nothing guarantees two days in a
  row differ (pure random, as asked).
- **The difficulty comes from the weekday** (UTC):

  | Days    | Difficulty | Racing line | BRAKE labels | Circuit                                    | Hazards  | House bots      |
  | ------- | ---------- | ----------- | ------------ | ------------------------------------------ | -------- | --------------- |
  | Mon–Tue | Easy       | shown       | shown        | no double-apex hairpin, wider corners      | fewer    | a little slower |
  | Wed–Thu | Medium     | shown       | none         | as today                                   | as today | as today        |
  | Fri–Sun | Hard       | none        | none         | double apex and tighter corners more often | more     | as Medium       |

  The exact numbers get calibrated with the existing tools (`tools/`, `docs/tuning`) so an Easy
  day isn't trivial and a Hard day stays finishable by an average player.

- **One pure function** in `src/shared/day.ts`: `dayOf(seed) → { date, difficulty, scene, time }`.
  `makeTrack(seed)` reads the difficulty from it, so the client and the server still build the
  same circuit from the seed alone, and verification is unchanged in kind.
- **Seeds:** a normal day stays a plain date (`2026-12-08`). A past-date post with chosen
  options (section 4) gets `2026-11-20~hard.city.sunset`. `dayOf` parses both; anything else
  (tests, tools) is Medium, Alpine, Day.
- **The 3D time of day is the day's, not Reddit's theme:** a Sunset day is the dusk scene even in
  light mode. Menus, cards and the HUD still follow Reddit's light/dark. `?time=day|sunset` and
  `?difficulty=` join `?scene=` on the local page.
- **Deploy note:** this changes the circuit for most dates. Runs already stored for today would
  then replay on a different circuit, so deploy it just after midnight UTC (or accept it on the
  dev subreddit).

## 2. Labels under the circuit

- The feed card's "Today: Coast" line goes away. Under the circuit drawing, one row:
  **Track: Coast · Time: Sunset**, plus a difficulty chip (**Easy / Medium / Hard**), since that
  is what changes most for players on Fri–Sun. Drop the chip if you'd rather keep it to two.
- The same row on the start card in the game (above the grid).

## 3. Leaderboards: Today, This week, Hall of fame

- **Tabs in the Leaderboard:** Today (as now), This week, Hall of fame.
- **A day closes at the end of its date (UTC).** The daily scheduler (00:01) closes yesterday:
  its board freezes, its top 3 get trophies and its top 10 get week points. After that, the old
  post still opens and can be raced as practice, but no longer ranks (today a post stays rankable
  for 8 days; that changes).
- **This week (Mon–Sun):** points by each day's final place: 25, 18, 15, 12, 10, 8, 6, 4, 2, 1.
  Today's live places show as provisional points (marked), so the board moves during the day.
  Ties: more wins, then more podiums, then the earlier best time.
- **Hall of fame (all time):** gold, silver and bronze counts, sorted gold first, then silver,
  then bronze (like a medal table). Your own row is always shown, as on the day board.
- **Redis:** `ss:week:{monday}` (sorted set of points) and `ss:wins:{monday}` style tie data,
  `ss:fame` (a hash per player: gold, silver, bronze) and `ss:fame:rank` (a sorted set of one
  score built from the three counts, so it sorts in one read), `ss:closed:{date}` so a day is
  never closed twice. Week keys live 5 weeks; fame never expires.
- **Past-date posts don't count** (section 4): only plain-date days close into the week and fame.
- **API:** `GET /api/board?which=week|fame` alongside the day board.

## 4. A race for a past date (moderators)

- **Menu item "Post a past race"** (subreddit menu, moderators) opens a form:
  - **Date:** one of the last 30 days;
  - **Difficulty:** Easy, Medium, Hard, or the weekday's;
  - **Track:** Alpine, Coast, City, or random;
  - **Time:** Day, Sunset, or random.
- It posts a race with the seed `date~difficulty.scene.time`: its own board, practice and items
  as usual, open for ranking for 8 days, no trophies or week points.
- The title says it's a replay of that date, e.g. "Slipstream: 20 Nov rerun (Hard, City at
  sunset)".

## 5. Demo data (moderators, r/SlipstreamRace_dev only)

Like Culori's: for recording the submission video.

- **"Load demo data"** (subreddit menu):
  - **A cast of about 16 made-up drivers** with names, Reddit's default avatars and cars (models,
    paints and decals), from fast to slow. Hard-coded, so every load looks the same.
  - **This week's days so far:** a post for each date missing one; each day gets real races from
    the cast (the sim drives them at their skill, so they race in your grid as ghosts, tow you
    and hold you up), with their tyre marks. Closed days get trophies and points.
  - **The hall of fame:** a few past weeks of medals for the cast, so it isn't empty.
  - Today's board gets part of the cast, so your own race lands somewhere in the middle.
- **"Clear demo data"** removes all of it (listed in `ss:demo`, as Culori does). Real players'
  races are never touched. The posts stay (delete them by hand if wanted).
- **Refused outside the dev subreddit**, so it can't fake a public leaderboard.
- **Cost:** about 100 sim races. They run in a few scheduler jobs, a day at a time, so no single
  request runs long; the menu toast says it is loading.

## Tests

- `dayOf`: plain dates, custom seeds, bad input; the weekday ramp; place and time spread over 60
  days.
- `makeTrack` per difficulty: Easy never has a double apex, Hard has more hazards; every day of 60
  still builds and verifies.
- Lines and BRAKE labels follow the difficulty.
- Closing a day: trophies to the top 3, points to the top 10, never twice, past-date posts
  skipped, a closed day ranks no more.
- Week and fame boards: ordering, ties, your own row.
- Demo: load, load again (clears first), clear leaves real races alone, refused outside dev.
- Screenshots: the label row (feed and start card), each tab, Sunset in light mode.

## Order of work (about 3 days, before 8 Dec)

1. `dayOf`, random place and time, difficulty in `makeTrack`, lines and BRAKE by difficulty,
   tests, calibration (1 day).
2. Labels under the circuit (feed and start card) (¼ day).
3. Closing days, week points, hall of fame, the tabs, tests (1 day).
4. "Post a past race" form (¼ day).
5. Demo data load and clear, screenshots, docs (½ day).
