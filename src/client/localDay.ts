// The local glimpse (no Devvit server): builds the day in the browser. Bots only, unless
// `?pool=N` asks for a simulated pool of N stand-in players (for testing ghosts and busy days).
import type { DayPack } from '../shared/api';
import { noHints } from '../shared/api';
import { demoAvatar } from './avatars';
import { racingLines } from '../shared/line';
import { houseDrivers, simulateDay } from '../shared/pool';
import { makeTrack } from '../shared/track';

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
      : { house: houseDrivers(track), pool: [], spent: [] };
  progress(1);
  return {
    seed,
    lines,
    house: day.house,
    runs: day.pool,
    boardSize: day.pool.length,
    spent: day.spent,
    me: {
      name: null,
      prefix: 'me-',
      attempts: 0,
      ranked: null,
      rank: null,
      carDay: null,
      yesterday: null,
      hints: noHints(),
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
  };
};
