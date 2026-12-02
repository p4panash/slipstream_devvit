import { Hono } from 'hono';
import type { Context } from 'hono';
import { context } from '@devvit/web/server';
import type { TaskResponse } from '@devvit/web/server';
import type { TriggerResponse, UiResponse } from '@devvit/web/shared';
import { seedOf } from '../../shared/api';
import {
  postDay,
  resetMyHints,
  resetMyRace,
  seedOfMenuPost,
} from '../core/day';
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

export const scheduler = new Hono();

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
