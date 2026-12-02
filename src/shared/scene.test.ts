import { describe, expect, test } from 'vitest';
import { S_PER_M } from './physics';
import { aidsOf, customSeed, dayOf } from './day';
import type { SkillTier } from './driver';
import { houseDrivers, houseTier } from './pool';
import { makeTrack } from './track';

const dates = (n: number, from = Date.UTC(2026, 9, 5)): string[] =>
  Array.from({ length: n }, (_, i) =>
    new Date(from + i * 86_400_000).toISOString().slice(0, 10)
  );

describe('the day', () => {
  test('the difficulty follows the weekday: Easy Mon–Tue, Medium Wed–Thu, Hard Fri–Sun', () => {
    // 7 Dec 2026 is a Monday.
    expect(
      dates(7, Date.UTC(2026, 11, 7)).map((d) => dayOf(d).difficulty)
    ).toEqual(['easy', 'easy', 'medium', 'medium', 'hard', 'hard', 'hard']);
  });

  test('the place and time are random per date, the same every time, and all of them turn up', () => {
    const days = dates(60).map(dayOf);
    for (const d of dates(60)) expect(dayOf(d)).toEqual(dayOf(d));
    const scenes = new Set(days.map((d) => d.scene));
    expect(scenes.size).toBe(3);
    const sunsets = days.filter((d) => d.time === 'sunset').length;
    expect(sunsets).toBeGreaterThan(10);
    expect(sunsets).toBeLessThan(40);
    expect(days.every((d) => !d.custom)).toBe(true);
  });

  test('a past-date post names its own settings; anything else is a Medium day at Alpine', () => {
    const seed = customSeed('2026-11-20', 'hard', 'city', 'sunset');
    expect(seed).toBe('2026-11-20~hard.city.sunset');
    expect(dayOf(seed)).toEqual({
      date: '2026-11-20',
      difficulty: 'hard',
      scene: 'city',
      time: 'sunset',
      custom: true,
    });
    for (const s of [
      'dec-04',
      'test',
      '2026-13-45',
      '2026-11-20~hard.moon.day',
    ])
      expect(dayOf(s)).toMatchObject({
        difficulty: 'medium',
        scene: 'alpine',
        time: 'day',
        custom: false,
      });
  });

  test('what shows on the road: Easy all of it, Medium no BRAKE labels, Hard nothing', () => {
    expect(aidsOf('easy')).toEqual({ line: true, bands: true, labels: true });
    expect(aidsOf('medium')).toEqual({
      line: true,
      bands: true,
      labels: false,
    });
    expect(aidsOf('hard')).toEqual({
      line: false,
      bands: false,
      labels: false,
    });
  });

  test("corners take their names from the day's place", () => {
    const coast = makeTrack(customSeed('2026-12-08', 'medium', 'coast', 'day'));
    const names = coast.segments.map((g) => g.name).join(' ');
    expect(names).toMatch(
      /Palm|Coral|Lagoon|Reef|Pelican|Driftwood|Lighthouse|Harbour|Shell|Dune/
    );
    expect(names).not.toMatch(/Birch|Frost|Sled/);
  });

  test('harder days: Easy has no double apex or chicane and one hazard a lap, Hard has more', () => {
    const per: Record<string, number[]> = { easy: [], medium: [], hard: [] };
    let hardDoubles = 0;
    for (const date of dates(42)) {
      const day = dayOf(date);
      const t = makeTrack(date);
      const kinds = t.segments.flatMap((g) =>
        g.kind === 'corner' ? [g.type] : []
      );
      per[day.difficulty]?.push(t.hazards.length);
      if (day.difficulty === 'easy') {
        expect(kinds).not.toContain('double');
        expect(kinds).not.toContain('chicane');
        expect(t.hazards.length).toBeLessThanOrEqual(1);
      }
      if (day.difficulty === 'medium')
        expect(t.hazards.length).toBeLessThanOrEqual(2);
      if (day.difficulty === 'hard') {
        expect(t.hazards.length).toBeLessThanOrEqual(3);
        if (kinds.includes('double')) hardDoubles++;
        // Nothing within 20 m of the crate row.
        for (const h of t.hazards)
          for (const c of t.crates)
            expect(Math.abs(h.at - c.at)).toBeGreaterThanOrEqual(20 * S_PER_M);
      }
      expect(t.crates).toHaveLength(1);
    }
    const mean = (ns: number[] = []): number =>
      ns.reduce((a, b) => a + b, 0) / Math.max(1, ns.length);
    expect(mean(per.hard)).toBeGreaterThan(mean(per.medium) + 0.5);
    expect(mean(per.medium)).toBeGreaterThan(mean(per.easy) + 0.5);
    expect(hardDoubles).toBeGreaterThan(4);
  });

  test('the house bots are a tier slower on an Easy day, and as on Medium on a Hard one', () => {
    expect(houseTier('expert', 'easy')).toBe('quick');
    expect(houseTier('rookie', 'easy')).toBe('rookie');
    const tiers: SkillTier[] = ['rookie', 'club', 'quick', 'expert'];
    for (const t of tiers)
      expect(houseTier(t, 'hard')).toBe(houseTier(t, 'medium'));
    // And it shows in the times: Easy house bots are slower per metre than Medium ones.
    const median = (ts: number[]): number =>
      [...ts].sort((a, b) => a - b)[Math.floor(ts.length / 2)] ?? 0;
    const paceOf = (d: 'easy' | 'medium'): number => {
      const ratios: number[] = [];
      for (const date of ['2026-10-01', '2026-10-02', '2026-10-03']) {
        const t = makeTrack(customSeed(date, d, 'alpine', 'day'));
        const house = houseDrivers(t).map((r) => r.timeMs);
        ratios.push(median(house) / (t.raceLen / S_PER_M));
      }
      return median(ratios);
    };
    expect(paceOf('easy')).toBeGreaterThan(paceOf('medium'));
  });
});
