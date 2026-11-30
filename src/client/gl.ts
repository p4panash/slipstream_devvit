// The 3D view (WebGL, three.js): a real chase camera behind your car on a real road.
// Visual only: the simulation never sees these floats. The road follows the circuit's true shape
// (from geometry.ts), with gentle cosmetic hills. Lane lines and kerbs are textures, so the GPU
// filters them at any distance: no shimmer.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { CAR_LEN, LANE_WIDTH_M, LANES, S_PER_M } from '../shared/physics';
import { makeRng } from '../shared/rng';
import type { Track } from '../shared/track';
import { hazardOn } from '../shared/track';
import type { Geo } from './geometry';
import { ROAD_HALF_M, buildGeo, latOf, pointAt } from './geometry';
import { racingLines } from '../shared/line';
import type { CarGeos, CarModelId } from './cars';
import { carGeos } from './cars';
import { loadProps } from './packs';
import type { DrawCar, Frame, FrameExtras, Palette } from './frame';

export type GlView = {
  render: (
    f: Frame,
    ex: FrameExtras,
    w: number,
    h: number,
    tags: CanvasRenderingContext2D | null
  ) => void;
  dispose: () => void;
};

const STEP = 1; // metres per road segment
const BEHIND_M = 30;

/** An angle difference in (-π, π]: a lap back, the heading is a whole turn on. */
const turnTo = (d: number): number =>
  d - 2 * Math.PI * Math.round(d / (2 * Math.PI));

/** The same frame `back` S units (whole laps) earlier on the closed circuit. */
const frameBack = (f: Frame, back: number): Frame => {
  const backM = back / S_PER_M;
  return {
    ...f,
    camS: f.camS - back,
    cars: f.cars.map((c) => ({ ...c, s: c.s - back })),
    ghosts: f.ghosts.map((g) => ({ ...g, s: g.s - back })),
    skids: f.skids.map((k) => ({ ...k, m: k.m - backM })),
    brakeLine: f.brakeLine
      ? {
          ...f.brakeLine,
          m: f.brakeLine.m - backM,
          entry: f.brakeLine.entry - backM,
        }
      : null,
  };
};
const AHEAD_M = 340;
const KERB_M = 0.9;
const VERGE_M = 26;
const CAR_W = 1.9;
/**
 * What this map's roadside has. The snowy mountain circuit has no grandstands (the user found them
 * too much here); a track-themed map can turn them on (Racing Kit model, placement below).
 */
const SCENERY = { stands: false };
const CAM_BACK = 8;
const CAM_H = 6.2;
const LOOK_M = 9;

/** A CSS colour, alpha dropped (three takes it apart from the colour). */
const colour = (css: string): THREE.Color => {
  const m = /^rgba?\(([^)]+)\)$/.exec(css.trim());
  if (m && m[1]) {
    const [r, g, b] = m[1].split(',').map((v) => Number(v.trim()));
    return new THREE.Color((r ?? 0) / 255, (g ?? 0) / 255, (b ?? 0) / 255);
  }
  return new THREE.Color(css);
};
const alphaOf = (css: string): number => {
  const m = /^rgba\(([^)]+)\)$/.exec(css.trim());
  const a = m && m[1] ? Number(m[1].split(',')[3]) : 1;
  return Number.isFinite(a) ? a : 1;
};

const ease = (rate: number, dt: number): number =>
  1 - Math.pow(1 - rate, dt * 60);

const canvasTexture = (
  w: number,
  h: number,
  paint: (c: CanvasRenderingContext2D) => void
): THREE.CanvasTexture | null => {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  const c = cv.getContext('2d');
  if (!c) return null;
  paint(c);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
};

/**
 * Gentle cosmetic hills: a height field over the map (x, z in metres), not along the lap, so two
 * stretches of road that pass close together (a hairpin's legs, the parallel straights) sit at
 * nearly the same height. Slopes are at most about 3%, so 34 m apart differs by about 1 m at most.
 */
const makeTerrain = (track: Track): ((x: number, z: number) => number) => {
  const rng = makeRng(`hills:${track.seed}`);
  const p1 = rng.int(628) / 100;
  const p2 = rng.int(628) / 100;
  const p3 = rng.int(628) / 100;
  return (x, z) =>
    1.6 * Math.sin(x / 95 + p1) * Math.sin(z / 110 + p2) +
    0.6 * Math.sin((x + z) / 60 + p3);
};

type Prop = {
  m: number;
  kind:
    | 'pine'
    | 'pineB'
    | 'birch'
    | 'lamp'
    | 'chevron'
    | 'chalet'
    | 'bank'
    | 'stand';
  matrix: THREE.Matrix4;
};

/** Paint vertex colours on a geometry (for merged low-poly props). */
const tint = (
  g: THREE.BufferGeometry,
  c: THREE.Color
): THREE.BufferGeometry => {
  const geo = g.index ? g.toNonIndexed() : g;
  const n = geo.getAttribute('position').count;
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    arr[i * 3] = c.r;
    arr[i * 3 + 1] = c.g;
    arr[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  geo.deleteAttribute('uv');
  return geo;
};

const merged = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry =>
  mergeGeometries(parts) ?? new THREE.BufferGeometry();

const placed = (
  g: THREE.BufferGeometry,
  x: number,
  y: number,
  z: number,
  sx = 1,
  sy = 1,
  sz = 1,
  ry = 0
): THREE.BufferGeometry => {
  g.scale(sx, sy, sz);
  if (ry) g.rotateY(ry);
  g.translate(x, y, z);
  return g;
};

export const createGlView = (
  canvas: HTMLCanvasElement,
  track: Track,
  pal: Palette,
  dark: boolean
): GlView | null => {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  } catch {
    return null;
  }
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const disposables: { dispose: () => void }[] = [];
  const keep = <T extends { dispose: () => void }>(x: T): T => {
    disposables.push(x);
    return x;
  };

  const lapM = track.lapLen / S_PER_M;
  // A full lap before the line too: the circuit is closed, and one whole lap is drawn at a time.
  // Past the finish, the road runs on far enough for the draw window; beyond that the view moves
  // back a lap (see `lapBack`), so the cars rolling on after the line never run out of road.
  const geo: Geo = buildGeo(track, AHEAD_M + 90, Math.ceil(lapM) + 60);
  const terrain = makeTerrain(track);
  /** Road height at race metre m: the terrain under the centre line, so the road is level across. */
  const hill = (m: number): number => {
    const p = pointAt(geo, m);
    return terrain(p.x, p.y);
  };
  const mStart = -geo.pre;
  const mEnd = track.raceLen / S_PER_M + AHEAD_M + 80;
  /**
   * How far (S units, whole laps) to draw the frame back so the draw window stays on built road.
   * The circuit is closed, so a lap back is the same road.
   */
  const lapBack = (camS: number): number => {
    const over = camS / S_PER_M + AHEAD_M + 20 - mEnd;
    return over > 0 ? Math.ceil(over / lapM) * track.lapLen : 0;
  };

  /** World point at race metre m, `lat` metres right of the centre line, `up` above the road. */
  const wp = (m: number, lat = 0, up = 0): THREE.Vector3 => {
    const p = pointAt(geo, m, lat);
    return new THREE.Vector3(p.x, hill(m) + up, p.y);
  };
  const headingAt = (m: number): number => pointAt(geo, m).h;

  const scene = new THREE.Scene();
  const skyLow = colour(pal.skyLow);
  const hazeC = colour(pal.haze);
  const fogC = skyLow.clone().lerp(hazeC, 0.6);
  scene.fog = new THREE.Fog(fogC, 90, 330);
  const sky = canvasTexture(4, 256, (c) => {
    const g = c.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, pal.skyTop);
    g.addColorStop(0.55, pal.skyLow);
    g.addColorStop(1, `#${fogC.getHexString()}`);
    c.fillStyle = g;
    c.fillRect(0, 0, 4, 256);
  });
  if (sky) scene.background = keep(sky);
  scene.add(
    new THREE.HemisphereLight(
      dark ? 0xb8b0ff : 0xffffff,
      dark ? 0x403868 : 0xb8c8e0,
      dark ? 1.6 : 2.2
    )
  );
  const sun = new THREE.DirectionalLight(
    dark ? 0xffc0a0 : 0xffffff,
    dark ? 0.9 : 1.4
  );
  sun.position.set(-0.5, 1, 0.35);
  scene.add(sun);

  const camera = new THREE.PerspectiveCamera(70, 1, 0.3, 1400);

  // ---- Lanes added and closed along the road (Track.spans). ----
  const TAPER_M = 20;
  const extraSpans = track.spans
    .filter((sp) => sp.kind === 'extra')
    .map((sp): [number, number] => [sp.from / S_PER_M, sp.to / S_PER_M]);
  /** Width of the extra lane at m: 0 away from it, opening and closing over TAPER_M. */
  const extraAt = (m: number): number => {
    const p = ((m % lapM) + lapM) % lapM;
    let w = 0;
    for (const [a, b] of extraSpans)
      for (const q of [p, p - lapM, p + lapM])
        w = Math.max(
          w,
          Math.min(
            1,
            Math.max(0, (q - (a - TAPER_M)) / TAPER_M),
            Math.max(0, (b + TAPER_M - q) / TAPER_M)
          )
        );
    return w * LANE_WIDTH_M;
  };

  // ---- The road: ribbons along the true centre line, drawn only near the camera. ----
  const nSeg = Math.ceil((mEnd - mStart) / STEP);
  const segOf = (m: number): number =>
    Math.max(0, Math.min(nSeg, Math.floor((m - mStart) / STEP)));
  /** A ribbon between lateral l0 and l1 (heights y0 and y1 above the road), v = m / vLen. */
  type Edge = number | ((m: number) => number);
  const edgeAt = (e: Edge, m: number): number =>
    typeof e === 'number' ? e : e(m);
  const ribbon = (
    l0: Edge,
    l1: Edge,
    y0: number,
    y1: number,
    vLen: number
  ): THREE.BufferGeometry => {
    const pos = new Float32Array((nSeg + 1) * 2 * 3);
    const uv = new Float32Array((nSeg + 1) * 2 * 2);
    const idx: number[] = [];
    for (let k = 0; k <= nSeg; k++) {
      const m = mStart + k * STEP;
      const a = wp(m, edgeAt(l0, m), y0);
      const b = wp(m, edgeAt(l1, m), y1);
      pos.set([a.x, a.y, a.z, b.x, b.y, b.z], k * 6);
      uv.set([0, m / vLen, 1, m / vLen], k * 4);
      if (k < nSeg) {
        const i = k * 2;
        idx.push(i, i + 2, i + 1, i + 1, i + 2, i + 3);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    return keep(g);
  };
  const tex = (t: THREE.CanvasTexture | null): THREE.CanvasTexture | null => {
    if (!t) return null;
    t.anisotropy = maxAniso;
    t.wrapS = THREE.ClampToEdgeWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    return keep(t);
  };
  // Road texture: 16 m wide × 6 m long, with edge lines and dashed lane lines (2 m of every 6 m).
  const roadTex = tex(
    canvasTexture(512, 256, (c) => {
      c.fillStyle = pal.roadA;
      c.fillRect(0, 0, 512, 256);
      const pxM = 512 / (LANES * LANE_WIDTH_M);
      c.fillStyle = pal.edge;
      c.fillRect(2, 0, 0.2 * pxM, 256);
      c.fillRect(512 - 2 - 0.2 * pxM, 0, 0.2 * pxM, 256);
      c.fillStyle = pal.lane;
      for (let l = 1; l < LANES; l++) {
        const x = l * LANE_WIDTH_M * pxM;
        c.fillRect(x - 0.08 * pxM, 0, 0.16 * pxM, 256 / 3);
      }
    })
  );
  const kerbTex = tex(
    canvasTexture(4, 64, (c) => {
      c.fillStyle = pal.kerbA;
      c.fillRect(0, 0, 4, 32);
      c.fillStyle = pal.kerbB;
      c.fillRect(0, 32, 4, 32);
    })
  );
  const roadMat = keep(
    new THREE.MeshBasicMaterial({
      map: roadTex,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    })
  );
  const kerbMat = keep(
    new THREE.MeshBasicMaterial({ map: kerbTex, side: THREE.DoubleSide })
  );
  const snowMat = keep(
    new THREE.MeshBasicMaterial({
      color: colour(pal.snowA),
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: 2,
      polygonOffsetUnits: 2,
    })
  );
  const half = ROAD_HALF_M;
  const roadMesh = new THREE.Mesh(ribbon(-half, half, 0, 0, 6), roadMat);
  // The extra lane (lane 4, beside lane 3) where the road has one: it opens over TAPER_M before
  // it starts and closes over TAPER_M after it ends; the right-hand kerb and verges move out with it.
  const extraLane = keep(
    new THREE.MeshBasicMaterial({
      map: tex(
        canvasTexture(128, 256, (c) => {
          c.fillStyle = pal.roadA;
          c.fillRect(0, 0, 128, 256);
          c.fillStyle = pal.lane;
          c.fillRect(7, 0, 4, 256 / 3);
          c.fillStyle = pal.edge;
          c.fillRect(128 - 8, 0, 5, 256);
        })
      ),
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    })
  );
  const extraMesh = new THREE.Mesh(
    ribbon(
      (m) => half - (0.3 * extraAt(m)) / LANE_WIDTH_M,
      (m) => half + extraAt(m),
      0,
      0,
      6
    ),
    extraLane
  );
  const kerbL = new THREE.Mesh(ribbon(-half - KERB_M, -half, 0, 0, 8), kerbMat);
  const kerbR = new THREE.Mesh(
    ribbon(
      (m) => half + extraAt(m),
      (m) => half + KERB_M + extraAt(m),
      0,
      0,
      8
    ),
    kerbMat
  );
  // The verges fall away from the road, so where a hairpin's legs come close the road stays on top.
  // The snow banks fall 1.6 m in the first 8 m, then to 3 m down 26 m out.
  const e = half + KERB_M;
  const vergeL = new THREE.Mesh(ribbon(-e - 8, -e, -1.6, -0.02, 50), snowMat);
  const vergeR = new THREE.Mesh(
    ribbon(
      (m) => e + extraAt(m),
      (m) => e + 8 + extraAt(m),
      -0.02,
      -1.6,
      50
    ),
    snowMat
  );
  const farL = new THREE.Mesh(
    ribbon(-e - VERGE_M, -e - 8, -3, -1.6, 50),
    snowMat
  );
  const farR = new THREE.Mesh(
    ribbon(
      (m) => e + 8 + extraAt(m),
      (m) => e + VERGE_M + extraAt(m),
      -1.6,
      -3,
      50
    ),
    snowMat
  );
  const ribbons = [
    roadMesh,
    extraMesh,
    kerbL,
    kerbR,
    vergeL,
    vergeR,
    farL,
    farR,
  ];
  for (const r of ribbons) {
    r.frustumCulled = false;
    scene.add(r);
  }
  // Snow beyond the verges: a big plane under everything, following the camera.
  const ground = new THREE.Mesh(
    keep(new THREE.PlaneGeometry(2400, 2400)),
    keep(new THREE.MeshBasicMaterial({ color: colour(pal.snowA) }))
  );
  ground.rotation.x = -Math.PI / 2;
  scene.add(ground);

  // ---- Far mountains: a ring around the camera, past the fog. ----
  const ridge = new THREE.Group();
  {
    const rr = makeRng(`ridge:${track.seed}`);
    const farC = colour(pal.ridgeFar);
    const nearC = colour(pal.ridgeNear);
    const snowC = colour(pal.ridgeSnow);
    const parts: THREE.BufferGeometry[] = [];
    for (let k = 0; k < 40; k++) {
      const a = (k / 40) * Math.PI * 2 + rr.int(100) / 400;
      const near = k % 2 === 1;
      const r = near ? 900 : 1100;
      const hgt = (near ? 70 : 120) + rr.int(near ? 50 : 110);
      const wid = (near ? 110 : 150) + rr.int(60);
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      parts.push(
        tint(
          placed(
            new THREE.ConeGeometry(wid, hgt, 4),
            x,
            hgt / 2 - 5,
            z,
            1,
            1,
            1,
            rr.int(100) / 50
          ),
          near ? nearC : farC
        )
      );
      if (!near && hgt > 160)
        parts.push(
          tint(
            placed(
              new THREE.ConeGeometry(wid * 0.3, hgt * 0.3, 4),
              x,
              hgt - hgt * 0.15 - 5,
              z,
              1,
              1,
              1,
              rr.int(100) / 50
            ),
            snowC
          )
        );
    }
    const mesh = new THREE.Mesh(
      keep(merged(parts)),
      keep(new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }))
    );
    ridge.add(mesh);
  }
  scene.add(ridge);

  // ---- Scenery: instanced low-poly props, refilled each frame with the ones near the camera. ----
  const lit = (
    extra?: THREE.MeshLambertMaterialParameters
  ): THREE.MeshLambertMaterial =>
    keep(
      new THREE.MeshLambertMaterial({
        vertexColors: true,
        flatShading: true,
        ...extra,
      })
    );
  const C = {
    pine: colour(pal.pine),
    pineHi: colour(pal.pineHi),
    snow: colour(pal.pineSnow),
    trunk: colour(pal.trunk),
    post: colour(pal.post),
    lamp: colour(pal.lampHead),
    edge: colour(pal.edge),
    chalet: colour(pal.chalet),
    roof: colour(pal.chaletRoof),
    window: colour(pal.window),
    bank: colour(pal.snowA),
  };
  const pineGeo = merged([
    tint(
      placed(new THREE.CylinderGeometry(0.22, 0.28, 1.4, 5), 0, 0.7, 0),
      C.trunk
    ),
    tint(placed(new THREE.ConeGeometry(2.0, 2.8, 6), 0, 2.4, 0), C.pine),
    tint(placed(new THREE.ConeGeometry(1.6, 2.4, 6), 0, 3.7, 0), C.pineHi),
    tint(placed(new THREE.ConeGeometry(1.15, 2.1, 6), 0, 4.9, 0), C.pine),
    tint(placed(new THREE.ConeGeometry(0.5, 0.9, 6), 0, 5.65, 0), C.snow),
  ]);
  const birchGeo = merged([
    tint(
      placed(new THREE.CylinderGeometry(0.14, 0.18, 4.4, 5), 0, 2.2, 0),
      C.edge
    ),
    tint(
      placed(new THREE.IcosahedronGeometry(1.6, 0), 0, 4.8, 0, 1, 1.25, 1),
      C.pineHi
    ),
  ]);
  const lampGeo = merged([
    tint(placed(new THREE.CylinderGeometry(0.1, 0.12, 6, 5), 0, 3, 0), C.post),
    tint(placed(new THREE.BoxGeometry(1.7, 0.16, 0.16), 0.8, 6, 0), C.post),
    tint(placed(new THREE.BoxGeometry(0.7, 0.22, 0.4), 1.4, 5.9, 0), C.lamp),
  ]);
  const chaletGeo = merged([
    tint(placed(new THREE.BoxGeometry(9, 4.2, 6), 0, 2.1, 0), C.chalet),
    tint(
      placed(new THREE.BoxGeometry(1.4, 1.3, 0.1), -2.5, 2.6, 3.02),
      C.window
    ),
    tint(
      placed(new THREE.BoxGeometry(1.4, 1.3, 0.1), 2.5, 2.6, 3.02),
      C.window
    ),
    tint(
      placed(
        new THREE.CylinderGeometry(0.01, 5.2, 3.6, 4, 1),
        0,
        6,
        0,
        1.25,
        1,
        0.85,
        Math.PI / 4
      ),
      C.roof
    ),
  ]);
  const bankGeo = merged([
    tint(
      placed(
        new THREE.SphereGeometry(1, 7, 4, 0, Math.PI * 2, 0, Math.PI / 2),
        0,
        0,
        0,
        3,
        1.1,
        2
      ),
      C.bank
    ),
  ]);
  const postGeo = merged([
    tint(placed(new THREE.BoxGeometry(0.14, 1.4, 0.14), 0, 0.7, 0), C.post),
  ]);
  const chevTex = canvasTexture(256, 150, (c) => {
    c.fillStyle = pal.chevron;
    c.fillRect(0, 0, 256, 150);
    c.fillStyle = pal.chevronArrow;
    for (let k = 0; k < 3; k++) {
      const x = 52 + k * 76;
      c.beginPath();
      c.moveTo(x - 22, 22);
      c.lineTo(x + 18, 75);
      c.lineTo(x - 22, 128);
      c.lineTo(x - 2, 128);
      c.lineTo(x + 38, 75);
      c.lineTo(x - 2, 22);
      c.closePath();
      c.fill();
    }
  });
  if (chevTex) {
    chevTex.anisotropy = maxAniso;
    keep(chevTex);
  }
  const boardGeo = keep(new THREE.PlaneGeometry(2.2, 1.3));
  const boardMat = keep(
    new THREE.MeshBasicMaterial({ map: chevTex, side: THREE.DoubleSide })
  );

  const props: Prop[] = [];
  const boards: Prop[] = [];
  {
    const prng = makeRng(`chase-props:${track.seed}`);
    const tmpl: {
      m: number;
      lat: number;
      kind: Prop['kind'];
      size: number;
      dir: number;
    }[] = [];
    // Grandstands line the start straight (both sides, 70 m before the line to 30 m after it).
    const STANDS_FROM = -70;
    const STANDS_TO = 30;
    const nearLine = (m: number): boolean => {
      if (!SCENERY.stands) return false;
      const d = ((m % lapM) + lapM) % lapM;
      return d > lapM + STANDS_FROM - 12 || d < STANDS_TO + 12;
    };
    for (let m = STANDS_FROM; SCENERY.stands && m <= STANDS_TO; m += 11)
      for (const side of [-1, 1])
        tmpl.push({
          m: (m + lapM) % lapM,
          lat: side * (half + 9),
          kind: 'stand',
          size: 1,
          dir: side,
        });
    for (let m = 0; m < lapM; m += 4) {
      for (const side of [-1, 1]) {
        const roll = prng.int(100);
        if (roll < 38) continue;
        const lat = side * (half + 4 + prng.int(260) / 10);
        if (nearLine(m) && Math.abs(lat) < half + 18) continue;
        const kind: Prop['kind'] =
          roll < 60
            ? 'pine'
            : roll < 82
              ? 'pineB'
              : roll < 94
                ? 'birch'
                : 'bank';
        tmpl.push({
          m: m + prng.int(30) / 10,
          lat,
          kind,
          size: 0.8 + prng.int(60) / 100,
          dir: 1,
        });
      }
    }
    for (let m = 6; m < lapM; m += 34 + prng.int(8)) {
      const side = prng.int(2) === 0 ? -1 : 1;
      tmpl.push({
        m,
        lat: side * (half + 2),
        kind: 'lamp',
        size: 1,
        dir: side,
      });
    }
    for (let k = 0; k < 3; k++) {
      const m = prng.int(Math.floor(lapM));
      const side = prng.int(2) === 0 ? -1 : 1;
      tmpl.push({
        m,
        lat: side * (half + 16 + prng.int(10)),
        kind: 'chalet',
        size: 1,
        dir: side,
      });
    }
    for (const g of track.segments) {
      if (g.kind !== 'corner') continue;
      const a = g.start / S_PER_M - 14;
      const b = (g.start + g.len) / S_PER_M - 4;
      const side = g.dir === 'R' ? -1 : 1;
      for (let m = a; m < b; m += 7)
        tmpl.push({
          m,
          lat: side * (half + KERB_M + 0.9),
          kind: 'chevron',
          size: 1,
          dir: g.dir === 'R' ? 1 : -1,
        });
    }
    // Road points on every lap, to keep scenery off any stretch of road (hairpin legs come close).
    const roadPts: { x: number; z: number; m: number }[] = [];
    for (let m = mStart; m <= mEnd; m += 2) {
      const p = pointAt(geo, m);
      roadPts.push({ x: p.x, z: p.y, m });
    }
    const clear = (x: number, z: number, r: number, m: number): boolean =>
      roadPts.every(
        (q) =>
          Math.abs(q.m - m) < 6 ||
          (q.x - x) * (q.x - x) + (q.z - z) * (q.z - z) >
            (half + KERB_M + 1.2 + r) ** 2
      );
    for (let lap = -1; lap <= 3; lap++) {
      for (const t of tmpl) {
        const m = t.m + lap * lapM;
        if (m < mStart + 2 || m > mEnd - 2) continue;
        // Props on the right stand back from the extra lane where there is one.
        const p = wp(m, t.lat > 0 ? t.lat + extraAt(m) : t.lat);
        const r =
          t.kind === 'chalet' || t.kind === 'stand'
            ? 6
            : t.kind === 'pine' || t.kind === 'pineB'
              ? 2
              : 0.5;
        if (t.kind !== 'chevron' && !clear(p.x, p.z, r, m)) continue;
        const h = headingAt(m);
        const mat = new THREE.Matrix4();
        if (t.kind === 'chevron') {
          // Boards face back down the road, toward the cars; mirrored for left-hand corners.
          const q = new THREE.Quaternion().setFromEuler(
            new THREE.Euler(0, -h, 0)
          );
          mat.compose(
            new THREE.Vector3(p.x, p.y, p.z),
            q,
            new THREE.Vector3(t.dir, 1, 1)
          );
          boards.push({ m, kind: 'chevron', matrix: mat });
          continue;
        }
        // Lamps and stands face the road (their +x toward it).
        const yaw =
          t.kind === 'lamp' || t.kind === 'stand'
            ? -h + (t.dir > 0 ? Math.PI : 0)
            : t.kind === 'chalet'
              ? -h
              : prng.int(628) / 100;
        mat.compose(
          new THREE.Vector3(p.x, p.y - 0.05, p.z),
          new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0)),
          new THREE.Vector3(t.size, t.size, t.size)
        );
        props.push({ m, kind: t.kind, matrix: mat });
      }
    }
    props.sort((a, b) => a.m - b.m);
    boards.sort((a, b) => a.m - b.m);
  }
  const instanced = (
    g: THREE.BufferGeometry,
    mat: THREE.Material,
    n: number
  ): THREE.InstancedMesh => {
    const im = new THREE.InstancedMesh(keep(g), mat, n);
    im.count = 0;
    im.frustumCulled = false;
    scene.add(im);
    return im;
  };
  const propMat = lit();
  const pools: Record<Prop['kind'], THREE.InstancedMesh> = {
    pine: instanced(pineGeo, propMat, 300),
    pineB: instanced(pineGeo.clone(), propMat, 200),
    birch: instanced(birchGeo, propMat, 120),
    lamp: instanced(lampGeo, propMat, 40),
    chalet: instanced(chaletGeo, propMat, 8),
    bank: instanced(bankGeo, propMat, 80),
    chevron: instanced(postGeo, propMat, 80),
    stand: instanced(new THREE.BufferGeometry(), propMat, 40),
  };
  // Models from the packs replace the drawn shapes as they arrive (shared by every view: not ours
  // to dispose).
  void loadProps().then((geos) => {
    const swaps: [THREE.InstancedMesh, THREE.BufferGeometry | undefined][] = [
      [pools.pine, geos.pine],
      [pools.pineB, geos.pineB],
      [pools.birch, geos.birch],
      [pools.bank, geos.bank],
      [pools.lamp, geos.lamp],
      [pools.stand, geos.stand],
    ];
    for (const [im, g] of swaps) if (g) im.geometry = g;
  });
  const boardPool = instanced(boardGeo, boardMat, 80);
  const boardOffset = new THREE.Matrix4().makeTranslation(0, 1.95, 0);
  const tmpM = new THREE.Matrix4();
  const fillProps = (m0: number, m1: number): void => {
    for (const im of Object.values(pools)) im.count = 0;
    for (const p of props) {
      if (p.m < m0) continue;
      if (p.m > m1) break;
      const im = pools[p.kind];
      if (im.count >= im.instanceMatrix.count) continue;
      im.setMatrixAt(im.count, p.matrix);
      im.count++;
    }
    boardPool.count = 0;
    const posts = pools.chevron;
    for (const b of boards) {
      if (b.m < m0) continue;
      if (b.m > m1) break;
      if (boardPool.count >= boardPool.instanceMatrix.count) break;
      posts.setMatrixAt(posts.count, b.matrix);
      posts.count++;
      tmpM.multiplyMatrices(b.matrix, boardOffset);
      boardPool.setMatrixAt(boardPool.count, tmpM);
      boardPool.count++;
    }
    for (const im of [...Object.values(pools), boardPool])
      im.instanceMatrix.needsUpdate = true;
  };

  // ---- Road markings and fixtures near the line and corners. ----
  /** Drawn while any of m (to `to`, if it runs along the road) is in view. */
  type Fixed = { m: number; to?: number; obj: THREE.Object3D };
  const fixed: Fixed[] = [];
  /** A flat quad on the road from m0 to m1 between lateral l0 and l1 (bent to the road). */
  const decal = (
    m0: number,
    m1: number,
    l0: number,
    l1: number,
    mat: THREE.Material,
    up = 0.03,
    n = 4
  ): THREE.Mesh => {
    const pos = new Float32Array((n + 1) * 2 * 3);
    const uv = new Float32Array((n + 1) * 2 * 2);
    const idx: number[] = [];
    for (let k = 0; k <= n; k++) {
      const m = m0 + ((m1 - m0) * k) / n;
      const a = wp(m, l0, up);
      const b = wp(m, l1, up);
      pos.set([a.x, a.y, a.z, b.x, b.y, b.z], k * 6);
      uv.set([0, k / n, 1, k / n], k * 4);
      if (k < n)
        idx.push(k * 2, k * 2 + 2, k * 2 + 1, k * 2 + 1, k * 2 + 2, k * 2 + 3);
    }
    const g = keep(new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    const mesh = new THREE.Mesh(g, mat);
    mesh.frustumCulled = false;
    return mesh;
  };
  const decalMat = (
    t: THREE.CanvasTexture | null,
    transparent = true
  ): THREE.MeshBasicMaterial => {
    if (t) {
      t.anisotropy = maxAniso;
      keep(t);
    }
    return keep(
      new THREE.MeshBasicMaterial({
        map: t,
        transparent,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      })
    );
  };
  const chequer = decalMat(
    canvasTexture(256, 32, (c) => {
      for (let k = 0; k < 16; k++)
        for (let r = 0; r < 2; r++) {
          c.fillStyle = (k + r) % 2 === 0 ? pal.checkA : pal.checkB;
          c.fillRect(k * 16, r * 16, 16, 16);
        }
    }),
    false
  );
  const banner = canvasTexture(512, 64, (c) => {
    c.fillStyle = pal.banner;
    c.fillRect(0, 0, 512, 64);
    c.fillStyle = pal.bannerText;
    c.font = '900 44px system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('SLIPSTREAM', 256, 34);
  });
  if (banner) keep(banner);
  const bannerMat = keep(new THREE.MeshBasicMaterial({ map: banner }));
  const gantryMat = lit();
  for (let lap = -1; lap <= 3; lap++) {
    const m = lap * lapM;
    const line = decal(m, m + 2, -half, half, chequer, 0.03, 1);
    scene.add(line);
    fixed.push({ m, obj: line });
    const g = new THREE.Group();
    const span = 2 * (half + 1.4);
    const post = keep(tint(new THREE.BoxGeometry(0.5, 7.6, 0.5), C.post));
    const l = new THREE.Mesh(post, gantryMat);
    l.position.set(-span / 2, 3.8, 0);
    const r = new THREE.Mesh(post, gantryMat);
    r.position.set(span / 2, 3.8, 0);
    const b = new THREE.Mesh(
      keep(new THREE.BoxGeometry(span + 0.5, 1.5, 0.4)),
      bannerMat
    );
    b.position.set(0, 7.1, 0);
    g.add(l, r, b);
    const p = wp(m + 1);
    g.position.copy(p);
    g.rotation.y = -headingAt(m);
    scene.add(g);
    fixed.push({ m, obj: g });
  }
  // The racing line: the day's fastest way through each corner, painted on the road, red where
  // it brakes (amber just before), fading in and out at its ends. Cut into short pieces so only
  // the stretch near the camera is drawn.
  const lineMat = keep(
    new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    })
  );
  // Green for gas, yellow for lifting (on the grip limit, or just before the brakes), red for braking.
  const lineCol = colour(pal.line);
  const lineA = alphaOf(pal.line);
  const brakeCol = colour(pal.lineBrake);
  const warnCol = colour(pal.lineWarn);
  const LIFT_BEFORE_M = 10;
  const LINE_W = 0.5;
  const PIECE_M = 8;
  for (const g of racingLines(track).guides) {
    // The engine moves across in straight steps; the paint follows a smoothed curve through them.
    let lats = g.path.map((p) => latOf(p.x));
    for (let pass = 0; pass < 3; pass++)
      lats = lats.map((_, i) => {
        let sum = 0;
        let n = 0;
        for (
          let k = Math.max(0, i - 3);
          k <= Math.min(lats.length - 1, i + 3);
          k++
        ) {
          sum += lats[k] ?? 0;
          n++;
        }
        return sum / n;
      });
    const bFrom = g.brakeFrom / S_PER_M;
    // 0 gas, 1 lift, 2 brake: blurred a little so the colours blend instead of flickering.
    let levels = g.path.map((p) => {
      const m = p.s / S_PER_M;
      const lvl = p.pedal === 'brake' ? 2 : p.pedal === 'lift' ? 1 : 0;
      return g.brakeFrom >= 0 && m < bFrom && m > bFrom - LIFT_BEFORE_M
        ? Math.max(lvl, 1)
        : lvl;
    });
    levels = levels.map((_, i) => {
      let sum = 0;
      let n = 0;
      for (
        let k = Math.max(0, i - 2);
        k <= Math.min(levels.length - 1, i + 2);
        k++
      ) {
        sum += levels[k] ?? 0;
        n++;
      }
      return sum / n;
    });
    const pts = g.path.map((p, i) => ({
      m: p.s / S_PER_M,
      lat: lats[i] ?? latOf(p.x),
      level: levels[i] ?? 0,
    }));
    const first = pts[0];
    const last = pts[pts.length - 1];
    if (!first || !last) continue;
    const rgbaAt = (p: {
      m: number;
      level: number;
    }): [number, number, number, number] => {
      const ramp = Math.max(2, Math.min(8, (last.m - first.m) / 4));
      const fade = Math.min(1, (p.m - first.m) / ramp, (last.m - p.m) / ramp);
      const a = Math.max(0, fade) * lineA;
      const c =
        p.level <= 1
          ? lineCol.clone().lerp(warnCol, p.level)
          : warnCol.clone().lerp(brakeCol, p.level - 1);
      return [c.r, c.g, c.b, p.level > 0.5 ? Math.max(a, 0.85 * fade) : a];
    };
    for (let lap = -1; lap <= 3; lap++) {
      const base = lap * lapM;
      let i = 0;
      while (i < pts.length - 1) {
        const m0 = pts[i]?.m ?? 0;
        let j = i + 1;
        while (j < pts.length - 1 && (pts[j]?.m ?? 0) - m0 < PIECE_M) j++;
        const n = j - i + 1;
        const pos = new Float32Array(n * 2 * 3);
        const col = new Float32Array(n * 2 * 4);
        const idx: number[] = [];
        for (let k = 0; k < n; k++) {
          const p = pts[i + k];
          if (!p) continue;
          const a = wp(base + p.m, p.lat - LINE_W / 2, 0.036);
          const b = wp(base + p.m, p.lat + LINE_W / 2, 0.036);
          pos.set([a.x, a.y, a.z, b.x, b.y, b.z], k * 6);
          const c = rgbaAt(p);
          col.set([...c, ...c], k * 8);
          if (k < n - 1)
            idx.push(
              k * 2,
              k * 2 + 2,
              k * 2 + 1,
              k * 2 + 1,
              k * 2 + 2,
              k * 2 + 3
            );
        }
        const geom = keep(new THREE.BufferGeometry());
        geom.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        geom.setAttribute('color', new THREE.BufferAttribute(col, 4));
        geom.setIndex(idx);
        const mesh = new THREE.Mesh(geom, lineMat);
        mesh.frustumCulled = false;
        scene.add(mesh);
        fixed.push({ m: base + m0, obj: mesh });
        i = j;
      }
    }
  }
  // Hazards: oil and cones.
  const oilMat = keep(
    new THREE.MeshBasicMaterial({
      color: colour(pal.oil),
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    })
  );
  const coneGeo = keep(
    tint(new THREE.ConeGeometry(0.28, 0.75, 8), colour(pal.cone))
  );
  for (let lap = -1; lap <= 3; lap++)
    for (const hz of track.hazards) {
      if (!hazardOn(hz, lap)) continue;
      const m = lap * lapM + hz.at / S_PER_M;
      const lat = latOf(hz.lane * 100);
      if (hz.kind === 'oil') {
        const d = decal(
          m,
          m + hz.len / S_PER_M,
          lat - 1.6,
          lat + 1.6,
          oilMat,
          0.04,
          3
        );
        scene.add(d);
        fixed.push({ m, obj: d });
      } else {
        const g = new THREE.Group();
        for (const [dm, dl] of [
          [0, -1.2],
          [0, 0],
          [0, 1.2],
          [1, -0.6],
          [1, 0.6],
        ]) {
          const cone = new THREE.Mesh(coneGeo, propMat);
          cone.position.copy(wp(m + (dm ?? 0), lat + (dl ?? 0), 0.37));
          g.add(cone);
        }
        scene.add(g);
        fixed.push({ m, obj: g });
      }
    }
  // Where a lane ends (a closed lane, or the end of the extra lane): a line of cones angling in
  // from the closing point across the lane, and hatching over a closed lane.
  const hatch = decalMat(
    canvasTexture(64, 64, (c) => {
      c.strokeStyle = pal.lane;
      c.lineWidth = 7;
      for (let k = -64; k < 128; k += 22) {
        c.beginPath();
        c.moveTo(k, 64);
        c.lineTo(k + 64, 0);
        c.stroke();
      }
    })
  );
  for (let lap = -1; lap <= 3; lap++)
    for (const sp of track.spans) {
      const at = lap * lapM + (sp.kind === 'extra' ? sp.to : sp.from) / S_PER_M;
      const lat = latOf(sp.lane * 100);
      // From the lane's outer edge at the closing point to its inner edge 10 m on.
      const out = lat > 0 ? lat + 1.7 : lat - 1.7;
      const inn = lat > 0 ? lat - 1.7 : lat + 1.7;
      const g = new THREE.Group();
      let end = at + 10;
      for (let k = 0; k <= 5; k++) {
        const cone = new THREE.Mesh(coneGeo, propMat);
        cone.position.copy(wp(at + k * 2, out + ((inn - out) * k) / 5, 0.37));
        g.add(cone);
      }
      if (sp.kind === 'narrow') {
        const to = lap * lapM + sp.to / S_PER_M;
        end = to;
        for (let m = at + 14; m < to; m += 5) {
          const cone = new THREE.Mesh(coneGeo, propMat);
          cone.position.copy(wp(m, inn, 0.37));
          g.add(cone);
        }
        const d = decal(at, to, lat - 1.8, lat + 1.8, hatch, 0.035, 6);
        scene.add(d);
        fixed.push({ m: at, to, obj: d });
      }
      scene.add(g);
      fixed.push({ m: at, to: end, obj: g });
    }
  // Crates: a gold box with the trap's star, bobbing and turning.
  const starShape = (r: number): THREE.Shape => {
    const s = new THREE.Shape();
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2 - Math.PI / 2;
      const rr = k % 2 === 0 ? r : r * 0.45;
      if (k === 0) s.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
      else s.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    s.closePath();
    return s;
  };
  const crateTex = canvasTexture(128, 128, (c) => {
    c.fillStyle = pal.crate;
    c.fillRect(0, 0, 128, 128);
    c.strokeStyle = pal.crateHi;
    c.lineWidth = 10;
    c.strokeRect(5, 5, 118, 118);
    c.fillStyle = pal.trap;
    c.beginPath();
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2 - Math.PI / 2;
      const rr = k % 2 === 0 ? 40 : 18;
      const x = 64 + Math.cos(a) * rr;
      const y = 64 + Math.sin(a) * rr;
      if (k === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.closePath();
    c.fill();
  });
  if (crateTex) keep(crateTex);
  const crateMat = keep(
    new THREE.MeshLambertMaterial({ map: crateTex, transparent: true })
  );
  const crateGeo = keep(new THREE.BoxGeometry(1.3, 1.3, 1.3));
  type CrateObj = { m: number; mesh: THREE.Mesh; base: THREE.Vector3 };
  const crates: CrateObj[] = [];
  for (let lap = -1; lap <= 3; lap++)
    for (const cr of track.crates)
      for (const l of cr.lanes) {
        const m = lap * lapM + cr.at / S_PER_M;
        const mesh = new THREE.Mesh(crateGeo, crateMat);
        const base = wp(m, latOf(l * 100), 1.2);
        mesh.position.copy(base);
        scene.add(mesh);
        crates.push({ m, mesh, base });
        fixed.push({ m, obj: mesh });
      }
  fixed.sort((a, b) => a.m - b.m);
  // Traps: magenta spiky pads, pooled.
  const trapGeo = keep(
    new THREE.ExtrudeGeometry(starShape(1.1), {
      depth: 0.12,
      bevelEnabled: false,
    })
  );
  trapGeo.rotateX(-Math.PI / 2);
  const trapMat = keep(
    new THREE.MeshLambertMaterial({
      color: colour(pal.trap),
      emissive: colour(pal.trap),
      emissiveIntensity: 0.35,
    })
  );
  const trapMineMat = keep(
    new THREE.MeshLambertMaterial({
      color: colour(pal.trap),
      emissive: colour(pal.trapHi),
      emissiveIntensity: 0.5,
    })
  );
  const traps: THREE.Mesh[] = [];

  // ---- Cars: low-poly, front toward −z, origin at the middle of the car on the road. ----
  type CarObj = {
    g: THREE.Group;
    body: THREE.MeshPhongMaterial;
    tail: THREE.MeshBasicMaterial;
    /** Every material of the car, faded together when it's see-through. */
    fade: THREE.Material[];
    /** Its coloured parts, and their depth-only twins (shown while it's see-through). */
    parts: THREE.Mesh[];
    depth: THREE.Mesh[];
    shadow: THREE.Mesh;
    colourKey: string;
    model: CarModelId;
  };
  const carL = CAR_LEN / S_PER_M;
  /** Each model's geometry, shared by every view; null until its file has loaded. */
  const geosOf = (id: CarModelId): CarGeos | null => carGeos(id);
  const shadowTex = canvasTexture(64, 64, (c) => {
    const g = c.createRadialGradient(32, 32, 4, 32, 32, 32);
    g.addColorStop(0, 'rgba(0,0,0,0.55)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, 64, 64);
  });
  if (shadowTex) keep(shadowTex);
  const shadowMat = keep(
    new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: alphaOf(pal.shadow) > 0.3 ? 1 : 0.7,
    })
  );
  const shadowGeo = keep(new THREE.PlaneGeometry(CAR_W * 1.5, carL * 1.15));
  shadowGeo.rotateX(-Math.PI / 2);
  const detailMat = keep(
    new THREE.MeshLambertMaterial({ color: 0xffffff, vertexColors: true })
  );
  const glassMat = keep(
    new THREE.MeshBasicMaterial({ color: colour(pal.glass) })
  );
  const headMat = keep(
    new THREE.MeshBasicMaterial({ color: colour(pal.headlight) })
  );
  /**
   * See-through without seeing inside: a faded car or a ghost is first drawn into the depth buffer
   * only, then tinted where its nearest surface is, so its wheels and far side never show through.
   */
  const depthOnly = keep(
    new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: true,
      transparent: true,
    })
  );
  const FADE_DEPTH = 5;
  const FADE_COLOUR = 6;
  const makeCar = (model: CarModelId, geos: CarGeos): CarObj => {
    const g = new THREE.Group();
    // Paint with a little gloss, so the body reads as a car's and not as plastic.
    const body = keep(
      new THREE.MeshPhongMaterial({
        color: 0xffffff,
        specular: 0x3a3a3a,
        shininess: 48,
        transparent: true,
      })
    );
    const tail = keep(
      new THREE.MeshBasicMaterial({
        color: colour(pal.tail),
        transparent: true,
      })
    );
    // Its own copies of the shared parts' materials, so the whole car can fade together.
    const own = <M extends THREE.Material>(m: M): M => {
      const c = keep(m.clone());
      c.transparent = true;
      return c;
    };
    const glass = own(glassMat);
    const head = own(headMat);
    const detail = own(detailMat);
    g.add(
      new THREE.Mesh(geos.paint, body),
      new THREE.Mesh(geos.detail, detail),
      new THREE.Mesh(geos.glass, glass),
      new THREE.Mesh(geos.tail, tail),
      new THREE.Mesh(geos.head, head)
    );
    const parts = g.children.filter(
      (c): c is THREE.Mesh => c instanceof THREE.Mesh
    );
    const depth = parts.map((m) => {
      const d = new THREE.Mesh(m.geometry, depthOnly);
      d.renderOrder = FADE_DEPTH;
      d.visible = false;
      g.add(d);
      return d;
    });
    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.position.y = 0.04;
    g.add(shadow);
    scene.add(g);
    const fade = [body, detail, tail, glass, head];
    return {
      g,
      body,
      tail,
      fade,
      parts,
      depth,
      shadow,
      colourKey: '',
      model,
    };
  };
  const cars = new Map<string, CarObj>();
  // Ghosts: see-through shells with a dashed outline.
  type GhostObj = { g: THREE.Group; model: CarModelId; rank: number };
  /** The top 3 in gold, silver and bronze: a lit, see-through tint of their shape. */
  const medals = [pal.ghostGold, pal.ghostSilver, pal.ghostBronze].map((c) => ({
    shell: keep(
      new THREE.MeshLambertMaterial({
        color: colour(c),
        emissive: colour(c).multiplyScalar(0.35),
        transparent: true,
        opacity: 0.6,
        depthWrite: false,
      })
    ),
  }));
  const medalOf = (rank: number) =>
    medals[Math.max(0, Math.min(medals.length - 1, rank - 1))] ?? medals[0];
  const ghosts = new Map<string, GhostObj>();
  const makeGhost = (
    model: CarModelId,
    rank: number,
    geos: CarGeos
  ): GhostObj => {
    const g = new THREE.Group();
    const m = medalOf(rank);
    if (!m) return { g, model, rank };
    const d = new THREE.Mesh(geos.shell, depthOnly);
    d.renderOrder = FADE_DEPTH + 2;
    const c = new THREE.Mesh(geos.shell, m.shell);
    c.renderOrder = FADE_COLOUR + 2;
    g.add(d, c);
    scene.add(g);
    return { g, model, rank };
  };

  // Dynamic strips: your brake band and lane tint, and the draft tunnel.
  const strip = (col: string, opacity: number): THREE.Mesh => {
    const n = 12;
    const g = keep(new THREE.BufferGeometry());
    g.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array((n + 1) * 6), 3)
    );
    const idx: number[] = [];
    for (let k = 0; k < n; k++)
      idx.push(k * 2, k * 2 + 2, k * 2 + 1, k * 2 + 1, k * 2 + 2, k * 2 + 3);
    g.setIndex(idx);
    const mesh = new THREE.Mesh(
      g,
      keep(
        new THREE.MeshBasicMaterial({
          color: colour(col),
          transparent: true,
          opacity,
          depthWrite: false,
          side: THREE.DoubleSide,
          polygonOffset: true,
          polygonOffsetFactor: -6,
          polygonOffsetUnits: -6,
        })
      )
    );
    mesh.frustumCulled = false;
    mesh.visible = false;
    scene.add(mesh);
    return mesh;
  };
  const setStrip = (
    mesh: THREE.Mesh,
    m0: number,
    m1: number,
    l0: number,
    l1: number
  ): void => {
    const attr = mesh.geometry.getAttribute('position');
    const n = attr.count / 2 - 1;
    for (let k = 0; k <= n; k++) {
      const m = m0 + ((m1 - m0) * k) / n;
      const a = wp(m, l0, 0.05);
      const b = wp(m, l1, 0.05);
      attr.setXYZ(k * 2, a.x, a.y, a.z);
      attr.setXYZ(k * 2 + 1, b.x, b.y, b.z);
    }
    attr.needsUpdate = true;
    mesh.visible = true;
  };
  const tintStrip = strip(pal.brakeBand, 0.22);
  const bandStrip = strip(pal.brakeBand, 0.9);
  const draftStrip = strip(pal.draft, 0.28);

  // Skid marks: two dark streaks under the rear wheels for each skid point, fading to the road.
  const SKID_MAX = 520;
  const skidGeo = keep(new THREE.PlaneGeometry(0.24, 1.5));
  skidGeo.rotateX(-Math.PI / 2);
  const skidMat = keep(
    new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    })
  );
  const skidMesh = keep(new THREE.InstancedMesh(skidGeo, skidMat, SKID_MAX));
  skidMesh.frustumCulled = false;
  skidMesh.count = 0;
  skidMesh.renderOrder = 1;
  scene.add(skidMesh);
  const skidDark = new THREE.Color(0x121318);
  const skidRoad = colour(pal.roadA);
  const skidC = new THREE.Color();
  const skidO = new THREE.Object3D();

  // ---- Per frame ----
  const camPos = new THREE.Vector3();
  const camLook = new THREE.Vector3();
  let camInit = false;
  let camLat = 0;
  let camHead = Number.NaN;
  let lastTime = 0;
  let lastTags = new Set<string>();
  let smoke: { x: number; y: number; r: number; a: number }[] = [];
  let puffT = 0;
  const tmpV = new THREE.Vector3();

  /**
   * Place a car: `lat` metres across the road, its nose `yawOff` radians off the road's heading
   * (toward +lat), rolled by `roll`, wobbling while `spin` > 0 (a trap or oil).
   */
  const placeCar = (
    g: THREE.Group,
    s: number,
    lat: number,
    yawOff: number,
    roll: number,
    spin: number
  ): void => {
    const mid = s / S_PER_M - carL / 2;
    const p = wp(mid, lat);
    g.position.copy(p);
    // Pitch with the hill: compare the road height a car length apart.
    const pitch = Math.atan2(hill(mid + 2) - hill(mid - 2), 4);
    const wobble = spin > 0 ? Math.sin(spin * 30) * 0.5 * spin : 0;
    g.rotation.set(pitch, -headingAt(mid) - yawOff + wobble, roll, 'YXZ');
  };

  /**
   * How each car is drawn between engine steps. The engine moves cars sideways at a constant rate;
   * here the drawn position follows it through a stiff spring, so a lane change eases in and out,
   * the nose points along the car's actual path, the body rolls away from the turn, and a sliding
   * car swings its tail out (nose into the corner).
   */
  type Pose = {
    lat: number;
    vlat: number;
    m: number;
    v: number;
    drift: number;
    roll: number;
  };
  const poses = new Map<string, Pose>();
  const LAT_W = 20; // spring stiffness (rad/s): about 0.1 s to follow a lane change
  const poseOf = (c: DrawCar, dt: number): Pose => {
    const target = latOf(c.x);
    const m = c.s / S_PER_M;
    let p = poses.get(c.key);
    if (!p || Math.abs(p.lat - target) > 8 || Math.abs(m - p.m) > 20) {
      p = { lat: target, vlat: 0, m, v: 0, drift: 0, roll: 0 };
      poses.set(c.key, p);
    }
    // A critically damped spring, in small steps so it's stable at any frame rate.
    const n = Math.max(1, Math.ceil(dt / 0.004));
    const h = dt / n;
    for (let i = 0; i < n; i++) {
      const a = LAT_W * LAT_W * (target - p.lat) - 2 * LAT_W * p.vlat;
      p.vlat += a * h;
      p.lat += p.vlat * h;
    }
    if (dt > 0) p.v += ((m - p.m) / dt - p.v) * ease(0.25, dt);
    p.m = m;
    p.drift += (c.drift - p.drift) * ease(c.drift > p.drift ? 0.3 : 0.07, dt);
    return p;
  };

  const render: GlView['render'] = (f0, ex0, w, h, tctx) => {
    const back = lapBack(f0.camS);
    const f = back > 0 ? frameBack(f0, back) : f0;
    const ex =
      back > 0
        ? { ...ex0, traps: ex0.traps.map((t) => ({ ...t, s: t.s - back })) }
        : ex0;
    const dt = Math.max(0, Math.min(0.1, f.time - lastTime));
    lastTime = f.time;
    // Size.
    const pr = renderer.getPixelRatio();
    if (
      canvas.width !== Math.round(w * pr) ||
      canvas.height !== Math.round(h * pr)
    ) {
      renderer.setSize(w, h, false);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
    }
    // Portrait screens get a taller field of view so the road's width stays in view.
    const aspect = w / Math.max(1, h);
    const hfov = 64;
    camera.fov = Math.min(
      100,
      Math.max(
        50,
        (2 * Math.atan(Math.tan(((hfov / 2) * Math.PI) / 180) / aspect) * 180) /
          Math.PI
      )
    );
    camera.aspect = aspect;
    camera.updateProjectionMatrix();

    const meCar = f.cars.find((c) => c.me);
    const focus = f.camS / S_PER_M - carL / 2;
    const meS = meCar ? meCar.s : f.camS;
    const targetLat = meCar ? latOf(meCar.x) * 0.75 : 0;
    camLat += (targetLat - camLat) * ease(0.14, dt);
    // A chase camera: behind your car along its (smoothed) heading, looking down at the road ahead.
    // Behind the car, not behind on the road, so in a hairpin it stays behind you.
    const hd = headingAt(focus);
    camHead = Number.isNaN(camHead)
      ? hd
      : camHead + turnTo(hd - camHead) * ease(0.12, dt);
    const base = wp(focus, camLat);
    const want = new THREE.Vector3(
      base.x - Math.sin(camHead) * CAM_BACK,
      hill(focus) + CAM_H,
      base.z + Math.cos(camHead) * CAM_BACK
    );
    const look = wp(focus + LOOK_M, camLat * 0.6, 0);
    if (!camInit) {
      camPos.copy(want);
      camLook.copy(look);
      camInit = true;
    }
    camPos.lerp(want, ease(0.35, dt));
    camLook.lerp(look, ease(0.35, dt));
    camera.position.copy(camPos);
    camera.lookAt(camLook);
    ground.position.set(camPos.x, -5, camPos.z);
    ridge.position.set(camPos.x, ground.position.y, camPos.z);

    // What's near enough to draw.
    // Exactly one lap: up to AHEAD_M in front and the rest of the loop behind, each place once.
    const m0 = focus - Math.max(BEHIND_M, lapM - AHEAD_M - 1);
    const m1 = focus + AHEAD_M;
    const s0 = segOf(m0);
    const s1 = segOf(m1);
    for (const r of ribbons)
      r.geometry.setDrawRange(s0 * 6, Math.max(0, s1 - s0) * 6);
    fillProps(m0, m1);
    for (const x of fixed) x.obj.visible = x.m < m1 && (x.to ?? x.m) >= m0;
    for (const c of crates) {
      if (!c.mesh.visible) continue;
      c.mesh.position.y = c.base.y + Math.sin(f.time * 4 + c.m) * 0.15;
      c.mesh.rotation.y = f.time * 1.6;
      const mat = c.mesh.material;
      if (mat instanceof THREE.MeshLambertMaterial)
        mat.opacity = ex.carrying ? 0.35 : 1;
    }

    // Traps.
    let ti = 0;
    for (const t of ex.traps) {
      const m = t.s / S_PER_M;
      if (m < m0 || m > m1) continue;
      let mesh = traps[ti];
      if (!mesh) {
        mesh = new THREE.Mesh(trapGeo, trapMat);
        scene.add(mesh);
        traps.push(mesh);
      }
      mesh.material = t.mine ? trapMineMat : trapMat;
      mesh.visible = true;
      mesh.position.copy(wp(m, latOf(t.lane * 100), 0.04));
      mesh.rotation.y = f.time * 2.2;
      ti++;
    }
    for (; ti < traps.length; ti++) {
      const t = traps[ti];
      if (t) t.visible = false;
    }

    // Cars.
    const seen = new Set<string>();
    for (const c of f.cars) {
      if (c.done && !c.me) continue;
      // Not drawn until its model has loaded (a moment, the first time).
      const geos = geosOf(c.model);
      if (!geos) continue;
      seen.add(c.key);
      let o = cars.get(c.key);
      if (!o || o.model !== c.model) {
        if (o) scene.remove(o.g);
        o = makeCar(c.model, geos);
        cars.set(c.key, o);
      }
      const col = c.me ? pal.me : c.colour;
      if (o.colourKey !== col) {
        o.body.color.copy(colour(col));
        o.colourKey = col;
      }
      // Cars just behind you would hide your car: see-through.
      // Only a car between the camera and yours, in your line, would hide it: that one alone fades.
      const meX = f.cars.find((m) => m.me)?.x ?? c.x;
      const behind =
        !c.me &&
        c.s < meS - CAR_LEN &&
        c.s > meS - CAR_LEN - 9 * S_PER_M &&
        Math.abs(c.x - meX) < 90;
      const op = c.phase || behind ? 0.45 : 1;
      for (const m of o.fade) {
        m.opacity = op;
        m.depthWrite = op === 1;
      }
      for (const d of o.depth) d.visible = op < 1;
      for (const m of o.parts) m.renderOrder = op < 1 ? FADE_COLOUR : 0;
      o.tail.color.copy(colour(c.braking ? pal.brake : pal.tail));
      o.g.visible = true;
      const p = poseOf(c, dt);
      const mid = c.s / S_PER_M - carL / 2;
      // Which way the road turns here (+1 toward +lat), for the drift angle.
      const turn = Math.sign(turnTo(headingAt(mid + 4) - headingAt(mid - 4)));
      // The nose follows the car's path: sideways speed against forward speed.
      const steer = Math.max(
        -0.32,
        Math.min(0.32, Math.atan2(p.vlat, Math.max(4, p.v)) * 0.9)
      );
      const yawOff = steer + turn * p.drift * 0.42;
      // Body roll away from the turn (and away from the corner while sliding).
      const rollT = -steer * 0.35 - turn * p.drift * 0.07;
      p.roll += (rollT - p.roll) * ease(0.25, dt);
      placeCar(o.g, c.s, p.lat, yawOff, p.roll, c.me ? ex.spin : 0);
    }
    for (const [k, o] of cars) if (!seen.has(k)) o.g.visible = false;
    for (const k of poses.keys()) if (!seen.has(k)) poses.delete(k);
    const gSeen = new Set<string>();
    for (const g of f.ghosts) {
      if (g.s < meS - 2 * S_PER_M) continue;
      // A ghost on top of your car (on the grid, where every ghost starts from your spot) would
      // wrap around it: hidden until one of you moves out of the other's path.
      if (
        meCar &&
        Math.abs(g.s - meS) < CAR_LEN &&
        Math.abs(g.x - meCar.x) < 60
      )
        continue;
      const geos = geosOf(g.model);
      if (!geos) continue;
      gSeen.add(g.key);
      let o = ghosts.get(g.key);
      if (!o || o.model !== g.model || o.rank !== g.rank) {
        if (o) scene.remove(o.g);
        o = makeGhost(g.model, g.rank, geos);
        ghosts.set(g.key, o);
      }
      o.g.visible = true;
      placeCar(o.g, g.s, latOf(g.x), 0, 0, 0);
    }
    for (const [k, o] of ghosts) if (!gSeen.has(k)) o.g.visible = false;

    // Skid marks.
    let nSkid = 0;
    for (const k of f.skids) {
      if (k.m < m0 || k.m > m1) continue;
      skidC.copy(skidDark).lerp(skidRoad, Math.min(1, k.age / 5));
      for (const side of [-0.78, 0.78]) {
        if (nSkid >= SKID_MAX) break;
        skidO.position.copy(wp(k.m, k.lat + side, 0.03));
        skidO.rotation.set(0, -headingAt(k.m), 0);
        skidO.updateMatrix();
        skidMesh.setMatrixAt(nSkid, skidO.matrix);
        skidMesh.setColorAt(nSkid, skidC);
        nSkid++;
      }
    }
    skidMesh.count = nSkid;
    skidMesh.instanceMatrix.needsUpdate = true;
    if (skidMesh.instanceColor) skidMesh.instanceColor.needsUpdate = true;

    // Brake band, lane tint, draft tunnel.
    tintStrip.visible = false;
    bandStrip.visible = false;
    draftStrip.visible = false;
    const bl = f.brakeLine;
    if (bl) {
      const lat = latOf(bl.lane * 100);
      const hw = LANE_WIDTH_M / 2 - 0.15;
      if (bl.entry > focus)
        setStrip(
          tintStrip,
          Math.max(bl.m, focus - 2),
          bl.entry,
          lat - hw,
          lat + hw
        );
      if (bl.m > focus - 2) {
        setStrip(bandStrip, bl.m - 1.6, bl.m, lat - hw, lat + hw);
        const mat = bandStrip.material;
        if (mat instanceof THREE.MeshBasicMaterial)
          mat.opacity = bl.urgent ? 0.75 + 0.2 * Math.sin(f.time * 8) : 0.9;
      }
    }
    const drafted = f.cars.find((c) => c.drafted);
    if (drafted && meCar) {
      const lat = latOf(drafted.x);
      const tail = drafted.s / S_PER_M - carL;
      const nose = meS / S_PER_M;
      if (tail > nose) setStrip(draftStrip, nose, tail, lat - 1.1, lat + 1.1);
    }

    renderer.render(scene, camera);

    // ---- Overlay: name tags, tyre smoke, speed lines. ----
    if (!tctx) return;
    tctx.clearRect(0, 0, w, h);
    const toScreen = (
      m: number,
      lat: number,
      up: number
    ): { x: number; y: number; ok: boolean } => {
      tmpV.copy(wp(m, lat, up)).project(camera);
      return {
        x: ((tmpV.x + 1) / 2) * w,
        y: ((1 - tmpV.y) / 2) * h,
        ok: tmpV.z < 1 && tmpV.z > -1,
      };
    };
    // Tyre smoke from the rear wheels: thicker the harder the car slides.
    const meDrift = poses.get('me')?.drift ?? 0;
    if (meCar && (meCar.skid || meDrift > 0.05)) {
      puffT++;
      const every = meDrift > 0.6 ? 1 : meDrift > 0.25 ? 2 : 3;
      if (puffT % every === 0 && smoke.length < 40) {
        const lat = poses.get('me')?.lat ?? latOf(meCar.x);
        for (const side of [-1, 1]) {
          const p = toScreen(meS / S_PER_M - carL, lat + side * 0.75, 0.3);
          if (p.ok)
            smoke.push({
              x: p.x + (Math.random() - 0.5) * 6,
              y: p.y,
              r: 6 + 7 * meDrift,
              a: 0.35 + 0.3 * meDrift,
            });
        }
      }
    }
    smoke = smoke.filter((q) => q.a > 0.03);
    for (const q of smoke) {
      tctx.fillStyle = `rgba(235,240,250,${q.a})`;
      tctx.beginPath();
      tctx.arc(q.x, q.y, q.r, 0, Math.PI * 2);
      tctx.fill();
      q.r *= 1.05;
      q.y += 0.5;
      q.a *= 0.88;
    }
    if (meCar && meCar.sling > 0) {
      tctx.save();
      tctx.strokeStyle = pal.sling;
      tctx.globalAlpha = 0.5 * meCar.sling;
      tctx.lineWidth = 2;
      const cy = h * 0.4;
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * Math.PI + Math.PI * 0.02;
        const r0 = h * (0.45 + ((f.time * 3 + i * 0.61) % 1) * 0.3);
        tctx.beginPath();
        tctx.moveTo(w / 2 + Math.cos(a) * r0, cy + Math.sin(a) * r0);
        tctx.lineTo(
          w / 2 + Math.cos(a) * (r0 + h * 0.18),
          cy + Math.sin(a) * (r0 + h * 0.18)
        );
        tctx.stroke();
      }
      tctx.restore();
    }
    if (f.showTags) drawTags(tctx, w, h, f, meS, toScreen);
  };

  const drawTags = (
    ctx: CanvasRenderingContext2D,
    w: number,
    h: number,
    f: Frame,
    meS: number,
    toScreen: (
      m: number,
      lat: number,
      up: number
    ) => { x: number; y: number; ok: boolean }
  ): void => {
    const boxes: { x0: number; x1: number; y0: number; y1: number }[] = [];
    const shown = new Set<string>();
    const solid = f.cars
      .filter(
        (c: DrawCar) =>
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
    const tag = (
      key: string,
      x: number,
      y: number,
      text: string,
      ghost: boolean,
      bot: boolean,
      alert: boolean,
      hot: boolean,
      fill = ''
    ): void => {
      if (y < 64 || y > h - 70 || x < 0 || x > w) return;
      ctx.font = `${ghost ? 600 : 700} ${ghost ? 10 : 11}px system-ui, sans-serif`;
      const label = bot ? `${text}  BOT` : text;
      const tw = ctx.measureText(label).width + 12;
      const box = { x0: x - tw / 2, x1: x + tw / 2, y0: y - 9, y1: y + 9 };
      if (
        boxes.some(
          (b) =>
            b.x0 < box.x1 && box.x0 < b.x1 && b.y0 < box.y1 && box.y0 < b.y1
        )
      )
        return;
      boxes.push(box);
      shown.add(key);
      ctx.globalAlpha = ghost && !fill ? 0.75 : 1;
      ctx.fillStyle =
        fill || (alert ? pal.tagAlert : hot ? pal.draft : pal.tagBg);
      ctx.beginPath();
      ctx.roundRect(box.x0, box.y0, tw, 18, 9);
      ctx.fill();
      ctx.fillStyle = fill
        ? pal.ghostText
        : alert || hot
          ? '#ffffff'
          : pal.tagText;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, x, y + 0.5);
      ctx.globalAlpha = 1;
    };
    for (const c of solid) {
      const p = toScreen(
        c.s / S_PER_M - carL / 2,
        poses.get(c.key)?.lat ?? latOf(c.x),
        1.9
      );
      if (p.ok)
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
      const p = toScreen(g.s / S_PER_M - carL / 2, latOf(g.x), 1.9);
      const medal = [pal.ghostGold, pal.ghostSilver, pal.ghostBronze][
        g.rank - 1
      ];
      if (p.ok)
        tag(g.key, p.x, p.y - 12, g.label, true, false, false, false, medal);
    }
    lastTags = shown;
  };

  return {
    render,
    dispose: () => {
      for (const d of disposables) d.dispose();
      renderer.dispose();
    },
  };
};
