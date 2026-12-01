// In-race hints: each appears when its moment arrives, says one thing, and leaves when you do it
// (or when the moment passes). Never a pause, never a button. One at a time, with a quiet gap
// between them. A hint done on a platform isn't shown there again (saved by the caller).
// Pure over the race state, so it's tested without a screen.
import type { HintId } from '../shared/api';
import { brakeTarget, racingLines } from '../shared/line';
import {
  BRAKE,
  LANES,
  SLIDE_TOLERANCE,
  SLING_MIN,
  S_PER_M,
  TICK_HZ,
} from '../shared/physics';
import type { Race } from '../shared/sim';
import { cornersPerLap, nextCorner } from '../shared/track';
import type { Platform } from './platform';

/** The order they're checked in when two are due at once. */
const ORDER: readonly HintId[] = ['brake', 'lane', 'sling', 'trap', 'boxed'];
/** A hint not acted on shows at most this often per session. */
const MAX_SHOWS = 2;
/** Quiet time after a hint goes (ticks). */
const GAP = 90;

export type HintState = {
  active: HintId | null;
  /** The tick it appeared. */
  since: number;
  /** Your lane when it appeared. */
  lane0: number;
  /** Which way the lane hint points (-1 left, 1 right). */
  dir: -1 | 1;
  /** Where its moment ends (race S units), for the lane and brake hints. */
  untilS: number;
  shown: Partial<Record<HintId, number>>;
  quietUntil: number;
  /** Ticks you've been held up in a row. */
  heldFor: number;
  lastTick: number;
};

export const newHintState = (): HintState => ({
  active: null,
  since: 0,
  lane0: 0,
  dir: 1,
  untilS: 0,
  shown: {},
  quietUntil: 0,
  heldFor: 0,
  lastTick: 0,
});

export type HintStep = {
  /** The hint to show now (null: none). */
  show: HintId | null;
  /** A hint whose action you just did: save it. */
  done: HintId | null;
};

/** The brake warning state the pace note shows: braking now is about due. */
const brakeDue = (r: Race): { due: boolean; at: number } => {
  const nc = nextCorner(r.track, r.me.s);
  const perLap = Math.max(1, cornersPerLap(r.track));
  const lane = r.me.lc >= 0 ? r.me.to : r.me.lane;
  const safe = brakeTarget(r.track, nc.corner, nc.index % perLap, lane);
  const distM = (nc.at - r.me.s) / S_PER_M;
  const hot = distM > 0 && r.me.v * 100 > safe * SLIDE_TOLERANCE;
  const needM = Math.max(
    0,
    (r.me.v * r.me.v - safe * safe) / (2 * BRAKE * TICK_HZ * 1000)
  );
  const vM = r.me.v / 1000;
  return { due: hot && distM < needM + vM * 1.6, at: nc.at };
};

/** The racing line's lane into the race's first corner, if you're not in it (and where it is). */
const laneDue = (r: Race): { dir: -1 | 1; at: number } | null => {
  const nc = nextCorner(r.track, r.me.s);
  if (nc.index !== 0 || r.me.lc >= 0 || r.tick < 60) return null;
  const distM = (nc.at - r.me.s) / S_PER_M;
  if (distM < 50) return null;
  const entry = racingLines(r.track).lines[0]?.entry;
  if (entry === undefined || entry === r.me.lane) return null;
  if (entry < 0 || entry >= LANES) return null;
  return { dir: entry > r.me.lane ? 1 : -1, at: nc.at };
};

const isDue = (st: HintState, r: Race, id: HintId): boolean => {
  const firstLap = r.me.s < r.track.lapLen;
  if (id === 'brake') {
    if (!firstLap || r.me.brake) return false;
    const b = brakeDue(r);
    if (b.due) st.untilS = b.at;
    return b.due;
  }
  if (id === 'lane') {
    const l = laneDue(r);
    if (l) {
      st.dir = l.dir;
      st.untilS = l.at;
    }
    return l !== null;
  }
  if (id === 'sling') return r.me.meter >= SLING_MIN && r.me.draftOf >= 0;
  if (id === 'trap') return r.me.trap;
  return st.heldFor >= 60;
};

const isDone = (st: HintState, r: Race, id: HintId): boolean => {
  if (id === 'brake') return r.me.brake;
  if (id === 'sling') return r.me.boostT > 0;
  if (id === 'trap') return !r.me.trap;
  // lane, boxed: a lane change.
  return r.me.lc >= 0 || r.me.lane !== st.lane0;
};

const isOver = (st: HintState, r: Race, id: HintId): boolean => {
  if (r.me.finishTick >= 0) return true;
  if (id === 'brake' || id === 'lane') return r.me.s >= st.untilS;
  if (id === 'sling') return r.me.draftOf < 0 && r.me.meter < SLING_MIN;
  if (id === 'trap') return r.tick - st.since > 240;
  return r.me.blockedBy < 0 && r.tick - st.since > 30;
};

/** One frame: what to show, and whether a hint's action was just done. */
export const stepHints = (
  st: HintState,
  r: Race,
  seen: ReadonlySet<HintId>
): HintStep => {
  const dt = Math.max(0, r.tick - st.lastTick);
  st.lastTick = r.tick;
  st.heldFor = r.me.blockedBy >= 0 ? st.heldFor + dt : 0;
  // Braking can't wait: a due brake hint takes over from any other.
  if (
    st.active &&
    st.active !== 'brake' &&
    !seen.has('brake') &&
    (st.shown.brake ?? 0) < MAX_SHOWS &&
    isDue(st, r, 'brake')
  ) {
    st.active = 'brake';
    st.since = r.tick;
    st.lane0 = r.me.lane;
    st.shown.brake = (st.shown.brake ?? 0) + 1;
    return { show: 'brake', done: null };
  }
  if (st.active) {
    const id = st.active;
    if (isDone(st, r, id)) {
      st.active = null;
      st.quietUntil = r.tick + GAP;
      return { show: null, done: id };
    }
    if (isOver(st, r, id)) {
      st.active = null;
      st.quietUntil = r.tick + GAP;
      return { show: null, done: null };
    }
    return { show: id, done: null };
  }
  if (r.tick < st.quietUntil || r.me.finishTick >= 0)
    return { show: null, done: null };
  for (const id of ORDER) {
    if (seen.has(id) || (st.shown[id] ?? 0) >= MAX_SHOWS) continue;
    if (!isDue(st, r, id)) continue;
    st.active = id;
    st.since = r.tick;
    st.lane0 = r.me.lane;
    st.shown[id] = (st.shown[id] ?? 0) + 1;
    return { show: id, done: null };
  }
  return { show: null, done: null };
};

// --- What a hint says and shows ---

const kc = (...ks: string[]): string =>
  `<span class="kcs">${ks.map((k) => `<kbd class="kc${k.length > 1 ? ' wide' : ''}">${k}</kbd>`).join('')}</span>`;

const gesture = (g: 'swipe-l' | 'swipe-r' | 'swipe-d' | 'hold'): string =>
  `<svg class="gest" data-g="${g}" viewBox="0 0 60 30" aria-hidden="true"><path class="gest-trail" d="M12 15h36"/><circle class="gest-ring" cx="30" cy="15" r="12"/><circle class="gest-dot" cx="12" cy="15" r="6"/></svg>`;

/** The hint's markup: a gesture or keycaps, then one short line. */
export const hintHtml = (id: HintId, p: Platform, dir: -1 | 1): string => {
  const arrow = dir < 0 ? '←' : '→';
  const touch = p === 'touch';
  const [art, text] =
    id === 'lane'
      ? [
          touch ? gesture(dir < 0 ? 'swipe-l' : 'swipe-r') : kc(arrow),
          touch
            ? `Swipe ${arrow} onto the racing line`
            : `Press ${arrow} for the racing line`,
        ]
      : id === 'brake'
        ? [
            touch ? gesture('hold') : kc('Space'),
            touch ? 'Hold anywhere to brake' : 'Hold Space to brake',
          ]
        : id === 'sling'
          ? [
              touch ? gesture('swipe-r') : kc('←', '→'),
              touch ? 'Swipe to slingshot past!' : 'Change lane to slingshot!',
            ]
          : id === 'trap'
            ? [
                touch ? gesture('swipe-d') : kc('Enter'),
                touch
                  ? 'Swipe ↓ to drop a trap behind you'
                  : 'Enter drops a trap behind you',
              ]
            : [
                touch ? gesture('swipe-r') : kc('←', '→'),
                touch
                  ? 'Boxed in: swipe to find a gap'
                  : 'Boxed in: ← → to find a gap',
              ];
  return `<span class="hint-art">${art}</span><span class="hint-text">${text}</span>`;
};
