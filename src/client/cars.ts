import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * The cars: low-poly shapes after a few iconic body styles, each built from side profiles
 * (outlines with rounded corners) extruded across the car. Front toward −z, origin at the middle
 * of the car on the road, metres.
 */
export type CarModelId =
  'coupe' | 'muscle' | 'dome' | 'bug' | 'hatch' | 'wedge';

export const CAR_MODELS: readonly CarModelId[] = [
  'coupe',
  'muscle',
  'dome',
  'bug',
  'hatch',
  'wedge',
];

export const CAR_NAMES: Record<CarModelId, string> = {
  coupe: 'Coupé',
  muscle: 'Muscle',
  dome: 'Dome',
  bug: 'Bug',
  hatch: 'Hatch',
  wedge: 'Wedge',
};

export const isCarModel = (s: string | null): s is CarModelId =>
  CAR_MODELS.some((m) => m === s);

/** A point of a side profile: along the car (+ is the front), height, and a corner radius. */
type Pt = [number, number, number?];

/** A lamp on the car's front or back face: its height, half the spacing, and its size. */
type Lamp = { u: number; v: number; x: number; w: number; h: number };

type Spec = {
  width: number;
  /** The lower body's side profile, closed. */
  body: Pt[];
  /** The greenhouse (glass) side profile, closed through the body. */
  glass: Pt[];
  /** Greenhouse width as a share of the body's. */
  glassW: number;
  wheelR: number;
  /** Axle positions along the car (rear, front). */
  axles: [number, number];
  tail: Lamp;
  head: Lamp;
  /** Body-coloured pillars splitting the side windows: along the car, bottom, top. */
  pillars?: [number, number, number][];
  /** Plan view: how round the nose and tail are (corner radius, m). */
  planR: number;
  /** Cross-section roundness: 2 is an ellipse, higher is squarer. */
  section: number;
  /** How much the sides lean in toward the top (share of the half-width). */
  tumble: number;
  /** The roof in a contrasting colour. */
  contrastRoof?: boolean;
  /** Body-coloured extras (scoop, wing, fenders…). */
  extras?: (add: (g: THREE.BufferGeometry) => void) => void;
  /** Dark trim (grilles, vents). */
  trim?: (add: (g: THREE.BufferGeometry) => void) => void;
};

/** The outline with each corner rounded by its radius (a few straight segments per corner). */
const rounded = (pts: Pt[]): THREE.Vector2[] => {
  const out: THREE.Vector2[] = [];
  const n = pts.length;
  pts.forEach(([u, v, r = 0], i) => {
    const p = new THREE.Vector2(u, v);
    const a = pts[(i + n - 1) % n];
    const b = pts[(i + 1) % n];
    if (r <= 0 || !a || !b) {
      out.push(p);
      return;
    }
    const pa = new THREE.Vector2(a[0], a[1]).sub(p);
    const pb = new THREE.Vector2(b[0], b[1]).sub(p);
    const d = Math.min(r, pa.length() / 2, pb.length() / 2);
    const s = p.clone().add(pa.normalize().multiplyScalar(d));
    const e = p.clone().add(pb.normalize().multiplyScalar(d));
    const steps = r > 0.25 ? 5 : 3;
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      // Quadratic Bézier s → p → e.
      out.push(
        new THREE.Vector2(
          (1 - t) * (1 - t) * s.x + 2 * (1 - t) * t * p.x + t * t * e.x,
          (1 - t) * (1 - t) * s.y + 2 * (1 - t) * t * p.y + t * t * e.y
        )
      );
    }
  });
  return out;
};

/** Lowest and highest point of a closed outline at position u along the car, or null. */
const spanAt = (o: THREE.Vector2[], u: number): [number, number] | null => {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < o.length; i++) {
    const a = o[i];
    const b = o[(i + 1) % o.length];
    if (!a || !b || (a.x - u) * (b.x - u) > 0 || a.x === b.x) continue;
    const v = a.y + ((b.y - a.y) * (u - a.x)) / (b.x - a.x);
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  return hi > lo ? [lo, hi] : null;
};

/** The furthest point of a closed outline at height v, toward the front (+1) or the back (−1). */
const endAt = (o: THREE.Vector2[], v: number, dir: 1 | -1): number => {
  let best = dir > 0 ? -Infinity : Infinity;
  for (let i = 0; i < o.length; i++) {
    const a = o[i];
    const b = o[(i + 1) % o.length];
    if (!a || !b || (a.y - v) * (b.y - v) > 0 || a.y === b.y) continue;
    const u = a.x + ((b.x - a.x) * (v - a.y)) / (b.y - a.y);
    best = dir > 0 ? Math.max(best, u) : Math.min(best, u);
  }
  return Number.isFinite(best) ? best : 0;
};

const RING = 18;
const STATIONS = 64;

/**
 * A body lofted along the car: at each station the side outline gives the bottom and top, and
 * the cross-section is a rounded shape (a superellipse of roundness `section`) `halfW(u)` wide whose
 * sides lean in toward the top by `tumble`. Arches in the outline lift the bottom over the wheels.
 * The ends are closed. Smooth normals.
 */
type LoftOpts = {
  /** An outline whose bottom (wheel arches) flattens the underside. */
  cut?: THREE.Vector2[];
  /** The highest the surface may reach at u (lower points are pressed down to it). */
  capAt?: (u: number) => number;
  /** Grow outward by this much (a skin over another loft). */
  grow?: number;
};

const loft = (
  pts: Pt[],
  halfW: (u: number, u0: number, u1: number) => number,
  section: number,
  tumble: number,
  x = 0,
  opts: LoftOpts = {}
): THREE.BufferGeometry => {
  const o = rounded(pts);
  const grow = opts.grow ?? 0;
  const u0 = Math.min(...o.map((p) => p.x));
  const u1 = Math.max(...o.map((p) => p.x));
  const pos: number[] = [];
  const idx: number[] = [];
  const e = 2 / section;
  const rings: number[] = [];
  for (let i = 0; i <= STATIONS; i++) {
    // Denser toward the ends, where the shape turns fastest.
    const t = (1 - Math.cos((Math.PI * i) / STATIONS)) / 2;
    const u = u0 + 0.004 + (u1 - u0 - 0.008) * t;
    const span = spanAt(o, u);
    if (!span) continue;
    const [y0, y1] = span;
    const mid = (y0 + y1) / 2;
    const hh = (y1 - y0) / 2 + grow;
    const w = halfW(u, u0, u1) + grow;
    // Over a wheel the body keeps at least a thin skin (a low nose over the front wheels).
    const floor = opts.cut
      ? Math.min(spanAt(opts.cut, u)?.[0] ?? y0, y1 - 0.12)
      : -Infinity;
    const cap = opts.capAt ? opts.capAt(u) : Infinity;
    rings.push(pos.length / 3);
    for (let k = 0; k < RING; k++) {
      const th = -Math.PI / 2 + (2 * Math.PI * k) / RING;
      const c = Math.cos(th);
      const sn = Math.sin(th);
      /** The section's half-width at height y (on this point's side). */
      const widthAt = (y: number): number => {
        const t = Math.min(1, Math.abs(y - mid) / Math.max(0.01, hh));
        const ss = t ** (1 / e);
        const cc = Math.sqrt(Math.max(0, 1 - ss * ss));
        const up = y > mid ? t : 0;
        const down = y < mid ? t : 0;
        return w * cc ** e * (1 - tumble * up * up) * (1 - 0.05 * down);
      };
      const yy = mid + hh * Math.sign(sn) * Math.abs(sn) ** e;
      // Pressed up over an arch or down under a cap, a point takes the width there.
      const yc = Math.max(y0 - grow, Math.max(floor, Math.min(cap, yy)));
      const xx = Math.sign(c) * widthAt(yc);
      pos.push(x + xx, yc, -u);
    }
  }
  for (let r = 0; r + 1 < rings.length; r++) {
    const a = rings[r] ?? 0;
    const b = rings[r + 1] ?? 0;
    for (let k = 0; k < RING; k++) {
      const k1 = (k + 1) % RING;
      idx.push(a + k, b + k, a + k1, b + k, b + k1, a + k1);
    }
  }
  // Close both ends with a fan around their middle.
  const cap = (ring: number, flip: boolean): void => {
    let cx = 0;
    let cy = 0;
    let cz = 0;
    for (let k = 0; k < RING; k++) {
      cx += pos[(ring + k) * 3] ?? 0;
      cy += pos[(ring + k) * 3 + 1] ?? 0;
      cz += pos[(ring + k) * 3 + 2] ?? 0;
    }
    const c = pos.length / 3;
    pos.push(cx / RING, cy / RING, cz / RING);
    for (let k = 0; k < RING; k++) {
      const k1 = (k + 1) % RING;
      if (flip) idx.push(c, ring + k, ring + k1);
      else idx.push(c, ring + k1, ring + k);
    }
  };
  const first = rings[0];
  const last = rings[rings.length - 1];
  if (first !== undefined) cap(first, true);
  if (last !== undefined) cap(last, false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
};

/** Plan view: full width in the middle, rounded off over `r` at the nose and tail, to `end` of it. */
const planned =
  (half: number, r: number, end: number) =>
  (u: number, u0: number, u1: number): number => {
    const mid = (u0 + u1) / 2;
    const d = Math.max(0, Math.abs(u - mid) - ((u1 - u0) / 2 - r));
    const k = Math.min(1, d / Math.max(0.01, r));
    return half * (end + (1 - end) * Math.sqrt(1 - k * k));
  };

const box = (
  w: number,
  h: number,
  l: number,
  x: number,
  y: number,
  u: number
): THREE.BufferGeometry => {
  const g = new THREE.BoxGeometry(w, h, l);
  g.translate(x, y, -u);
  return g;
};

/**
 * The body outline with a wheel arch cut around each axle: the outline's last point is the front
 * bottom and its first the rear bottom, so the arches go in between, front to rear.
 */
const withArches = (s: Spec): Pt[] => {
  const base = Math.min(...s.body.map(([, v]) => v));
  const r = s.wheelR;
  const half = r + 0.13;
  const top = 2 * r + 0.1;
  const arches: Pt[] = [];
  for (const u of [...s.axles].sort((a, b) => b - a))
    arches.push(
      [u + half, base, 0.04],
      [u + half - 0.02, top - 0.2, 0.18],
      [u, top, 0.3],
      [u - half + 0.02, top - 0.2, 0.18],
      [u - half, base, 0.04]
    );
  return [...s.body, ...arches];
};

const SPECS: Record<CarModelId, Spec> = {
  // A three-box coupé: trunk, notch, a long low glasshouse.
  coupe: {
    width: 1.8,
    planR: 0.55,
    section: 3.2,
    tumble: 0.14,
    body: [
      [-2.2, 0.24, 0.06],
      [-2.24, 0.5, 0.1],
      [-2.16, 0.84, 0.1],
      [-1.4, 0.92, 0.04],
      [0.7, 0.9, 0.04],
      [1.95, 0.74, 0.14],
      [2.22, 0.58, 0.12],
      [2.2, 0.26, 0.06],
    ],
    glass: [
      [-1.46, 0.86],
      [-0.8, 1.36, 0.14],
      [0.1, 1.39, 0.16],
      [0.82, 0.86],
    ],
    glassW: 0.84,
    wheelR: 0.33,
    axles: [-1.38, 1.36],
    pillars: [[-0.35, 0.86, 1.37]],
    tail: { u: -2.2, v: 0.74, x: 0.56, w: 0.44, h: 0.12 },
    head: { u: 2.17, v: 0.62, x: 0.56, w: 0.38, h: 0.1 },
    trim: (add) => add(box(1.0, 0.12, 0.06, 0, 0.36, 2.22)),
  },
  // A fastback muscle car: long hood with a scoop, short deck, ducktail.
  muscle: {
    width: 1.94,
    planR: 0.35,
    section: 4.0,
    tumble: 0.1,
    body: [
      [-2.3, 0.28, 0.05],
      [-2.33, 0.86, 0.04],
      [-2.22, 1.01, 0.03],
      [-2.02, 0.96, 0.04],
      [0.3, 0.96, 0.04],
      [2.05, 0.9, 0.08],
      [2.33, 0.84, 0.05],
      [2.34, 0.3, 0.06],
    ],
    glass: [
      [-2.06, 0.9],
      [-0.55, 1.33, 0.1],
      [0.12, 1.35, 0.1],
      [0.58, 0.9],
    ],
    glassW: 0.82,
    wheelR: 0.36,
    axles: [-1.45, 1.45],
    pillars: [[-0.72, 0.9, 1.27]],
    tail: { u: -2.33, v: 0.72, x: 0.55, w: 0.56, h: 0.13 },
    head: { u: 2.33, v: 0.7, x: 0.66, w: 0.26, h: 0.13 },
    extras: (add) => add(box(0.5, 0.1, 0.7, 0, 1.0, 1.05)),
    trim: (add) => add(box(1.0, 0.2, 0.06, 0, 0.62, 2.35)),
  },
  // A round sports coupé: arches front and back, a dome of a roof.
  dome: {
    width: 1.82,
    planR: 0.95,
    section: 2.4,
    tumble: 0.2,
    body: [
      [-1.98, 0.28, 0.15],
      [-2.05, 0.62, 0.3],
      [-1.55, 0.98, 0.4],
      [-1.1, 1.0, 0.05],
      [0.55, 0.98, 0.05],
      [1.65, 0.82, 0.45],
      [2.05, 0.52, 0.3],
      [2.0, 0.28, 0.12],
    ],
    glass: [
      [-1.62, 0.9],
      [-0.55, 1.36, 0.55],
      [0.25, 1.37, 0.45],
      [0.82, 0.9],
    ],
    glassW: 0.82,
    wheelR: 0.34,
    axles: [-1.3, 1.3],
    tail: { u: -1.98, v: 0.8, x: 0.6, w: 0.4, h: 0.1 },
    head: { u: 1.96, v: 0.66, x: 0.62, w: 0.36, h: 0.1 },
  },
  // A bug: domed cabin, rounded front and back, separate fenders, running boards.
  bug: {
    width: 1.5,
    planR: 0.9,
    section: 2.2,
    tumble: 0.18,
    body: [
      [-1.92, 0.34, 0.25],
      [-2.0, 0.7, 0.45],
      [-1.45, 1.02, 0.45],
      [-1.1, 1.04, 0.05],
      [0.7, 1.0, 0.05],
      [1.6, 0.86, 0.5],
      [1.98, 0.5, 0.35],
      [1.92, 0.32, 0.2],
    ],
    glass: [
      [-1.32, 0.96],
      [-0.45, 1.52, 0.6],
      [0.2, 1.52, 0.45],
      [0.8, 0.96],
    ],
    glassW: 0.84,
    wheelR: 0.34,
    axles: [-1.25, 1.25],
    tail: { u: -1.8, v: 0.74, x: 0.77, w: 0.14, h: 0.2 },
    head: { u: 1.78, v: 0.82, x: 0.74, w: 0.2, h: 0.2 },
    extras: (add) => {
      for (const uw of [-1.25, 1.25]) {
        const arch: Pt[] = [
          [uw - 0.64, 0.42, 0.1],
          [uw - 0.5, 0.8, 0.3],
          [uw, 0.94, 0.35],
          [uw + 0.5, 0.8, 0.3],
          [uw + 0.64, 0.42, 0.1],
        ];
        for (const sx of [-1, 1])
          add(loft(arch, () => 0.17, 2.2, 0.15, sx * 0.76));
      }
      for (const sx of [-1, 1]) add(box(0.2, 0.06, 1.2, sx * 0.82, 0.38, 0));
    },
  },
  // A small hatch: wheels at the corners, upright glass, a contrasting roof.
  hatch: {
    width: 1.72,
    planR: 0.4,
    section: 3.6,
    tumble: 0.1,
    body: [
      [-1.9, 0.28, 0.06],
      [-1.93, 0.92, 0.08],
      [-1.86, 0.98, 0.04],
      [0.85, 0.98, 0.04],
      [1.55, 0.9, 0.12],
      [1.92, 0.76, 0.12],
      [1.9, 0.28, 0.08],
    ],
    glass: [
      [-1.88, 0.94],
      [-1.8, 1.46, 0.06],
      [0.4, 1.48, 0.06],
      [0.92, 0.94],
    ],
    glassW: 0.86,
    wheelR: 0.31,
    axles: [-1.3, 1.28],
    pillars: [
      [-0.55, 0.94, 1.46],
      [-1.55, 0.94, 1.46],
    ],
    tail: { u: -1.92, v: 0.8, x: 0.68, w: 0.16, h: 0.26 },
    head: { u: 1.9, v: 0.72, x: 0.58, w: 0.26, h: 0.2 },
    contrastRoof: true,
    trim: (add) => add(box(0.8, 0.18, 0.06, 0, 0.5, 1.92)),
  },
  // A mid-engined wedge: knife-edge nose, low glass, a big wing.
  wedge: {
    width: 1.98,
    planR: 0.5,
    section: 3.6,
    tumble: 0.16,
    body: [
      [-2.18, 0.28, 0.04],
      [-2.22, 0.78, 0.04],
      [-1.65, 0.88, 0.04],
      [0.35, 0.86, 0.04],
      [2.22, 0.52, 0.06],
      [2.2, 0.26, 0.04],
    ],
    glass: [
      [-1.72, 0.82],
      [-0.95, 1.16, 0.1],
      [-0.25, 1.18, 0.1],
      [0.62, 0.8],
    ],
    glassW: 0.8,
    wheelR: 0.33,
    axles: [-1.38, 1.24],
    tail: { u: -2.21, v: 0.64, x: 0.6, w: 0.52, h: 0.1 },
    head: { u: 2.12, v: 0.5, x: 0.62, w: 0.32, h: 0.06 },
    extras: (add) => {
      add(box(1.9, 0.05, 0.38, 0, 1.18, -2.0));
      for (const sx of [-1, 1]) add(box(0.06, 0.32, 0.12, sx * 0.6, 1.0, -2.0));
    },
    trim: (add) => {
      for (const sx of [-1, 1])
        add(box(0.06, 0.22, 0.9, sx * 0.99, 0.62, -0.95));
    },
  },
};

export type CarGeos = {
  body: THREE.BufferGeometry;
  roof: THREE.BufferGeometry;
  glass: THREE.BufferGeometry;
  tail: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  trim: THREE.BufferGeometry | null;
  tyres: THREE.BufferGeometry;
  rims: THREE.BufferGeometry;
  /** The body and greenhouse as one shell (ghosts). */
  shell: THREE.BufferGeometry;
  contrastRoof: boolean;
  /** Rear axle position along the car (+ is forward), and the track width (for smoke and skids). */
  rearU: number;
  track: number;
};

const merge = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => {
  const flat = parts.map((g) => (g.index ? g.toNonIndexed() : g));
  for (const g of flat) g.deleteAttribute('uv');
  return mergeGeometries(flat) ?? new THREE.BufferGeometry();
};

/** Lamps sit on the body's end face at their height, inside its width there. */
const lamps = (
  l: Lamp,
  front: boolean,
  body: THREE.Vector2[],
  halfAt: (u: number) => number
): THREE.BufferGeometry => {
  const u = endAt(body, l.v, front ? 1 : -1) + (front ? -0.015 : 0.015);
  const x = Math.min(l.x, halfAt(u) * 0.92 - l.w / 2);
  return merge([-1, 1].map((sx) => box(l.w, l.h, 0.08, sx * x, l.v, u)));
};

export const buildCarGeos = (id: CarModelId): CarGeos => {
  const s = SPECS[id];
  const half = s.width / 2;
  const bodyOutline = rounded(withArches(s));
  const bu0 = Math.min(...bodyOutline.map((p) => p.x));
  const bu1 = Math.max(...bodyOutline.map((p) => p.x));
  const bodyHalf = planned(half, s.planR, 0.72);
  const halfAt = (u: number): number => bodyHalf(u, bu0, bu1);
  const bodyParts = [
    loft(s.body, bodyHalf, s.section, s.tumble, 0, { cut: bodyOutline }),
  ];
  s.extras?.((g) => bodyParts.push(g));
  const trimParts: THREE.BufferGeometry[] = [];
  s.trim?.((g) => trimParts.push(g));

  // The greenhouse in the roof colour, narrower and leaning in more, with a glass skin over it:
  // the skin stops short of the roof and is pinched away at the pillars.
  const gHalf = half * s.glassW;
  const glassHalf = planned(gHalf, 0.35, 0.86);
  const glassTumble = Math.min(0.32, s.tumble + 0.14);
  const roof = loft(s.glass, glassHalf, s.section, glassTumble);
  const go = rounded(s.glass);
  const top = Math.max(...go.map((p) => p.y));
  const pillars = s.pillars ?? [];
  const glass = loft(s.glass, glassHalf, s.section, glassTumble, 0, {
    grow: 0.012,
    capAt: (u) =>
      pillars.some(([pu]) => Math.abs(u - pu) < 0.07) ? -Infinity : top - 0.075,
  });

  // The bug's wheels sit under its fenders, outside its narrow body.
  const wheelX = id === 'bug' ? 0.76 : half - 0.17;
  const tyres: THREE.BufferGeometry[] = [];
  const rims: THREE.BufferGeometry[] = [];
  for (const u of s.axles)
    for (const sx of [-1, 1]) {
      const t = new THREE.CylinderGeometry(s.wheelR, s.wheelR, 0.26, 16);
      t.rotateZ(Math.PI / 2);
      t.translate(sx * wheelX, s.wheelR, -u);
      tyres.push(t);
      const r = new THREE.CylinderGeometry(
        s.wheelR * 0.6,
        s.wheelR * 0.6,
        0.28,
        10
      );
      r.rotateZ(Math.PI / 2);
      r.translate(sx * (wheelX + 0.005), s.wheelR, -u);
      rims.push(r);
    }
  const body = merge(bodyParts);
  return {
    body,
    roof,
    glass,
    tail: lamps(s.tail, false, bodyOutline, halfAt),
    head: lamps(s.head, true, bodyOutline, halfAt),
    trim: trimParts.length > 0 ? merge(trimParts) : null,
    tyres: merge(tyres),
    rims: merge(rims),
    shell: merge([body.clone(), glass.clone()]),
    contrastRoof: s.contrastRoof ?? false,
    rearU: s.axles[0],
    track: wheelX * 2,
  };
};
