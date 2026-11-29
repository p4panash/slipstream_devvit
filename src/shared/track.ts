import { LANE_WIDTH_M, LANES, LAPS, S_PER_M, S_PER_MM, VMAX } from './physics';
import { makeRng } from './rng';

export type CornerKind = 'gentle' | 'medium' | 'hairpin' | 'esse';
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
  /** Safe speed of each lane, mm/s (above it × SLIDE_TOLERANCE you slide). */
  safe: number[];
  /**
   * The speed to brake to and hold in each lane: the safe speed, or for the first half of an
   * S-bend the slower of the two halves in that lane (so one brake covers the whole S).
   */
  hold: number[];
  /** Centre radius in metres and turn in degrees (for drawing). */
  radiusM: number;
  degrees: number;
  name: string;
};

export type Segment = Straight | Corner;

export type HazardKind = 'oil' | 'cone';
export type Hazard = {
  kind: HazardKind;
  lane: number;
  at: number;
  len: number;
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
};

type CornerSpec = { radiusM: number; degrees: number };
export const CORNER_SPECS: Record<CornerKind, CornerSpec> = {
  gentle: { radiusM: 70, degrees: 45 },
  medium: { radiusM: 38, degrees: 90 },
  hairpin: { radiusM: 17, degrees: 180 },
  /** One half of an S-bend: two of these in opposite directions, back to back. */
  esse: { radiusM: 30, degrees: 60 },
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
  name: string
): Corner => {
  const { radiusM, degrees } = CORNER_SPECS[type];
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
    hold: radii.map((r) => safeSpeed(r)),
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

/**
 * A daily circuit from a seed. Each lap has three features in a seeded order between straights:
 * a hairpin, an S-bend (two bends in opposite directions back to back) and either a medium or a
 * gentle bend. Two hazards per lap. The start/finish straight comes first.
 */
export const makeTrack = (seed: string): Track => {
  const rng = makeRng(`track:${seed}`);
  type Feature = 'hairpin' | 'esses' | 'medium' | 'gentle';
  const features: Feature[] = [
    'hairpin',
    'esses',
    rng.int(2) === 0 ? 'medium' : 'gentle',
  ];
  for (let i = features.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    const a = features[i];
    const b = features[j];
    if (a && b) {
      features[i] = b;
      features[j] = a;
    }
  }
  const names = [...BEND_NAMES];
  const segments: Segment[] = [];
  let s = 0;
  const straight = (lenM: number, name: string): void => {
    segments.push({ kind: 'straight', start: s, len: lenM * S_PER_M, name });
    s += lenM * S_PER_M;
  };
  const corner = (kind: CornerKind, dir: Dir, name: string): void => {
    const c = makeCorner(kind, dir, s, name);
    segments.push(c);
    s += c.len;
  };
  const straightLens = [95 + rng.int(30), 45 + rng.int(40), 45 + rng.int(40)];
  features.forEach((f, i) => {
    straight(
      straightLens[i] ?? 70,
      i === 0
        ? 'the start straight'
        : (STRAIGHT_NAMES[rng.int(STRAIGHT_NAMES.length)] ?? 'the straight')
    );
    const dir: Dir = rng.int(2) === 0 ? 'L' : 'R';
    const bend = names.splice(rng.int(names.length), 1)[0] ?? 'Birch';
    if (f === 'esses') {
      const other: Dir = dir === 'L' ? 'R' : 'L';
      corner('esse', dir, `${bend} esses`);
      const first = segments[segments.length - 1];
      straight(10, `the ${bend} esses`);
      corner('esse', other, `${bend} esses`);
      const second = segments[segments.length - 1];
      if (first?.kind === 'corner' && second?.kind === 'corner')
        first.hold = first.safe.map((v, l) => Math.min(v, second.safe[l] ?? v));
    } else corner(f, dir, f === 'hairpin' ? `${bend} hairpin` : `${bend} bend`);
  });
  // A short run back to the line.
  straight(25 + rng.int(20), 'the run to the line');
  const lapLen = s;

  // Two hazards per lap, on the longer straights, at least 30 m from either end.
  const hazards: Hazard[] = [];
  const straights = segments.filter(
    (g): g is Straight => g.kind === 'straight' && g.len >= 70 * S_PER_M
  );
  for (let i = 0; i < 2 && straights.length > 0; i++) {
    const st = straights[(i + rng.int(straights.length)) % straights.length];
    if (!st) continue;
    const room = st.len - 60 * S_PER_M;
    const at =
      st.start + 30 * S_PER_M + Math.floor((room / 1000) * rng.int(1000));
    const kind: HazardKind = rng.int(2) === 0 ? 'oil' : 'cone';
    const lane = rng.int(LANES);
    if (hazards.some((h) => Math.abs(h.at - at) < 25 * S_PER_M)) continue;
    hazards.push({ kind, lane, at, len: (kind === 'oil' ? 6 : 1) * S_PER_M });
  }
  hazards.sort((a, b) => a.at - b.at);

  // One crate row per lap, in 2 of the 4 lanes, on a long straight and clear of the hazards.
  // Its own random stream, so adding crates left the circuits and hazards unchanged.
  const crng = makeRng(`crates:${seed}`);
  const crates: Crate[] = [];
  const longest = [...straights].sort((a, b) => b.len - a.len);
  for (const st of longest) {
    const room = st.len - 50 * S_PER_M;
    if (room <= 0) continue;
    const at =
      st.start + 20 * S_PER_M + Math.floor((room / 1000) * crng.int(1000));
    if (hazards.some((h) => Math.abs(h.at - at) < 20 * S_PER_M)) continue;
    const a = crng.int(LANES);
    const b = (a + 1 + crng.int(LANES - 1)) % LANES;
    crates.push({ at, lanes: [a, b].sort((x, y) => x - y) });
    break;
  }
  return { seed, segments, lapLen, raceLen: lapLen * LAPS, hazards, crates };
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
