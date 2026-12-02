import type { Difficulty, SceneId } from './day';
import { dayOf } from './day';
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

export type CornerKind =
  | 'gentle'
  | 'medium'
  | 'hairpin'
  | 'esse'
  | 'carousel'
  | 'chicane'
  | 'double'
  | 'sweeper'
  | 'kink';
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
  /** One flick of a chicane: two of these in opposite directions, almost touching. Slow. */
  chicane: { radiusM: 12, degrees: 60, line: 350 },
  /** One half of a double apex: two of these the same way with a short straight between. */
  double: { radiusM: 24, degrees: 90, line: 300 },
  /** A long fast bend: the inside needs a lift, the outside is nearly flat. */
  sweeper: { radiusM: 55, degrees: 90, line: 150 },
  /** A flick on a straight (one of a pair, opposite ways). */
  kink: { radiusM: 40, degrees: 30, line: 200 },
};

/** Corners in pairs that lead straight into each other: no exit gain on the first half. */
export const linked = (k: CornerKind): boolean =>
  k === 'esse' || k === 'chicane' || k === 'kink';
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

/** The place (re-exported from `day.ts`, where a day's settings come from its seed). */
export type { SceneId } from './day';
export { SCENES, sceneOf } from './day';

/** Corner and straight names per scene (each list the same length, so the circuit is the same). */
type Names = { bends: readonly string[]; straights: readonly string[] };
const NAMES: Record<SceneId, Names> = {
  alpine: {
    bends: [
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
    ],
    straights: [
      'the back straight',
      'the lake straight',
      'the forest run',
      'the long drag',
    ],
  },
  coast: {
    bends: [
      'Palm',
      'Coral',
      'Lagoon',
      'Reef',
      'Pelican',
      'Driftwood',
      'Lighthouse',
      'Harbour',
      'Shell',
      'Dune',
    ],
    straights: [
      'the beach straight',
      'the boardwalk',
      'the palm run',
      'the long drag',
    ],
  },
  city: {
    bends: [
      'Station',
      'Market',
      'Fountain',
      'Tower',
      'Gallery',
      'Clock',
      'Bridge',
      'Opera',
      'Arcade',
      'Garden',
    ],
    straights: [
      'the avenue',
      'the harbour front',
      'the boulevard',
      'the long drag',
    ],
  },
};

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

const LAP_MIN_M = 380;
const LAP_MAX_M = 650;

/** A piece of a layout: a straight or a corner; a free length or radius is solved to close the loop. */
type Part =
  | { k: 'line'; len: number | Free; name: string }
  | { k: 'arc'; kind: CornerKind; dir: Dir; r: number | Free; name: string };
type Free = { min: number; max: number };

const isFree = (v: number | Free): v is Free => typeof v !== 'number';
const steps = (kind: CornerKind): number =>
  Math.round(CORNER_SPECS[kind].degrees / 30);

/** The layout's pieces with its free values (in order) filled in. */
const toPieces = (parts: Part[], vals: readonly number[]): Piece[] => {
  let i = 0;
  return parts.map((p): Piece => {
    if (p.k === 'line') {
      const len = isFree(p.len) ? (vals[i++] ?? 0) : p.len;
      return { k: 'line', len };
    }
    const r = isFree(p.r) ? (vals[i++] ?? 0) : p.r;
    return { k: 'arc', r, steps: steps(p.kind), sg: p.dir === 'R' ? 1 : -1 };
  });
};

/**
 * Close the loop: where a lap ends is linear in every straight's length and every corner's radius,
 * so with exactly two of them free, three walks and a 2×2 solve close it (+ − × ÷ only, and the
 * √3 of the 30° steps: the same on every machine). Returns the free values, or null if they fall
 * outside their bounds.
 */
const solve = (parts: Part[]): number[] | null => {
  const frees: Free[] = parts.flatMap((p) =>
    p.k === 'line' ? (isFree(p.len) ? [p.len] : []) : isFree(p.r) ? [p.r] : []
  );
  if (frees.length !== 2) return null;
  const end = (a: number, b: number): Pt => {
    const pts = walk(toPieces(parts, [a, b]));
    return pts[pts.length - 1] ?? { x: 0, y: 0, m: 0 };
  };
  const e0 = end(0, 0);
  const e1 = end(1, 0);
  const e2 = end(0, 1);
  const ux = e1.x - e0.x;
  const uy = e1.y - e0.y;
  const wx = e2.x - e0.x;
  const wy = e2.y - e0.y;
  const det = ux * wy - uy * wx;
  if (Math.abs(det) < 1e-9) return null;
  const a = (-e0.x * wy + e0.y * wx) / det;
  const b = (-ux * e0.y + uy * e0.x) / det;
  const [fa, fb] = frees;
  if (!fa || !fb || a < fa.min || a > fa.max || b < fb.min || b > fb.max)
    return null;
  return [a, b];
};

type Rng = ReturnType<typeof makeRng>;
const flip = (d: Dir): Dir => (d === 'R' ? 'L' : 'R');

/**
 * The back straight's middle: pieces that end on the heading they started with, so they step the
 * road sideways (first turning `d`). The S-bend; a chicane; a chain of four esses; a pair of kinks.
 */
type Middle = 'esses' | 'chicane' | 'chain' | 'kinks';
const middle = (m: Middle, d: Dir, midM: number, name: string): Part[] => {
  const arc = (kind: CornerKind, dir: Dir): Part => ({
    k: 'arc',
    kind,
    dir,
    r: CORNER_SPECS[kind].radiusM,
    name,
  });
  const line = (len: number): Part => ({ k: 'line', len, name: `the ${name}` });
  switch (m) {
    case 'esses':
      return [arc('esse', d), line(midM), arc('esse', flip(d))];
    case 'chicane':
      return [arc('chicane', d), line(2 + (midM % 4)), arc('chicane', flip(d))];
    case 'chain':
      return [
        arc('esse', d),
        line(4 + (midM % 5)),
        arc('esse', flip(d)),
        line(4 + ((midM + 2) % 5)),
        arc('esse', d),
        line(4 + ((midM + 4) % 5)),
        arc('esse', flip(d)),
      ];
    case 'kinks':
      return [arc('kink', d), line(10 + midM), arc('kink', flip(d))];
  }
};

/** A 180° end: the hairpin, or a double apex (two 90° bends with a short straight between). */
const hairpinEnd = (
  double: boolean,
  dir: Dir,
  gapM: number,
  name: string
): Part[] =>
  double
    ? [
        { k: 'arc', kind: 'double', dir, r: CORNER_SPECS.double.radiusM, name },
        { k: 'line', len: gapM, name: `the ${name}` },
        { k: 'arc', kind: 'double', dir, r: CORNER_SPECS.double.radiusM, name },
      ]
    : [{ k: 'arc', kind: 'hairpin', dir, r: HAIRPIN_R, name }];

/**
 * The day's layout, from its own random stream (so a classic paperclip day keeps its circuit):
 * the paperclip (60%) or the rectangle (40%); the back straight's middle: the S-bend (40%), a
 * chicane, a chain of esses or a pair of kinks (20% each); the paperclip's tight end: the hairpin
 * (70%) or a double apex.
 */
type Layout = {
  shape: 'paperclip' | 'rectangle';
  mid: Middle;
  double: boolean;
  names: Names;
};
const layoutOf = (seed: string): Layout => {
  const l = makeRng(`layout:${seed}`);
  const day = dayOf(seed);
  const shape = l.int(100) < 60 ? 'paperclip' : 'rectangle';
  const m = l.int(100);
  // Easy: no chicane and no double apex. Hard: the tight ones more often, no kinks.
  const mid: Middle =
    day.difficulty === 'easy'
      ? m < 50
        ? 'esses'
        : m < 80
          ? 'kinks'
          : 'chain'
      : day.difficulty === 'hard'
        ? m < 30
          ? 'esses'
          : m < 65
            ? 'chicane'
            : 'chain'
        : m < 40
          ? 'esses'
          : m < 60
            ? 'chicane'
            : m < 80
              ? 'chain'
              : 'kinks';
  const d = l.int(100);
  const double =
    day.difficulty === 'easy'
      ? false
      : d < (day.difficulty === 'hard' ? 60 : 30);
  return { shape, mid, double, names: NAMES[day.scene] };
};

/**
 * A daily circuit from a seed: a closed loop, so every lap is the same road, on a grid of 30°
 * headings. Two layouts:
 * - the paperclip: the start straight, a 180° end at each side (the tight one, and a wider
 *   carousel), and the back straight with its middle (see `middle`), whose sideways step makes up
 *   the difference between the ends' widths;
 * - the rectangle: the start straight into a fast sweeper, a short side, a 90° corner, the back
 *   straight with its middle, then two 90° corners back onto the start straight.
 * Two values (the start straight's length and the carousel's radius, or the short side's length) are
 * solved so the loop closes exactly; it must never come near itself. The start/finish straight
 * comes first; the run to the line ends the lap.
 */
export const makeTrack = (seed: string): Track => {
  const rng = makeRng(`track:${seed}`);
  const lay = layoutOf(seed);
  // A layout that can't be built in 30 tries falls back to the classic paperclip.
  const plans: Layout[] = [
    lay,
    { shape: 'paperclip', mid: 'esses', double: false, names: lay.names },
  ];
  for (const plan of plans)
    for (let attempt = 0; attempt < 30; attempt++) {
      const r = attempt === 0 ? rng : makeRng(`track:${seed}:${attempt}`);
      const parts =
        plan.shape === 'paperclip' ? paperclip(r, plan) : rectangle(r, plan);
      if (!parts) continue;
      const vals = solve(parts);
      if (!vals) continue;
      const pts = walk(toPieces(parts, vals));
      const end = pts[pts.length - 1];
      if (!end || Math.hypot(end.x, end.y) > 1e-6) continue;
      // A lap of 380–650 m keeps a race near a minute; and the road never comes near itself.
      if (end.m < LAP_MIN_M || end.m > LAP_MAX_M || !selfClear(pts)) continue;
      return build(seed, parts, vals, rng);
    }
  throw new Error(`no closed circuit for ${seed}`);
};

/** The paperclip's parts (names drawn from `r` in the same order as ever). */
const paperclip = (r: Rng, lay: Layout): Part[] | null => {
  const turn: Dir = r.int(2) === 0 ? 'L' : 'R';
  const hairpinFirst = r.int(2) === 0;
  const midM = 10 + r.int(15);
  // A chicane is much shorter than an S-bend: a longer back straight keeps the start straight long.
  const back1 = 30 + r.int(30) + (lay.mid === 'chicane' ? 25 : 0);
  const back2 = 30 + r.int(30);
  const run = 28 + r.int(14);
  // The middle's first bend turns away from the inside of the loop when it must widen it.
  const essFirst: Dir = hairpinFirst ? flip(turn) : turn;
  const names = [...lay.names.bends];
  const bendName = (): string =>
    names.splice(r.int(names.length), 1)[0] ?? 'Birch';
  const tight = (): Part[] => {
    const n = bendName();
    return hairpinEnd(
      lay.double,
      turn,
      8 + (midM % 7),
      `${n} ${lay.double ? 'double apex' : 'hairpin'}`
    );
  };
  const carousel = (): Part[] => [
    {
      k: 'arc',
      kind: 'carousel',
      dir: turn,
      r: { min: 20, max: 75 },
      name: `${bendName()} carousel`,
    },
  ];
  const end0 = hairpinFirst ? tight() : carousel();
  const straightName = (): string =>
    lay.names.straights[r.int(lay.names.straights.length)] ??
    'the back straight';
  const b1 = straightName();
  const midName = `${bendName()} ${MIDDLE_NAMES[lay.mid]}`;
  const b2 = straightName();
  const end1 = hairpinFirst ? carousel() : tight();
  return [
    { k: 'line', len: { min: 70, max: 190 }, name: 'the start straight' },
    ...end0,
    { k: 'line', len: back1, name: b1 },
    ...middle(lay.mid, essFirst, midM, midName),
    { k: 'line', len: back2, name: b2 },
    ...end1,
    { k: 'line', len: run, name: 'the run to the line' },
  ];
};

/**
 * The rectangle's parts: the start straight into a fast sweeper, a short side, a 90° corner, the
 * back straight with its middle, then two 90° corners with the other side between them (solved).
 */
const rectangle = (r: Rng, lay: Layout): Part[] | null => {
  const turn: Dir = r.int(2) === 0 ? 'L' : 'R';
  const midM = 10 + r.int(15);
  const side = 30 + r.int(30);
  const back1 = 30 + r.int(30);
  const back2 = 30 + r.int(30);
  const run = 28 + r.int(14);
  const names = [...lay.names.bends];
  const bendName = (): string =>
    names.splice(r.int(names.length), 1)[0] ?? 'Birch';
  const ninety = (name: string): Part => ({
    k: 'arc',
    kind: 'medium',
    dir: turn,
    r: CORNER_SPECS.medium.radiusM,
    name,
  });
  const sweep = `${bendName()} sweeper`;
  const c1 = `${bendName()} corner`;
  const midName = `${bendName()} ${MIDDLE_NAMES[lay.mid]}`;
  const c2 = `${bendName()} corner`;
  const c3 = `${bendName()} corner`;
  return [
    { k: 'line', len: { min: 60, max: 190 }, name: 'the start straight' },
    {
      k: 'arc',
      kind: 'sweeper',
      dir: turn,
      r: CORNER_SPECS.sweeper.radiusM,
      name: sweep,
    },
    { k: 'line', len: side, name: `the ${sweep}` },
    ninety(c1),
    { k: 'line', len: back1, name: 'the back straight' },
    ...middle(lay.mid, r.int(2) === 0 ? turn : flip(turn), midM, midName),
    { k: 'line', len: back2, name: 'the long drag' },
    ninety(c2),
    { k: 'line', len: { min: 15, max: 150 }, name: 'the short side' },
    ninety(c3),
    { k: 'line', len: run, name: 'the run to the line' },
  ];
};

const MIDDLE_NAMES: Record<Middle, string> = {
  esses: 'esses',
  chicane: 'chicane',
  chain: 'esses',
  kinks: 'kink',
};

/** The lap's segments from the solved layout: lengths in whole millimetres. */
const build = (
  seed: string,
  parts: Part[],
  vals: number[],
  rng: Rng
): Track => {
  const segments: Segment[] = [];
  let s = 0;
  let i = 0;
  for (const p of parts) {
    if (p.k === 'line') {
      const lenM = isFree(p.len) ? (vals[i++] ?? 0) : p.len;
      const len = Math.round(lenM * 1000) * S_PER_MM;
      segments.push({ kind: 'straight', start: s, len, name: p.name });
      s += len;
    } else {
      const rM = isFree(p.r) ? (vals[i++] ?? 0) : p.r;
      const c = makeCorner(
        p.kind,
        p.dir,
        s,
        p.name,
        rM === CORNER_SPECS[p.kind].radiusM ? undefined : rM
      );
      segments.push(c);
      s += c.len;
    }
  }
  return finishTrack(seed, segments, s, rng);
};

const HAZARDS_PER_LAP: Record<Difficulty, number> = {
  easy: 1,
  medium: 2,
  hard: 3,
};

const finishTrack = (
  seed: string,
  segments: Segment[],
  lapLen: number,
  rng: Rng
): Track => {
  const spans = laneSpans(seed, segments);
  const want = HAZARDS_PER_LAP[dayOf(seed).difficulty];
  // Two hazards per lap (one on an Easy day, three on a Hard one if there's room: the third goes
  // after the crate row, clear of it, and only 15 m from the others), on straights with room: 15 m in (30 m after the line), 20 m before the
  // braking zone. A hazard in the first HAZARD_FROM_LINE after the line appears from lap 2 (see
  // `hazardOn`), once the field has spread out.
  const hazards: Hazard[] = [];
  const lo = (g: Straight): number =>
    g.start + (g.start === 0 ? 30 : 15) * S_PER_M;
  const hi = (g: Straight): number => g.start + g.len - 20 * S_PER_M;
  const straights = segments.filter(
    (g): g is Straight => g.kind === 'straight' && hi(g) - lo(g) >= 10 * S_PER_M
  );
  const place = (
    target: number,
    avoid: number[],
    tries: number,
    gapM: number
  ): void => {
    for (
      let i = 0;
      hazards.length < target && i < tries && straights.length > 0;
      i++
    ) {
      const st = straights[(i + rng.int(straights.length)) % straights.length];
      if (!st) continue;
      const room = hi(st) - lo(st);
      const at = lo(st) + Math.floor((room / 1000) * rng.int(1000));
      const kind: HazardKind = rng.int(2) === 0 ? 'oil' : 'cone';
      const lane = rng.int(LANES);
      if (hazards.some((h) => Math.abs(h.at - at) < gapM * S_PER_M)) continue;
      if (avoid.some((c) => Math.abs(c - at) < 20 * S_PER_M)) continue;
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
  };
  place(Math.min(want, 2), [], 8, 25);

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
  if (want > 2)
    place(
      want,
      crates.map((c) => c.at),
      24,
      15
    );
  hazards.sort((a, b) => a.at - b.at);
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
