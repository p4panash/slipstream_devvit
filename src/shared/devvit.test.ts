import { describe, expect, test } from 'vitest';
import { parseRecording } from './api';
import { lineup } from './lineup';
import {
  HOUSE,
  expertSkill,
  houseDrivers,
  placeField,
  simulateDay,
} from './pool';
import { makeDriver } from './driver';
import type { Recording } from './recording';
import { DEFAULT_OPTS, runRace, toRecording } from './sim';
import { addRace, carRaces, emptyTally, ownerOf, verifyRun } from './verify';
import { makeTrack } from './track';

const track = makeTrack('2026-12-01');
const house = houseDrivers(track);
const real = simulateDay(track, 12).pool;

describe('bots', () => {
  test('bot names are obviously bots, never Reddit-like', () => {
    for (const h of HOUSE) {
      expect(h.name).toMatch(/^[A-Z][a-z]+Bot$/);
      expect(h.name).not.toMatch(/[_\d]|^u\//);
    }
    expect(house.every((r) => r.house)).toBe(true);
  });

  test('with no real runs the field is all bots', () => {
    const { field } = lineup([], house, [], 'x');
    expect(field).toHaveLength(5);
    expect(field.every((r) => r.house)).toBe(true);
  });

  test('a few raced: one redditor on the grid, bots fill the rest', () => {
    const { field } = lineup(real.slice(0, 2), house, [], 'x');
    expect(field.filter((r) => !r.house)).toHaveLength(1);
    expect(field.filter((r) => r.house)).toHaveLength(4);
  });
});

describe('ghosts', () => {
  test('no real runs: no ghosts (bots are never ghosts)', () => {
    expect(lineup([], house, [], 'x').ghosts).toEqual([]);
  });

  test('a quiet day: one redditor races; the other two are ghosts', () => {
    const { field, ghosts } = lineup(real.slice(0, 3), house, [], 'x');
    for (const g of ghosts) expect(field).not.toContain(g);
    expect(field.filter((r) => !r.house)).toHaveLength(1);
    expect(ghosts).toHaveLength(2);
  });

  test('a busy day: 3 redditors on the grid (12 raced), at most one from the top 5; the top 3 not on it are ghosts', () => {
    const top5 = [...real].sort((x, y) => x.timeMs - y.timeMs).slice(0, 5);
    for (const seed of ['a', 'b', 'c', 'd']) {
      const { field, ghosts } = lineup(real, house, [], seed);
      expect(field.filter((r) => !r.house)).toHaveLength(3);
      expect(field.filter((r) => top5.includes(r)).length).toBeLessThanOrEqual(
        1
      );
      const top = [...real].sort((x, y) => x.timeMs - y.timeMs).slice(0, 3);
      expect(ghosts.map((g) => g.id)).toEqual(
        top.filter((t) => !field.includes(t)).map((t) => t.id)
      );
    }
  });

  test('you lead: you are a ghost, never on your own grid', () => {
    const fastest = Math.min(...real.map((r) => r.timeMs));
    const mine = { ...real[0]!, id: 'me-1', timeMs: fastest - 1000 };
    const { field, ghosts } = lineup(real, house, [mine], 'x');
    expect(field.map((r) => r.id)).not.toContain('me-1');
    expect(ghosts[0]?.id).toBe('me-1');
  });

  test('your own run is real: it can be a ghost', () => {
    const mine = { ...real[0]!, id: 'me-1' };
    const { ghosts } = lineup([], house, [mine], 'x');
    expect(ghosts.map((g) => g.id)).toEqual(['me-1']);
  });
});

describe('parseRecording', () => {
  test('a real run survives a JSON round trip', () => {
    const rec = real[0]!;
    expect(parseRecording(JSON.parse(JSON.stringify(rec)))).toEqual(rec);
  });

  test('junk is refused', () => {
    expect(parseRecording(null)).toBeNull();
    expect(
      parseRecording({ ...real[0], inputs: [{ t: 1, k: 'Z' }] })
    ).toBeNull();
    expect(parseRecording({ ...real[0], timeMs: 'fast' })).toBeNull();
    expect(parseRecording({ ...real[0], s: [1, 2], x: [1] })).toBeNull();
  });
});

describe('verifyRun', () => {
  const field = lineup(real.slice(0, 3), house, [], 'v').field;
  const startLane = 2;
  const luck = 'ranked:test:t2_me.';
  const live = runRace(
    track,
    placeField(field, startLane),
    makeDriver(track, expertSkill(track, 'quick'), 'player'),
    DEFAULT_OPTS,
    startLane,
    luck
  );
  const claimed: Recording = JSON.parse(
    JSON.stringify(toRecording(live, 't2_me.1', 'me', false))
  );

  test('an honest run replays to the same finish; the server keeps its own copy', () => {
    const v = verifyRun(track, claimed, field, 'realname', luck);
    expect(v.ok).toBe(true);
    if (v.ok) {
      expect(v.rec.timeMs).toBe(claimed.timeMs);
      expect(v.rec.name).toBe('realname');
    }
  });

  test('the replay uses the luck it is given: other lucks play out differently', () => {
    // A race items never touched replays the same under any luck; most don't.
    const others = ['a', 'b', 'c', 'd', 'e', 'f'].map(
      (k) => verifyRun(track, claimed, field, 'x', `ranked:test:${k}.`).ok
    );
    expect(others.filter((ok) => !ok).length).toBeGreaterThan(2);
  });

  test('a faked time is refused', () => {
    const fake = { ...claimed, timeMs: claimed.timeMs - 3000 };
    expect(verifyRun(track, fake, field, 'x', luck).ok).toBe(false);
  });

  test('edited inputs are refused (the replay finishes elsewhere)', () => {
    const brakes = claimed.inputs.filter((e) => e.k !== 'B' && e.k !== 'b');
    const fake = { ...claimed, inputs: brakes };
    expect(verifyRun(track, fake, field, 'x', luck).ok).toBe(false);
  });

  test('a different field is refused', () => {
    const other = [...field.slice(0, -1), house[house.length - 1]!];
    const v = verifyRun(track, claimed, other, 'x', luck);
    // Swapping a car changes the race unless that car never mattered; it must not pass silently
    // with the claimed ids, which the server resolves itself.
    if (v.ok) expect(other.map((r) => r.id)).not.toEqual(claimed.field);
    expect(verifyRun(track, claimed, field.slice(1), 'x', luck).ok).toBe(false);
  });

  test("its field's cars get the race on their car's day", () => {
    const v = verifyRun(track, claimed, field, 'me', luck);
    expect(v.ok).toBe(true);
    if (!v.ok) return;
    const cs = carRaces(v.race);
    expect(cs).toHaveLength(field.length);
    expect(new Set(cs.map((c) => c.place)).size).toBeGreaterThan(1);
    let t = emptyTally();
    for (const c of cs) t = addRace(t, c, 'me');
    expect(t.raced).toBe(field.length);
    expect(t.won).toBeLessThanOrEqual(1);
    expect(ownerOf('t2_abc.12')).toBe('t2_abc');
  });
});
