import { describe, expect, test } from 'vitest';
import { parseRecording } from './api';
import { lineup } from './lineup';
import { HOUSE, houseDrivers, simulateDay } from './pool';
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

  test('real runs come first; bots fill the rest', () => {
    const { field } = lineup(real.slice(0, 2), house, [], 'x');
    expect(field.filter((r) => !r.house)).toHaveLength(2);
    expect(field.filter((r) => r.house)).toHaveLength(3);
  });
});

describe('ghosts', () => {
  test('no real runs: no ghosts (bots are never ghosts)', () => {
    expect(lineup([], house, [], 'x').ghosts).toEqual([]);
  });

  test('a quiet day: real runs race as rivals, not ghosts', () => {
    const { field, ghosts } = lineup(real.slice(0, 3), house, [], 'x');
    for (const g of ghosts) expect(field).not.toContain(g);
    expect(ghosts).toEqual([]);
  });

  test('a busy day: the top 3 real runs are ghosts, out of the field', () => {
    const { field, ghosts } = lineup(real, house, [], 'x');
    expect(ghosts).toHaveLength(3);
    expect(ghosts.every((g) => !g.house)).toBe(true);
    for (const g of ghosts) expect(field).not.toContain(g);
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
