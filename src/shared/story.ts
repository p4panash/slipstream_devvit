import type { Race } from './sim';
import { TICK_HZ } from './physics';

const ORD = ['1', '2', '3'];

/** Display name of a field car: u/name for runs, the bot name for house drivers. */
/** Players are u/name; bots carry a robot-style name (see HOUSE in pool.ts) and are never u/. */
export const displayName = (name: string, house: boolean): string =>
  house ? name : `u/${name}`;

/**
 * A short story of the race: the 2–3 most telling moments.
 * "Drafted u/pebble on lap 2, slingshotted past her on the lake straight."
 */
export const raceStory = (r: Race): string[] => {
  const names = r.field.map((f) => displayName(f.rec.name, f.rec.house));
  const where = (seg: number): string => {
    const g = r.track.segments[seg];
    if (!g) return '';
    return g.kind === 'corner' ? `at the ${g.name}` : `on ${g.name}`;
  };
  const lap = (l: number): string => `lap ${ORD[l] ?? l + 1}`;
  type Beat = { score: number; t: number; text: string };
  const beats: Beat[] = [];
  const usedCars = new Set<number>();

  // Slingshot passes: a sling, then passing the car we drafted within 2.5 s.
  for (const e of r.log) {
    if (e.k !== 'sling' || e.car < 0) continue;
    const pass = r.log.find(
      (p) =>
        p.k === 'pass' &&
        p.car === e.car &&
        p.t >= e.t &&
        p.t - e.t < 2.5 * TICK_HZ
    );
    if (pass) {
      beats.push({
        score: 10,
        t: e.t,
        text: `Drafted ${names[e.car]} and slingshotted past ${where(pass.seg)} on ${lap(pass.lap)}`,
      });
      usedCars.add(e.car);
    }
  }
  // Passes in corners.
  for (const e of r.log) {
    if (e.k !== 'pass' || usedCars.has(e.car)) continue;
    const g = r.track.segments[e.seg];
    if (g?.kind === 'corner') {
      beats.push({
        score: 8,
        t: e.t,
        text: `Passed ${names[e.car]} ${where(e.seg)} on ${lap(e.lap)}`,
      });
      usedCars.add(e.car);
    }
  }
  // Long holds.
  const holds = new Map<number, { ticks: number; seg: number; t: number }>();
  let run = -1;
  let runStart = 0;
  for (const e of r.log) {
    if (e.k === 'blocked') {
      if (run !== e.car) {
        run = e.car;
        runStart = e.t;
      }
      const h = holds.get(e.car) ?? { ticks: 0, seg: e.seg, t: runStart };
      holds.set(e.car, h);
    }
  }
  r.blockedTicksBy.forEach((ticks, i) => {
    const h = holds.get(i);
    if (h && ticks >= TICK_HZ) {
      beats.push({
        score: 6 + ticks / TICK_HZ,
        t: h.t,
        text: `Stuck behind ${names[i]} for ${(ticks / TICK_HZ).toFixed(1)} s ${where(h.seg)}`,
      });
    }
  });
  // Plain drafts that didn't end in a pass.
  for (const e of r.log) {
    if (e.k !== 'draft' || usedCars.has(e.car)) continue;
    const ticks = r.draftTicksBy[e.car] ?? 0;
    if (ticks > TICK_HZ / 2) {
      beats.push({
        score: 4,
        t: e.t,
        text: `Rode ${names[e.car]}'s slipstream ${where(e.seg)}`,
      });
      usedCars.add(e.car);
    }
  }
  // Mistakes.
  const slide = r.log.find((e) => e.k === 'slide' || e.k === 'verge');
  if (slide)
    beats.push({
      score: 5,
      t: slide.t,
      text: `Slid wide ${where(slide.seg)} on ${lap(slide.lap)}`,
    });
  const hit = r.log.find((e) => e.k === 'cone' || e.k === 'oil');
  if (hit)
    beats.push({
      score: 3,
      t: hit.t,
      text:
        hit.k === 'cone'
          ? `Clipped the cones on ${lap(hit.lap)}`
          : `Hit the oil on ${lap(hit.lap)}`,
    });
  // Contact: the first car you hit, or that hit you.
  const touch = r.log.find((e) => e.k === 'contact' || e.k === 'rammed');
  if (touch)
    beats.push({
      score: 4,
      t: touch.t,
      text:
        touch.k === 'contact'
          ? `Traded paint with ${names[touch.car]} ${where(touch.seg)}`
          : `${names[touch.car]} ran into you ${where(touch.seg)}`,
    });
  // Traps: the first one you hit, and the first one of yours that a car ran into right behind you.
  const spun = r.log.find((e) => e.k === 'trap');
  if (spun)
    beats.push({
      score: 7,
      t: spun.t,
      text: `Spun on ${names[spun.car]}'s trap ${where(spun.seg)} on ${lap(spun.lap)}`,
    });
  const drops = r.log.filter((e) => e.k === 'drop').length;
  if (drops > 0 && beats.length < 3)
    beats.push({
      score: 1,
      t: r.log.find((e) => e.k === 'drop')?.t ?? 0,
      text: `Left ${drops === 1 ? 'a trap' : `${drops} traps`} for later drivers`,
    });
  // Remaining passes on straights.
  for (const e of r.log) {
    if (e.k !== 'pass' || usedCars.has(e.car)) continue;
    beats.push({
      score: 2,
      t: e.t,
      text: `Passed ${names[e.car]} ${where(e.seg)}`,
    });
    usedCars.add(e.car);
  }
  const top = beats.sort((a, b) => b.score - a.score).slice(0, 3);
  return top.sort((a, b) => a.t - b.t).map((b) => b.text);
};
