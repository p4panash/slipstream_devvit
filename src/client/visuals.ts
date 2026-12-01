// Per-recording drawing helpers: each run's car (its driver's look), brake lights from the
// recorded inputs, skids from the fx.
import type { CarLook, CarModelId, Look } from '../shared/looks';
import {
  DEFAULT_LOOK,
  drawLook,
  isCarModel,
  lookFor,
  nameColour,
} from '../shared/looks';
import { SKID_TICKS } from '../shared/physics';
import type { Placed, Recording } from '../shared/recording';
import { placedPos } from '../shared/recording';
import type { WearLevels, WearPack } from '../shared/wear';
import { unpackWear } from '../shared/wear';

/** Today's tyre marks (`DayPack.wear`), unpacked once for the road. */
let wear: WearLevels | null = null;
let wearRuns = 0;
export const setWear = (p: WearPack | null): void => {
  wear = p ? unpackWear(p) : null;
  wearRuns = p?.runs ?? 0;
};
export const dayWear = (): WearLevels | null => wear;
/** How many accepted runs have laid rubber today. */
export const dayWearRuns = (): number => wearRuns;

/** Saved looks by username (`DayPack.looks`). */
let looks: Record<string, Look> = {};
export const setLooks = (m: Record<string, Look>): void => {
  looks = { ...m };
};

/** Your saved look, and the one on show while you're picking (the Customize car screen). */
let mine: Look | null = null;
let trying: Look | null = null;
export const setMyLook = (l: Look | null): void => {
  mine = l;
};
export const tryLook = (l: Look | null): void => {
  trying = l;
};

/** The look you have now (saved, else `?car=` on the default, else the orange Saloon). */
let fallback: Look | null = null;
export const savedLook = (): Look => {
  if (mine) return mine;
  if (!fallback) {
    const q = new URLSearchParams(window.location.search).get('car');
    fallback = isCarModel(q) ? { ...DEFAULT_LOOK, model: q } : DEFAULT_LOOK;
  }
  return fallback;
};

/** Your car as drawn: the look being tried on, else your own. */
export const myLook = (): CarLook => drawLook(trying ?? savedLook());
export const myModel = (): CarModelId => myLook().model;

/** A driver's colour on dots and discs: their paint, else one from their name. */
export const colourFor = (name: string): string =>
  Object.hasOwn(looks, name)
    ? lookFor(name, false, looks).paint
    : nameColour(name);

/** Your run ids start with this (from the server; 'me-' in the local glimpse). */
let myPrefix = 'me-';
export const setMyPrefix = (prefix: string): void => {
  myPrefix = prefix;
};
/** Is this one of your runs (this session or earlier today)? */
export const isMine = (rec: Recording): boolean => rec.id.startsWith(myPrefix);

/** The car a run is drawn as: yours for your runs, else its driver's look. */
export const recLook = (rec: Recording): CarLook =>
  isMine(rec) ? myLook() : lookFor(rec.name, rec.house, looks);
export const recModel = (rec: Recording): CarModelId => recLook(rec).model;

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
