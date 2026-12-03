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

## Three places to race

The circuit changes every day, and so do the place and the time: snowy Alpine passes, a Coast
circuit round an island with palms, beach huts and the sea, or a City street circuit between
barriers and buildings, with a short tunnel where the light drops and the engine echoes; at
midday or at sunset. Everyone races the same day, so the leaderboard stays fair.

The week gets harder: Easy on Monday and Tuesday (the racing line and BRAKE marks on the road,
gentler corners, slower bots), Medium midweek, Hard from Friday to Sunday (tighter corners,
more hazards, and you find the line yourself: the crowd's tyre marks are the only clue).

Code: `dayOf` in `src/shared/day.ts`, `src/client/scenes.ts` (looks, the tunnel),
`src/client/props.ts` (palms, huts, buildings and more, all drawn in code). Tested in
`src/shared/scene.test.ts` and `src/client/scenes.test.ts`.

## Today, this week, all time

Each day's board closes at midnight UTC. Its top 10 score points for the week (25, 18, 15 … 1,
like a race weekend), and its top 3 win gold, silver and bronze for the Hall of fame, sorted like
a medal table. Today's places show as provisional points, so the week board moves while you race.

Code: `src/server/core/standings.ts`, rules in `src/shared/standings.ts`, tested.

## The track wears in

Every ranked race that's accepted lays rubber on today's road. In the morning the road is clean;
by evening there's a dark racing line where the crowd drove, and black marks where they braked
and slid, so the hairpin and the big corners wear in first. Only races the server has replayed
and checked count, so the marks can't be faked. The start card says how many redditors have
laid rubber today.

**Why.** It's a quiet, shared trace of everyone who raced today, and it shows a newcomer where
the crowd brakes and turns in.

Code: `src/shared/wear.ts` (`wearOf`, `packWear`), `layRubber` in `src/server/core/day.ts`, the
overlay in `src/client/gl.ts`. Tested in `src/shared/wear.test.ts` and
`src/server/core/day.test.ts`.

## Boxes: Ghost, Trap, Oil

One row of gold boxes per lap. Drive through one for a random item:

- **Ghost:** for 2 seconds you drive through cars, cones, oil and traps, see-through like the ghost racers.
- **Trap:** drop it behind you; whoever hits it spins.
- **Oil:** drop it behind you; whoever hits it slides a lane over.

**Fair luck.** What a box gives depends on the traffic around you: stuck behind a car, a Ghost is
likely; with a car on your tail, a trap or oil. Your ranked race's luck is fixed by the day and
you, and the server replays it exactly, so nobody can reroll it.

**The other cars play too.** Bots and redditors' cars pick up and use items in your race, and
anything dropped hits whoever drives over it, them included. A rival pushed off its recorded line
into cones or oil pays for it. So no two races play out the same, even against the same grid.

**Why.** On a long corner, a wall of cars side by side could hold you up for good; more players
would only make it worse. A Ghost always gets you through, without changing anyone's recorded run.

Code: `pickItem`, `rivalRoad`, `ghostTick` in `src/shared/sim.ts`; `ITEM_ODDS` in
`src/shared/physics.ts`; `rankedLuck` in `src/shared/api.ts`. Tested in `src/shared/sim.test.ts`
("items") and `src/shared/devvit.test.ts`.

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
