import {
  ALONGSIDE_MARGIN,
  BRAKE,
  BUMP_AT,
  BUMP_KEEP,
  CAR_LEN,
  COAST_DRAG,
  CONE_KEEP,
  CONTACT_KEEP,
  CONTACT_LAG,
  CONTACT_LURCH,
  DRAFT_ACCEL,
  DRAFT_FROM_TICK,
  DRAFT_RANGE,
  START_BACK,
  DRAFT_V,
  EXIT_GAIN,
  GHOST_MAX_TICKS,
  GHOST_TICKS,
  ITEM_NEAR,
  ITEM_ODDS,
  LANE_CHANGE_TICKS,
  LANES,
  LAPS,
  MAX_LANES,
  METER_CHARGE,
  METER_DECAY,
  METER_MAX,
  OIL_KEEP,
  OIL_LOCK_TICKS,
  OIL_SLIP_TICKS,
  RAMMED_PUSH_V,
  REAR_HIT,
  REAR_PUSH,
  S_PER_M,
  S_PER_MM,
  RIVAL_CONE_LAG,
  RIVAL_CUT_TICKS,
  RIVAL_DROP_BEHIND,
  RIVAL_DROP_MIN,
  RIVAL_DROP_SPAN,
  RIVAL_GAP,
  RIVAL_GHOST_WAIT,
  RIVAL_HAZARD_LOOK,
  RIVAL_OIL_LAG,
  RIVAL_PASS_AFTER,
  RIVAL_TRAP_LAG,
  SAMPLE_EVERY,
  SCRUB_DIV,
  SCRUB_MAX,
  SETTLE,
  SKID_TICKS,
  SNOW_SLIP_TICKS,
  SLIDE_TOLERANCE,
  SLING_ACCEL,
  SLING_MIN,
  SLING_TICKS,
  SLING_V,
  TICK_HZ,
  TRAP_BACK,
  TRAP_KEEP,
  TRAP_SLIP_TICKS,
  V_MIN,
  VERGE_AT,
  VERGE_DRAG,
  VERGE_MAX,
  VMAX,
  WIDE_DIV,
  WIDE_MAX,
  accelAt,
} from './physics';
import type {
  Fx,
  FxKind,
  Input,
  InputKey,
  Placed,
  Pos,
  Recording,
} from './recording';
import { occupies, playback, timeMs } from './recording';
import { makeRng } from './rng';
import type { Corner, Track } from './track';
import {
  CORNER_SPECS,
  closesAhead,
  hazardOn,
  insideLane,
  laneOpen,
  linked,
  lapPos,
  mergeLane,
  segmentAt,
  segmentIndexAt,
} from './track';

export type Car = {
  s: number;
  v: number;
  lane: number;
  /** Target lane while changing; equals `lane` otherwise. */
  to: number;
  /** Ticks into the current lane change, or -1. */
  lc: number;
  /** Lanes still to cross in the same direction after this change (one swipe carried on). */
  more: number;
  /** The direction of the last lane change (where a carried-on swipe goes next). */
  moreDir: number;
  /** Lateral offset from the lane's middle (lane-hundredths) after running wide; fades in a lane change. */
  wide: number;
  brake: boolean;
  meter: number;
  boostT: number;
  boostV: number;
  slipT: number;
  skidT: number;
  /** How far the car ran wide this tick (lane-hundredths; 0 with grip). For drawing. */
  drift: number;
  /**
   * The line through the corner we're in: the race position where that corner starts (-1 before
   * the first one), how far toward the inside we were at turn-in, and the furthest in we got
   * before the apex (lane-hundredths toward the inside, 0 = the outer lane's middle).
   */
  lineAt: number;
  lineFrom: number;
  lineApex: number;
  /** Index of the field car holding us back this tick, or -1. */
  blockedBy: number;
  /** Index of the field car we are drafting, or -1. */
  draftOf: number;
  /** Field car index we last tried to pull alongside of and were refused (for the UI), or -1. */
  refusedT: number;
  /** The item you carry (from a box), or null. */
  item: ItemKind | null;
  /** Ticks of Ghost left (0: solid). */
  ghostT: number;
  /** Ticks the Ghost may still stretch to, so it never ends inside a car. */
  ghostMax: number;
  /** Sliding on oil: ticks before you can steer again. */
  lockT: number;
  finishTick: number;
  timeMs: number;
};

/** What a box gives: drive through cars for a moment, or something to drop behind you. */
export type ItemKind = 'ghost' | 'trap' | 'oil';
export const ITEM_KINDS: readonly ItemKind[] = ['ghost', 'trap', 'oil'];

/**
 * A rival: a recorded run made solid. It drives its recording's pace, minus `lag` (time lost being
 * held up, made back slowly), and moves toward its recording's lane with a real lane change, only
 * when the lane is clear. So it never drives through you or another car.
 */
export type Rival = {
  s: number;
  lane: number;
  /** Target lane while changing; equals `lane` otherwise. */
  to: number;
  /** Ticks into the current lane change, or -1. */
  lc: number;
  /** S units behind its recording (negative: pushed ahead of it by a hit from behind). */
  lag: number;
  /** Knocked back by contact: S units still to lose, a little each tick. */
  knock: number;
  /** Pushed forward by a hit from behind: S units still to gain, a little each tick. */
  push: number;
  /** Hit a hazard or item: S units still to lose, faster than a knock (it spun or slid). */
  slow: number;
  /** Ticks held up behind a car in a row. */
  heldT: number;
  ds: number;
  /** The item it carries (from a box in this race), and the tick it means to use it. */
  item: ItemKind | null;
  useAt: number;
  /** Ticks of Ghost left, and the most it may stretch to (as for you). */
  ghostT: number;
  ghostMax: number;
  /** Ticks left of a spin or slide from a hit (for drawing). */
  spinT: number;
  finishTick: number;
  timeMs: number;
};

export type RaceOpts = { drafting: boolean; blocking: boolean };
export const DEFAULT_OPTS: RaceOpts = { drafting: true, blocking: true };

export type LogKind =
  | 'draft' // started drafting car
  | 'pass' // we passed car
  | 'passedBy'
  | 'blocked' // started being held by car
  | 'sling'
  | 'slide'
  | 'verge'
  | 'bump'
  | 'oil'
  | 'cone'
  | 'refused'
  | 'contact' // we hit car (swiped into it alongside, or ran into it from behind)
  | 'rammed' // car ran into us from behind
  | 'lap'
  | 'crate' // picked up an item (`what`)
  | 'drop' // dropped our trap or oil (`what`)
  | 'ghost' // went Ghost
  | 'trap' // hit a trap dropped by field car `car` (-1: none)
  | 'rvHit' // field car `car` hit a hazard or item (`what`: cone, oil or trap)
  | 'spun' // field car `car` hit our trap or oil (`what`)
  | 'rvDrop' // field car `car` dropped its trap or oil (`what`)
  | 'rvGhost'; // field car `car` went Ghost
export type LogEvent = {
  t: number;
  k: LogKind;
  car: number;
  seg: number;
  lap: number;
  /** The item or hazard, for the events about one. */
  what?: ItemKind | 'cone';
};

/** A trap or oil dropped in this race: by you (`by` = -1) or field car `by`. Spent once hit. */
export type Drop = {
  kind: 'trap' | 'oil';
  by: number;
  s: number;
  lane: number;
  t: number;
  hit: boolean;
};

export type Race = {
  track: Track;
  field: Placed[];
  /**
   * The race's luck: what each box gives and when rivals use their items come from it (hashed with
   * the car, box and lap), so a race replays exactly from its inputs and luck.
   */
  luck: string;
  /** Traps and oil dropped in this race (by you and the field). */
  drops: Drop[];
  opts: RaceOpts;
  tick: number;
  me: Car;
  /** The field as solid cars. */
  rv: Rival[];
  /** Field positions at the current tick, and at the one before (for drawing between ticks). */
  pos: Pos[];
  prevPos: Pos[];
  /** Hysteresis: is car i ahead of us. */
  ahead: boolean[];

  log: LogEvent[];
  inputs: Input[];
  fx: Fx[];
  sS: number[];
  sX: number[];
  blockedTicks: number;
  draftTicks: number;
  blockedTicksBy: number[];
  draftTicksBy: number[];
  inputCount: number;
};

export const lateral = (c: {
  lane: number;
  to: number;
  lc: number;
  wide?: number;
}): number => {
  const w = c.wide ?? 0;
  if (c.lc < 0) return c.lane * 100 + w;
  return (
    c.lane * 100 +
    Math.trunc((w * (LANE_CHANGE_TICKS - c.lc)) / LANE_CHANGE_TICKS) +
    Math.trunc(((c.to - c.lane) * 100 * c.lc) / LANE_CHANGE_TICKS)
  );
};

const LANE_LIST = Array.from({ length: MAX_LANES }, (_, i) => i);
/** A lane about to close this close ahead isn't one to move into. */
const CLOSING_LOOK = 30 * S_PER_M;

const racing = (r: Race, p: Pos): boolean => !p.done && p.s < r.track.raceLen;

const laneOfX = (x: number): number =>
  Math.max(0, Math.min(MAX_LANES - 1, Math.floor((x + 50) / 100)));

/** Where a placed recording is at `tick`: its race position and the lane it drove. */
const recordedAt = (f: Placed, tick: number): { s: number; lane: number } => {
  const q = playback(f.rec, tick - f.delay);
  return { s: q.s + f.offset, lane: laneOfX(q.x) };
};

const newRival = (f: Placed): Rival => {
  const lane = laneOfX(f.fromX);
  return {
    s: recordedAt(f, 0).s,
    lane,
    to: lane,
    lc: -1,
    lag: 0,
    knock: 0,
    push: 0,
    slow: 0,
    heldT: 0,
    ds: 0,
    item: null,
    useAt: 0,
    ghostT: 0,
    ghostMax: 0,
    spinT: 0,
    finishTick: -1,
    timeMs: 0,
  };
};

const rivalPos = (raceLen: number, v: Rival): Pos => ({
  s: v.s,
  x: lateral(v),
  ds: v.ds,
  done: v.s >= raceLen,
});

/** Is the rival in (or moving into) `lane`? */
export const rivalIn = (v: Rival, lane: number): boolean =>
  v.lane === lane || (v.lc >= 0 && v.to === lane);

const carIn = (c: Car, lane: number): boolean =>
  c.lane === lane || (c.lc >= 0 && c.to === lane) || occupies(lateral(c), lane);

const hazardAhead = (
  track: Track,
  s: number,
  lane: number,
  from = -CAR_LEN,
  look = RIVAL_HAZARD_LOOK
): boolean => {
  for (const h of track.hazards)
    for (let lap = 0; lap < 3; lap++) {
      const d = lap * track.lapLen + h.at - s;
      if (!hazardOn(h, lap)) continue;
      if (h.lane === lane && d > from && d < look) return true;
    }
  return false;
};

/**
 * Can rival i move into `lane` now? Nobody (you or a rival) within RIVAL_GAP of it there, and a
 * faster car behind gets RIVAL_GAP plus RIVAL_CUT_TICKS of its closing speed: no cutting in.
 */
const laneClear = (
  r: Race,
  i: number,
  lane: number,
  meOn: boolean
): boolean => {
  const v = r.rv[i];
  if (!v || closesAhead(r.track, v.s, lane, CLOSING_LOOK) >= 0) return false;
  // A Ghost moves through anyone; anyone moves through a Ghost.
  if (v.ghostT > 0) return true;
  const room = (s: number, ds: number): boolean => {
    const d = s - v.s;
    if (d >= RIVAL_GAP) return true;
    if (d > -RIVAL_GAP) return false;
    return -d >= RIVAL_GAP + Math.max(0, ds - v.ds) * RIVAL_CUT_TICKS;
  };
  if (meOn && r.me.ghostT === 0 && carIn(r.me, lane) && !room(r.me.s, r.me.v))
    return false;
  for (let j = 0; j < r.rv.length; j++) {
    const o = r.rv[j];
    if (j === i || !o || o.s >= r.track.raceLen || o.ghostT > 0) continue;
    if (rivalIn(o, lane) && !room(o.s, o.ds)) return false;
  }
  return true;
};

/**
 * Is rival i in a slipstream (last tick's positions): on a straight, not changing lane, within
 * DRAFT_RANGE behind a car (you or a rival) in its lane, once the start window is over?
 */
const rivalDrafting = (
  r: Race,
  i: number,
  meS: number | null,
  prevS: readonly number[]
): boolean => {
  const v = r.rv[i];
  if (
    !v ||
    v.lc >= 0 ||
    v.ghostT > 0 ||
    r.tick < DRAFT_FROM_TICK ||
    !r.opts.drafting
  )
    return false;
  if (segmentAt(r.track, v.s).kind !== 'straight') return false;
  const tows = (s: number): boolean => {
    const gap = s - CAR_LEN - v.s;
    return gap >= 0 && gap <= DRAFT_RANGE;
  };
  if (
    meS !== null &&
    r.me.finishTick < 0 &&
    r.me.ghostT === 0 &&
    carIn(r.me, v.lane) &&
    tows(meS)
  )
    return true;
  for (let j = 0; j < r.rv.length; j++) {
    const o = r.rv[j];
    if (j === i || !o || o.ghostT > 0 || (prevS[j] ?? 0) >= r.track.raceLen)
      continue;
    if (rivalIn(o, v.lane) && tows(prevS[j] ?? 0)) return true;
  }
  return false;
};

/** A whole number in [0, n) from the race's luck and a key (the same key always gives the same). */
const luckInt = (r: Race, key: string, n: number): number =>
  makeRng(`${r.luck}:${key}`).int(n);

type Traffic = keyof typeof ITEM_ODDS;
type LaneState = { s: number; lane: number; to: number; lc: number };

/** The lanes a car is in, or in and moving into. */
const lanesOf = (c: LaneState): number[] =>
  c.lc >= 0 && c.to !== c.lane ? [c.lane, c.to] : [c.lane];

/** Car `self` (-1: you). */
const carOf = (r: Race, self: number): LaneState | undefined =>
  self === -1 ? r.me : r.rv[self];

/** The solid cars still racing other than `self` (-1: you); ghosts pass through, so they don't count. */
const solidOthers = (r: Race, self: number): LaneState[] => {
  const out: LaneState[] = [];
  if (self !== -1 && r.me.finishTick < 0 && r.me.ghostT === 0) out.push(r.me);
  r.rv.forEach((v, j) => {
    if (j !== self && v.s < r.track.raceLen && v.ghostT === 0) out.push(v);
  });
  return out;
};

/**
 * The traffic around car `self` (-1: you): a car close ahead in its lane or right beside it, a car
 * close behind it in its lane, both, or open road.
 */
const trafficOf = (r: Race, self: number): Traffic => {
  const me = carOf(r, self);
  if (!me) return 'open';
  const mine = lanesOf(me);
  let ahead = false;
  let behind = false;
  for (const o of solidOthers(r, self)) {
    const d = o.s - me.s;
    const ls = lanesOf(o);
    const same = ls.some((l) => mine.includes(l));
    const beside = ls.some((l) => mine.some((m) => Math.abs(m - l) === 1));
    if (same && d >= 0 && d <= ITEM_NEAR) ahead = true;
    else if (beside && Math.abs(d) < CAR_LEN) ahead = true;
    else if (same && d < 0 && d >= -ITEM_NEAR) behind = true;
  }
  if (ahead && behind) return 'both';
  return ahead ? 'ahead' : behind ? 'behind' : 'open';
};

/** What a box gives car `self` (-1: you): from the luck, with odds set by the traffic around it. */
export const pickItem = (r: Race, self: number, key: string): ItemKind => {
  const odds = ITEM_ODDS[trafficOf(r, self)];
  let roll = luckInt(r, `item:${self}:${key}`, odds[0] + odds[1] + odds[2]);
  for (let k = 0; k < ITEM_KINDS.length; k++) {
    roll -= odds[k] ?? 0;
    if (roll < 0) return ITEM_KINDS[k] ?? 'oil';
  }
  return 'oil';
};

/**
 * Is car `self` (-1: you) inside a solid car (within a car length, sharing a lane)? How far it has
 * to go to be clear: forward (> 0) when it's the one in front, back (< 0) when it's behind; 0 when
 * clear.
 */
const insideBy = (r: Race, self: number): number => {
  const me = carOf(r, self);
  if (!me) return 0;
  const mine = lanesOf(me);
  let need = 0;
  for (const o of solidOthers(r, self)) {
    const d = me.s - o.s;
    if (Math.abs(d) >= CAR_LEN || !lanesOf(o).some((l) => mine.includes(l)))
      continue;
    const n = d >= 0 ? CAR_LEN - d : -(CAR_LEN + d);
    if (Math.abs(n) > Math.abs(need)) need = n;
  }
  return need;
};

/**
 * A Ghost ticks down. It never ends inside a car: it stretches until clear, and once its time is
 * up a car still inside another drops back behind it (or, in front, edges clear ahead).
 */
const ghostTick = (r: Race, self: number): void => {
  const c = self === -1 ? r.me : r.rv[self];
  if (!c || c.ghostT <= 0) return;
  c.ghostT--;
  c.ghostMax--;
  if (c.ghostT > 0) return;
  const need = insideBy(r, self);
  // Clear: solid again (and a last resort, should it never come clear).
  if (need === 0 || c.ghostMax <= -GHOST_MAX_TICKS) return;
  c.ghostT = 1;
  if (c.ghostMax > 0) return;
  const v = self === -1 ? null : r.rv[self];
  if (!v) {
    if (need < 0) r.me.v = Math.max(V_MIN, r.me.v - BRAKE);
  } else if (c.ghostMax === 0) {
    if (need < 0) v.slow -= need;
    else v.push += need;
  }
};

/** Oil slides a car one lane toward the middle of the road, so never off it. */
const towardMiddle = (lane: number): number => (lane * 2 < LANES - 1 ? 1 : -1);

/** Where placed recording f was across the road (lateral) as it passed race position s. */
const recXAt = (f: Placed, s: number): number => {
  const ss = f.rec.s;
  const target = s - f.offset;
  let lo = 0;
  let hi = ss.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((ss[mid] ?? 0) < target) lo = mid + 1;
    else hi = mid;
  }
  return f.rec.x[lo] ?? -1000;
};

/**
 * Rival i hit a hazard or item off its recorded line: it drops back about what the hit costs you
 * (paid off over a second or two). Oil slides it a lane toward the middle if that's clear.
 */
const rvHit = (
  r: Race,
  i: number,
  what: 'cone' | 'oil' | 'trap',
  meOn: boolean
): void => {
  const v = r.rv[i];
  if (!v) return;
  v.slow +=
    what === 'cone'
      ? RIVAL_CONE_LAG
      : what === 'oil'
        ? RIVAL_OIL_LAG
        : RIVAL_TRAP_LAG;
  if (what !== 'cone')
    v.spinT = what === 'trap' ? TRAP_SLIP_TICKS : OIL_LOCK_TICKS;
  if (what === 'oil' && v.lc < 0) {
    const l = v.lane + towardMiddle(v.lane);
    if (laneOpen(r.track, v.s + CAR_LEN, l) && laneClear(r, i, l, meOn)) {
      v.to = l;
      v.lc = 0;
    }
  }
  log(r, 'rvHit', i, what);
};

/** Someone solid close behind rival i in its lane (it drops its trap or oil on them). */
const closeBehind = (r: Race, i: number): boolean => {
  const v = r.rv[i];
  if (!v) return false;
  return solidOthers(r, i).some((o) => {
    const d = v.s - o.s;
    return d > 0 && d <= RIVAL_DROP_BEHIND && lanesOf(o).includes(v.lane);
  });
};

/**
 * Rival i after it moved this tick: hazards and dropped items it drove over, a box it drove
 * through, and its item: trap or oil dropped after a random wait (at once with a car close
 * behind), a Ghost used when it's held up (or after a while anyway).
 */
const rivalRoad = (r: Race, i: number, sPrev: number, meOn: boolean): void => {
  const v = r.rv[i];
  const f = r.field[i];
  if (!v || !f) return;
  const track = r.track;
  const x = lateral(v);
  const crossed = (at: number): boolean => sPrev < at && v.s >= at;
  for (const h of track.hazards)
    for (let lap = 0; lap < LAPS; lap++) {
      const at = lap * track.lapLen + h.at;
      // A hazard its recording drove over is already in its pace.
      if (
        v.ghostT === 0 &&
        hazardOn(h, lap) &&
        crossed(at) &&
        occupies(x, h.lane) &&
        !occupies(recXAt(f, at), h.lane)
      )
        rvHit(r, i, h.kind, meOn);
    }
  for (const d of r.drops) {
    if (d.hit || d.by === i || !crossed(d.s) || !occupies(x, d.lane)) continue;
    // A Ghost drives over it and leaves it for the next car.
    if (v.ghostT > 0) continue;
    d.hit = true;
    rvHit(r, i, d.kind, meOn);
    if (d.by === -1) log(r, 'spun', i, d.kind);
  }
  track.crates.forEach((c, ci) => {
    for (let lap = 0; lap < LAPS; lap++) {
      const at = lap * track.lapLen + c.at;
      if (v.item !== null || !crossed(at)) continue;
      if (!c.lanes.some((l) => occupies(x, l))) continue;
      const item = pickItem(r, i, `${ci}:${lap}`);
      v.item = item;
      v.useAt =
        r.tick +
        (item === 'ghost'
          ? RIVAL_GHOST_WAIT
          : RIVAL_DROP_MIN +
            luckInt(r, `use:${i}:${ci}:${lap}`, RIVAL_DROP_SPAN + 1));
    }
  });
  const item = v.item;
  if (item === 'ghost') {
    if (v.heldT < RIVAL_PASS_AFTER && r.tick < v.useAt) return;
    v.item = null;
    v.ghostT = GHOST_TICKS;
    v.ghostMax = GHOST_MAX_TICKS;
    log(r, 'rvGhost', i, 'ghost');
  } else if (item !== null) {
    if (r.tick < v.useAt && !closeBehind(r, i)) return;
    v.item = null;
    r.drops.push({
      kind: item,
      by: i,
      s: v.s - TRAP_BACK,
      lane: v.lc >= 0 && v.lc * 2 >= LANE_CHANGE_TICKS ? v.to : v.lane,
      t: r.tick,
      hit: false,
    });
    log(r, 'rvDrop', i, item);
  }
};

/** A rival's lane: finish a change, or start one toward its recorded lane (or out to pass). */
const steerRival = (r: Race, i: number, want: number, meOn: boolean): void => {
  const v = r.rv[i];
  if (!v) return;
  if (v.lc >= 0) {
    v.lc++;
    if (v.lc >= LANE_CHANGE_TICKS) {
      v.lane = v.to;
      v.lc = -1;
    }
    return;
  }
  // Everyone keeps their grid lane until they have crossed the start line.
  if (v.s < 0) return;
  // A lane that's closed or about to close: merge out of it (toward the middle of the road).
  if (closesAhead(r.track, v.s, want, CLOSING_LOOK) >= 0)
    want =
      want === v.lane ? mergeLane(r.track, v.s + CLOSING_LOOK, v.lane) : v.lane;
  if (want !== v.lane) {
    const next = v.lane + Math.sign(want - v.lane);
    if (laneClear(r, i, next, meOn)) {
      v.to = next;
      v.lc = 0;
      return;
    }
  }
  if (v.heldT >= RIVAL_PASS_AFTER) {
    const sides = [v.lane - 1, v.lane + 1].sort(
      (a, b) => Math.abs(a - want) - Math.abs(b - want) || a - b
    );
    for (const l of sides)
      if (laneClear(r, i, l, meOn) && !hazardAhead(r.track, v.s, l)) {
        v.to = l;
        v.lc = 0;
        return;
      }
  }
};

/**
 * Move the field one tick, front to back, with you among them (`me` given while you race): each
 * car is held behind the car ahead in its lane. You keep the speed you had; a rival keeps its
 * recording's pace less its lag. Returns the field's new positions.
 */
const moveField = (r: Race, me: { sOld: number; x: number } | null): Pos[] => {
  const len = r.track.raceLen;
  const prevS = r.rv.map((v) => v.s);
  const order = r.rv.map((_, i) => i);
  if (me) order.push(-1);
  const sOf = (i: number): number =>
    i < 0 ? (me?.sOld ?? 0) : (prevS[i] ?? 0);
  order.sort((a, b) => sOf(b) - sOf(a) || a - b);
  const done: boolean[] = r.rv.map(() => false);
  let meDone = false;
  r.me.blockedBy = -1;
  for (const i of order) {
    if (i < 0) {
      if (me) holdMe(r, me.sOld, me.x, done, prevS);
      meDone = true;
      continue;
    }
    const v = r.rv[i];
    const f = r.field[i];
    if (!v || !f) continue;
    const sPrev = v.s;
    const rec = recordedAt(f, r.tick);
    // Time lost in traffic comes back only the way it does for anyone: in a slipstream.
    if (v.lag > 0 && rivalDrafting(r, i, me ? me.sOld : null, prevS))
      v.lag = Math.max(0, v.lag - DRAFT_V);
    // Knocked back by contact: it loses the distance over about half a second, never in one go.
    // Pushed by a hit from behind: it gains the distance the same way.
    // A hit from a hazard or item comes off faster: up to a third of its speed.
    const want = Math.max(0, rec.s - v.lag - sPrev);
    const step8 = Math.floor(want / 8);
    const pay = Math.min(v.knock, step8);
    const gain = Math.min(v.push, step8);
    const hurt = Math.min(v.slow, Math.floor(want / 3));
    v.knock -= pay;
    v.push -= gain;
    v.slow -= hurt;
    let s = Math.max(sPrev, rec.s - v.lag - pay - hurt + gain);
    let held = false;
    // A Ghost isn't held by anyone (and holds nobody up).
    if (sPrev < len && r.opts.blocking && v.ghostT === 0) {
      const inLane = (l: number): boolean => rivalIn(v, l);
      // You, ahead in its lane.
      if (
        me &&
        meDone &&
        r.me.ghostT === 0 &&
        r.me.s < len &&
        me.sOld - CAR_LEN - sPrev >= 0 &&
        LANE_LIST.some((l) => inLane(l) && carIn(r.me, l)) &&
        s > r.me.s - CAR_LEN
      ) {
        // It ran into you from behind: you're shoved forward, it's knocked back.
        if (
          s - sPrev - (r.me.s - me.sOld) > REAR_HIT &&
          !recent(r, 'rammed', i, 120)
        ) {
          r.me.v += RAMMED_PUSH_V;
          v.knock += CONTACT_LAG;
          log(r, 'rammed', i);
          fx(r, 'bump');
        }
        s = Math.max(sPrev, r.me.s - CAR_LEN);
        held = true;
      }
      // Rivals ahead in its lane (already moved this tick).
      for (let j = 0; j < r.rv.length; j++) {
        const o = r.rv[j];
        if (j === i || !o || !done[j] || o.ghostT > 0) continue;
        if ((prevS[j] ?? 0) >= len) continue;
        if ((prevS[j] ?? 0) - CAR_LEN - sPrev < 0) continue;
        if (!LANE_LIST.some((l) => inLane(l) && rivalIn(o, l))) continue;
        if (s > o.s - CAR_LEN) {
          s = Math.max(sPrev, o.s - CAR_LEN);
          held = true;
        }
      }
    }
    // Its lane ends here: it waits at the cones until it can merge.
    if (v.lc < 0 && sPrev < len) {
      const end = closesAhead(r.track, sPrev, v.lane, s - sPrev + 1);
      if (end >= 0 && s >= end) {
        s = Math.max(sPrev, end - 1);
        held = true;
      }
    }
    v.s = s;
    v.ds = s - sPrev;
    v.lag = rec.s - s;
    v.heldT = held ? v.heldT + 1 : 0;
    if (sPrev < len && s >= len && v.finishTick < 0) {
      v.finishTick = r.tick;
      v.timeMs = timeMs(r.tick - 1, len - sPrev, Math.max(1, s - sPrev));
    }
    if (sPrev < len) {
      rivalRoad(r, i, sPrev, me !== null);
      steerRival(r, i, rec.lane, me !== null);
    }
    ghostTick(r, i);
    if (v.spinT > 0) v.spinT--;
    done[i] = true;
  }
  return r.rv.map((v) => rivalPos(len, v));
};

/** Put every rival exactly on its recording at the current tick (for tests and set pieces). */
export const syncField = (r: Race): void => {
  r.rv = r.field.map((f) => {
    const at = recordedAt(f, r.tick);
    return { ...newRival(f), s: at.s, lane: at.lane, to: at.lane };
  });
  r.pos = r.rv.map((v) => rivalPos(r.track.raceLen, v));
  r.prevPos = r.pos;
};

/** You are held behind a rival ahead in your lane (one that was clear ahead of you last tick). */
const holdMe = (
  r: Race,
  sOld: number,
  x: number,
  done: readonly boolean[],
  prevS: readonly number[]
): void => {
  const me = r.me;
  if (!r.opts.blocking || me.ghostT > 0) return;
  let clampS = Number.MAX_SAFE_INTEGER;
  let clampI = -1;
  for (let i = 0; i < r.rv.length; i++) {
    const v = r.rv[i];
    if (!v || !done[i] || v.ghostT > 0) continue;
    if ((prevS[i] ?? 0) >= r.track.raceLen) continue;
    if ((prevS[i] ?? 0) - CAR_LEN - sOld < 0) continue;
    const shares = LANE_LIST.some((l) => occupies(x, l) && rivalIn(v, l));
    if (!shares) continue;
    if (me.s > v.s - CAR_LEN && v.s - CAR_LEN < clampS) {
      clampS = v.s - CAR_LEN;
      clampI = i;
    }
  }
  if (clampI < 0) return;
  const v = r.rv[clampI];
  me.s = Math.max(sOld, clampS);
  if (v) {
    const seg = segmentAt(r.track, me.s);
    const vEq =
      seg.kind === 'corner'
        ? Math.floor((v.ds * laneLenNow(seg, me)) / seg.len)
        : v.ds;
    // Closing fast: a hit, not a smooth slot-in. You bounce off it; it's pushed forward.
    // (Once per car every 2 s: the throttle is always on, so a car behind would keep ramming.)
    if (me.v - vEq > REAR_HIT && !recent(r, 'contact', clampI, 120)) {
      me.v = Math.floor((vEq * CONTACT_KEEP) / 100);
      v.push += REAR_PUSH;
      log(r, 'contact', clampI);
      fx(r, 'bump');
    }
    me.v = Math.max(0, Math.min(me.v, vEq));
  }
  me.blockedBy = clampI;
  r.blockedTicks++;
  r.blockedTicksBy[clampI] = (r.blockedTicksBy[clampI] ?? 0) + 1;
};

export const createRace = (
  track: Track,
  field: Placed[],
  opts: RaceOpts = DEFAULT_OPTS,
  startLane = 1,
  luck = '',
  startS = -START_BACK
): Race => {
  const rv = field.map((f) => newRival(f));
  const pos = rv.map((v) => rivalPos(track.raceLen, v));
  return {
    track,
    field,
    luck,
    drops: [],
    opts,
    tick: 0,
    me: {
      s: startS,
      v: 0,
      lane: startLane,
      to: startLane,
      lc: -1,
      wide: 0,
      brake: false,
      meter: 0,
      boostT: 0,
      boostV: 0,
      slipT: 0,
      skidT: 0,
      drift: 0,
      lineAt: -1,
      lineFrom: 0,
      lineApex: 0,
      blockedBy: -1,
      draftOf: -1,
      refusedT: -1,
      more: 0,
      moreDir: 0,
      item: null,
      ghostT: 0,
      ghostMax: 0,
      lockT: 0,
      finishTick: -1,
      timeMs: 0,
    },
    rv,
    pos,
    prevPos: pos,
    ahead: pos.map((p) => p.s > startS),

    log: [],
    inputs: [],
    fx: [],
    sS: [startS],
    sX: [startLane * 100],
    blockedTicks: 0,
    draftTicks: 0,
    blockedTicksBy: field.map(() => 0),
    draftTicksBy: field.map(() => 0),
    inputCount: 0,
  };
};

/**
 * A race with nobody driving: the field alone as solid traffic, for the Race of Champions. Step it
 * like any race.
 */
export const createReplay = (track: Track, field: Placed[]): Race => {
  const r = createRace(track, field);
  r.me.finishTick = 0;
  r.me.s = -100 * track.raceLen;
  return r;
};

const segIdx = (r: Race): number => segmentIndexAt(r.track, r.me.s);
const lapOf = (r: Race): number =>
  Math.min(2, Math.floor(Math.max(0, r.me.s) / r.track.lapLen));

const log = (r: Race, k: LogKind, car = -1, what?: ItemKind | 'cone'): void => {
  const e: LogEvent = { t: r.tick, k, car, seg: segIdx(r), lap: lapOf(r) };
  if (what) e.what = what;
  r.log.push(e);
};
const fx = (r: Race, k: FxKind): void => {
  r.fx.push({ t: r.tick, k });
};

/**
 * Is a racing rival alongside us in `lane`, so we may not move into it? Only a car that overlaps
 * us (or is just ahead) counts: a car behind gives way when you move in front of it.
 */
export const alongside = (r: Race, lane: number): number => {
  // A Ghost moves through anyone, and anyone through a Ghost.
  if (r.me.ghostT > 0) return -1;
  for (let i = 0; i < r.rv.length; i++) {
    const v = r.rv[i];
    if (!v || v.s >= r.track.raceLen || v.ghostT > 0) continue;
    const d = v.s - r.me.s;
    if (rivalIn(v, lane) && d > -CAR_LEN && d < CAR_LEN + ALONGSIDE_MARGIN)
      return i;
  }
  return -1;
};

const startLaneChange = (r: Race, dir: -1 | 1): boolean => {
  const me = r.me;
  if (me.lc >= 0 || me.finishTick >= 0) return false;
  // Run wide past halfway, you're in the next lane now.
  if (Math.abs(me.wide) >= 50) {
    const sign = Math.sign(me.wide);
    const nl = me.lane + sign;
    if (nl >= 0 && nl < LANES) {
      me.lane = nl;
      me.wide -= sign * 100;
    }
  }

  // Drifted the other way: this swipe brings you back to the middle of your lane.
  const target =
    me.wide * dir < 0 && Math.abs(me.wide) >= 20 ? me.lane : me.lane + dir;
  if (target !== me.lane && !laneOpen(r.track, me.s + CAR_LEN, target))
    return false;
  const blocker = target === me.lane ? -1 : alongside(r, target);
  if (blocker >= 0) {
    sideContact(r, blocker, dir);
    return false;
  }
  me.to = target;
  me.lc = 0;
  if (me.meter >= SLING_MIN) {
    me.boostV = Math.floor((SLING_V * me.meter) / METER_MAX);
    me.boostT = SLING_TICKS;
    me.meter = 0;
    log(r, 'sling', me.draftOf);
    fx(r, 'sling');
  }
  return true;
};

export const applyInput = (r: Race, k: InputKey): void => {
  if (r.me.finishTick >= 0) return;
  r.inputs.push({ t: r.tick, k });
  if (k === 'B') {
    if (!r.me.brake) r.inputCount++;
    r.me.brake = true;
  } else if (k === 'b') r.me.brake = false;
  else if (k === 'T') {
    r.inputCount++;
    useItem(r);
  } else if (r.me.lockT > 0) {
    // Sliding on oil: no steering until you're through.
    if (k === 'L' || k === 'R') r.inputCount++;
  } else if (k === 'l' || k === 'r') {
    // The swipe carries on: one more lane the same way, part of the same input.
    const me = r.me;
    const dir = k === 'l' ? -1 : 1;
    if (me.lc >= 0 && Math.sign(me.to - me.lane) === dir)
      me.more = Math.min(MAX_LANES - 1, me.more + 1);
    else if (me.lc < 0) startLaneChange(r, dir);
  } else {
    r.inputCount++;
    startLaneChange(r, k === 'L' ? -1 : 1);
  }
};

/** Use the item you carry: a Ghost at once, a trap or oil dropped a car length behind you. */
const useItem = (r: Race): void => {
  const me = r.me;
  const item = me.item;
  if (item === null) return;
  me.item = null;
  if (item === 'ghost') {
    me.ghostT = GHOST_TICKS;
    me.ghostMax = GHOST_MAX_TICKS;
    me.draftOf = -1;
    log(r, 'ghost', -1, 'ghost');
    fx(r, 'ghost');
    return;
  }
  r.drops.push({
    kind: item,
    by: -1,
    s: me.s - TRAP_BACK,
    lane: Math.max(0, Math.min(MAX_LANES - 1, Math.round(lateral(me) / 100))),
    t: r.tick,
    hit: false,
  });
  log(r, 'drop', -1, item);
  fx(r, 'drop');
};

/**
 * Oil: you keep most of your speed but slide one lane toward the middle of the road, and can't
 * steer until you're through. A car alongside there stops the slide (doors touch).
 */
const slideOnOil = (r: Race): void => {
  const me = r.me;
  me.v = Math.floor((me.v * OIL_KEEP) / 100);
  me.slipT = Math.max(me.slipT, OIL_SLIP_TICKS);
  me.skidT = SKID_TICKS;
  me.lockT = OIL_LOCK_TICKS;
  me.more = 0;
  // Mid lane change: you're in whichever lane you were mostly in.
  if (me.lc >= 0) {
    if (me.lc * 2 >= LANE_CHANGE_TICKS) me.lane = me.to;
    me.to = me.lane;
    me.lc = -1;
  }
  const dir = towardMiddle(me.lane);
  const target = me.lane + dir;
  if (!laneOpen(r.track, me.s + CAR_LEN, target)) return;
  const blocker = alongside(r, target);
  if (blocker >= 0) {
    sideContact(r, blocker, dir);
    return;
  }
  me.to = target;
  me.lc = 0;
};

/** The length of corner c along the car's line: each lane's length, blended by where it is across the road (longer still out on the snow). */
const laneLenNow = (c: Corner, me: Car): number => {
  const x = lateral(me);
  const l0 = Math.max(0, Math.min(LANES - 2, Math.floor(x / 100)));
  const a = c.laneLen[l0] ?? c.len;
  const b = c.laneLen[l0 + 1] ?? a;
  return Math.max(1, a + Math.trunc(((b - a) * (x - l0 * 100)) / 100));
};

/**
 * The grip limit at lateral x, at lap position p on corner c: each lane's safe speed, blended
 * between lanes, rising over the second half as the corner opens up (not on an S: its halves are
 * short and lead into each other).
 */
export const gripAt = (c: Corner, x: number, p: number): number => {
  const cx = Math.max(0, Math.min((LANES - 1) * 100, x));
  const l0 = Math.min(LANES - 2, Math.floor(cx / 100));
  const a = c.safe[l0] ?? VMAX;
  const b = c.safe[l0 + 1] ?? a;
  const base = a + Math.trunc(((b - a) * (cx - l0 * 100)) / 100);
  const half = Math.floor(c.len / 2);
  const into = p - c.start - half;
  if (into <= 0 || linked(c.type)) return base;
  const gain = Math.floor(
    (EXIT_GAIN * Math.min(into, half)) / Math.max(1, half)
  );
  return base + Math.floor((base * gain) / 1000);
};

/** How far toward the inside of corner c lateral x is (lane-hundredths): 0 on the outer lane's middle. */
export const inward = (c: Corner, x: number): number =>
  insideLane(c) === 0 ? (LANES - 1) * 100 - x : x;

/**
 * The racing line's credit (lane-hundredths, 0 to the road's width): crossing toward the inside
 * before the apex opens the corner up, and so does unwinding back out after it. Before the apex
 * it's how far in you've come since turn-in (`from`). After it you keep what you crossed in
 * (`apex` − `from`) only as far as you've moved back out; staying on the inside, it fades away by
 * the exit (the line tightens). u is how far in you are now, p the lap position.
 */
export const lineCredit = (
  c: Corner,
  from: number,
  apex: number,
  u: number,
  p: number
): number => {
  const half = Math.max(1, Math.floor(c.len / 2));
  const into = p - c.start;
  if (into < half) return Math.max(0, u - from);
  const swing = Math.max(0, apex - from);
  const q = Math.min(1000, Math.floor(((into - half) * 1000) / half));
  return Math.max(
    0,
    Math.min(
      swing,
      Math.max(0, apex - u) + Math.floor((swing * (1000 - q)) / 1000)
    )
  );
};

/** The grip limit on a line: the lane grip where you are, raised by the line's credit. */
export const lineGrip = (
  c: Corner,
  x: number,
  p: number,
  credit: number
): number => {
  const g = gripAt(c, x, p);
  const gain = Math.floor(
    (CORNER_SPECS[c.type].line * credit) / ((LANES - 1) * 100)
  );
  return g + Math.floor((g * gain) / 1000);
};

/** Our grip limit this tick on corner c (and the line memory updated for it). */
const gripNow = (r: Race, c: Corner): number => {
  const me = r.me;
  const p = lapPos(r.track, me.s);
  const at = me.s - (p - c.start);
  const x = lateral(me);
  const u = inward(c, x);
  if (me.lineAt !== at) {
    me.lineAt = at;
    me.lineFrom = u;
    me.lineApex = u;
  } else if (p - c.start < Math.floor(c.len / 2))
    me.lineApex = Math.max(me.lineApex, u);
  return lineGrip(c, x, p, lineCredit(c, me.lineFrom, me.lineApex, u, p));
};

/** Off the road on the snow: run wide past the outer lane. */
const offRoad = (me: Car): boolean => {
  const sign = Math.sign(me.wide);
  const edge = me.lane + sign < 0 || me.lane + sign >= LANES;
  return me.lc < 0 && edge && Math.abs(me.wide) > VERGE_AT;
};

/**
 * Running wide: over the grip limit, the car drifts outward, faster the further over it is. Past
 * halfway it is in the next lane (where the limit is higher); past the outer lane it is on the
 * snow; a car beside it on the outside stops the drift with a bump.
 */
const runWide = (r: Race, out: number, excess: number): void => {
  const me = r.me;
  if (me.skidT === 0) {
    log(r, 'slide');
    fx(r, 'slide');
  }
  me.skidT = SKID_TICKS;
  const nl = me.lane + out;
  const edge = nl < 0 || nl >= LANES;
  const rate = Math.max(
    1,
    Math.min(WIDE_MAX, Math.floor((excess - 30) / WIDE_DIV))
  );
  me.drift = rate;
  let w = me.wide + out * rate;
  if (!edge && w * out > BUMP_AT) {
    const car = alongside(r, nl);
    if (car >= 0) {
      if (!recent(r, 'bump', car, 30)) {
        me.v = Math.floor((me.v * BUMP_KEEP) / 100);
        log(r, 'bump', car);
        fx(r, 'bump');
      }
      w = out * BUMP_AT;
    }
  }
  if (edge) {
    if (me.wide * out <= VERGE_AT && w * out > VERGE_AT) {
      log(r, 'verge');
      fx(r, 'verge');
      me.slipT = Math.max(me.slipT, SNOW_SLIP_TICKS);
    }
    if (w * out > VERGE_MAX) w = out * VERGE_MAX;
  } else if (w * out >= 50) {
    me.lane = nl;
    me.to = nl;
    w -= out * 100;
  }
  me.wide = w;
};

/** Back under the limit: the car settles to the middle of its lane (or the next, past halfway). */
const settle = (r: Race): void => {
  const me = r.me;
  if (me.wide === 0 || me.lc >= 0) return;
  const sign = Math.sign(me.wide);
  const nl = me.lane + sign;
  if (Math.abs(me.wide) >= 50 && nl >= 0 && nl < LANES) {
    me.lane = nl;
    me.to = nl;
    me.wide -= sign * 100;
    return;
  }
  me.wide -= sign * Math.min(SETTLE, Math.abs(me.wide));
};

/**
 * You swiped into a car alongside: doors touch. You lose speed and lurch toward it, then settle
 * back into your lane; it drops back CONTACT_LAG. Once per car per half second.
 */
const sideContact = (r: Race, car: number, dir: number): void => {
  const me = r.me;
  me.refusedT = r.tick;
  me.wide = dir * CONTACT_LURCH;
  if (recent(r, 'contact', car, 30)) return;
  me.v = Math.floor((me.v * CONTACT_KEEP) / 100);
  const v = r.rv[car];
  if (v) v.knock += CONTACT_LAG;
  log(r, 'contact', car);
  fx(r, 'bump');
};

/** A swipe carried on: straight into the next lane, if it's open and nobody is alongside there. */
const carryOn = (r: Race, dir: number): void => {
  const me = r.me;
  me.more--;
  const target = me.lane + dir;
  if (dir === 0 || !laneOpen(r.track, me.s + CAR_LEN, target)) {
    me.more = 0;
    return;
  }
  const blocker = alongside(r, target);
  if (blocker >= 0) {
    me.more = 0;
    sideContact(r, blocker, dir);
    return;
  }
  me.to = target;
  me.lc = 0;
};

/**
 * Your lane has ended (checked at the start of a tick): you hit the cones where it closes, then merge (toward the middle of the
 * road) as soon as the lane beside you is free; until then you scrub speed behind the cones.
 */
const mergeIfClosed = (r: Race): void => {
  const me = r.me;
  if (me.lc >= 0 || laneOpen(r.track, me.s, me.lane)) return;
  // Just reached the closing point (where we were a tick ago it was open; closures are on straights).
  if (me.ghostT === 0 && laneOpen(r.track, me.s - me.v, me.lane)) {
    me.v = Math.floor((me.v * CONE_KEEP) / 100);
    log(r, 'cone');
    fx(r, 'cone');
  }
  me.more = 0;
  const to = mergeLane(r.track, me.s, me.lane);
  if (alongside(r, to) < 0) {
    me.to = to;
    me.lc = 0;
    me.wide = 0;
  } else me.v = Math.max(V_MIN, me.v - BRAKE);
};

/** Advance the race one tick (1/60 s), applying `keys` first. Integer arithmetic only. */
export const step = (r: Race, keys: readonly InputKey[] = []): void => {
  const me = r.me;
  if (me.finishTick >= 0) {
    r.tick++;
    me.s += me.v;
    r.prevPos = r.pos;
    r.pos = moveField(r, null);
    return;
  }
  for (const k of keys) applyInput(r, k);
  // Checked before anything moves, like a swipe: who's alongside is where they are now.
  if (me.lc < 0 && me.more > 0) carryOn(r, me.moreDir);
  mergeIfClosed(r);
  const track = r.track;
  const seg = segmentAt(track, me.s);
  const corner = seg.kind === 'corner' ? seg : null;
  const drafting = me.draftOf >= 0;
  const boosting = me.boostT > 0;
  const top = VMAX + (drafting ? DRAFT_V : 0) + (boosting ? me.boostV : 0);
  // Grip: over the limit where you are across the road, the car runs wide and the tyres scrub.
  const grip = corner ? gripNow(r, corner) : 0;
  const over = corner !== null && me.v * 100 > grip * SLIDE_TOLERANCE;
  const excess = over
    ? Math.floor((me.v * 1000) / Math.max(1, grip)) - 1000
    : 0;
  const snow = offRoad(me);

  // Speed: the throttle is on whenever you aren't braking (not while running wide or on the snow).
  if (me.brake) me.v = Math.max(V_MIN, me.v - BRAKE);
  else if (over || snow) {
    // No grip to put the power down.
  } else if (me.slipT > 0) me.slipT--;
  else if (me.v < top) {
    const v0 = me.v;
    const a =
      accelAt(me.v, top) +
      (drafting ? DRAFT_ACCEL : 0) +
      (boosting ? SLING_ACCEL : 0);
    me.v = Math.min(top, me.v + a);
    // In a corner the tyres only put down as much power as the grip holds.
    if (corner) me.v = Math.min(me.v, Math.max(v0, grip));
  } else me.v = Math.max(top, me.v - COAST_DRAG);
  if (over)
    me.v = Math.max(
      V_MIN,
      me.v - Math.min(SCRUB_MAX, Math.floor(excess / SCRUB_DIV))
    );
  if (snow) me.v = Math.max(V_MIN, me.v - VERGE_DRAG);
  if (boosting) me.boostT--;
  if (me.skidT > 0) me.skidT--;
  if (me.lockT > 0) me.lockT--;

  me.drift = 0;
  if (corner && over && me.lc < 0)
    runWide(r, insideLane(corner) === 0 ? 1 : -1, excess);
  else if (!over) settle(r);

  // Position.
  const sOld = me.s;
  const ds = corner
    ? Math.floor((me.v * corner.len) / laneLenNow(corner, me))
    : me.v;
  me.s += ds;
  // Over the limit, the car can't steer tighter: a swipe toward the inside waits for the grip.
  const stalled =
    corner !== null &&
    over &&
    me.lc >= 0 &&
    inward(corner, me.to * 100) > inward(corner, me.lane * 100);
  if (me.lc >= 0 && !stalled) {
    me.lc++;
    if (me.lc >= LANE_CHANGE_TICKS) {
      me.moreDir = Math.sign(me.to - me.lane);
      me.lane = me.to;
      me.lc = -1;
      me.wide = 0;
    }
  }
  const x = lateral(me);
  // A new lap (crossing the line off the grid, which starts lap 1, doesn't count).
  if (
    sOld >= 0 &&
    Math.floor(me.s / track.lapLen) > Math.floor(sOld / track.lapLen) &&
    me.s < track.raceLen
  )
    log(r, 'lap');

  // Hazards (the same spots every lap). A Ghost drives through cones and oil.
  for (const h of me.ghostT > 0 ? [] : track.hazards) {
    for (let lap = 0; lap < 3; lap++) {
      const at = lap * track.lapLen + h.at;
      if (!hazardOn(h, lap)) continue;
      if (sOld < at && me.s >= at && occupies(x, h.lane)) {
        if (h.kind === 'oil') slideOnOil(r);
        else me.v = Math.floor((me.v * CONE_KEEP) / 100);
        log(r, h.kind, -1, h.kind);
        fx(r, h.kind);
      }
    }
  }

  // Boxes: drive through one with empty hands for an item.
  track.crates.forEach((c, ci) => {
    for (let lap = 0; lap < LAPS; lap++) {
      const at = lap * track.lapLen + c.at;
      if (
        me.item === null &&
        sOld < at &&
        me.s >= at &&
        c.lanes.some((l) => occupies(x, l))
      ) {
        me.item = pickItem(r, -1, `${ci}:${lap}`);
        log(r, 'crate', -1, me.item);
        fx(r, 'crate');
      }
    }
  });

  // Traps and oil dropped in this race: each one you hit is spent; a Ghost drives over them.
  for (const d of r.drops) {
    if (d.hit || d.by === -1 || me.ghostT > 0) continue;
    if (sOld < d.s && me.s >= d.s && occupies(x, d.lane)) {
      d.hit = true;
      if (d.kind === 'oil') {
        slideOnOil(r);
        log(r, 'oil', d.by, 'oil');
        fx(r, 'oil');
      } else {
        me.v = Math.floor((me.v * TRAP_KEEP) / 100);
        me.slipT = TRAP_SLIP_TICKS;
        me.skidT = SKID_TICKS;
        log(r, 'trap', d.by, 'trap');
        fx(r, 'trap');
      }
    }
  }

  // The field moves to the next tick, front to back; we may be held behind a car ahead.
  r.tick++;
  const next = moveField(r, { sOld, x });
  ghostTick(r, -1);
  if (
    me.blockedBy >= 0 &&
    (r.log.length === 0 || !recent(r, 'blocked', me.blockedBy, 60))
  )
    log(r, 'blocked', me.blockedBy);

  // Drafting: within DRAFT_RANGE behind a car in our lane, on a straight, not changing lane.
  const prevDraft = me.draftOf;
  me.draftOf = -1;
  const segNow = segmentAt(track, me.s);
  if (
    r.opts.drafting &&
    r.tick >= DRAFT_FROM_TICK &&
    segNow.kind === 'straight' &&
    me.lc < 0 &&
    me.ghostT === 0
  ) {
    let best = DRAFT_RANGE + 1;
    for (let i = 0; i < next.length; i++) {
      const p = next[i];
      if (!p || !racing(r, p) || !occupies(p.x, me.lane)) continue;
      if ((r.rv[i]?.ghostT ?? 0) > 0) continue;
      const gap = p.s - CAR_LEN - me.s;
      if (gap >= 0 && gap <= DRAFT_RANGE && gap < best) {
        best = gap;
        me.draftOf = i;
      }
    }
  }
  if (me.draftOf >= 0) {
    me.meter = Math.min(METER_MAX, me.meter + METER_CHARGE);
    r.draftTicks++;
    r.draftTicksBy[me.draftOf] = (r.draftTicksBy[me.draftOf] ?? 0) + 1;
    if (me.draftOf !== prevDraft && !recent(r, 'draft', me.draftOf, 120))
      log(r, 'draft', me.draftOf);
  } else me.meter = Math.max(0, me.meter - METER_DECAY);

  // Passes, with half a car length of hysteresis.
  for (let i = 0; i < next.length; i++) {
    const p = next[i];
    if (!p || p.s >= track.raceLen) continue;
    const d = me.s - p.s;
    if (r.ahead[i] && d > CAR_LEN / 2) {
      r.ahead[i] = false;
      log(r, 'pass', i);
    } else if (!r.ahead[i] && d < -CAR_LEN / 2) {
      r.ahead[i] = true;
      log(r, 'passedBy', i);
    }
  }
  r.prevPos = r.pos;
  r.pos = next;

  // Recording and the finish.
  if (me.s >= track.raceLen) {
    me.finishTick = r.tick;
    me.timeMs = timeMs(
      r.tick - 1,
      track.raceLen - sOld,
      Math.max(1, me.s - sOld)
    );
    // The last sample is the finish, clamped to the line, at the finish tick.
    r.sS.push(track.raceLen);
    r.sX.push(x);
    me.brake = false;
  } else if (r.tick % SAMPLE_EVERY === 0) {
    r.sS.push(me.s);
    r.sX.push(x);
  }
};

const recent = (r: Race, k: LogKind, car: number, ticks: number): boolean => {
  for (let i = r.log.length - 1; i >= 0; i--) {
    const e = r.log[i];
    if (!e || r.tick - e.t > ticks) return false;
    if (e.k === k && e.car === car) return true;
  }
  return false;
};

export const MAX_TICKS = 180 * TICK_HZ;

/** A driver decides this tick's inputs from the race state. */
export type Driver = (r: Race) => InputKey[];

/** Drive a whole race; returns the finished race. */
export const runRace = (
  track: Track,
  field: Placed[],
  driver: Driver,
  opts: RaceOpts = DEFAULT_OPTS,
  startLane = 1,
  luck = ''
): Race => {
  const r = createRace(track, field, opts, startLane, luck);
  while (r.me.finishTick < 0 && r.tick < MAX_TICKS) step(r, driver(r));
  return r;
};

/** Replay a list of recorded inputs (what a server does to check a submitted run). */
export const replayInputs = (
  track: Track,
  field: Placed[],
  inputs: readonly Input[],
  startLane = 1,
  opts: RaceOpts = DEFAULT_OPTS,
  luck = ''
): Race => {
  let i = 0;
  const driver: Driver = (r) => {
    const keys: InputKey[] = [];
    while (i < inputs.length) {
      const e = inputs[i];
      if (!e || e.t !== r.tick) break;
      keys.push(e.k);
      i++;
    }
    return keys;
  };
  return runRace(track, field, driver, opts, startLane, luck);
};

export const toRecording = (
  r: Race,
  id: string,
  name: string,
  house: boolean
): Recording => ({
  id,
  name,
  house,
  seed: r.track.seed,
  luck: r.luck,
  inputs: r.inputs,
  fx: r.fx,
  s: r.sS,
  x: r.sX,
  finishTick: r.me.finishTick,
  timeMs: r.me.timeMs,
  field: r.field.map((f) => f.rec.id),
});

/**
 * Rival i's time in this race: when it crossed the line, or, still racing, its recorded time plus
 * the time it has lost to traffic (never ahead of a finished you).
 */
export const rivalTimeMs = (r: Race, i: number): number => {
  const v = r.rv[i];
  const rec = r.field[i]?.rec;
  if (!v || !rec) return 0;
  if (v.timeMs > 0) return v.timeMs;
  const lost = Math.floor((v.lag * 1000) / (VMAX * S_PER_MM));
  const est = rec.timeMs + lost;
  return r.me.finishTick >= 0 ? Math.max(est, r.me.timeMs + 1) : est;
};

/** How many of field car i's traps and oil you hit in this race. */
export const itemHits = (r: Race, i: number): number =>
  r.log.filter((e) => (e.k === 'trap' || e.k === 'oil') && e.car === i).length;

/** Finishing position among the field by time in this race (1 = won). */
export const finishPlace = (r: Race): number =>
  1 + r.field.filter((_, i) => rivalTimeMs(r, i) < r.me.timeMs).length;

export { CAR_LEN, TICK_HZ };
