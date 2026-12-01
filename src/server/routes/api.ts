import { Hono } from 'hono';
import {
  getDay,
  getSummary,
  seedForPost,
  startRun,
  submitRun,
} from '../core/day';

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
