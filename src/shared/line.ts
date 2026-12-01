import type { CornerLine } from './driver';
import { lapPlan, makeDriver, perRace, tierSkill } from './driver';
import { LANES, S_PER_M, VMAX } from './physics';
import type { Race } from './sim';
import { createRace, lateral, step } from './sim';
import type { Corner, Track } from './track';
import { corners, insideLane } from './track';

/**
 * The racing line: for each corner of the lap, the fastest way through it that the engine itself
 * finds. A solo expert on a clean copy of the circuit (no hazards, no crates) drives lap 2, and
 * each corner's line is improved in turn by coordinate descent over where it comes in, how far in
 * it cuts, where it unwinds to, when it swipes and what it brakes to, timed from just after the
 * corner before to a little way down the next straight. It's all the integer engine, so every
 * machine finds the same line.
 */

/** What the road shows for one corner: the line's path and where it brakes (lap S units). */
export type LineGuide = {
  corner: number;
  /**
   * Samples of the line, about every 3 ticks: lap position, lateral (lane × 100), and the pedal:
   * gas (accelerating), lift (no gain: on the grip limit or scrubbing) or brake.
   */
  path: { s: number; x: number; pedal: Pedal }[];
  /** The braking zone (lap S units), or brakeFrom = brakeTill = -1 when the corner is flat. */
  brakeFrom: number;
  brakeTill: number;
};

export type Pedal = 'gas' | 'lift' | 'brake';

export type RacingLines = { lines: CornerLine[]; guides: LineGuide[] };

type Cand = {
  entry: number;
  apex: number;
  exit: number;
  inAt: number;
  outAt: number;
  gap: number;
  /** Braking target, % of the entry lane's grip. */
  pct: number;
};
type Key = keyof Cand;

const LANE_OPTS = Array.from({ length: LANES }, (_, i) => i);
const OPTS: Record<Key, number[]> = {
  entry: LANE_OPTS,
  apex: LANE_OPTS,
  exit: LANE_OPTS,
  inAt: [-200, -100, 0, 100, 200, 300],
  outAt: [300, 400, 500, 600, 700, 800, 2000],
  gap: [20, 30, 45],
  pct: [90, 94, 97, 100, 103, 106, 110, 115, 120, 126, 133],
};
const KEYS: Key[] = ['entry', 'apex', 'exit', 'inAt', 'outAt', 'gap', 'pct'];

const toLine = (c: Corner, k: Cand): CornerLine => ({
  entry: k.entry,
  apex: k.apex,
  exit: k.exit,
  inAt: k.inAt,
  outAt: k.outAt,
  gap: k.gap,
  brakeTo: Math.min(
    VMAX + 4_000,
    Math.floor(((c.safe[k.entry] ?? VMAX) * k.pct) / 100)
  ),
});

const keyOf = (k: Cand): string =>
  `${k.entry}.${k.apex}.${k.exit}.${k.inAt}.${k.outAt}.${k.gap}.${k.pct}`;

/** One lane all the way through: the plain lane line. */
const laneCand = (lane: number): Cand => ({
  entry: lane,
  apex: lane,
  exit: lane,
  inAt: 0,
  outAt: 2000,
  gap: 20,
  pct: 100,
});

const clean = (track: Track): Track => ({ ...track, hazards: [], crates: [] });

const driverFor = (track: Track, lines: CornerLine[]) =>
  makeDriver(
    track,
    {
      ...tierSkill(
        'expert',
        lapPlan(lines.map((l) => l.entry)),
        perRace<CornerLine | null>(lines, null)
      ),
      lineFaith: 100,
      lineSlop: 0,
    },
    'line'
  );

/** A solo run on `track` with `lines`, stepped until it reaches race position `until`. */
const runTo = (track: Track, lines: CornerLine[], until: number): Race => {
  const r = createRace(track, [], undefined, lines[0]?.entry ?? 1);
  const d = driverFor(track, lines);
  while (r.me.s < until && r.tick < 400 * 60) step(r, d(r));
  return r;
};

/** Ticks × 1000 from the snapshot to race position `end`, interpolated within the last tick. */
const timeFrom = (
  snap: Race,
  track: Track,
  lines: CornerLine[],
  end: number
): number => {
  const r = structuredClone(snap);
  const d = driverFor(track, lines);
  const t0 = r.tick;
  while (r.me.s < end && r.tick - t0 < 60 * 60) step(r, d(r));
  const over = Math.floor(((r.me.s - end) * 1000) / Math.max(1, r.me.v));
  return (r.tick - t0) * 1000 - over;
};

export const findLines = (track: Track): RacingLines => {
  const tr = clean(track);
  const cs = corners(tr);
  const n = cs.length;
  const lap = tr.lapLen;
  let lines = cs.map((c) => toLine(c, laneCand(insideLane(c))));
  const endOf = (k: number): number => {
    const c = cs[k];
    if (!c) return 0;
    const next = cs[(k + 1) % n];
    const nextAt = next ? next.start + (k + 1 >= n ? lap : 0) : c.start + lap;
    const room = nextAt - (c.start + c.len);
    // A little way down the next straight, before anyone brakes for the next corner.
    const follow = Math.max(
      5 * S_PER_M,
      Math.min(100 * S_PER_M, room - 45 * S_PER_M)
    );
    return lap + c.start + c.len + follow;
  };
  const fromOf = (k: number): number => {
    const c = cs[k];
    const prev = cs[(k + n - 1) % n];
    if (!c || !prev) return lap;
    const prevEnd = prev.start + prev.len - (k === 0 ? lap : 0);
    return lap + Math.max(prevEnd + S_PER_M, c.start - 250 * S_PER_M);
  };

  for (let k = 0; k < n; k++) {
    const c = cs[k];
    if (!c) continue;
    const snap = runTo(tr, lines, fromOf(k));
    const end = endOf(k);
    const seen = new Map<string, number>();
    const cost = (cand: Cand): number => {
      const key = keyOf(cand);
      const known = seen.get(key);
      if (known !== undefined) return known;
      const trial = lines.map((l, i) => (i === k ? toLine(c, cand) : l));
      const t = timeFrom(snap, tr, trial, end);
      seen.set(key, t);
      return t;
    };
    const inside = insideLane(c);
    const starts: Cand[] = [
      ...LANE_OPTS.map((l) => laneCand(l)),
      ...LANE_OPTS.filter((l) => l !== inside).map((l) => ({
        ...laneCand(l),
        apex: inside,
        outAt: 500,
      })),
    ];
    let best = laneCand(inside);
    let bestT = cost(best);
    for (const start of starts) {
      let cur = start;
      let curT = cost(cur);
      for (let pass = 0; pass < 3; pass++) {
        let improved = false;
        for (const key of KEYS) {
          for (const v of OPTS[key]) {
            if (v === cur[key]) continue;
            const cand: Cand = { ...cur, [key]: v };
            const t = cost(cand);
            if (t < curT) {
              cur = cand;
              curT = t;
              improved = true;
            }
          }
        }
        if (!improved) break;
      }
      if (curT < bestT) {
        best = cur;
        bestT = curT;
      }
    }
    lines = lines.map((l, i) => (i === k ? toLine(c, best) : l));
  }
  return { lines, guides: guidesOf(tr, lines) };
};

/** The line shows only where it's needed: this far before the first lane change, lift or brake… */
const LEAD_IN = 10 * S_PER_M;
/** …and this far after the last one. */
const LEAD_OUT = 8 * S_PER_M;
/** Lane changes for a corner count from this far before its braking (or turn-in). */
const LOOK_BACK = 40 * S_PER_M;

/** Lap 2 of a solo run on the lines, cut into a short stretch of road around each corner. */
const guidesOf = (track: Track, lines: CornerLine[]): LineGuide[] => {
  const cs = corners(track);
  const lap = track.lapLen;
  const r = createRace(track, [], undefined, lines[0]?.entry ?? 1);
  const d = driverFor(track, lines);
  const trace: { s: number; x: number; pedal: Pedal }[] = [];
  let vPrev = 0;
  while (r.me.s < 2 * lap + 200 * S_PER_M && r.me.finishTick < 0) {
    step(r, d(r));
    const pedal: Pedal = r.me.brake
      ? 'brake'
      : r.me.v <= vPrev && r.me.v < VMAX
        ? 'lift'
        : 'gas';
    vPrev = r.me.v;
    if (r.me.s >= lap - 300 * S_PER_M)
      trace.push({ s: r.me.s - lap, x: lateral(r.me), pedal });
  }
  return cs.map((c, k) => {
    const prev = cs[(k + cs.length - 1) % cs.length];
    const prevEnd = prev ? prev.start + prev.len - (k === 0 ? lap : 0) : 0;
    const next = cs[k + 1];
    const exit = c.start + c.len;
    let brakeFrom = -1;
    let brakeTill = -1;
    for (const p of trace) {
      if (p.s <= prevEnd || p.s >= exit || p.pedal !== 'brake') continue;
      if (brakeFrom < 0) brakeFrom = p.s;
      brakeTill = p.s;
    }
    // Where the line asks for something: a lane change, a lift or the brakes, from a little
    // before the braking (or turn-in) to the corner's exit. Plain gas in one lane needs no paint.
    const lo = Math.max(
      prevEnd,
      (brakeFrom >= 0 ? Math.min(brakeFrom, c.start) : c.start) - LOOK_BACK
    );
    let first = -1;
    let last = -1;
    trace.forEach((p, i) => {
      if (p.s < lo || p.s > exit) return;
      const moving = p.x !== (trace[i - 1]?.x ?? p.x);
      if (moving || p.pedal !== 'gas') {
        if (first < 0) first = p.s;
        last = p.s;
      }
    });
    const from = Math.max(prevEnd, first - LEAD_IN);
    const to = Math.min(next ? next.start : last + LEAD_OUT, last + LEAD_OUT);
    const path =
      first < 0
        ? []
        : trace.filter((p, i) => i % 3 === 0 && p.s >= from && p.s <= to);
    return { corner: k, path, brakeFrom, brakeTill };
  });
};

const cache = new Map<string, RacingLines>();
/**
 * Seeds the cache with lines found elsewhere (the server finds them once a day and sends them
 * with the day, so a phone doesn't spend seconds on the search at load).
 */
export const primeLines = (seed: string, lines: RacingLines): void => {
  cache.set(seed, lines);
};
/** The day's racing lines (found once per circuit). */
export const racingLines = (track: Track): RacingLines => {
  const known = cache.get(track.seed);
  if (known) return known;
  const found = findLines(track);
  cache.set(track.seed, found);
  return found;
};

/**
 * The speed to brake to for corner c (the lap's corner `ci`) from `lane`: the racing line's when
 * you're in its entry lane, otherwise your lane's grip.
 */
export const brakeTarget = (
  track: Track,
  c: Corner,
  ci: number,
  lane: number
): number => {
  const l = racingLines(track).lines[ci];
  return l && l.entry === lane ? l.brakeTo : (c.safe[lane] ?? VMAX);
};
