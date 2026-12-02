import type { Difficulty } from './day';
import { dayOf } from './day';
import type { CornerLine, Skill, SkillTier } from './driver';
import {
  constPlan,
  insidePlan,
  lapPlan,
  makeDriver,
  perRace,
  tierSkill,
} from './driver';
import { LANES, MERGE_TICKS, ROW_GAP, VMAX } from './physics';
import type { Placed, Recording } from './recording';
import { playback } from './recording';
import { racingLines } from './line';
import { makeRng } from './rng';
import type { Driver, Race, RaceOpts } from './sim';
import {
  DEFAULT_OPTS,
  itemHits,
  rivalTimeMs,
  runRace,
  toRecording,
} from './sim';
import type { Track } from './track';
import { corners } from './track';

export const FIELD_SIZE = 5;

/** Stand-in names for the simulated pool (tests and tuning only; never shown in the game). */
const USERNAMES = [
  'pebble',
  'marrow',
  'quillfox',
  'tallowmoth',
  'nightjar77',
  'birchbark',
  'emberwick',
  'sleetcat',
  'oatmilk_otto',
  'frostfern',
  'kettlebell_kai',
  'lumen_ray',
  'mossy_tern',
  'drizzlebee',
  'parsnip_pal',
  'cinder_jo',
  'woolhat',
  'plum_static',
  'tinsel_tom',
  'gravelgrin',
  'hearthmouse',
  'slushpuppy',
  'mapleknot',
  'ravenrow',
  'snowpea',
  'coldbrew_cass',
  'icicle_ivo',
  'sprocket',
  'juniper_jay',
  'driftwood_dee',
  'pinecone_pat',
  'velvet_vole',
  'mittens_mo',
  'gingersnap',
  'aurora_al',
  'flintlock',
  'puddle_jump',
  'starling_sam',
  'borealis_b',
  'chestnut',
  'wren_wheels',
  'glacier_gus',
];

export type HouseSpec = {
  name: string;
  tier: SkillTier;
  line: 'expert' | 'inside' | 'middle' | 'outside';
};
/**
 * House drivers: the bots that fill the field when there aren't enough real runs today. Their
 * names are deliberately robot names (never u/…, no underscores or digits) so nobody takes one
 * for a redditor.
 */
export const HOUSE: HouseSpec[] = [
  { name: 'PaceBot', tier: 'expert', line: 'expert' },
  { name: 'BrakeBot', tier: 'quick', line: 'inside' },
  { name: 'SteadyBot', tier: 'club', line: 'expert' },
  { name: 'HopBot', tier: 'club', line: 'inside' },
  { name: 'WideBot', tier: 'club', line: 'outside' },
  { name: 'SundayBot', tier: 'rookie', line: 'middle' },
  { name: 'RookieBot', tier: 'rookie', line: 'inside' },
];

/** The day's racing line: the lane each corner of the lap is entered from, for 3 laps. */
export const expertPlan = (track: Track): number[] =>
  lapPlan(racingLines(track).lines.map((l) => l.entry));

/** The day's racing line through each of the race's corners. */
export const expertLines = (track: Track): (CornerLine | null)[] =>
  perRace<CornerLine | null>(racingLines(track).lines, null);

export const cachedExpertPlan = expertPlan;

/** A tier's skill on the day's racing line. */
export const expertSkill = (track: Track, tier: SkillTier): Skill =>
  tierSkill(tier, expertPlan(track), expertLines(track));

export const soloTime = (track: Track, skill: Skill, seed: string): number =>
  runRace(track, [], makeDriver(track, skill, seed)).me.timeMs;

const outsidePlan = (track: Track): number[] =>
  insidePlan(track).map((l) => LANES - 1 - l);

export const linePlan = (track: Track, line: HouseSpec['line']): number[] => {
  switch (line) {
    case 'expert':
      return cachedExpertPlan(track);
    case 'inside':
      return insidePlan(track);
    case 'outside':
      return outsidePlan(track);
    case 'middle':
      return constPlan(track, 1);
  }
};

/** Start lane: the lane planned for the first corner. */
const startLaneOf = (skill: Skill): number => skill.plan[0] ?? 1;

/** The lane a run heads for once off the grid (where it is when a ghost has finished merging). */
const headsFor = (rec: Recording): number =>
  Math.max(
    0,
    Math.min(LANES - 1, Math.floor((playback(rec, MERGE_TICKS).x + 50) / 100))
  );

/**
 * The grid. You start in `startLane`, and nobody starts in your lane: the 2 fastest runs sit
 * alongside you (in the lanes furthest from yours), and the rest fill rows of 3 ahead of you in
 * the other lanes, ROW_GAP apart, slowest at the front. Within a row, the lanes go to the cars in
 * the order of the lanes they head for, so nobody has to cross another car's path. A car `offset`
 * ahead is held back offset / VMAX ticks, so its finishing time is still its real time. In the
 * race, each car is solid (see `Rival` in sim.ts): it moves toward its own line only when the lane
 * is clear. Without a start lane (the Race of Champions) the fastest are on the front row, 4 abreast.
 */
export const placeField = (recs: Recording[], startLane = -1): Placed[] => {
  const fastest = [...recs].sort(
    (a, b) => a.timeMs - b.timeMs || a.id.localeCompare(b.id)
  );
  const lanes = Array.from({ length: LANES }, (_, l) => l);
  // Rows of (car, lane-choices), front row last for you, first for the champions.
  const rows: { recs: Recording[]; lanes: number[]; offset: number }[] = [];
  if (startLane < 0) {
    const nRows = Math.ceil(fastest.length / LANES);
    for (let k = 0; k < nRows; k++)
      rows.push({
        recs: fastest.slice(k * LANES, (k + 1) * LANES),
        lanes,
        offset: (nRows - 1 - k) * ROW_GAP,
      });
  } else {
    const others = lanes
      .filter((l) => l !== startLane)
      .sort(
        (a, b) => Math.abs(b - startLane) - Math.abs(a - startLane) || a - b
      );
    rows.push({
      recs: fastest.slice(0, 2),
      lanes: others.slice(0, 2),
      offset: 0,
    });
    for (let k = 2, row = 1; k < fastest.length; k += others.length, row++)
      rows.push({
        recs: fastest.slice(k, k + others.length),
        lanes: others,
        offset: row * ROW_GAP,
      });
  }
  const out: Placed[] = [];
  for (const row of rows) {
    // The lanes this row uses: for a short row, the ones closest to where its cars head.
    const heads = row.recs.map(headsFor);
    const mean = Math.floor(
      heads.reduce((a, b) => a + b, 0) / Math.max(1, heads.length)
    );
    const use = [...row.lanes]
      .sort((a, b) => Math.abs(a - mean) - Math.abs(b - mean) || a - b)
      .slice(0, row.recs.length)
      .sort((a, b) => a - b);
    const byHead = row.recs
      .map((rec, k) => ({ rec, head: heads[k] ?? 0 }))
      .sort((a, b) => a.head - b.head || a.rec.timeMs - b.rec.timeMs);
    byHead.forEach(({ rec }, k) => {
      const lane = use[k] ?? use[0] ?? 0;
      out.push({
        rec,
        offset: row.offset,
        delay: Math.floor(row.offset / VMAX),
        fromX: lane * 100,
      });
    });
  }
  // Keep the order fastest first (callers index the field by it).
  return fastest.map((rec) => out.find((p) => p.rec === rec) ?? asGhost(rec));
};

/** A top-3 ghost: it starts on your spot (`startLane`) and eases into its own line. */
export const asGhost = (rec: Recording, startLane = -1): Placed => ({
  rec,
  offset: 0,
  delay: 0,
  fromX: startLane >= 0 ? startLane * 100 : (rec.x[0] ?? 100),
});

/** Runs closer together than this in time drive as one blob, so the field skips near-duplicates. */
export const FIELD_SPACING_MS = 250;

/**
 * The field: FIELD_SIZE runs from the pool, closest to `paceMs`, then house drivers to fill. Runs
 * within FIELD_SPACING_MS of one already chosen are passed over while others are left.
 */
export const chooseField = (
  pool: Recording[],
  house: Recording[],
  paceMs: number,
  exclude: string[] = []
): Recording[] => {
  const byPace = (a: Recording, b: Recording): number =>
    Math.abs(a.timeMs - paceMs) - Math.abs(b.timeMs - paceMs) ||
    a.id.localeCompare(b.id);
  const cands = pool.filter((r) => !exclude.includes(r.id)).sort(byPace);
  const fromPool: Recording[] = [];
  for (const r of cands) {
    if (fromPool.length >= FIELD_SIZE) break;
    if (fromPool.some((f) => Math.abs(f.timeMs - r.timeMs) < FIELD_SPACING_MS))
      continue;
    fromPool.push(r);
  }
  for (const r of cands) {
    if (fromPool.length >= FIELD_SIZE) break;
    if (!fromPool.includes(r)) fromPool.push(r);
  }
  const fill = house
    .filter((r) => !exclude.includes(r.id))
    .sort(byPace)
    .slice(0, FIELD_SIZE - fromPool.length);
  return [...fromPool, ...fill];
};

/** How many redditors get a place on your grid, from how many raced today: one for every 4 (at
 *  least one, at most the whole grid): 1-4 → 1, 5-8 → 2, 9-12 → 3, 13-16 → 4, 17+ → 5. */
export const rivalSlots = (n: number): number =>
  n <= 0 ? 0 : Math.min(FIELD_SIZE, Math.ceil(n / 4));

/** Today's top runs, of which at most one is on a grid (so a newcomer isn't up against the best). */
export const TOP_FEW = 5;
/** At most this many of the grid's redditors from the top. */
const TOP_MAX = 1;

/**
 * The redditors on your grid: `rivalSlots` of them, drawn at random (seeded per attempt, so a
 * field can be stored by id and replayed) from the runs closest to your pace (a window twice the
 * size), at most one of them from today's top 5, near-duplicates (within FIELD_SPACING_MS) passed
 * over while others are left. Short of runs in the window, the next closest.
 */
export const pickRivals = (
  others: Recording[],
  paceMs: number,
  seed: string
): Recording[] => {
  const k = rivalSlots(others.length);
  const top = new Set(topRuns(others, TOP_FEW).map((r) => r.id));
  const byPace = [...others].sort(
    (a, b) =>
      Math.abs(a.timeMs - paceMs) - Math.abs(b.timeMs - paceMs) ||
      a.id.localeCompare(b.id)
  );
  // The closest 2k, shuffled; then the rest, closest first.
  const window = byPace.slice(0, 2 * k);
  const rng = makeRng(`rivals:${seed}`);
  for (let i = window.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    const a = window[i];
    const b = window[j];
    if (a && b) [window[i], window[j]] = [b, a];
  }
  const order = [...window, ...byPace.slice(2 * k)];
  const picked: Recording[] = [];
  const fits = (r: Recording, spaced: boolean): boolean =>
    !picked.includes(r) &&
    (!top.has(r.id) || picked.filter((p) => top.has(p.id)).length < TOP_MAX) &&
    (!spaced ||
      !picked.some((p) => Math.abs(p.timeMs - r.timeMs) < FIELD_SPACING_MS));
  for (const spaced of [true, false])
    for (const r of order) {
      if (picked.length >= k) break;
      if (fits(r, spaced)) picked.push(r);
    }
  return picked;
};

/** A newcomer's pace (no ranked run yet): the slow end of the day's bots (their 75th percentile). */
export const newcomerPace = (house: Recording[]): number => {
  const ts = house.map((r) => r.timeMs).sort((a, b) => a - b);
  return ts[Math.floor(ts.length * 0.75)] ?? 70_000;
};

export type Bot = { id: string; name: string; house: boolean; skill: Skill };

export const raceBot = (
  track: Track,
  bot: Bot,
  field: Recording[],
  opts: RaceOpts = DEFAULT_OPTS,
  luck = bot.id
): Race =>
  runRace(
    track,
    placeField(field, startLaneOf(bot.skill)),
    makeDriver(track, bot.skill, bot.id),
    opts,
    startLaneOf(bot.skill),
    luck
  );

const TIERS: readonly SkillTier[] = ['rookie', 'club', 'quick', 'expert'];

/**
 * The house bots drive a tier slower on an Easy day. On a Hard day they drive as on a Medium one:
 * with no racing line to follow, tighter corners and more hazards, faster bots made Hard hopeless
 * (tuning, 2 Dec: a club player guessing the line was last 42–56% of the time; at Medium pace,
 * 3–6%, and still finishing about 2 places lower than on a Medium day with the line).
 */
export const houseTier = (
  tier: SkillTier,
  difficulty: Difficulty
): SkillTier => {
  const shift = difficulty === 'easy' ? -1 : 0;
  const i = TIERS.indexOf(tier) + shift;
  return TIERS[Math.max(0, Math.min(TIERS.length - 1, i))] ?? tier;
};

export const houseDrivers = (track: Track): Recording[] =>
  HOUSE.map((h, i) => {
    const tier = houseTier(h.tier, dayOf(track.seed).difficulty);
    const bot: Bot = {
      id: `house-${i}`,
      name: h.name,
      house: true,
      skill:
        h.line === 'expert'
          ? expertSkill(track, tier)
          : tierSkill(tier, linePlan(track, h.line)),
    };
    return toRecording(raceBot(track, bot, []), bot.id, bot.name, true);
  });

/** The pool's bots: a spread of skill, lines and names. */
export const poolBots = (track: Track, n: number): Bot[] => {
  const rng = makeRng(`pool:${track.seed}`);
  const names = [...USERNAMES];
  const bots: Bot[] = [];
  for (let i = 0; i < n; i++) {
    const roll = rng.int(100);
    const tier: SkillTier =
      roll < 20
        ? 'rookie'
        : roll < 55
          ? 'club'
          : roll < 85
            ? 'quick'
            : 'expert';
    const lineRoll = rng.int(100);
    const knows =
      tier === 'expert'
        ? 85
        : tier === 'quick'
          ? 60
          : tier === 'club'
            ? 35
            : 10;
    // Knows the racing line, or drives a homemade one: a random lane per corner of the lap.
    const base =
      lineRoll < knows
        ? expertSkill(track, tier)
        : tierSkill(tier, lapPlan(corners(track).map(() => rng.int(LANES))));
    const skill: Skill = {
      ...base,
      margin: Math.max(0, base.margin + rng.int(5) - 2),
      early: base.early + rng.int(5) - 2,
    };
    const name = names.splice(rng.int(names.length), 1)[0] ?? `driver${i}`;
    bots.push({ id: `pool-${i}`, name, house: false, skill });
  }
  return bots;
};

export type Day = {
  track: Track;
  house: Recording[];
  pool: Recording[];
  bots: Bot[];
};

/**
 * Simulate a day's pool in arrival order: each bot races the field chosen from the runs
 * already in the pool (house drivers fill the rest), and its run joins the pool.
 */
export const simulateDay = (
  track: Track,
  n: number,
  opts: RaceOpts = DEFAULT_OPTS
): Day => {
  const house = houseDrivers(track);
  const bots = poolBots(track, n);
  const pool: Recording[] = [];
  const paceGuess = medianTime(house);
  for (const bot of bots) {
    const solo = soloTime(track, bot.skill, bot.id);
    const field = chooseField(pool, house, pool.length > 0 ? solo : paceGuess);
    const r = raceBot(track, bot, field, opts);
    pool.push(toRecording(r, bot.id, bot.name, false));
  }
  return { track, house, pool, bots };
};

export const medianTime = (recs: Recording[]): number => {
  const ts = recs.map((r) => r.timeMs).sort((a, b) => a - b);
  return ts[Math.floor(ts.length / 2)] ?? 70_000;
};

export const topRuns = (recs: Recording[], n: number): Recording[] =>
  [...recs]
    .sort((a, b) => a.timeMs - b.timeMs || a.id.localeCompare(b.id))
    .slice(0, n);

export type CarDay = {
  raced: number;
  won: number;
  podiums: number;
  towedMs: number;
  heldMs: number;
  bestBeat: string;
  /** Drivers your car's traps and oil hit (in its races in their fields), in the order they raced. */
  trapped: string[];
};

/**
 * Your car's day: your run joins the pool, and every bot of the day races again with a field
 * chosen by its pace. Count the races your car was in and how it did.
 */
export const yourCarsDay = (
  day: Day,
  mine: Recording,
  opts: RaceOpts = DEFAULT_OPTS
): CarDay => {
  const pool = [...day.pool, mine];
  const out: CarDay = {
    raced: 0,
    won: 0,
    podiums: 0,
    towedMs: 0,
    heldMs: 0,
    bestBeat: '',
    trapped: [],
  };
  let bestBeatTime = Number.MAX_SAFE_INTEGER;
  for (const bot of day.bots) {
    const own = day.pool.find((r) => r.id === bot.id);
    const field = chooseField(
      pool,
      day.house,
      own?.timeMs ?? medianTime(day.house),
      [bot.id]
    );
    const idx = placeField(field).findIndex((p) => p.rec.id === mine.id);
    if (idx < 0) continue;
    const r = raceBot(day.track, bot, field, opts);
    out.raced++;
    // Times in this race: your car may have been held up (or held others up) on the way.
    const at = r.field.findIndex((p) => p.rec.id === mine.id);
    if (itemHits(r, at) > 0) out.trapped.push(bot.name);
    const myTime = rivalTimeMs(r, at);
    const times = [
      r.me.timeMs,
      ...r.field.map((_, i) => rivalTimeMs(r, i)).filter((_, i) => i !== at),
    ];
    const place = times.filter((t) => t < myTime).length;
    if (place === 0) out.won++;
    if (place < 3) out.podiums++;
    if (r.me.timeMs > mine.timeMs && r.me.timeMs < bestBeatTime) {
      bestBeatTime = r.me.timeMs;
      out.bestBeat = bot.name;
    }
    out.towedMs += Math.floor(((r.draftTicksBy[idx] ?? 0) * 1000) / 60);
    out.heldMs += Math.floor(((r.blockedTicksBy[idx] ?? 0) * 1000) / 60);
  }
  return out;
};

/** Your live race against a field. */
export const raceDriver = (
  track: Track,
  field: Recording[],
  driver: Driver,
  startLane = 1,
  opts: RaceOpts = DEFAULT_OPTS
): Race =>
  runRace(track, placeField(field, startLane), driver, opts, startLane);
