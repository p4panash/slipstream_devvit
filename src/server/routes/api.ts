import { Hono } from 'hono';
import {
  getBoard,
  getDay,
  getSummary,
  saveHint,
  saveLook,
  seedForPost,
  startRun,
  submitRun,
} from '../core/day';
import { getFame, getWeek } from '../core/standings';

export const api = new Hono();

/** Everything the game needs to start: precomputed lines and bots, today's real runs, you. */
api.get('/day', async (c) => {
  try {
    return c.json(await getDay(seedForPost()));
  } catch (error) {
    console.error('day failed:', error);
    return c.json({ error: 'Could not load the day' }, 500);
  }
});

/** The feed card's few numbers. */
api.get('/summary', async (c) => {
  try {
    return c.json(await getSummary(seedForPost()));
  } catch (error) {
    console.error('summary failed:', error);
    return c.json({ error: 'Could not load the summary' }, 500);
  }
});

/** The countdown has started: the server's clock for the real-time check. */
api.post('/start', async (c) => {
  try {
    await startRun(seedForPost());
    return c.json({ ok: true });
  } catch (error) {
    console.error('start failed:', error);
    return c.json({ ok: false }, 500);
  }
});

api.post('/run', async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: 'Bad JSON' }, 400);
  }
  try {
    return c.json(await submitRun(seedForPost(), body));
  } catch (error) {
    console.error('run failed:', error);
    return c.json({ error: 'Could not save the run' }, 500);
  }
});

/** A day's board: `?day=today` (default) or `yesterday`. */
api.get('/board', async (c) => {
  try {
    const which = c.req.query('day') === 'yesterday' ? 'yesterday' : 'today';
    return c.json(await getBoard(seedForPost(), which));
  } catch (error) {
    console.error('board failed:', error);
    return c.json({ error: 'Could not load the board' }, 500);
  }
});

/** This week's standings (`?which=week`) or the hall of fame (`fame`). */
api.get('/standings', async (c) => {
  try {
    return c.json(
      c.req.query('which') === 'fame' ? await getFame() : await getWeek()
    );
  } catch (error) {
    console.error('standings failed:', error);
    return c.json({ error: 'Could not load the standings' }, 500);
  }
});

/** A hint's action was done on a platform: `{ platform, hint }`. */
api.post('/hint', async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ ok: false }, 400);
  }
  try {
    return c.json({ ok: await saveHint(body) });
  } catch (error) {
    console.error('hint failed:', error);
    return c.json({ ok: false }, 500);
  }
});

/** Your car: `{ model, paint, decal, decalColour }` (logged in only). */
api.post('/look', async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ ok: false }, 400);
  }
  try {
    return c.json({ ok: await saveLook(body) });
  } catch (error) {
    console.error('look failed:', error);
    return c.json({ ok: false }, 500);
  }
});
