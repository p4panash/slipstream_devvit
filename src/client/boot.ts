// The loading screen. The page paints its static splash (game.html) at once; this small script
// fetches the day and the game chunk side by side, then the first race's models, moving the bar,
// and hands over to the game. Nothing heavy is imported statically here.
import { fetchDay } from './net';

const bar = document.getElementById('boot-bar');
const label = document.getElementById('boot-label');
const splash = document.getElementById('boot');

let shown = 0;
const progress = (f: number, text?: string): void => {
  // The bar never goes backwards.
  shown = Math.max(shown, Math.min(1, f));
  if (bar) bar.style.transform = `scaleX(${shown.toFixed(3)})`;
  if (text && label) label.textContent = text;
};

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
  progress(0.04, "Fetching today's field…");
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
  progress(0.45, 'Warming up the engine…');
  const game = await gameP;
  performance.mark('ss:chunk');
  window.clearInterval(creeper);
  progress(0.55, 'Rolling the cars out…');
  await game.preload(pack, slice(0.55, 0.97));
  performance.mark('ss:models');
  progress(0.98, 'Building the circuit…');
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
