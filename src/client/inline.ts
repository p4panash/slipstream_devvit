// The feed card: today's circuit with cars lapping it, the day's board in a line, and Race (or
// Practice, once your race today is in). Kept light (no React, no three.js); Race opens the game
// full screen. How to play opens a card in the post, worded for touch or keys.
import { requestExpandedMode } from '@devvit/web/client';
import { seedOf } from '../shared/api';
import { formatTime } from '../shared/recording';
import type { SceneId } from '../shared/track';
import { makeTrack, sceneOf } from '../shared/track';
import { demoAvatar } from './avatars';
import { circuitPath, startFlag } from './circuit';
import { howToHtml } from './howto';
import { fetchSummary } from './net';
import { guessPlatform, watchPlatform } from './platform';

const $ = (id: string): HTMLElement | null => document.getElementById(id);

const escapeHtml = (t: string): string =>
  t.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const SVG_NS = 'http://www.w3.org/2000/svg';
/** The pace of each car on the map (seconds a lap), and where in the lap it starts. */
const LANES = [
  { dur: 9, begin: 0 },
  { dur: 9.4, begin: -0.5 },
  { dur: 9.9, begin: -1.2 },
  { dur: 10.5, begin: -2.1 },
];
/** Stand-in colours for the dots when there aren't enough real racers (the bots). */
const BOT_FILLS = ['#2c6fd8', '#3a9a5b', '#8e44c9'];

/** A car on the map: a real racer (with their avatar if they have one), you, or a bot dot. */
/** An avatar's radius on the map (viewBox units: the road is 8 wide). */
const AV_R = 9;

type MapCar = { fill: string; avatar: string | null; me: boolean };

const defaultCars = (): MapCar[] => [
  { fill: 'var(--me)', avatar: null, me: true },
  ...BOT_FILLS.map((fill) => ({ fill, avatar: null, me: false })),
];

let circuitD = '';

const drawCars = (list: MapCar[]): void => {
  const cars = $('feed-cars');
  if (!cars || !circuitD) return;
  cars.replaceChildren();
  // Drawn backwards so the first (you, or today's fastest) is on top.
  [...list.slice(0, LANES.length)].reverse().forEach((car, ri) => {
    const lane = LANES[list.length - 1 - ri] ?? LANES[0];
    if (!lane) return;
    const g = document.createElementNS(SVG_NS, 'g');
    const r = car.avatar ? AV_R : 3.4;
    const dot = document.createElementNS(SVG_NS, 'circle');
    dot.setAttribute('r', String(r));
    dot.setAttribute('class', car.me ? 'map-car map-me' : 'map-car');
    dot.style.fill = car.fill;
    g.append(dot);
    if (car.avatar) {
      const img = document.createElementNS(SVG_NS, 'image');
      img.setAttribute('href', car.avatar);
      img.setAttribute('x', String(-r));
      img.setAttribute('y', String(-r));
      img.setAttribute('width', String(r * 2));
      img.setAttribute('height', String(r * 2));
      // Snoovatars are tall: the top of the picture is the head.
      img.setAttribute('preserveAspectRatio', 'xMidYMin slice');
      img.setAttribute('clip-path', 'url(#feed-av-clip)');
      g.append(img);
      const ring = document.createElementNS(SVG_NS, 'circle');
      ring.setAttribute('r', String(r));
      ring.setAttribute('class', car.me ? 'map-ring map-me' : 'map-ring');
      g.append(ring);
    }
    const motion = document.createElementNS(SVG_NS, 'animateMotion');
    motion.setAttribute('dur', `${lane.dur}s`);
    motion.setAttribute('begin', `${lane.begin}s`);
    motion.setAttribute('repeatCount', 'indefinite');
    motion.setAttribute('path', circuitD);
    g.append(motion);
    cars.append(g);
  });
};

let mapCars = defaultCars();

/** Where today's race is (the scene rotates daily). */
const PLACE_NAMES: Record<SceneId, string> = {
  alpine: 'Alpine',
  coast: 'Coast',
  city: 'City streets',
};

const drawCircuit = (seed: string): void => {
  const place = $('feed-place');
  if (place) place.textContent = `Today: ${PLACE_NAMES[sceneOf(seed)]}`;
  let c;
  try {
    c = circuitPath(makeTrack(seed));
  } catch {
    return;
  }
  circuitD = c.d;
  for (const id of ['feed-verge', 'feed-road', 'feed-mid'])
    $(id)?.setAttribute('d', c.d);
  const flag = $('feed-flag');
  if (flag) flag.innerHTML = startFlag(c, 8);
  drawCars(mapCars);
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
  if (!s) {
    // The local glimpse: `?avatars=1` shows stand-in racers on the map.
    if (new URLSearchParams(window.location.search).has('avatars')) {
      mapCars = [
        { fill: 'var(--me)', avatar: null, me: true },
        ...['pinecone_pat', 'cinder_jo', 'mittens_mo'].map((n, i) => ({
          fill: BOT_FILLS[i] ?? '#888',
          avatar: demoAvatar(n, `hsl(${(i * 67) % 360} 65% 45%)`),
          me: false,
        })),
      ];
      drawCars(mapCars);
    }
    return;
  }
  // Today's fastest real racers lap the map with their avatars; you too, once you've raced.
  const others = s.racers.filter((r) => !r.me);
  mapCars = [
    { fill: 'var(--me)', avatar: s.myAvatar, me: true },
    ...others.map((r, i) => ({
      fill: BOT_FILLS[i % BOT_FILLS.length] ?? '#888',
      avatar: r.avatar,
      me: false,
    })),
    ...BOT_FILLS.map((fill) => ({ fill, avatar: null, me: false })),
  ];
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
