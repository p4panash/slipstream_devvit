import { describe, expect, test } from 'vitest';
import type { HintId } from '../shared/api';
import type { InputKey } from '../shared/recording';
import { makeDriver } from '../shared/driver';
import {
  chooseField,
  expertSkill,
  houseDrivers,
  medianTime,
  placeField,
} from '../shared/pool';
import { createRace, step } from '../shared/sim';
import { makeTrack } from '../shared/track';
import { hintHtml, newHintState, stepHints } from './hints';

// A Medium day (Wednesday): its house bots are quick enough to draft behind.
const track = makeTrack('2026-12-02');

/** Drives with no inputs (flat out) unless `act` says otherwise, until it says stop. */
const house = houseDrivers(track);
const field = placeField(chooseField([], house, medianTime(house)), 1);

const drive = (
  seen: HintId[],
  act: (show: HintId | null, tick: number) => InputKey[] | 'stop',
  shown: Partial<Record<HintId, number>> = {},
  withField = false
) => {
  const r = createRace(track, withField ? field : [], undefined, 1);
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

  test('a hint never cuts another off: each goes before the next comes', () => {
    // Flat out, nothing done yet: several hints come due, close together.
    const r = createRace(track, field, undefined, 1);
    const st = newHintState();
    let prev: HintId | null = null;
    const seq: HintId[] = [];
    while (r.me.finishTick < 0) {
      step(r, []);
      const h = stepHints(st, r, new Set());
      if (h.show && prev && h.show !== prev)
        throw new Error(`${prev} cut off by ${h.show}`);
      if (h.show && h.show !== prev) seq.push(h.show);
      prev = h.show;
    }
    expect(new Set(seq).size).toBeGreaterThanOrEqual(2);
  });

  test('a hint due while another is up waits in the queue, then shows', () => {
    const r = createRace(track, [], undefined, 1);
    const st = newHintState();
    const seen = new Set<HintId>(['brake', 'sling']);
    const seq: HintId[] = [];
    let prev: HintId | null = null;
    while (r.me.finishTick < 0 && r.tick < 60 * 30) {
      step(r, []);
      const h = stepHints(st, r, seen);
      // An item picked up while the lane hint is up.
      if (h.show === 'lanes' && r.tick === st.since + 30) r.me.item = 'trap';
      if (h.show && h.show !== prev) seq.push(h.show);
      prev = h.show;
      if (seq.length === 2) break;
    }
    expect(seq).toEqual(['lanes', 'trap']);
  });

  test('done, the card stays a moment, ticked, then goes', () => {
    let at = -1;
    const frames: { show: HintId | null; ok: boolean; tick: number }[] = [];
    const r = createRace(track, [], undefined, 1);
    const st = newHintState();
    while (r.tick < 60 * 30) {
      step(r, at >= 0 && r.tick > at ? ['B'] : []);
      const h = stepHints(st, r, new Set(['lanes']));
      if (h.show === 'brake' && at < 0) at = r.tick;
      if (at >= 0) frames.push({ show: h.show, ok: h.ok, tick: r.tick });
      if (at >= 0 && !h.show) break;
    }
    const ok = frames.filter((f) => f.ok);
    expect(ok.length).toBeGreaterThanOrEqual(60);
    expect(ok.every((f) => f.show === 'brake')).toBe(true);
    expect(frames[frames.length - 1]?.show).toBeNull();
    expect(hintHtml('brake', 'touch', 'start', true)).toContain('Nice braking');
  });

  test('hints already done on this platform never show', () => {
    const { seq } = drive(['brake', 'lanes', 'trap', 'sling'], (_s, tick) =>
      tick > 60 * 4 ? 'stop' : []
    );
    expect(seq).toEqual([]);
  });

  test('a hint not acted on shows at most twice a session, across races', () => {
    const shown: Partial<Record<HintId, number>> = {};
    for (let race = 0; race < 3; race++) drive(['lanes'], () => [], shown);
    expect(shown.brake).toBe(2);
  });

  test('the slingshot hint comes when the slingshot is ready, and firing it clears it', () => {
    // The expert autopilot in a field of bots drafts on the straights.
    const r = createRace(track, field, undefined, 1);
    const drive = makeDriver(track, expertSkill(track, 'quick'), 'h');
    const st = newHintState();
    const seen = new Set<HintId>(['lanes', 'brake', 'trap']);
    let at = -1;
    let done = false;
    while (r.me.finishTick < 0 && !done) {
      const h = stepHints(st, r, seen);
      if (h.done === 'sling') done = true;
      if (h.show === 'sling' && at < 0) at = r.tick;
      // Shown: pull out (the autopilot's own lane change fires it too).
      step(r, at >= 0 && r.tick === at + 1 ? ['L', 'R'] : drive(r));
    }
    expect(at).toBeGreaterThan(0);
    expect(done).toBe(true);
  });

  test('the brake hint is for lap 1 only; shown, it is saved as done when lap 1 ends, braked or not', () => {
    // Flat out, never braking.
    const r = createRace(track, [], undefined, 1);
    const st = newHintState();
    const seen = new Set<HintId>(['lanes', 'trap', 'sling']);
    const shownAt: number[] = [];
    const doneAt: number[] = [];
    while (r.me.finishTick < 0) {
      step(r, []);
      const h = stepHints(st, r, seen);
      if (h.show === 'brake') shownAt.push(r.me.s);
      if (h.done === 'brake') doneAt.push(r.me.s);
    }
    expect(shownAt.length).toBeGreaterThan(0);
    expect(shownAt.every((s) => s < track.lapLen)).toBe(true);
    expect(doneAt).toHaveLength(1);
    expect(doneAt[0]).toBeGreaterThanOrEqual(track.lapLen);
  });

  test('wording follows the platform', () => {
    expect(hintHtml('brake', 'touch')).toContain('Hold to brake');
    expect(hintHtml('brake', 'keys')).toContain('Space');
    expect(hintHtml('lanes', 'touch', 'held')).toContain('Stuck behind');
    expect(hintHtml('trap', 'keys')).toContain('Enter');
  });
});
