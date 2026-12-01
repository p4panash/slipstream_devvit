// Who you race and which ghosts you see. Pure, so the loading screen can work out the first
// race's cars (to load their models) the same way the game does.
import { FIELD_SIZE, chooseField, medianTime, topRuns } from './pool';
import type { Recording } from './recording';

export type Lineup = {
  /** The 5 solid cars: real runs near your pace and at random, then bots to fill. */
  field: Recording[];
  /** See-through ghosts: today's top 3 real runs (never a bot), minus any in the field. */
  ghosts: Recording[];
  pace: number;
};

/**
 * `others` are other players' real runs today, `mine` your runs (earlier best and this session's),
 * `house` the bots. A run is either a ghost or a rival, never both: on a busy day the top 3 stay
 * out of the field; on a quiet day real rivals matter more, so a run in the field is dropped from
 * the ghosts instead. With no real runs at all there are no ghosts: bots are never ghosts.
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
  const busy = others.length >= FIELD_SIZE + 3;
  const top = topRuns(real, 3);
  const field = chooseField(
    others,
    house,
    pace,
    busy ? top.map((r) => r.id) : [],
    mixSeed
  );
  const ghosts = top.filter((r) => !field.includes(r) && !r.house);
  return { field, ghosts, pace };
};
