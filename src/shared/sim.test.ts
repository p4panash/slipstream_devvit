import { describe, expect, test } from 'vitest';
import type { SkillTier } from './driver';
import { constPlan, lapPlan, makeDriver, perRace, tierSkill } from './driver';
import { findLines } from './line';
import {
  BRAKE,
  HAZARD_FROM_LINE,
  EXTRA_LANE,
  LANES,
  CAR_LEN,
  DRAFT_RANGE,
  DRAFT_FROM_TICK,
  LANE_CHANGE_TICKS,
  MERGE_TICKS,
  ROW_GAP,
  START_BACK,
  METER_MAX,
  S_PER_M,
  SAMPLE_EVERY,
  BUMP_AT,
  SCRUB_MAX,
  VERGE_AT,
  WIDE_MAX,
  SLING_MIN,
  RIVAL_CONE_LAG,
  RIVAL_TRAP_LAG,
  VMAX,
} from './physics';
import {
  FIELD_SIZE,
  FIELD_SPACING_MS,
  cachedExpertPlan,
  chooseField,
  houseDrivers,
  pickRivals,
  rivalSlots,
  topRuns,
  placeField,
  simulateDay,
} from './pool';
import type { Placed, Recording } from './recording';
import { occupies, playback, placedPos, playedFinishTick } from './recording';
import type { Race } from './sim';
import {
  ITEM_KINDS,
  MAX_TICKS,
  alongside,
  createRace,
  gripAt,
  inward,
  itemHits,
  lateral,
  lineCredit,
  lineGrip,
  pickItem,
  replayInputs,
  rivalTimeMs,
  runRace,
  step,
  syncField,
  toRecording,
} from './sim';
import type { CornerKind, LaneSpan, Straight, Track } from './track';
import {
  closesAhead,
  corners,
  laneOpen,
  mergeLane,
  hazardOn,
  insideLane,
  makeCorner,
  makeTrack,
  segmentAt,
} from './track';

/** A test track: a 300 m straight, then a right-hand hairpin, then 200 m. No hazards. */
const testTrack = (): Track => {
  const st: Straight = {
    kind: 'straight',
    start: 0,
    len: 300 * S_PER_M,
    name: 'the straight',
  };
  const hp = makeCorner('hairpin', 'R', st.len, 'Test hairpin');
  const st2: Straight = {
    kind: 'straight',
    start: st.len + hp.len,
    len: 200 * S_PER_M,
    name: 'out',
  };
  const lapLen = st2.start + st2.len;
  return {
    seed: 'test',
    segments: [st, hp, st2],
    lapLen,
    raceLen: lapLen * 3,
    hazards: [],
    crates: [],
    spans: [],
  };
};

/** A recording that sits in one lane at a constant speed (mm/s) from `start` (S units). */
const steadyRun = (
  id: string,
  lane: number,
  v: number,
  start: number,
  ticks: number
): Recording => {
  const s: number[] = [];
  const x: number[] = [];
  for (let t = 0; t <= ticks; t += SAMPLE_EVERY) {
    s.push(start + v * t);
    x.push(lane * 100);
  }
  return {
    id,
    name: id,
    house: false,
    seed: 'test',
    inputs: [],
    fx: [],
    s,
    x,
    finishTick: ticks + 10_000,
    timeMs: 99_999,
    field: [],
    luck: '',
  };
};
const at = (rec: Recording): Placed => ({
  rec,
  offset: 0,
  delay: 0,
  fromX: rec.x[0] ?? 100,
});

const runTicks = (
  r: Race,
  n: number,
  keys: (t: number) => ('L' | 'R' | 'B' | 'b')[] = () => []
): void => {
  for (let i = 0; i < n; i++) step(r, keys(r.tick));
};

describe('determinism', () => {
  test('the same seed and inputs give the same time, twice', () => {
    const track = makeTrack('dec-04');
    const plan = cachedExpertPlan(track);
    const live = runRace(
      track,
      [],
      makeDriver(track, tierSkill('quick', plan), 'bot')
    );
    expect(live.me.finishTick).toBeGreaterThan(0);
    const a = replayInputs(makeTrack('dec-04'), [], live.inputs);
    const b = replayInputs(makeTrack('dec-04'), [], live.inputs);
    expect(a.me.timeMs).toBe(live.me.timeMs);
    expect(b.me.timeMs).toBe(a.me.timeMs);
    expect(b.sS).toEqual(a.sS);
    expect(b.sX).toEqual(a.sX);
  });

  test('a whole day of 40 runs is reproducible', () => {
    const t1 = simulateDay(makeTrack('dec-05'), 12).pool.map((r) => r.timeMs);
    const t2 = simulateDay(makeTrack('dec-05'), 12).pool.map((r) => r.timeMs);
    expect(t2).toEqual(t1);
  });

  test('every state value stays an integer', () => {
    const track = makeTrack('dec-06');
    const r = runRace(
      track,
      [],
      makeDriver(track, tierSkill('club', constPlan(track, 1)), 'int')
    );
    expect(r.sS.every(Number.isInteger)).toBe(true);
    expect(r.sX.every(Number.isInteger)).toBe(true);
    expect(Number.isInteger(r.me.timeMs)).toBe(true);
  });
});

describe('lane changes', () => {
  test('a change takes 0.3 s (18 ticks) and passes through the lane boundary halfway', () => {
    const r = createRace(testTrack(), []);
    runTicks(r, 30);
    step(r, ['L']);
    expect(r.me.lc).toBe(1);
    expect(r.me.to).toBe(0);
    runTicks(r, LANE_CHANGE_TICKS / 2 - 1);
    expect(r.me.lc).toBe(LANE_CHANGE_TICKS / 2);
    runTicks(r, LANE_CHANGE_TICKS / 2 - 1);
    expect(r.me.lane).toBe(1);
    runTicks(r, 1);
    expect(r.me.lane).toBe(0);
    expect(r.me.lc).toBe(-1);
  });

  test('swiping off the edge of the road does nothing', () => {
    const r = createRace(testTrack(), [], undefined, 0);
    step(r, ['L']);
    expect(r.me.lc).toBe(-1);
    expect(r.me.lane).toBe(0);
  });
});

describe('one swipe across lanes', () => {
  test('sliding on carries the same swipe into the next lane, as one input', () => {
    const r = createRace(testTrack(), [], undefined, 3);
    runTicks(r, 30);
    step(r, ['L', 'l']);
    expect(r.inputCount).toBe(1);
    runTicks(r, 2 * LANE_CHANGE_TICKS + 2);
    expect(r.me.lane).toBe(1);
    expect(r.me.lc).toBe(-1);
  });

  test('a car alongside in the next lane stops the carried-on swipe there', () => {
    const side = steadyRun('side', 1, 4_000, 20 * S_PER_M, 1200);
    const r = createRace(testTrack(), [at(side)], undefined, 3);
    while (Math.abs((r.pos[0]?.s ?? 0) - r.me.s) >= CAR_LEN * 2) step(r);
    step(r, ['L', 'l']);
    runTicks(r, 2 * LANE_CHANGE_TICKS + 2);
    expect(r.me.lane).toBe(2);
  });
});

describe('a lane more, a lane fewer', () => {
  const M = S_PER_M;
  const spanTrack = (spans: LaneSpan[]): Track => ({ ...testTrack(), spans });
  const extra: LaneSpan = {
    kind: 'extra',
    lane: EXTRA_LANE,
    from: 50 * M,
    to: 100 * M,
  };
  const narrow: LaneSpan = {
    kind: 'narrow',
    lane: 0,
    from: 150 * M,
    to: 180 * M,
  };

  test('where lanes are open, where they close, and where you merge to', () => {
    const t = spanTrack([extra, narrow]);
    expect(laneOpen(t, 40 * M, EXTRA_LANE)).toBe(false);
    expect(laneOpen(t, 60 * M, EXTRA_LANE)).toBe(true);
    expect(laneOpen(t, 100 * M, EXTRA_LANE)).toBe(false);
    expect(laneOpen(t, 160 * M, 0)).toBe(false);
    expect(laneOpen(t, 160 * M, 1)).toBe(true);
    expect(laneOpen(t, t.lapLen + 160 * M, 0)).toBe(false);
    expect(closesAhead(t, 60 * M, EXTRA_LANE, 50 * M)).toBe(100 * M);
    expect(closesAhead(t, 60 * M, EXTRA_LANE, 30 * M)).toBe(-1);
    expect(closesAhead(t, 120 * M, 0, 40 * M)).toBe(150 * M);
    expect(mergeLane(t, 160 * M, 0)).toBe(1);
    expect(mergeLane(t, 90 * M, EXTRA_LANE)).toBe(3);
  });

  test('you can swipe into the extra lane only where it is open', () => {
    const r = createRace(spanTrack([extra]), [], undefined, 3);
    while (r.me.s < 20 * M) step(r);
    step(r, ['R']);
    expect(r.me.lc).toBe(-1);
    while (r.me.s < 60 * M) step(r);
    step(r, ['R']);
    expect(r.me.to).toBe(EXTRA_LANE);
  });

  test('a lane that ends: you hit the cones once and merge toward the middle', () => {
    const r = createRace(spanTrack([narrow]), [], undefined, 0);
    while (r.me.s < 140 * M) step(r);
    const v = r.me.v;
    while (r.me.s < 170 * M) step(r);
    expect(r.log.filter((e) => e.k === 'cone')).toHaveLength(1);
    expect(r.me.v).toBeLessThan(v);
    expect(r.me.lane).toBe(1);
  });

  test("every day's lanes: on straights, clear of the corners; no hazard or crate where a lane is closed", () => {
    let extras = 0;
    let narrows = 0;
    for (let d = 0; d < 60; d++) {
      const t = makeTrack(`span-${d}`);
      for (const sp of t.spans) {
        if (sp.kind === 'extra') extras++;
        else narrows++;
        const g = segmentAt(t, sp.from);
        expect(g.kind).toBe('straight');
        expect(sp.to).toBeLessThanOrEqual(g.start + g.len - 25 * M);
        expect(sp.to).toBeGreaterThan(sp.from);
        for (const h of t.hazards) expect(laneOpen(t, h.at, h.lane)).toBe(true);
        for (const c of t.crates)
          for (const l of c.lanes) expect(laneOpen(t, c.at, l)).toBe(true);
      }
    }
    expect(extras).toBeGreaterThan(45);
    expect(narrows).toBeGreaterThan(35);
  });
});

describe('corners', () => {
  const hp = makeCorner('hairpin', 'R', 0, 'x');
  const IN = insideLane(hp);
  test('the inside lane is shorter and has the lowest safe speed', () => {
    expect(insideLane(hp)).toBe(LANES - 1);
    // Every step outward is longer and has a higher safe speed.
    for (let l = 1; l < LANES; l++) {
      expect(hp.laneLen[l] ?? 0).toBeLessThan(hp.laneLen[l - 1] ?? 0);
      expect(hp.safe[l] ?? 0).toBeLessThan(hp.safe[l - 1] ?? 0);
    }
  });

  const driveInto = (lane: number, brakeTo: number): Race => {
    const r = createRace(testTrack(), [], undefined, lane);
    const cornerAt = 300 * S_PER_M;
    while (r.me.s < cornerAt + 5 * S_PER_M) {
      const need =
        Math.floor((r.me.v * r.me.v - brakeTo * brakeTo) / (2 * BRAKE)) +
        r.me.v * 2;
      const brake =
        r.me.v > brakeTo && r.me.s < cornerAt && cornerAt - r.me.s <= need;
      step(r, brake && !r.me.brake ? ['B'] : !brake && r.me.brake ? ['b'] : []);
    }
    return r;
  };

  /** Lateral and speed every tick through the corner (and 60 m after). */
  const trace = (r: Race): { x: number[]; v: number[] } => {
    const out = { x: [lateral(r.me)], v: [r.me.v] };
    while (r.me.s < 300 * S_PER_M + hp.len + 60 * S_PER_M) {
      step(r, r.me.brake ? ['b'] : []);
      out.x.push(lateral(r.me));
      out.v.push(r.me.v);
    }
    return out;
  };
  const maxStep = (a: number[]): number =>
    Math.max(...a.slice(1).map((n, i) => Math.abs(n - (a[i] ?? n))));

  test('the throttle is on in corners: under the limit the car accelerates through it', () => {
    const entry = Math.floor(((hp.safe[IN] ?? 0) * 85) / 100);
    const r = driveInto(IN, entry);
    if (r.me.brake) step(r, ['b']);
    r.me.v = entry;
    const v0 = r.me.v;
    runTicks(r, 20);
    expect(segmentAt(r.track, r.me.s).kind).toBe('corner');
    expect(r.me.v).toBeGreaterThan(v0);
  });

  test('at the limit the car holds its lane', () => {
    const r = driveInto(IN, hp.safe[IN] ?? 0);
    const t = trace(r);
    expect(r.log.some((e) => e.k === 'verge')).toBe(false);
    // Barely over at most: a small drift, never a lane.
    expect(Math.max(...t.x.map((x) => Math.abs(x - IN * 100)))).toBeLessThan(
      50
    );
  });

  test('a little too fast: the car runs wide smoothly, then settles in a lane', () => {
    const r = driveInto(IN, Math.floor(((hp.safe[IN] ?? 0) * 115) / 100));
    const t = trace(r);
    expect(r.log.some((e) => e.k === 'slide')).toBe(true);
    // It drifted toward the outside (lower x on a right-hander), with no jumps.
    expect(Math.min(...t.x)).toBeLessThan(IN * 100 - 20);
    expect(maxStep(t.x)).toBeLessThanOrEqual(WIDE_MAX);
    // The tyres scrub speed off gradually, never all at once.
    expect(maxStep(t.v)).toBeLessThanOrEqual(SCRUB_MAX);
    // Back under the limit it settles in the middle of a lane, and stays on the road.
    expect(r.me.wide).toBe(0);
    expect(r.log.some((e) => e.k === 'verge')).toBe(false);
  });

  test('far too fast: it runs wide across the road onto the snow, which slows it hard', () => {
    const r = driveInto(IN, VMAX);
    const t = trace(r);
    expect(r.log.some((e) => e.k === 'verge')).toBe(true);
    expect(Math.min(...t.x)).toBeLessThan(-VERGE_AT);
    expect(maxStep(t.x)).toBeLessThanOrEqual(WIDE_MAX);
  });

  test('a car beside you on the outside stops the drift with a bump: never through it', () => {
    // A steady car in the lane outside yours, level with you into the hairpin, both too fast for your lane.
    const v = Math.floor(((hp.safe[IN] ?? 0) * 125) / 100);
    const from = 300 * S_PER_M - S_PER_M;
    const side = steadyRun('side', IN - 1, v, from, 2400);
    const r = createRace(testTrack(), [at(side)], undefined, IN);
    syncField(r);
    r.me.s = from;
    r.me.v = v;
    let bumped = false;
    for (let i = 0; i < 200; i++) {
      step(r);
      const p = r.pos[0];
      if (r.log.some((e) => e.k === 'bump')) bumped = true;
      if (p && Math.abs(p.s - r.me.s) < CAR_LEN)
        expect(Math.abs(p.x - lateral(r.me))).toBeGreaterThanOrEqual(
          100 - BUMP_AT
        );
    }
    expect(bumped).toBe(true);
  });

  test('running wide costs time over a clean line, even into the faster outer lane', () => {
    const finish = (lane: number, brakeTo: number): number => {
      const r = driveInto(lane, brakeTo);
      while (r.me.s < 300 * S_PER_M + hp.len + 100 * S_PER_M)
        step(r, r.me.brake ? ['b'] : []);
      return r.tick;
    };
    // Flat out into the inside lane ends up in the outside lane: slower than taking it cleanly.
    const OUT = LANES - 1 - IN;
    expect(finish(IN, VMAX)).toBeGreaterThan(finish(OUT, hp.safe[OUT] ?? 0));
    expect(finish(IN, VMAX)).toBeGreaterThan(finish(IN, hp.safe[IN] ?? 0));
  });

  test('corners open up: the car accelerates out of the second half on the limit', () => {
    const r = driveInto(IN, hp.safe[IN] ?? 0);
    if (r.me.brake) step(r, ['b']);
    while (r.me.s < 300 * S_PER_M + Math.floor(hp.len / 2)) step(r);
    const atApex = r.me.v;
    while (r.me.s < 300 * S_PER_M + hp.len - S_PER_M) step(r);
    expect(r.me.v).toBeGreaterThan(Math.floor((atApex * 115) / 100));
    expect(r.log.some((e) => e.k === 'slide')).toBe(false);
  });
});

describe('the racing line', () => {
  const hp = makeCorner('hairpin', 'R', 300 * S_PER_M, 'x');
  const IN = insideLane(hp);
  const OUT = LANES - 1 - IN;
  const half = Math.floor(hp.len / 2);
  const W = (LANES - 1) * 100;

  test('grip is the same on every lap (lap position, not race position)', () => {
    const tr = testTrack();
    const p = hp.start + 10 * S_PER_M;
    // The second half's opening up is measured from the corner, so turn-in is just the lane's grip.
    expect(gripAt(hp, 100, p)).toBe(hp.safe[1]);
    const r = createRace(tr, [], undefined, IN);
    r.me.s = tr.lapLen + hp.start + 5 * S_PER_M;
    r.me.v = Math.floor(((hp.safe[IN] ?? 0) * 110) / 100);
    step(r);
    // Over the limit on lap 2 as on lap 1: it runs wide.
    expect(r.me.drift).toBeGreaterThan(0);
  });

  test('crossing in before the apex earns grip; staying in after it, the credit fades by the exit', () => {
    const from = inward(hp, OUT * 100);
    expect(from).toBe(0);
    // Before the apex: how far in you've come since turn-in.
    expect(lineCredit(hp, from, W, W, hp.start + 10)).toBe(W);
    expect(lineCredit(hp, from, 0, 0, hp.start + 10)).toBe(0);
    // Turning in from the inside lane earns nothing.
    expect(lineCredit(hp, W, W, W, hp.start + 10)).toBe(0);
    // After the apex, still on the inside: it fades to nothing at the exit.
    expect(lineCredit(hp, from, W, W, hp.start + half)).toBe(W);
    expect(lineCredit(hp, from, W, W, hp.start + hp.len)).toBe(0);
    // Unwinding back out keeps it.
    expect(lineCredit(hp, from, W, 0, hp.start + hp.len)).toBe(W);
    // The full swing raises the inside lane's grip by the corner's bonus.
    expect(lineGrip(hp, IN * 100, hp.start + 10, W)).toBeGreaterThan(
      Math.floor(((hp.safe[IN] ?? 0) * 140) / 100)
    );
  });

  test('over the limit, a swipe toward the inside waits for the grip', () => {
    const r = createRace(testTrack(), [], undefined, OUT);
    r.me.s = hp.start + S_PER_M;
    r.me.v = Math.floor(((hp.safe[OUT] ?? 0) * 140) / 100);
    step(r, [IN > OUT ? 'R' : 'L']);
    const lc = r.me.lc;
    expect(lc).toBeGreaterThanOrEqual(0);
    runTicks(r, 5);
    // Still far over: the change hasn't moved on.
    expect(r.me.lc).toBe(lc);
  });

  /** A solo run through the test hairpin with a driver: ticks to 100 m past the exit. */
  const through = (skill: Parameters<typeof makeDriver>[1]): number => {
    const tr = testTrack();
    const r = createRace(tr, [], undefined, skill.plan[0] ?? 1);
    const d = makeDriver(
      tr,
      { ...skill, lineFaith: 100, lineSlop: 0 },
      'through'
    );
    while (r.me.s < hp.start + hp.len + 100 * S_PER_M) step(r, d(r));
    return r.tick;
  };

  test('outside, in to the apex and back out beats every single lane', () => {
    const tr = testTrack();
    const { lines } = findLines(tr);
    const line = lines[0];
    expect(line).toBeDefined();
    if (!line) return;
    expect(line.entry).not.toBe(IN);
    expect(line.apex).toBe(IN);
    const onLine = through(
      tierSkill('expert', lapPlan([line.entry]), perRace(lines, null))
    );
    for (let l = 0; l < LANES; l++)
      expect(onLine).toBeLessThan(
        through(tierSkill('expert', constPlan(tr, l)))
      );
  });

  test("the day's lines are the same every time, stay on the road and brake before turn-in", () => {
    const tr = makeTrack('2026-11-30');
    const a = findLines(tr);
    const b = findLines(tr);
    expect(b).toEqual(a);
    const cs = corners(tr);
    expect(a.lines.length).toBe(cs.length);
    a.guides.forEach((g, k) => {
      const c = cs[k];
      if (!c) return;
      // Shown only where it asks for something (a corner taken flat in one lane shows nothing).
      if (g.path.length === 0) return;
      expect(g.path.length).toBeGreaterThan(3);
      for (const p of g.path) {
        expect(p.x).toBeGreaterThanOrEqual(-VERGE_AT);
        expect(p.x).toBeLessThanOrEqual(W + VERGE_AT);
      }
      if (g.brakeFrom >= 0) {
        expect(g.brakeFrom).toBeLessThanOrEqual(g.brakeTill);
        // Before turn-in (within a tick's travel: the press lands at the start of the next tick).
        expect(g.brakeFrom).toBeLessThan(c.start + S_PER_M);
      }
    });
    // The slowest corner needs the brakes, and its line starts only just before them.
    const slowest = Math.min(...cs.map((c) => Math.min(...c.safe)));
    const hi = cs.findIndex((c) => Math.min(...c.safe) === slowest);
    const hg = a.guides[hi];
    expect(hg?.brakeFrom ?? -1).toBeGreaterThanOrEqual(0);
    const firstS = hg?.path[0]?.s ?? 0;
    expect((hg?.brakeFrom ?? 0) - firstS).toBeLessThanOrEqual(55 * S_PER_M);
  });
});

describe('the solid field', () => {
  test('a slower car ahead: you run into it, bounce off, then sit behind it at its speed', () => {
    const slow = steadyRun('slow', 1, 15_000, 40 * S_PER_M, 1200);
    const r = createRace(testTrack(), [at(slow)]);
    // Hit from behind, it's pushed ahead of its recording; you bounce off.
    while (r.log.every((e) => e.k !== 'contact')) step(r);
    expect(r.rv[0]?.push).toBeGreaterThan(0);
    runTicks(r, 700 - r.tick);
    expect(r.rv[0]?.lag).toBeLessThan(0);
    expect(r.log.filter((e) => e.k === 'contact')).toHaveLength(1);
    const p = r.pos[0];
    expect(p).toBeDefined();
    expect(r.me.blockedBy).toBe(0);
    expect(r.me.s).toBeLessThanOrEqual((p?.s ?? 0) - CAR_LEN);
    expect(r.me.v).toBe(15_000);
    expect(r.blockedTicks).toBeGreaterThan(100);
  });

  test('swiping into a car alongside: doors touch, you both lose time, you stay in your lane', () => {
    // A slow car 20 m up the road in lane 0 (solid: it never started on our spot).
    const side = steadyRun('side', 0, 4_000, 20 * S_PER_M, 1200);
    const slow = steadyRun('slow', 1, 25_000, 60 * S_PER_M, 1200);
    const r = createRace(testTrack(), [at(side), at(slow)]);
    while (Math.abs((r.pos[0]?.s ?? 0) - r.me.s) >= CAR_LEN / 2) step(r);
    const v = r.me.v;
    step(r, ['L']);
    expect(r.me.lc).toBe(-1);
    expect(r.me.lane).toBe(1);
    expect(r.me.v).toBeLessThan(v);
    expect(r.log.filter((e) => e.k === 'contact' && e.car === 0)).toHaveLength(
      1
    );
    expect(r.rv[0]?.knock).toBeGreaterThan(0);
    // Swiping again straight away doesn't cost you twice; the other way is clear.
    step(r, ['L']);
    expect(r.log.filter((e) => e.k === 'contact')).toHaveLength(1);
    runTicks(r, 20);
    step(r, ['R']);
    expect(r.me.to).toBe(2);
  });

  test('a car that runs into you from behind: you are shoved forward, it is knocked back', () => {
    const fast = steadyRun('fast', 1, 30_000, -30 * S_PER_M, 1200);
    const r = createRace(testTrack(), [at(fast)]);
    // You crawl (braking) so it catches you fast.
    step(r, ['B']);
    while (r.log.every((e) => e.k !== 'rammed') && r.tick < 600) step(r);
    expect(r.log.some((e) => e.k === 'rammed' && e.car === 0)).toBe(true);
    expect(r.rv[0]?.knock).toBeGreaterThan(0);
    expect((r.pos[0]?.s ?? 0) + CAR_LEN).toBeLessThanOrEqual(r.me.s);
  });

  test('nobody leaves the grid towed: no drafting in the first 2.5 s', () => {
    // A car 6 m ahead in our lane from the start (closer than any grid slot would ever put it).
    const ahead = steadyRun('ahead', 1, 32_000, 10 * S_PER_M, 1200);
    const r = createRace(testTrack(), [at(ahead)], undefined, 1);
    let early = 0;
    while (r.tick < DRAFT_FROM_TICK) {
      step(r);
      if (r.me.draftOf >= 0) early++;
    }
    expect(early).toBe(0);
    expect(r.me.meter).toBe(0);
  });

  test('a faster car that catches you from behind pulls out and passes: never through you', () => {
    const fast = steadyRun('fast', 1, 31_000, -30 * S_PER_M, 1200);
    const r = createRace(testTrack(), [at(fast)]);
    let wasBehind = false;
    for (let i = 0; i < 400; i++) {
      step(r);
      const p = r.pos[0];
      if (!p) continue;
      if (p.s < r.me.s) wasBehind = true;
      const lane = [0, 1, 2, 3].find(
        (l) => occupies(p.x, l) && occupies(lateral(r.me), l)
      );
      if (lane !== undefined)
        expect(Math.abs(p.s - r.me.s)).toBeGreaterThanOrEqual(CAR_LEN);
    }
    expect(wasBehind).toBe(true);
    expect(r.pos[0]?.s ?? 0).toBeGreaterThan(r.me.s);
    expect(r.blockedTicks).toBe(0);
  });
});

describe('drafting and the slingshot', () => {
  /**
   * A car at 30 m/s with us 6 m behind it, matching its speed, on the long straight, once the
   * no-draft start window is over (the race starts at tick DRAFT_FROM_TICK).
   */
  const setup = (drafting = true): Race => {
    const lead = steadyRun(
      'lead',
      1,
      30_000,
      50 * S_PER_M - 30_000 * DRAFT_FROM_TICK,
      1500 + DRAFT_FROM_TICK
    );
    const r = createRace(testTrack(), [at(lead)], { drafting, blocking: true });
    r.tick = DRAFT_FROM_TICK;
    syncField(r);
    r.me.s = 50 * S_PER_M - CAR_LEN - 6 * S_PER_M;
    r.me.v = 30_000;
    return r;
  };

  test('within two car lengths behind a car on a straight you gain speed and charge the meter', () => {
    const r = setup();
    let peakV = 0;
    for (let i = 0; i < 100; i++) {
      step(r);
      const gap = (r.pos[0]?.s ?? 0) - CAR_LEN - r.me.s;
      if (r.me.draftOf === 0) expect(gap).toBeLessThanOrEqual(DRAFT_RANGE);
      peakV = Math.max(peakV, r.me.v);
    }
    expect(r.draftTicks).toBeGreaterThan(60);
    expect(r.me.meter).toBe(METER_MAX);
    expect(peakV).toBeGreaterThan(VMAX);
    // Without drafting the meter never charges and the car tops out at VMAX.
    const off = setup(false);
    runTicks(off, 100);
    expect(off.me.meter).toBe(0);
    expect(off.me.v).toBeLessThanOrEqual(VMAX);
  });

  test('changing lane fires the slingshot as a short burst', () => {
    const fire = (sling: boolean): number => {
      const r = setup();
      runTicks(r, 100);
      expect(r.me.meter).toBe(METER_MAX);
      if (!sling) r.me.meter = SLING_MIN - 1;
      step(r, ['L']);
      if (sling) {
        expect(r.me.boostT).toBeGreaterThan(0);
        expect(r.me.meter).toBe(0);
        expect(r.log.some((e) => e.k === 'sling')).toBe(true);
      } else expect(r.me.boostT).toBe(0);
      runTicks(r, 90);
      return r.me.s;
    };
    expect(fire(true)).toBeGreaterThan(fire(false) + 3 * S_PER_M);
  });

  test('no draft without a car ahead', () => {
    const r = createRace(testTrack(), []);
    runTicks(r, 500);
    expect(r.draftTicks).toBe(0);
    expect(r.me.v).toBe(VMAX);
  });
});

describe('recordings', () => {
  test('playing a recording back reproduces the recorded time', () => {
    const track = makeTrack('dec-07');
    const day = simulateDay(track, 5);
    for (const rec of [...day.house, ...day.pool]) {
      expect(playedFinishTick(rec, track.raceLen)).toBe(rec.finishTick);
    }
  });

  test('a run raced against a field replays to the same time against that field', () => {
    const track = makeTrack('dec-08');
    const day = simulateDay(track, 10);
    const field = chooseField(day.pool, day.house, 62_000);
    const placed = placeField(field);
    const live = runRace(
      track,
      placed,
      makeDriver(track, tierSkill('quick', cachedExpertPlan(track)), 'me'),
      undefined,
      1
    );
    const rec = toRecording(live, 'me', 'me', false);
    const again = replayInputs(track, placeField(field), rec.inputs, 1);
    expect(again.me.timeMs).toBe(rec.timeMs);
    expect(again.blockedTicks).toBe(live.blockedTicks);
    expect(again.draftTicks).toBe(live.draftTicks);
  });

  test('recordings are sampled at 10 Hz', () => {
    const track = makeTrack('dec-09');
    const [rec] = houseDrivers(track);
    expect(rec).toBeDefined();
    if (!rec) return;
    expect(rec.s.length).toBe(Math.ceil(rec.finishTick / SAMPLE_EVERY) + 1);
  });
});

describe('choosing the field', () => {
  const track = makeTrack('dec-10');
  const day = simulateDay(track, 40);

  test('an empty pool is all house drivers', () => {
    const f = chooseField([], day.house, 62_000);
    expect(f).toHaveLength(FIELD_SIZE);
    expect(f.every((r) => r.house)).toBe(true);
  });

  test('a pool of 3 is topped up with the house drivers closest to your pace', () => {
    const pool = day.pool.slice(0, 3);
    const pace = 63_000;
    const f = chooseField(pool, day.house, pace);
    expect(f).toHaveLength(FIELD_SIZE);
    expect(f.filter((r) => !r.house)).toHaveLength(3);
    const chosenHouse = f
      .filter((r) => r.house)
      .map((r) => Math.abs(r.timeMs - pace));
    const leftOut = day.house
      .filter((h) => !f.includes(h))
      .map((r) => Math.abs(r.timeMs - pace));
    expect(Math.max(...chosenHouse)).toBeLessThanOrEqual(Math.min(...leftOut));
  });

  test('a pool of 40 gives the 7 runs closest to your pace, spaced apart, and no house drivers', () => {
    const pace = 63_500;
    const f = chooseField(day.pool, day.house, pace);
    expect(f).toHaveLength(FIELD_SIZE);
    expect(f.every((r) => !r.house)).toBe(true);
    // Every run left out is either further from the pace than the furthest chosen, or a near-duplicate.
    const worst = Math.max(...f.map((r) => Math.abs(r.timeMs - pace)));
    for (const r of day.pool.filter((x) => !f.includes(x))) {
      const dupe = f.some(
        (c) => Math.abs(c.timeMs - r.timeMs) < FIELD_SPACING_MS
      );
      expect(dupe || Math.abs(r.timeMs - pace) >= worst).toBe(true);
    }
    const times = f.map((r) => r.timeMs).sort((a, b) => a - b);
    for (let i = 1; i < times.length; i++)
      expect((times[i] ?? 0) - (times[i - 1] ?? 0)).toBeGreaterThanOrEqual(
        FIELD_SPACING_MS
      );
  });

  test('the grid: nobody in your lane, the 2 fastest alongside, the slowest 3 a row ahead', () => {
    for (let lane = 0; lane < LANES; lane++) {
      const placed = placeField(chooseField(day.pool, day.house, 63_500), lane);
      const fx = placed.map((p) => p.fromX);
      expect(fx).not.toContain(lane * 100);
      expect(placed.slice(0, 2).every((p) => p.offset === 0)).toBe(true);
      expect(placed.slice(2).every((p) => p.offset === ROW_GAP)).toBe(true);
      expect(new Set(placed.slice(2).map((p) => p.fromX)).size).toBe(3);
      // Faster runs at the back.
      for (let i = 1; i < placed.length; i++)
        expect(placed[i]?.rec.timeMs ?? 0).toBeGreaterThanOrEqual(
          placed[i - 1]?.rec.timeMs ?? 0
        );
      for (const p of placed) {
        expect(p.delay).toBe(Math.floor(p.offset / VMAX));
        expect(placedPos(p, p.delay).x).toBe(p.fromX);
        expect(placedPos(p, p.delay + MERGE_TICKS).x).toBe(
          playback(p.rec, MERGE_TICKS).x
        );
      }
    }
    // The Race of Champions: the 4 fastest on the front row, one per lane; the 5th a row behind.
    const champs = placeField(day.pool.slice(0, 5));
    expect(champs.slice(0, 4).every((p) => p.offset === ROW_GAP)).toBe(true);
    expect(new Set(champs.slice(0, 4).map((p) => p.fromX)).size).toBe(4);
    expect(champs[4]?.offset).toBe(0);
  });

  test('the grid is behind the start line, and crossing it is not a lap', () => {
    const track = makeTrack('dec-04');
    const placed = placeField(day.pool.slice(0, 5), 1);
    const r = createRace(track, placed, undefined, 1);
    expect(r.me.s).toBe(-START_BACK);
    expect(r.pos.every((p) => p.s < 0)).toBe(true);
    expect(r.pos.every((p) => p.s <= -START_BACK + ROW_GAP)).toBe(true);
    while (r.me.s < 20 * S_PER_M) step(r);
    expect(r.log.some((e) => e.k === 'lap')).toBe(false);
    expect(day.pool.every((rec) => rec.s[0] === -START_BACK)).toBe(true);
  });

  test('rivals: one for every 4 who raced, near your pace, at most one from the top 5', () => {
    expect([0, 1, 4, 5, 8, 9, 16, 17, 40].map(rivalSlots)).toEqual([
      0, 1, 1, 2, 2, 3, 4, 5, 5,
    ]);
    const pool = day.pool;
    const pace = 66_000;
    const top5 = new Set(topRuns(pool, 5).map((r) => r.id));
    for (const seed of ['a', 'b', 'c', 'd', 'e']) {
      const r = pickRivals(pool, pace, seed);
      expect(r).toHaveLength(rivalSlots(pool.length));
      expect(r.filter((x) => top5.has(x.id)).length).toBeLessThanOrEqual(1);
      expect(new Set(r.map((x) => x.id)).size).toBe(r.length);
    }
    // The same seed, the same rivals; different attempts, different ones (at least once).
    const ids = (s: string) =>
      pickRivals(pool, pace, s)
        .map((x) => x.id)
        .join();
    expect(ids('a')).toBe(ids('a'));
    expect(
      new Set(['a', 'b', 'c', 'd', 'e', 'f'].map(ids)).size
    ).toBeGreaterThan(1);
    // Near your pace: never the 5 runs furthest from it.
    const far = [...pool]
      .sort((a, b) => Math.abs(b.timeMs - pace) - Math.abs(a.timeMs - pace))
      .slice(0, 5)
      .map((x) => x.id);
    expect(pickRivals(pool, pace, 'a').some((x) => far.includes(x.id))).toBe(
      false
    );
  });

  test('few raced: one rival, bots fill the rest', () => {
    const few = day.pool.slice(0, 4);
    const f = chooseField(pickRivals(few, 63_500, 'x'), day.house, 63_500);
    expect(f.filter((r) => !r.house)).toHaveLength(1);
    expect(f).toHaveLength(FIELD_SIZE);
  });
});

describe('circuits', () => {
  test('every lap has a slow corner, and its paired bends lead straight into each other', () => {
    for (const seed of ['dec-01', 'dec-02', 'dec-03', 'dec-04', 'dec-05']) {
      const tr = makeTrack(seed);
      const cs = corners(tr);
      expect(
        cs.some((c) =>
          ['hairpin', 'chicane', 'double', 'medium'].includes(c.type)
        )
      ).toBe(true);
      // Esses, chicanes and kinks come in opposite pairs, a double apex in a same-way pair, close.
      const paired: CornerKind[] = ['esse', 'chicane', 'kink', 'double'];
      for (const kind of paired) {
        const pair = cs.filter((c) => c.type === kind);
        expect(pair.length % 2).toBe(0);
        for (let i = 0; i + 1 < pair.length; i += 2) {
          const a = pair[i];
          const b = pair[i + 1];
          if (!a || !b) continue;
          if (kind === 'double') expect(a.dir).toBe(b.dir);
          else expect(a.dir).not.toBe(b.dir);
          expect(b.start - (a.start + a.len)).toBeLessThanOrEqual(35 * S_PER_M);
        }
      }
    }
  });

  test('every day builds a closed circuit of 380–650 m with a crate row; every layout shows up', () => {
    const seen = new Set<string>();
    for (let d = 1; d <= 60; d++) {
      const seed = `2027-${String(1 + Math.floor((d - 1) / 30)).padStart(2, '0')}-${String(((d - 1) % 30) + 1).padStart(2, '0')}`;
      const tr = makeTrack(seed);
      const types = tr.segments.flatMap((g) =>
        g.kind === 'corner' ? [g.type] : []
      );
      for (const t of types) seen.add(t);
      expect(types.length).toBeGreaterThanOrEqual(4);
      expect(tr.crates).toHaveLength(1);
      expect(tr.lapLen / S_PER_M).toBeGreaterThanOrEqual(380);
      expect(tr.lapLen / S_PER_M).toBeLessThanOrEqual(650);
      // Closed: integrating the heading round the lap comes back to the start (within 5 cm).
      let x = 0;
      let y = 0;
      let h = 0;
      for (const g of tr.segments) {
        const len = g.len / S_PER_M;
        const n = Math.max(1, Math.ceil(len / 0.25));
        const k =
          g.kind === 'corner'
            ? (((g.degrees * Math.PI) / 180) * (g.dir === 'R' ? 1 : -1)) / len
            : 0;
        for (let i = 0; i < n; i++) {
          const hm = h + (k * len) / n / 2;
          x += (Math.sin(hm) * len) / n;
          y -= (Math.cos(hm) * len) / n;
          h += (k * len) / n;
        }
      }
      expect(Math.hypot(x, y)).toBeLessThan(0.05);
      expect(Math.abs(Math.abs(h) - 2 * Math.PI)).toBeLessThan(1e-9);
    }
    // Over two months, every kind of corner turns up.
    for (const k of [
      'hairpin',
      'carousel',
      'esse',
      'chicane',
      'double',
      'sweeper',
      'kink',
      'medium',
    ])
      expect(seen.has(k)).toBe(true);
  });
});

describe('items', () => {
  const crateTrack = (): Track => ({
    ...testTrack(),
    crates: [{ at: 100 * S_PER_M, lanes: [1, 2] }],
  });
  /** A long straight (no braking to give time back), with hazards. */
  const longTrack = (hazards: Track['hazards'] = []): Track => {
    const st: Straight = {
      kind: 'straight',
      start: 0,
      len: 1500 * S_PER_M,
      name: 'long',
    };
    const hp = makeCorner('hairpin', 'R', st.len, 'Far hairpin');
    const lapLen = st.len + hp.len;
    return {
      ...testTrack(),
      segments: [st, hp],
      lapLen,
      raceLen: lapLen * 3,
      hazards,
    };
  };
  const toTick = (r: Race, tick: number): number => {
    while (r.tick < tick) step(r);
    return r.me.s;
  };

  test('driving through a box lane gives an item; other lanes miss it', () => {
    const inLane = createRace(crateTrack(), [], undefined, 1, 'luck');
    runTicks(inLane, 400);
    expect(ITEM_KINDS).toContain(inLane.me.item);
    expect(inLane.log.some((e) => e.k === 'crate')).toBe(true);
    const outside = createRace(crateTrack(), [], undefined, 0, 'luck');
    runTicks(outside, 400);
    expect(outside.me.item).toBeNull();
  });

  test('the odds follow the traffic: a car right ahead makes a Ghost likely, one behind a trap or oil', () => {
    const share = (field: Placed[], lane: number): number => {
      let ghosts = 0;
      for (let k = 0; k < 600; k++) {
        const r = createRace(testTrack(), field, undefined, lane, `odds${k}`);
        if (pickItem(r, -1, 'box') === 'ghost') ghosts++;
      }
      return ghosts / 600;
    };
    const ahead = steadyRun('ahead', 1, 0, -START_BACK + 2 * CAR_LEN, 600);
    const behind = steadyRun('behind', 1, 0, -START_BACK - 2 * CAR_LEN, 600);
    expect(share([at(ahead)], 1)).toBeGreaterThan(0.5);
    expect(share([at(behind)], 1)).toBeLessThan(0.18);
    const open = share([], 1);
    expect(open).toBeGreaterThan(0.26);
    expect(open).toBeLessThan(0.42);
  });

  test('a race replays exactly from its inputs and luck; another luck plays out differently', () => {
    const track = makeTrack('dec-04');
    const day = simulateDay(track, 12);
    const field = placeField(day.pool.slice(0, 5));
    const drive = (): ReturnType<typeof makeDriver> =>
      makeDriver(
        track,
        tierSkill('quick', cachedExpertPlan(track)),
        'item-replay'
      );
    const r = runRace(track, field, drive(), undefined, 1, 'luck-a');
    const rec = toRecording(r, 'me-1', 'you', false);
    expect(rec.luck).toBe('luck-a');
    const again = replayInputs(
      track,
      field,
      rec.inputs,
      1,
      undefined,
      'luck-a'
    );
    expect(again.me.timeMs).toBe(r.me.timeMs);
    expect(again.drops).toEqual(r.drops);
    const other = runRace(track, field, drive(), undefined, 1, 'luck-b');
    const items = (x: Race): string =>
      JSON.stringify(
        x.log.filter((e) => e.what).map((e) => [e.k, e.car, e.what])
      );
    expect(items(other)).not.toBe(items(r));
  });

  test('a trap or oil is dropped a car length behind you, in your lane, once', () => {
    const r = createRace(testTrack(), [], undefined, 2);
    runTicks(r, 200);
    r.me.item = 'oil';
    const sAt = r.me.s;
    step(r, ['T']);
    step(r, ['T']);
    expect(r.drops).toHaveLength(1);
    expect(r.drops[0]).toMatchObject({ kind: 'oil', by: -1, lane: 2 });
    expect(r.drops[0]?.s).toBe(sAt - CAR_LEN);
    expect(r.me.item).toBeNull();
  });

  test('a Ghost drives through a slower car, never drafts, and is solid again only once clear', () => {
    const slow = steadyRun('slow', 1, 14_000, 60 * S_PER_M, 4000);
    const r = createRace(testTrack(), [at(slow)], undefined, 1);
    r.me.item = 'ghost';
    while ((r.rv[0]?.s ?? 0) - r.me.s > 3 * CAR_LEN) step(r);
    step(r, ['T']);
    expect(r.me.ghostT).toBeGreaterThan(0);
    let wasGhost = true;
    for (let t = 0; t < 300; t++) {
      step(r);
      const v = r.rv[0];
      if (r.me.ghostT > 0) expect(r.me.draftOf).toBe(-1);
      if (wasGhost && r.me.ghostT === 0 && v) {
        // It ends clear of the car (or at its limit).
        const inside = Math.abs(v.s - r.me.s) < CAR_LEN && v.lane === r.me.lane;
        expect(inside && r.me.ghostMax > 0).toBe(false);
      }
      wasGhost = r.me.ghostT > 0;
    }
    expect(r.me.s).toBeGreaterThan((r.rv[0]?.s ?? 0) + CAR_LEN);
    expect(r.log.some((e) => e.k === 'contact' || e.k === 'blocked')).toBe(
      false
    );
    expect(r.me.ghostT).toBe(0);
  });

  test('a Ghost drives through cones, oil and a trap; the trap stays for the next car', () => {
    const r = createRace(
      longTrack([
        { kind: 'cone', lane: 1, at: 300 * S_PER_M, len: S_PER_M },
        { kind: 'oil', lane: 1, at: 310 * S_PER_M, len: 6 * S_PER_M },
      ]),
      [],
      undefined,
      1
    );
    r.drops.push({
      kind: 'trap',
      by: 0,
      s: 320 * S_PER_M,
      lane: 1,
      t: 0,
      hit: false,
    });
    r.me.item = 'ghost';
    while (r.me.s < 295 * S_PER_M) step(r);
    const v = r.me.v;
    step(r, ['T']);
    while (r.me.s < 330 * S_PER_M) {
      expect(r.me.ghostT).toBeGreaterThan(0);
      step(r);
    }
    expect(
      r.log.some((e) => e.k === 'cone' || e.k === 'oil' || e.k === 'trap')
    ).toBe(false);
    expect(r.me.lane).toBe(1);
    expect(r.me.v).toBeGreaterThanOrEqual(v);
    expect(r.drops[0]?.hit).toBe(false);
  });

  test('oil slides you a lane toward the middle and locks the steering; a car alongside stops the slide', () => {
    const oil = (lane: number): Track =>
      longTrack([{ kind: 'oil', lane, at: 300 * S_PER_M, len: 6 * S_PER_M }]);
    for (const [from, to] of [
      [0, 1],
      [1, 2],
      [2, 1],
      [3, 2],
    ] as const) {
      const r = createRace(oil(from), [], undefined, from);
      while (!r.log.some((e) => e.k === 'oil')) step(r);
      expect(r.me.lockT).toBeGreaterThan(0);
      expect(r.me.to).toBe(to);
      // Steering does nothing until you're through.
      step(r, [from < to ? 'L' : 'R']);
      expect(r.me.to).toBe(to);
      runTicks(r, 60);
      expect(r.me.lane).toBe(to);
    }
    // Blocked: a car alongside in lane 1 where you hit the oil.
    const probe = createRace(oil(0), [], undefined, 0);
    while (!probe.log.some((e) => e.k === 'oil')) step(probe);
    const side = steadyRun(
      'side',
      1,
      probe.me.v,
      probe.me.s - probe.me.v * probe.tick,
      4000
    );
    const r = createRace(oil(0), [at(side)], undefined, 0);
    while (!r.log.some((e) => e.k === 'oil')) step(r);
    expect(r.log.some((e) => e.k === 'contact')).toBe(true);
    runTicks(r, 60);
    expect(r.me.lane).toBe(0);
  });

  test('a hit costs a rival a little under what it costs you', () => {
    const clean = toTick(createRace(longTrack(), [], undefined, 1), 1500);
    const lost = (r: Race): number => clean - toTick(r, 1500);
    const coned = createRace(
      longTrack([{ kind: 'cone', lane: 1, at: 300 * S_PER_M, len: S_PER_M }]),
      [],
      undefined,
      1
    );
    const trapped = createRace(longTrack(), [], undefined, 1);
    trapped.drops.push({
      kind: 'trap',
      by: 0,
      s: 300 * S_PER_M,
      lane: 1,
      t: 0,
      hit: false,
    });
    for (const [r, lag] of [
      [coned, RIVAL_CONE_LAG],
      [trapped, RIVAL_TRAP_LAG],
    ] as const) {
      const mine = lost(r);
      expect(lag).toBeLessThan(mine);
      expect(lag).toBeGreaterThan(mine * 0.6);
    }
  });

  test('a rival pushed off its recorded line into cones drops back; on its recorded line it is not charged twice', () => {
    const cone = longTrack([
      { kind: 'cone', lane: 1, at: 300 * S_PER_M, len: S_PER_M },
    ]);
    // Recorded in lane 1: the cones are in its pace already.
    const onLine = createRace(
      cone,
      [at(steadyRun('a', 1, 28_000, 0, 3000))],
      undefined,
      3
    );
    runTicks(onLine, 900);
    expect(onLine.log.some((e) => e.k === 'rvHit')).toBe(false);
    // Recorded in lane 2, moved into lane 1 just before the cones.
    const off = createRace(
      cone,
      [at(steadyRun('b', 2, 28_000, 0, 3000))],
      undefined,
      3
    );
    while ((off.rv[0]?.s ?? 0) < 300 * S_PER_M - 3 * 28_000) step(off);
    const v = off.rv[0];
    if (!v) throw new Error('no rival');
    v.lane = 1;
    v.to = 1;
    runTicks(off, 300);
    expect(
      off.log.some((e) => e.k === 'rvHit' && e.car === 0 && e.what === 'cone')
    ).toBe(true);
    expect(v.lag).toBeGreaterThanOrEqual(RIVAL_CONE_LAG);
  });

  test('a rival drives through a box and uses its item', () => {
    const r = createRace(
      crateTrack(),
      [at(steadyRun('boxer', 1, 25_000, 0, 6000))],
      undefined,
      3,
      'rival-box'
    );
    runTicks(r, 900);
    expect(
      r.log.some((e) => (e.k === 'rvDrop' || e.k === 'rvGhost') && e.car === 0)
    ).toBe(true);
  });

  test("your trap spins a rival behind you; a rival's trap that hits you counts for its car's day", () => {
    const chaser = steadyRun('chaser', 1, 20_000, -30 * S_PER_M, 6000);
    const mine = createRace(testTrack(), [at(chaser)], undefined, 1);
    runTicks(mine, 240);
    mine.me.item = 'trap';
    step(mine, ['T']);
    runTicks(mine, 400);
    expect(
      mine.log.some((e) => e.k === 'spun' && e.car === 0 && e.what === 'trap')
    ).toBe(true);
    expect(mine.rv[0]?.lag ?? 0).toBeGreaterThan(RIVAL_TRAP_LAG / 2);

    const leader = steadyRun('leader', 1, 18_000, 50 * S_PER_M, 6000);
    const theirs = createRace(testTrack(), [at(leader)], undefined, 1);
    const v = theirs.rv[0];
    if (!v) throw new Error('no rival');
    v.item = 'trap';
    v.useAt = 0;
    runTicks(theirs, 400);
    expect(theirs.log.some((e) => e.k === 'trap' && e.car === 0)).toBe(true);
    expect(itemHits(theirs, 0)).toBe(1);
  });

  test('over a day, drivers pick up and use items', () => {
    const day = simulateDay(makeTrack('dec-02'), 30);
    const used = day.pool.filter((r) =>
      r.fx.some((e) => e.k === 'drop' || e.k === 'ghost')
    );
    expect(used.length).toBeGreaterThan(10);
  });
});

describe('rivals are solid traffic', () => {
  /** Two cars overlap when they sit in a common lane and less than a car length apart. */
  const overlapping = (
    a: { s: number; x: number },
    b: { s: number; x: number }
  ): boolean =>
    Math.abs(a.s - b.s) < CAR_LEN &&
    Array.from({ length: LANES }, (_, l) => l).some(
      (l) => occupies(a.x, l) && occupies(b.x, l)
    );

  type Check = {
    overlaps: string[];
    earlyMoves: number;
    unfinished: number;
    refusedFromBehind: number;
    races: number;
  };

  /** Full bot races on several days, grids and skills; every tick checked. */
  const drive = (): Check => {
    const out: Check = {
      overlaps: [],
      earlyMoves: 0,
      unfinished: 0,
      refusedFromBehind: 0,
      races: 0,
    };
    const tiers: SkillTier[] = ['rookie', 'club', 'quick', 'expert'];
    for (const seed of [
      'dec-01',
      'dec-02',
      'dec-04',
      'dec-06',
      'nov-13',
      'nov-14',
    ]) {
      const track = makeTrack(seed);
      const day = simulateDay(track, 16);
      const plan = cachedExpertPlan(track);
      for (let lane = 0; lane < LANES; lane++) {
        const tier = tiers[lane] ?? 'club';
        const recs = chooseField(
          pickRivals(day.pool, 63_000, `${seed}-${lane}`),
          day.house,
          63_000
        );
        const r = createRace(track, placeField(recs, lane), undefined, lane);
        const driver = makeDriver(
          track,
          tierSkill(tier, plan),
          `${seed}-${lane}`
        );
        const lanes = r.rv.map((v) => v.lane);
        let logged = 0;
        while (
          r.tick < MAX_TICKS &&
          (r.me.finishTick < 0 || r.rv.some((v) => v.s < track.raceLen))
        ) {
          const beforeS = r.rv.map((v) => v.s);
          const meBefore = r.me.s;
          step(r, r.me.finishTick < 0 ? driver(r) : []);
          for (const e of r.log.slice(logged)) {
            if (
              e.k === 'refused' &&
              (beforeS[e.car] ?? 0) - meBefore <= -CAR_LEN
            )
              out.refusedFromBehind++;
          }
          logged = r.log.length;
          // Ghosts (the item) drive through cars: they don't count.
          const cars = r.pos
            .map((p, i) => ({
              s: p.s,
              x: p.x,
              who: `rival ${i}`,
              on: !p.done && (r.rv[i]?.ghostT ?? 0) === 0,
            }))
            .concat({
              s: r.me.s,
              x: lateral(r.me),
              who: 'you',
              on: r.me.finishTick < 0 && r.me.ghostT === 0,
            })
            .filter((c) => c.on);
          for (let a = 0; a < cars.length; a++)
            for (let b = a + 1; b < cars.length; b++) {
              const ca = cars[a];
              const cb = cars[b];
              if (ca && cb && overlapping(ca, cb) && out.overlaps.length < 5)
                out.overlaps.push(
                  `${seed} lane ${lane} tick ${r.tick}: ${ca.who} / ${cb.who}`
                );
            }
          r.rv.forEach((v, i) => {
            if (v.s < 0 && (v.lc >= 0 || v.lane !== lanes[i])) out.earlyMoves++;
          });
        }
        out.unfinished += r.rv.filter((v) => v.finishTick < 0).length;
        if (r.me.finishTick < 0) out.unfinished++;
        out.races++;
      }
    }
    return out;
  };
  const result = drive();

  test('no two solid cars ever overlap: not at the start, not from behind, not in a lane change', () => {
    expect(result.overlaps.join('\n')).toEqual('');
  });

  test('nobody changes lane before crossing the start line (no grid switcheroo)', () => {
    expect(result.earlyMoves).toBe(0);
  });

  test('every car finishes', () => {
    expect(result.unfinished).toBe(0);
  });

  test('a car behind you never refuses your lane change', () => {
    expect(result.refusedFromBehind).toBe(0);
    // Unit check: a car just behind you (nose behind your tail) lets you in; one beside you does not.
    const behind = steadyRun(
      'behind',
      0,
      25_000,
      -11 * S_PER_M - CAR_LEN - 100,
      1200
    );
    const r = createRace(testTrack(), [at(behind)], undefined, 1);
    syncField(r);
    expect(alongside(r, 0)).toBe(-1);
    const beside = steadyRun(
      'beside',
      0,
      25_000,
      -11 * S_PER_M - CAR_LEN / 2,
      1200
    );
    const r2 = createRace(testTrack(), [at(beside)], undefined, 1);
    syncField(r2);
    expect(alongside(r2, 0)).toBe(0);
  });

  test('within a grid row, cars start in the order of the lanes they head for', () => {
    const track = makeTrack('dec-04');
    const day = simulateDay(track, 16);
    for (let lane = 0; lane < LANES; lane++) {
      const placed = placeField(day.pool.slice(0, 5), lane);
      for (const a of placed)
        for (const b of placed) {
          if (a.offset !== b.offset || a.fromX >= b.fromX) continue;
          const ha = Math.floor((playback(a.rec, MERGE_TICKS).x + 50) / 100);
          const hb = Math.floor((playback(b.rec, MERGE_TICKS).x + 50) / 100);
          expect(ha).toBeLessThanOrEqual(hb);
        }
    }
  });

  test('the start is clear: lap 1 has no hazard in the first HAZARD_FROM_LINE after the line', () => {
    let total = 0;
    for (let d = 1; d <= 60; d++) {
      const track = makeTrack(`day-${d}`);
      expect(track.hazards.length).toBeGreaterThan(0);
      total += track.hazards.length;
      for (const h of track.hazards) {
        if (h.at < HAZARD_FROM_LINE) expect(hazardOn(h, 0)).toBe(false);
        expect(hazardOn(h, 1)).toBe(true);
      }
    }
    expect(total / 60).toBeGreaterThan(1.5);
    // Driving through a start-straight hazard's lane on lap 1 costs nothing.
    const track = makeTrack('day-1');
    const early = track.hazards.find((h) => h.at < HAZARD_FROM_LINE);
    if (early) {
      const r = createRace(track, [], undefined, early.lane);
      while (r.me.s < early.at + 10 * S_PER_M) step(r);
      expect(r.log.some((e) => e.k === 'cone' || e.k === 'oil')).toBe(false);
    }
  });

  test('a rival makes lost time back only in a slipstream', () => {
    // Two cars in lane 2 on the long straight: a leader, and a rival 6 m behind it that has lost 3 m.
    const lead = steadyRun('lead', 2, 30_000, 60 * S_PER_M, 1500);
    const back = steadyRun('back', 2, 30_000, 54 * S_PER_M - CAR_LEN, 1500);
    const alone = steadyRun('alone', 0, 30_000, 54 * S_PER_M - CAR_LEN, 1500);
    const r = createRace(
      testTrack(),
      [at(lead), at(back), at(alone)],
      undefined,
      3
    );
    r.tick = DRAFT_FROM_TICK;
    syncField(r);
    for (const i of [1, 2]) {
      const v = r.rv[i];
      if (v) {
        v.lag = 3 * S_PER_M;
        v.s -= v.lag;
      }
    }
    runTicks(r, 30);
    // In the leader's slipstream it gains; on its own it doesn't.
    expect(r.rv[1]?.lag ?? 0).toBeLessThan(3 * S_PER_M);
    expect(r.rv[2]?.lag ?? 0).toBe(3 * S_PER_M);
  });

  test('a rival held up loses time in this race, and the race place counts it', () => {
    // A fast car right behind you in your lane on a one-lane-wide squeeze: lanes 0 and 2 are taken.
    const fast = steadyRun(
      'fast',
      1,
      31_000,
      -11 * S_PER_M - CAR_LEN - 2 * S_PER_M,
      1200
    );
    const r = createRace(testTrack(), [at(fast)], undefined, 1);
    syncField(r);
    runTicks(r, 30);
    const v = r.rv[0];
    expect(v?.lag ?? 0).toBeGreaterThan(0);
    expect(rivalTimeMs(r, 0)).toBeGreaterThan(fast.timeMs);
  });

  test('replays stay exact with solid rivals', () => {
    const track = makeTrack('nov-14');
    const day = simulateDay(track, 12);
    const placed = placeField(day.pool.slice(0, 5), 2);
    const driver = makeDriver(
      track,
      tierSkill('quick', cachedExpertPlan(track)),
      'x'
    );
    const a = runRace(track, placed, driver, undefined, 2);
    const b = replayInputs(
      track,
      placeField(day.pool.slice(0, 5), 2),
      a.inputs,
      2
    );
    expect(b.me.timeMs).toBe(a.me.timeMs);
    expect(b.rv.map((v) => v.s)).toEqual(a.rv.map((v) => v.s));
  });
});
