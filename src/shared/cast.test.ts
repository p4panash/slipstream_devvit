import { describe, expect, test } from 'vitest';
import { CAST, castId } from './cast';
import { lookFromString } from './looks';

describe('the demo cast', () => {
  test('every car is a valid look; names and ids are unique; never a real Reddit id', () => {
    for (const d of CAST) expect(lookFromString(d.look)).not.toBeNull();
    expect(new Set(CAST.map((d) => d.name)).size).toBe(CAST.length);
    const ids = CAST.map((_, i) => castId(i));
    expect(new Set(ids).size).toBe(CAST.length);
    // Real ids are lowercase base36 after t2_.
    for (const id of ids) expect(id).not.toMatch(/^t2_[a-z0-9]+$/);
  });
});
