# Environment: City (with a tunnel)

Proposed 2 Dec 2026. The second new environment, after Coast (`plans/env-coast.md` sets up the
daily rotation, `sceneOf`, `data-scene` and the neutral palette keys this uses). A street circuit
through a harbour town: barriers, buildings close to the road, and a short tunnel. It's a street
circuit in general, not a copy of any real one: no real corner names, landmarks or sponsors.

**Done 3 Dec** (see HANDOFF "Three places"). Changes: the tunnel is 24–60 m (4 m in, 6 m before
the straight's end, 10 m clear of lane changes), since few straights are long enough for 40 m with
the planned margins; the camera comes down under its ceiling; no tyre stacks (they'd sit where a
car can run wide); the harbour is the sea round the island, without boats.

## Decisions to confirm

1. **The driving is identical** to the other environments: the run-off has the same width and
   drag. A barrier stands beyond the furthest a car can run wide, so cars never touch it.
2. **One tunnel per lap,** over a straight. It's scenery only: no rule changes inside.
3. **Built in code,** like the rest of the scenery.

## The street

- **Road edge:**
  - kerbs as now;
  - then a grey painted run-off: the same width the snow has to cover, that is the furthest a
    car can run wide (`VERGE_MAX`) plus a margin;
  - then barriers.
- **Barriers:** a steel rail on posts on the straights; concrete blocks with a red and white
  stripe at the corners; tyre stacks on the outside of the hairpin. Plain colours, no sponsors.
- **Beyond the barriers:**
  - a pavement, then building blocks set back 3–6 m;
  - street lamps along the pavement;
  - a few trees in planters.
- **Buildings:**
  - instanced boxes in a few heights and widths (3–7 storeys), pastel and stone colours;
  - flat or tiled roofs;
  - one shared window texture (a canvas: windows with shutters, lit windows at dusk);
  - balconies on some.
  - They fill both sides near the road and thin out further away, and only blocks near the
    camera are drawn, like the props now.
- **Harbour:**
  - one side of the start straight opens onto water with moored boats (simple hull and cabin
    shapes), reusing the Coast water shader;
  - hills with houses far behind, instead of mountains.
- **Names:**
  - bends: Station, Market, Fountain, Tower, Gallery, Clock, Bridge, Opera, Arcade, Garden;
  - straights: the avenue, the harbour front, the boulevard, the long drag.
  - Both lists are the same length as Alpine's, so the circuit is unchanged.
- **Sky:** a hazy blue over the town; dusk is orange with lit windows and lamps on.

## The tunnel

- **Where:** its own random stream (`tunnel:<seed>`), so the circuit, hazards, crates and lanes
  are unchanged.
  - On a straight other than the start straight, 40–70 m long.
  - It starts at least 15 m into the straight and ends 20 m before the braking zone.
  - Clear of closed lanes and the extra lane.
  - With no straight long enough, there's no tunnel that day.
  - Its span goes in a city-only part of `Track`, so other scenes ignore it.
- **What you see:**
  - A concrete portal at each end, with walls and a ceiling, and the town built over the top.
  - Inside, a row of ceiling lights flashes past; the road and cars are lit darker and warmer
    (the scene's light and fog fade toward tunnel values as the camera goes in and out, over
    about 0.3 s).
  - The exit is a bright opening ahead.
  - Hazards and crates inside stay readable: they get their own small glow, as at dusk.
- **What you hear:** the engine gets a short echo (a delay on the engine loop) while inside.
- **Hints and the racing line:** unchanged (the line is painted on the road, tunnel or not).

## Tests and checks

- **Tunnel placement over 60 days:**
  - always on a straight, inside the margins;
  - never where a lane closes;
  - none on the days with no room;
  - the circuit, hazards and crates are the same as without it.
- **Screenshots:**
  - the street, phone and desktop;
  - day and dusk;
  - the tunnel approach, inside and exit;
  - a hairpin with the tyre stacks;
  - the harbour side.
- **Performance:** with buildings both sides, check the frame time on the phone profile; thin the
  far blocks if needed.

## Docs

HANDOFF, README (`?scene=city`), `docs/submission.md` (add City to "Three places to race").

## Order of work (1–1½ days)

1. Street edge:
   - run-off;
   - barriers;
   - pavement and lamps;
   - building blocks and window texture.
     (½ day)
2. The tunnel: placement and tests, portals and inside, light fade, engine echo (½ day).
3. Harbour, far hills, sky, dusk, screenshots, docs (¼–½ day).
