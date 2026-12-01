# Slipstream: TODO

## Done (30 Nov)

- **Racing line instead of grip/hold numbers.** The speed numbers are gone (HUD, callout, road).
  The day's racing line is painted on the road, crossing lanes through the corners, amber then
  red where it brakes. The brake animation stays (the red BRAKE band in your lane, the lane tint,
  the brake lights).

- **Cars from a pack.** "Low Poly Cars" by Cosmo (CC0): ten of its cars in `public/cars/`,
  loaded with GLTFLoader, recoloured per run, brake lights, ghosts and see-through as before.
  See HANDOFF "Cosmo cars".
- **Roadside from packs (first pass).** Kenney snowy pines, a plain pine, snowy rocks, a street
  light. Grandstands (Racing Kit) are built but off on this map (`SCENERY.stands` in `gl.ts`),
  kept for a track-themed map. See HANDOFF "Roadside from packs".

- **A lane more, a lane fewer.** Most days have an extra lane on the start straight and one lane
  closed on another straight; cones where a lane ends, a forced merge. See HANDOFF.
- **One swipe across lanes.** Slide on to cross more lanes in one input (Shift+arrow on keys).

- **Corners after famous ones (generic names):** chicane, double apex, fast sweeper, esses chain,
  kinks; a rectangle layout beside the paperclip. Inputs are fine as they are (the user, 30 Nov).

- **Contact between cars:** door-bangs on a swipe into a car alongside, hits from behind both
  ways. See HANDOFF "Contact between cars".

## Next

- **Environment from packs (more).** First pass done (above). Still open: the chalet, the
  gantry, barriers or fences, flags or banner towers by the line, mountains. The user is collecting packs for the roadside and backdrop
  (trees, rocks, fences, barriers, signs, cabins, grandstands, gantry, mountains; road and kerb
  textures). The road surface stays procedural (daily circuits): skip modular track pieces and
  anything with logos (Devvit rules). Check each licence (CC0 or game use allowed), prefer GLB,
  low poly, one palette texture, one style matching the chosen cars, about 2–3 MB in total.
  In `poly assets/` (untracked, checked 30 Nov, all CC0 except the two loose mountain GLBs):
  Kenney Racing Kit (barriers, start gantry with lights, grandstands, banner towers, tents,
  cones; flat colours, 3–25 KB each; skip `flagTankco` and the `pitsGarage` banner texture),
  Kenney Holiday Kit (snowy pines, snow piles, snowy rocks, snowmen, lamp posts, cabins; one
  shared `colormap.png`), Kenney City Kit Roads (highway sign gantries, street lights, cones),
  Kenney Nature Kit (filler trees, rocks). Not useful: Isometric Roads Pack (2D sprites),
  Prototype Textures. The mountains by Quaternius and by Servin Nissen came without a licence
  file: check their Poly Pizza pages before using them (Quaternius is usually CC0; the other may
  be CC-BY, which needs a credit).

- **Show the racing line only on easy rounds.** The painted line is a learner's aid: show it on
  easy rounds (an easy day or difficulty to be defined: e.g. early in the week, a practice
  run, or a first race on a circuit) and hide it on the others, where you read the corners
  yourself. The BRAKE band in your lane and the callout stay everywhere.

- **Pick your car.** Ask the player to choose a car (the ten in `src/client/cars.ts`) and a
  styling (colour, maybe a stripe or roof colour), store both with each run, and draw recordings
  and ghosts in their driver's car and styling. Today rivals get a model from their name and
  yours comes from `?car=`. Now part of the UI overhaul (`plans/ui-overhaul.md` §11): only after
  a race, only when logged in, explaining that your look is what others race against.

- **Dusk and night environments.** The ◐ button is going (1 Dec): the menus follow Reddit's
  light or dark mode, and dusk and night become environments of new races (by day or circuit),
  not a colour switch. The dusk tokens (`--a-*` under dark) are the starting point.

## Later

- **Race of Champions** (dropped from the UI for now, the user, 1 Dec). Today's top 5 runs race
  each other as solid traffic and you watch (camera on the leader). The code stays
  (`?view=champions`); its button leaves the results. Ideas for when it comes back: a TV-style
  broadcast (timing tower, podium), "Race the champions" (you start behind the top 5), and a post
  at day rollover with yesterday's champions.
- **Day difficulty** (the user, 2 Dec): harder days drop driving aids, starting with the BRAKE
  label over the brake band (`gl.ts`, the overlay), then maybe the band itself.

## Open

- **The line in traffic** (an expert on the line often loses places in a field): intended, as in
  most racing games (the user, 30 Nov). Not a bug.
- **More layouts and themes:** layouts and corner kinds are in (HANDOFF "Corners after famous ones"); more shapes (triangle, figure-8 with a bridge) and per-map themes are open. Race times now 52–75 s for an expert (was 57–68).
