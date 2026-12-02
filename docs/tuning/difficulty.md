# Difficulty tuning (2 Dec 2026)

Three weeks of dates (7–27 Dec 2026: 6 Easy, 6 Medium, 9 Hard days). On each, simulated players
race the day's house field (the 7 house bots: the grid before any redditor has raced). Each cell
is 4 runs per day. Positions are out of 8.

Player styles:

- **line:** follows the racing line. That's what the road shows on Easy and Medium days.
- **inside / guess:** no line to follow, as on a Hard day. "inside" takes the inside lane of
  every corner (a sensible guess); "guess" picks a random lane per corner.
- Tiers are the bots' skill levels (braking margin, reaction, noise): rookie, club, quick, expert.

## The days

| Difficulty | Days | Mean lap | Hazards a lap | With a double apex | With a chicane | House fastest | House median |
| ---------- | ---- | -------- | ------------- | ------------------ | -------------- | ------------- | ------------ |
| Easy       | 6    | 559 m    | 1.0           | 0                  | 0              | 63.7 s        | 69.6 s       |
| Medium     | 6    | 485 m    | 1.8           | 1                  | 1              | 61.7 s        | 65.9 s       |
| Hard       | 9    | 525 m    | 2.4           | 4                  | 4              | 65.3 s        | 70.2 s       |

## Where players finish: mean position (top 3 % / last %)

| Tier   | Easy, line      | Medium, line    | Hard, line\*   | Hard, inside   | Hard, guess    |
| ------ | --------------- | --------------- | -------------- | -------------- | -------------- |
| rookie | 5.5 (12% / 29%) | 6.4 (0% / 25%)  | 6.0 (0% / 11%) | 7.2 (0% / 47%) | 6.9 (0% / 39%) |
| club   | 2.6 (83% / 0%)  | 3.7 (46% / 0%)  | 4.4 (28% / 3%) | 5.9 (0% / 3%)  | 5.5 (0% / 6%)  |
| quick  | 1.9 (100% / 0%) | 2.4 (88% / 0%)  | 2.9 (69% / 0%) | 5.1 (8% / 3%)  | 4.7 (11% / 3%) |
| expert | 1.8 (96% / 0%)  | 1.8 (100% / 0%) | 2.5 (83% / 0%) | 4.6 (11% / 0%) | 4.3 (19% / 0%) |

\* Hard with the line: a player who works it out (the crowd's tyre marks show it by evening).

## What changed

- **First try:** Hard's house bots drove a tier faster. Without the line, a club player was last
  42–56% of the time, a rookie 97–100%, and an expert never won. That's hopeless, not hard.
- **Now:** Hard's house bots drive as on a Medium day (`houseTier` in `src/shared/pool.ts`). The
  missing line, tighter corners and extra hazards are the difficulty. A club player finishes
  about two places lower than on a Medium day with the line, and is last only 3–6% of the time.
  Experts still reach the top 3 sometimes (11–19%).
- **Easy** (house bots a tier slower, gentler circuits) puts a club player on the podium 83% of
  the time, against 46% on a Medium day. Easy circuits run longer laps (no tight 180° ends), so
  races take about 4 s more.
