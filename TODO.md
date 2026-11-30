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
  yours comes from `?car=`.

## Open

- **More lanes, or a way to pass.** Rivals now follow the racing line too, and with more cars
  than lanes there's no room left to overtake: the field fills the road through the corners.
  Options: a fifth (or sixth) lane, a passing move (e.g. a slingshot that slips you past a car
  ahead in the same lane when there's room beside it), wider straights before corners, or rivals
  that leave the line more often when someone is close behind.

- **Inputs per race doubled** for bots on the line (41–55 now that bots drive it loosely; 3–4 swipes a corner when they follow it); target 6–10.
  Options: lane changes that take you across more than one lane, fewer corners per lap, 2 laps.
- **The line is fragile in traffic:** an expert on the line loses 3–5 s in a field (often last),
  since rivals hold the lanes it needs. Maybe that's the contest; maybe the line bonus is too big
  (about 7 s a race over a middle-lane driver). Tune `line` in `CORNER_SPECS` after a phone test.
