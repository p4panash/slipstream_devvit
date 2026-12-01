import { describe, expect, test } from 'vitest';
import { S_PER_M } from '../shared/physics';
import { makeTrack } from '../shared/track';
import { sceneLook, tunnelOf } from './scenes';

const days = Array.from({ length: 60 }, (_, i) => {
  const d = new Date(Date.UTC(2026, 9, 1 + i));
  return d.toISOString().slice(0, 10);
});

describe('scenes', () => {
  test('the City tunnel: on a straight (not the start straight), inside its margins, clear of lane changes', () => {
    let some = 0;
    for (const seed of days) {
      const track = makeTrack(seed);
      const t = tunnelOf(track);
      if (!t) continue;
      some++;
      expect(t.to - t.from).toBeGreaterThanOrEqual(24);
      expect(t.to - t.from).toBeLessThanOrEqual(60);
      const g = track.segments.find(
        (s) =>
          s.kind === 'straight' &&
          s.start / S_PER_M + 4 <= t.from + 1e-6 &&
          (s.start + s.len) / S_PER_M - 6 >= t.to - 1e-6
      );
      expect(g).toBeDefined();
      expect(g?.start).not.toBe(0);
      for (const sp of track.spans) {
        const clear =
          sp.to / S_PER_M + 10 <= t.from + 1e-6 ||
          sp.from / S_PER_M - 10 >= t.to - 1e-6;
        expect(clear).toBe(true);
      }
      // The same every time.
      expect(tunnelOf(track)).toEqual(t);
    }
    expect(some).toBeGreaterThan(40);
  });

  test('every scene has its own look, day and dusk; only Coast and City have the sea', () => {
    for (const dark of [false, true]) {
      expect(sceneLook('alpine', dark).water).toBeNull();
      expect(sceneLook('coast', dark).water).not.toBeNull();
      expect(sceneLook('city', dark).water).not.toBeNull();
      expect(sceneLook('coast', dark).verge).toBe('sand');
      expect(sceneLook('city', dark).offRoad).toMatch(/run-off/);
    }
  });
});
