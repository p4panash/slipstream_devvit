import { describe, expect, test } from 'vitest';
import type { HintId } from '../shared/api';
import { racingLines } from '../shared/line';
import { LANES } from '../shared/physics';
import type { InputKey } from '../shared/recording';
import { createRace, step } from '../shared/sim';
import { makeTrack } from '../shared/track';
import { hintHtml, newHintState, stepHints } from './hints';

const track = makeTrack('2026-12-01');
const entry = racingLines(track).lines[0]?.entry ?? 0;

/** Drives with no inputs (flat out) until `until` says stop or the race ends. */
const drive = (
  seen: HintId[],
  startLane: number,
  until: (show: HintId | null, tick: number) => InputKey[] | 'stop'
) => {
  const r = createRace(track, [], undefined, startLane);
  const st = newHintState();
  const shown: HintId[] = [];
  const done: HintId[] = [];
  let keys: InputKey[] = [];
  while (r.me.finishTick < 0 && r.tick < 60 * 120) {
    step(r, keys);
    const h = stepHints(st, r, new Set(seen));
    if (h.show && shown[shown.length - 1] !== h.show) shown.push(h.show);
    if (h.done) done.push(h.done);
    const next = until(h.show, r.tick);
    if (next === 'stop') break;
    keys = next;
  }
  return { r, shown, done };
};

describe('hints', () => {
  test('the brake hint comes before the first corner on lap 1, and braking clears it', () => {
    let at = -1;
    const { r, done } = drive(['lane'], entry, (show, tick) => {
      if (show === 'brake' && at < 0) at = tick;
      if (at >= 0 && tick === at + 1) return ['B'];
      if (at >= 0 && tick > at + 5) return 'stop';
      return [];
    });
    expect(at).toBeGreaterThan(0);
    expect(r.me.s).toBeLessThan(track.lapLen);
    expect(done).toContain('brake');
  });

  test('the lane hint points at the racing line, and a lane change clears it', () => {
    const start = entry === 0 ? LANES - 1 : 0;
    let dirOk = false;
    let swiped = -1;
    const { done, shown } = drive(['brake'], start, (show, tick) => {
      if (show === 'lane' && swiped < 0) {
        dirOk = true;
        swiped = tick;
        return [entry > start ? 'R' : 'L'];
      }
      return swiped >= 0 && tick > swiped + 5 ? 'stop' : [];
    });
    expect(shown[0]).toBe('lane');
    expect(dirOk).toBe(true);
    expect(done).toContain('lane');
    expect(hintHtml('lane', 'keys', entry > start ? 1 : -1)).toContain(
      entry > start ? '→' : '←'
    );
  });

  test("no lane hint when you start in the line's lane", () => {
    const { shown } = drive(['brake'], entry, (_s, tick) =>
      tick > 60 * 8 ? 'stop' : []
    );
    expect(shown).not.toContain('lane');
  });

  test('hints already done on this platform never show', () => {
    const { shown } = drive(
      ['brake', 'lane', 'sling', 'trap', 'boxed'],
      0,
      () => []
    );
    expect(shown).toEqual([]);
  });

  test('a hint not acted on shows at most twice', () => {
    const { shown } = drive(['lane'], entry, () => []);
    expect(shown.filter((h) => h === 'brake').length).toBeLessThanOrEqual(2);
    expect(shown.filter((h) => h === 'brake').length).toBeGreaterThan(0);
  });

  test('wording follows the platform', () => {
    expect(hintHtml('brake', 'touch', 1)).toContain('Hold anywhere');
    expect(hintHtml('brake', 'keys', 1)).toContain('Space');
  });
});
