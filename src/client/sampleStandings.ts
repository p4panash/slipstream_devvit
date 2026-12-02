// The local glimpse has no server: its This week and Hall of fame tabs show the demo cast instead
// (points from their skill, trophies from their history), so the boards can be seen and checked.
import type { StandingRow, StandingsView } from '../shared/api';
import { CAST, castAvatar } from '../shared/cast';
import { mondayOf } from '../shared/standings';

const TIER_POINTS: Record<string, number> = {
  expert: 70,
  quick: 45,
  club: 22,
  rookie: 6,
};

const blank = (rank: number, name: string, avatar: string): StandingRow => ({
  rank,
  name,
  avatar,
  me: false,
  points: 0,
  wins: 0,
  podiums: 0,
  live: 0,
  gold: 0,
  silver: 0,
  bronze: 0,
});

export const sampleStandings = (
  which: 'week' | 'fame',
  nowMs = Date.now()
): StandingsView => {
  const monday = mondayOf(new Date(nowMs).toISOString().slice(0, 10));
  const rows =
    which === 'week'
      ? CAST.map((d, i) => ({
          ...blank(0, d.name, castAvatar(d)),
          points: (TIER_POINTS[d.tier] ?? 0) + ((i * 7) % 11),
          wins: d.tier === 'expert' ? 1 : 0,
          live: i % 3 === 0 ? 10 : 0,
        })).sort((a, b) => b.points - a.points)
      : CAST.filter((d) => d.history.some((n) => n > 0))
          .map((d) => ({
            ...blank(0, d.name, castAvatar(d)),
            gold: d.history[0],
            silver: d.history[1],
            bronze: d.history[2],
          }))
          .sort(
            (a, b) =>
              b.gold - a.gold || b.silver - a.silver || b.bronze - a.bronze
          );
  return {
    which,
    monday,
    size: rows.length,
    top: rows.map((r, i) => ({ ...r, rank: i + 1 })),
    around: [],
    myRank: null,
  };
};
