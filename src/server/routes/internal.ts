import { Hono } from 'hono';
import type { Context } from 'hono';
import { context } from '@devvit/web/server';
import type { TaskResponse } from '@devvit/web/server';
import type { TriggerResponse, UiResponse } from '@devvit/web/shared';
import { seedOf } from '../../shared/api';
import { postDay } from '../core/day';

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

export const scheduler = new Hono();

/** 00:00 UTC: the new day's circuit gets its post. */
scheduler.post('/daily-post', async (c) => {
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
