// Per-recording drawing helpers: brake lights from the recorded inputs, skids from the fx.
import { SKID_TICKS } from '../shared/physics';
import type { Placed, Recording } from '../shared/recording';
import { placedPos } from '../shared/recording';

const CAR_COLOURS = [
  '#3b6fd8',
  '#2f9e78',
  '#c9354a',
  '#8a56c9',
  '#d6b23a',
  '#4fa3c7',
  '#6b7a8f',
  '#b4508f',
  '#5d8f3a',
  '#2c4f8f',
];

export const colourFor = (name: string): string => {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) | 0;
  return CAR_COLOURS[Math.abs(h) % CAR_COLOURS.length] ?? '#3b6fd8';
};

export type RecVisual = {
  braking: (t: number) => boolean;
  skid: (t: number) => boolean;
};

const cache = new WeakMap<Recording, RecVisual>();

export const recVisual = (rec: Recording): RecVisual => {
  const known = cache.get(rec);
  if (known) return known;
  const spans: [number, number][] = [];
  let on = -1;
  for (const e of rec.inputs) {
    if (e.k === 'B' && on < 0) on = e.t;
    if (e.k === 'b' && on >= 0) {
      spans.push([on, e.t]);
      on = -1;
    }
  }
  if (on >= 0) spans.push([on, rec.finishTick]);
  const skids = rec.fx
    .filter((f) => f.k === 'slide' || f.k === 'verge' || f.k === 'bump')
    .map((f) => f.t);
  const v: RecVisual = {
    braking: (t) => spans.some(([a, b]) => t >= a && t < b),
    skid: (t) => skids.some((s) => t >= s && t < s + SKID_TICKS),
  };
  cache.set(rec, v);
  return v;
};

/** Is a placed car slowing sharply this tick (blocked, hazard) though it isn't braking? */
export const decelerating = (p: Placed, t: number): boolean => {
  const a = placedPos(p, t);
  const b = placedPos(p, t - 6);
  return b.ds - a.ds > 900;
};
