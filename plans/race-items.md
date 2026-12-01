# Race items: Ghost, Trap, Oil

Agreed with the user on 1 Dec 2026. It answers four things at once:

- a friend got stuck behind a wall of bots on a long corner in his first race;
- bots ignore cones and oil;
- oil plays exactly like cones;
- a run's line should change from race to race.

**Done 2 Dec** (see HANDOFF "Race items"). Changes from this plan, found while building it:

- A rival's hit is paid off at up to a third of its speed (`Rival.slow`), not like a knock (an
  eighth), so a trap takes about 2.5 s, not 7. Measured costs set the numbers: cone 10 m, oil
  2.5 m, trap 24 m (you lose 14, 3 and 33 m on a clear straight).
- A Ghost still inside a car when its 4 s are up keeps going and drops back behind that car (or,
  in front, edges clear ahead); you ease off. Two rivals at the same pace could otherwise end up
  overlapping for good.
- Practice luck is this session's random value plus the race count (React render purity).

## Decisions

1. **Every box gives a random item:** Ghost, Trap or Oil.
2. **The odds depend on the traffic around you,** not on pure luck (the one ranked race a day is
   on the board).
3. **Rivals use items too:** bots and redditors alike, in your race, at random. Every race plays
   out differently, practice included.
4. **Items last one race.** The traps that carried over into later players' races (`ss:spent`,
   trap ids, `Recording.traps/hits/spent`) are retired. The user asked for them on 29 Nov and
   agreed to retire them on 1 Dec. A redditor's car still spins people in other players' races:
   it uses items in their race, and the car's day still counts it.
5. **Hazards and items hit everyone:** you and rivals alike.

## The items

| Item  | You use it                                  | Whoever hits it                                                                                |
| ----- | ------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Ghost | For 2 s you drive through cars, see-through | (nothing is dropped)                                                                           |
| Trap  | Dropped a car length behind you (as now)    | Spins: keeps 58% of its speed, 0.8 s with no throttle (as now)                                 |
| Oil   | Dropped a car length behind you, as a slick | Keeps 90% of its speed and slides one lane over in about 0.5 s, with no steering until through |

- **Ghost:**
  - while it lasts, you aren't held behind a car and nobody blocks you alongside;
  - cars aren't held behind you, and no contact happens;
  - no slipstream while a ghost (you're not really there);
  - it never ends inside a car: it lasts until you're clear, up to 4 s in all.
- **Oil slides you toward the middle of the road:**
  - lanes 0 and 1 slide right; lanes 2, 3 and the extra lane slide left, so oil never throws you
    onto the run-off;
  - if a car is alongside in that lane, it's a side contact (as a swipe into it is now) and you
    stay in your lane;
  - the track's oil slicks become the same: this is item 4 (oil costs your line, cones your speed).
- One item at a time, as now: drive through a box with an item in hand and you keep the one you
  have.

## Which item you get

When you drive through a box, the race's random stream picks with these weights:

| Around you                                                  | Ghost | Trap | Oil |
| ----------------------------------------------------------- | ----- | ---- | --- |
| A car within 3 car lengths ahead in your lane or beside you | 60    | 20   | 20  |
| A car within 3 car lengths behind you                       | 10    | 45   | 45  |
| Both                                                        | 40    | 30   | 30  |
| Open road                                                   | 34    | 33   | 33  |

The weights are tunables in `physics.ts`, checked in the pool measurement (below).

## Randomness that replays

- A race has a **luck seed**: `random()` in `src/shared/rng.ts`, from its own stream
  (`items:<luck>`), used only for items, so the rest of the race is unchanged.
- **Ranked race:**
  - the luck seed is `hash(day seed, userId)`. The server works it out itself, so the client
    can't pick it, and verification replays it;
  - restarting an unfinished ranked race gives the same seed, but the items still change with
    the traffic.
- **Practice and the local glimpse:** a random seed per race, kept in memory (practice isn't
  sent).
- `verifyRun(track, claimed, field, name, luck)`: the `spent` argument goes.

## Rivals

- **A rival drives through a box (in its lane, in your race):** it gets an item from the same
  weights, chosen from its traffic.
- **Trap or oil:** dropped after a random 0.5–3 s, or at once when a car is within 2 car lengths
  behind it in its lane.
- **Ghost:** used when it's held up (`heldT >= RIVAL_PASS_AFTER`), else at the end of the lap.
  While it's a ghost, it isn't held and doesn't hold anyone.
- **Hazards and items** (item 3, the bug):
  - a rival crossing a track hazard its recording didn't hit (it's off its recorded lane there)
    loses about what the hit costs you. The cost goes into `knock`, paid back over half a second
    as now: a cone is about 4 m, oil about 2 m plus the slide;
  - any item dropped in this race hits it.
- **Oil slide for a rival:** a lane change toward the middle if that lane is clear (`laneClear`),
  else just the speed.
- **Rival effects are drawn:** a flying cone, oil and spin smoke, skid marks, a see-through
  Ghost.
- **Bots that dodge** (`driver.ts`, recorded alone): see this race's dropped items as they see
  traps now, and use any item they carry as they drop traps now.

## The screen

- The item button (now the trap button) shows the item's icon and name: Ghost, Trap, Oil. Same
  input `T`, same swipe down and keys.
- **Toasts:**
  - "Ghost: drive through!"
  - "Spun on u/name's trap!"
  - "u/name's oil!"
  - a bot's name for bots.
- The `trap` hint keeps its id (saved hints stay done); its text becomes "Use your item".
- How to play: "Boxes give Ghost, Trap or Oil" replaces the trap line.
- Ghosts (the see-through top 3) are unchanged; the Ghost item reuses their look on your own car.

## Server

- Remove:
  - `ss:spent` (from `ALL_KEYS` too);
  - `DayPack.spent`;
  - the spent filter in `submitRun`;
  - `roadTraps`;
  - `trapId`.
- `parseRecording` still accepts old runs that have `traps`, `hits` and `spent`, and ignores
  them.
- **Car's day:** "whose car its traps spun" counts each trap or oil from that car (as a rival in
  your race) that hit you, from the server's replay.

## Tests

- **Items:**
  - the weights per situation;
  - the same luck seed gives the same race;
  - a different seed gives different items.
- **Ghost:** passes through a car ahead; is held at the end of its time when it overlaps; can't
  start a draft.
- **Oil:** slides toward the middle; a side contact when blocked; a rival slides only into a
  clear lane.
- **Rival hazards:** a rival pushed off its recorded lane into a cone is knocked back; one on its
  recorded line isn't charged twice.
- **Rival items:** a rival drives through a box and drops its item; its trap spins you; the car's
  day credits it.
- **Verify:** a ranked run replays with the server's luck seed; with another seed it's refused.
- **Pool measurement:** like the traps one in HANDOFF (items per race, hits per race, time lost),
  so the weights and costs are tuned on numbers.

## Docs

- HANDOFF (replace the traps section).
- README.
- `docs/submission.md`.
- TODO (drop anything about carried-over traps).
- How to play.

## Order of work

1. Rival hazards (the bug) and the oil slide, with tests (½ day).
2. Items in the engine: luck seed, boxes, Ghost, Oil drop, rivals using items; retire spent traps
   (1 day).
3. Server (luck seed, verify, car's day), the screen (button, toasts, Ghost look, rival effects),
   docs (½ day).

## Deploy

- This changes the race rules, so runs in flight on the old version will fail verification
  ("Your race was not saved"). Deploy near the daily reset.
- Today's `ss:spent` expires with the day.
