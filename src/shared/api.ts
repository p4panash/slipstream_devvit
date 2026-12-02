// The client–server contract for the Devvit app.
import type { RacingLines } from './line';
import type { Look } from './looks';
import type { CarDayTally } from './verify';
import type { WearPack } from './wear';
import type { Fx, FxKind, Input, InputKey, Recording } from './recording';

/** What the game needs to start: the day's circuit seed, its precomputed parts, and today's runs. */
export type DayPack = {
  seed: string;
  /** The day's racing lines (found once on the server). */
  lines: RacingLines;
  /** The bots that fill the field: house drivers, raced solo on the day's circuit. */
  house: Recording[];
  /** Real players' runs today (their best each), excluding yours; may be a sample on a busy day. */
  runs: Recording[];
  /** Real runs on today's board in all (runs may be a sample of them). */
  boardSize: number;
  /** Tyre marks: the rubber today's accepted runs laid on the lap (null before any). */
  wear: WearPack | null;
  /** The day is over (a past date): its board is final and every race is practice. */
  closed: boolean;
  me: Me;
  /** Reddit avatars (username → image URL) of the players in `runs`, and yours. */
  avatars: Record<string, string>;
  /** Saved car looks (username → look) of the players in `runs`, and yours. */
  looks: Record<string, Look>;
};

export type Me = {
  /** Null when logged out: you can race, but every race is practice. */
  name: string | null;
  /** Your run ids start with this (and your ranked race's luck comes from it: `rankedLuck`). */
  prefix: string;
  /** Races the server has counted today (0 or 1: one ranked race a day). */
  attempts: number;
  /** Your ranked race today, once it's in (every race after it is practice). */
  ranked: Recording | null;
  /** That race's rank on today's board. */
  rank: number | null;
  /** Your car's day so far: its races in other players' fields today (null before any). */
  carDay: CarDayTally | null;
  /** How yesterday went, if you raced it. */
  yesterday: Yesterday | null;
  /** The in-race hints you've already acted on, per platform. */
  hints: Hints;
  /** Your saved car, if you've picked one. */
  look: Look | null;
};

/** Touch and keys have different controls, so each has its own hints. */
export type HintPlatform = 'touch' | 'keys';
/**
 * The in-race hints: change lane, brake, drop a trap, slingshot. (`lanes` replaced the racing-line hint
 * `lane` on 2 Dec; flags saved under the old ids are ignored.)
 */
export type HintId = 'lanes' | 'brake' | 'trap' | 'sling';
export const HINT_IDS: readonly HintId[] = ['lanes', 'brake', 'trap', 'sling'];
export type Hints = Record<HintPlatform, HintId[]>;
export const noHints = (): Hints => ({ touch: [], keys: [] });

export type Yesterday = {
  seed: string;
  rank: number;
  boardSize: number;
  bestMs: number;
  carDay: CarDayTally | null;
};

/** The feed card's light summary (no recordings). */
export type Summary = {
  seed: string;
  boardSize: number;
  leader: { name: string; timeMs: number } | null;
  /** Logged in (can race for the board). */
  loggedIn: boolean;
  /** Your ranked race today, if it's in. */
  myTimeMs: number | null;
  myRank: number | null;
  /** Today's fastest few, with their avatars (the feed card's map). */
  racers: Racer[];
  /** Your avatar, if you have one. */
  myAvatar: string | null;
};

export type Racer = { name: string; avatar: string | null; me: boolean };

export type SubmitResult = {
  /** True when this was your ranked race and it's on the board. */
  saved: boolean;
  /** Your rank today, and the board's size (after this run). */
  rank: number;
  boardSize: number;
  /** Why it wasn't saved (logged out, already raced today, didn't check out…). */
  reason?: string;
};

/** One row of a day's board. */
export type BoardRow = {
  rank: number;
  name: string;
  timeMs: number;
  me: boolean;
  avatar: string | null;
};

/** A row of the week's standings or the hall of fame. */
export type StandingRow = {
  rank: number;
  name: string;
  avatar: string | null;
  me: boolean;
  /** The week: points (closed days plus today's provisional), wins, podiums. */
  points: number;
  wins: number;
  podiums: number;
  /** The week: today's provisional points, included in `points` (0 if not in today's top 10). */
  live: number;
  /** The hall of fame: trophies from every closed day. */
  gold: number;
  silver: number;
  bronze: number;
};

/** This week's standings (Monday to Sunday, UTC) or the hall of fame (all time). */
export type StandingsView = {
  which: 'week' | 'fame';
  /** The week's Monday (the week's view), YYYY-MM-DD. */
  monday: string;
  size: number;
  top: StandingRow[];
  around: StandingRow[];
  myRank: number | null;
};

/** A day's board: the top rows, and the rows around yours. */
export type BoardView = {
  seed: string;
  size: number;
  top: BoardRow[];
  /** The rows around yours when you're below the top (empty otherwise). */
  around: BoardRow[];
  myRank: number | null;
};

// --- Parsing a submitted run (the body is untrusted) ---

const INPUT_KEYS: readonly InputKey[] = ['L', 'R', 'l', 'r', 'B', 'b', 'T'];
const FX_KINDS: readonly FxKind[] = [
  'slide',
  'verge',
  'bump',
  'oil',
  'cone',
  'sling',
  'refused',
  'crate',
  'drop',
  'ghost',
  'trap',
];

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isInt = (v: unknown): v is number =>
  typeof v === 'number' && Number.isInteger(v);
const isStr = (v: unknown, max = 80): v is string =>
  typeof v === 'string' && v.length <= max;

const ints = (v: unknown, max: number): number[] | null =>
  Array.isArray(v) && v.length <= max && v.every(isInt)
    ? v.filter(isInt)
    : null;
const strs = (v: unknown, max: number): string[] | null =>
  Array.isArray(v) && v.length <= max && v.every((x) => isStr(x))
    ? v.filter((x): x is string => isStr(x))
    : null;

const inputKeyOf = (v: unknown): InputKey | null =>
  INPUT_KEYS.find((k) => k === v) ?? null;
const fxKindOf = (v: unknown): FxKind | null =>
  FX_KINDS.find((k) => k === v) ?? null;

/** Upper bounds that a real race (about a minute at 60 Hz) never gets near. */
const MAX_TICKS = 60 * 300;
const MAX_SAMPLES = MAX_TICKS / 6 + 2;
const MAX_EVENTS = 4000;

/** A Recording from untrusted JSON, or null if anything is off. */
export const parseRecording = (v: unknown): Recording | null => {
  if (!isObj(v)) return null;
  const { id, name, house, seed, finishTick, timeMs } = v;
  if (!isStr(id) || !isStr(name) || !isStr(seed, 32)) return null;
  if (typeof house !== 'boolean') return null;
  if (!isInt(finishTick) || finishTick <= 0 || finishTick > MAX_TICKS)
    return null;
  if (!isInt(timeMs) || timeMs <= 0) return null;
  const s = ints(v.s, MAX_SAMPLES);
  const x = ints(v.x, MAX_SAMPLES);
  if (!s || !x || s.length !== x.length || s.length < 2) return null;
  const field = strs(v.field, 40);
  if (!field) return null;
  // Runs from before items (2 Dec) have no luck.
  const luck = v.luck === undefined ? '' : v.luck;
  if (!isStr(luck)) return null;
  if (!Array.isArray(v.inputs) || v.inputs.length > MAX_EVENTS) return null;
  const inputs: Input[] = [];
  for (const e of v.inputs) {
    if (!isObj(e) || !isInt(e.t)) return null;
    const k = inputKeyOf(e.k);
    if (k === null) return null;
    inputs.push({ t: e.t, k });
  }
  if (!Array.isArray(v.fx) || v.fx.length > MAX_EVENTS) return null;
  const fx: Fx[] = [];
  for (const e of v.fx) {
    if (!isObj(e) || !isInt(e.t)) return null;
    const k = fxKindOf(e.k);
    if (k === null) return null;
    fx.push({ t: e.t, k });
  }
  return {
    id,
    name,
    house,
    seed,
    luck,
    inputs,
    fx,
    s,
    x,
    finishTick,
    timeMs,
    field,
  };
};

/**
 * Your ranked race's luck (what its boxes give, when its rivals use items): fixed by the day and
 * your id prefix, so the server replays it, and restarting doesn't draw new luck. Practice races
 * draw fresh luck every time.
 */
export const rankedLuck = (seed: string, prefix: string): string =>
  `ranked:${seed}:${prefix}`;

/** Today's seed: the UTC date, so every player in every timezone races the same circuit. */
export const seedOf = (ms: number): string =>
  new Date(ms).toISOString().slice(0, 10);

// --- What the client accepts from the server (checked by the server's tests too, so the two
// can't drift: a pack the client refuses drops a Reddit player into the offline glimpse) ---

export const hasKeys = <K extends string>(
  v: unknown,
  ks: readonly K[]
): v is Record<K, unknown> =>
  typeof v === 'object' && v !== null && ks.every((k) => k in v);

export const isDay = (v: unknown): v is DayPack =>
  hasKeys(v, ['seed', 'lines', 'house', 'runs', 'me', 'boardSize']) &&
  Array.isArray(v.house) &&
  Array.isArray(v.runs);

export const isStandings = (v: unknown): v is StandingsView =>
  hasKeys(v, ['which', 'monday', 'size', 'top', 'around', 'myRank']) &&
  Array.isArray(v.top) &&
  Array.isArray(v.around);

export const isSummary = (v: unknown): v is Summary =>
  hasKeys(v, [
    'seed',
    'boardSize',
    'leader',
    'loggedIn',
    'myTimeMs',
    'myRank',
    'racers',
  ]);
