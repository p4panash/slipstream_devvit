// Who you race and which ghosts you see. Pure, so the loading screen can work out the first
// race's cars (to load their models) the same way the game does.
import { chooseField, medianTime, topRuns } from './pool';
import type { Recording } from './recording';

export type Lineup = {
  /** The 5 solid cars: other redditors' runs (all of them, or 5 at random from the board, the
   *  leader included), then bots to fill. Never your own run. */
  field: Recording[];
  /** See-through ghosts: today's top 3 real runs (yours too; never a bot), minus any in the field. */
  ghosts: Recording[];
  pace: number;
};

/**
 * `others` are other players' real runs today, `mine` your ranked run (if any), `house` the bots.
 * The grid is always redditors first: any of the board can be drawn, the top 3 too. A run is
 * either a ghost or a rival, never both, so a top 3 run on the grid isn't also a ghost. You're
 * never on your own grid; your run is a ghost when it's in the top 3. With no real runs at all
 * there are no ghosts: bots are never ghosts.
 */
export const lineup = (
  others: Recording[],
  house: Recording[],
  mine: Recording[],
  mixSeed: string
): Lineup => {
  const real = [...others, ...mine];
  const myBest = mine.length ? Math.min(...mine.map((r) => r.timeMs)) : null;
  const pace = myBest ?? medianTime(others.length ? others : house);
  const top = topRuns(real, 3);
  const field = chooseField(others, house, pace, [], mixSeed);
  const ghosts = top.filter((r) => !field.includes(r) && !r.house);
  return { field, ghosts, pace };
};
