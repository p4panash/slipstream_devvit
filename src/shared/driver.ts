import {
  BRAKE,
  CAR_LEN,
  LANES,
  LAPS,
  MAX_LANES,
  S_PER_M,
  SLIDE_TOLERANCE,
  VMAX,
  accelAt,
} from './physics';
import { occupies } from './recording';
import type { InputKey } from './recording';
import { makeRng } from './rng';
import type { Driver, Race } from './sim';
import { alongside } from './sim';
import type { Track } from './track';
import { closesAhead, corners, hazardOn, nextCorner } from './track';

/**
 * A racing line through one corner: in from lane `entry`, swiping toward `apex` from `inAt` and
 * back out toward `exit` from `outAt` (both ‰ of the corner; negative is before turn-in), one swipe
 * every `gap` ticks, braking first to `brakeTo` (mm/s).
 */
export type CornerLine = {
  entry: number;
  apex: number;
  exit: number;
  inAt: number;
  outAt: number;
  gap: number;
  brakeTo: number;
};

/** How a bot drives. All distances in metres, all percentages 0–100. */
export type Skill = {
  /** Aim this % under the corner's safe speed. */
  margin: number;
  /** Extra braking distance (negative = brakes late and may slide). */
  early: number;
  /** ± random braking distance per corner. */
  noise: number;
  /** Lane for each of the race's corners (3 per lap × 3 laps). */
  plan: number[];
  /** A racing line for each of the race's corners (like `plan`); null or missing: it holds its planned lane. */
  lines: (CornerLine | null)[];
  /** Chance to see a hazard and change lane. */
  hazardSeeing: number;
  /** Pulls out of a held position after this many ticks; 0 = never. */
  patience: number;
  /** Pulls out to fire the slingshot at this meter level; 0 = never. */
  slingAt: number;
  /** How far before a corner the bot moves to its planned lane. */
  decideM: number;
  /**
   * When to drop a trap it carries: 'corner' waits for the run-in to the next corner, where the
   * drivers behind line up in the bot's lane; 'soon' drops it about a second after the pickup.
   */
  dropAt: 'corner' | 'soon';
  /** % of corners where it drives its racing line at all (otherwise it holds its planned lane). */
  lineFaith: number;
  /** How loosely it drives the line: ± ‰ of the corner on its swipe timing, and the % chance it stops a lane short of the apex or the exit. */
  lineSlop: number;
};

/** The same lane at every corner of the race. */
export const constPlan = (track: Track, lane: number): number[] =>
  Array.from({ length: corners(track).length * LAPS }, () => lane);

/** One entry per corner of the lap, repeated for every lap. */
export const perRace = <T>(lap: readonly T[], none: T): T[] =>
  Array.from(
    { length: lap.length * LAPS },
    (_, i) => lap[i % lap.length] ?? none
  );

/** A per-lap plan (one lane per corner of the lap) repeated for every lap. */
export const lapPlan = (lanes: readonly number[]): number[] =>
  perRace(lanes, 1);

/** The inside lane of each corner of the lap. */
export const insidePlan = (track: Track): number[] =>
  lapPlan(corners(track).map((c) => (c.dir === 'R' ? LANES - 1 : 0)));

export const makeDriver = (
  track: Track,
  skill: Skill,
  seed: string
): Driver => {
  let cooldown = 0;
  let held = 0;
  /** Corner index we have already braked for (one press per corner, like a person). */
  let brakedFor = -1;
  let pickedAt = -1;
  const brakeNoise = new Map<number, number>();
  const hazardSeen = new Map<number, boolean>();
  /** This driver's own take on each corner's line (decided once per corner, from its seed). */
  const ownLines = new Map<number, CornerLine | null>();
  const ownLine = (ci: number): CornerLine | null => {
    const known = ownLines.get(ci);
    if (known !== undefined) return known;
    const base = skill.lines[ci] ?? null;
    let mine: CornerLine | null = base;
    if (base && (skill.lineFaith < 100 || skill.lineSlop > 0)) {
      const rng = makeRng(`${seed}:line:${ci}`);
      if (rng.int(100) >= skill.lineFaith) mine = null;
      else {
        const jit = (): number =>
          skill.lineSlop === 0
            ? 0
            : rng.int(2 * skill.lineSlop + 1) - skill.lineSlop;
        /** A lane short of `to`, coming from `from`, now and then. */
        const short = (from: number, to: number): number =>
          to !== from && rng.int(100) < skill.lineSlop / 3
            ? to - Math.sign(to - from)
            : to;
        const apex = short(base.entry, base.apex);
        mine = {
          ...base,
          apex,
          exit: short(apex, base.exit),
          inAt: base.inAt + jit(),
          outAt: base.outAt + jit(),
        };
      }
    }
    ownLines.set(ci, mine);
    return mine;
  };
  const noiseFor = (ci: number): number => {
    const known = brakeNoise.get(ci);
    if (known !== undefined) return known;
    const rng = makeRng(`${seed}:corner:${ci}`);
    const n =
      skill.noise === 0
        ? 0
        : Math.floor(((rng.int(2001) - 1000) * skill.noise * S_PER_M) / 1000);
    brakeNoise.set(ci, n);
    return n;
  };
  const sees = (key: number): boolean => {
    const known = hazardSeen.get(key);
    if (known !== undefined) return known;
    const ok = makeRng(`${seed}:hazard:${key}`).int(100) < skill.hazardSeeing;
    hazardSeen.set(key, ok);
    return ok;
  };

  /** A person looks before swiping: only try when the next lane over is free and clear of hazards. */
  const tryMove = (r: Race, toward: number, keys: InputKey[]): void => {
    const me = r.me;
    if (toward === me.lane) return;
    const dir = toward < me.lane ? -1 : 1;
    if (closesAhead(track, me.s + CAR_LEN, me.lane + dir, 40 * S_PER_M) >= 0) {
      cooldown = r.tick + 10;
      return;
    }
    if (
      alongside(r, me.lane + dir) >= 0 ||
      hazardAhead(r, me.lane + dir) >= 0
    ) {
      cooldown = r.tick + 10;
      return;
    }
    keys.push(dir < 0 ? 'L' : 'R');
    // Further than one lane: the same swipe carries on (one input).
    for (let k = 1; k < Math.abs(toward - me.lane); k++)
      keys.push(dir < 0 ? 'l' : 'r');
    cooldown = r.tick + 20;
  };

  /**
   * Index of a hazard or dropped trap or oil within 40 m ahead in `lane` that this bot notices, or
   * -1; a lane that ends within 60 m counts too (everyone sees the cones).
   */
  const hazardAhead = (r: Race, lane: number): number => {
    if (closesAhead(track, r.me.s, lane, 60 * S_PER_M) >= 0) return 999;
    for (let ti = 0; ti < r.drops.length; ti++) {
      const t = r.drops[ti];
      if (!t || t.hit || t.lane !== lane) continue;
      const d = t.s - r.me.s;
      if (d > 0 && d < 40 * S_PER_M && sees(1000 + ti)) return 100 + ti;
    }
    for (let hi = 0; hi < track.hazards.length; hi++) {
      const h = track.hazards[hi];
      const lap = Math.floor(r.me.s / track.lapLen);
      if (!h || h.lane !== lane || !hazardOn(h, lap)) continue;
      const d = lap * track.lapLen + h.at - r.me.s;
      if (d > 0 && d < 40 * S_PER_M && sees(lap * 10 + hi)) return hi;
    }
    return -1;
  };

  const freeLane = (r: Race, prefer: number): number => {
    const me = r.me;
    const opts = [me.lane - 1, me.lane + 1].filter(
      (l) =>
        l >= 0 &&
        l < MAX_LANES &&
        alongside(r, l) < 0 &&
        closesAhead(track, me.s + CAR_LEN, l, 40 * S_PER_M) < 0
    );
    opts.sort(
      (a, b) =>
        Math.abs(a - prefer) - Math.abs(b - prefer) ||
        clearAhead(r, b) - clearAhead(r, a)
    );
    return opts[0] ?? -1;
  };

  return (r) => {
    const me = r.me;
    const keys: InputKey[] = [];
    if (me.finishTick >= 0) return keys;
    held = me.blockedBy >= 0 ? held + 1 : 0;
    const nc = nextCorner(track, me.s);
    const inCorner = me.s >= nc.at;
    const line = ownLine(nc.index);
    const planned = line ? line.entry : (skill.plan[nc.index] ?? 1);
    const dist = nc.at - me.s;
    const near = !inCorner && dist < skill.decideM * S_PER_M;
    const laneNow = me.lc >= 0 ? me.to : me.lane;
    let aim = near ? planned : laneNow;
    /** On a line: swipe toward its apex, then its exit, at the line's own pace. */
    let onLine = false;
    if (line) {
      const pr = Math.floor(((me.s - nc.at) * 1000) / nc.corner.len);
      if (pr >= line.outAt) aim = line.exit;
      else if (pr >= line.inAt) aim = line.apex;
      onLine = pr >= Math.min(line.inAt, 0);
    }

    // Brake once for the corner: press at the braking point, release so that the car
    // re-accelerates to the planned lane's target speed exactly at the turn-in.
    // Kept out of the line's entry lane (traffic), it brakes for the lane it's in instead.
    const lineOn =
      line !== null &&
      (laneNow === line.entry ||
        Math.floor(((me.s - nc.at) * 1000) / nc.corner.len) >= line.inAt);
    const safeHere =
      line && lineOn
        ? line.brakeTo
        : (nc.corner.safe[line ? laneNow : near ? planned : laneNow] ?? 10_000);
    const vt = Math.floor((safeHere * (100 - skill.margin)) / 100);
    let wantBrake = me.brake;
    if (!inCorner) {
      const a = accelAt(vt, VMAX);
      const arrive = me.v * me.v + 2 * a * dist;
      if (me.brake) {
        if (arrive <= vt * vt || me.v <= vt) wantBrake = false;
      } else if (brakedFor !== nc.index) {
        const need =
          Math.floor((me.v * me.v - vt * vt) / (2 * BRAKE)) + me.v * 2;
        if (
          me.v > vt &&
          arrive > vt * vt &&
          dist <= need + skill.early * S_PER_M + noiseFor(nc.index)
        ) {
          wantBrake = true;
          brakedFor = nc.index;
        }
      } else if (
        me.v * 100 > safeHere * SLIDE_TOLERANCE &&
        dist < 25 * S_PER_M
      ) {
        // About to arrive too hot after all (the throttle holds the safe speed, so only if above it): one more dab.
        wantBrake = true;
      }
    } else wantBrake = false;
    if (wantBrake && !me.brake) keys.push('B');
    if (!wantBrake && me.brake) keys.push('b');

    // An item from a box: a Ghost when held up behind a car; a trap or oil dropped as before.
    if (me.item === 'ghost') {
      if (me.blockedBy >= 0) keys.push('T');
    } else if (me.item !== null) {
      if (pickedAt < 0) pickedAt = r.tick;
      const drop =
        skill.dropAt === 'soon'
          ? r.tick - pickedAt >= 60
          : !inCorner && dist < 35 * S_PER_M;
      if (drop) {
        keys.push('T');
        pickedAt = -1;
      }
    }

    // Lane changes.
    if (me.lc < 0 && r.tick >= cooldown) {
      // A hazard ahead in our lane.
      if (hazardAhead(r, me.lane) >= 0) {
        const l = freeLane(r, aim === me.lane ? 1 : aim);
        if (l >= 0 && hazardAhead(r, l) < 0) {
          tryMove(r, l, keys);
          return keys;
        }
      }
      if (aim !== me.lane) {
        tryMove(r, aim, keys);
        if (onLine && line && keys.length > 0)
          cooldown = r.tick + Math.max(line.gap, 20);
        return keys;
      }
      // Traffic: held too long, or a full slingshot.
      const heldLong = skill.patience > 0 && held >= skill.patience;
      const sling =
        skill.slingAt > 0 && me.draftOf >= 0 && me.meter >= skill.slingAt;
      const roomBeforeCorner = inCorner || dist > 45 * S_PER_M;
      if ((heldLong || sling) && (roomBeforeCorner || heldLong)) {
        const l = freeLane(r, inCorner ? me.lane : planned);
        if (l >= 0 && clearAhead(r, l) > 2 * CAR_LEN) tryMove(r, l, keys);
      }
    }
    return keys;
  };
};

/** Free distance ahead in a lane, in S units (capped at 60 m). */
const clearAhead = (r: Race, lane: number): number => {
  let best = 60 * S_PER_M;
  for (const p of r.pos) {
    if (p.done || !occupies(p.x, lane)) continue;
    const d = p.s - CAR_LEN - r.me.s;
    if (d > -CAR_LEN && d < best) best = d;
  }
  return best;
};

// Skill ladder. The plan is filled in per track (see pool.ts).
export type SkillTier = 'rookie' | 'club' | 'quick' | 'expert';

export const tierSkill = (
  tier: SkillTier,
  plan: number[],
  lines: (CornerLine | null)[] = []
): Skill => {
  switch (tier) {
    case 'rookie':
      return {
        margin: 14,
        early: 10,
        noise: 8,
        plan,
        lines,
        hazardSeeing: 25,
        lineFaith: 45,
        lineSlop: 150,
        patience: 0,
        slingAt: 0,
        decideM: 50,
        dropAt: 'soon',
      };
    case 'club':
      return {
        margin: 7,
        early: 4,
        noise: 5,
        plan,
        lines,
        hazardSeeing: 55,
        lineFaith: 65,
        lineSlop: 110,
        patience: 90,
        slingAt: 0,
        decideM: 60,
        dropAt: 'soon',
      };
    case 'quick':
      return {
        margin: 3,
        early: 1,
        noise: 3,
        plan,
        lines,
        hazardSeeing: 80,
        lineFaith: 80,
        lineSlop: 70,
        patience: 40,
        slingAt: 800,
        decideM: 70,
        dropAt: 'corner',
      };
    case 'expert':
      return {
        margin: 0,
        early: 0,
        noise: 0,
        plan,
        lines,
        hazardSeeing: 100,
        lineFaith: 90,
        lineSlop: 40,
        patience: 15,
        slingAt: 600,
        decideM: 80,
        dropAt: 'corner',
      };
  }
};
