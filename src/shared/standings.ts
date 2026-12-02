// The week's standings and the hall of fame (pure). A day closes at the end of its date (UTC): its
// top 10 get week points and its top 3 get trophies. Both live in Redis sorted sets whose score is
// negative, so the plain (ascending) order is best first, like the day board's times.
import { dayOf } from './day';

/**
 * Is this day over? A normal day closes at the end of its date (UTC); a past-date post (custom
 * seed) never closes into the standings, and a seed that isn't a day never closes.
 */
export const isClosed = (seed: string, nowMs: number): boolean => {
  const d = dayOf(seed);
  return (
    !d.custom &&
    d.date !== null &&
    d.date < new Date(nowMs).toISOString().slice(0, 10)
  );
};

/** Points for 1st to 10th on a day. */
export const POINTS: readonly number[] = [25, 18, 15, 12, 10, 8, 6, 4, 2, 1];
export const pointsFor = (place: number): number => POINTS[place - 1] ?? 0;

export type WeekTally = { points: number; wins: number; podiums: number };

/**
 * A day's place as a week score to add: points first, then wins, then podiums break ties.
 * (A week has at most 7 × 25 points, 7 wins, 7 podiums, so the fields never overlap.)
 */
export const weekScore = (place: number): number =>
  -(
    pointsFor(place) * 10_000 +
    (place === 1 ? 100 : 0) +
    (place >= 1 && place <= 3 ? 1 : 0)
  );

export const fromWeekScore = (score: number): WeekTally => {
  const v = Math.max(0, Math.round(-score));
  return {
    points: Math.floor(v / 10_000),
    wins: Math.floor((v % 10_000) / 100),
    podiums: v % 100,
  };
};

/** Best first: more points, then more wins, then more podiums. */
export const compareTally = (a: WeekTally, b: WeekTally): number =>
  b.points - a.points || b.wins - a.wins || b.podiums - a.podiums;

export const addPlace = (t: WeekTally, place: number): WeekTally => ({
  points: t.points + pointsFor(place),
  wins: t.wins + (place === 1 ? 1 : 0),
  podiums: t.podiums + (place >= 1 && place <= 3 ? 1 : 0),
});

export type Medals = { gold: number; silver: number; bronze: number };
export const NO_MEDALS: Medals = { gold: 0, silver: 0, bronze: 0 };

export const addMedal = (m: Medals, place: number): Medals => ({
  gold: m.gold + (place === 1 ? 1 : 0),
  silver: m.silver + (place === 2 ? 1 : 0),
  bronze: m.bronze + (place === 3 ? 1 : 0),
});

export const removeMedal = (m: Medals, place: number): Medals => ({
  gold: Math.max(0, m.gold - (place === 1 ? 1 : 0)),
  silver: Math.max(0, m.silver - (place === 2 ? 1 : 0)),
  bronze: Math.max(0, m.bronze - (place === 3 ? 1 : 0)),
});

/** Like a medal table: gold first, then silver, then bronze. */
export const fameScore = (m: Medals): number =>
  -(m.gold * 1_000_000 + m.silver * 1_000 + m.bronze);

export const storeMedals = (m: Medals): string =>
  `${m.gold},${m.silver},${m.bronze}`;
export const readMedals = (raw: string | null | undefined): Medals => {
  const [g, s, b] = (raw ?? '').split(',').map(Number);
  const n = (v: number | undefined): number =>
    v !== undefined && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
  return { gold: n(g), silver: n(s), bronze: n(b) };
};

/** The Monday (UTC) of a date's week, YYYY-MM-DD. */
export const mondayOf = (date: string): string => {
  const ms = Date.parse(`${date}T12:00:00Z`);
  const wd = (new Date(ms).getUTCDay() + 6) % 7;
  return new Date(ms - wd * 86_400_000).toISOString().slice(0, 10);
};

/** The dates from `from` up to (not including) `to`, YYYY-MM-DD. */
export const datesBetween = (from: string, to: string): string[] => {
  const out: string[] = [];
  for (
    let ms = Date.parse(`${from}T12:00:00Z`);
    ms < Date.parse(`${to}T12:00:00Z`) && out.length < 400;
    ms += 86_400_000
  )
    out.push(new Date(ms).toISOString().slice(0, 10));
  return out;
};
