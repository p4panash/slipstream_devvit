import { describe, expect, test } from 'vitest';
import { constPlan, makeDriver, tierSkill } from './driver';
import {
  BRAKE,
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
  SLIDE_KEEP,
  SLIDE_TOLERANCE,
  SLING_MIN,
  TRAP_KEEP,
  VMAX,
} from './physics';
import {
  FIELD_BY_PACE,
  FIELD_SIZE,
  FIELD_SPACING_MS,
  cachedExpertPlan,
  chooseField,
  houseDrivers,
  placeField,
  simulateDay,
} from './pool';
import type { Placed, Recording } from './recording';
import { playback, placedPos, playedFinishTick, trapId } from './recording';
import type { Race } from './sim';
import { createRace, replayInputs, runRace, step, toRecording } from './sim';
import type { Straight, Track } from './track';
import { insideLane, makeCorner, makeTrack } from './track';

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
    traps: [],
    hits: [],
    spent: [],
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

  test('entering below the safe speed holds the lane', () => {
    const r = driveInto(IN, hp.safe[IN] ?? 0);
    expect(r.log.some((e) => e.k === 'slide')).toBe(false);
    expect(r.me.lane).toBe(IN);
    expect(r.me.v * 100).toBeLessThanOrEqual(
      (hp.safe[IN] ?? 0) * SLIDE_TOLERANCE
    );
  });

  test('entering the inside lane too fast slides one lane wide and costs speed', () => {
    const r = createRace(testTrack(), [], undefined, IN);
    while (!r.log.some((e) => e.k === 'slide') && r.tick < 2000) step(r);
    expect(r.me.s).toBeGreaterThanOrEqual(300 * S_PER_M);
    expect(r.me.to).toBe(IN - 1);
    expect(r.me.v).toBe(
      Math.floor(((hp.safe[IN - 1] ?? 0) * SLIDE_KEEP) / 100)
    );
    expect(r.me.skidT).toBeGreaterThan(0);
  });

  test('a slide costs time over a clean entry', () => {
    const finish = (brakeTo: number): number => {
      const r = driveInto(IN, brakeTo);
      while (r.me.s < 300 * S_PER_M + hp.len + 100 * S_PER_M)
        step(r, r.me.brake ? ['b'] : []);
      return r.tick;
    };
    expect(finish(VMAX)).toBeGreaterThan(finish(hp.safe[IN] ?? 0));
  });
});

describe('the solid field', () => {
  test('a slower car ahead in your lane holds you at its speed', () => {
    const slow = steadyRun('slow', 1, 15_000, 40 * S_PER_M, 1200);
    const r = createRace(testTrack(), [at(slow)]);
    runTicks(r, 700);
    const p = r.pos[0];
    expect(p).toBeDefined();
    expect(r.me.blockedBy).toBe(0);
    expect(r.me.s).toBeLessThanOrEqual((p?.s ?? 0) - CAR_LEN);
    expect(r.me.v).toBe(15_000);
    expect(r.blockedTicks).toBeGreaterThan(100);
  });

  test('you cannot change into a lane where a car is alongside', () => {
    // A slow car 20 m up the road in lane 0 (solid: it never started on our spot).
    const side = steadyRun('side', 0, 4_000, 20 * S_PER_M, 1200);
    const slow = steadyRun('slow', 1, 25_000, 60 * S_PER_M, 1200);
    const r = createRace(testTrack(), [at(side), at(slow)]);
    while (Math.abs((r.pos[0]?.s ?? 0) - r.me.s) >= CAR_LEN / 2) step(r);
    step(r, ['L']);
    expect(r.me.lc).toBe(-1);
    expect(r.log.some((e) => e.k === 'refused' && e.car === 0)).toBe(true);
    // The other way is clear.
    step(r, ['R']);
    expect(r.me.to).toBe(2);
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

  test('a recorded car that catches you from behind passes through (collisions are one-way)', () => {
    const fast = steadyRun('fast', 1, 31_000, -30 * S_PER_M, 1200);
    const r = createRace(testTrack(), [at(fast)]);
    runTicks(r, 200);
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
    r.pos = r.field.map((f) => placedPos(f, r.tick));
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
    // The Race of Champions starts everyone on the line in their own lane.
    for (const p of placeField(day.pool.slice(0, 5)))
      expect(placedPos(p, 0)).toMatchObject({
        s: p.rec.s[0],
        x: p.rec.x[0],
      });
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

  test('with a mix seed, 3 are closest to your pace and 2 are drawn at random from the board', () => {
    const pace = 63_500;
    const byPace = chooseField(day.pool, day.house, pace).slice(
      0,
      FIELD_BY_PACE
    );
    const a = chooseField(day.pool, day.house, pace, [], 'attempt-1');
    const b = chooseField(day.pool, day.house, pace, [], 'attempt-1');
    expect(a.map((r) => r.id)).toEqual(b.map((r) => r.id));
    expect(a).toHaveLength(FIELD_SIZE);
    expect(a.slice(0, FIELD_BY_PACE).map((r) => r.id)).toEqual(
      byPace.map((r) => r.id)
    );
    expect(new Set(a.map((r) => r.id)).size).toBe(FIELD_SIZE);
    // Different attempts draw different strangers (at least once in a few tries).
    const draws = ['attempt-2', 'attempt-3', 'attempt-4'].map((s) =>
      chooseField(day.pool, day.house, pace, [], s)
        .slice(FIELD_BY_PACE)
        .map((r) => r.id)
        .join()
    );
    expect(
      draws.some(
        (d) =>
          d !==
          a
            .slice(FIELD_BY_PACE)
            .map((r) => r.id)
            .join()
      )
    ).toBe(true);
  });
});

describe('circuits', () => {
  test('every lap has a hairpin and an S-bend: two bends in opposite directions back to back', () => {
    for (const seed of ['dec-01', 'dec-02', 'dec-03', 'dec-04', 'dec-05']) {
      const tr = makeTrack(seed);
      const cs = tr.segments.filter((g) => g.kind === 'corner');
      expect(cs.some((c) => c.kind === 'corner' && c.type === 'hairpin')).toBe(
        true
      );
      const esses = cs.filter((c) => c.kind === 'corner' && c.type === 'esse');
      expect(esses).toHaveLength(2);
      const [e1, e2] = esses;
      if (e1?.kind === 'corner' && e2?.kind === 'corner') {
        expect(e1.dir).not.toBe(e2.dir);
        expect(e2.start - (e1.start + e1.len)).toBeLessThanOrEqual(
          25 * S_PER_M
        );
      }
    }
  });

  test('every day builds a closed circuit: a hairpin, a carousel, an S-bend, a crate row', () => {
    for (let d = 1; d <= 60; d++) {
      const seed = `2027-${String(1 + Math.floor((d - 1) / 30)).padStart(2, '0')}-${String(((d - 1) % 30) + 1).padStart(2, '0')}`;
      const tr = makeTrack(seed);
      const types = tr.segments.flatMap((g) =>
        g.kind === 'corner' ? [g.type] : []
      );
      expect(types.filter((t) => t === 'hairpin')).toHaveLength(1);
      expect(types.filter((t) => t === 'carousel')).toHaveLength(1);
      expect(types.filter((t) => t === 'esse')).toHaveLength(2);
      expect(tr.crates).toHaveLength(1);
      expect(tr.lapLen / S_PER_M).toBeGreaterThan(400);
      expect(tr.lapLen / S_PER_M).toBeLessThan(620);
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
  });
});

describe('traps', () => {
  const crateTrack = (): Track => ({
    ...testTrack(),
    crates: [{ at: 100 * S_PER_M, lanes: [1, 2] }],
  });

  test('driving through a crate lane picks up a trap; other lanes do not', () => {
    const inLane = createRace(crateTrack(), [], undefined, 1);
    runTicks(inLane, 400);
    expect(inLane.me.trap).toBe(true);
    expect(inLane.log.some((e) => e.k === 'crate')).toBe(true);
    const outside = createRace(crateTrack(), [], undefined, 0);
    runTicks(outside, 400);
    expect(outside.me.trap).toBe(false);
  });

  test('dropping lays the trap a car length behind, in your lane, once', () => {
    const r = createRace(crateTrack(), [], undefined, 2);
    runTicks(r, 400);
    const sAt = r.me.s;
    step(r, ['T']);
    step(r, ['T']);
    expect(r.dropped).toHaveLength(1);
    expect(r.dropped[0]?.lane).toBe(2);
    expect(r.dropped[0]?.s).toBe(sAt - CAR_LEN);
    expect(r.me.trap).toBe(false);
  });

  test("a field car's trap spins you once it has landed, and is spent after", () => {
    const owner: Recording = {
      ...steadyRun('owner', 3, 30_000, 600 * S_PER_M, 4000),
      traps: [{ t: 0, s: 150 * S_PER_M, lane: 1 }],
    };
    const hitRace = createRace(testTrack(), [at(owner)], undefined, 1);
    let vBefore = 0;
    while (hitRace.me.s < 150 * S_PER_M) {
      vBefore = hitRace.me.v;
      step(hitRace);
    }
    expect(hitRace.hits).toEqual([trapId('owner', 0)]);
    expect(hitRace.me.v).toBeLessThanOrEqual(
      Math.floor((vBefore * TRAP_KEEP) / 100) + 100
    );
    expect(hitRace.log.some((e) => e.k === 'trap' && e.car === 0)).toBe(true);

    // Another lane misses it.
    const miss = createRace(testTrack(), [at(owner)], undefined, 0);
    runTicks(miss, 600);
    expect(miss.hits).toEqual([]);

    // Spent before the race: it is not on the road.
    const spentRace = createRace(testTrack(), [at(owner)], undefined, 1, [
      trapId('owner', 0),
    ]);
    runTicks(spentRace, 600);
    expect(spentRace.hits).toEqual([]);
    expect(spentRace.spent).toEqual([trapId('owner', 0)]);

    // Not landed yet when you pass: no hit.
    const late: Recording = {
      ...owner,
      traps: [{ t: 3000, s: 150 * S_PER_M, lane: 1 }],
    };
    const early = createRace(testTrack(), [at(late)], undefined, 1);
    runTicks(early, 600);
    expect(early.hits).toEqual([]);
  });

  test('a run with traps replays exactly from its inputs and spent list', () => {
    const track = makeTrack('dec-04');
    const day = simulateDay(track, 12);
    const field = placeField(day.pool.slice(0, 5));
    const drive = makeDriver(
      track,
      tierSkill('quick', cachedExpertPlan(track)),
      'trap-replay'
    );
    const spent = day.spent.slice(0, 2);
    const r = runRace(track, field, drive, undefined, 1, spent);
    const rec = toRecording(r, 'me-1', 'you', false);
    const again = replayInputs(
      track,
      field,
      rec.inputs,
      1,
      undefined,
      rec.spent
    );
    expect(again.me.timeMs).toBe(r.me.timeMs);
    expect(again.hits).toEqual(r.hits);
    expect(again.dropped).toEqual(r.dropped);
  });

  test('over a day each trap is hit at most once, and runs drop traps', () => {
    const day = simulateDay(makeTrack('dec-02'), 40);
    const hits = day.pool.flatMap((r) => r.hits);
    expect(new Set(hits).size).toBe(hits.length);
    expect(day.spent).toEqual(hits);
    expect(day.pool.some((r) => r.traps.length > 0)).toBe(true);
  });
});
