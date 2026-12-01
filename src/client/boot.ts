// The loading screen. The page paints its static splash (game.html) at once; this small script
// fetches the day and the game chunk side by side, then the first race's models, driving a car
// round a lap of the circuit as the progress, and hands over to the game. Nothing heavy (React,
// three.js) is imported statically here; the circuit maths is small.
import { makeTrack } from '../shared/track';
import { circuitPath, GENERIC_CIRCUIT, startFlag } from './circuit';
import { fetchDay } from './net';

const label = document.getElementById('boot-label');
const splash = document.getElementById('boot');
const road = document.getElementById('boot-road');
const done = document.getElementById('boot-done');
const car = document.getElementById('boot-car');
const flag = document.getElementById('boot-flag');

let shown = 0;
const drawLap = (): void => {
  if (done instanceof SVGElement)
    done.style.strokeDashoffset = (1 - shown).toFixed(3);
  if (road instanceof SVGPathElement && car) {
    const len = road.getTotalLength();
    const p = road.getPointAtLength(len * shown);
    car.setAttribute('cx', p.x.toFixed(1));
    car.setAttribute('cy', p.y.toFixed(1));
  }
};
const progress = (f: number, text?: string): void => {
  // The car never goes backwards.
  shown = Math.max(shown, Math.min(1, f));
  drawLap();
  if (text && label) label.textContent = text;
};

/** The loading lap becomes today's real circuit once the day is known. */
const showCircuit = (seed: string): void => {
  let c = GENERIC_CIRCUIT;
  try {
    c = circuitPath(makeTrack(seed));
  } catch {
    // Keep the stand-in.
  }
  road?.setAttribute('d', c.d);
  done?.setAttribute('d', c.d);
  if (flag) flag.innerHTML = startFlag(c, 7);
  drawLap();
};
if (flag) flag.innerHTML = startFlag(GENERIC_CIRCUIT, 7);

/** A slice [a, b] of the bar for one stage. */
const slice =
  (a: number, b: number, text?: string) =>
  (f: number): void =>
    progress(a + (b - a) * f, text);

const params = new URLSearchParams(window.location.search);
const localSeed = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

const fail = (text: string): void => {
  if (label) label.textContent = text;
  splash?.setAttribute('data-failed', '1');
};

const boot = async (): Promise<void> => {
  progress(0.04, "Fetching today's redditors…");
  const gameP = import('./game');
  // Creep the bar while the network works, so a slow phone still sees movement.
  let creep = 0.04;
  const creeper = window.setInterval(() => {
    creep = Math.min(0.4, creep + 0.01);
    progress(creep);
  }, 120);
  const served = await fetchDay();
  performance.mark('ss:day');
  let pack = served;
  if (!pack) {
    progress(0.2, 'Building the circuit…');
    const { localPack } = await import('./localDay');
    const pool = Math.max(
      0,
      Math.min(40, Number(params.get('pool') ?? '0') || 0)
    );
    pack = await localPack(
      params.get('seed') ?? localSeed(),
      pool,
      slice(0.2, 0.45)
    );
  }
  showCircuit(pack.seed);
  progress(0.45, 'Warming the tyres…');
  const game = await gameP;
  performance.mark('ss:chunk');
  window.clearInterval(creeper);
  progress(0.55, 'Rolling out to the grid…');
  await game.preload(pack, slice(0.55, 0.97));
  performance.mark('ss:models');
  progress(0.98, 'Lights about to go…');
  splash?.setAttribute('data-ready', '1');
  const root = document.getElementById('root');
  if (!root) return;
  game.mount(root, pack, served !== null);
  performance.mark('ss:mounted');
  // Fade out once the 3D view has drawn its first frame (or after a cap, whatever happens).
  const done = (): void => {
    performance.mark('ss:frame');
    splash?.setAttribute('data-done', '1');
    window.setTimeout(() => splash?.remove(), 400);
  };
  let fired = false;
  const once = (): void => {
    if (fired) return;
    fired = true;
    done();
  };
  window.addEventListener('slipstream:first-frame', once, { once: true });
  window.setTimeout(once, 6000);
};

boot().catch((error: unknown) => {
  console.error('boot failed', error);
  fail('Something went wrong loading the race. Close and open it again.');
});
