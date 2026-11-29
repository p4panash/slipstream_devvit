import { BRAKE, CAR_LEN, LANES, S_PER_M } from './physics';
import { occupies } from './recording';
import type { InputKey } from './recording';
import { makeRng } from './rng';
import type { Driver, Race } from './sim';
import { alongside } from './sim';
import type { Track } from './track';
import { corners, nextCorner } from './track';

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
  /** Chance to see a hazard and change lane. */
  hazardSeeing: number;
  /** Pulls out of a held position after this many ticks; 0 = never. */
  patience: number;
  /** Pulls out to fire the slingshot at this meter level; 0 = never. */
  slingAt: number;
  /** How far before a corner the bot moves to its planned lane. */
  decideM: number;
};

export const CORNERS_PER_RACE = 9;

export const constPlan = (lane: number): number[] => Array.from({ length: CORNERS_PER_RACE }, () => lane);

/** A per-lap plan (one lane per corner of the lap) repeated for every lap. */
export const lapPlan = (lanes: readonly number[]): number[] =>
  Array.from({ length: CORNERS_PER_RACE }, (_, i) => lanes[i % lanes.length] ?? 1);

/** The inside lane of each corner of the lap. */
export const insidePlan = (track: Track): number[] => lapPlan(corners(track).map((c) => (c.dir === 'R' ? LANES - 1 : 0)));

export const makeDriver = (track: Track, skill: Skill, seed: string): Driver => {
  let cooldown = 0;
  let held = 0;
  const brakeNoise = new Map<number, number>();
  const hazardSeen = new Map<number, boolean>();
  const noiseFor = (ci: number): number => {
    const known = brakeNoise.get(ci);
    if (known !== undefined) return known;
    const rng = makeRng(`${seed}:corner:${ci}`);
    const n = skill.noise === 0 ? 0 : Math.floor((rng.int(2001) - 1000) * skill.noise * S_PER_M / 1000);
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

  const tryMove = (r: Race, toward: number, keys: InputKey[]): void => {
    const me = r.me;
    if (toward === me.lane) return;
    const dir = toward < me.lane ? -1 : 1;
    keys.push(dir < 0 ? 'L' : 'R');
    cooldown = r.tick + 20;
  };

  const freeLane = (r: Race, prefer: number): number => {
    const me = r.me;
    const opts = [me.lane - 1, me.lane + 1].filter((l) => l >= 0 && l < LANES && alongside(r, l) < 0);
    opts.sort((a, b) => Math.abs(a - prefer) - Math.abs(b - prefer) || clearAhead(r, b) - clearAhead(r, a));
    return opts[0] ?? -1;
  };

  return (r) => {
    const me = r.me;
    const keys: InputKey[] = [];
    if (me.finishTick >= 0) return keys;
    held = me.blockedBy >= 0 ? held + 1 : 0;
    const nc = nextCorner(track, me.s);
    const inCorner = me.s >= nc.at;
    const planned = skill.plan[nc.index] ?? 1;
    const dist = nc.at - me.s;
    const near = !inCorner && dist < skill.decideM * S_PER_M;
    const laneNow = me.lc >= 0 ? me.to : me.lane;
    const aim = near ? planned : laneNow;

    // Brake for the corner, aiming at the planned lane's safe speed.
    const vt = Math.floor(((nc.corner.safe[near ? planned : laneNow] ?? 10_000) * (100 - skill.margin)) / 100);
    let wantBrake = false;
    if (!inCorner && me.v > vt) {
      const need = Math.floor((me.v * me.v - vt * vt) / (2 * BRAKE)) + me.v * 2;
      wantBrake = dist <= need + skill.early * S_PER_M + noiseFor(nc.index);
    }
    if (wantBrake && !me.brake) keys.push('B');
    if (!wantBrake && me.brake) keys.push('b');

    // Lane changes.
    if (me.lc < 0 && r.tick >= cooldown) {
      // A hazard ahead in our lane.
      for (let hi = 0; hi < track.hazards.length; hi++) {
        const h = track.hazards[hi];
        if (!h || h.lane !== me.lane) continue;
        const lap = Math.floor(me.s / track.lapLen);
        const at = lap * track.lapLen + h.at;
        const d = at - me.s;
        if (d > 0 && d < 40 * S_PER_M && sees(lap * 10 + hi)) {
          const l = freeLane(r, aim === me.lane ? 1 : aim);
          if (l >= 0) {
            tryMove(r, l, keys);
            return keys;
          }
        }
      }
      if (aim !== me.lane) {
        tryMove(r, aim, keys);
        return keys;
      }
      // Traffic: held too long, or a full slingshot.
      const heldLong = skill.patience > 0 && held >= skill.patience;
      const sling = skill.slingAt > 0 && me.draftOf >= 0 && me.meter >= skill.slingAt;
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

export const tierSkill = (tier: SkillTier, plan: number[]): Skill => {
  switch (tier) {
    case 'rookie':
      return { margin: 14, early: 10, noise: 8, plan, hazardSeeing: 25, patience: 0, slingAt: 0, decideM: 50 };
    case 'club':
      return { margin: 7, early: 4, noise: 5, plan, hazardSeeing: 55, patience: 90, slingAt: 0, decideM: 60 };
    case 'quick':
      return { margin: 3, early: 1, noise: 3, plan, hazardSeeing: 80, patience: 40, slingAt: 800, decideM: 70 };
    case 'expert':
      return { margin: 0, early: 0, noise: 0, plan, hazardSeeing: 100, patience: 15, slingAt: 600, decideM: 80 };
  }
};
