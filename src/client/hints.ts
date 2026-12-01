// In-race hints, for the controls: change lane, brake, drop a trap, and the slingshot. Each appears when its
// moment arrives, says what to do in a few big words (with a moving hand, or keys on desktop) and
// why. When you do it, the card stays a moment, ticked, then goes; otherwise it goes when the moment
// passes. Never a pause, never a button. One at a time: a hint never cuts another off. One due while
// another is up waits in a queue, and shows after it (if it still makes sense then), with a quiet gap
// between them. A hint done on a platform isn't shown there again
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
  VMAX,
} from '../shared/physics';
import type { Race } from '../shared/sim';
import { cornersPerLap, nextCorner } from '../shared/track';
import type { Platform } from './platform';

/** The order they're checked in when two are due at once (braking first). */
const ORDER: readonly HintId[] = ['brake', 'trap', 'sling', 'lanes'];
/** A hint not acted on shows at most this often per session. */
const MAX_SHOWS = 2;
/** Done: the card stays this long, ticked (ticks). */
const LINGER = 90;
/** Quiet time after a hint goes (ticks). */
const GAP = 60;
/** A hint that went without being done doesn't come back for this long (ticks). */
const REST = 600;
/** The brake hint doesn't start this close to the corner (seconds): it'd only flash. */
const BRAKE_LEAD_S = 1;
/** While the brake hint is still to come, no other hint starts if braking is due within this long
 *  at full speed (seconds): it would still be up at the braking point. */
const BRAKE_SOON_S = 3;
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
  /** Done: the card stays, ticked, until this tick (0: not done). */
  okUntil: number;
  /** Hints that came due while another was up, in the order they did. */
  queue: HintId[];
  /** Hints that went without being done, resting until this tick. */
  restUntil: Partial<Record<HintId, number>>;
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
  okUntil: 0,
  queue: [],
  restUntil: {},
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
  /** It's done: show it ticked. */
  ok: boolean;
  /** A hint whose action you just did: save it. */
  done: HintId | null;
};

/** Braking for the next corner is due within `aheadS` seconds at speed `v` (mm/s); with 0 and
 *  your speed, the pace note's amber warning. */
const brakeWithin = (
  r: Race,
  v: number,
  aheadS: number
): { due: boolean; at: number; late: boolean } => {
  const nc = nextCorner(r.track, r.me.s);
  const perLap = Math.max(1, cornersPerLap(r.track));
  const lane = r.me.lc >= 0 ? r.me.to : r.me.lane;
  const safe = brakeTarget(r.track, nc.corner, nc.index % perLap, lane);
  const distM = (nc.at - r.me.s) / S_PER_M;
  const hot = distM > 0 && v * 100 > safe * SLIDE_TOLERANCE;
  const needM = Math.max(
    0,
    (v * v - safe * safe) / (2 * BRAKE * TICK_HZ * 1000)
  );
  return {
    due: hot && distM < needM + (v / 1000) * (1.6 + aheadS),
    at: nc.at,
    late: distM < (v / 1000) * BRAKE_LEAD_S,
  };
};

const brakeDue = (r: Race) => brakeWithin(r, r.me.v, 0);

type Due = { why: HintWhy; untilS: number };

/** Whether a hint's moment is now (and why), without changing anything. */
const dueNow = (st: HintState, r: Race, id: HintId): Due | null => {
  if (id === 'brake') {
    const again = brakeAgain(st);
    if ((r.me.s >= r.track.lapLen && !again) || r.me.brake) return null;
    const b = brakeDue(r);
    return b.due && !b.late
      ? { why: again ? 'slid' : 'start', untilS: b.at }
      : null;
  }
  if (r.tick < (st.restUntil[id] ?? 0)) return null;
  const yes: Due = { why: 'start', untilS: 0 };
  if (id === 'trap') return r.me.trap ? yes : null;
  if (id === 'sling')
    return r.me.draftOf >= 0 && r.me.meter >= SLING_MIN ? yes : null;
  // Lanes: on the start straight soon after GO, or stuck behind a car.
  if (r.me.lc >= 0) return null;
  if (st.heldFor >= HELD) return { why: 'held', untilS: 0 };
  if (r.tick >= LANES_AT && r.me.s < r.track.lapLen && !brakeDue(r).due)
    return yes;
  return null;
};

const canShow = (
  st: HintState,
  seen: ReadonlySet<HintId>,
  id: HintId
): boolean =>
  (id === 'brake' && brakeAgain(st)) ||
  (!seen.has(id) && (st.shown[id] ?? 0) < MAX_SHOWS);

/** The brake hint is still to come and its braking point is near: other hints hold back. */
const brakeComing = (
  st: HintState,
  r: Race,
  seen: ReadonlySet<HintId>
): boolean =>
  canShow(st, seen, 'brake') &&
  (r.me.s < r.track.lapLen || brakeAgain(st)) &&
  !r.me.brake &&
  brakeWithin(r, Math.max(r.me.v, VMAX), BRAKE_SOON_S).due;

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

const NONE: HintStep = { show: null, ok: false, done: null };

const show = (st: HintState, r: Race, id: HintId, d: Due): HintStep => {
  st.active = id;
  st.since = r.tick;
  st.okUntil = 0;
  st.lane0 = r.me.lane;
  st.why = d.why;
  st.untilS = d.untilS;
  if (id === 'brake' && brakeAgain(st)) st.slidAtRearm = st.slid.size;
  else st.shown[id] = (st.shown[id] ?? 0) + 1;
  return { show: id, ok: false, done: null };
};

const end = (st: HintState, r: Race): HintStep => {
  if (st.active && st.okUntil === 0) st.restUntil[st.active] = r.tick + REST;
  st.active = null;
  st.okUntil = 0;
  st.quietUntil = r.tick + GAP;
  return NONE;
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
  // Your slides wide and into the snow, one per corner.
  for (; st.logSeen < r.log.length; st.logSeen++) {
    const e = r.log[st.logSeen];
    if (e && (e.k === 'slide' || e.k === 'verge'))
      st.slid.add(`${e.lap}:${e.seg}`);
  }
  const finished = r.me.finishTick >= 0;
  // Busy (a hint up, or the quiet after one): what comes due waits in the queue (braking first).
  if (st.active || r.tick < st.quietUntil)
    for (const id of ORDER)
      if (
        id !== st.active &&
        !st.queue.includes(id) &&
        canShow(st, seen, id) &&
        dueNow(st, r, id)
      ) {
        if (id === 'brake') st.queue.unshift(id);
        else st.queue.push(id);
      }
  if (st.active) {
    const id = st.active;
    // Done: it stays a moment, ticked.
    if (st.okUntil > 0)
      return r.tick >= st.okUntil || finished
        ? end(st, r)
        : { show: id, ok: true, done: null };
    if (isDone(st, r, id)) {
      st.okUntil = r.tick + LINGER;
      return { show: id, ok: true, done: id };
    }
    if (isOver(st, r, id)) return end(st, r);
    return { show: id, ok: false, done: null };
  }
  if (r.tick < st.quietUntil || finished) return NONE;
  const holdBack = brakeComing(st, r, seen);
  // The queue first, in order, if each still makes sense now; then anything newly due.
  for (let i = 0; i < st.queue.length;) {
    const id = st.queue[i];
    if (!id) break;
    const d = canShow(st, seen, id) ? dueNow(st, r, id) : null;
    if (!d) st.queue.splice(i, 1);
    else if (holdBack && id !== 'brake') i++;
    else {
      st.queue.splice(i, 1);
      return show(st, r, id, d);
    }
  }
  for (const id of ORDER) {
    if (!canShow(st, seen, id) || (holdBack && id !== 'brake')) continue;
    const d = dueNow(st, r, id);
    if (d) return show(st, r, id, d);
  }
  return NONE;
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

/** A tick, drawn in: done. */
const TICK =
  '<svg class="tick" viewBox="0 0 96 64" aria-hidden="true"><path d="M34 33l10 10 20-22"/></svg>';

/** What a done card says: well done, and the takeaway. */
const OK: Record<HintId, [string, string]> = {
  brake: ['Nice braking', 'Do it before every red band'],
  lanes: ['Nice move', 'Gaps open up all race: keep looking'],
  sling: ['Slingshot!', 'Draft, then pull out, on every straight'],
  trap: ['Trap dropped', 'The cars behind have to dodge it'],
};

/** The hint's markup: the gesture (or keys), a big action, and a short why; done, a tick and a
 *  well done. */
export const hintHtml = (
  id: HintId,
  p: Platform,
  why: HintWhy = 'start',
  ok = false
): string => {
  const touch = p === 'touch';
  const [art, action, reason] = ok
    ? [TICK, ...OK[id]]
    : id === 'brake'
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
