import { context, redis, reddit } from '@devvit/web/server';
import type {
  BoardRow,
  BoardView,
  DayPack,
  HintId,
  HintPlatform,
  Hints,
  Me,
  SubmitResult,
  Summary,
  Yesterday,
} from '../../shared/api';
import {
  HINT_IDS,
  noHints,
  parseRecording,
  rankedLuck,
  seedOf,
} from '../../shared/api';
import type { RacingLines } from '../../shared/line';
import type { Look } from '../../shared/looks';
import { lookFromString, lookToString, parseLook } from '../../shared/looks';
import { racingLines } from '../../shared/line';
import { DIFFICULTY_NAMES, SCENE_NAMES, dayOf } from '../../shared/day';
import { isClosed } from '../../shared/standings';
import { houseDrivers } from '../../shared/pool';
import type { Recording } from '../../shared/recording';
import type { Track } from '../../shared/track';
import { makeTrack } from '../../shared/track';
import type { WearPack } from '../../shared/wear';
import {
  addWear,
  emptyWear,
  packWear,
  readWear,
  storeWear,
  wearOf,
  wearRows,
} from '../../shared/wear';
import type { CarDayTally } from '../../shared/verify';
import {
  addRace,
  carRaces,
  emptyTally,
  ownerOf,
  verifyRun,
} from '../../shared/verify';

export const keys = {
  /**
   * The day's precomputed parts (racing lines and the bots' runs). Versioned: v2 when the circuit
   * and the house bots began to follow the day's difficulty (parts cached before would be stale).
   */
  parts: (seed: string) => `ss:parts:v2:${seed}`,
  /** userId → that player's ranked run today (JSON): their first finished race. */
  runs: (seed: string) => `ss:runs:${seed}`,
  /** Board: userId scored by their ranked race's time (ms). */
  board: (seed: string) => `ss:board:${seed}`,
  /** userId → attempts today. */
  tries: (seed: string) => `ss:tries:${seed}`,
  /** trap id → 1, for every trap hit today. */
  /** run id → every ranked run today (fields name runs by id). */
  recs: (seed: string) => `ss:recs:${seed}`,
  /** userId → when their latest race started (ms), for the real-time check. */
  start: (seed: string) => `ss:start:${seed}`,
  /** userId → their car's day (JSON CarDayTally). */
  carday: (seed: string) => `ss:carday:${seed}`,
  /** Tyre marks: the rubber every accepted run laid on the lap (`storeWear`). */
  wear: (seed: string) => `ss:wear:${seed}`,
  /** seed → post id. */
  posts: 'ss:posts',
  /** username → Reddit avatar URL (cached when a race is saved, or on a player's first visit). */
  avatars: 'ss:avatars',
  /** username → their car (`model:paint:decal:decalColour`), keyed by name like the avatars. */
  looks: 'ss:looks',
  /** A player's lasting flags: `hint:{platform}:{id}` once they've done a hint's action. */
  user: (userId: string) => `ss:user:${userId}`,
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
export const dayParts = async (seed: string): Promise<Parts> => {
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

/** The seed of the post being viewed (stored in its postData), else today's. A date, or a past-date
 * post's `date~difficulty.place.time`. */
export const seedForPost = (): string => {
  const data = context.postData;
  const seed =
    typeof data === 'object' && data !== null && 'seed' in data
      ? data.seed
      : null;
  return typeof seed === 'string' && dayOf(seed).date !== null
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

/** Caches a player's Reddit avatar. Soft-fails: no avatar means a colour disc in the UI. */
const cacheAvatar = async (username: string): Promise<string | null> => {
  try {
    const url = await reddit.getSnoovatarUrl(username);
    if (url) {
      await redis.hSet(keys.avatars, { [username]: url });
      return url;
    }
  } catch (error) {
    console.warn(`No avatar for ${username}:`, error);
  }
  return null;
};

/** Cached avatars for some usernames (missing ones are left out). */
export const avatarsOf = async (
  names: string[]
): Promise<Record<string, string>> => {
  const uniq = [...new Set(names)];
  if (!uniq.length) return {};
  const urls = await redis.hMGet(keys.avatars, uniq);
  const out: Record<string, string> = {};
  uniq.forEach((n, i) => {
    const u = urls[i];
    if (u) out[n] = u;
  });
  return out;
};

/** Saved looks for some usernames (players without one are left out). */
const looksOf = async (names: string[]): Promise<Record<string, Look>> => {
  const uniq = [...new Set(names)];
  if (!uniq.length) return {};
  const raws = await redis.hMGet(keys.looks, uniq);
  const out: Record<string, Look> = {};
  uniq.forEach((n, i) => {
    const l = lookFromString(raws[i]);
    if (l) out[n] = l;
  });
  return out;
};

/** Your car, picked on the Customize car screen: `{ model, paint, decal, decalColour }`. */
export const saveLook = async (body: unknown): Promise<boolean> => {
  const { userId, username } = context;
  const look = parseLook(body);
  if (!userId || !username || !look) return false;
  await redis.hSet(keys.looks, { [username]: lookToString(look) });
  return true;
};

/** The day before a seed's date (YYYY-MM-DD, UTC); a past-date post's is the day before its date. */
export const dayBefore = (seed: string): string =>
  seedOf(
    Date.parse(`${dayOf(seed).date ?? seed}T12:00:00Z`) - 24 * 3600 * 1000
  );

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

/** The hints a player has done, per platform, from their `ss:user` flags. */
export const hintsOf = (flags: Record<string, string>): Hints => {
  const out = noHints();
  for (const k of Object.keys(flags)) {
    const [kind, platform, id] = k.split(':');
    const p = platformOf(platform);
    const h = hintOf(id);
    if (kind === 'hint' && p && h) out[p].push(h);
  }
  return out;
};

const platformOf = (v: unknown): HintPlatform | null =>
  v === 'touch' || v === 'keys' ? v : null;
const hintOf = (v: unknown): HintId | null =>
  HINT_IDS.find((h) => h === v) ?? null;

/** A hint's action done on a platform: it isn't shown there again. */
export const saveHint = async (body: unknown): Promise<boolean> => {
  const { userId } = context;
  if (!userId || typeof body !== 'object' || body === null) return false;
  const p = 'platform' in body ? platformOf(body.platform) : null;
  const h = 'hint' in body ? hintOf(body.hint) : null;
  if (!p || !h) return false;
  await redis.hSet(keys.user(userId), { [`hint:${p}:${h}`]: '1' });
  return true;
};

export const prefixOf = (userId: string | undefined): string =>
  userId ? `${userId}.` : 'guest.';

const myInfo = async (seed: string): Promise<Me> => {
  const { userId, username } = context;
  if (!userId)
    return {
      name: null,
      prefix: prefixOf(undefined),
      attempts: 0,
      ranked: null,
      rank: null,
      carDay: null,
      yesterday: null,
      hints: noHints(),
      look: null,
    };
  const [tries, raw, rank, tally, yesterday, flags, look] = await Promise.all([
    redis.hGet(keys.tries(seed), userId),
    redis.hGet(keys.runs(seed), userId),
    redis.zRank(keys.board(seed), userId),
    redis.hGet(keys.carday(seed), userId),
    yesterdayOf(seed, userId),
    redis.hGetAll(keys.user(userId)),
    username ? redis.hGet(keys.looks, username) : Promise.resolve(undefined),
  ]);
  const ranked = parseRecording(readJson(raw));
  return {
    name: username ?? null,
    prefix: prefixOf(userId),
    attempts: Number(tries ?? '0') || 0,
    ranked,
    rank: ranked && typeof rank === 'number' ? rank + 1 : null,
    carDay: parseTally(tally),
    yesterday,
    hints: hintsOf(flags ?? {}),
    look: lookFromString(look),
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
  const [parts, me, size, wear] = await Promise.all([
    dayParts(seed),
    myInfo(seed),
    redis.zCard(keys.board(seed)),
    wearPack(seed, makeTrack(seed)),
  ]);
  const ids = (await pickIds(seed, size)).filter((id) => id !== context.userId);
  const raws = ids.length ? await redis.hMGet(keys.runs(seed), ids) : [];
  const runs = raws
    .map((raw) => parseRecording(readJson(raw)))
    .filter((r): r is Recording => r !== null);
  const names = [...runs.map((r) => r.name), ...(me.name ? [me.name] : [])];
  const [avatars, looks] = await Promise.all([
    avatarsOf(names),
    looksOf(names),
  ]);
  // Your own avatar, fetched once and cached, so your car and dot show it from your first race.
  if (me.name && !avatars[me.name]) {
    const url = await cacheAvatar(me.name);
    if (url) avatars[me.name] = url;
  }
  return {
    seed,
    lines: parts.lines,
    house: parts.house,
    runs,
    boardSize: size,
    wear,
    closed: isClosed(seed, Date.now()),
    me,
    avatars,
    looks,
  };
};

export const getSummary = async (seed: string): Promise<Summary> => {
  const { userId, username } = context;
  const [size, fastest, mine, myRank] = await Promise.all([
    redis.zCard(keys.board(seed)),
    redis.zRange(keys.board(seed), 0, RACERS - 1, { by: 'rank' }),
    userId
      ? redis.zScore(keys.board(seed), userId)
      : Promise.resolve(undefined),
    userId ? redis.zRank(keys.board(seed), userId) : Promise.resolve(undefined),
  ]);
  // The fastest few, for the board line and the map (the runs' JSON is read for their names).
  const names = fastest.length
    ? (
        await redis.hMGet(
          keys.runs(seed),
          fastest.map((r) => r.member)
        )
      ).map((raw) => nameOf(raw))
    : [];
  const avatars = await avatarsOf([...names, ...(username ? [username] : [])]);
  const first = fastest[0];
  return {
    seed,
    boardSize: size,
    leader: first && names[0] ? { name: names[0], timeMs: first.score } : null,
    loggedIn: Boolean(userId),
    myTimeMs: typeof mine === 'number' ? mine : null,
    myRank:
      typeof mine === 'number' && typeof myRank === 'number'
        ? myRank + 1
        : null,
    racers: names.map((name, i) => ({
      name,
      avatar: avatars[name] ?? null,
      me: fastest[i]?.member === userId,
    })),
    myAvatar: username ? (avatars[username] ?? null) : null,
  };
};

/** How many of today's fastest the feed card's map shows. */
const RACERS = 3;

/** How many rows a board shows from the top, and either side of yours further down. */
export const BOARD_TOP = 25;
export const BOARD_AROUND = 2;

export const nameOf = (raw: string | undefined | null): string => {
  const v = readJson(raw);
  return typeof v === 'object' &&
    v !== null &&
    'name' in v &&
    typeof v.name === 'string'
    ? v.name
    : '?';
};

/** Today's board (or yesterday's): the top rows and the rows around yours. */
export const getBoard = async (
  seed: string,
  which: 'today' | 'yesterday'
): Promise<BoardView> => {
  const { userId } = context;
  const day = which === 'today' ? seed : dayBefore(seed);
  const [size, top, mine] = await Promise.all([
    redis.zCard(keys.board(day)),
    redis.zRange(keys.board(day), 0, BOARD_TOP - 1, { by: 'rank' }),
    userId ? redis.zRank(keys.board(day), userId) : Promise.resolve(undefined),
  ]);
  const myRank = typeof mine === 'number' ? mine + 1 : null;
  const near =
    myRank !== null && myRank > BOARD_TOP
      ? await redis.zRange(
          keys.board(day),
          myRank - 1 - BOARD_AROUND,
          myRank - 1 + BOARD_AROUND,
          { by: 'rank' }
        )
      : [];
  const ids = [...top, ...near].map((r) => r.member);
  const raws = ids.length ? await redis.hMGet(keys.runs(day), ids) : [];
  const names = new Map(ids.map((id, i) => [id, nameOf(raws[i])]));
  const avatars = await avatarsOf([...names.values()]);
  const rows = (
    list: { member: string; score: number }[],
    from: number
  ): BoardRow[] =>
    list.map((r, i) => ({
      rank: from + i,
      name: names.get(r.member) ?? '?',
      timeMs: r.score,
      me: r.member === userId,
      avatar: avatars[names.get(r.member) ?? ''] ?? null,
    }));
  return {
    seed: day,
    size,
    top: rows(top, 1),
    around:
      myRank !== null && near.length ? rows(near, myRank - BOARD_AROUND) : [],
    myRank,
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
  keys.recs,
  keys.carday,
  keys.wear,
];

/**
 * Lays an accepted run's rubber on the day's tyre marks. Two runs saved at once mustn't lose one:
 * the read and write go in a transaction (WATCH), tried up to 3 times. A failure never refuses
 * the run: its marks are just missing.
 */
const layRubber = async (
  seed: string,
  track: Track,
  run: Recording
): Promise<void> => {
  const rows = wearRows(track);
  const add = wearOf(track, run);
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const tx = await redis.watch(keys.wear(seed));
      const now =
        readWear(await redis.get(keys.wear(seed)), rows) ?? emptyWear(rows);
      await tx.multi();
      await tx.set(keys.wear(seed), storeWear(addWear(now, add)));
      const done: unknown = await tx.exec();
      if (Array.isArray(done) && done.length > 0) return;
    } catch (error) {
      console.warn('tyre marks not laid:', error);
    }
  }
};

/**
 * Saves a ranked run that has passed every check (or a demo driver's): the player's run for the
 * day, its recording for later fields, the board, the attempt, its tyre marks. False if the player
 * already has one (the first to arrive wins).
 */
export const storeRun = async (
  seed: string,
  userId: string,
  run: Recording,
  track: Track
): Promise<boolean> => {
  const json = JSON.stringify(run);
  if (!(await redis.hSetNX(keys.runs(seed), userId, json))) return false;
  await redis.hSet(keys.recs(seed), { [run.id]: json });
  await redis.zAdd(keys.board(seed), { member: userId, score: run.timeMs });
  await redis.hIncrBy(keys.tries(seed), userId, 1);
  await layRubber(seed, track, run);
  await Promise.all(ALL_KEYS.map((k) => redis.expire(k(seed), DAY_TTL_S)));
  return true;
};

/** The day's tyre marks rebuilt from the runs it still has (after demo runs are taken off). */
export const rebuildWear = async (seed: string): Promise<void> => {
  const track = makeTrack(seed);
  let w = emptyWear(wearRows(track));
  const recs = (await redis.hGetAll(keys.recs(seed))) ?? {};
  for (const raw of Object.values(recs)) {
    const r = parseRecording(readJson(raw));
    if (r) w = addWear(w, wearOf(track, r));
  }
  if (w.runs > 0) await redis.set(keys.wear(seed), storeWear(w));
  else await redis.del(keys.wear(seed));
};

/** Today's tyre marks for the day pack (null before any run). */
const wearPack = async (
  seed: string,
  track: Track
): Promise<WearPack | null> => {
  const w = readWear(await redis.get(keys.wear(seed)), wearRows(track));
  return w && w.runs > 0 ? packWear(w) : null;
};

/**
 * Saves your ranked race (your first finished race of the day), if it checks out:
 * - it's on this post's day, carries your id, and arrives no sooner after its race started
 *   (`startRun`) than the race itself takes: a run can't be computed offline and posted at once;
 * - every car in its field is a run the server knows (a bot, or someone's best today);
 * - replayed from its inputs against that field, the server gets the same finish to the tick.
 *   The server keeps its own replay, so nothing else the client says about the run is trusted.
 * Then: it goes on the board and becomes your car in others' fields, and each real car in its
 * field gets this race added to its owner's car's day. Its luck (boxes, rivals' items) is the
 * server's: `rankedLuck` from your id prefix.
 * Races after it are practice: the client doesn't send them, and the server refuses them.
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
    reason,
  });
  const already = (): SubmitResult =>
    refuse('Your race today is already in: this one was practice');
  if (!userId || !username)
    return refuse('Log in to put your time on the board');
  const claimed = parseRecording(body);
  if (!claimed) return refuse('That run could not be read');
  if (claimed.seed !== seed) return refuse('That run was on another day');
  if (isClosed(seed, Date.now()))
    return refuse(
      'This day is over and its board is final: this one was practice'
    );
  if (!claimed.id.startsWith(prefixOf(userId)) || claimed.house)
    return refuse('That run is not yours');
  if (typeof (await redis.zScore(keys.board(seed), userId)) === 'number')
    return already();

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
  const track = makeTrack(seed);
  const verdict = verifyRun(
    track,
    claimed,
    field,
    username,
    rankedLuck(seed, prefixOf(userId))
  );
  if (!verdict.ok) {
    console.warn(
      `run refused (${verdict.reason}): ${userId} ${claimed.id} ${claimed.timeMs} ms`
    );
    return refuse('That run did not replay the same on the server');
  }
  const run = verdict.rec;

  // One ranked race: the first to get here wins, even if two arrive together.
  if (!(await storeRun(seed, userId, run, track))) return already();
  await cacheAvatar(username);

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

  const [rank, size] = await Promise.all([
    redis.zRank(keys.board(seed), userId),
    redis.zCard(keys.board(seed)),
  ]);
  return { saved: true, rank: (rank ?? 0) + 1, boardSize: size };
};

/** A date as "Friday 20 November" (UTC). */
export const longDate = (date: string): string =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });

export const postTitle = (seed: string): string => {
  const d = dayOf(seed);
  const date = d.date ?? seed;
  return d.custom
    ? `Slipstream · ${longDate(date)} rerun: ${DIFFICULTY_NAMES[d.difficulty]}, ${SCENE_NAMES[d.scene]} at ${d.time === 'sunset' ? 'sunset' : 'midday'}`
    : `Slipstream · ${longDate(date)}: today's circuit`;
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

// --- Moderator tools: reset my race, reset my tutorials (to test the first-race flow again) ---

/** The day of the post a menu action was used on (its postData, or the posts index), else today. */
export const seedOfMenuPost = async (): Promise<string> => {
  const data = context.postData;
  if (
    typeof data === 'object' &&
    data !== null &&
    'seed' in data &&
    typeof data.seed === 'string' &&
    dayOf(data.seed).date !== null
  )
    return data.seed;
  const { postId } = context;
  if (postId) {
    const all = (await redis.hGetAll(keys.posts)) ?? {};
    const hit = Object.entries(all).find(([, id]) => id === postId);
    if (hit) return hit[0];
  }
  return seedOf(Date.now());
};

/**
 * Takes your ranked race off a day: off the board and out of later drivers' fields, with your
 * car's day; the next race you finish is ranked again. Kept: the run itself by id (fields already
 * raced name it), and the attempt count (so the next run gets a new id).
 */
export const resetMyRace = async (seed: string): Promise<boolean> => {
  const { userId } = context;
  if (!userId) return false;
  const had =
    typeof (await redis.zScore(keys.board(seed), userId)) === 'number';
  await Promise.all([
    redis.hDel(keys.runs(seed), [userId]),
    redis.zRem(keys.board(seed), [userId]),
    redis.hDel(keys.carday(seed), [userId]),
    redis.hDel(keys.start(seed), [userId]),
  ]);
  return had;
};

/** Forgets the in-race hints you've done, on every platform: they show again. */
export const resetMyHints = async (): Promise<number> => {
  const { userId } = context;
  if (!userId) return 0;
  const flags = (await redis.hGetAll(keys.user(userId))) ?? {};
  const hints = Object.keys(flags).filter((k) => k.startsWith('hint:'));
  if (hints.length) await redis.hDel(keys.user(userId), hints);
  return hints.length;
};
