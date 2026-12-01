// The feed card. Kept light (no React, no three.js): it shows today's circuit and board, and the
// Race button opens the game full screen.
import { requestExpandedMode } from '@devvit/web/client';
import { seedOf } from '../shared/api';
import { LAPS } from '../shared/physics';
import { formatTime } from '../shared/recording';
import { corners, makeTrack } from '../shared/track';
import { fetchSummary } from './net';

const $ = (id: string): HTMLElement | null => document.getElementById(id);

const describe = (seed: string): void => {
  const names = [...new Set(corners(makeTrack(seed)).map((c) => c.name))];
  const el = $('feed-circuit');
  if (el) el.textContent = `Today · ${LAPS} laps · ${names.join(', ')}`;
};

const go = $('feed-go');
go?.addEventListener('click', (event) => {
  try {
    requestExpandedMode(event, 'game');
  } catch {
    // Outside Reddit: open the game page directly.
    window.location.href = './game.html';
  }
});

describe(seedOf(Date.now()));
void fetchSummary().then((s) => {
  if (!s) return;
  describe(s.seed);
  const board = $('feed-board');
  if (board)
    board.textContent =
      s.boardSize === 0
        ? 'No one has raced today yet: set the time to beat.'
        : `${s.boardSize} driver${s.boardSize === 1 ? '' : 's'} today${
            s.leader
              ? ` · fastest u/${s.leader.name} ${formatTime(s.leader.timeMs)}`
              : ''
          }`;
  const me = $('feed-me');
  if (me && s.myBestMs !== null)
    me.textContent = `Your best today: ${formatTime(s.myBestMs)}`;
});
