// Demo data (r/SlipstreamRace_dev only), for recording the submission video: the cast
// (`shared/cast.ts`) races this week's days so far, as real runs: the server's own sim drives each
// at its skill against the field of runs already in, so they race in your grid as ghosts, tow you
// and hold you up, and lay tyre marks. Each day gets a post if it has none; finished days close
// with the cast on their boards (week points, trophies), and the hall of fame gets the cast's
// earlier trophies. Today gets about half the cast, so your race lands among them.
//
// One day per scheduler job (`demo-day`), so no request runs long. Everything is listed in
// `ss:demo`, so "Clear demo data" takes it all back off; real players' runs stay, and their week
// points and trophies come out as if the cast had never raced. The posts stay.
import { context, redis, scheduler } from '@devvit/web/server';
import { rankedLuck, seedOf } from '../../shared/api';
import { CAST, castAvatar, castId } from '../../shared/cast';
import { lineup } from '../../shared/lineup';
import { makeRng } from '../../shared/rng';
import type { Bot } from '../../shared/pool';
import { expertSkill, raceBot } from '../../shared/pool';
import { parseRecording } from '../../shared/api';
import type { Recording } from '../../shared/recording';
import { DEFAULT_OPTS, toRecording } from '../../shared/sim';
import {
  datesBetween,
  fameScore,
  mondayOf,
  storeMedals,
} from '../../shared/standings';
import { makeTrack } from '../../shared/track';
import {
  dayParts,
  keys,
  postDay,
  prefixOf,
  rebuildWear,
  storeRun,
} from './day';
import { closeDay, reopenDay, standingKeys } from './standings';

export const DEMO_TASK = 'demo-day';
const STATE_KEY = 'ss:demo';

type DemoState = {
  /** Every date the cast raced (this week's, up to the load's today). */
  dates: string[];
  /** Dates still to race (one per job). */
  pending: string[];
};

const readState = async (): Promise<DemoState | null> => {
  try {
    const v: unknown = JSON.parse((await redis.get(STATE_KEY)) ?? 'null');
    if (typeof v !== 'object' || v === null) return null;
    const dates: unknown = Reflect.get(v, 'dates');
    const pending: unknown = Reflect.get(v, 'pending');
    const strings = (x: unknown): string[] =>
      Array.isArray(x) ? x.filter((s) => typeof s === 'string') : [];
    return { dates: strings(dates), pending: strings(pending) };
  } catch {
    return null;
  }
};

const IDS = CAST.map((_, i) => castId(i));
const NAMES = CAST.map((d) => d.name);

/** Only the dev subreddit: demo data must never fake a public leaderboard. */
export const demoAllowed = (): boolean =>
  (context.subredditName ?? '').toLowerCase().endsWith('_dev');

/** The cast races one day: those who turn up (half as many today), in turn, as real runs. */
const raceDay = async (date: string, today: string): Promise<number> => {
  const track = makeTrack(date);
  const parts = await dayParts(date);
  // A finished day's awards come off first, so it closes again with the cast on its board.
  await reopenDay(date);
  const recs = (await redis.hGetAll(keys.recs(date))) ?? {};
  const pool: Recording[] = Object.values(recs).flatMap((raw) => {
    const r = parseRecording(JSON.parse(raw));
    return r ? [r] : [];
  });
  let raced = 0;
  for (const [i, d] of CAST.entries()) {
    const rng = makeRng(`demo:${date}:${i}`);
    const turnout = date === today ? d.turnout / 2 : d.turnout;
    if (rng.int(100) >= turnout) continue;
    const userId = castId(i);
    const prefix = prefixOf(userId);
    const id = `${prefix}1`;
    const base = expertSkill(track, d.tier);
    const bot: Bot = {
      id,
      name: d.name,
      house: false,
      // A little of their own each day, like the simulated pool.
      skill: {
        ...base,
        margin: Math.max(0, base.margin + rng.int(5) - 2),
        early: base.early + rng.int(5) - 2,
      },
    };
    const field = lineup(pool, parts.house, [], id).field;
    const race = raceBot(
      track,
      bot,
      field,
      DEFAULT_OPTS,
      rankedLuck(date, prefix)
    );
    const rec = toRecording(race, id, d.name, false);
    if (await storeRun(date, userId, rec, track)) {
      pool.push(rec);
      raced++;
    }
  }
  if (date < today) await closeDay(date);
  await postDay(date);
  return raced;
};

/** Starts loading: clears any earlier demo, then races this week's days one job at a time. */
export const loadDemo = async (nowMs = Date.now()): Promise<string[]> => {
  await clearDemo(nowMs);
  const today = seedOf(nowMs);
  const dates = [...datesBetween(mondayOf(today), today), today];
  await redis.hSet(
    keys.avatars,
    Object.fromEntries(CAST.map((d) => [d.name, castAvatar(d)]))
  );
  await redis.hSet(
    keys.looks,
    Object.fromEntries(CAST.map((d) => [d.name, d.look]))
  );
  await redis.hSet(
    standingKeys.names,
    Object.fromEntries(CAST.map((d, i) => [castId(i), d.name]))
  );
  // Their trophies from the weeks before.
  for (const [i, d] of CAST.entries()) {
    const [gold, silver, bronze] = d.history;
    if (gold + silver + bronze === 0) continue;
    const m = { gold, silver, bronze };
    await redis.hSet(standingKeys.fame, { [castId(i)]: storeMedals(m) });
    await redis.zAdd(standingKeys.fameRank, {
      member: castId(i),
      score: fameScore(m),
    });
  }
  const state: DemoState = { dates, pending: [...dates] };
  await redis.set(STATE_KEY, JSON.stringify(state));
  await scheduler.runJob({ name: DEMO_TASK, runAt: new Date(nowMs + 1000) });
  return dates;
};

/** One job: races the next pending day, then queues the next. Null when there's none left. */
export const demoStep = async (
  nowMs = Date.now()
): Promise<{ date: string; raced: number; left: number } | null> => {
  const state = await readState();
  const date = state?.pending[0];
  if (!state || !date) return null;
  const left = state.pending.slice(1);
  // Saved first: a day that fails isn't retried forever.
  await redis.set(STATE_KEY, JSON.stringify({ ...state, pending: left }));
  const raced = await raceDay(date, seedOf(nowMs));
  if (left.length)
    await scheduler.runJob({ name: DEMO_TASK, runAt: new Date(nowMs + 1000) });
  return { date, raced, left: left.length };
};

/** Takes every demo run, point and trophy back off. False if no demo was loaded. */
export const clearDemo = async (nowMs = Date.now()): Promise<boolean> => {
  const state = await readState();
  if (!state) return false;
  const today = seedOf(nowMs);
  for (const date of state.dates) {
    const wasClosed = await reopenDay(date);
    const raws = await redis.hMGet(keys.runs(date), IDS);
    const runIds = raws.flatMap((raw) => {
      const r = raw ? parseRecording(JSON.parse(raw)) : null;
      return r ? [r.id] : [];
    });
    await redis.hDel(keys.runs(date), IDS);
    if (runIds.length) await redis.hDel(keys.recs(date), runIds);
    await redis.zRem(keys.board(date), IDS);
    await redis.hDel(keys.tries(date), IDS);
    await rebuildWear(date);
    if (wasClosed || date < today) await closeDay(date);
  }
  for (const monday of new Set(state.dates.map(mondayOf)))
    await redis.zRem(standingKeys.week(monday), IDS);
  await redis.hDel(standingKeys.fame, IDS);
  await redis.zRem(standingKeys.fameRank, IDS);
  await redis.hDel(standingKeys.names, IDS);
  await redis.hDel(keys.avatars, NAMES);
  await redis.hDel(keys.looks, NAMES);
  await redis.del(STATE_KEY);
  return true;
};
