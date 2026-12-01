import type { CarModelId } from './cars';
import { CAR_MODELS, isCarModel } from './cars';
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

/** Your run ids start with this (from the server; 'me-' in the local glimpse). */
let myPrefix = 'me-';
export const setMyPrefix = (prefix: string): void => {
  myPrefix = prefix;
};
/** Is this one of your runs (this session or earlier today)? */
export const isMine = (rec: Recording): boolean => rec.id.startsWith(myPrefix);

/** Your car (`?car=` for now; later a choice stored with your runs). */
export const myModel = (): CarModelId => {
  const q = new URLSearchParams(window.location.search).get('car');
  return isCarModel(q) ? q : 'saloon';
};

/** The car a run is drawn as: yours for your runs, otherwise picked from the driver's name. */
export const recModel = (rec: Recording): CarModelId => {
  if (isMine(rec)) return myModel();
  let h = 7;
  for (let i = 0; i < rec.name.length; i++)
    h = (h * 17 + rec.name.charCodeAt(i)) | 0;
  return CAR_MODELS[Math.abs(h) % CAR_MODELS.length] ?? 'saloon';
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
