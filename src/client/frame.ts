import type { CarModelId } from './cars';
import type { DecalId } from '../shared/looks';
// What the 3D view draws each frame, and its colours (the --a-* tokens). Visual only: the
// simulation never sees any of this.
import type { Track } from '../shared/track';

/** The circuit the stage draws. */
export type Scene = { track: Track };

export type Palette = Record<
  | 'skyTop'
  | 'skyLow'
  | 'haze'
  | 'ridgeFar'
  | 'ridgeNear'
  | 'ridgeSnow'
  | 'snowA'
  | 'snowB'
  | 'roadA'
  | 'roadB'
  | 'kerbA'
  | 'kerbB'
  | 'edge'
  | 'lane'
  | 'line'
  | 'lineWarn'
  | 'lineBrake'
  | 'pine'
  | 'pineHi'
  | 'pineSnow'
  | 'trunk'
  | 'post'
  | 'lampHead'
  | 'lampGlow'
  | 'chevron'
  | 'chevronArrow'
  | 'chalet'
  | 'chaletRoof'
  | 'window'
  | 'shadow'
  | 'glass'
  | 'tail'
  | 'brake'
  | 'me'
  | 'headlight'
  | 'oil'
  | 'cone'
  | 'trap'
  | 'trapHi'
  | 'crate'
  | 'crateHi'
  | 'draft'
  | 'sling'
  | 'ghostGold'
  | 'ghostSilver'
  | 'ghostBronze'
  | 'ghostText'
  | 'brakeBand'
  | 'tagBg'
  | 'tagText'
  | 'tagAlert'
  | 'checkA'
  | 'checkB'
  | 'banner'
  | 'bannerText'
  | 'rubber',
  string
>;

const KEYS: (keyof Palette)[] = [
  'skyTop',
  'skyLow',
  'haze',
  'ridgeFar',
  'ridgeNear',
  'ridgeSnow',
  'snowA',
  'snowB',
  'roadA',
  'roadB',
  'kerbA',
  'kerbB',
  'edge',
  'lane',
  'line',
  'lineWarn',
  'lineBrake',
  'pine',
  'pineHi',
  'pineSnow',
  'trunk',
  'post',
  'lampHead',
  'lampGlow',
  'chevron',
  'chevronArrow',
  'chalet',
  'chaletRoof',
  'window',
  'shadow',
  'glass',
  'tail',
  'brake',
  'me',
  'headlight',
  'oil',
  'cone',
  'trap',
  'trapHi',
  'crate',
  'crateHi',
  'draft',
  'sling',
  'ghostGold',
  'ghostSilver',
  'ghostBronze',
  'ghostText',
  'brakeBand',
  'tagBg',
  'tagText',
  'tagAlert',
  'checkA',
  'checkB',
  'banner',
  'bannerText',
  'rubber',
];

/** Reads the --a-* tokens (camelCase key → kebab-case token). */
export const readPalette = (el: HTMLElement): Palette => {
  const cs = getComputedStyle(el);
  const kebab = (k: string): string =>
    k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
  const out: Partial<Palette> = {};
  for (const k of KEYS)
    out[k] = cs.getPropertyValue(`--a-${kebab(k)}`).trim() || '#f0f';
  return {
    skyTop: out.skyTop ?? '#f0f',
    skyLow: out.skyLow ?? '#f0f',
    haze: out.haze ?? '#f0f',
    ridgeFar: out.ridgeFar ?? '#f0f',
    ridgeNear: out.ridgeNear ?? '#f0f',
    ridgeSnow: out.ridgeSnow ?? '#f0f',
    snowA: out.snowA ?? '#f0f',
    snowB: out.snowB ?? '#f0f',
    roadA: out.roadA ?? '#f0f',
    roadB: out.roadB ?? '#f0f',
    kerbA: out.kerbA ?? '#f0f',
    kerbB: out.kerbB ?? '#f0f',
    edge: out.edge ?? '#f0f',
    lane: out.lane ?? '#f0f',
    line: out.line ?? '#f0f',
    lineWarn: out.lineWarn ?? '#f0f',
    lineBrake: out.lineBrake ?? '#f0f',
    pine: out.pine ?? '#f0f',
    pineHi: out.pineHi ?? '#f0f',
    pineSnow: out.pineSnow ?? '#f0f',
    trunk: out.trunk ?? '#f0f',
    post: out.post ?? '#f0f',
    lampHead: out.lampHead ?? '#f0f',
    lampGlow: out.lampGlow ?? '#f0f',
    chevron: out.chevron ?? '#f0f',
    chevronArrow: out.chevronArrow ?? '#f0f',
    chalet: out.chalet ?? '#f0f',
    chaletRoof: out.chaletRoof ?? '#f0f',
    window: out.window ?? '#f0f',
    shadow: out.shadow ?? '#f0f',
    glass: out.glass ?? '#f0f',
    tail: out.tail ?? '#f0f',
    brake: out.brake ?? '#f0f',
    me: out.me ?? '#f0f',
    headlight: out.headlight ?? '#f0f',
    oil: out.oil ?? '#f0f',
    cone: out.cone ?? '#f0f',
    trap: out.trap ?? '#f0f',
    trapHi: out.trapHi ?? '#f0f',
    crate: out.crate ?? '#f0f',
    crateHi: out.crateHi ?? '#f0f',
    draft: out.draft ?? '#f0f',
    sling: out.sling ?? '#f0f',
    ghostGold: out.ghostGold ?? '#f0f',
    ghostSilver: out.ghostSilver ?? '#f0f',
    ghostBronze: out.ghostBronze ?? '#f0f',
    ghostText: out.ghostText ?? '#f0f',
    brakeBand: out.brakeBand ?? '#f0f',
    tagBg: out.tagBg ?? '#f0f',
    tagText: out.tagText ?? '#f0f',
    tagAlert: out.tagAlert ?? '#f0f',
    checkA: out.checkA ?? '#f0f',
    checkB: out.checkB ?? '#f0f',
    banner: out.banner ?? '#f0f',
    bannerText: out.bannerText ?? '#f0f',
    rubber: out.rubber ?? '#f0f',
  };
};

export type DrawCar = {
  key: string;
  model: CarModelId;
  s: number; // S units
  x: number; // lane × 100
  /** Lateral speed (lane × 100 per tick), for the lean. */
  dx: number;
  braking: boolean;
  /** Paint (hex). */
  colour: string;
  /** Decal pattern and its colour (hex). */
  decal: DecalId;
  decalColour: string;
  label: string;
  bot: boolean;
  me: boolean;
  /** Draw wind lines (the car is on a straight). */
  wind: boolean;
  /** We are drafting this car: hot wind lines. */
  drafted: boolean;
  /** We are held behind this car. */
  holding: boolean;
  /** Flash: it refused our lane change. */
  refused: boolean;
  skid: boolean;
  /** How hard the car is sliding, 0..1 (running wide in a corner). */
  drift: number;
  sling: number; // 0..1 slingshot glow on the player
  done: boolean;
  /** Drawn see-through: a Ghost (the item), or a recorded car passing through another. */
  phase: boolean;
  /** Spinning or sliding from a trap or oil (1 just hit, fading to 0). Rivals only: yours is in
   *  the frame extras. */
  spin: number;
  /** The driver's Reddit avatar for the name tag, once loaded (bots and players without: null). */
  avatar: HTMLImageElement | null;
};

export type DrawGhost = {
  key: string;
  model: CarModelId;
  s: number;
  x: number;
  rank: number;
  label: string;
  avatar: HTMLImageElement | null;
};

export type Skid = { m: number; lat: number; age: number };

export type Frame = {
  camS: number;
  cars: DrawCar[];
  ghosts: DrawGhost[];
  skids: Skid[];
  time: number; // seconds, for animation
  showTags: boolean;
  brakeLine: BrakeLine | null;
  /** Seconds since your finish, for the broadcast camera; -1 while racing. */
  orbit: number;
  finishScreen: boolean;
  /** Where on screen the broadcast camera puts your car (fractions): clear of the finish panel. */
  clear: { x: number; y: number };
};

export type BrakeLine = {
  m: number;
  /** Where the corner starts (metres). */
  entry: number;
  lane: number;
  urgent: boolean;
};

/** A trap or oil dropped in this race. */
export type DrawTrap = {
  key: string;
  kind: 'trap' | 'oil';
  s: number;
  lane: number;
  mine: boolean;
};

export type FrameExtras = {
  traps: DrawTrap[];
  /** You carry an item: boxes show as taken. */
  carrying: boolean;
  /** Your car is spinning (hit a trap or oil). */
  spin: number;
};
