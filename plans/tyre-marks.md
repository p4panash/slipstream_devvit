# Tyre marks: the track wears in as redditors race

Proposed 2 Dec 2026, after the race items. The user's idea: something on the map that grows as
real players race.

**Done 3 Dec** (see HANDOFF "Tyre marks"). Changes: 48 columns (a lane either side, to cover the
extra lane and running wide), the line overlay covers the road only (not the snow), and the local
glimpse takes `?wear=N` (N times over). The feed card shows nothing new.

## The idea

- Every ranked run the server accepts lays rubber on today's road.
- In the morning the road is clean. By evening there's a dark racing line where the crowd drove,
  and black marks where they braked and slid: the hairpin and the big corners wear in first.
- Only real runs count. Practice isn't sent, bots never count, and a run counts only once the
  server's replay has checked it, so the marks can't be faked.
- It doesn't touch the race rules: nothing to verify, and no risk to runs in flight on deploy.

## What's stored

- **One lap folded together** (laps 1–3 land in the same cells; the grid before the line is left
  out).
- **The grid:** 2 m along the lap by 0.5 m across (5 lanes: 40 cells across). A 380–650 m lap
  is 190–325 rows, so at most 13,000 cells.
- **Two counts per cell:**
  - **line:** a car drove over it;
  - **marks:** it braked hard, slid, ran onto the run-off, or spun on a trap or oil there.
- **Built from the server's own replay:** a pure function in `src/shared/wear.ts`,
  `wearOf(track, rec)`, gives the cells a run touched (each counted once per run).
  - **Line:** the recording's position samples (10 Hz), walked in 1 m steps between samples.
  - **Brakes:** from the inputs (`B` to `b`).
  - **Slides, run-off and spins:** from the recording's effects (`slide`, `verge`, `trap`, `oil`),
    marking about the next 0.6 s of its path.
  - Both wheels: two tracks 1.6 m apart (the rear wheels), so marks read as tyre marks, not a
    smear.
- **Redis:** `ss:wear:{seed}` holds two Uint16 arrays as one base64 string, plus
  `ss:wear:{seed}:n` (how many runs laid rubber).
  - Updated in `submitRun` after the run is saved, in a transaction (`watch`/`multi`/`exec`),
    retried up to 3 times on conflict.
  - A failed update never refuses a run: the marks just miss it.
  - Expires with the day, like the other day keys (added to `ALL_KEYS`).

## What's sent

- `DayPack.wear`: `{ runs, rows, cols, line, marks }`.
- `line` and `marks` are sparse lists of the non-zero cells: cell index (u16) and a level
  (u8, log scale, 0–255), base64. Expect 5–15 KB on a busy day.
- **The log scale** means the first few runs already show, and a busy day doesn't turn the road
  black. It's normalised to the day's busiest cell, with a floor so one run alone stays faint.
- The client fetches nothing new: it comes with `/api/day`.

## How it's drawn

- **An overlay ribbon** on the road, like the painted racing line. The UV is the lap position
  across the lap and the lateral position across the road, so one texture covers every lap.
- **A `DataTexture`** (rows × cols, two channels: line and marks), linear filtering, rebuilt once
  per day pack.
- **Shader:**
  - **line:** a wide, soft darkening (rubber) up to about 25%;
  - **marks:** narrow dark streaks along the road, up to about 60%, with a little grain so they
    don't read as paint.
- **Under everything else:** the painted racing line, hazards, crates and the live skid marks
  draw on top.
- **Light and dark:** the colour comes from a palette token, `--a-rubber`, set per environment.
- Works on every environment's road (tarmac on Alpine, Coast and City).

## On screen

- **Start card:** "Rubber down from N redditors today" (N = runs), with no line before the first
  run.
- **Feed card:** nothing new (keep it light).
- **Local glimpse:** `?wear=1` lays the simulated pool's runs (for screenshots and testing on
  the dev page).

## Tests

- `wearOf`:
  - a straight run lays a line in its lane;
  - a braking zone gets marks;
  - laps fold into one;
  - the grid is left out;
  - a cell counts once per run.
- **Encode and decode** the sparse lists round trip, and the levels rise with the counts.
- **Server:** accepting a run adds its wear; a refused run adds nothing; two runs add up;
  `/api/day` sends it.
- **Screenshots:**
  - a clean road;
  - 5 runs;
  - 50 runs (the simulated pool);
  - day and dusk;
  - on each environment once they exist.

## Docs

HANDOFF, README (`ss:wear`, `?wear=1`, `wear.ts`), `docs/submission.md` ("The track wears in").

## Order of work (about 1 day)

1. `wear.ts`, encode and decode, tests (¼ day).
2. Server: store in `submitRun`, send in `DayPack`, tests (¼ day).
3. Overlay texture and shader, start card line, `?wear=1`, screenshots, docs (½ day).
