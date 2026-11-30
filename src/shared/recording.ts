import { CAR_LEN, MERGE_TICKS, OCCUPY, SAMPLE_EVERY, TICK_HZ } from './physics';

/**
 * A player input. L/R = swipe, l/r = the same swipe carried on one lane further (not a new input),
 * B = brake pressed, b = brake released, T = drop the trap you carry.
 */
export type InputKey = 'L' | 'R' | 'l' | 'r' | 'B' | 'b' | 'T';
export type Input = { t: number; k: InputKey };

/** Cosmetic engine events kept with a run so a replay can draw them without re-simulating. */
export type FxKind =
  | 'slide'
  | 'verge'
  | 'bump'
  | 'oil'
  | 'cone'
  | 'sling'
  | 'refused'
  | 'crate'
  | 'drop'
  | 'trap';
export type Fx = { t: number; k: FxKind };

export type Recording = {
  id: string;
  name: string;
  /** House drivers are labelled bots; pool runs stand in for real players. */
  house: boolean;
  /** The day's seed the run was driven on. */
  seed: string;
  inputs: Input[];
  fx: Fx[];
  /** Track position (S units) every SAMPLE_EVERY ticks from tick 0; the last sample is the finish. */
  s: number[];
  /** Lateral position (lane × 100) at the same ticks. */
  x: number[];
  /** Tick of the last sample (the finish, clamped to the race length). */
  finishTick: number;
  /** Finish time in milliseconds (sub-tick, integer). */
  timeMs: number;
  /** Ids of the recorded runs that were in this run's field (needed to replay it). */
  field: string[];
  /** Traps this run dropped, in its own coordinates (the race places them with its grid shift). */
  traps: DroppedTrap[];
  /** Ids of the field's traps this run hit (each is then spent for every later driver). */
  hits: string[];
  /** Ids of the field's traps that were already spent when this run started (needed to replay it). */
  spent: string[];
};

/** A trap on the road: dropped at tick `t`, at position `s` (S units), in `lane`. */
export type DroppedTrap = { t: number; s: number; lane: number };

/** A trap's id: the run that dropped it and its number in that run. */
export const trapId = (recId: string, n: number): string => `${recId}#${n}`;

export type Pos = {
  s: number;
  x: number;
  /** S units per tick, from the samples. */ ds: number;
  done: boolean;
};

/** Sample index and remainder for a tick. */
const sampleAt = (rec: Recording, tick: number): Pos => {
  const n = rec.s.length;
  const last = n - 1;
  if (tick <= 0)
    return { s: rec.s[0] ?? 0, x: rec.x[0] ?? 100, ds: 0, done: false };
  if (tick >= rec.finishTick) {
    // After the finish the car drives on at its finishing speed, no longer solid.
    const sl = rec.s[last] ?? 0;
    const sp = rec.s[last - 1] ?? sl;
    const tp = (last - 1) * SAMPLE_EVERY;
    const ds =
      rec.finishTick > tp ? Math.floor((sl - sp) / (rec.finishTick - tp)) : 0;
    return {
      s: sl + ds * (tick - rec.finishTick),
      x: rec.x[last] ?? 100,
      ds,
      done: true,
    };
  }
  const i = Math.floor(tick / SAMPLE_EVERY);
  const t0 = i * SAMPLE_EVERY;
  const t1 = Math.min((i + 1) * SAMPLE_EVERY, rec.finishTick);
  const s0 = rec.s[i] ?? 0;
  const s1 = rec.s[Math.min(i + 1, last)] ?? s0;
  const x0 = rec.x[i] ?? 100;
  const x1 = rec.x[Math.min(i + 1, last)] ?? x0;
  const span = Math.max(1, t1 - t0);
  const k = tick - t0;
  return {
    s: s0 + Math.floor(((s1 - s0) * k) / span),
    x: x0 + Math.trunc(((x1 - x0) * k) / span),
    ds: Math.floor((s1 - s0) / span),
    done: false,
  };
};

/**
 * A recorded car placed in a race: shifted by `offset` and held back by `delay` ticks (both 0 now
 * that everyone starts on the line). It starts at lateral `fromX` (your start lane) and eases into
 * its own recorded line over MERGE_TICKS.
 */
export type Placed = {
  rec: Recording;
  offset: number;
  delay: number;
  fromX: number;
};

export const placedPos = (p: Placed, tick: number): Pos => {
  const t = tick - p.delay;
  const q = sampleAt(p.rec, t);
  const x =
    t >= MERGE_TICKS
      ? q.x
      : p.fromX + Math.trunc(((q.x - p.fromX) * Math.max(0, t)) / MERGE_TICKS);
  return { ...q, s: q.s + p.offset, x };
};

export const playback = sampleAt;

/** Lanes a lateral position occupies (one, or two while changing lane). */
export const occupies = (x: number, lane: number): boolean =>
  Math.abs(x - lane * 100) < OCCUPY;

/** Time in ms from a finish tick and the sub-tick fraction num/den. */
export const timeMs = (tick: number, num: number, den: number): number =>
  Math.floor(((tick * den + num) * 1000) / (TICK_HZ * Math.max(1, den)));

/** The recorded run's finish time as played back: the first tick its played-back s reaches `raceLen`. */
export const playedFinishTick = (rec: Recording, raceLen: number): number => {
  for (let t = 0; t <= rec.finishTick; t++)
    if (sampleAt(rec, t).s >= raceLen) return t;
  return -1;
};

export const formatTime = (ms: number): string => {
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const c = Math.floor((ms % 1000) / 10);
  return `${m}:${String(s).padStart(2, '0')}.${String(c).padStart(2, '0')}`;
};

export const formatGap = (ms: number): string =>
  `${ms >= 0 ? '+' : '−'}${(Math.abs(ms) / 1000).toFixed(2)} s`;

export { CAR_LEN };
