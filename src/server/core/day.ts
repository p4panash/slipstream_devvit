import { context, redis, reddit } from '@devvit/web/server';
import type {
  DayPack,
  Me,
  SubmitResult,
  Summary,
  Yesterday,
} from '../../shared/api';
import { parseRecording, seedOf } from '../../shared/api';
import type { RacingLines } from '../../shared/line';
import { racingLines } from '../../shared/line';
import { houseDrivers } from '../../shared/pool';
import type { Recording } from '../../shared/recording';
import { makeTrack } from '../../shared/track';
import type { CarDayTally } from '../../shared/verify';
import {
  addRace,
  carRaces,
  emptyTally,
  ownerOf,
  verifyRun,
} from '../../shared/verify';

const keys = {
  /** The day's precomputed parts (racing lines and the bots' runs). */
  parts: (seed: string) => `ss:parts:${seed}`,
  /** userId → that player's best run today (JSON). */
  runs: (seed: string) => `ss:runs:${seed}`,
  /** Board: userId scored by best time (ms). */
  board: (seed: string) => `ss:board:${seed}`,
  /** userId → attempts today. */
  tries: (seed: string) => `ss:tries:${seed}`,
  /** trap id → 1, for every trap hit today. */
  spent: (seed: string) => `ss:spent:${seed}`,
  /** run id → every run that was ever someone's best today (fields name runs by id). */
  recs: (seed: string) => `ss:recs:${seed}`,
  /** userId → when their latest race started (ms), for the real-time check. */
  start: (seed: string) => `ss:start:${seed}`,
  /** userId → their car's day (JSON CarDayTally). */
  carday: (seed: string) => `ss:carday:${seed}`,
  /** seed → post id. */
  posts: 'ss:posts',
};

/** A day's data lives a week (a post can still be opened and raced a few days later). */
const DAY_TTL_S = 8 * 24 * 3600;
/** More real runs than this and the client gets a sample: the top runs plus a spread by rank. */
const RUNS_SENT = 48;
const TOP_KEPT = 8;

type Parts = { lines: RacingLines; house: Recording[] };

const isParts = (v: unknown): v is Parts =>
  typeof v === 'object' &&
  v !== null &&
  'lines' in v &&
  'house' in v &&
  Array.isArray(v.house);

const readJson = (raw: string | undefined | null): unknown => {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

/** The day's racing lines and bots, found once (about a third of a second) and kept in Redis. */
const dayParts = async (seed: string): Promise<Parts> => {
  const cached = readJson(await redis.get(keys.parts(seed)));
  if (isParts(cached)) return cached;
  const track = makeTrack(seed);
  const parts: Parts = {
    lines: racingLines(track),
    house: houseDrivers(track),
  };
  await redis.set(keys.parts(seed), JSON.stringify(parts));
  await redis.expire(keys.parts(seed), DAY_TTL_S);
  return parts;
};

const SEED_RE = /^\d{4}-\d{2}-\d{2}$/;

/** The seed of the post being viewed (stored in its postData), else today's. */
export const seedForPost = (): string => {
  const data = context.postData;
  const seed =
    typeof data === 'object' && data !== null && 'seed' in data
      ? data.seed
      : null;
  return typeof seed === 'string' && SEED_RE.test(seed)
    ? seed
    : seedOf(Date.now());
};

const isNum = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v);
const isNames = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every((x) => typeof x === 'string');

const parseTally = (raw: string | undefined | null): CarDayTally | null => {
  const v = readJson(raw);
  if (typeof v !== 'object' || v === null) return null;
  const t = emptyTally();
  if (!('raced' in v) || !isNum(v.raced)) return null;
  t.raced = v.raced;
  if ('won' in v && isNum(v.won)) t.won = v.won;
  if ('podiums' in v && isNum(v.podiums)) t.podiums = v.podiums;
  if ('towedMs' in v && isNum(v.towedMs)) t.towedMs = v.towedMs;
  if ('heldMs' in v && isNum(v.heldMs)) t.heldMs = v.heldMs;
  if ('beat' in v && isNames(v.beat)) t.beat = v.beat;
  if ('trapped' in v && isNames(v.trapped)) t.trapped = v.trapped;
  return t;
};

/** The day before a seed (YYYY-MM-DD, UTC). */
export const dayBefore = (seed: string): string =>
  seedOf(Date.parse(`${seed}T12:00:00Z`) - 24 * 3600 * 1000);

const yesterdayOf = async (
  seed: string,
  userId: string
): Promise<Yesterday | null> => {
  const y = dayBefore(seed);
  const [best, rank, size, tally] = await Promise.all([
    redis.zScore(keys.board(y), userId),
    redis.zRank(keys.board(y), userId),
    redis.zCard(keys.board(y)),
    redis.hGet(keys.carday(y), userId),
  ]);
  if (typeof best !== 'number') return null;
  return {
    seed: y,
    rank: (rank ?? 0) + 1,
    boardSize: size,
    bestMs: best,
    carDay: parseTally(tally),
  };
};

const prefixOf = (userId: string | undefined): string =>
  userId ? `${userId}.` : 'guest.';

const myInfo = async (seed: string): Promise<Me> => {
  const { userId, username } = context;
  if (!userId)
    return {
      name: null,
      prefix: prefixOf(undefined),
      attempts: 0,
      best: null,
      carDay: null,
      yesterday: null,
    };
  const [tries, raw, tally, yesterday] = await Promise.all([
    redis.hGet(keys.tries(seed), userId),
    redis.hGet(keys.runs(seed), userId),
    redis.hGet(keys.carday(seed), userId),
    yesterdayOf(seed, userId),
  ]);
  return {
    name: username ?? null,
    prefix: prefixOf(userId),
    attempts: Number(tries ?? '0') || 0,
    best: parseRecording(readJson(raw)),
    carDay: parseTally(tally),
    yesterday,
  };
};

/** Which players' runs to send: everyone on a normal day; on a busy one the top and a spread. */
const pickIds = async (seed: string, size: number): Promise<string[]> => {
  if (size <= RUNS_SENT) {
    const rows = await redis.zRange(keys.board(seed), 0, -1, { by: 'rank' });
    return rows.map((r) => r.member);
  }
  const ranks = new Set<number>();
  for (let i = 0; i < TOP_KEPT; i++) ranks.add(i);
  const rest = RUNS_SENT - TOP_KEPT;
  for (let k = 0; k < rest; k++)
    ranks.add(TOP_KEPT + Math.floor(((size - TOP_KEPT) * k) / rest));
  const rows = await Promise.all(
    [...ranks].map((r) => redis.zRange(keys.board(seed), r, r, { by: 'rank' }))
  );
  return rows.flatMap((r) => r.map((x) => x.member));
};

export const getDay = async (seed: string): Promise<DayPack> => {
  const [parts, me, size, spentMap] = await Promise.all([
    dayParts(seed),
    myInfo(seed),
    redis.zCard(keys.board(seed)),
    redis.hGetAll(keys.spent(seed)),
  ]);
  const ids = (await pickIds(seed, size)).filter((id) => id !== context.userId);
  const raws = ids.length ? await redis.hMGet(keys.runs(seed), ids) : [];
  const runs = raws
    .map((raw) => parseRecording(readJson(raw)))
    .filter((r): r is Recording => r !== null);
  return {
    seed,
    lines: parts.lines,
    house: parts.house,
    runs,
    boardSize: size,
    spent: Object.keys(spentMap ?? {}),
    me,
  };
};

export const getSummary = async (seed: string): Promise<Summary> => {
  const { userId } = context;
  const [size, top, mine] = await Promise.all([
    redis.zCard(keys.board(seed)),
    redis.zRange(keys.board(seed), 0, 0, { by: 'rank' }),
    userId
      ? redis.zScore(keys.board(seed), userId)
      : Promise.resolve(undefined),
  ]);
  const first = top[0];
  let leader: Summary['leader'] = null;
  if (first) {
    const rec = parseRecording(
      readJson(await redis.hGet(keys.runs(seed), first.member))
    );
    if (rec) leader = { name: rec.name, timeMs: rec.timeMs };
  }
  return {
    seed,
    boardSize: size,
    leader,
    myBestMs: typeof mine === 'number' ? mine : null,
  };
};

/** A race has started (the countdown): the clock the real-time check runs against. */
export const startRun = async (seed: string): Promise<void> => {
  const { userId } = context;
  if (!userId) return;
  await redis.hSet(keys.start(seed), { [userId]: String(Date.now()) });
  await redis.expire(keys.start(seed), DAY_TTL_S);
};

/** A run can't arrive sooner after its start than this share of its own race time. */
const REAL_TIME_SHARE = 0.95;
/** A start older than this is stale (the run would have finished long ago). */
const START_MAX_AGE_MS = 20 * 60 * 1000;

const ALL_KEYS = [
  keys.runs,
  keys.board,
  keys.tries,
  keys.spent,
  keys.recs,
  keys.carday,
];

/**
 * Saves a finished run, if it checks out:
 * - it's on this post's day, carries your id, and arrives no sooner after its race started
 *   (`startRun`) than the race itself takes: a run can't be computed offline and posted at once;
 * - every car in its field is a run the server knows (a bot, or someone's best today);
 * - replayed from its inputs against that field, the server gets the same finish to the tick.
 *   The server keeps its own replay, so nothing else the client says about the run is trusted.
 * Then: its trap hits are spent for everyone; it becomes your car in others' fields if it's your
 * best; and each real car in its field gets this race added to its owner's car's day.
 */
export const submitRun = async (
  seed: string,
  body: unknown
): Promise<SubmitResult> => {
  const { userId, username } = context;
  const size0 = await redis.zCard(keys.board(seed));
  const refuse = (reason: string): SubmitResult => ({
    saved: false,
    rank: 0,
    boardSize: size0,
    improved: false,
    reason,
  });
  if (!userId || !username)
    return refuse('Log in to put your time on the board');
  const claimed = parseRecording(body);
  if (!claimed) return refuse('That run could not be read');
  if (claimed.seed !== seed) return refuse('That run was on another day');
  if (!claimed.id.startsWith(prefixOf(userId)) || claimed.house)
    return refuse('That run is not yours');

  // Real time: the race must have taken as long as it says.
  const startedRaw = await redis.hGet(keys.start(seed), userId);
  const started = Number(startedRaw ?? 'NaN');
  const now = Date.now();
  if (!Number.isFinite(started) || now - started > START_MAX_AGE_MS)
    return refuse(
      'This race was not started on the server; race again to post a time'
    );
  if (now - started < claimed.timeMs * REAL_TIME_SHARE)
    return refuse('That run arrived faster than it could be driven');
  await redis.hDel(keys.start(seed), [userId]);

  // The field, as the server knows it.
  const parts = await dayParts(seed);
  const houseById = new Map(parts.house.map((h) => [h.id, h]));
  const realIds = claimed.field.filter((id) => !houseById.has(id));
  const realRaws = realIds.length
    ? await redis.hMGet(keys.recs(seed), realIds)
    : [];
  const realById = new Map<string, Recording>();
  realRaws.forEach((raw) => {
    const r = parseRecording(readJson(raw));
    if (r) realById.set(r.id, r);
  });
  const field: Recording[] = [];
  for (const id of claimed.field) {
    const r = houseById.get(id) ?? realById.get(id);
    if (!r || ownerOf(id) === userId)
      return refuse('That run raced cars the server does not know');
    field.push(r);
  }
  // Only traps the server knows were spent count as spent.
  const spentMap = (await redis.hGetAll(keys.spent(seed))) ?? {};
  const spent = claimed.spent.filter((id) => id in spentMap);

  const track = makeTrack(seed);
  const verdict = verifyRun(track, claimed, field, spent, username);
  if (!verdict.ok) {
    console.warn(
      `run refused (${verdict.reason}): ${userId} ${claimed.id} ${claimed.timeMs} ms`
    );
    return refuse('That run did not replay the same on the server');
  }
  const run = verdict.rec;

  await redis.hIncrBy(keys.tries(seed), userId, 1);
  if (run.hits.length)
    await redis.hSet(
      keys.spent(seed),
      Object.fromEntries(run.hits.map((h) => [h, '1']))
    );
  const prev = await redis.zScore(keys.board(seed), userId);
  const improved = typeof prev !== 'number' || run.timeMs < prev;
  if (improved) {
    const json = JSON.stringify(run);
    await redis.hSet(keys.runs(seed), { [userId]: json });
    await redis.hSet(keys.recs(seed), { [run.id]: json });
    await redis.zAdd(keys.board(seed), { member: userId, score: run.timeMs });
  }

  // Each real car in the field: this race joins its owner's car's day.
  for (const c of carRaces(verdict.race)) {
    const owner = ownerOf(c.runId);
    if (!owner || houseById.has(c.runId)) continue;
    const t =
      parseTally(await redis.hGet(keys.carday(seed), owner)) ?? emptyTally();
    await redis.hSet(keys.carday(seed), {
      [owner]: JSON.stringify(addRace(t, c, username)),
    });
  }

  await Promise.all(ALL_KEYS.map((k) => redis.expire(k(seed), DAY_TTL_S)));
  const [rank, size] = await Promise.all([
    redis.zRank(keys.board(seed), userId),
    redis.zCard(keys.board(seed)),
  ]);
  return { saved: true, rank: (rank ?? 0) + 1, boardSize: size, improved };
};

export const postTitle = (seed: string): string => {
  const d = new Date(`${seed}T12:00:00Z`);
  const day = d.toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
  return `Slipstream · ${day}: today's circuit`;
};

/** Posts the day's race (once per day unless `again`). Returns the post id. */
export const postDay = async (
  seed: string,
  again = false
): Promise<{ postId: string; created: boolean }> => {
  const known = await redis.hGet(keys.posts, seed);
  if (known && !again) return { postId: known, created: false };
  // Warm the day's parts so the first player doesn't wait for the line search.
  await dayParts(seed);
  const post = await reddit.submitCustomPost({
    title: postTitle(seed),
    entry: 'default',
    postData: { seed },
    textFallback: {
      text: 'Slipstream: a daily lane racer. Open this post in the Reddit app or on new Reddit to race.',
    },
  });
  await redis.hSet(keys.posts, { [seed]: post.id });
  return { postId: post.id, created: true };
};
