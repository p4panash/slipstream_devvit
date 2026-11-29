import type { Skill, SkillTier } from './driver';
import {
  constPlan,
  insidePlan,
  lapPlan,
  makeDriver,
  tierSkill,
} from './driver';
import { LANES, MERGE_TICKS, ROW_GAP, VMAX } from './physics';
import type { Placed, Recording } from './recording';
import { playback } from './recording';
import { makeRng } from './rng';
import type { Driver, Race, RaceOpts } from './sim';
import { DEFAULT_OPTS, rivalTimeMs, runRace, toRecording } from './sim';
import type { Track } from './track';
import { corners, insideLane } from './track';

export const FIELD_SIZE = 5;
/** How many of the field are chosen by pace; the rest are drawn at random from the day's board. */
export const FIELD_BY_PACE = 3;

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
/** House drivers: clearly labelled bots that fill the field when the pool is small. */
export const HOUSE: HouseSpec[] = [
  { name: 'Pace car', tier: 'expert', line: 'expert' },
  { name: 'Late braker', tier: 'quick', line: 'inside' },
  { name: 'Steady', tier: 'club', line: 'expert' },
  { name: 'Lane hopper', tier: 'club', line: 'inside' },
  { name: 'Wide line', tier: 'club', line: 'outside' },
  { name: 'Sunday driver', tier: 'rookie', line: 'middle' },
  { name: 'Rookie', tier: 'rookie', line: 'inside' },
];

/**
 * The best per-lap lane plan for an expert alone on the track: coordinate descent over the
 * lap's corners (each lane in turn), starting from the inside line.
 */
export const expertPlan = (track: Track): number[] => {
  const n = corners(track).length;
  let lanes = corners(track).map((c) => insideLane(c));
  let bestT = soloTime(track, tierSkill('expert', lapPlan(lanes)), 'plan');
  for (let pass = 0; pass < 2; pass++) {
    let improved = false;
    for (let i = 0; i < n; i++) {
      for (let l = 0; l < LANES; l++) {
        if (l === lanes[i]) continue;
        const cand = [...lanes];
        cand[i] = l;
        const t = soloTime(track, tierSkill('expert', lapPlan(cand)), 'plan');
        if (t < bestT) {
          bestT = t;
          lanes = cand;
          improved = true;
        }
      }
    }
    if (!improved) break;
  }
  return lapPlan(lanes);
};

const planCache = new Map<string, number[]>();
export const cachedExpertPlan = (track: Track): number[] => {
  const known = planCache.get(track.seed);
  if (known) return known;
  const p = expertPlan(track);
  planCache.set(track.seed, p);
  return p;
};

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
 * The field: FIELD_SIZE runs from the pool, then house drivers to fill.
 * Without `mixSeed`, all are the runs closest to `paceMs`. With it, FIELD_BY_PACE are the closest
 * and the rest are drawn at random from the rest of the day's board (seeded, so a run's field can
 * be stored by id and replayed). Runs within FIELD_SPACING_MS of one already chosen are passed
 * over while others are left.
 */
export const chooseField = (
  pool: Recording[],
  house: Recording[],
  paceMs: number,
  exclude: string[] = [],
  mixSeed?: string
): Recording[] => {
  const byPace = (a: Recording, b: Recording): number =>
    Math.abs(a.timeMs - paceMs) - Math.abs(b.timeMs - paceMs) ||
    a.id.localeCompare(b.id);
  const cands = pool.filter((r) => !exclude.includes(r.id)).sort(byPace);
  const fromPool: Recording[] = [];
  const byPaceCount = mixSeed === undefined ? FIELD_SIZE : FIELD_BY_PACE;
  for (const r of cands) {
    if (fromPool.length >= byPaceCount) break;
    if (fromPool.some((f) => Math.abs(f.timeMs - r.timeMs) < FIELD_SPACING_MS))
      continue;
    fromPool.push(r);
  }
  if (mixSeed !== undefined) {
    const rest = cands.filter((r) => !fromPool.includes(r));
    const rng = makeRng(`field:${mixSeed}`);
    while (fromPool.length < FIELD_SIZE && rest.length > 0) {
      const pick = rest.splice(rng.int(rest.length), 1)[0];
      if (pick) fromPool.push(pick);
    }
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

export type Bot = { id: string; name: string; house: boolean; skill: Skill };

export const raceBot = (
  track: Track,
  bot: Bot,
  field: Recording[],
  opts: RaceOpts = DEFAULT_OPTS,
  spent: readonly string[] = []
): Race =>
  runRace(
    track,
    placeField(field, startLaneOf(bot.skill)),
    makeDriver(track, bot.skill, bot.id),
    opts,
    startLaneOf(bot.skill),
    spent
  );

export const houseDrivers = (track: Track): Recording[] =>
  HOUSE.map((h, i) => {
    const bot: Bot = {
      id: `house-${i}`,
      name: h.name,
      house: true,
      skill: tierSkill(h.tier, linePlan(track, h.line)),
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
    let plan: number[];
    if (lineRoll < knows) plan = cachedExpertPlan(track);
    else {
      // A homemade line: a random lane per corner of the lap.
      plan = lapPlan(corners(track).map(() => rng.int(LANES)));
    }
    const base = tierSkill(tier, plan);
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
  /** Ids of every trap hit so far today: spent for all later drivers. */
  spent: string[];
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
  const spent: string[] = [];
  for (const bot of bots) {
    const solo = soloTime(track, bot.skill, bot.id);
    const field = chooseField(pool, house, pool.length > 0 ? solo : paceGuess);
    const r = raceBot(track, bot, field, opts, spent);
    spent.push(...r.hits);
    pool.push(toRecording(r, bot.id, bot.name, false));
  }
  return { track, house, pool, bots, spent };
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
  /** Who hit each of your traps, in the order the day's drivers raced (one name per trap at most). */
  trapped: string[];
  /** Traps you dropped. */
  dropped: number;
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
    dropped: mine.traps.length,
  };
  let bestBeatTime = Number.MAX_SAFE_INTEGER;
  // Your traps start live; the first driver to hit one spends it for everyone after.
  const spent = [...day.spent];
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
    const r = raceBot(day.track, bot, field, opts, spent);
    for (const id of r.hits) {
      if (spent.includes(id)) continue;
      spent.push(id);
      if (id.startsWith(`${mine.id}#`)) out.trapped.push(bot.name);
    }
    out.raced++;
    // Times in this race: your car may have been held up (or held others up) on the way.
    const at = r.field.findIndex((p) => p.rec.id === mine.id);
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
