import {
  ALONGSIDE_MARGIN,
  BRAKE,
  BUMP_KEEP,
  CAR_LEN,
  COAST_DRAG,
  COAST_ZONE,
  CONE_KEEP,
  DRAFT_ACCEL,
  DRAFT_RANGE,
  DRAFT_V,
  LANE_CHANGE_TICKS,
  LANES,
  METER_CHARGE,
  METER_DECAY,
  METER_MAX,
  OIL_KEEP,
  OIL_SLIP_TICKS,
  SAMPLE_EVERY,
  SKID_TICKS,
  SLIDE_KEEP,
  SLIDE_SLIP_TICKS,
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
  VERGE_KEEP,
  VMAX,
  accelAt,
} from './physics';
import type {
  DroppedTrap,
  Fx,
  FxKind,
  Input,
  InputKey,
  Placed,
  Pos,
  Recording,
} from './recording';
import { occupies, placedPos, timeMs, trapId } from './recording';
import type { Corner, Track } from './track';
import { insideLane, nextCorner, segmentAt, segmentIndexAt } from './track';

export type Car = {
  s: number;
  v: number;
  lane: number;
  /** Target lane while changing; equals `lane` otherwise. */
  to: number;
  /** Ticks into the current lane change, or -1. */
  lc: number;
  brake: boolean;
  meter: number;
  boostT: number;
  boostV: number;
  slipT: number;
  skidT: number;
  /** Index of the field car holding us back this tick, or -1. */
  blockedBy: number;
  /** Index of the field car we are drafting, or -1. */
  draftOf: number;
  /** Field car index we last tried to pull alongside of and were refused (for the UI), or -1. */
  refusedT: number;
  /** Carrying a trap (from a crate) to drop. */
  trap: boolean;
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
  | 'lap'
  | 'crate' // picked up a trap
  | 'drop' // dropped our trap
  | 'trap'; // hit field car `car`'s trap
export type LogEvent = {
  t: number;
  k: LogKind;
  car: number;
  seg: number;
  lap: number;
};

/** A field car's trap in this race: it lands at `from` (race tick), at race position `s`. */
export type RoadTrap = {
  id: string;
  car: number;
  s: number;
  lane: number;
  from: number;
  hit: boolean;
};

export type Race = {
  track: Track;
  field: Placed[];
  /** The field's traps that were still live when this race started. */
  traps: RoadTrap[];
  /** Ids of the field traps spent before this race (stored with the run, so it replays). */
  spent: string[];
  /** Traps we dropped. */
  dropped: DroppedTrap[];
  /** Ids of field traps we hit. */
  hits: string[];
  opts: RaceOpts;
  tick: number;
  me: Car;
  /** Field positions at the current tick. */
  pos: Pos[];
  /** Hysteresis: is car i ahead of us. */
  ahead: boolean[];
  /**
   * Car i is still passing through us: it started on our spot and no gap has opened yet. A
   * phased car can't hold us, refuse our lane change, or tow us. It turns solid, for good, once it
   * is more than a car length (plus the alongside margin) ahead of or behind us.
   */
  phased: boolean[];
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

export const lateral = (c: Car): number =>
  c.lc < 0
    ? c.lane * 100
    : c.lane * 100 +
      Math.trunc(((c.to - c.lane) * 100 * c.lc) / LANE_CHANGE_TICKS);

const LANE_LIST = Array.from({ length: LANES }, (_, i) => i);

const racing = (r: Race, p: Pos): boolean => !p.done && p.s < r.track.raceLen;

/** The field's traps still live (not in `spent`), placed on this race's grid. */
export const roadTraps = (
  field: readonly Placed[],
  spent: readonly string[]
): RoadTrap[] => {
  const out: RoadTrap[] = [];
  field.forEach((f, car) => {
    f.rec.traps.forEach((t, n) => {
      const id = trapId(f.rec.id, n);
      if (spent.includes(id)) return;
      out.push({
        id,
        car,
        s: t.s + f.offset,
        lane: t.lane,
        from: t.t + f.delay,
        hit: false,
      });
    });
  });
  return out;
};

export const createRace = (
  track: Track,
  field: Placed[],
  opts: RaceOpts = DEFAULT_OPTS,
  startLane = 1,
  spent: readonly string[] = []
): Race => {
  const pos = field.map((f) => placedPos(f, 0));
  const traps = roadTraps(field, spent);
  return {
    track,
    field,
    traps,
    // Only the spent ids that matter to this field, so the stored list stays short.
    spent: spent.filter((id) =>
      field.some((f) => id.startsWith(`${f.rec.id}#`))
    ),
    dropped: [],
    hits: [],
    opts,
    tick: 0,
    me: {
      s: 0,
      v: 0,
      lane: startLane,
      to: startLane,
      lc: -1,
      brake: false,
      meter: 0,
      boostT: 0,
      boostV: 0,
      slipT: 0,
      skidT: 0,
      blockedBy: -1,
      draftOf: -1,
      refusedT: -1,
      trap: false,
      finishTick: -1,
      timeMs: 0,
    },
    pos,
    ahead: pos.map((p) => p.s > 0),
    phased: pos.map((p) => Math.abs(p.s) < CAR_LEN + ALONGSIDE_MARGIN),
    log: [],
    inputs: [],
    fx: [],
    sS: [0],
    sX: [startLane * 100],
    blockedTicks: 0,
    draftTicks: 0,
    blockedTicksBy: field.map(() => 0),
    draftTicksBy: field.map(() => 0),
    inputCount: 0,
  };
};

const segIdx = (r: Race): number => segmentIndexAt(r.track, r.me.s);
const lapOf = (r: Race): number =>
  Math.min(2, Math.floor(Math.max(0, r.me.s) / r.track.lapLen));

const log = (r: Race, k: LogKind, car = -1): void => {
  r.log.push({ t: r.tick, k, car, seg: segIdx(r), lap: lapOf(r) });
};
const fx = (r: Race, k: FxKind): void => {
  r.fx.push({ t: r.tick, k });
};

/** Is any racing field car alongside us in `lane` (so we may not move into it)? */
export const alongside = (r: Race, lane: number): number => {
  for (let i = 0; i < r.pos.length; i++) {
    const p = r.pos[i];
    if (!p || !racing(r, p) || r.phased[i]) continue;
    if (
      occupies(p.x, lane) &&
      Math.abs(p.s - r.me.s) < CAR_LEN + ALONGSIDE_MARGIN
    )
      return i;
  }
  return -1;
};

const startLaneChange = (r: Race, dir: -1 | 1, forced: boolean): boolean => {
  const me = r.me;
  if (me.lc >= 0 || me.finishTick >= 0) return false;
  const target = me.lane + dir;
  if (target < 0 || target >= LANES) return false;
  const blocker = alongside(r, target);
  if (blocker >= 0) {
    if (!forced) {
      me.refusedT = r.tick;
      log(r, 'refused', blocker);
      fx(r, 'refused');
    }
    return false;
  }
  me.to = target;
  me.lc = 0;
  if (!forced && me.meter >= SLING_MIN) {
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
    dropTrap(r);
  } else {
    r.inputCount++;
    startLaneChange(r, k === 'L' ? -1 : 1, false);
  }
};

const dropTrap = (r: Race): void => {
  const me = r.me;
  if (!me.trap) return;
  me.trap = false;
  r.dropped.push({
    t: r.tick,
    s: Math.max(0, me.s - TRAP_BACK),
    lane: Math.max(0, Math.min(LANES - 1, Math.round(lateral(me) / 100))),
  });
  log(r, 'drop');
  fx(r, 'drop');
};

/** Speed the throttle holds in corner c (the first half of an S holds the slower half's speed). */
const cornerHold = (c: Corner, me: Car): number =>
  (me.lc >= 0 ? c.hold[me.to] : c.hold[me.lane]) ?? VMAX;

/** Safe speed for the lane(s) we are in on corner c: the destination lane while changing. */
const cornerCap = (c: Corner, me: Car): number =>
  (me.lc >= 0 ? c.safe[me.to] : c.safe[me.lane]) ?? VMAX;

const laneLenNow = (c: Corner, me: Car): number => {
  const a = c.laneLen[me.lane] ?? c.len;
  if (me.lc < 0) return a;
  const b = c.laneLen[me.to] ?? c.len;
  return a + Math.trunc(((b - a) * me.lc) / LANE_CHANGE_TICKS);
};

const slide = (r: Race, c: Corner, cap: number): void => {
  const me = r.me;
  const base = me.lc >= 0 ? me.to : me.lane;
  const out = insideLane(c) === 0 ? base + 1 : base - 1;
  me.skidT = SKID_TICKS;
  me.slipT = SLIDE_SLIP_TICKS;
  if (out < 0 || out >= LANES) {
    me.v = Math.floor((cap * VERGE_KEEP) / 100);
    log(r, 'verge');
    fx(r, 'verge');
    return;
  }
  if (me.lc >= 0) {
    // Finish the change instantly into `base`, then slide from there.
    me.lane = base;
    me.lc = -1;
  }
  if (alongside(r, out) >= 0) {
    me.v = Math.floor((cap * BUMP_KEEP) / 100);
    log(r, 'bump', alongside(r, out));
    fx(r, 'bump');
    return;
  }
  me.to = out;
  me.lc = 0;
  me.v = Math.floor(((c.safe[out] ?? cap) * SLIDE_KEEP) / 100);
  log(r, 'slide');
  fx(r, 'slide');
};

/** Advance the race one tick (1/60 s), applying `keys` first. Integer arithmetic only. */
export const step = (r: Race, keys: readonly InputKey[] = []): void => {
  const me = r.me;
  if (me.finishTick >= 0) {
    r.tick++;
    r.pos = r.field.map((f) => placedPos(f, r.tick));
    me.s += me.v;
    return;
  }
  for (const k of keys) applyInput(r, k);
  const track = r.track;
  const seg = segmentAt(track, me.s);
  const corner = seg.kind === 'corner' ? seg : null;
  const drafting = me.draftOf >= 0;
  const boosting = me.boostT > 0;
  let top = VMAX + (drafting ? DRAFT_V : 0) + (boosting ? me.boostV : 0);
  if (!corner) {
    // Approaching a corner, the throttle holds your lane's safe speed once you have braked to it.
    const nc = nextCorner(track, me.s);
    if (nc.at - me.s <= COAST_ZONE) {
      const safe = nc.corner.hold[me.lc >= 0 ? me.to : me.lane] ?? VMAX;
      if (me.v * 100 <= safe * SLIDE_TOLERANCE) top = Math.min(top, safe);
    }
  }

  // Speed.
  const v0 = me.v;
  if (me.brake) me.v = Math.max(V_MIN, me.v - BRAKE);
  else if (me.slipT > 0) me.slipT--;
  else if (me.v < top) {
    const a =
      accelAt(me.v, top) +
      (drafting ? DRAFT_ACCEL : 0) +
      (boosting ? SLING_ACCEL : 0);
    me.v = Math.min(top, me.v + a);
    if (corner) me.v = Math.min(me.v, Math.max(v0, cornerHold(corner, me)));
  } else me.v = Math.max(top, me.v - COAST_DRAG);
  if (boosting) me.boostT--;
  if (me.skidT > 0) me.skidT--;

  if (corner) {
    const cap = cornerCap(corner, me);
    if (me.v * 100 > cap * SLIDE_TOLERANCE) slide(r, corner, cap);
  }

  // Position.
  const sOld = me.s;
  const ds = corner
    ? Math.floor((me.v * corner.len) / laneLenNow(corner, me))
    : me.v;
  me.s += ds;
  if (me.lc >= 0) {
    me.lc++;
    if (me.lc >= LANE_CHANGE_TICKS) {
      me.lane = me.to;
      me.lc = -1;
    }
  }
  const x = lateral(me);
  if (
    Math.floor(me.s / track.lapLen) > Math.floor(sOld / track.lapLen) &&
    me.s < track.raceLen
  )
    log(r, 'lap');

  // Hazards (the same spots every lap).
  for (const h of track.hazards) {
    for (let lap = 0; lap < 3; lap++) {
      const at = lap * track.lapLen + h.at;
      if (sOld < at && me.s >= at && occupies(x, h.lane)) {
        if (h.kind === 'oil') {
          me.v = Math.floor((me.v * OIL_KEEP) / 100);
          me.slipT = OIL_SLIP_TICKS;
        } else me.v = Math.floor((me.v * CONE_KEEP) / 100);
        log(r, h.kind);
        fx(r, h.kind);
      }
    }
  }

  // Crates: drive through one with empty hands to carry a trap.
  for (const c of track.crates) {
    for (let lap = 0; lap < 3; lap++) {
      const at = lap * track.lapLen + c.at;
      if (
        !me.trap &&
        sOld < at &&
        me.s >= at &&
        c.lanes.some((l) => occupies(x, l))
      ) {
        me.trap = true;
        log(r, 'crate');
        fx(r, 'crate');
      }
    }
  }

  // The field's traps, once they have landed: each one you hit spins you and is spent.
  for (const t of r.traps) {
    if (t.hit || r.tick < t.from) continue;
    if (sOld < t.s && me.s >= t.s && occupies(x, t.lane)) {
      t.hit = true;
      r.hits.push(t.id);
      me.v = Math.floor((me.v * TRAP_KEEP) / 100);
      me.slipT = TRAP_SLIP_TICKS;
      me.skidT = SKID_TICKS;
      log(r, 'trap', t.car);
      fx(r, 'trap');
    }
  }

  // The field moves to the next tick; we may be held behind a car ahead.
  r.tick++;
  const prev = r.pos;
  const next = r.field.map((f) => placedPos(f, r.tick));
  me.blockedBy = -1;
  if (r.opts.blocking) {
    let clampS = Number.MAX_SAFE_INTEGER;
    let clampI = -1;
    for (let i = 0; i < next.length; i++) {
      const p = next[i];
      const q = prev[i];
      if (!p || !q || !racing(r, p) || r.phased[i]) continue;
      const wasClear = q.s - CAR_LEN - sOld >= 0;
      if (!wasClear) continue;
      const shares = LANE_LIST.some((l) => occupies(x, l) && occupies(p.x, l));
      if (!shares) continue;
      if (me.s > p.s - CAR_LEN && p.s - CAR_LEN < clampS) {
        clampS = p.s - CAR_LEN;
        clampI = i;
      }
    }
    if (clampI >= 0) {
      const p = next[clampI];
      me.s = Math.max(sOld, clampS);
      if (p) {
        const vEq = corner
          ? Math.floor((p.ds * laneLenNow(corner, me)) / corner.len)
          : p.ds;
        me.v = Math.max(0, Math.min(me.v, vEq));
      }
      me.blockedBy = clampI;
      r.blockedTicks++;
      r.blockedTicksBy[clampI] = (r.blockedTicksBy[clampI] ?? 0) + 1;
    }
  }
  if (
    me.blockedBy >= 0 &&
    (r.log.length === 0 || !recent(r, 'blocked', me.blockedBy, 60))
  )
    log(r, 'blocked', me.blockedBy);

  // Drafting: within DRAFT_RANGE behind a car in our lane, on a straight, not changing lane.
  const prevDraft = me.draftOf;
  me.draftOf = -1;
  const segNow = segmentAt(track, me.s);
  if (r.opts.drafting && segNow.kind === 'straight' && me.lc < 0) {
    let best = DRAFT_RANGE + 1;
    for (let i = 0; i < next.length; i++) {
      const p = next[i];
      if (!p || !racing(r, p) || r.phased[i] || !occupies(p.x, me.lane))
        continue;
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
  r.pos = next;
  // A phased car turns solid once a gap has opened between us.
  for (let i = 0; i < next.length; i++) {
    const p = next[i];
    if (r.phased[i] && p && Math.abs(p.s - me.s) >= CAR_LEN + ALONGSIDE_MARGIN)
      r.phased[i] = false;
  }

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
  spent: readonly string[] = []
): Race => {
  const r = createRace(track, field, opts, startLane, spent);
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
  spent: readonly string[] = []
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
  return runRace(track, field, driver, opts, startLane, spent);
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
  inputs: r.inputs,
  fx: r.fx,
  s: r.sS,
  x: r.sX,
  finishTick: r.me.finishTick,
  timeMs: r.me.timeMs,
  field: r.field.map((f) => f.rec.id),
  traps: r.dropped,
  hits: r.hits,
  spent: r.spent,
});

/** Finishing position among the field by time (1 = won). */
export const finishPlace = (r: Race): number =>
  1 + r.field.filter((f) => f.rec.timeMs < r.me.timeMs).length;

export { CAR_LEN, TICK_HZ };
