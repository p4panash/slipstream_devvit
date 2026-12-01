import { describe, expect, test } from 'vitest';
import type { HintId } from '../shared/api';
import type { InputKey } from '../shared/recording';
import { createRace, step } from '../shared/sim';
import { makeTrack } from '../shared/track';
import { hintHtml, newHintState, stepHints } from './hints';

const track = makeTrack('2026-12-01');

/** Drives with no inputs (flat out) unless `act` says otherwise, until it says stop. */
const drive = (
  seen: HintId[],
  act: (show: HintId | null, tick: number) => InputKey[] | 'stop',
  shown: Partial<Record<HintId, number>> = {}
) => {
  const r = createRace(track, [], undefined, 1);
  const st = newHintState(shown);
  const seq: HintId[] = [];
  const done: HintId[] = [];
  let keys: InputKey[] = [];
  while (r.me.finishTick < 0 && r.tick < 60 * 120) {
    step(r, keys);
    const h = stepHints(st, r, new Set(seen));
    if (h.show && seq[seq.length - 1] !== h.show) seq.push(h.show);
    if (h.done) done.push(h.done);
    const next = act(h.show, r.tick);
    if (next === 'stop') break;
    keys = next;
  }
  return { r, seq, done };
};

describe('hints', () => {
  test('the lane hint comes on the start straight, and any lane change clears it', () => {
    let at = -1;
    const { seq, done } = drive(['brake'], (show, tick) => {
      if (show === 'lanes' && at < 0) {
        at = tick;
        return ['R'];
      }
      return at >= 0 && tick > at + 5 ? 'stop' : [];
    });
    expect(seq[0]).toBe('lanes');
    expect(at).toBeGreaterThanOrEqual(120);
    expect(done).toContain('lanes');
  });

  test('the brake hint comes before the first corner on lap 1, and braking clears it', () => {
    let at = -1;
    const { r, done } = drive(['lanes'], (show, tick) => {
      if (show === 'brake' && at < 0) at = tick;
      if (at >= 0 && tick === at + 1) return ['B'];
      if (at >= 0 && tick > at + 5) return 'stop';
      return [];
    });
    expect(at).toBeGreaterThan(0);
    expect(r.me.s).toBeLessThan(track.lapLen);
    expect(done).toContain('brake');
  });

  test('braking takes over from the lane hint', () => {
    const { seq } = drive([], (_s, tick) => (tick > 60 * 15 ? 'stop' : []));
    expect(seq.slice(0, 2)).toEqual(['lanes', 'brake']);
  });

  test('hints already done on this platform never show', () => {
    const { seq } = drive(['brake', 'lanes', 'trap'], () => []);
    expect(seq).toEqual([]);
  });

  test('a hint not acted on shows at most twice a session, across races', () => {
    const shown: Partial<Record<HintId, number>> = {};
    for (let race = 0; race < 3; race++) drive(['lanes'], () => [], shown);
    expect(shown.brake).toBe(2);
  });

  test('wording follows the platform', () => {
    expect(hintHtml('brake', 'touch')).toContain('Hold to brake');
    expect(hintHtml('brake', 'keys')).toContain('Space');
    expect(hintHtml('lanes', 'touch', 'held')).toContain('Stuck behind');
    expect(hintHtml('trap', 'keys')).toContain('Enter');
  });
});
