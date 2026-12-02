import { describe, expect, test } from 'vitest';
import {
  NO_MEDALS,
  addMedal,
  addPlace,
  compareTally,
  datesBetween,
  fameScore,
  fromWeekScore,
  mondayOf,
  pointsFor,
  readMedals,
  storeMedals,
  weekScore,
} from './standings';

describe('standings', () => {
  test('points for 1st to 10th, none after', () => {
    expect([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map(pointsFor)).toEqual([
      25, 18, 15, 12, 10, 8, 6, 4, 2, 1, 0,
    ]);
  });

  test('a week score adds up places and reads back points, wins and podiums', () => {
    const places = [1, 1, 3, 2, 9, 12, 1];
    const score = places.reduce((s, p) => s + weekScore(p), 0);
    expect(fromWeekScore(score)).toEqual({ points: 110, wins: 3, podiums: 5 });
    // And it matches adding the places one by one.
    expect(places.reduce(addPlace, { points: 0, wins: 0, podiums: 0 })).toEqual(
      fromWeekScore(score)
    );
  });

  test('ties: more wins, then more podiums', () => {
    const a = { points: 50, wins: 2, podiums: 2 };
    const b = { points: 50, wins: 1, podiums: 3 };
    const c = { points: 50, wins: 1, podiums: 2 };
    expect([c, b, a].sort(compareTally)).toEqual([a, b, c]);
    // In Redis (ascending scores), the same order.
    const s = (t: typeof a): number =>
      -(t.points * 10_000 + t.wins * 100 + t.podiums);
    expect(s(a)).toBeLessThan(s(b));
    expect(s(b)).toBeLessThan(s(c));
  });

  test('the hall of fame sorts like a medal table: one gold beats any silvers', () => {
    const oneGold = addMedal(NO_MEDALS, 1);
    const manySilver = [2, 2, 2, 2, 3].reduce(addMedal, NO_MEDALS);
    expect(fameScore(oneGold)).toBeLessThan(fameScore(manySilver));
    expect(readMedals(storeMedals(manySilver))).toEqual(manySilver);
    expect(readMedals(null)).toEqual(NO_MEDALS);
    expect(readMedals('x,-1,2')).toEqual({ gold: 0, silver: 0, bronze: 2 });
  });

  test('weeks start on Monday (UTC)', () => {
    expect(mondayOf('2026-12-07')).toBe('2026-12-07');
    expect(mondayOf('2026-12-13')).toBe('2026-12-07');
    expect(mondayOf('2026-12-14')).toBe('2026-12-14');
    expect(datesBetween('2026-12-07', '2026-12-10')).toEqual([
      '2026-12-07',
      '2026-12-08',
      '2026-12-09',
    ]);
  });
});
