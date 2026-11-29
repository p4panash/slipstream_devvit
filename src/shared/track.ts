import { LANE_WIDTH_M, LANES, LAPS, S_PER_M, S_PER_MM, VMAX } from './physics';
import { makeRng } from './rng';

export type CornerKind = 'gentle' | 'medium' | 'hairpin';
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
  /** Real length of each lane in S units (inside is shorter). */
  laneLen: [number, number, number];
  /** Safe speed of each lane, mm/s. */
  safe: [number, number, number];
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

export type Track = {
  seed: string;
  segments: Segment[];
  lapLen: number;
  raceLen: number;
  hazards: Hazard[];
};

type CornerSpec = { radiusM: number; degrees: number };
export const CORNER_SPECS: Record<CornerKind, CornerSpec> = {
  gentle: { radiusM: 70, degrees: 45 },
  medium: { radiusM: 38, degrees: 90 },
  hairpin: { radiusM: 15, degrees: 180 },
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

/** Lane radius: for a right turn lane 2 (right) is inside. */
export const laneRadius = (radiusM: number, dir: Dir, lane: number): number =>
  radiusM - (lane - 1) * LANE_WIDTH_M * (dir === 'R' ? 1 : -1);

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
  const lanes = [0, 1, 2].map((k) => laneRadius(radiusM, dir, k));
  const r0 = lanes[0] ?? radiusM;
  const r1 = lanes[1] ?? radiusM;
  const r2 = lanes[2] ?? radiusM;
  return {
    kind: 'corner',
    type,
    dir,
    start,
    len: arcLen(radiusM, degrees),
    laneLen: [arcLen(r0, degrees), arcLen(r1, degrees), arcLen(r2, degrees)],
    safe: [safeSpeed(r0), safeSpeed(r1), safeSpeed(r2)],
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
 * A daily circuit from a seed: three corners per lap (one hairpin, one medium, one gentle in a
 * seeded order) between straights, and two hazards per lap. The start/finish straight comes first.
 */
export const makeTrack = (seed: string): Track => {
  const rng = makeRng(`track:${seed}`);
  const kinds: CornerKind[] = ['hairpin', 'medium', 'gentle'];
  for (let i = kinds.length - 1; i > 0; i--) {
    const j = rng.int(i + 1);
    const a = kinds[i];
    const b = kinds[j];
    if (a && b) {
      kinds[i] = b;
      kinds[j] = a;
    }
  }
  const names = [...BEND_NAMES];
  const segments: Segment[] = [];
  let s = 0;
  const straightLens = [105 + rng.int(40), 60 + rng.int(60), 60 + rng.int(60)];
  kinds.forEach((kind, i) => {
    const lenM = straightLens[i] ?? 80;
    const sname =
      i === 0
        ? 'the start straight'
        : (STRAIGHT_NAMES[rng.int(STRAIGHT_NAMES.length)] ?? 'the straight');
    segments.push({
      kind: 'straight',
      start: s,
      len: lenM * S_PER_M,
      name: sname,
    });
    s += lenM * S_PER_M;
    const dir: Dir = rng.int(2) === 0 ? 'L' : 'R';
    const bend = names.splice(rng.int(names.length), 1)[0] ?? 'Birch';
    const label = kind === 'hairpin' ? `${bend} hairpin` : `${bend} bend`;
    const c = makeCorner(kind, dir, s, label);
    segments.push(c);
    s += c.len;
  });
  // A short run back to the line.
  const tail = 35 + rng.int(25);
  segments.push({
    kind: 'straight',
    start: s,
    len: tail * S_PER_M,
    name: 'the run to the line',
  });
  s += tail * S_PER_M;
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
  return { seed, segments, lapLen, raceLen: lapLen * LAPS, hazards };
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
            index: Math.floor(at / track.lapLen) * 3 + cornerOrdinal(track, i),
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
