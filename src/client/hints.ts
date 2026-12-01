// In-race hints, for the controls: change lane, brake, drop a trap, and the slingshot. Each appears when its
// moment arrives, says what to do in a few big words (with a moving hand, or keys on desktop) and
// why, and leaves when you do it (or when the moment passes). Never a pause, never a button. One
// at a time, with a quiet gap between them. A hint done on a platform isn't shown there again
// (saved by the caller); one not acted on shows at most twice a session. The brake hint comes back,
// done or not, when you keep sliding wide: every second slide in a race.
// Pure over the race state, so it's tested without a screen.
import type { HintId } from '../shared/api';
import { brakeTarget } from '../shared/line';
import {
  BRAKE,
  SLIDE_TOLERANCE,
  SLING_MIN,
  S_PER_M,
  TICK_HZ,
} from '../shared/physics';
import type { Race } from '../shared/sim';
import { cornersPerLap, nextCorner } from '../shared/track';
import type { Platform } from './platform';

/** The order they're checked in when two are due at once (braking can't wait). */
const ORDER: readonly HintId[] = ['brake', 'trap', 'sling', 'lanes'];
/** A hint not acted on shows at most this often per session. */
const MAX_SHOWS = 2;
/** Quiet time after a hint goes (ticks). */
const GAP = 90;
/** The lane hint: this long after GO, on the start straight (ticks). */
const LANES_AT = 120;
/** ...and it stays up at most this long (ticks). */
const LANES_FOR = 300;
/** Held behind a car this long, the lane hint shows (again) (ticks). */
const HELD = 45;
/** Slides wide (or into the snow) in a race that bring the brake hint back. */
const SLIDES_AGAIN = 2;

/** Why a hint showed: the lane hint on the start straight or stuck behind a car; the brake hint
 *  again after sliding wide. */
export type HintWhy = 'start' | 'held' | 'slid';

export type HintState = {
  active: HintId | null;
  /** The tick it appeared. */
  since: number;
  /** Your lane when it appeared. */
  lane0: number;
  why: HintWhy;
  /** Where the brake hint's moment ends (the corner, race S units). */
  untilS: number;
  /** How often each was shown, this session (shared across races by the caller). */
  shown: Partial<Record<HintId, number>>;
  quietUntil: number;
  /** Ticks you've been held up in a row. */
  heldFor: number;
  lastTick: number;
  /** Corners you slid wide at this race (lap:segment), and how many had been when the brake
   *  hint last came back. */
  slid: Set<string>;
  slidAtRearm: number;
  logSeen: number;
};

export const newHintState = (
  shown: Partial<Record<HintId, number>> = {}
): HintState => ({
  active: null,
  since: 0,
  lane0: 0,
  why: 'start',
  untilS: 0,
  shown,
  quietUntil: 0,
  heldFor: 0,
  lastTick: 0,
  slid: new Set(),
  slidAtRearm: 0,
  logSeen: 0,
});

/** You keep sliding wide: the brake hint is due again, done or not. */
const brakeAgain = (st: HintState): boolean =>
  st.slid.size - st.slidAtRearm >= SLIDES_AGAIN;

export type HintStep = {
  /** The hint to show now (null: none). */
  show: HintId | null;
  /** A hint whose action you just did: save it. */
  done: HintId | null;
};

/** The pace note's amber warning: braking is about due for the next corner. */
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

const isDue = (st: HintState, r: Race, id: HintId): boolean => {
  if (id === 'brake') {
    const again = brakeAgain(st);
    if ((r.me.s >= r.track.lapLen && !again) || r.me.brake) return false;
    const b = brakeDue(r);
    if (b.due) {
      st.untilS = b.at;
      st.why = again ? 'slid' : 'start';
    }
    return b.due;
  }
  if (id === 'trap') return r.me.trap;
  if (id === 'sling') return r.me.draftOf >= 0 && r.me.meter >= SLING_MIN;
  // Lanes: on the start straight soon after GO, or stuck behind a car.
  if (r.me.lc >= 0) return false;
  if (st.heldFor >= HELD) {
    st.why = 'held';
    return true;
  }
  if (r.tick >= LANES_AT && r.me.s < r.track.lapLen && !brakeDue(r).due) {
    st.why = 'start';
    return true;
  }
  return false;
};

const isDone = (st: HintState, r: Race, id: HintId): boolean => {
  if (id === 'brake') return r.me.brake;
  if (id === 'trap') return !r.me.trap;
  if (id === 'sling') return r.me.boostT > 0;
  return r.me.lc >= 0 || r.me.lane !== st.lane0;
};

const isOver = (st: HintState, r: Race, id: HintId): boolean => {
  if (r.me.finishTick >= 0) return true;
  if (id === 'brake') return r.me.s >= st.untilS;
  if (id === 'trap') return r.tick - st.since > 360;
  if (id === 'sling')
    return (
      (r.me.draftOf < 0 && r.me.meter < SLING_MIN) || r.tick - st.since > 360
    );
  return r.tick - st.since > LANES_FOR;
};

const show = (st: HintState, r: Race, id: HintId): HintStep => {
  st.active = id;
  st.since = r.tick;
  st.lane0 = r.me.lane;
  if (id === 'brake' && brakeAgain(st)) st.slidAtRearm = st.slid.size;
  else st.shown[id] = (st.shown[id] ?? 0) + 1;
  return { show: id, done: null };
};

const canShow = (
  st: HintState,
  seen: ReadonlySet<HintId>,
  id: HintId
): boolean =>
  (id === 'brake' && brakeAgain(st)) ||
  (!seen.has(id) && (st.shown[id] ?? 0) < MAX_SHOWS);

/** One frame: what to show, and whether a hint's action was just done. */
export const stepHints = (
  st: HintState,
  r: Race,
  seen: ReadonlySet<HintId>
): HintStep => {
  const dt = Math.max(0, r.tick - st.lastTick);
  st.lastTick = r.tick;
  st.heldFor = r.me.blockedBy >= 0 ? st.heldFor + dt : 0;
  // Your slides wide and into the snow, one per corner.
  for (; st.logSeen < r.log.length; st.logSeen++) {
    const e = r.log[st.logSeen];
    if (e && (e.k === 'slide' || e.k === 'verge'))
      st.slid.add(`${e.lap}:${e.seg}`);
  }
  // Braking can't wait: a due brake hint takes over from any other.
  if (
    st.active &&
    st.active !== 'brake' &&
    canShow(st, seen, 'brake') &&
    isDue(st, r, 'brake')
  )
    return show(st, r, 'brake');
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
  for (const id of ORDER)
    if (canShow(st, seen, id) && isDue(st, r, id)) return show(st, r, id);
  return { show: null, done: null };
};

// --- What a hint says and shows ---

const keys = (ks: string[], hold = false): string =>
  `<span class="hk${hold ? ' hold' : ''}">${ks.map((k) => `<kbd class="kc${k.length > 1 ? ' wide' : ''}">${k}</kbd>`).join('')}</span>`;

/** A hand doing the gesture: swiping left and right, swiping down, or pressing and holding. */
const hand = (g: 'swipe' | 'down' | 'hold'): string =>
  `<svg class="hand" data-g="${g}" viewBox="0 0 96 64" aria-hidden="true">` +
  (g === 'swipe'
    ? '<path class="hand-arrow" d="M18 20h60M26 12l-8 8 8 8M70 12l8 8-8 8"/>'
    : g === 'down'
      ? '<path class="hand-arrow" d="M76 4v30M68 26l8 8 8-8"/>'
      : '<circle class="hand-ring" cx="48" cy="16" r="10"/>') +
  '<g class="hand-g"><rect class="hand-finger" x="43" y="12" width="10" height="26" rx="5"/>' +
  '<rect class="hand-palm" x="36" y="30" width="26" height="26" rx="10"/>' +
  '<rect class="hand-knuckle" x="54" y="28" width="8" height="13" rx="4"/>' +
  // The thumb, so it reads as a pointing finger.
  '<rect class="hand-thumb" x="26" y="34" width="16" height="9" rx="4.5" transform="rotate(-35 34 38)"/></g></svg>';

/** The hint's markup: the gesture (or keys), a big action, and a short why. */
export const hintHtml = (
  id: HintId,
  p: Platform,
  why: HintWhy = 'start'
): string => {
  const touch = p === 'touch';
  const [art, action, reason] =
    id === 'brake'
      ? [
          touch ? hand('hold') : keys(['Space'], true),
          touch ? 'Hold to brake' : 'Hold Space to brake',
          why === 'slid'
            ? 'You slid wide: brake earlier, before the red band'
            : 'Corner ahead: slow down before the red band',
        ]
      : id === 'sling'
        ? [
            touch ? hand('swipe') : keys(['←', '→']),
            'Change lane to slingshot',
            "You're in their slipstream: pull out and shoot past",
          ]
        : id === 'trap'
          ? [
              touch ? hand('down') : keys(['Enter']),
              touch ? 'Swipe down to drop it' : 'Press Enter to drop it',
              'You picked up a trap: leave it for the cars behind',
            ]
          : [
              touch ? hand('swipe') : keys(['←', '→']),
              touch ? 'Swipe to change lane' : 'Change lane',
              why === 'held'
                ? 'Stuck behind a car? Pull out and pass'
                : 'Find a gap and pass the cars ahead',
            ];
  return `<span class="hint-art">${art}</span><span class="hint-words"><b>${action}</b><small>${reason}</small></span>`;
};
