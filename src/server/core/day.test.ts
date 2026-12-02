// The ranked race rule on the server, against an in-memory Redis: one ranked race a day (the first
// that finishes and checks out); races after it are practice and are refused.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { isDay, isSummary, rankedLuck } from '../../shared/api';
import { lineup } from '../../shared/lineup';
import { expertSkill, houseDrivers, placeField } from '../../shared/pool';
import { makeDriver } from '../../shared/driver';
import type { Recording } from '../../shared/recording';
import { DEFAULT_OPTS, runRace, toRecording } from '../../shared/sim';
import { makeTrack } from '../../shared/track';

type Z = { member: string; score: number };

const fake = vi.hoisted(() => {
  const str = new Map<string, string>();
  const hashes = new Map<string, Map<string, string>>();
  const zsets = new Map<string, Map<string, number>>();
  const hash = (k: string): Map<string, string> => {
    const h = hashes.get(k) ?? new Map<string, string>();
    hashes.set(k, h);
    return h;
  };
  const zset = (k: string): Map<string, number> => {
    const z = zsets.get(k) ?? new Map<string, number>();
    zsets.set(k, z);
    return z;
  };
  const sorted = (k: string): Z[] =>
    [...zset(k)]
      .map(([member, score]) => ({ member, score }))
      .sort((a, b) => a.score - b.score);
  const redis = {
    get: async (k: string) => str.get(k),
    del: async (...ks: string[]) => {
      for (const k of ks) {
        str.delete(k);
        hashes.delete(k);
        zsets.delete(k);
      }
    },
    set: async (k: string, v: string) => void str.set(k, v),
    expire: async () => {},
    // A transaction: queued sets apply at exec (no other writer in these tests).
    watch: async () => {
      const queued: [string, string][] = [];
      const tx = {
        multi: async () => {},
        set: async (k: string, v: string) => {
          queued.push([k, v]);
          return tx;
        },
        exec: async () => {
          for (const [k, v] of queued) str.set(k, v);
          return queued.map(() => 'OK');
        },
      };
      return tx;
    },
    hGet: async (k: string, f: string) => hash(k).get(f),
    hSet: async (k: string, o: Record<string, string>) => {
      for (const [f, v] of Object.entries(o)) hash(k).set(f, v);
      return Object.keys(o).length;
    },
    hSetNX: async (k: string, f: string, v: string) => {
      if (hash(k).has(f)) return 0;
      hash(k).set(f, v);
      return 1;
    },
    hGetAll: async (k: string) => Object.fromEntries(hash(k)),
    hMGet: async (k: string, fs: string[]) =>
      fs.map((f) => hash(k).get(f) ?? null),
    hDel: async (k: string, fs: string[]) => {
      for (const f of fs) hash(k).delete(f);
      return fs.length;
    },
    hIncrBy: async (k: string, f: string, n: number) => {
      const v = Number(hash(k).get(f) ?? '0') + n;
      hash(k).set(f, String(v));
      return v;
    },
    zAdd: async (k: string, ...ms: Z[]) => {
      for (const m of ms) zset(k).set(m.member, m.score);
      return ms.length;
    },
    zScore: async (k: string, m: string) => zset(k).get(m),
    zIncrBy: async (k: string, m: string, n: number) => {
      const v = (zset(k).get(m) ?? 0) + n;
      zset(k).set(m, v);
      return v;
    },
    zRem: async (k: string, ms: string[]) => {
      for (const m of ms) zset(k).delete(m);
      return ms.length;
    },
    zRank: async (k: string, m: string) => {
      const i = sorted(k).findIndex((r) => r.member === m);
      return i < 0 ? undefined : i;
    },
    zCard: async (k: string) => zset(k).size,
    zRange: async (k: string, a: number, b: number) => {
      const all = sorted(k);
      return all.slice(Math.max(0, a), b < 0 ? all.length + b + 1 : b + 1);
    },
  };
  const context: {
    userId?: string | undefined;
    username?: string | undefined;
    postData?: unknown;
    subredditName?: string | undefined;
  } = {};
  const jobs: string[] = [];
  const posts: string[] = [];
  const reset = (): void => {
    str.clear();
    hashes.clear();
    zsets.clear();
    jobs.length = 0;
    posts.length = 0;
  };
  return { redis, context, reset, jobs, posts };
});

vi.mock('@devvit/web/server', () => ({
  redis: fake.redis,
  context: fake.context,
  reddit: {
    // "racer" has a Reddit avatar; others don't.
    getSnoovatarUrl: async (name: string) =>
      name === 'racer' ? 'https://example.test/racer.png' : undefined,
    submitCustomPost: async (p: { postData: { seed: string } }) => {
      fake.posts.push(p.postData.seed);
      return { id: `t3_${fake.posts.length}` };
    },
  },
  scheduler: {
    runJob: async (j: { name: string }) => {
      fake.jobs.push(j.name);
      return 'job';
    },
  },
}));

const {
  getBoard,
  getDay,
  getSummary,
  postTitle,
  resetMyHints,
  resetMyRace,
  saveHint,
  saveLook,
  startRun,
  submitRun,
} = await import('./day');

const { closeDay, getFame, getWeek } = await import('./standings');
const { clearDemo, demoAllowed, demoStep, loadDemo } = await import('./demo');

const SEED = '2026-12-01';
const track = makeTrack(SEED);
const house = houseDrivers(track);

/** An honest race against the bots, as the client would send it. */
const honestRun = (id: string, lane: number): Recording => {
  const field = lineup([], house, [], id).field;
  const race = runRace(
    track,
    placeField(field, lane),
    makeDriver(track, expertSkill(track, 'quick'), id),
    DEFAULT_OPTS,
    lane,
    // The server replays a ranked race with its own luck, from your id prefix.
    rankedLuck(SEED, id.slice(0, id.lastIndexOf('.') + 1))
  );
  return JSON.parse(JSON.stringify(toRecording(race, id, 'me', false)));
};

/** Starts a race on the server, lets real time pass, and sends the run. */
const raceAndSend = async (rec: Recording) => {
  await startRun(SEED);
  vi.setSystemTime(Date.now() + rec.timeMs + 1000);
  return submitRun(SEED, rec);
};

beforeEach(() => {
  fake.reset();
  vi.useFakeTimers();
  vi.setSystemTime(Date.parse(`${SEED}T15:00:00Z`));
  fake.context.userId = 't2_me';
  fake.context.username = 'racer';
  fake.context.postData = { seed: SEED };
});
afterEach(() => {
  vi.useRealTimers();
});

describe('one ranked race a day', () => {
  test('the first finished race goes on the board', async () => {
    const res = await raceAndSend(honestRun('t2_me.1', 1));
    expect(res.saved).toBe(true);
    expect(res.rank).toBe(1);
    const day = await getDay(SEED);
    // The client takes it (not the offline glimpse).
    expect(isDay(day)).toBe(true);
    expect(day.me.ranked?.id).toBe('t2_me.1');
    expect(day.me.rank).toBe(1);
    const sum = await getSummary(SEED);
    expect(isSummary(sum)).toBe(true);
    expect(sum.myRank).toBe(1);
    expect(sum.loggedIn).toBe(true);
  });

  test('a second race is refused, and the first stays as it was', async () => {
    const first = honestRun('t2_me.1', 1);
    await raceAndSend(first);
    const second = honestRun('t2_me.2', 3);
    const res = await raceAndSend(second);
    expect(res.saved).toBe(false);
    expect(res.reason).toMatch(/already in/);
    const day = await getDay(SEED);
    expect(day.me.ranked?.id).toBe('t2_me.1');
    const sum = await getSummary(SEED);
    expect(sum.myTimeMs).toBe(day.me.ranked?.timeMs);
  });

  test('a race started and never sent leaves the ranked race open', async () => {
    await startRun(SEED);
    const res = await raceAndSend(honestRun('t2_me.1', 2));
    expect(res.saved).toBe(true);
  });

  test('logged out: nothing is saved', async () => {
    fake.context.userId = undefined;
    fake.context.username = undefined;
    const res = await submitRun(SEED, honestRun('guest.1', 1));
    expect(res.saved).toBe(false);
    expect((await getSummary(SEED)).loggedIn).toBe(false);
  });
});

describe('tyre marks', () => {
  test('none before a run; each accepted run lays rubber, a refused one none', async () => {
    expect((await getDay(SEED)).wear).toBeNull();
    await raceAndSend(honestRun('t2_me.1', 1));
    const one = (await getDay(SEED)).wear;
    expect(one?.runs).toBe(1);
    expect(one?.cells.length).toBeGreaterThan(100);
    // Refused (already in): no rubber.
    await raceAndSend(honestRun('t2_me.2', 2));
    expect((await getDay(SEED)).wear?.runs).toBe(1);
    fake.context.userId = 't2_other';
    fake.context.username = 'other';
    await raceAndSend(honestRun('t2_other.1', 3));
    expect((await getDay(SEED)).wear?.runs).toBe(2);
  });
});

describe('board', () => {
  test('rows by time, yours marked; yesterday is empty', async () => {
    await raceAndSend(honestRun('t2_me.1', 1));
    fake.context.userId = 't2_other';
    fake.context.username = 'other';
    await raceAndSend(honestRun('t2_other.1', 2));
    const b = await getBoard(SEED, 'today');
    expect(b.size).toBe(2);
    expect(b.top.map((r) => r.name).sort()).toEqual(['other', 'racer']);
    expect(b.top.filter((r) => r.me).map((r) => r.name)).toEqual(['other']);
    expect(b.top[0]!.timeMs).toBeLessThanOrEqual(b.top[1]!.timeMs);
    expect(b.top.find((r) => r.name === 'racer')?.avatar).toBe(
      'https://example.test/racer.png'
    );
    expect(b.top.find((r) => r.name === 'other')?.avatar).toBeNull();
    const sum = await getSummary(SEED);
    expect(sum.racers.map((r) => r.name).sort()).toEqual(['other', 'racer']);
    expect(sum.myAvatar).toBeNull();
    const day = await getDay(SEED);
    expect(day.avatars['racer']).toBe('https://example.test/racer.png');
    const y = await getBoard(SEED, 'yesterday');
    expect(y.size).toBe(0);
    expect(y.seed).toBe('2026-11-30');
  });
});

describe('hints', () => {
  test('saved per platform; junk refused', async () => {
    expect(await saveHint({ platform: 'touch', hint: 'brake' })).toBe(true);
    expect(await saveHint({ platform: 'keys', hint: 'lanes' })).toBe(true);
    expect(await saveHint({ platform: 'tv', hint: 'lanes' })).toBe(false);
    // The old racing-line hint is gone.
    expect(await saveHint({ platform: 'keys', hint: 'lane' })).toBe(false);
    expect(await saveHint({ platform: 'keys', hint: 'nope' })).toBe(false);
    const day = await getDay(SEED);
    expect(day.me.hints).toEqual({ touch: ['brake'], keys: ['lanes'] });
  });
});

describe('looks', () => {
  const look = {
    model: 'gt',
    paint: 'teal',
    decal: 'twin',
    decalColour: 'white',
  };

  test('yours is saved and comes back with the day; junk and logged out are refused', async () => {
    expect((await getDay(SEED)).me.look).toBeNull();
    expect(await saveLook(look)).toBe(true);
    expect(await saveLook({ ...look, model: 'tank' })).toBe(false);
    expect(await saveLook({ ...look, paint: '#ff0000' })).toBe(false);
    expect(await saveLook('gt:teal:twin:white')).toBe(false);
    const day = await getDay(SEED);
    expect(day.me.look).toEqual(look);
    expect(day.looks.racer).toEqual(look);
    fake.context.userId = undefined;
    fake.context.username = undefined;
    expect(await saveLook(look)).toBe(false);
    expect((await getDay(SEED)).me.look).toBeNull();
  });

  test("other players' looks come with their runs; players without one are left out", async () => {
    fake.context.userId = 't2_rival';
    fake.context.username = 'rival';
    await raceAndSend(honestRun('t2_rival.1', 1));
    await saveLook({ ...look, model: 'van', decal: 'roundel' });
    fake.context.userId = 't2_plain';
    fake.context.username = 'plain';
    await raceAndSend(honestRun('t2_plain.1', 2));
    fake.context.userId = 't2_me';
    fake.context.username = 'racer';
    const day = await getDay(SEED);
    expect(day.runs.map((r) => r.name).sort()).toEqual(['plain', 'rival']);
    expect(day.looks.rival?.model).toBe('van');
    expect(day.looks.rival?.decal).toBe('roundel');
    expect('plain' in day.looks).toBe(false);
  });
});

describe('moderator resets', () => {
  test('reset my race: off the board, and the next race is ranked again', async () => {
    await raceAndSend(honestRun('t2_me.1', 1));
    expect(await resetMyRace(SEED)).toBe(true);
    const day = await getDay(SEED);
    expect(day.me.ranked).toBeNull();
    expect((await getBoard(SEED, 'today')).size).toBe(0);
    const again = await raceAndSend(honestRun('t2_me.2', 2));
    expect(again.saved).toBe(true);
    expect((await getDay(SEED)).me.ranked?.id).toBe('t2_me.2');
    expect(await resetMyRace('2026-11-30')).toBe(false);
  });

  test('reset my tutorials: every hint shows again', async () => {
    await saveHint({ platform: 'touch', hint: 'brake' });
    await saveHint({ platform: 'keys', hint: 'lanes' });
    expect(await resetMyHints()).toBe(2);
    expect((await getDay(SEED)).me.hints).toEqual({ touch: [], keys: [] });
  });
});

describe('the week and the hall of fame', () => {
  /** A day's board as the server keeps it: userId → time, and each run's name. */
  const board = async (date: string, ids: string[]): Promise<void> => {
    for (const [i, id] of ids.entries()) {
      await fake.redis.zAdd(`ss:board:${date}`, {
        member: id,
        score: 60_000 + i * 1000,
      });
      await fake.redis.hSet(`ss:runs:${date}`, {
        [id]: JSON.stringify({ name: id.replace('t2_', '') }),
      });
    }
  };

  test('a day closes once: points to its top 10, trophies to its top 3', async () => {
    // Monday 30 Nov; today (1 Dec) has nobody yet.
    await board('2026-11-30', ['t2_a', 't2_b', 't2_c', 't2_d']);
    const week = await getWeek();
    expect(week.monday).toBe('2026-11-30');
    expect(week.top.map((r) => [r.name, r.points, r.live])).toEqual([
      ['a', 25, 0],
      ['b', 18, 0],
      ['c', 15, 0],
      ['d', 12, 0],
    ]);
    // Closed by reading the week; closing again does nothing.
    expect(await closeDay('2026-11-30')).toBe(false);
    expect((await getWeek()).top[0]?.points).toBe(25);
    const fame = await getFame();
    expect(fame.size).toBe(3);
    expect(fame.top.map((r) => [r.name, r.gold, r.silver, r.bronze])).toEqual([
      ['a', 1, 0, 0],
      ['b', 0, 1, 0],
      ['c', 0, 0, 1],
    ]);
  });

  test("today's places count as provisional points", async () => {
    await board('2026-11-30', ['t2_a', 't2_b', 't2_c', 't2_d']);
    await board(SEED, ['t2_d', 't2_a']);
    const week = await getWeek();
    const d = week.top.find((r) => r.name === 'd');
    expect(d).toMatchObject({ points: 37, live: 25, wins: 1, podiums: 1 });
    expect(week.top[0]?.name).toBe('a');
    expect(week.top[0]).toMatchObject({ points: 43, live: 18 });
    // Today isn't closed: no trophy for it yet.
    expect((await getFame()).top.find((r) => r.name === 'd')).toBeUndefined();
  });

  test("last week's Sunday gives trophies but no points this week", async () => {
    await board('2026-11-29', ['t2_e']);
    expect((await getWeek()).size).toBe(0);
    expect((await getFame()).top[0]).toMatchObject({ name: 'e', gold: 1 });
  });

  test('a past-date post never closes into the standings', async () => {
    expect(await closeDay('2026-11-30~hard.city.sunset')).toBe(false);
    expect(await closeDay('not-a-day')).toBe(false);
  });

  test('a finished day is final: the pack says so, and a race on it is practice', async () => {
    const rec = honestRun('t2_me.1', 1);
    await startRun(SEED);
    vi.setSystemTime(Date.parse('2026-12-02T00:00:30Z') + rec.timeMs);
    const res = await submitRun(SEED, rec);
    expect(res.saved).toBe(false);
    expect(res.reason).toMatch(/over/);
    expect((await getDay(SEED)).closed).toBe(true);
  });
});

describe('a past race (a moderator picks the date, difficulty, track and time)', () => {
  const PAST = '2026-11-20~hard.city.sunset';

  test('its title says what it is', () => {
    expect(postTitle(PAST)).toBe(
      'Slipstream · Friday 20 November rerun: Hard, City at sunset'
    );
    expect(postTitle('2026-12-01')).toBe(
      "Slipstream · Tuesday 1 December: today's circuit"
    );
  });

  test('it stays open to ranked races (a plain past date would be final)', async () => {
    fake.context.postData = { seed: PAST };
    const day = await getDay(PAST);
    expect(day.seed).toBe(PAST);
    expect(day.closed).toBe(false);
    expect((await getDay('2026-11-20')).closed).toBe(true);
  });
});

describe('demo data', () => {
  const NOW = Date.parse('2026-12-02T15:00:00Z'); // a Wednesday: Monday and Tuesday are over

  /** Loads the demo and runs its jobs to the end, as the scheduler would. */
  const loadAll = async (): Promise<void> => {
    await loadDemo(NOW);
    while (await demoStep(NOW));
  };

  test('only on the dev subreddit', () => {
    fake.context.subredditName = 'SlipstreamRace';
    expect(demoAllowed()).toBe(false);
    fake.context.subredditName = 'SlipstreamRace_devs';
    expect(demoAllowed()).toBe(false);
    fake.context.subredditName = 'slipstreamrace_dev2';
    expect(demoAllowed()).toBe(true);
    fake.context.subredditName = 'SlipstreamRace_dev';
    expect(demoAllowed()).toBe(true);
  });

  test("the cast races this week's days as real runs; finished days close with them", async () => {
    vi.setSystemTime(NOW);
    // A real player won Monday before the demo.
    await fake.redis.zAdd('ss:board:2026-11-30', { member: 't2_me', score: 1 });
    await fake.redis.hSet('ss:runs:2026-11-30', {
      t2_me: JSON.stringify({ name: 'racer' }),
    });
    await loadAll();
    expect(fake.jobs.length).toBeGreaterThan(0);
    expect(fake.posts).toEqual(['2026-11-30', '2026-12-01', '2026-12-02']);
    // Today: about half the cast, as runs the client can race against.
    const today = await getDay('2026-12-02');
    expect(today.boardSize).toBeGreaterThanOrEqual(4);
    expect(today.boardSize).toBeLessThan(16);
    expect(today.runs.every((r) => r.timeMs > 30_000)).toBe(true);
    expect(today.wear?.runs).toBe(today.boardSize);
    // Monday: the real winner keeps first (1 ms), the cast fills the rest; it's closed.
    const week = await getWeek(NOW);
    expect(week.size).toBeGreaterThan(5);
    expect(week.top.find((r) => r.name === 'racer')?.points).toBe(25);
    const fame = await getFame(NOW);
    expect(fame.top[0]?.name).toBe('apex_hunter_');
    expect(fame.top.find((r) => r.name === 'racer')?.gold).toBe(1);
  });

  test('clearing takes the cast off and leaves real totals as if it had never raced', async () => {
    vi.setSystemTime(NOW);
    await fake.redis.zAdd('ss:board:2026-11-30', {
      member: 't2_me',
      score: 90_000,
    });
    await fake.redis.hSet('ss:runs:2026-11-30', {
      t2_me: JSON.stringify({ name: 'racer' }),
    });
    await loadAll();
    // Slower than the cast on Monday: not first while the demo is loaded.
    expect(
      (await getWeek(NOW)).top.find((r) => r.name === 'racer')?.points ?? 0
    ).toBeLessThan(25);
    expect(await clearDemo(NOW)).toBe(true);
    expect(await clearDemo(NOW)).toBe(false);
    expect((await getDay('2026-12-02')).boardSize).toBe(0);
    expect((await getDay('2026-12-02')).wear).toBeNull();
    const week = await getWeek(NOW);
    expect(week.top.map((r) => [r.name, r.points])).toEqual([['racer', 25]]);
    const fame = await getFame(NOW);
    expect(fame.top.map((r) => [r.name, r.gold])).toEqual([['racer', 1]]);
  });
});
