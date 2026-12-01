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

## Your car

After your first race (and logged in), **Customize car** lets you pick one of 10 models, one of 12
paints, and a decal: twin stripes, a centre stripe, a side stripe, two-tone, a chequered tail or
roundels, in any of 14 colours. Your car behind the panel changes as you pick.

**Why it matters.** Your car is what other redditors race against: your look goes with your race
into their grids, today and every day after, as solid traffic they draft and pass. Saving applies
it at once to all your runs, so the next player to load the day sees it.

**How.** The cars are low poly with flat-colour paint, so decals aren't images: the paint's shader
draws each pattern from where the surface is on the car, fitted to each model's size, with crisp
edges on every model and no extra cost to draw. Players who haven't picked a look, and the bots,
get a model and colour from their name, without decals, so customized cars stand out.

Code: `src/shared/looks.ts` (the lists, checking, `lookFor`), `src/client/decals.ts`,
`src/client/CustomizeCar.tsx`, `saveLook` in `src/server/core/day.ts`. Tested in
`src/shared/looks.test.ts` and `src/server/core/day.test.ts`.
