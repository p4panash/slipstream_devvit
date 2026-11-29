// The chase view: a low, behind-the-car pseudo-3D road in the arcade style.
// Visual only: the simulation never sees these floats. Curves come from the track's corners, and
// the gentle hills are cosmetic (seeded, the same every lap).
import { LANE_WIDTH_M, LANES, S_PER_M } from '../shared/physics';
import { makeRng } from '../shared/rng';
import type { Track } from '../shared/track';
import { ROAD_HALF_M, latOf } from './geometry';
import type { Frame } from './render';

export type ArcadePalette = Record<
  | 'skyTop'
  | 'skyLow'
  | 'haze'
  | 'ridgeFar'
  | 'ridgeNear'
  | 'ridgeSnow'
  | 'snowA'
  | 'snowB'
  | 'roadA'
  | 'roadB'
  | 'kerbA'
  | 'kerbB'
  | 'edge'
  | 'lane'
  | 'paint'
  | 'paintLow'
  | 'pine'
  | 'pineHi'
  | 'pineSnow'
  | 'trunk'
  | 'post'
  | 'lampHead'
  | 'lampGlow'
  | 'chevron'
  | 'chevronArrow'
  | 'chalet'
  | 'chaletRoof'
  | 'window'
  | 'shadow'
  | 'tyre'
  | 'glass'
  | 'tail'
  | 'brake'
  | 'me'
  | 'meStripe'
  | 'oil'
  | 'cone'
  | 'trap'
  | 'trapHi'
  | 'crate'
  | 'crateHi'
  | 'draft'
  | 'sling'
  | 'ghost'
  | 'brakeBand'
  | 'tagBg'
  | 'tagText'
  | 'tagAlert'
  | 'checkA'
  | 'checkB'
  | 'banner'
  | 'bannerText',
  string
>;

const KEYS: (keyof ArcadePalette)[] = [
  'skyTop',
  'skyLow',
  'haze',
  'ridgeFar',
  'ridgeNear',
  'ridgeSnow',
  'snowA',
  'snowB',
  'roadA',
  'roadB',
  'kerbA',
  'kerbB',
  'edge',
  'lane',
  'paint',
  'paintLow',
  'pine',
  'pineHi',
  'pineSnow',
  'trunk',
  'post',
  'lampHead',
  'lampGlow',
  'chevron',
  'chevronArrow',
  'chalet',
  'chaletRoof',
  'window',
  'shadow',
  'tyre',
  'glass',
  'tail',
  'brake',
  'me',
  'meStripe',
  'oil',
  'cone',
  'trap',
  'trapHi',
  'crate',
  'crateHi',
  'draft',
  'sling',
  'ghost',
  'brakeBand',
  'tagBg',
  'tagText',
  'tagAlert',
  'checkA',
  'checkB',
  'banner',
  'bannerText',
];

/** Reads the --a-* tokens (camelCase key → kebab-case token). */
export const readArcade = (el: HTMLElement): ArcadePalette => {
  const cs = getComputedStyle(el);
  const kebab = (k: string): string =>
    k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
  const out: Partial<ArcadePalette> = {};
  for (const k of KEYS)
    out[k] = cs.getPropertyValue(`--a-${kebab(k)}`).trim() || '#f0f';
  return {
    skyTop: out.skyTop ?? '#f0f',
    skyLow: out.skyLow ?? '#f0f',
    haze: out.haze ?? '#f0f',
    ridgeFar: out.ridgeFar ?? '#f0f',
    ridgeNear: out.ridgeNear ?? '#f0f',
    ridgeSnow: out.ridgeSnow ?? '#f0f',
    snowA: out.snowA ?? '#f0f',
    snowB: out.snowB ?? '#f0f',
    roadA: out.roadA ?? '#f0f',
    roadB: out.roadB ?? '#f0f',
    kerbA: out.kerbA ?? '#f0f',
    kerbB: out.kerbB ?? '#f0f',
    edge: out.edge ?? '#f0f',
    lane: out.lane ?? '#f0f',
    paint: out.paint ?? '#f0f',
    paintLow: out.paintLow ?? '#f0f',
    pine: out.pine ?? '#f0f',
    pineHi: out.pineHi ?? '#f0f',
    pineSnow: out.pineSnow ?? '#f0f',
    trunk: out.trunk ?? '#f0f',
    post: out.post ?? '#f0f',
    lampHead: out.lampHead ?? '#f0f',
    lampGlow: out.lampGlow ?? '#f0f',
    chevron: out.chevron ?? '#f0f',
    chevronArrow: out.chevronArrow ?? '#f0f',
    chalet: out.chalet ?? '#f0f',
    chaletRoof: out.chaletRoof ?? '#f0f',
    window: out.window ?? '#f0f',
    shadow: out.shadow ?? '#f0f',
    tyre: out.tyre ?? '#f0f',
    glass: out.glass ?? '#f0f',
    tail: out.tail ?? '#f0f',
    brake: out.brake ?? '#f0f',
    me: out.me ?? '#f0f',
    meStripe: out.meStripe ?? '#f0f',
    oil: out.oil ?? '#f0f',
    cone: out.cone ?? '#f0f',
    trap: out.trap ?? '#f0f',
    trapHi: out.trapHi ?? '#f0f',
    crate: out.crate ?? '#f0f',
    crateHi: out.crateHi ?? '#f0f',
    draft: out.draft ?? '#f0f',
    sling: out.sling ?? '#f0f',
    ghost: out.ghost ?? '#f0f',
    brakeBand: out.brakeBand ?? '#f0f',
    tagBg: out.tagBg ?? '#f0f',
    tagText: out.tagText ?? '#f0f',
    tagAlert: out.tagAlert ?? '#f0f',
    checkA: out.checkA ?? '#f0f',
    checkB: out.checkB ?? '#f0f',
    banner: out.banner ?? '#f0f',
    bannerText: out.bannerText ?? '#f0f',
  };
};

type PropKind = 'pine' | 'birch' | 'lamp' | 'chevron' | 'chalet' | 'bank';
type Prop = { m: number; lat: number; kind: PropKind; size: number };

export type ChaseScene = {
  track: Track;
  lapM: number;
  /** Visual curvature (1/m, + = right) and height (m), per metre of the lap. */
  curv: Float32Array;
  hill: Float32Array;
  /** Heading (rad) at each metre of the lap, for the sky's parallax. */
  head: Float32Array;
  props: Prop[];
  ridge: { far: number[]; near: number[] };
  dark: boolean;
};

/** Corners bend the view by their real curvature, capped so a hairpin still reads on screen. */
const CURVE_CAP = 0.034;
const CURVE_GAIN = 0.85;

export const buildChase = (track: Track, dark: boolean): ChaseScene => {
  const lapM = Math.round(track.lapLen / S_PER_M);
  const curv = new Float32Array(lapM + 1);
  const hill = new Float32Array(lapM + 1);
  const head = new Float32Array(lapM + 1);
  for (const g of track.segments) {
    if (g.kind !== 'corner') continue;
    const a = Math.floor(g.start / S_PER_M);
    const b = Math.floor((g.start + g.len) / S_PER_M);
    const k = (g.degrees * Math.PI) / 180 / (g.len / S_PER_M);
    const v = Math.min(CURVE_CAP, k * CURVE_GAIN) * (g.dir === 'R' ? 1 : -1);
    for (let m = a; m < b && m <= lapM; m++) curv[m] = v;
  }
  // Ease into and out of each corner over 6 m so the road doesn't snap.
  const smooth = new Float32Array(lapM + 1);
  for (let m = 0; m <= lapM; m++) {
    let sum = 0;
    for (let d = -6; d <= 6; d++) sum += curv[(m + d + lapM) % lapM] ?? 0;
    smooth[m] = sum / 13;
  }
  curv.set(smooth);
  let h = 0;
  for (let m = 0; m <= lapM; m++) {
    head[m] = h;
    h += curv[m] ?? 0;
  }
  // Cosmetic hills: two sine waves with whole periods per lap, so laps join without a step.
  const rng = makeRng(`hills:${track.seed}`);
  const n1 = 2 + rng.int(2);
  const n2 = 5 + rng.int(3);
  const p1 = rng.int(628) / 100;
  const p2 = rng.int(628) / 100;
  for (let m = 0; m <= lapM; m++) {
    const t = (m / lapM) * Math.PI * 2;
    hill[m] = 3.2 * Math.sin(n1 * t + p1) + 1.1 * Math.sin(n2 * t + p2);
  }

  const props: Prop[] = [];
  const prng = makeRng(`chase-props:${track.seed}`);
  for (let m = 0; m < lapM; m += 4) {
    for (const side of [-1, 1]) {
      const roll = prng.int(100);
      if (roll < 38) continue;
      const lat = side * (ROAD_HALF_M + 3.5 + prng.int(260) / 10);
      const kind: PropKind = roll < 82 ? 'pine' : roll < 94 ? 'birch' : 'bank';
      props.push({
        m: m + prng.int(30) / 10,
        lat,
        kind,
        size: 0.8 + prng.int(60) / 100,
      });
    }
  }
  for (let m = 6; m < lapM; m += 34 + prng.int(8)) {
    const side = prng.int(2) === 0 ? -1 : 1;
    props.push({ m, lat: side * (ROAD_HALF_M + 2), kind: 'lamp', size: 1 });
  }
  for (let k = 0; k < 3; k++) {
    const m = prng.int(lapM);
    const side = prng.int(2) === 0 ? -1 : 1;
    props.push({
      m,
      lat: side * (ROAD_HALF_M + 14 + prng.int(10)),
      kind: 'chalet',
      size: 1,
    });
  }
  // Chevron boards on the outside of every corner, from 14 m before it.
  for (const g of track.segments) {
    if (g.kind !== 'corner') continue;
    const a = g.start / S_PER_M - 14;
    const b = (g.start + g.len) / S_PER_M - 4;
    const side = g.dir === 'R' ? -1 : 1;
    for (let m = a; m < b; m += 7)
      props.push({
        m,
        lat: side * (ROAD_HALF_M + 1.6),
        kind: 'chevron',
        size: g.dir === 'R' ? 1 : -1,
      });
  }
  props.sort((a, b) => a.m - b.m);
  // The ridge on the horizon: peaks round a full turn of heading.
  const rr = makeRng(`ridge:${track.seed}`);
  const far = Array.from({ length: 28 }, () => 0.35 + rr.int(65) / 100);
  const near = Array.from({ length: 18 }, () => 0.2 + rr.int(55) / 100);
  return { track, lapM, curv, hill, head, props, ridge: { far, near }, dark };
};

const lapIdx = (sc: ChaseScene, m: number): number => {
  const i = Math.floor(m) % sc.lapM;
  return i < 0 ? i + sc.lapM : i;
};
const hillAt = (sc: ChaseScene, m: number): number => {
  const a = sc.hill[lapIdx(sc, m)] ?? 0;
  const b = sc.hill[lapIdx(sc, m + 1)] ?? a;
  const t = m - Math.floor(m);
  return a + (b - a) * t;
};
/** Road heading (rad) at race metre m, interpolated, so it changes smoothly as the camera moves. */
const headAt = (sc: ChaseScene, m: number): number => {
  const lap = Math.floor(m / sc.lapM);
  const r = m - lap * sc.lapM;
  const i = Math.min(sc.lapM - 1, Math.floor(r));
  const t = r - i;
  const a = sc.head[i] ?? 0;
  const b = sc.head[i + 1] ?? a;
  return a + (b - a) * t + lap * (sc.head[sc.lapM] ?? 0);
};

// Camera.
const SEG = 2; // metres per road strip
/**
 * The first strip starts behind the camera (the pitched camera still sees ground there in front of
 * the lens), so the bottom of the screen is always road, never a gap that flickers as strips pass.
 */
const Z0 = -4;
const DRAW_M = 320;
const N = DRAW_M / SEG;
/** The camera sits this far behind the focus (your car). */
export const CAM_BACK = 6.5;
const CAM_H = 5.5;
const CAR_W = 1.9;

type Cam = {
  w: number;
  h: number;
  F: number;
  cy: number;
  cos: number;
  sin: number;
  hy: number;
};

/** Solve the pitch so your car sits at 75% of the height with the horizon at `hy`. */
const makeCamera = (w: number, h: number): Cam => {
  const hy = h * (h > w * 1.2 ? 0.34 : 0.4);
  const carY = h * 0.75;
  const wc = Math.min(w * 0.2, h * 0.15);
  let lo = 0;
  let hi = 1.4;
  let cam: Cam = { w, h, F: 1, cy: 0, cos: 1, sin: 0, hy };
  for (let it = 0; it < 40; it++) {
    const th = (lo + hi) / 2;
    const cos = Math.cos(th);
    const sin = Math.sin(th);
    const depth = CAM_H * sin + CAM_BACK * cos;
    const F = (wc * depth) / CAR_W;
    const cy = hy + F * Math.tan(th);
    const up = -CAM_H * cos + CAM_BACK * sin;
    const y = cy - (up * F) / depth;
    cam = { w, h, F, cy, cos, sin, hy };
    if (y < carY) lo = th;
    else hi = th;
  }
  return cam;
};

type P = { x: number; y: number; s: number; d: number };

/** Project a point relative to the camera (x right, y up, z forward; metres). */
const project = (c: Cam, x: number, y: number, z: number): P => {
  const d = Math.max(0.05, y * -c.sin + z * c.cos);
  const up = y * c.cos + z * c.sin;
  const s = c.F / d;
  return { x: c.w / 2 + x * s, y: c.cy - up * s, s, d };
};

export type DrawTrap = {
  key: string;
  s: number;
  lane: number;
  mine: boolean;
};

export type ChaseExtras = {
  traps: DrawTrap[];
  /** You carry a trap: crates show as taken. */
  carrying: boolean;
  /** Your car is spinning (hit a trap or oil). */
  spin: number;
};

type Road = {
  /** Per strip: world lateral offset of the centre (m), height (m), z (m from camera). */
  x: Float32Array;
  y: Float32Array;
  z: Float32Array;
  /** Screen clip: nothing at strip i may be drawn below this y (hills hide what's behind). */
  clip: Float32Array;
  camM: number;
  camX: number;
  camY: number;
};

let camCache: Cam | null = null;
let camLat = 0;
let lastTime = 0;
/** Per-frame smoothing that is the same at 60 or 120 Hz: `rate` is the share closed per 1/60 s. */
const ease = (rate: number, dt: number): number =>
  1 - Math.pow(1 - rate, dt * 60);
/** The camera turns toward the road ahead (tan of its yaw), smoothed. */
let camYaw = 0;
const LOOK_M = 18;
let skidSmoke: { x: number; y: number; r: number; a: number }[] = [];

export const renderChase = (
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  sc: ChaseScene,
  pal: ArcadePalette,
  f: Frame,
  ex: ChaseExtras
): void => {
  if (!camCache || camCache.w !== w || camCache.h !== h)
    camCache = makeCamera(w, h);
  const cam = camCache;
  const meCar = f.cars.find((c) => c.me);
  const focusM = f.camS / S_PER_M;
  const camM = focusM - CAM_BACK;
  // The camera follows your lane, a little lazily, and keeps the road in view.
  const targetLat = meCar ? latOf(meCar.x) * 0.8 : 0;
  const dt = Math.max(0, Math.min(0.1, f.time - lastTime));
  lastTime = f.time;
  camLat += (targetLat - camLat) * ease(0.12, dt);

  // Build the road strips from the camera forward.
  const road: Road = {
    x: new Float32Array(N + 1),
    y: new Float32Array(N + 1),
    z: new Float32Array(N + 1),
    clip: new Float32Array(N + 1),
    camM,
    camX: camLat,
    camY: hillAt(sc, camM) + CAM_H,
  };
  const frac = camM / SEG - Math.floor(camM / SEG);
  // The road's sideways offset ahead of the camera: the integral of its heading relative to the
  // camera's, taken on whole world metres (trapezoids; exact for the interpolated heading). Every
  // value moves smoothly with the camera, so curves never shimmer as the strips pass.
  const m0 = Math.ceil(camM);
  const K = DRAW_M + 8;
  const X = new Float32Array(K + 1);
  {
    const h0 = headAt(sc, camM);
    let acc = 0;
    let pm = camM;
    let ph = 0;
    for (let k = 0; k <= K; k++) {
      const mm = m0 + k;
      const hh = headAt(sc, mm) - h0;
      acc += ((ph + hh) / 2) * (mm - pm);
      X[k] = acc;
      pm = mm;
      ph = hh;
    }
  }
  const latAt = (z: number): number => {
    if (z <= 0) return 0;
    const f = camM + z - m0;
    if (f < 0) return ((X[0] ?? 0) * z) / Math.max(1e-6, m0 - camM);
    const k = Math.min(K - 1, Math.floor(f));
    const t = f - k;
    const a = X[k] ?? 0;
    return a + ((X[k + 1] ?? a) - a) * t;
  };
  for (let i = 0; i <= N; i++) {
    const z = (i - frac) * SEG + Z0;
    road.x[i] = latAt(z);
    road.y[i] = hillAt(sc, camM + z);
    road.z[i] = z;
  }
  // Turn the camera toward where the road is LOOK_M ahead, as a chase camera would.
  camYaw +=
    (((latAt(LOOK_M) - camLat) / LOOK_M) * 0.75 - camYaw) * ease(0.1, dt);
  const at = (m: number): { x: number; y: number; z: number; i: number } => {
    const z = m - camM;
    const fi = (z - Z0) / SEG + frac;
    const i = Math.max(0, Math.min(N - 1, Math.floor(fi)));
    return { x: latAt(z), y: hillAt(sc, m), z, i };
  };
  const pt = (m: number, lat: number, up = 0): P => {
    const a = at(m);
    return project(
      cam,
      a.x + lat - road.camX - a.z * camYaw,
      a.y + up - road.camY,
      a.z
    );
  };

  drawSky(ctx, w, h, cam, sc, pal, headAt(sc, focusM));

  // Road strips, near to far; each strip only draws above the highest point drawn so far.
  let maxY = h;
  const eq = (i: number, lat: number, up = 0): P =>
    project(
      cam,
      (road.x[i] ?? 0) + lat - road.camX - (road.z[i] ?? 0) * camYaw,
      (road.y[i] ?? 0) + up - road.camY,
      road.z[i] ?? 1
    );
  for (let i = 0; i < N; i++) {
    road.clip[i] = maxY;
    const m = camM + (road.z[i] ?? 0);
    const a = eq(i, 0);
    const b = eq(i + 1, 0);
    if (b.y >= maxY || b.d <= 0.2) continue;
    const strip = Math.floor(m / SEG);
    // Kerb blocks are 4 m long. The road and snow are flat colours: alternating shades strobe at speed.
    const alt = Math.floor(m / 4) % 2 === 0;
    const y0 = Math.min(a.y, maxY);
    const y1 = b.y;
    ctx.fillStyle = pal.snowA;
    ctx.fillRect(0, y1, w, y0 - y1);
    const half = ROAD_HALF_M;
    const kerb = 0.9;
    // Kerbs: two bands just outside the road (not under it, or their colour leaks at the seams).
    for (const sgn of [-1, 1]) {
      quad(
        ctx,
        eq(i, sgn * (half + kerb)),
        eq(i, sgn * (half - 0.05)),
        eq(i + 1, sgn * (half - 0.05)),
        eq(i + 1, sgn * (half + kerb)),
        alt ? pal.kerbA : pal.kerbB,
        maxY
      );
    }
    quad(
      ctx,
      eq(i, -half),
      eq(i, half),
      eq(i + 1, half),
      eq(i + 1, -half),
      pal.roadA,
      maxY
    );
    // White edge lines and dashed lane lines.
    const edge = 0.18;
    quad(
      ctx,
      eq(i, -half),
      eq(i, -half + edge),
      eq(i + 1, -half + edge),
      eq(i + 1, -half),
      pal.edge,
      maxY
    );
    quad(
      ctx,
      eq(i, half - edge),
      eq(i, half),
      eq(i + 1, half),
      eq(i + 1, half - edge),
      pal.edge,
      maxY
    );
    if (strip % 3 === 0) {
      for (let l = 1; l < LANES; l++) {
        const lx = -half + l * LANE_WIDTH_M;
        quad(
          ctx,
          eq(i, lx - 0.09),
          eq(i, lx + 0.09),
          eq(i + 1, lx + 0.09),
          eq(i + 1, lx - 0.09),
          pal.lane,
          maxY
        );
      }
    }
    // The start/finish line, chequered.
    const lapPosM = ((m % sc.lapM) + sc.lapM) % sc.lapM;
    if (lapPosM < SEG) {
      const n = 8;
      for (let k = 0; k < n; k++) {
        const l0 = -half + (k * 2 * half) / n;
        const l1 = -half + ((k + 1) * 2 * half) / n;
        quad(
          ctx,
          eq(i, l0),
          eq(i, l1),
          eq(i + 1, l1),
          eq(i + 1, l0),
          k % 2 === 0 ? pal.checkA : pal.checkB,
          maxY
        );
      }
    }
    maxY = Math.min(maxY, b.y);
  }

  // Painted lane speeds before each corner, and your brake band.
  drawPaint(ctx, sc, pal, f, pt, camM);

  // Sprites, far to near, each clipped by the hills in front of it.
  type Sprite = { d: number; i: number; draw: () => void };
  const sprites: Sprite[] = [];
  const add = (m: number, draw: (clip: number) => void): void => {
    const z = m - camM;
    if (z < 0.6 || z > DRAW_M - SEG) return;
    const a = at(m);
    const clip = road.clip[a.i] ?? h;
    sprites.push({ d: z, i: a.i, draw: () => draw(clip) });
  };
  const lap0 = Math.floor(camM / sc.lapM) * sc.lapM;
  for (const off of [lap0 - sc.lapM, lap0, lap0 + sc.lapM]) {
    for (const p of sc.props) {
      const m = p.m + off;
      if (m < camM || m > camM + DRAW_M) continue;
      add(m, (clip) =>
        drawProp(ctx, pal, sc.dark, p, pt(m, p.lat), clip, f.time)
      );
    }
    // Start gantry.
    const sm = off;
    if (sm > camM && sm < camM + DRAW_M)
      add(sm, (clip) =>
        drawGantry(
          ctx,
          pal,
          pt(sm, -ROAD_HALF_M - 1.4),
          pt(sm, ROAD_HALF_M + 1.4),
          clip
        )
      );
    for (const hz of sc.track.hazards) {
      const m = off + hz.at / S_PER_M;
      if (m < camM || m > camM + DRAW_M) continue;
      const lat = latOf(hz.lane * 100);
      add(m, (clip) =>
        hz.kind === 'oil'
          ? drawOil(
              ctx,
              pal,
              pt(m, lat - 1.5),
              pt(m, lat + 1.5),
              pt(m + hz.len / S_PER_M, lat),
              clip
            )
          : drawCones(ctx, pal, pt, m, lat, clip)
      );
    }
    for (const cr of sc.track.crates) {
      const m = off + cr.at / S_PER_M;
      if (m < camM || m > camM + DRAW_M) continue;
      for (const l of cr.lanes) {
        const lat = latOf(l * 100);
        add(m, (clip) =>
          drawCrate(ctx, pal, pt(m, lat), clip, f.time, ex.carrying)
        );
      }
    }
  }
  for (const t of ex.traps) {
    const m = t.s / S_PER_M;
    const lat = latOf(t.lane * 100);
    add(m, (clip) => drawTrap(ctx, pal, pt(m, lat), clip, f.time, t.mine));
  }
  const meS = meCar ? meCar.s : f.camS;
  for (const g of f.ghosts) {
    // Ghosts mark where the day's best are; once behind you they'd only hide your car.
    // Hidden once more than a couple of metres behind you (they start on your spot).
    if (g.s < meS - 2 * S_PER_M) continue;
    const m = g.s / S_PER_M;
    add(m, (clip) =>
      drawCarRear(ctx, pal, pt(m, latOf(g.x)), clip, {
        ghost: true,
        colour: pal.ghost,
        braking: false,
        lean: 0,
        me: false,
        side: sideOf(g.x),
        spin: 0,
      })
    );
  }
  for (const c of f.cars) {
    if (c.done && !c.me) continue;
    const m = c.s / S_PER_M;
    const lat = latOf(c.x);
    add(m, (clip) => {
      const p = pt(m, lat);
      if (c.wind && !c.me && c.s > meS)
        drawWind(ctx, pal, pt, m, lat, clip, c.drafted, f.time, meS / S_PER_M);
      if (c.me && c.sling > 0) drawSlingGlow(ctx, pal, p, c.sling);
      drawCarRear(ctx, pal, p, clip, {
        ghost: false,
        colour: c.me ? pal.me : c.colour,
        braking: c.braking,
        lean: Math.max(-1, Math.min(1, c.dx / 6)),
        me: c.me,
        side: sideOf(c.x),
        spin: c.me ? ex.spin : c.skid ? 0.4 : 0,
        // A recorded car right behind you would hide your car: draw it see-through.
        phase: c.phase || (!c.me && c.s < meS - 600 * 60),
        holding: c.holding,
      });
      if (c.me && c.skid) puff(p);
    });
  }
  sprites.sort((a, b) => b.d - a.d);
  for (const s of sprites) s.draw();
  drawSmoke(ctx);

  // Haze at the horizon.
  const g = ctx.createLinearGradient(0, cam.hy - 4, 0, cam.hy + h * 0.1);
  g.addColorStop(0, pal.haze);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, cam.hy - 4, w, h * 0.1 + 4);

  // Speed lines while the slingshot fires.
  if (meCar && meCar.sling > 0)
    speedLines(ctx, w, h, cam, pal, meCar.sling, f.time);

  if (f.showTags) drawTags(ctx, w, h, pal, f, pt);

  function sideOf(x100: number): number {
    return (latOf(x100) - road.camX) / 6;
  }
};

const quad = (
  ctx: CanvasRenderingContext2D,
  a: P,
  b: P,
  c: P,
  d: P,
  fill: string,
  maxY: number
): void => {
  if (Math.min(a.y, b.y, c.y, d.y) >= maxY) return;
  ctx.fillStyle = fill;
  ctx.beginPath();
  // The near edge reaches 1 px under the strip before it, so no seam shows between strips.
  ctx.moveTo(a.x, Math.min(a.y + 1, maxY + 1));
  ctx.lineTo(b.x, Math.min(b.y + 1, maxY + 1));
  ctx.lineTo(c.x, c.y);
  ctx.lineTo(d.x, d.y);
  ctx.closePath();
  ctx.fill();
};

const drawSky = (
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  cam: Cam,
  sc: ChaseScene,
  pal: ArcadePalette,
  heading: number
): void => {
  const g = ctx.createLinearGradient(0, 0, 0, cam.hy);
  g.addColorStop(0, pal.skyTop);
  g.addColorStop(1, pal.skyLow);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, cam.hy + 2);
  ctx.fillStyle = pal.snowB;
  ctx.fillRect(0, cam.hy, w, h - cam.hy);
  // Two ridges that slide as the road turns (a full turn of heading = one pass of the ridge).
  const ridge = (
    peaks: number[],
    height: number,
    rate: number,
    fill: string,
    snow: boolean
  ): void => {
    const span = w * 2.2;
    const off =
      ((((-heading / (Math.PI * 2)) * span * rate) % span) + span) % span;
    const n = peaks.length;
    for (let rep = -1; rep <= 1; rep++) {
      const x0 = rep * span - off;
      if (x0 > w || x0 + span < 0) continue;
      ctx.beginPath();
      ctx.moveTo(x0, cam.hy + 1);
      for (let k = 0; k <= n; k++) {
        const px = x0 + (k / n) * span;
        const ph = (peaks[k % n] ?? 0.5) * height;
        const mx = x0 + ((k + 0.5) / n) * span;
        ctx.lineTo(px, cam.hy - ph);
        ctx.lineTo(mx, cam.hy - ph * 0.45);
      }
      ctx.lineTo(x0 + span, cam.hy + 1);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      if (snow) {
        // A snow cap on each tall peak: the top 30% of its two slopes.
        ctx.fillStyle = pal.ridgeSnow;
        const half = span / n / 2;
        for (let k = 0; k < n; k++) {
          const px = x0 + (k / n) * span;
          const ph = (peaks[k] ?? 0.5) * height;
          if (ph < height * 0.55) continue;
          const drop = ph * 0.55 * 0.3;
          ctx.beginPath();
          ctx.moveTo(px, cam.hy - ph);
          ctx.lineTo(px + half * 0.3, cam.hy - ph + drop);
          ctx.lineTo(px, cam.hy - ph + drop * 0.6);
          ctx.lineTo(px - half * 0.3, cam.hy - ph + drop);
          ctx.closePath();
          ctx.fill();
        }
      }
    }
  };
  const rh = Math.min(h * 0.12, cam.hy * 0.55);
  ridge(sc.ridge.far, rh, 0.6, pal.ridgeFar, true);
  ridge(sc.ridge.near, rh * 0.55, 1, pal.ridgeNear, false);
};

type PtFn = (m: number, lat: number, up?: number) => P;

const drawPaint = (
  ctx: CanvasRenderingContext2D,
  sc: ChaseScene,
  pal: ArcadePalette,
  f: Frame,
  pt: PtFn,
  camM: number
): void => {
  const bl = f.brakeLine;
  if (bl) {
    const lat = latOf(bl.lane * 100);
    const hw = LANE_WIDTH_M / 2 - 0.15;
    const m0 = Math.max(bl.m, camM + 1);
    if (bl.entry > camM + 1) {
      // Your lane, tinted from the brake point to the corner.
      ctx.globalAlpha = 0.22;
      fillStrip(ctx, pt, m0, bl.entry, lat - hw, lat + hw, pal.brakeBand);
      ctx.globalAlpha = 1;
    }
    if (bl.m > camM + 1) {
      const pulse = bl.urgent ? 0.85 + 0.15 * Math.sin(f.time * 8) : 0.95;
      ctx.globalAlpha = pulse;
      fillStrip(ctx, pt, bl.m - 1.6, bl.m, lat - hw, lat + hw, pal.brakeBand);
      ctx.globalAlpha = 1;
    }
  }
  // Lane numbers (km/h) painted 26 m before each corner.
  const lap0 = Math.floor(camM / sc.lapM) * sc.lapM;
  for (const off of [lap0, lap0 + sc.lapM]) {
    for (const g of sc.track.segments) {
      if (g.kind !== 'corner') continue;
      const m = off + g.start / S_PER_M - 26;
      if (m < camM + 2 || m > camM + 120) continue;
      const low = Math.min(...g.hold);
      g.hold.forEach((v, l) => {
        const p = pt(m, latOf(l * 100));
        const q = pt(m + 3, latOf(l * 100));
        const size = Math.max(4, p.s * 2.6);
        if (size < 5) return;
        ctx.save();
        ctx.translate(p.x, (p.y + q.y) / 2);
        ctx.scale(1, Math.max(0.12, (p.y - q.y) / size));
        ctx.font = `900 ${size}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = v === low ? pal.paintLow : pal.paint;
        ctx.fillText(
          v >= 32_000 ? '▲' : String(Math.round((v * 3.6) / 1000)),
          0,
          0
        );
        ctx.restore();
      });
    }
  }
};

const fillStrip = (
  ctx: CanvasRenderingContext2D,
  pt: PtFn,
  m0: number,
  m1: number,
  l0: number,
  l1: number,
  fill: string
): void => {
  ctx.fillStyle = fill;
  ctx.beginPath();
  const steps = Math.max(1, Math.ceil((m1 - m0) / SEG));
  for (let k = 0; k <= steps; k++) {
    const p = pt(m0 + ((m1 - m0) * k) / steps, l0);
    if (k === 0) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  for (let k = steps; k >= 0; k--) {
    const p = pt(m0 + ((m1 - m0) * k) / steps, l1);
    ctx.lineTo(p.x, p.y);
  }
  ctx.closePath();
  ctx.fill();
};

/** Hide what's below `clip` (behind a crest); free when the sprite's base `y` is above it. */
const clipAbove = (
  ctx: CanvasRenderingContext2D,
  clip: number,
  y: number
): void => {
  if (y <= clip) return;
  ctx.beginPath();
  ctx.rect(-10, -10, ctx.canvas.width + 20, clip + 10);
  ctx.clip();
};

const drawProp = (
  ctx: CanvasRenderingContext2D,
  pal: ArcadePalette,
  dark: boolean,
  p: Prop,
  at: P,
  clip: number,
  time: number
): void => {
  const s = at.s;
  if (s < 0.4 || at.x < -s * 12 || at.x > ctx.canvas.width + s * 12) return;
  ctx.save();
  clipAbove(ctx, clip, at.y);
  const { x, y } = at;
  if (p.kind === 'pine') {
    const hM = 7 * p.size;
    const wM = 3.2 * p.size;
    ctx.fillStyle = pal.trunk;
    ctx.fillRect(x - 0.18 * s, y - 1.2 * s, 0.36 * s, 1.2 * s);
    for (let k = 0; k < 3; k++) {
      const base = y - (0.9 + k * 1.8) * s * p.size;
      const tw = wM * (1 - k * 0.24) * s;
      const th = hM * 0.45 * s;
      ctx.fillStyle = k % 2 === 0 ? pal.pine : pal.pineHi;
      tri(ctx, x - tw / 2, base, x + tw / 2, base, x, base - th);
      ctx.fillStyle = pal.pineSnow;
      tri(
        ctx,
        x - tw * 0.16,
        base - th * 0.68,
        x + tw * 0.16,
        base - th * 0.68,
        x,
        base - th
      );
    }
  } else if (p.kind === 'birch') {
    ctx.fillStyle = pal.edge;
    ctx.fillRect(x - 0.15 * s, y - 4.5 * s * p.size, 0.3 * s, 4.5 * s * p.size);
    ctx.fillStyle = pal.pineHi;
    ctx.beginPath();
    ctx.ellipse(
      x,
      y - 4.6 * s * p.size,
      1.5 * s * p.size,
      2 * s * p.size,
      0,
      0,
      Math.PI * 2
    );
    ctx.fill();
  } else if (p.kind === 'bank') {
    ctx.fillStyle = pal.snowA;
    ctx.beginPath();
    ctx.ellipse(x, y, 3 * s * p.size, 1.1 * s * p.size, 0, Math.PI, 0);
    ctx.fill();
  } else if (p.kind === 'lamp') {
    ctx.fillStyle = pal.post;
    ctx.fillRect(x - 0.1 * s, y - 6 * s, 0.2 * s, 6 * s);
    const dir = p.lat < 0 ? 1 : -1;
    ctx.fillRect(x, y - 6 * s, dir * 1.6 * s, 0.18 * s);
    ctx.fillStyle = pal.lampHead;
    ctx.fillRect(x + dir * 1.3 * s - 0.35 * s, y - 6 * s, 0.7 * s, 0.3 * s);
    if (dark) {
      ctx.fillStyle = pal.lampGlow;
      ctx.beginPath();
      ctx.ellipse(
        x + dir * 1.45 * s,
        y - 5.8 * s,
        2 * s,
        2 * s,
        0,
        0,
        Math.PI * 2
      );
      ctx.fill();
    }
  } else if (p.kind === 'chevron') {
    const bw = 2.2 * s;
    const bh = 1.3 * s;
    const top = y - 2.1 * s;
    ctx.fillStyle = pal.post;
    ctx.fillRect(x - 0.08 * s, y - 0.9 * s, 0.16 * s, 0.9 * s);
    ctx.fillStyle = pal.chevron;
    ctx.fillRect(x - bw / 2, top, bw, bh);
    ctx.fillStyle = pal.chevronArrow;
    const dir = p.size;
    void time;
    for (let k = -1; k <= 1; k++) {
      const cx = x + k * bw * 0.28;
      ctx.beginPath();
      ctx.moveTo(cx - dir * bw * 0.1, top + bh * 0.15);
      ctx.lineTo(cx + dir * bw * 0.1, top + bh * 0.5);
      ctx.lineTo(cx - dir * bw * 0.1, top + bh * 0.85);
      ctx.lineTo(cx - dir * bw * 0.02, top + bh * 0.85);
      ctx.lineTo(cx + dir * bw * 0.18, top + bh * 0.5);
      ctx.lineTo(cx - dir * bw * 0.02, top + bh * 0.15);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  } else {
    // A chalet.
    const cw = 9 * s;
    const ch = 4.2 * s;
    ctx.fillStyle = pal.chalet;
    ctx.fillRect(x - cw / 2, y - ch, cw, ch);
    ctx.fillStyle = pal.window;
    for (const k of [-0.28, 0.28])
      ctx.fillRect(x + k * cw - 0.7 * s, y - ch * 0.7, 1.4 * s, 1.3 * s);
    ctx.fillStyle = pal.chaletRoof;
    tri(ctx, x - cw * 0.62, y - ch, x + cw * 0.62, y - ch, x, y - ch - 3.6 * s);
  }
  ctx.restore();
};

const tri = (
  ctx: CanvasRenderingContext2D,
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number
): void => {
  ctx.beginPath();
  ctx.moveTo(ax, ay);
  ctx.lineTo(bx, by);
  ctx.lineTo(cx, cy);
  ctx.closePath();
  ctx.fill();
};

const drawGantry = (
  ctx: CanvasRenderingContext2D,
  pal: ArcadePalette,
  a: P,
  b: P,
  clip: number
): void => {
  const s = a.s;
  // Fades out close to the camera, so it never fills the screen on the start card.
  const fade = Math.max(0, Math.min(1, (a.d - 12) / 18));
  if (fade <= 0) return;
  ctx.save();
  ctx.globalAlpha = fade;
  clipAbove(ctx, clip, a.y);
  ctx.fillStyle = pal.post;
  ctx.fillRect(a.x - 0.25 * s, a.y - 6.4 * s, 0.5 * s, 6.4 * s);
  ctx.fillRect(b.x - 0.25 * s, b.y - 6.4 * s, 0.5 * s, 6.4 * s);
  ctx.fillStyle = pal.banner;
  ctx.fillRect(a.x - 0.25 * s, a.y - 7.6 * s, b.x - a.x + 0.5 * s, 1.5 * s);
  ctx.fillStyle = pal.bannerText;
  ctx.font = `900 ${Math.max(6, 1.05 * s)}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('SLIPSTREAM', (a.x + b.x) / 2, a.y - 6.85 * s);
  ctx.restore();
};

const drawOil = (
  ctx: CanvasRenderingContext2D,
  pal: ArcadePalette,
  l: P,
  r: P,
  far: P,
  clip: number
): void => {
  ctx.save();
  clipAbove(ctx, clip, l.y);
  ctx.fillStyle = pal.oil;
  ctx.beginPath();
  const cy = (l.y + far.y) / 2;
  ctx.ellipse(
    (l.x + r.x) / 2,
    cy,
    (r.x - l.x) / 2,
    Math.max(1, (l.y - far.y) / 2),
    0,
    0,
    Math.PI * 2
  );
  ctx.fill();
  ctx.restore();
};

const drawCones = (
  ctx: CanvasRenderingContext2D,
  pal: ArcadePalette,
  pt: PtFn,
  m: number,
  lat: number,
  clip: number
): void => {
  ctx.save();
  clipAbove(ctx, clip, pt(m, lat).y);
  for (const [dm, dl] of [
    [0, -1.2],
    [0, 0],
    [0, 1.2],
    [1, -0.6],
    [1, 0.6],
  ]) {
    const p = pt(m + (dm ?? 0), lat + (dl ?? 0));
    const s = p.s;
    ctx.fillStyle = pal.cone;
    tri(ctx, p.x - 0.3 * s, p.y, p.x + 0.3 * s, p.y, p.x, p.y - 0.8 * s);
    ctx.fillStyle = pal.edge;
    ctx.fillRect(p.x - 0.13 * s, p.y - 0.45 * s, 0.26 * s, 0.1 * s);
  }
  ctx.restore();
};

/** A trap crate: a golden box with the trap's star, bobbing. Taken (dim) while you carry one. */
const drawCrate = (
  ctx: CanvasRenderingContext2D,
  pal: ArcadePalette,
  p: P,
  clip: number,
  time: number,
  carrying: boolean
): void => {
  const s = p.s;
  const bob = Math.sin(time * 4 + p.x * 0.01) * 0.15 * s;
  const size = 1.3 * s;
  const y = p.y - 0.5 * s - size + bob;
  ctx.save();
  clipAbove(ctx, clip, p.y);
  ctx.globalAlpha = carrying ? 0.35 : 1;
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.ellipse(p.x, p.y, size * 0.55, size * 0.16, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = pal.crate;
  ctx.fillRect(p.x - size / 2, y, size, size);
  ctx.fillStyle = pal.crateHi;
  ctx.fillRect(p.x - size / 2, y, size, size * 0.18);
  ctx.strokeStyle = pal.crateHi;
  ctx.lineWidth = Math.max(1, size * 0.07);
  ctx.strokeRect(p.x - size / 2, y, size, size);
  star(ctx, p.x, y + size * 0.55, size * 0.3, pal.trap);
  ctx.restore();
};

const star = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  fill: string
): void => {
  ctx.fillStyle = fill;
  ctx.beginPath();
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2 - Math.PI / 2;
    const rr = k % 2 === 0 ? r : r * 0.45;
    const px = x + Math.cos(a) * rr;
    const py = y + Math.sin(a) * rr;
    if (k === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
};

/** A dropped trap: a spiky pad on the road, spinning slowly. Yours are outlined. */
const drawTrap = (
  ctx: CanvasRenderingContext2D,
  pal: ArcadePalette,
  p: P,
  clip: number,
  time: number,
  mine: boolean
): void => {
  const s = p.s;
  const r = 1.1 * s;
  ctx.save();
  clipAbove(ctx, clip, p.y);
  ctx.translate(p.x, p.y - 0.25 * s);
  ctx.scale(1, 0.42);
  ctx.rotate(time * 2.2);
  ctx.fillStyle = pal.shadow;
  ctx.beginPath();
  ctx.arc(0, 0.5 * s, r * 1.05, 0, Math.PI * 2);
  ctx.fill();
  star(ctx, 0, 0, r, pal.trap);
  ctx.fillStyle = pal.trapHi;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.32, 0, Math.PI * 2);
  ctx.fill();
  if (mine) {
    ctx.strokeStyle = pal.meStripe;
    ctx.lineWidth = Math.max(1, 0.12 * s);
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.2, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
};

type CarLook = {
  ghost: boolean;
  colour: string;
  braking: boolean;
  /** −1..1 lean during a lane change. */
  lean: number;
  me: boolean;
  /** How far the car sits off to the side of the camera (shows a sliver of its flank). */
  side: number;
  spin: number;
  phase?: boolean;
  holding?: boolean;
};

const shade = (hex: string, k: number): string => {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m || !m[1]) return hex;
  const n = parseInt(m[1], 16);
  const ch = (v: number): number =>
    Math.max(0, Math.min(255, Math.round(v * k)));
  const r = ch((n >> 16) & 255);
  const g = ch((n >> 8) & 255);
  const b = ch(n & 255);
  return `rgb(${r},${g},${b})`;
};

/** A car seen from behind: tyres, body, rear window, tail lights. Sizes in metres × the scale. */
const drawCarRear = (
  ctx: CanvasRenderingContext2D,
  pal: ArcadePalette,
  p: P,
  clip: number,
  look: CarLook
): void => {
  const s = p.s;
  if (s < 0.3) return;
  const W = CAR_W * s;
  ctx.save();
  clipAbove(ctx, clip, p.y);
  ctx.translate(p.x, p.y);
  if (look.spin > 0) ctx.rotate(Math.sin(look.spin * 30) * 0.18 * look.spin);
  else ctx.rotate(look.lean * 0.06);
  if (look.ghost) ctx.globalAlpha = 0.38;
  else if (look.phase) ctx.globalAlpha = 0.5;
  // Shadow.
  if (!look.ghost) {
    ctx.fillStyle = pal.shadow;
    ctx.beginPath();
    ctx.ellipse(0, 0, W * 0.62, W * 0.13, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  const side = Math.max(-1, Math.min(1, look.side));
  const flank = -side * W * 0.16;
  // Tyres.
  ctx.fillStyle = pal.tyre;
  roundRect(ctx, -W * 0.5, -0.5 * s, W * 0.2, 0.5 * s, 0.08 * s);
  roundRect(ctx, W * 0.3, -0.5 * s, W * 0.2, 0.5 * s, 0.08 * s);
  // Flank: a sliver of the side facing the camera.
  ctx.fillStyle = shade(look.colour, 0.62);
  if (Math.abs(flank) > 0.5) {
    const fx = flank > 0 ? W * 0.5 : -W * 0.5;
    ctx.beginPath();
    ctx.moveTo(fx, -0.25 * s);
    ctx.lineTo(fx + flank, -0.32 * s);
    ctx.lineTo(fx + flank * 0.8, -0.98 * s);
    ctx.lineTo(fx, -0.95 * s);
    ctx.closePath();
    ctx.fill();
  }
  // Body.
  ctx.fillStyle = look.colour;
  roundRect(ctx, -W / 2, -1.0 * s, W, 0.78 * s, 0.16 * s);
  // Cabin + rear window.
  ctx.fillStyle = shade(look.colour, 0.85);
  ctx.beginPath();
  ctx.moveTo(-W * 0.4, -0.98 * s);
  ctx.lineTo(W * 0.4, -0.98 * s);
  ctx.lineTo(W * 0.3 + flank * 0.3, -1.5 * s);
  ctx.lineTo(-W * 0.3 + flank * 0.3, -1.5 * s);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = pal.glass;
  ctx.beginPath();
  ctx.moveTo(-W * 0.33, -1.02 * s);
  ctx.lineTo(W * 0.33, -1.02 * s);
  ctx.lineTo(W * 0.26 + flank * 0.3, -1.42 * s);
  ctx.lineTo(-W * 0.26 + flank * 0.3, -1.42 * s);
  ctx.closePath();
  ctx.fill();
  // Your car: a racing stripe and a spoiler.
  if (look.me) {
    ctx.fillStyle = pal.meStripe;
    ctx.fillRect(-W * 0.07, -1.0 * s, W * 0.14, 0.78 * s);
    ctx.fillStyle = shade(look.colour, 0.55);
    ctx.fillRect(-W * 0.48, -1.12 * s, W * 0.96, 0.1 * s);
  }
  // Bumper and plate.
  ctx.fillStyle = shade(look.colour, 0.5);
  ctx.fillRect(-W / 2, -0.36 * s, W, 0.14 * s);
  ctx.fillStyle = pal.edge;
  ctx.fillRect(-W * 0.12, -0.6 * s, W * 0.24, 0.16 * s);
  // Tail lights.
  ctx.fillStyle = look.braking ? pal.brake : pal.tail;
  roundRect(ctx, -W * 0.46, -0.82 * s, W * 0.24, 0.16 * s, 0.05 * s);
  roundRect(ctx, W * 0.22, -0.82 * s, W * 0.24, 0.16 * s, 0.05 * s);
  if (look.braking && !look.ghost) {
    ctx.fillStyle = pal.brake;
    ctx.globalAlpha = 0.28;
    ctx.beginPath();
    ctx.ellipse(-W * 0.34, -0.74 * s, W * 0.24, 0.3 * s, 0, 0, Math.PI * 2);
    ctx.ellipse(W * 0.34, -0.74 * s, W * 0.24, 0.3 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  if (look.ghost) {
    ctx.globalAlpha = 0.9;
    ctx.setLineDash([3, 3]);
    ctx.strokeStyle = pal.ghost;
    ctx.lineWidth = 1.2;
    ctx.strokeRect(-W / 2, -1.5 * s, W, 1.5 * s);
    ctx.setLineDash([]);
  }
  if (look.holding) {
    ctx.strokeStyle = pal.tagAlert;
    ctx.lineWidth = Math.max(1.5, 0.08 * s);
    ctx.strokeRect(-W / 2 - 2, -1.55 * s - 2, W + 4, 1.55 * s + 4);
  }
  ctx.restore();
};

const roundRect = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void => {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2));
  ctx.fill();
};

/** Wind streaks trailing a car on a straight; cyan and wider when you're in its draft. */
const drawWind = (
  ctx: CanvasRenderingContext2D,
  pal: ArcadePalette,
  pt: PtFn,
  m: number,
  lat: number,
  clip: number,
  hot: boolean,
  time: number,
  meM: number
): void => {
  ctx.save();
  clipAbove(ctx, clip, pt(m, lat).y);
  if (hot) {
    // The draft: a soft cyan tunnel on the road behind the car you're tucked in behind.
    ctx.globalAlpha = 0.2;
    ctx.fillStyle = pal.draft;
    const steps = 5;
    // From the car's tail back to your nose.
    const len = Math.max(0.5, Math.min(9, m - meM - 2.3));
    ctx.beginPath();
    for (let k = 0; k <= steps; k++) {
      const q = pt(m - (len * k) / steps, lat - 1.1);
      if (k === 0) ctx.moveTo(q.x, q.y);
      else ctx.lineTo(q.x, q.y);
    }
    for (let k = steps; k >= 0; k--) {
      const q = pt(m - (len * k) / steps, lat + 1.1);
      ctx.lineTo(q.x, q.y);
    }
    ctx.closePath();
    ctx.fill();
  }
  ctx.strokeStyle = hot ? pal.draft : pal.edge;
  const len = hot ? 6 : 4;
  for (const dl of hot ? [-1.1, -0.4, 0.4, 1.1] : [-0.9, 0.9]) {
    const ph = (time * (hot ? 3.2 : 2) + dl) % 1;
    const a = pt(m - 0.5 - ph * len, lat + dl, 0.7);
    const b = pt(m - 0.5 - ph * len - 2.4, lat + dl, 0.7);
    if (b.d < 5) continue;
    ctx.globalAlpha = hot ? 0.7 : 0.3;
    ctx.lineWidth = Math.max(1, a.s * (hot ? 0.06 : 0.04));
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  ctx.restore();
};

const drawSlingGlow = (
  ctx: CanvasRenderingContext2D,
  pal: ArcadePalette,
  p: P,
  k: number
): void => {
  ctx.save();
  ctx.globalAlpha = 0.35 * k;
  ctx.fillStyle = pal.sling;
  ctx.beginPath();
  ctx.ellipse(
    p.x,
    p.y - 0.7 * p.s,
    CAR_W * p.s * 0.9,
    1.1 * p.s,
    0,
    0,
    Math.PI * 2
  );
  ctx.fill();
  ctx.restore();
};

let puffTick = 0;
/** Tyre smoke from both rear wheels while you skid or spin. */
const puff = (p: P): void => {
  puffTick++;
  if (puffTick % 3 !== 0 || skidSmoke.length > 14) return;
  for (const side of [-1, 1])
    skidSmoke.push({
      x: p.x + side * CAR_W * 0.4 * p.s,
      y: p.y - 0.15 * p.s,
      r: 0.22 * p.s,
      a: 0.4,
    });
};
const drawSmoke = (ctx: CanvasRenderingContext2D): void => {
  skidSmoke = skidSmoke.filter((q) => q.a > 0.03);
  for (const q of skidSmoke) {
    ctx.fillStyle = `rgba(235,240,250,${q.a})`;
    ctx.beginPath();
    ctx.arc(q.x, q.y, q.r, 0, Math.PI * 2);
    ctx.fill();
    q.r *= 1.04;
    q.y += 0.4;
    q.a *= 0.88;
  }
};

const speedLines = (
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  cam: Cam,
  pal: ArcadePalette,
  k: number,
  time: number
): void => {
  ctx.save();
  ctx.strokeStyle = pal.sling;
  ctx.globalAlpha = 0.5 * k;
  ctx.lineWidth = 2;
  const cx = w / 2;
  const cy = cam.hy;
  for (let i = 0; i < 18; i++) {
    const a =
      (i / 18) * Math.PI + Math.PI * 0.02 + ((time * 7 + i * 0.37) % 1) * 0.02;
    const r0 = h * (0.45 + ((time * 3 + i * 0.61) % 1) * 0.3);
    const dx = Math.cos(a);
    const dy = Math.sin(a);
    ctx.beginPath();
    ctx.moveTo(cx + dx * r0, cy + dy * r0);
    ctx.lineTo(cx + dx * (r0 + h * 0.18), cy + dy * (r0 + h * 0.18));
    ctx.stroke();
  }
  ctx.restore();
};

/** Tags shown last frame keep their place, so names don't flicker when two overlap. */
let lastTags = new Set<string>();

const drawTags = (
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  pal: ArcadePalette,
  f: Frame,
  pt: PtFn
): void => {
  const placed: { x0: number; x1: number; y0: number; y1: number }[] = [];
  const meCar = f.cars.find((c) => c.me);
  const meS = meCar ? meCar.s : f.camS;
  const solid = f.cars
    .filter(
      (c) =>
        !c.me &&
        !c.done &&
        (c.s > meS + S_PER_M || c.refused || c.holding) &&
        c.s < meS + 150 * S_PER_M
    )
    .sort(
      (a, b) =>
        Number(b.holding || b.refused || b.drafted) -
          Number(a.holding || a.refused || a.drafted) ||
        Number(lastTags.has(b.key)) - Number(lastTags.has(a.key)) ||
        Math.abs(a.s - meS) - Math.abs(b.s - meS)
    );
  const shown = new Set<string>();
  const tag = (
    key: string,
    x: number,
    y: number,
    text: string,
    ghost: boolean,
    bot: boolean,
    alert: boolean,
    hot: boolean
  ): void => {
    if (y < 64 || y > h - 70 || x < 0 || x > w) return;
    ctx.font = `${ghost ? 600 : 700} ${ghost ? 10 : 11}px system-ui, sans-serif`;
    const label = bot ? `${text}  BOT` : text;
    const tw = ctx.measureText(label).width + 12;
    const box = { x0: x - tw / 2, x1: x + tw / 2, y0: y - 9, y1: y + 9 };
    if (
      placed.some(
        (b) => b.x0 < box.x1 && box.x0 < b.x1 && b.y0 < box.y1 && box.y0 < b.y1
      )
    )
      return;
    placed.push(box);
    shown.add(key);
    ctx.globalAlpha = ghost ? 0.75 : 1;
    ctx.fillStyle = alert ? pal.tagAlert : hot ? pal.draft : pal.tagBg;
    ctx.beginPath();
    ctx.roundRect(box.x0, box.y0, tw, 18, 9);
    ctx.fill();
    ctx.fillStyle = alert || hot ? '#ffffff' : pal.tagText;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x, y + 0.5);
    ctx.globalAlpha = 1;
  };
  for (const c of solid) {
    const p = pt(c.s / S_PER_M, latOf(c.x), 1.6);
    tag(
      c.key,
      p.x,
      p.y - 12,
      c.label,
      false,
      c.bot,
      c.holding || c.refused,
      c.drafted
    );
  }
  for (const g of f.ghosts) {
    if (g.s < meS + 4 * S_PER_M || g.s > meS + 150 * S_PER_M) continue;
    const p = pt(g.s / S_PER_M, latOf(g.x), 1.6);
    tag(g.key, p.x, p.y - 12, g.label, true, false, false, false);
  }
  lastTags = shown;
};
