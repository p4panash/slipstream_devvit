import { Hono } from 'hono';
import type { Context } from 'hono';
import { context } from '@devvit/web/server';
import type { TaskResponse } from '@devvit/web/server';
import type { TriggerResponse, UiResponse } from '@devvit/web/shared';
import { seedOf } from '../../shared/api';
import {
  DIFFICULTIES,
  DIFFICULTY_NAMES,
  SCENES,
  SCENE_NAMES,
  TIMES,
  TIME_NAMES,
  customSeed,
  weekdayDifficulty,
} from '../../shared/day';
import {
  postDay,
  postTitle,
  resetMyHints,
  resetMyRace,
  seedOfMenuPost,
} from '../core/day';
import { clearDemo, demoAllowed, demoStep, loadDemo } from '../core/demo';
import { closeOpenDays } from '../core/standings';

const postUrl = (postId: string): string =>
  `https://reddit.com/r/${context.subredditName ?? ''}/comments/${postId.replace(/^t3_/, '')}`;

export const menu = new Hono();

const post = (again: boolean) => async (c: Context) => {
  try {
    const { postId, created } = await postDay(seedOf(Date.now()), again);
    return c.json<UiResponse>({
      showToast: created
        ? "Posted today's race"
        : "Today's race is already posted",
      navigateTo: postUrl(postId),
    });
  } catch (error) {
    console.error('post failed:', error);
    return c.json<UiResponse>({ showToast: 'Posting failed; see the logs' });
  }
};

menu.post('/post-race', post(false));
menu.post('/repost-race', post(true));

/** Moderators, for testing: your race on this post's day is undone; the next one is ranked. */
menu.post('/reset-race', async (c) => {
  try {
    const seed = await seedOfMenuPost();
    const had = await resetMyRace(seed);
    return c.json<UiResponse>({
      showToast: had
        ? `Your race on ${seed} is reset. Close and reopen the post to race again.`
        : `You have no race on ${seed} to reset.`,
    });
  } catch (error) {
    console.error('reset race failed:', error);
    return c.json<UiResponse>({ showToast: 'Reset failed; see the logs' });
  }
});

/** Moderators, for testing: the in-race hints show again (touch and keys). */
menu.post('/reset-hints', async (c) => {
  try {
    const n = await resetMyHints();
    return c.json<UiResponse>({
      showToast: n
        ? 'Your tutorials are reset. Close and reopen the post to see them again.'
        : 'No tutorials to reset: you will see them all.',
    });
  } catch (error) {
    console.error('reset hints failed:', error);
    return c.json<UiResponse>({ showToast: 'Reset failed; see the logs' });
  }
});

// --- Demo data (r/SlipstreamRace_dev only): a cast on this week's boards, for the video ---

menu.post('/load-demo', async (c) => {
  if (!demoAllowed())
    return c.json<UiResponse>({
      showToast: 'Demo data is for the dev subreddit only',
    });
  try {
    const dates = await loadDemo();
    return c.json<UiResponse>({
      showToast: `Loading demo data: ${dates.length} day${dates.length === 1 ? '' : 's'}, about ${dates.length * 5} s. Reopen the posts after.`,
    });
  } catch (error) {
    console.error('load demo failed:', error);
    return c.json<UiResponse>({ showToast: 'Loading failed; see the logs' });
  }
});

menu.post('/clear-demo', async (c) => {
  if (!demoAllowed())
    return c.json<UiResponse>({
      showToast: 'Demo data is for the dev subreddit only',
    });
  try {
    const had = await clearDemo();
    return c.json<UiResponse>({
      showToast: had
        ? 'Demo data cleared (the posts stay: delete them by hand if you like)'
        : 'No demo data to clear',
    });
  } catch (error) {
    console.error('clear demo failed:', error);
    return c.json<UiResponse>({ showToast: 'Clearing failed; see the logs' });
  }
});

// --- A race for a past date, with chosen settings (moderators) ---

export const PAST_RACE_FORM = 'pastRace';
/** How far back the form offers. */
const PAST_DAYS = 30;
const WEEKDAY = 'weekday';
const RANDOM = 'random';

const pastDates = (nowMs: number): string[] =>
  Array.from({ length: PAST_DAYS }, (_, i) =>
    seedOf(nowMs - (i + 1) * 86_400_000)
  );

const shortDate = (date: string): string =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });

/** "Post a past race": asks for the date, difficulty, track and time; `/forms/past-race` posts it. */
menu.post('/post-past-race', (c) => {
  const dates = pastDates(Date.now());
  return c.json<UiResponse>({
    showForm: {
      name: PAST_RACE_FORM,
      form: {
        title: 'Post a past race',
        description:
          'A race for an earlier date, with the settings you pick. It gets its own board, and never counts for the week or the hall of fame.',
        acceptLabel: 'Post',
        cancelLabel: 'Cancel',
        fields: [
          {
            type: 'select',
            name: 'date',
            label: 'Date',
            options: dates.map((d) => ({ label: shortDate(d), value: d })),
            defaultValue: [dates[0] ?? ''],
          },
          {
            type: 'select',
            name: 'difficulty',
            label: 'Difficulty',
            options: [
              { label: 'That weekday’s', value: WEEKDAY },
              ...DIFFICULTIES.map((d) => ({
                label: DIFFICULTY_NAMES[d],
                value: d,
              })),
            ],
            defaultValue: [WEEKDAY],
          },
          {
            type: 'select',
            name: 'scene',
            label: 'Track',
            options: [
              { label: 'Random', value: RANDOM },
              ...SCENES.map((s) => ({ label: SCENE_NAMES[s], value: s })),
            ],
            defaultValue: [RANDOM],
          },
          {
            type: 'select',
            name: 'time',
            label: 'Time',
            options: [
              { label: 'Random', value: RANDOM },
              ...TIMES.map((t) => ({ label: TIME_NAMES[t], value: t })),
            ],
            defaultValue: [RANDOM],
          },
        ],
      },
    },
  });
});

/** A select field's value (Devvit sends a select's choice as a one-item list). */
const firstOf = (body: unknown, name: string): string | null => {
  if (typeof body !== 'object' || body === null) return null;
  const raw: unknown = Reflect.get(body, name);
  const v: unknown = Array.isArray(raw) ? raw[0] : raw;
  return typeof v === 'string' ? v : null;
};

/** The picked value if it's one of `list`, else a random one ("Random"), else `fallback`. */
const pickOr = <T extends string>(
  list: readonly T[],
  v: string | null,
  fallback: T
): T =>
  list.find((x) => x === v) ??
  list[Math.floor(Math.random() * list.length)] ??
  fallback;

export const forms = new Hono();

forms.post('/past-race', async (c) => {
  try {
    const body: unknown = await c.req.json().catch(() => null);
    const date = firstOf(body, 'date');
    if (!date || !pastDates(Date.now()).includes(date))
      return c.json<UiResponse>({ showToast: 'Pick a date from the list' });
    const wanted = firstOf(body, 'difficulty');
    const difficulty =
      wanted === WEEKDAY || wanted === null
        ? weekdayDifficulty(date)
        : pickOr(DIFFICULTIES, wanted, 'medium');
    const seed = customSeed(
      date,
      difficulty,
      pickOr(SCENES, firstOf(body, 'scene'), 'alpine'),
      pickOr(TIMES, firstOf(body, 'time'), 'day')
    );
    const { postId, created } = await postDay(seed);
    return c.json<UiResponse>({
      showToast: created
        ? `Posted: ${postTitle(seed).replace('Slipstream · ', '')}`
        : 'That race is already posted',
      navigateTo: postUrl(postId),
    });
  } catch (error) {
    console.error('past race failed:', error);
    return c.json<UiResponse>({ showToast: 'Posting failed; see the logs' });
  }
});

export const scheduler = new Hono();

/** Demo data: the cast races one day per job (queued by "Load demo data"). */
scheduler.post('/demo-day', async (c) => {
  try {
    const step = await demoStep();
    if (step)
      console.log(
        `demo-day: ${step.date}, ${step.raced} raced, ${step.left} days left`
      );
  } catch (error) {
    console.error('demo-day failed:', error);
  }
  return c.json<TaskResponse>({});
});

/** 00:00 UTC: yesterday closes (week points and trophies), and the new day's circuit gets its post. */
scheduler.post('/daily-post', async (c) => {
  try {
    const closed = await closeOpenDays(seedOf(Date.now()));
    if (closed.length) console.log(`daily-post: closed ${closed.join(', ')}`);
  } catch (error) {
    console.error('closing days failed:', error);
  }
  try {
    const { postId, created } = await postDay(seedOf(Date.now()));
    console.log(`daily-post: ${created ? 'created' : 'exists'} ${postId}`);
  } catch (error) {
    console.error('daily-post failed:', error);
  }
  return c.json<TaskResponse>({});
});

export const triggers = new Hono();

/** On install, today's race is posted straight away. */
triggers.post('/on-app-install', async (c) => {
  try {
    await postDay(seedOf(Date.now()));
  } catch (error) {
    console.error('install post failed:', error);
  }
  return c.json<TriggerResponse>({});
});
