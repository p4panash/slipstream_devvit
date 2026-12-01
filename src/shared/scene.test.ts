import { describe, expect, test } from 'vitest';
import { makeTrack, sceneOf } from './track';

describe('the daily scene', () => {
  test('rotates Alpine, Coast, City day by day; 8 Dec 2026 is a Coast day', () => {
    expect(sceneOf('2026-12-08')).toBe('coast');
    expect(sceneOf('2026-12-09')).toBe('city');
    expect(sceneOf('2026-12-10')).toBe('alpine');
    expect(sceneOf('2026-12-11')).toBe('coast');
    expect(sceneOf('2026-12-31')).toBe(sceneOf('2026-12-31'));
    const days = Array.from({ length: 9 }, (_, i) =>
      sceneOf(`2027-01-0${i + 1}`)
    );
    expect(new Set(days).size).toBe(3);
    for (let i = 3; i < days.length; i++) expect(days[i]).toBe(days[i - 3]);
  });

  test('a seed that is not a date is Alpine', () => {
    expect(sceneOf('dec-04')).toBe('alpine');
    expect(sceneOf('test')).toBe('alpine');
  });

  test("corners take their names from the day's scene", () => {
    const coast = makeTrack('2026-12-08');
    const names = coast.segments.map((g) => g.name).join(' ');
    expect(names).toMatch(
      /Palm|Coral|Lagoon|Reef|Pelican|Driftwood|Lighthouse|Harbour|Shell|Dune/
    );
    expect(names).not.toMatch(/Birch|Frost|Sled/);
  });
});
