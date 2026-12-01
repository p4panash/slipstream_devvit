// Checking a submitted run, and what it did to the other cars in its field. Pure: the server
// calls it, the tests drive it. The engine is deterministic integer code, so a run replayed from
// its inputs against the same field gives exactly the same race on any machine; the server trusts
// only the inputs and keeps its own replay.
import { LANES } from './physics';
import { placeField } from './pool';
import type { Recording } from './recording';
import type { Race } from './sim';
import { DEFAULT_OPTS, replayInputs, rivalTimeMs, toRecording } from './sim';
import type { Track } from './track';

export type Verdict =
  { ok: true; rec: Recording; race: Race } | { ok: false; reason: string };

/** The longest a race can take in ticks (3 minutes): a run past it isn't a race. */
const MAX_RACE_TICKS = 180 * 60;

/**
 * Replays `claimed` from its inputs against `field` (the recordings its ids name, looked up by the
 * server) with `spent` (the traps the server knows were spent, of those it says were). The run is
 * accepted only if the replay finishes at the same tick and time; the returned recording is the
 * server's own, named `name`.
 */
export const verifyRun = (
  track: Track,
  claimed: Recording,
  field: Recording[],
  spent: readonly string[],
  name: string
): Verdict => {
  if (field.length !== claimed.field.length || field.length > 5)
    return { ok: false, reason: 'field' };
  const startLane = Math.round((claimed.x[0] ?? -1) / 100);
  if (startLane < 0 || startLane >= LANES || claimed.x[0] !== startLane * 100)
    return { ok: false, reason: 'start lane' };
  let last = -1;
  for (const e of claimed.inputs) {
    if (e.t < last || e.t > MAX_RACE_TICKS)
      return { ok: false, reason: 'inputs' };
    last = e.t;
  }
  const race = replayInputs(
    track,
    placeField(field, startLane),
    claimed.inputs,
    startLane,
    DEFAULT_OPTS,
    spent
  );
  if (race.me.finishTick < 0) return { ok: false, reason: 'did not finish' };
  if (
    race.me.finishTick !== claimed.finishTick ||
    race.me.timeMs !== claimed.timeMs
  )
    return { ok: false, reason: 'replay differs' };
  return { ok: true, rec: toRecording(race, claimed.id, name, false), race };
};

/** How one car did in one other driver's race. */
export type CarRace = {
  /** The field run's id. */
  runId: string;
  /** Its place among the cars in that race (1 = won). */
  place: number;
  /** How long the driver rode its slipstream, and was held up behind it. */
  towedMs: number;
  heldMs: number;
  /** It finished ahead of the driver. */
  beatDriver: boolean;
  /** How many of its traps the driver hit. */
  trapsHit: number;
};

/** What each car of a verified race's field did in it (for its owner's car's day). */
export const carRaces = (race: Race): CarRace[] => {
  const times = race.field.map((_, i) => rivalTimeMs(race, i));
  const all = [race.me.timeMs, ...times];
  return race.field.map((p, i) => {
    const t = times[i] ?? 0;
    return {
      runId: p.rec.id,
      place: 1 + all.filter((x) => x < t).length,
      towedMs: Math.floor(((race.draftTicksBy[i] ?? 0) * 1000) / 60),
      heldMs: Math.floor(((race.blockedTicksBy[i] ?? 0) * 1000) / 60),
      beatDriver: t < race.me.timeMs,
      trapsHit: race.hits.filter((h) => h.startsWith(`${p.rec.id}#`)).length,
    };
  });
};

/** A player's car's day: its races in other players' fields, added up. */
export type CarDayTally = {
  raced: number;
  won: number;
  podiums: number;
  towedMs: number;
  heldMs: number;
  /** Drivers it finished ahead of (a few names, newest first). */
  beat: string[];
  /** Drivers its traps spun (a few names, newest first). */
  trapped: string[];
};

export const emptyTally = (): CarDayTally => ({
  raced: 0,
  won: 0,
  podiums: 0,
  towedMs: 0,
  heldMs: 0,
  beat: [],
  trapped: [],
});

const NAMES_KEPT = 5;
const push = (names: string[], name: string): string[] =>
  [name, ...names.filter((n) => n !== name)].slice(0, NAMES_KEPT);

export const addRace = (
  t: CarDayTally,
  c: CarRace,
  driver: string
): CarDayTally => ({
  raced: t.raced + 1,
  won: t.won + (c.place === 1 ? 1 : 0),
  podiums: t.podiums + (c.place <= 3 ? 1 : 0),
  towedMs: t.towedMs + c.towedMs,
  heldMs: t.heldMs + c.heldMs,
  beat: c.beatDriver ? push(t.beat, driver) : t.beat,
  trapped: c.trapsHit > 0 ? push(t.trapped, driver) : t.trapped,
});

/** A run id is `{userId}.{attempt}` (see the server): its owner. */
export const ownerOf = (runId: string): string | null => {
  const at = runId.lastIndexOf('.');
  return at > 0 ? runId.slice(0, at) : null;
};
