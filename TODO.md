# Slipstream: TODO

## Done (30 Nov)

- **Racing line instead of grip/hold numbers.** The speed numbers are gone (HUD, callout, road).
  The day's racing line is painted on the road, crossing lanes through the corners, amber then
  red where it brakes. The brake animation stays (the red BRAKE band in your lane, the lane tint,
  the brake lights).

## Next

- **Car models from a pack (decide, then wire in).** The procedural cars (`src/client/cars.ts`)
  hit a ceiling; the user agreed to use free models. Candidates, all checked 30 Nov:
  - **Quaternius Cars** (CC0, realistic low-poly proportions: sports coupé, muscle car, sedans,
    hatch, SUV, taxi; skip the Patreon-exclusive ones). Page: quaternius.com/packs/cars.html;
    files are in a Google Drive folder (OBJ/FBX/Blend) that was over its download quota on
    30 Nov; Poly Pizza (poly.pizza, CC0) mirrors Quaternius models with direct GLB downloads.
  - **Kenney Car Kit 3.1** (CC0, confirmed from its License.txt; chunky toy style, 26 vehicles,
    GLB about 170–200 KB each). kenney.nl/assets/car-kit; the page's download button fetches a
    signed link from `https://kenney.nl/download-link/6173736574732f6361722d6b6974`.
  - **PolyGarage** by Harning (itch.io): a Windows-only app that exports GLB cars; its licence
    allows exported models in commercial games (no stand-alone redistribution, no NFTs, credit
    optional). The demo has only 3 vehicles; the full version is name-your-price. The demo zip
    sits untracked in the repo folder: keep it out of git (move it out).
    - **Low Poly Cars by Cosmo** (CC0 per its License.txt, 20/10/2024; cosmo-art.itch.io): 12 cars
      as GLB (150–210 KB each) plus FBX/OBJ: armor, coupe, fenyr, ghini, italia, jeep, kamaro,
      lamb, mobil, police, rally, van. In the repo folder as `Low Poly Cars.zip` (untracked: unzip
      the GLBs you use into the app, don't commit the zip). Some are lookalikes of real cars
      (kamaro, lamb, ghini, italia): check their textures for badges or logos before using them,
      and give them generic names in the game.
      Keep: the six ids or a new list, recolouring per run, gold/silver/bronze ghosts (depth pre-pass),
      brake lights, the car picker plan below. Load GLBs only in the full-screen view (GLTFLoader).
      Credit the pack in README and the Devpost text.
- **Environment from packs.** The user is collecting packs for the roadside and backdrop
  (trees, rocks, fences, barriers, signs, cabins, grandstands, gantry, mountains; road and kerb
  textures). The road surface stays procedural (daily circuits): skip modular track pieces and
  anything with logos (Devvit rules). Check each licence (CC0 or game use allowed), prefer GLB,
  low poly, one palette texture, one style matching the chosen cars, about 2–3 MB in total.

- **Show the racing line only on easy rounds.** The painted line is a learner's aid: show it on
  easy rounds (an easy day or difficulty to be defined: e.g. early in the week, a practice
  run, or a first race on a circuit) and hide it on the others, where you read the corners
  yourself. The BRAKE band in your lane and the callout stay everywhere.

- **Pick your car.** Ask the player to choose a car (the six in `src/client/cars.ts`) and a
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
