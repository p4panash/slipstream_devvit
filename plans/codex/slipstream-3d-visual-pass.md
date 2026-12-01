# Slipstream 3D visual pass

Turn the existing snowy circuit into a low-poly alpine road race. Give it a distinct skyline, ploughed shoulders, and a few recognizable trackside landmarks. Keep the current car silhouettes and chase framing. Use slate-blue rock, blue-grey snow shadows, dark spruce, and warm timber. Give the dusk theme cooler shadows and warm light on exposed faces. Keep red and amber track cues easy to recognize at phone size.

## Scope

Work in the Three.js race renderer, primarily `src/client/gl.ts`, with a small adjacent environment module if needed. Reuse the Cosmo car GLBs and Kenney roadside props already shipped. Preserve the HUD, menus, screen-space tags and effects, CSS, input, camera behavior, and race rules. Leave `src/shared/`, `App.tsx`, `Stage.tsx`, and the garage preview alone. Keep the road centreline, lane widths, tapering, height function used by cars, and the locations and timing of every gameplay cue.

## Baseline

On the start grid, evenly spaced pyramid peaks and a flat white field sit behind an oversized red crossbar. On the first bend, uniform asphalt, bright full-length kerbs, repeated chevrons, and isolated trees all have similar visual weight. Some props start at the road-centre height even though the visible snow falls away beneath them. The dark theme changes the colors, but the mountain, snow, and road surfaces still read as solid blocks.

On a cold load, the renderer draws primitive fallback trees and adds the cars when their models arrive. In Chromium, the 9-second captures showed the loaded pack trees and cars.

## Implementation order

### 1. Light and landscape

- Replace the cone ring and separately rotated snow caps in `gl.ts` with two irregular low-poly ridges. Build each as a continuous strip of triangles between concentric contours with staggered peaks and saddles. Start with crest radii of roughly 450 m and 850 m from the centre of the sampled lap, with the innermost contour outside the full road and its verges. Use a seed-derived phase and a handful of broad peaks with smaller spurs. Put one distinctive summit group in the starting direction. Keep the ridges fixed in world space while the camera turns and moves.
- Bake rock and snow into the same triangles. Color faces by elevation, slope, and a shared sun direction, then mix distant layers toward the horizon color. Give the near foothills a lower, uneven tree line and keep the outermost layer pale. Blend the base of each range into the valley haze so the mountains read as terrain rising out of the distance.
- Replace the screen-space sky gradient with a camera-centred sky dome using world elevation for the gradient and the light direction for a restrained glow. Use one directional light and hemisphere fill, with a warmer key at dusk. Keep the light strong enough to read car sides and windows in both themes. Use a simple gradient and baked colors, with no added render pass or assets for the sky.

### 2. Road and snow

- Build the asphalt texture for both the base road and extra lane through one painter. Start with a cooler charcoal base and add fine seeded aggregate and faint longitudinal tyre wear. Draw the existing dashed dividers and edge paint on top. Keep lane stripe positions and repeat length, plus the current mipmaps and anisotropy. Test the taper at both ends of the extra lane so any new surface detail joins cleanly and the paint stays legible.
- Use the existing ribbon builder for kerb geometry. Give the red and off-white edge a shallow bevel and use stronger alternating paint near bends with a quieter shoulder on straights. Keep the inner kerb edge flush with asphalt. Treat the textured road as the background for the painted racing line, BRAKE band, skid marks, and start grid. Preserve their elevations and polygon offsets.
- Give the snow visible slopes with an understated two-tone surface. Share the same material or position-based color variation between the near verges and valley floor to disguise their join. Keep the existing road height and make any new snow relief fall below the road edge. Paint or model a narrow band of compressed blue-grey snow immediately beyond the kerb. On tight corners, check that broad snow geometry stays clear of the neighboring stretch of road.
- Retune car lighting against the darker asphalt. Start with the existing contact shadow and a softer hemisphere fill. Preserve each paint color, glass grouping, brake-light behavior, and the existing transparency and depth ordering for overlapping cars and ghosts.

### 3. Trackside placement and landmarks

- Replace the broadly uniform prop scatter with seeded stands of trees, occasional rock groups, and open patches that frame the mountain views. Start from the existing prop templates and instance pools. Use the same calculated verge or terrain height for the prop base as for the snow surface, with a small amount of embed for trees and rocks. Use simple dark snow at their bases or a small shared contact decal if they still appear to float.
- Build one start-line landmark from the existing gantry. Use a dark metal beam and legs, a compact `SLIPSTREAM` plaque, and a few small unlit fixture housings. Keep posts outside the usable road and its shoulder. Place a single timber marshal hut near the start approach using the current chalet geometry as a starting point. Give it a pitched roof with visible eaves and snow, plus a dark base grounded in the verge.
- Add short runs of low, dark guardrail at selected exposed outside bends. Use the existing chevron side and place segments with `wp()` and `extraAt()`. Keep corner boards visible above the rail and road hazards readable around it. Check candidate footprints against other nearby road segments, including the expanded shoulder of the extra lane. Skip a fixture when the required clearance is unavailable. Reuse the same placement on successive laps and reserve enough room for both tracksides to read at the hairpin.
- Prefer existing instancing, merged geometry, and shared materials. Build geometry and textures on view creation. Use the existing draw window for course objects and track new GPU resources with the view's disposal helper. Keep the current asset dependencies and favor baked shading over live shadow maps or additional per-frame work.

## Acceptance checks

Capture before and after at the same seed, tick, theme, viewport, and device pixel ratio. Use `tools/shoot.mjs` with the running Vite server and its documented scratch Playwright install. The script uses localhost by default. For LAN capture, point a scratch copy at the running server, which was `http://192.168.1.227:5320/` during baseline review. Wait until the cars and pack props are visible.

| URL query                                               | What to inspect                                                                                                                                                                                   |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `?seed=2026-12-01`                                      | Portrait grid. Check the skyline, gantry silhouette, hut placement, grid markings, and loaded cars behind the existing start card.                                                                |
| `?seed=2026-12-01&at=500&theme=light` and `&theme=dark` | 390×844, plus one wider capture. Check the double apex approach, nearby cars, road and kerb legibility, and lighting in both themes.                                                              |
| `?seed=2026-12-02&drive=bot&debug=1`                    | Paperclip with a hairpin, an extra lane from 30 to 58 m, and a lane closure around 178 to 190 m. Check roadside clearance and paint through both tapers. Watch all three laps through the finish. |
| `?seed=2026-12-06&drive=bot`                            | Rectangle with a fast sweeper and right-angle bends. Check the scenery from changing headings and look for visible lap seams or objects appearing at the draw-window edge.                        |
| `?seed=nov-14&moment=draft`                             | Check that the drafted car and draft strip remain easy to pick out against the new surfaces. Toggle ghosts while testing visibility.                                                              |
| `?seed=nov-13&at=165`                                   | Approach to the first crate row. Check that the crates stand out from the road and verge.                                                                                                         |

In motion, look for stable paint, mountains that hold their bearing as the camera moves, props that sit on the snow, and clear cues at racing speed. Open Race of Champions once to check the scenery under the replay camera. Compare browser frame timing with the baseline on the same machine and viewport. Run Prettier on changed files, then `npm run type-check`, `npm run lint`, `npm test`, and `npm run build`. Finish with a diff review confirming that the changes are confined to the race renderer and its 3D resources.
