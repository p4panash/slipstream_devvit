# Slipstream: notes for the submission

Points to use in the Reddit Game of the Day write-up. Each one is written for a reader, and it says
where it lives in the code so it can be checked before quoting it.

## Who you race: the grid

Every car on your grid is a real race: either another redditor's run from earlier today or one
of the day's bots. They drive their recordings as solid traffic. You draft them, get boxed in by
them, and pass them.

**How many redditors.** One for every 4 people who have raced today, and bots fill the rest of the
5 places:

| Raced today | Redditors on your grid | Bots |
| ----------- | ---------------------- | ---- |
| 0           | 0                      | 5    |
| 1–4         | 1                      | 4    |
| 5–8         | 2                      | 3    |
| 9–12        | 3                      | 2    |
| 13–16       | 4                      | 1    |
| 17 or more  | 5                      | 0    |

**Which redditors.**

- They're drawn at random from the runs closest to your pace, with a new draw for every race.
- At most one of them is from today's top 5, so a newcomer is never up against a grid of the best.
- You're never on your own grid.

**Your pace.** Your ranked time from today. Before you have one, the game uses the slow end of the
day's bots, so a first race is winnable.

**Ghosts.** Today's top 3 runs that aren't already on your grid race alongside you as
see-through ghosts. They never block you or tow you, so you can see the pace of the best without
facing it as traffic. If you're in the top 3 yourself, your ghost is one of them.

**Why.** The day fills up with real cars as more people play, but each new player still starts
with a race they can win. Then they see the leaders' lines and chase them.

Code: `src/shared/lineup.ts` (`lineup`) and `src/shared/pool.ts` (`rivalSlots`, `pickRivals`,
`newcomerPace`, `chooseField`). Tested in `src/shared/sim.test.ts` and `src/shared/devvit.test.ts`.
