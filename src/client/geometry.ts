// Drawing geometry for the circuit (client only; the simulation never sees these floats).
// The road is unrolled lap after lap so the camera can follow it without a seam.
import { CENTRE_X, LANE_WIDTH_M, LANES, S_PER_M } from '../shared/physics';
import { makeRng } from '../shared/rng';
import type { Track } from '../shared/track';

/** Sampled centre line from `-pre` metres (a straight lead-in behind the grid) to the end of the race. */
export type Geo = {
  step: number;
  n: number;
  pre: number;
  x: Float64Array;
  y: Float64Array;
  h: Float64Array;
  lapM: number;
};

export const STEP_M = 0.5;

export const buildGeo = (track: Track, extraM = 260, pre = 60): Geo => {
  const lapM = track.lapLen / S_PER_M;
  const total = track.raceLen / S_PER_M + extraM + pre;
  const n = Math.ceil(total / STEP_M) + 2;
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  const h = new Float64Array(n);
  let px = 0;
  let py = pre;
  let ph = 0;
  for (let i = 0; i < n; i++) {
    x[i] = px;
    y[i] = py;
    h[i] = ph;
    const m = i * STEP_M - pre;
    // The circuit is a closed loop: before the line is the end of the previous lap.
    const lapPosM = ((m % lapM) + lapM) % lapM;
    let curv = 0;
    for (const g of track.segments) {
      const a = g.start / S_PER_M;
      const b = a + g.len / S_PER_M;
      if (lapPosM >= a && lapPosM < b && g.kind === 'corner') {
        // Centre-line arc: the drawn turn matches the corner's length exactly.
        const turn = (g.degrees * Math.PI) / 180;
        curv = (turn / (g.len / S_PER_M)) * (g.dir === 'R' ? 1 : -1);
      }
    }
    const hm = ph + (curv * STEP_M) / 2;
    px += Math.sin(hm) * STEP_M;
    py -= Math.cos(hm) * STEP_M;
    ph += curv * STEP_M;
  }
  return { step: STEP_M, n, pre, x, y, h, lapM };
};

export type Pt = { x: number; y: number; h: number };

export const pointAt = (g: Geo, m: number, latM = 0): Pt => {
  const f = Math.max(0, Math.min(g.n - 1.001, (m + g.pre) / g.step));
  const i = Math.floor(f);
  const t = f - i;
  const x0 = g.x[i] ?? 0;
  const y0 = g.y[i] ?? 0;
  const h0 = g.h[i] ?? 0;
  const x1 = g.x[i + 1] ?? x0;
  const y1 = g.y[i + 1] ?? y0;
  const h1 = g.h[i + 1] ?? h0;
  const h = h0 + (h1 - h0) * t;
  const cx = x0 + (x1 - x0) * t;
  const cy = y0 + (y1 - y0) * t;
  return { x: cx + Math.cos(h) * latM, y: cy + Math.sin(h) * latM, h };
};

/** Lateral offset in metres of a lane position (lane × 100). Lane 0 is on the left. */
export const latOf = (x100: number): number =>
  ((x100 - CENTRE_X) / 100) * LANE_WIDTH_M;

export const ROAD_HALF_M = (LANE_WIDTH_M * LANES) / 2;

export type Tree = {
  m: number;
  lat: number;
  r: number;
  kind: 'pine' | 'birch' | 'lamp' | 'cabin';
};

/** Seeded scenery along one lap, kept clear of the road on every lap. */
export const buildScenery = (track: Track, g: Geo): Tree[] => {
  const rng = makeRng(`scenery:${track.seed}`);
  const trees: Tree[] = [];
  const lapM = g.lapM;
  const clear = (px: number, py: number, r: number): boolean => {
    // Check the road over the first lap and a bit (neighbouring legs of a hairpin).
    for (
      let i = Math.floor(g.pre / g.step);
      i < g.n && i * g.step - g.pre < lapM + 60;
      i += 4
    ) {
      const dx = (g.x[i] ?? 0) - px;
      const dy = (g.y[i] ?? 0) - py;
      if (dx * dx + dy * dy < (ROAD_HALF_M + 3 + r) ** 2) return false;
    }
    return true;
  };
  for (let m = 0; m < lapM; m += 3) {
    for (const side of [-1, 1]) {
      if (rng.int(100) < 55) continue;
      const lat = side * (ROAD_HALF_M + 4 + rng.int(220) / 10);
      const r = 1.6 + rng.int(18) / 10;
      const p = pointAt(g, m, lat);
      if (!clear(p.x, p.y, r)) continue;
      const roll = rng.int(100);
      const kind: Tree['kind'] =
        roll < 70 ? 'pine' : roll < 92 ? 'birch' : 'pine';
      trees.push({ m, lat, r, kind });
    }
  }
  // Lamps along the verge every ~40 m, and a cabin or two.
  for (let m = 10; m < lapM; m += 38 + rng.int(10)) {
    const side = rng.int(2) === 0 ? -1 : 1;
    const lat = side * (ROAD_HALF_M + 2.2);
    const p = pointAt(g, m, lat);
    if (clear(p.x, p.y, 0.2)) trees.push({ m, lat, r: 0.4, kind: 'lamp' });
  }
  for (let k = 0; k < 2; k++) {
    const m = rng.int(Math.floor(lapM));
    const side = rng.int(2) === 0 ? -1 : 1;
    const lat = side * (ROAD_HALF_M + 9);
    const p = pointAt(g, m, lat);
    if (clear(p.x, p.y, 4)) trees.push({ m, lat, r: 3.2, kind: 'cabin' });
  }
  return trees;
};
