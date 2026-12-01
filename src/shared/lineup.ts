// Who you race and which ghosts you see. Pure, so the loading screen can work out the first
// race's cars (to load their models) the same way the game does.
import { chooseField, newcomerPace, pickRivals, topRuns } from './pool';
import type { Recording } from './recording';

export type Lineup = {
  /** The 5 solid cars: a few redditors near your pace (`pickRivals`), then bots near your pace.
   *  Never your own run. */
  field: Recording[];
  /** See-through ghosts: today's top 3 real runs (yours too; never a bot), minus any in the field. */
  ghosts: Recording[];
  pace: number;
};

/**
 * `others` are other players' real runs today, `mine` your ranked run (if any), `house` the bots.
 * The grid: a few redditors near your pace (one for every 4 who raced today, at most one of them
 * from today's top 5, drawn at random per attempt; `pickRivals`), then bots near your pace. Your
 * pace is your ranked time, or for a newcomer the slow end of the bots. A run is either a ghost or
 * a rival, never both: the ghosts are today's top 3 real runs not on the grid (yours too). You're
 * never on your own grid. With no real runs at all there are no ghosts: bots are never ghosts.
 */
export const lineup = (
  others: Recording[],
  house: Recording[],
  mine: Recording[],
  mixSeed: string
): Lineup => {
  const real = [...others, ...mine];
  const myBest = mine.length ? Math.min(...mine.map((r) => r.timeMs)) : null;
  const pace = myBest ?? newcomerPace(house);
  const top = topRuns(real, 3);
  const field = chooseField(pickRivals(others, pace, mixSeed), house, pace);
  const ghosts = top.filter((r) => !field.includes(r) && !r.house);
  return { field, ghosts, pace };
};
