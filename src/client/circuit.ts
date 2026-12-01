// Today's circuit as a small SVG outline (the loading screen's progress lap, the feed card's map).
// One lap of the centre line, turned so its long side lies flat and fitted into a 200 × 100 box.
import { S_PER_M } from '../shared/physics';
import type { Track } from '../shared/track';

export type CircuitPath = {
  /** The closed outline, in a 0 0 200 100 viewBox. */
  d: string;
  /** Where the start line is, and the road's direction there (degrees, for the chequered mark). */
  start: { x: number; y: number; deg: number };
};

/** A stand-in paperclip for the first paint, before the day's circuit is known. */
export const GENERIC_CIRCUIT: CircuitPath = {
  d: 'M52 22 H148 A28 28 0 0 1 148 78 H52 A28 28 0 0 1 52 22 Z',
  start: { x: 100, y: 78, deg: 180 },
};

/** A chequered start line across the road at the start (SVG markup, 2 rows of 3 squares). */
export const startFlag = (c: CircuitPath, road = 8): string => {
  const q = road / 3;
  const cells: string[] = [];
  for (let row = 0; row < 2; row++)
    for (let col = 0; col < 3; col++)
      cells.push(
        `<rect x="${(row * q - q).toFixed(2)}" y="${(col * q - road / 2).toFixed(2)}" width="${q.toFixed(2)}" height="${q.toFixed(2)}" class="${(row + col) % 2 ? 'ck-b' : 'ck-a'}"/>`
      );
  return `<g transform="translate(${c.start.x.toFixed(1)} ${c.start.y.toFixed(1)}) rotate(${c.start.deg.toFixed(1)})">${cells.join('')}</g>`;
};

const W = 200;
const H = 100;
const PAD = 10;

export const circuitPath = (track: Track): CircuitPath => {
  const lapM = track.lapLen / S_PER_M;
  // Integrated in half metres (as the 3D road is) so the loop closes; every 4th point is kept.
  const step = 0.5;
  const pts: { x: number; y: number }[] = [];
  let x = 0;
  let y = 0;
  let h = 0;
  for (let i = 0, m = 0; m < lapM; i++, m += step) {
    if (i % 4 === 0) pts.push({ x, y });
    let curv = 0;
    for (const g of track.segments) {
      const a = g.start / S_PER_M;
      const b = a + g.len / S_PER_M;
      if (m >= a && m < b && g.kind === 'corner') {
        const turn = (g.degrees * Math.PI) / 180;
        curv = (turn / (g.len / S_PER_M)) * (g.dir === 'R' ? 1 : -1);
      }
    }
    const hm = h + (curv * step) / 2;
    x += Math.sin(hm) * step;
    y -= Math.cos(hm) * step;
    h += curv * step;
  }
  // Turn it so the longest stretch between two points lies flat (the start straight is vertical
  // as integrated, so a quarter turn is the usual answer; measured to be safe).
  let best = 0;
  let angle = 0;
  for (let i = 0; i < pts.length; i += 2) {
    for (let j = i + 2; j < pts.length; j += 2) {
      const a = pts[i];
      const b = pts[j];
      if (!a || !b) continue;
      const d = (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
      if (d > best) {
        best = d;
        angle = Math.atan2(b.y - a.y, b.x - a.x);
      }
    }
  }
  const c = Math.cos(-angle);
  const s = Math.sin(-angle);
  const rot = pts.map((p) => ({ x: p.x * c - p.y * s, y: p.x * s + p.y * c }));
  const xs = rot.map((p) => p.x);
  const ys = rot.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const k = Math.min(
    (W - 2 * PAD) / Math.max(1, maxX - minX),
    (H - 2 * PAD) / Math.max(1, maxY - minY)
  );
  const ox = (W - (maxX - minX) * k) / 2 - minX * k;
  const oy = (H - (maxY - minY) * k) / 2 - minY * k;
  const fit = rot.map((p) => ({ x: p.x * k + ox, y: p.y * k + oy }));
  const d = `${fit
    .map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
    .join(' ')} Z`;
  const p0 = fit[0] ?? { x: W / 2, y: H / 2 };
  const p1 = fit[1] ?? p0;
  return {
    d,
    start: {
      x: p0.x,
      y: p0.y,
      deg: (Math.atan2(p1.y - p0.y, p1.x - p0.x) * 180) / Math.PI,
    },
  };
};
