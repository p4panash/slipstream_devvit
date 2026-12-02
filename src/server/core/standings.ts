// This week's standings and the hall of fame. A day closes at the end of its date (UTC): the
// daily scheduler closes yesterday, and reading the week closes any day it missed. Closing gives the
// day's top 10 their week points and its top 3 their trophies, once (`ss:closed`). Past-date posts
// (custom seeds) never close into either.
import { context, redis } from '@devvit/web/server';
import type { StandingRow, StandingsView } from '../../shared/api';
import { seedOf } from '../../shared/api';
import { dayOf } from '../../shared/day';
import type { WeekTally } from '../../shared/standings';
import {
  NO_MEDALS,
  POINTS,
  addMedal,
  addPlace,
  compareTally,
  datesBetween,
  fameScore,
  fromWeekScore,
  mondayOf,
  readMedals,
  removeMedal,
  storeMedals,
  weekScore,
} from '../../shared/standings';
import { BOARD_AROUND, BOARD_TOP, avatarsOf, keys, nameOf } from './day';

export const standingKeys = {
  /** Sorted set: userId → the week's score (`weekScore`, negative: best first). */
  week: (monday: string) => `ss:week:${monday}`,
  /** Hash: userId → trophies (`storeMedals`: "gold,silver,bronze"). */
  fame: 'ss:fame',
  /** Sorted set: userId → `fameScore` (negative: best first). */
  fameRank: 'ss:fame:rank',
  /** Hash: userId → their name, for the week and the hall of fame. */
  names: 'ss:names',
  /** Hash: date → when it was closed (ms). */
  closed: 'ss:closed',
};

/** A week's standings are kept 5 weeks. */
const WEEK_TTL_S = 35 * 86_400;
/** Reading the week closes any of the last 8 days still open (the scheduler may have missed one). */
const CATCH_UP_DAYS = 8;

/** Closes a day: week points to its top 10, trophies to its top 3. False if already closed. */
export const closeDay = async (date: string): Promise<boolean> => {
  const d = dayOf(date);
  if (d.custom || d.date !== date) return false;
  if (!(await redis.hSetNX(standingKeys.closed, date, String(Date.now()))))
    return false;
  const top = await redis.zRange(keys.board(date), 0, POINTS.length - 1, {
    by: 'rank',
  });
  if (!top.length) return true;
  const ids = top.map((r) => r.member);
  const raws = await redis.hMGet(keys.runs(date), ids);
  const monday = mondayOf(date);
  for (const [i, r] of top.entries()) {
    const place = i + 1;
    await redis.zIncrBy(standingKeys.week(monday), r.member, weekScore(place));
    if (place <= 3) {
      const m = addMedal(
        readMedals(await redis.hGet(standingKeys.fame, r.member)),
        place
      );
      await redis.hSet(standingKeys.fame, { [r.member]: storeMedals(m) });
      await redis.zAdd(standingKeys.fameRank, {
        member: r.member,
        score: fameScore(m),
      });
    }
  }
  await redis.hSet(
    standingKeys.names,
    Object.fromEntries(ids.map((id, i) => [id, nameOf(raws[i])]))
  );
  await redis.expire(standingKeys.week(monday), WEEK_TTL_S);
  return true;
};

/**
 * Undoes a closed day's points and trophies (from its board as it is now), so its board can change
 * and the day be closed again: the demo data does this, so real players' totals stay right.
 * False if the day wasn't closed.
 */
export const reopenDay = async (date: string): Promise<boolean> => {
  if (!(await redis.hGet(standingKeys.closed, date))) return false;
  const top = await redis.zRange(keys.board(date), 0, POINTS.length - 1, {
    by: 'rank',
  });
  const monday = mondayOf(date);
  for (const [i, r] of top.entries()) {
    const place = i + 1;
    await redis.zIncrBy(standingKeys.week(monday), r.member, -weekScore(place));
    if (place <= 3) {
      const m = removeMedal(
        readMedals(await redis.hGet(standingKeys.fame, r.member)),
        place
      );
      if (m.gold + m.silver + m.bronze === 0) {
        await redis.hDel(standingKeys.fame, [r.member]);
        await redis.zRem(standingKeys.fameRank, [r.member]);
      } else {
        await redis.hSet(standingKeys.fame, { [r.member]: storeMedals(m) });
        await redis.zAdd(standingKeys.fameRank, {
          member: r.member,
          score: fameScore(m),
        });
      }
    }
  }
  await redis.hDel(standingKeys.closed, [date]);
  return true;
};

/** Closes every day before `today` (of the last few) that isn't closed yet. */
export const closeOpenDays = async (today: string): Promise<string[]> => {
  const from = new Date(
    Date.parse(`${today}T12:00:00Z`) - CATCH_UP_DAYS * 86_400_000
  )
    .toISOString()
    .slice(0, 10);
  const dates = datesBetween(from, today);
  const done = await redis.hMGet(standingKeys.closed, dates);
  const closed: string[] = [];
  for (const [i, date] of dates.entries())
    if (!done[i] && (await closeDay(date))) closed.push(date);
  return closed;
};

const row = (
  rank: number,
  id: string,
  name: string,
  avatar: string | null,
  extra: Partial<StandingRow>
): StandingRow => ({
  rank,
  name,
  avatar,
  me: id === context.userId,
  points: 0,
  wins: 0,
  podiums: 0,
  live: 0,
  gold: 0,
  silver: 0,
  bronze: 0,
  ...extra,
});

/** The top rows and the rows around yours, from a ranked list of ids. */
const slice = <T extends { id: string }>(
  ranked: T[]
): { top: T[]; around: T[]; aroundFrom: number; myRank: number | null } => {
  const mine = ranked.findIndex((r) => r.id === context.userId);
  const myRank = mine >= 0 ? mine + 1 : null;
  const top = ranked.slice(0, BOARD_TOP);
  const aroundFrom = myRank !== null ? Math.max(1, myRank - BOARD_AROUND) : 0;
  const around =
    myRank !== null && myRank > BOARD_TOP
      ? ranked.slice(aroundFrom - 1, myRank + BOARD_AROUND)
      : [];
  return { top, around, aroundFrom, myRank };
};

/** This week (Monday to Sunday, UTC): closed days' points, plus today's top 10 as provisional. */
export const getWeek = async (nowMs = Date.now()): Promise<StandingsView> => {
  const today = seedOf(nowMs);
  const monday = mondayOf(today);
  await closeOpenDays(today);
  const [closedRows, liveRows] = await Promise.all([
    redis.zRange(standingKeys.week(monday), 0, -1, { by: 'rank' }),
    redis.zRange(keys.board(today), 0, POINTS.length - 1, { by: 'rank' }),
  ]);
  const tallies = new Map<string, WeekTally>(
    closedRows.map((r) => [r.member, fromWeekScore(r.score)])
  );
  const livePlace = new Map(liveRows.map((r, i) => [r.member, i + 1]));
  const ids = [...new Set([...tallies.keys(), ...livePlace.keys()])];
  const ranked = ids
    .map((id) => {
      const base = tallies.get(id) ?? { points: 0, wins: 0, podiums: 0 };
      const place = livePlace.get(id) ?? 0;
      const total = place ? addPlace(base, place) : base;
      return { id, total, live: total.points - base.points };
    })
    .filter((r) => r.total.points > 0)
    .sort((a, b) => compareTally(a.total, b.total) || (a.id < b.id ? -1 : 1));
  const { top, around, aroundFrom, myRank } = slice(ranked);
  const shown = [...top, ...around].map((r) => r.id);
  const [stored, todayRuns] = await Promise.all([
    shown.length ? redis.hMGet(standingKeys.names, shown) : Promise.resolve([]),
    shown.length ? redis.hMGet(keys.runs(today), shown) : Promise.resolve([]),
  ]);
  const names = new Map(
    shown.map((id, i) => [id, stored[i] ?? nameOf(todayRuns[i])])
  );
  const avatars = await avatarsOf([...names.values()]);
  const toRow = (r: (typeof ranked)[number], rank: number): StandingRow => {
    const name = names.get(r.id) ?? '?';
    return row(rank, r.id, name, avatars[name] ?? null, {
      ...r.total,
      live: r.live,
    });
  };
  return {
    which: 'week',
    monday,
    size: ranked.length,
    top: top.map((r, i) => toRow(r, i + 1)),
    around: around.map((r, i) => toRow(r, aroundFrom + i)),
    myRank,
  };
};

/** The hall of fame: everyone's trophies from every closed day, like a medal table. */
export const getFame = async (nowMs = Date.now()): Promise<StandingsView> => {
  const today = seedOf(nowMs);
  await closeOpenDays(today);
  const { userId } = context;
  const [size, top, mine] = await Promise.all([
    redis.zCard(standingKeys.fameRank),
    redis.zRange(standingKeys.fameRank, 0, BOARD_TOP - 1, { by: 'rank' }),
    userId
      ? redis.zRank(standingKeys.fameRank, userId)
      : Promise.resolve(undefined),
  ]);
  const myRank = typeof mine === 'number' ? mine + 1 : null;
  const aroundFrom = myRank !== null ? Math.max(1, myRank - BOARD_AROUND) : 0;
  const near =
    myRank !== null && myRank > BOARD_TOP
      ? await redis.zRange(
          standingKeys.fameRank,
          aroundFrom - 1,
          myRank - 1 + BOARD_AROUND,
          { by: 'rank' }
        )
      : [];
  const ids = [...top, ...near].map((r) => r.member);
  const [names, medals] = await Promise.all([
    ids.length ? redis.hMGet(standingKeys.names, ids) : Promise.resolve([]),
    ids.length ? redis.hMGet(standingKeys.fame, ids) : Promise.resolve([]),
  ]);
  const avatars = await avatarsOf(names.flatMap((n) => (n ? [n] : [])));
  const toRow = (id: string, i: number, rank: number): StandingRow => {
    const name = names[i] ?? '?';
    return row(rank, id, name, avatars[name] ?? null, {
      ...(medals[i] ? readMedals(medals[i]) : NO_MEDALS),
    });
  };
  return {
    which: 'fame',
    monday: mondayOf(today),
    size,
    top: top.map((r, i) => toRow(r.member, i, i + 1)),
    around: near.map((r, i) => toRow(r.member, top.length + i, aroundFrom + i)),
    myRank,
  };
};
