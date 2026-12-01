# Customize car: plan

Agreed with the user on 1 Dec 2026 (decals added the same day). Replaces the placeholder panel
behind the finish screen's **Customize car** button (logged in only, after a race).

## Decisions

1. **Your car on your own screen** wears your look. Before you pick one: the orange Saloon, as now.
   Orange (`--me`) stays for the "you" markers (plate, dots).
2. **Everything is open** from the start. Earned unlocks go to TODO "Later".
3. **Paints:** 12 named colours; no white body (it vanishes on the snow).
4. **Preview in the live race** behind the panel (the broadcast camera already circles your car).
5. **Decals:** stripes and other patterns, in a second colour.

## What you pick

| Part         | Choices                                                                                                              |
| ------------ | -------------------------------------------------------------------------------------------------------------------- |
| Model        | Saloon, Hyper, Wing, GT, Wedge, Muscle, Cruiser, Hatch, SUV, Van                                                     |
| Paint        | Racing Red, Signal Orange, Sun Yellow, Lime, Racing Green, Teal, Sky, Royal Blue, Violet, Hot Pink, Silver, Graphite |
| Decal        | None, Twin stripes, Centre stripe, Side stripe, Two-tone, Chequered tail, Roundel                                    |
| Decal colour | the 12 paints plus White and Black (small areas read fine on snow)                                                   |

- **Twin stripes:** two bands nose to tail over the top (the classic racing stripes).
- **Centre stripe:** one wide band nose to tail over the top.
- **Side stripe:** a band along each flank, at waist height.
- **Two-tone:** the lower body in the decal colour, below a line along the flanks.
- **Chequered tail:** a chequer on the top surfaces of the rear half (the finish flag; on low cars the roof alone was too small to read).
- **Roundel:** a disc on each door and on the bonnet, in the style of an old race number (no digits for now).

### How decals are drawn

- The cars are low poly, and their paint is a single colour from a palette texture, so they have no
  UVs to put a decal image on, and colouring whole triangles would come out jagged.
- Instead, the car's paint material (one per car already, `makeCar` in `gl.ts`) is patched with
  `onBeforeCompile`. The fragment shader works out the pattern from the surface's position on the
  car (metres, origin at the middle, front −z) and its normal (top or side), and mixes in the
  decal colour.
- The edges are crisp whatever the triangle count, and it costs nothing extra to draw.
- Each car has uniforms for the pattern, its colour, and the car's half-width and height, so one
  pattern fits all 10 models. Each pattern gets checked on every model on the `garage.html` dev
  page (`?decal=` to show them all).
- Ghosts stay medal-tinted shells with no decals. Bots get none, so redditors' cars stand out.

## Where your look shows

- Other players' races (your model, paint and decal, as solid traffic). Ghosts: your model only.
- Standings dots and the leaderboard's avatar fallback: your paint.
- It applies at once to all your runs (stored per player, not per run), today's ranked race too;
  other players see it from their next race.
- Players without a look, and bots, keep the model and colour hashed from the name.

## The screen

- The finish screen's bottom sheet (phone) or side panel (desktop); `Frame.clear` keeps your car
  framed by the orbit camera.
- Top: "This is the car other redditors will race against." plus the existing line.
- **Model:** ‹ name › with a 10-dot strip.
- **Paint:** a swatch grid (name in the title and aria-label).
- **Decal:** chips with a small top-view SVG of each pattern. When a decal is chosen, a row of
  decal-colour swatches appears.
- **Save car** (primary) and Cancel. While the panel is open, your car changes on every pick; Cancel
  puts it back.
- Models load on demand and are all preloaded when the panel opens; a model still loading shows a
  small spinner.
- Keys: ← → model, Enter save, Esc close. Light and dark theme tokens.
- Saved: toast "Saved. Redditors see this car from their next race."
- The phone sheet has to fit 4 rows: model, paint and decal rows scroll inside the sheet if needed.

## Data

- `src/shared/looks.ts` (new, pure): the model ids (moved from `cars.ts`, re-exported there),
  `PAINTS` and `DECAL_COLOURS` ({id, name, hex}), `DECALS`, `type Look = { model; paint; decal;
decalColour }`, `parseLook`, `lookFor(name, house, looks)` (saved look, else the hash).
- Redis `ss:looks`: username → `"model:paint:decal:decalColour"` (keyed by name like avatars, since
  runs carry the name).
- `POST /api/look` (logged in only; unknown values are rejected).
- `DayPack.looks` for the names in `runs` plus yours, and `me.look`.
- Client: `visuals.ts` goes through `lookFor` wherever it uses `colourFor` or `recModel` now.
  `DrawCar` gains `decal` and `decalColour`.

## Tests and docs

- `parseLook`, `lookFor` fallbacks (bots, no look), store and read in `day.test.ts`, `DayPack`
  carries looks.
- Screenshots: the panel on phone and desktop, light and dark; every decal on every model
  (`garage.html`); a race with a customized redditor in the field.
- HANDOFF, README, `docs/submission.md` ("Your car"). TODO "Later": unlocks, racing numbers,
  more decals.

## Order of work

1. `shared/looks.ts`, server route and storage, `DayPack`, tests (½ day)
2. Decal shader and `garage.html` check across models (½ day)
3. The panel, live preview, save (½ day)
4. Wiring into the race, ghosts, dots; docs and screenshots (¼ day)
