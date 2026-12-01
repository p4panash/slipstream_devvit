// The game chunk (React, three.js, the car models), loaded by boot.ts behind the loading screen.
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import type { DayPack } from '../shared/api';
import { primeLines } from '../shared/line';
import { App } from './App';
import { preloadCar } from './cars';
import { lineup } from '../shared/lineup';
import { loadProps } from './packs';
import { setAvatars } from './avatars';
import {
  myModel,
  recModel,
  setLooks,
  setMyLook,
  setMyPrefix,
  setWear,
} from './visuals';

/** Past this, the race starts anyway; a late model pops in when it arrives. */
const MODELS_WAIT_MS = 8_000;

/** Your ranked race today (if it's in) is your only run in the day's pool. */
export const startingMine = (pack: DayPack) =>
  pack.me.ranked ? [pack.me.ranked] : [];

/** Primes the day's lines and loads the models the first race needs (its cars, ghosts, props). */
export const preload = async (
  pack: DayPack,
  progress: (f: number) => void
): Promise<void> => {
  setMyPrefix(pack.me.prefix);
  setAvatars(pack.avatars);
  // An older server's pack has no looks.
  setLooks(pack.looks ?? {});
  setMyLook(pack.me.look ?? null);
  setWear(pack.wear ?? null);
  primeLines(pack.seed, pack.lines);
  const mine = startingMine(pack);
  const { field, ghosts } = lineup(
    pack.runs,
    pack.house,
    mine,
    `${pack.seed}:${pack.me.attempts}`
  );
  const ids = [
    ...new Set([myModel(), ...field.map(recModel), ...ghosts.map(recModel)]),
  ];
  const total = ids.length + 1;
  let done = 0;
  const tick = (): void => progress(++done / total);
  const all = Promise.all([
    ...ids.map((id) => preloadCar(id).then(tick)),
    loadProps().then(tick),
  ]);
  await Promise.race([
    all,
    new Promise((r) => window.setTimeout(r, MODELS_WAIT_MS)),
  ]);
};

export const mount = (
  el: HTMLElement,
  pack: DayPack,
  online: boolean
): void => {
  createRoot(el).render(
    <StrictMode>
      <App pack={pack} online={online} />
    </StrictMode>
  );
};
