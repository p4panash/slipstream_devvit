// The feed card: today's circuit with cars lapping it, the day's board in a line, and Race (or
// Practice, once your race today is in). Kept light (no React, no three.js); Race opens the game
// full screen. How to play opens a card in the post, worded for touch or keys.
import { requestExpandedMode } from '@devvit/web/client';
import { seedOf } from '../shared/api';
import { formatTime } from '../shared/recording';
import { makeTrack } from '../shared/track';
import { circuitPath, startFlag } from './circuit';
import { howToHtml } from './howto';
import { fetchSummary } from './net';
import { guessPlatform, watchPlatform } from './platform';

const $ = (id: string): HTMLElement | null => document.getElementById(id);

const escapeHtml = (t: string): string =>
  t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const SVG_NS = 'http://www.w3.org/2000/svg';
/** Cars lapping the map: yours (orange) and today's redditors, each at its own pace. */
const CARS = [
  { fill: 'var(--me)', dur: 9, begin: 0 },
  { fill: '#2c6fd8', dur: 9.4, begin: -0.5 },
  { fill: '#3a9a5b', dur: 9.9, begin: -1.2 },
  { fill: '#8e44c9', dur: 10.5, begin: -2.1 },
];

const drawCircuit = (seed: string): void => {
  let c;
  try {
    c = circuitPath(makeTrack(seed));
  } catch {
    return;
  }
  for (const id of ['feed-verge', 'feed-road', 'feed-mid'])
    $(id)?.setAttribute('d', c.d);
  const flag = $('feed-flag');
  if (flag) flag.innerHTML = startFlag(c, 8);
  const cars = $('feed-cars');
  if (!cars) return;
  cars.replaceChildren();
  // The cars run backwards in the list so yours is drawn on top.
  for (const car of [...CARS].reverse()) {
    const dot = document.createElementNS(SVG_NS, 'circle');
    dot.setAttribute('r', '3.4');
    dot.setAttribute('class', 'map-car');
    dot.style.fill = car.fill;
    const motion = document.createElementNS(SVG_NS, 'animateMotion');
    motion.setAttribute('dur', `${car.dur}s`);
    motion.setAttribute('begin', `${car.begin}s`);
    motion.setAttribute('repeatCount', 'indefinite');
    motion.setAttribute('path', c.d);
    dot.append(motion);
    cars.append(dot);
  }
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

// How to play: a card in the post, worded for the platform you're on.
let platform = guessPlatform();
const how = $('feed-howto');
const fillHow = (): void => {
  const body = $('feed-howto-body');
  if (body) body.innerHTML = howToHtml(platform);
};
watchPlatform((p) => {
  if (p === platform) return;
  platform = p;
  fillHow();
});
$('feed-how')?.addEventListener('click', () => {
  fillHow();
  how?.removeAttribute('hidden');
  $('feed-howto-ok')?.focus({ preventScroll: true });
});
$('feed-howto-ok')?.addEventListener('click', () => {
  how?.setAttribute('hidden', '');
  $('feed-how')?.focus({ preventScroll: true });
});

// The lapping cars pause while the post is scrolled out of view.
const svg = $('feed-svg');
if (
  svg instanceof SVGSVGElement &&
  typeof IntersectionObserver !== 'undefined'
) {
  new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) svg.unpauseAnimations();
    else svg.pauseAnimations();
  }).observe(svg);
}
if (window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  if (svg instanceof SVGSVGElement) svg.pauseAnimations();

drawCircuit(seedOf(Date.now()));
void fetchSummary().then((s) => {
  if (!s) return;
  drawCircuit(s.seed);
  const board = $('feed-board');
  if (board)
    board.innerHTML =
      s.boardSize === 0
        ? 'No one has raced today yet. <b>Set the time to beat.</b>'
        : `<b>${s.boardSize}</b> redditor${s.boardSize === 1 ? '' : 's'} raced today${
            s.leader
              ? ` · fastest u/${escapeHtml(s.leader.name)} <b>${formatTime(s.leader.timeMs)}</b>`
              : ''
          }`;
  const me = $('feed-me');
  const label = go?.querySelector('span');
  if (s.myTimeMs !== null) {
    if (me)
      me.innerHTML = `Your race today: <b>#${s.myRank ?? '?'}</b> · <b>${formatTime(s.myTimeMs)}</b>. Practise for tomorrow.`;
    if (label) label.textContent = 'Practice';
  } else if (!s.loggedIn && me) {
    me.textContent = 'Log in to put your time on the board.';
  }
});
