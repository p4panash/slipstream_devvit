# Environment: Coast (and the daily rotation)

Proposed 2 Dec 2026. The first of two new environments; this plan also sets up how environments
rotate. City follows in `plans/env-city.md`.

**Done 3 Dec** (see HANDOFF "Three places"). Changes: the palette keys weren't renamed (scene
colours live in `src/client/scenes.ts` instead: less risk); the Coast is an island circuit (sea
all round, low islands far off) rather than a sea on one side; 8 Dec is a Coast day
(`SCENE_OFFSET`, easy to change). Surf is in; gulls aren't (they'd get annoying).

## Decisions to confirm

1. **One environment per day, the same for everyone.** It rotates with the day: Alpine, Coast,
   City, then Alpine again. The leaderboard stays fair, and every day looks different.
2. **The driving is identical everywhere.** Only the scenery, colours, names and sounds change.
   Every rule (run-off drag, grip, hazards) stays as it is, so nothing about verification changes.
3. **Built in code,** like the Alpine scenery (the pines are stacked cones). The asset packs have
   no palms or beach props, and drawn shapes match the current look.
4. **Day first.** Each environment also gets a dusk palette so `?env=dusk` keeps working, but day
   is what everyone races.

## The rotation

- **`sceneOf(seed)`** in `src/shared/track.ts`: `'alpine' | 'coast' | 'city'`, from the day
  number of the seed's date (`days since 1970 mod 3`).
  - It's pure, so the server, the feed card and the loading screen all agree.
  - The first day of each is picked so the user's chosen environment falls on launch day: set the
    order when we know it.
- **`?scene=coast`** overrides it on the dev pages and in the local glimpse.
- **Names:** `makeTrack` picks corner and straight names from the scene's lists.
  - Each list has the same length as the Alpine one, so the random stream, and with it the
    circuit, stays the same.
  - Today's circuits are unchanged: Alpine keeps its names.
  - Coast bends: Palm, Coral, Lagoon, Reef, Pelican, Driftwood, Lighthouse, Harbour, Shell, Dune.
  - Coast straights: the beach straight, the boardwalk, the palm run, the long drag.
- **Tokens:** `data-scene` on `<html>` beside `data-env`; each scene's colours sit under
  `:root[data-scene='coast'][data-env='day']`.
  - The Alpine-named palette keys become neutral, in a mechanical rename:
    - `snowA/B` → `groundA/B`;
    - `ridge*` → `far*`;
    - `pine*` → `tree*`;
    - `chalet*` → `house*`.
  - Alpine looks exactly the same after it (checked by screenshots before and after).
- **The toast for running wide:** "Into the snow" / "Into the sand" / "Onto the run-off", from
  the scene.

## Coast

- **Ground:** pale sand run-off instead of snow banks, with darker wet sand in the low parts of
  the terrain. The kerbs stay.
- **Sea:**
  - a water plane on the side of the circuit away from the sun, out to the horizon, past a strip
    of beach;
  - a cheap shader: a depth gradient, slow moving glints, and a soft white line where it meets
    the sand.
- **Far away:** low green headlands and a couple of islands replace the snowy ridges (same ridge
  code, new shapes and colours), and a lighthouse on one headland.
- **Props** (instanced, refilled near the camera like now):
  - palms: a curved trunk of tapered segments plus 6–7 drooping fronds, three sizes, random lean;
  - bushes and agave clumps (instead of birches);
  - beach huts in a few colours (instead of chalets), and striped parasols with towels near the
    sea side;
  - a lifeguard tower, once per lap;
  - white fences and rope posts along the run-off (instead of the snow rails).
  - The corner chevrons and gantries stay.
- **Sky:** a warm, clear blue with a soft haze at the horizon; dusk turns peach and violet.
- **Sound:** a gentle surf loop under the engine, and gulls now and then on the grid (quiet,
  muted with the rest).
- **Performance:** draw calls about the same as Alpine (each prop kind is one instanced mesh),
  and the sea is a single plane. Checked on the phone profile (`PIXEL_BUDGET`).

## Tests and checks

- `sceneOf`:
  - the three scenes rotate day by day;
  - the same date always gives the same scene;
  - names come from the scene, and the circuit is the same as Alpine's for the same seed.
- **Screenshots:**
  - Alpine before and after the token rename, so nothing changed;
  - Coast, day and dusk, phone and desktop;
  - the grid, a hairpin, the sea side, a crate row and a hazard.
- **Feed card and loading screen:** name today's scene ("Today: Coast").

## Docs

HANDOFF, README (`?scene=`, `sceneOf`), `docs/submission.md` ("Three places to race").

## Order of work (1–1½ days)

1. The rotation:
   - `sceneOf`;
   - names;
   - `data-scene`;
   - the token rename (Alpine unchanged).
     (¼ day)
2. Coast:
   - ground and sea;
   - far headlands;
   - props;
   - sky;
   - sound;
   - screenshots;
   - docs.
     (1 day)
