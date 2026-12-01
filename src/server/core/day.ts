import { context, redis, reddit } from '@devvit/web/server';
import type { DayPack, Me, SubmitResult, Summary } from '../../shared/api';
import { parseRecording, seedOf } from '../../shared/api';
import type { RacingLines } from '../../shared/line';
import { racingLines } from '../../shared/line';
import { houseDrivers } from '../../shared/pool';
import type { Recording } from '../../shared/recording';
import { makeTrack } from '../../shared/track';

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

const prefixOf = (userId: string | undefined): string =>
  userId ? `${userId}.` : 'guest.';

const myInfo = async (seed: string): Promise<Me> => {
  const { userId, username } = context;
  if (!userId)
    return { name: null, prefix: prefixOf(undefined), attempts: 0, best: null };
  const [tries, raw] = await Promise.all([
    redis.hGet(keys.tries(seed), userId),
    redis.hGet(keys.runs(seed), userId),
  ]);
  return {
    name: username ?? null,
    prefix: prefixOf(userId),
    attempts: Number(tries ?? '0') || 0,
    best: parseRecording(readJson(raw)),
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

/**
 * Saves a finished run: its trap hits count for everyone after; the run itself replaces your
 * car in other players' fields only if it beat your best. Sanity checks only: the run must be on
 * this day's circuit, carry your id and name, and not be impossibly fast (well ahead of PaceBot,
 * the bot on the racing line).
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
  const rec = parseRecording(body);
  if (!rec) return refuse('That run could not be read');
  if (rec.seed !== seed) return refuse('That run was on another day');
  if (!rec.id.startsWith(prefixOf(userId)) || rec.house)
    return refuse('That run is not yours');
  const parts = await dayParts(seed);
  const pace = Math.min(...parts.house.map((h) => h.timeMs));
  if (rec.timeMs < Math.floor(pace * 0.8))
    return refuse('That time is not possible');
  const run: Recording = { ...rec, name: username };

  await redis.hIncrBy(keys.tries(seed), userId, 1);
  if (run.hits.length)
    await redis.hSet(
      keys.spent(seed),
      Object.fromEntries(run.hits.map((h) => [h, '1']))
    );
  const prev = await redis.zScore(keys.board(seed), userId);
  const improved = typeof prev !== 'number' || run.timeMs < prev;
  if (improved) {
    await redis.hSet(keys.runs(seed), { [userId]: JSON.stringify(run) });
    await redis.zAdd(keys.board(seed), { member: userId, score: run.timeMs });
  }
  await Promise.all(
    [keys.runs, keys.board, keys.tries, keys.spent].map((k) =>
      redis.expire(k(seed), DAY_TTL_S)
    )
  );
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
