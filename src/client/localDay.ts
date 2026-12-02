// The local glimpse (no Devvit server): builds the day in the browser. Bots only, unless
// `?pool=N` asks for a simulated pool of N stand-in players (for testing ghosts and busy days).
import type { DayPack } from '../shared/api';
import { noHints } from '../shared/api';
import { demoAvatar } from './avatars';
import { racingLines } from '../shared/line';
import type { Look } from '../shared/looks';
import { CAR_MODELS, DECALS, DECAL_COLOURS, PAINTS } from '../shared/looks';
import { houseDrivers, simulateDay } from '../shared/pool';
import type { Track } from '../shared/track';
import { makeTrack } from '../shared/track';
import type { Recording } from '../shared/recording';
import type { WearPack } from '../shared/wear';
import { addWear, emptyWear, packWear, wearOf, wearRows } from '../shared/wear';

/**
 * `?wear=1`: tyre marks as if the day's runs (the simulated pool, else the bots) had all been
 * accepted; `?wear=N` lays them N times over (a busy day).
 */
const demoWear = (track: Track, runs: Recording[]): WearPack | null => {
  const n = Number(
    new URLSearchParams(window.location.search).get('wear') ?? 0
  );
  if (!(n > 0)) return null;
  let w = emptyWear(wearRows(track));
  const each = runs.map((r) => wearOf(track, r));
  for (let k = 0; k < Math.min(n, 50); k++)
    for (const e of each) w = addWear(w, e);
  return packWear(w);
};

const breathe = (): Promise<void> =>
  new Promise((r) => window.setTimeout(r, 0));

export const localPack = async (
  seed: string,
  poolSize: number,
  progress: (f: number) => void
): Promise<DayPack> => {
  const track = makeTrack(seed);
  await breathe();
  const lines = racingLines(track);
  progress(0.6);
  await breathe();
  const day =
    poolSize > 0
      ? simulateDay(track, poolSize)
      : { house: houseDrivers(track), pool: [] };
  progress(1);
  return {
    seed,
    lines,
    house: day.house,
    runs: day.pool,
    boardSize: day.pool.length,
    closed: false,
    me: {
      name: null,
      prefix: 'me-',
      attempts: 0,
      ranked: null,
      rank: null,
      carDay: null,
      yesterday: null,
      hints: noHints(),
      look: null,
    },
    // `?avatars=1`: stand-in avatars for the fake players, to see them on tags and boards.
    avatars: new URLSearchParams(window.location.search).has('avatars')
      ? Object.fromEntries(
          day.pool.map((r, i) => [
            r.name,
            demoAvatar(r.name, `hsl(${(i * 67) % 360} 65% 45%)`),
          ])
        )
      : {},
    wear: demoWear(track, day.pool.length ? day.pool : day.house),
    // `?looks=1`: every fake player has a look (models, paints and decals in turn), to see them race.
    looks: new URLSearchParams(window.location.search).has('looks')
      ? Object.fromEntries(day.pool.map((r, i) => [r.name, demoLook(i)]))
      : {},
  };
};

const demoLook = (i: number): Look => ({
  model: CAR_MODELS[i % CAR_MODELS.length] ?? 'saloon',
  paint: PAINTS[(i * 5) % PAINTS.length]?.id ?? 'red',
  decal: DECALS[1 + (i % (DECALS.length - 1))]?.id ?? 'twin',
  decalColour: DECAL_COLOURS[(i * 3) % DECAL_COLOURS.length]?.id ?? 'white',
});
