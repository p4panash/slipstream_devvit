import {
  EXTRA_LANE,
  HAZARD_FROM_LINE,
  LANE_WIDTH_M,
  LANES,
  MAX_LANES,
  LAPS,
  S_PER_M,
  S_PER_MM,
  VMAX,
} from './physics';
import { makeRng } from './rng';

export type CornerKind = 'gentle' | 'medium' | 'hairpin' | 'esse' | 'carousel';
export type Dir = 'L' | 'R';

export type Straight = {
  kind: 'straight';
  /** Start in S units, lap coordinate. */
  start: number;
  /** Length in S units. */
  len: number;
  name: string;
};

export type Corner = {
  kind: 'corner';
  type: CornerKind;
  dir: Dir;
  start: number;
  /** Centre-line length in S units; s advances by this much through the corner in every lane. */
  len: number;
  /** Real length of each lane in S units (inside is shorter). One entry per lane. */
  laneLen: number[];
  /** Grip limit of each lane, mm/s (the number to brake to; above it × SLIDE_TOLERANCE you run wide). */
  safe: number[];
  /** Centre radius in metres and turn in degrees (for drawing). */
  radiusM: number;
  degrees: number;
  name: string;
};

export type Segment = Straight | Corner;

export type HazardKind = 'oil' | 'cone';
/**
 * Is hazard h on the road on `lap` (0 = the first)? The field leaves the grid bunched up, so a
 * hazard close after the line appears from lap 2.
 */
export const hazardOn = (h: Hazard, lap: number): boolean =>
  lap >= 1 || h.at >= HAZARD_FROM_LINE;

export type Hazard = {
  kind: HazardKind;
  lane: number;
  at: number;
  len: number;
};

/**
 * A stretch of straight with one lane more or one fewer, from `from` to `to` (lap positions):
 * 'extra' opens lane 4 beside lane 3 (a passing lane); 'narrow' closes `lane` (0 or 3). Where a
 * lane ends, a car still in it hits the cones and merges as soon as there's room.
 */
export type LaneSpan = {
  kind: 'extra' | 'narrow';
  lane: number;
  from: number;
  to: number;
};

/** A row of trap crates across some lanes, at lap position `at`. Drive through one to carry a trap. */
export type Crate = { at: number; lanes: number[] };

export type Track = {
  seed: string;
  segments: Segment[];
  lapLen: number;
  raceLen: number;
  hazards: Hazard[];
  crates: Crate[];
  spans: LaneSpan[];
};

/**
 * `line`: the racing line's grip bonus (‰) for crossing the whole road, outside to inside before
 * the apex (and back out after it). A real line through a sharp short corner is much wider than
 * any lane; through a long 180° bend, only a little.
 */
type CornerSpec = { radiusM: number; degrees: number; line: number };
export const CORNER_SPECS: Record<CornerKind, CornerSpec> = {
  gentle: { radiusM: 70, degrees: 45, line: 250 },
  medium: { radiusM: 38, degrees: 90, line: 300 },
  hairpin: { radiusM: 17, degrees: 180, line: 450 },
  /** One half of an S-bend: two of these in opposite directions, back to back. */
  esse: { radiusM: 30, degrees: 60, line: 250 },
  /** The far end of the circuit: a wider 180° bend (its radius is solved per circuit). */
  carousel: { radiusM: 40, degrees: 180, line: 200 },
};
/**
 * Safe speed = GRIP × r^(5/8) (m/s, r in m), built from square roots only (r^½ · r^⅛),
 * which IEEE 754 rounds exactly, so it is the same on every machine.
 * An exponent under 1 means the inside lane is quicker through the corner but slower out of it.
 */
export const GRIP = 2.45;

export const safeSpeed = (rM: number): number => {
  const r2 = Math.sqrt(rM);
  const r8 = Math.sqrt(Math.sqrt(r2));
  const v = GRIP * r2 * r8 * 1000;
  return Math.min(VMAX + 4_000, Math.floor(v));
};

/** Lane radius: for a right turn the rightmost lane is inside. */
export const laneRadius = (radiusM: number, dir: Dir, lane: number): number =>
  radiusM - (lane - (LANES - 1) / 2) * LANE_WIDTH_M * (dir === 'R' ? 1 : -1);

const arcLen = (rM: number, degrees: number): number =>
  // r·θ with θ = degrees·π/180, rounded to whole millimetres, in S units.
  Math.round((rM * 1000 * degrees * Math.PI) / 180) * S_PER_MM;

export const makeCorner = (
  type: CornerKind,
  dir: Dir,
  start: number,
  name: string,
  radiusOverride?: number
): Corner => {
  const spec = CORNER_SPECS[type];
  const radiusM = radiusOverride ?? spec.radiusM;
  const degrees = spec.degrees;
  const radii = Array.from({ length: LANES }, (_, k) =>
    laneRadius(radiusM, dir, k)
  );
  return {
    kind: 'corner',
    type,
    dir,
    start,
    len: arcLen(radiusM, degrees),
    laneLen: radii.map((r) => arcLen(r, degrees)),
    safe: radii.map((r) => safeSpeed(r)),
    radiusM,
    degrees,
    name,
  };
};

export const insideLane = (c: Corner): number =>
  c.dir === 'R' ? LANES - 1 : 0;

const BEND_NAMES = [
  'Birch',
  'Pine',
  'Frost',
  'Lantern',
  'Sled',
  'Hollow',
  'Mill',
  'Chapel',
  'Fox',
  'Owl',
];
const STRAIGHT_NAMES = [
  'the back straight',
  'the lake straight',
  'the forest run',
  'the long drag',
];

/** √3, the only irrational the circuit's shape needs (IEEE 754 rounds square roots exactly). */
const R3 = Math.sqrt(3);
/** Exact sine of k × 30° (every heading on a circuit is a multiple of 30°). */
const sin30 = (k: number): number =>
  [0, 0.5, R3 / 2, 1, R3 / 2, 0.5, 0, -0.5, -R3 / 2, -1, -R3 / 2, -0.5][
    ((k % 12) + 12) % 12
  ] ?? 0;
const cos30 = (k: number): number => sin30(k + 3);

type Piece =
  | { k: 'line'; len: number }
  | { k: 'arc'; r: number; steps: number; sg: number };
type Pt = { x: number; y: number; m: number };

/**
 * Walk a lap of pieces from (0, 0) heading 0 (forward is (sin, −cos); a right turn adds), arcs in
 * 30° steps of chords. Returns the points along the way (every 2 m on straights, every 30° in
 * bends) and the end point.
 */
const walk = (pieces: Piece[]): Pt[] => {
  let x = 0;
  let y = 0;
  let k = 0;
  let m = 0;
  const pts: Pt[] = [{ x, y, m }];
  for (const p of pieces) {
    if (p.k === 'line') {
      const n = Math.max(1, Math.round(p.len / 2));
      for (let i = 0; i < n; i++) {
        x += (sin30(k) * p.len) / n;
        y -= (cos30(k) * p.len) / n;
        m += p.len / n;
        pts.push({ x, y, m });
      }
    } else {
      // One 30° step: forward r·sin30, sideways r·(1 − cos30) toward the turn.
      const fw = p.r * 0.5;
      const sd = p.r * (1 - R3 / 2);
      for (let i = 0; i < p.steps; i++) {
        x += sin30(k) * fw + cos30(k) * sd * p.sg;
        y += -cos30(k) * fw + sin30(k) * sd * p.sg;
        k += p.sg;
        m += (p.r * Math.PI) / 6;
        pts.push({ x, y, m });
      }
    }
  }
  return pts;
};

/** Centre lines of stretches that aren't neighbours stay at least this far apart. */
const MIN_GAP_M = 24;

/** Does the road come near itself anywhere apart from neighbouring stretches? */
const selfClear = (pts: Pt[]): boolean => {
  const lapM = pts[pts.length - 1]?.m ?? 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    if (!a) continue;
    for (let j = i + 1; j < pts.length; j++) {
      const b = pts[j];
      if (!b) continue;
      const dm = Math.min(b.m - a.m, lapM - (b.m - a.m));
      if (dm < 70) continue;
      const dx = a.x - b.x;
      const dy = a.y - b.y;
      if (dx * dx + dy * dy < MIN_GAP_M * MIN_GAP_M) return false;
    }
  }
  return true;
};

const HAIRPIN_R = CORNER_SPECS.hairpin.radiusM;
const ESSE_R = CORNER_SPECS.esse.radiusM;

/**
 * A daily circuit from a seed: a closed loop, so every lap is the same road. It's a paperclip:
 * the start straight, a 180° bend at each end (the tight hairpin and a wider carousel), and an
 * S-bend on the back straight, whose sideways step makes up the difference between the two ends'
 * widths. The carousel's radius, the S-bend's middle straight and the back straights are solved so
 * the loop closes exactly (with √3 the only irrational, so every machine builds the same circuit).
 * Seeded: the way it turns, which end comes first, the lengths. The start/finish straight comes
 * first; the run to the line ends the lap.
 */
export const makeTrack = (seed: string): Track => {
  const rng = makeRng(`track:${seed}`);
  for (let attempt = 0; attempt < 30; attempt++) {
    const r = attempt === 0 ? rng : makeRng(`track:${seed}:${attempt}`);
    const turn: Dir = r.int(2) === 0 ? 'L' : 'R';
    const sg = turn === 'R' ? 1 : -1;
    const hairpinFirst = r.int(2) === 0;
    const midM = 10 + r.int(15);
    // The S-bend steps sideways by 2·r·(1 − cos60) + mid·sin60, widening the loop toward the carousel.
    const step = 2 * ESSE_R * 0.5 + midM * (R3 / 2);
    // Widths: the hairpin's 2·r_h plus the S-bend's step equal the carousel's 2·r_c (or the step
    // is subtracted when the carousel comes first and the S-bend narrows the loop toward the hairpin).
    const rc = HAIRPIN_R + step / 2;
    // The S-bend also runs forward: 2·r·sin60 + mid·cos60.
    const essFw = 2 * ESSE_R * (R3 / 2) + midM * 0.5;
    const back1 = 30 + r.int(30);
    const back2 = 30 + r.int(30);
    const run = 28 + r.int(14);
    // Out along the start straight and the run, back along the back straights and the S-bend.
    const startLen = back1 + back2 + essFw - run;
    if (startLen < 70 || startLen > 190) continue;
    // The S-bend's first half turns away from the inside of the loop when it must widen it.
    const essFirst: Dir = hairpinFirst ? (turn === 'R' ? 'L' : 'R') : turn;
    const ends: { kind: CornerKind; r: number }[] = hairpinFirst
      ? [
          { kind: 'hairpin', r: HAIRPIN_R },
          { kind: 'carousel', r: rc },
        ]
      : [
          { kind: 'carousel', r: rc },
          { kind: 'hairpin', r: HAIRPIN_R },
        ];
    const esg = essFirst === 'R' ? 1 : -1;
    const pieces: Piece[] = [
      { k: 'line', len: startLen },
      { k: 'arc', r: ends[0]?.r ?? HAIRPIN_R, steps: 6, sg },
      { k: 'line', len: back1 },
      { k: 'arc', r: ESSE_R, steps: 2, sg: esg },
      { k: 'line', len: midM },
      { k: 'arc', r: ESSE_R, steps: 2, sg: -esg },
      { k: 'line', len: back2 },
      { k: 'arc', r: ends[1]?.r ?? rc, steps: 6, sg },
      { k: 'line', len: run },
    ];
    const pts = walk(pieces);
    const end = pts[pts.length - 1];
    // It must close (to well under a millimetre) and never come near itself.
    if (!end || Math.hypot(end.x, end.y) > 1e-6 || !selfClear(pts)) continue;

    const names = [...BEND_NAMES];
    const segments: Segment[] = [];
    let s = 0;
    // Lengths in whole millimetres (S units are 1/60 mm), straights and arcs alike.
    const straight = (lenM: number, name: string): void => {
      const len = Math.round(lenM * 1000) * S_PER_MM;
      segments.push({ kind: 'straight', start: s, len, name });
      s += len;
    };
    const corner = (
      kind: CornerKind,
      dir: Dir,
      name: string,
      rM?: number
    ): void => {
      const c = makeCorner(kind, dir, s, name, rM);
      segments.push(c);
      s += c.len;
    };
    const bendName = (): string =>
      names.splice(r.int(names.length), 1)[0] ?? 'Birch';
    const endName = (kind: CornerKind): string =>
      `${bendName()} ${kind === 'hairpin' ? 'hairpin' : 'carousel'}`;
    straight(startLen, 'the start straight');
    const e0 = ends[0];
    const e1 = ends[1];
    if (!e0 || !e1) continue;
    corner(
      e0.kind,
      turn,
      endName(e0.kind),
      e0.kind === 'carousel' ? rc : undefined
    );
    straight(
      back1,
      STRAIGHT_NAMES[r.int(STRAIGHT_NAMES.length)] ?? 'the back straight'
    );
    const ess = `${bendName()} esses`;
    corner('esse', essFirst, ess);
    straight(midM, `the ${ess}`);
    corner('esse', essFirst === 'R' ? 'L' : 'R', ess);
    straight(
      back2,
      STRAIGHT_NAMES[r.int(STRAIGHT_NAMES.length)] ?? 'the back straight'
    );
    corner(
      e1.kind,
      turn,
      endName(e1.kind),
      e1.kind === 'carousel' ? rc : undefined
    );
    straight(run, 'the run to the line');
    return finishTrack(seed, segments, s, rng);
  }
  throw new Error(`no closed circuit for ${seed}`);
};

const finishTrack = (
  seed: string,
  segments: Segment[],
  lapLen: number,
  rng: ReturnType<typeof makeRng>
): Track => {
  const spans = laneSpans(seed, segments);
  // Two hazards per lap, on straights with room: 15 m in (30 m after the line), 20 m before the
  // braking zone. A hazard in the first HAZARD_FROM_LINE after the line appears from lap 2 (see
  // `hazardOn`), once the field has spread out.
  const hazards: Hazard[] = [];
  const lo = (g: Straight): number =>
    g.start + (g.start === 0 ? 30 : 15) * S_PER_M;
  const hi = (g: Straight): number => g.start + g.len - 20 * S_PER_M;
  const straights = segments.filter(
    (g): g is Straight => g.kind === 'straight' && hi(g) - lo(g) >= 10 * S_PER_M
  );
  for (let i = 0; hazards.length < 2 && i < 8 && straights.length > 0; i++) {
    const st = straights[(i + rng.int(straights.length)) % straights.length];
    if (!st) continue;
    const room = hi(st) - lo(st);
    const at = lo(st) + Math.floor((room / 1000) * rng.int(1000));
    const kind: HazardKind = rng.int(2) === 0 ? 'oil' : 'cone';
    const lane = rng.int(LANES);
    if (hazards.some((h) => Math.abs(h.at - at) < 25 * S_PER_M)) continue;
    // Not in a lane that's closed there (pointless), nor right where a lane ends.
    if (
      spans.some(
        (sp) =>
          at > sp.from - 25 * S_PER_M &&
          at < sp.to + 15 * S_PER_M &&
          (sp.kind === 'extra' || sp.lane === lane)
      )
    )
      continue;
    hazards.push({ kind, lane, at, len: (kind === 'oil' ? 6 : 1) * S_PER_M });
  }
  hazards.sort((a, b) => a.at - b.at);

  // One crate row per lap, in 2 of the 4 lanes, on a straight of 45 m or more (the longest first),
  // at least 20 m into it, 25 m before its end, and 20 m clear of the hazards. Its own random stream.
  const crng = makeRng(`crates:${seed}`);
  const crates: Crate[] = [];
  const longest = segments
    .filter(
      (g): g is Straight => g.kind === 'straight' && g.len >= 35 * S_PER_M
    )
    .sort((a, b) => b.len - a.len);
  for (const st of longest) {
    const room = st.len - 35 * S_PER_M;
    let at = -1;
    for (let tries = 0; tries < 16 && at < 0; tries++) {
      const c =
        st.start + 15 * S_PER_M + Math.floor((room / 1000) * crng.int(1000));
      if (
        !hazards.some((h) => Math.abs(h.at - c) < 20 * S_PER_M) &&
        // Not by a closed lane, nor where the extra lane ends (beside it is fine).
        !spans.some((sp) =>
          sp.kind === 'narrow'
            ? c > sp.from - 20 * S_PER_M && c < sp.to + 10 * S_PER_M
            : Math.abs(c - sp.to) < 20 * S_PER_M
        )
      )
        at = c;
    }
    if (at < 0) continue;
    const a = crng.int(LANES);
    const b = (a + 1 + crng.int(LANES - 1)) % LANES;
    crates.push({ at, lanes: [a, b].sort((x, y) => x - y) });
    break;
  }
  return {
    seed,
    segments,
    lapLen,
    raceLen: lapLen * LAPS,
    hazards,
    crates,
    spans,
  };
};

/**
 * Where the road has a lane more or a lane fewer (its own random stream, so the circuit, hazards
 * and crates stay as they were). Only on straights, clear of the braking zones:
 * - a closed lane (0 or 3), 12–35 m long, on a straight other than the longest: from 10 m in to
 *   25 m before its end;
 * - an extra lane on the longest straight (the start straight, where the field spreads out), from
 *   30 m in (35 m on another) to 45 m before its end, 20–45 m long; with no room for the closed
 *   lane elsewhere, the closed lane follows it on the same straight, 20 m later, ending 30 m
 *   before the corner.
 */
const laneSpans = (seed: string, segments: Segment[]): LaneSpan[] => {
  const rng = makeRng(`lanes:${seed}`);
  const M = S_PER_M;
  const spans: LaneSpan[] = [];
  const straights = segments
    .filter((g): g is Straight => g.kind === 'straight')
    .sort((a, b) => b.len - a.len || a.start - b.start);
  const lane = rng.int(2) === 0 ? 0 : LANES - 1;
  const narrowLen = (15 + rng.int(21)) * M;
  const extraLen = (25 + rng.int(21)) * M;
  const longest = straights[0];
  let narrowDone = false;
  for (const g of straights.slice(1)) {
    const from = g.start + 10 * M;
    const end = g.start + g.len - 25 * M;
    if (end - from < 12 * M) continue;
    spans.push({
      kind: 'narrow',
      lane,
      from,
      to: from + Math.min(end - from, narrowLen),
    });
    narrowDone = true;
    break;
  }
  if (longest) {
    const from = longest.start + (longest.start === 0 ? 30 : 35) * M;
    const end = longest.start + longest.len - 45 * M;
    if (narrowDone) {
      if (end - from >= 20 * M)
        spans.push({
          kind: 'extra',
          lane: EXTRA_LANE,
          from,
          to: from + Math.min(end - from, extraLen),
        });
    } else {
      // Both on the longest straight: the extra lane, a gap, then the closed lane.
      const room = longest.start + longest.len - 30 * M - from;
      const eLen = Math.min(extraLen, room - 20 * M - 12 * M);
      if (eLen >= 20 * M) {
        const nFrom = from + eLen + 20 * M;
        const nEnd = longest.start + longest.len - 30 * M;
        spans.push({ kind: 'extra', lane: EXTRA_LANE, from, to: from + eLen });
        spans.push({
          kind: 'narrow',
          lane,
          from: nFrom,
          to: nFrom + Math.min(nEnd - nFrom, narrowLen),
        });
      } else if (end - from >= 20 * M)
        spans.push({
          kind: 'extra',
          lane: EXTRA_LANE,
          from,
          to: from + Math.min(end - from, extraLen),
        });
    }
  }
  return spans.sort((a, b) => a.from - b.from);
};

/** Can a car be in `lane` at race position s? */
export const laneOpen = (track: Track, s: number, lane: number): boolean => {
  if (lane < 0 || lane >= MAX_LANES) return false;
  const p = lapPos(track, s);
  if (lane === EXTRA_LANE)
    return track.spans.some(
      (sp) => sp.kind === 'extra' && p >= sp.from && p < sp.to
    );
  return !track.spans.some(
    (sp) =>
      sp.kind === 'narrow' && sp.lane === lane && p >= sp.from && p < sp.to
  );
};

/**
 * Where `lane` closes next, within `look` after race position s (s itself if it's closed now), or
 * -1 if it stays open that far.
 */
export const closesAhead = (
  track: Track,
  s: number,
  lane: number,
  look: number
): number => {
  if (!laneOpen(track, s, lane)) return s;
  const lapStart = s - lapPos(track, s);
  let best = -1;
  for (const sp of track.spans) {
    const edge =
      sp.kind === 'extra'
        ? lane === EXTRA_LANE
          ? sp.to
          : -1
        : sp.lane === lane
          ? sp.from
          : -1;
    if (edge < 0) continue;
    for (let lap = 0; lap < 2; lap++) {
      const at = lapStart + lap * track.lapLen + edge;
      if (at > s && at <= s + look && (best < 0 || at < best)) best = at;
    }
  }
  return best;
};

/** The lane a car in a closing lane merges into: toward the middle of the road, if it's open. */
export const mergeLane = (track: Track, s: number, lane: number): number => {
  const toward = lane * 2 < LANES - 1 ? lane + 1 : lane - 1;
  if (laneOpen(track, s, toward)) return toward;
  const other = lane * 2 < LANES - 1 ? lane - 1 : lane + 1;
  return laneOpen(track, s, other) ? other : toward;
};

/** Lap coordinate of a race position. */
export const lapPos = (track: Track, s: number): number =>
  ((s % track.lapLen) + track.lapLen) % track.lapLen;

export const segmentIndexAt = (track: Track, s: number): number => {
  const p = lapPos(track, s);
  const segs = track.segments;
  for (let i = segs.length - 1; i >= 0; i--) {
    const g = segs[i];
    if (g && p >= g.start) return i;
  }
  return 0;
};

export const segmentAt = (track: Track, s: number): Segment => {
  const g = track.segments[segmentIndexAt(track, s)];
  if (!g) throw new Error('empty track');
  return g;
};

/** Race position where the next corner (after s) begins, and the corner. */
export const nextCorner = (
  track: Track,
  s: number
): { at: number; corner: Corner; index: number } => {
  const lapStart = s - lapPos(track, s);
  const segs = track.segments;
  for (let lap = 0; lap < 2; lap++) {
    for (let i = 0; i < segs.length; i++) {
      const g = segs[i];
      if (g && g.kind === 'corner') {
        const at = lapStart + lap * track.lapLen + g.start;
        if (at + g.len > s)
          return {
            at,
            corner: g,
            index:
              Math.floor(at / track.lapLen) * cornersPerLap(track) +
              cornerOrdinal(track, i),
          };
      }
    }
  }
  throw new Error('track has no corners');
};

/** 0-based position of segment i among the lap's corners. */
export const cornerOrdinal = (track: Track, segIndex: number): number =>
  track.segments.slice(0, segIndex).filter((g) => g.kind === 'corner').length;

export const corners = (track: Track): Corner[] =>
  track.segments.filter((g): g is Corner => g.kind === 'corner');

export const cornersPerLap = (track: Track): number => corners(track).length;
