// Drawing geometry for the circuit (client only; the simulation never sees these floats).
// The road is unrolled lap after lap so the camera can follow it without a seam.
import { CENTRE_X, LANE_WIDTH_M, LANES, S_PER_M } from '../shared/physics';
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
