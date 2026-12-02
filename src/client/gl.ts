// The 3D view (WebGL, three.js): a real chase camera behind your car on a real road.
// Visual only: the simulation never sees these floats. The road follows the circuit's true shape
// (from geometry.ts), with gentle cosmetic hills. Lane lines and kerbs are textures, so the GPU
// filters them at any distance: no shimmer.
import * as THREE from 'three';
import { CAR_LEN, LANE_WIDTH_M, LANES, S_PER_M } from '../shared/physics';
import { makeRng } from '../shared/rng';
import type { Track } from '../shared/track';
import { hazardOn } from '../shared/track';
import type { Geo } from './geometry';
import { ROAD_HALF_M, buildGeo, latOf, pointAt } from './geometry';
import { racingLines } from '../shared/line';
import type { CarGeos, CarModelId } from './cars';
import type { DecalUniforms } from './decals';
import { setDecal, withDecals } from './decals';
import { carGeos } from './cars';
import { alpineRidges, alpineSky, alpineSnow } from './alpine';
import { buildingGeometry, buildingMaterial, pavementMaterial } from './city';
import { coastShore, coastWater } from './coast';
import { coneGeometry, crateGeometry, paintOil, trapGeometry } from './hazards';
import { merged, placed, tint } from './mesh';
import {
  agaveGeometry,
  barrierGeometry,
  blockGeometry,
  duneGrassGeometry,
  fenceGeometry,
  hutGeometry,
  lampGeometry,
  lighthouseGeometry,
  palmGeometry,
  parasolGeometry,
  planterGeometry,
  towerGeometry,
} from './props';
import { loadProps } from './packs';
import { dayWear } from './visuals';
import type { Aids } from '../shared/day';
import type { SceneId } from '../shared/track';
import { sceneLook, tunnelOf } from './scenes';
import { WEAR_COLS, WEAR_COL_X, WEAR_ROW_M, WEAR_X0 } from '../shared/wear';
import type { DrawCar, Frame, FrameExtras, Palette } from './frame';

export type GlView = {
  render: (
    f: Frame,
    ex: FrameExtras,
    w: number,
    h: number,
    tags: CanvasRenderingContext2D | null
  ) => void;
  /**
   * Compiles the scene's shaders before the first frame. Where the browser compiles in parallel
   * (KHR_parallel_shader_compile) this keeps the page responsive instead of one long freeze.
   */
  warm: () => Promise<void>;
  /** How far the camera is into a tunnel (0 outside, 1 inside), for the engine's echo. */
  tunnel: () => number;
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
const VALLEY_Y = -5;
const CAR_W = 1.9;
const CAM_BACK = 8;
/** A player's avatar on their name tag (px). */
const AV = 28;
/** Pixels drawn per frame at most (about a 1080p window at ratio 1.35): big screens draw softer. */
const PIXEL_BUDGET = 3_600_000;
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

/** A soft sky, mountain horizon and snow bounce for the car finishes. */
const carReflections = (dark: boolean): THREE.CubeTexture => {
  const zenith = new THREE.Color(dark ? 0x45496f : 0x6593bc);
  const horizon = new THREE.Color(dark ? 0xc49daa : 0xc4ddeb);
  const ridge = new THREE.Color(dark ? 0x68677e : 0x71899c);
  const snow = new THREE.Color(dark ? 0xa2aabe : 0xd3e0eb);
  const road = new THREE.Color(dark ? 0x555868 : 0x778490);
  const size = 32;
  const faces = [
    (u: number, v: number) => [1, -v, -u],
    (u: number, v: number) => [-1, -v, u],
    (u: number, v: number) => [u, 1, v],
    (u: number, v: number) => [u, -1, -v],
    (u: number, v: number) => [u, -v, 1],
    (u: number, v: number) => [-u, -v, -1],
  ];
  const dir = new THREE.Vector3();
  const c = new THREE.Color();
  const smooth = THREE.MathUtils.smoothstep;
  const cube = new THREE.CubeTexture(
    faces.map((face) => {
      const pixels = new Uint8Array(size * size * 4);
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          dir
            .fromArray(face((2 * x + 1) / size - 1, (2 * y + 1) / size - 1))
            .normalize();
          const az = Math.atan2(dir.z, dir.x);
          const skyline =
            0.06 + 0.09 * Math.cos(az * 3) + 0.05 * Math.sin(az * 5);
          c.copy(road)
            .lerp(snow, smooth(dir.y, -0.8, -0.24))
            .lerp(ridge, smooth(dir.y, -0.22, -0.035))
            .lerp(horizon, smooth(dir.y, skyline - 0.085, skyline + 0.12))
            .lerp(zenith, smooth(dir.y, 0.15, 0.95))
            .convertLinearToSRGB();
          pixels.set(
            [c.r * 255, c.g * 255, c.b * 255, 255],
            (x + y * size) * 4
          );
        }
      }
      return new THREE.DataTexture(pixels, size, size);
    })
  );
  cube.colorSpace = THREE.SRGBColorSpace;
  cube.generateMipmaps = true;
  cube.minFilter = THREE.LinearMipmapLinearFilter;
  cube.needsUpdate = true;
  return cube;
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

type PropKind =
  | 'pine'
  | 'pineB'
  | 'birch'
  | 'chevron'
  | 'chalet'
  | 'bank'
  | 'rock'
  | 'rail'
  // Coast
  | 'palm'
  | 'agave'
  | 'duneGrass'
  | 'hut'
  | 'parasol'
  | 'parasolBlue'
  | 'tower'
  | 'fence'
  // City
  | 'lamp'
  | 'planter'
  | 'barrier'
  | 'block'
  | 'building'
  | 'tiledBuilding';
type Prop = {
  m: number;
  kind: PropKind;
  matrix: THREE.Matrix4;
  /** Per-instance colour (buildings and huts). */
  colour?: THREE.Color | undefined;
  shadow?: THREE.Matrix4 | undefined;
};
/** Props that are straight sections along the road (their ends are checked against it too). */
const SECTION: ReadonlySet<PropKind> = new Set([
  'rail',
  'fence',
  'barrier',
  'block',
]);

export const createGlView = (
  canvas: HTMLCanvasElement,
  track: Track,
  pal: Palette,
  dark: boolean,
  place: SceneId = 'alpine',
  aids: Aids = { line: true, bands: true, labels: true }
): GlView | null => {
  const look = sceneLook(place, dark);
  // City: a tunnel over part of one straight (`tunnelOf`; built further down).
  const tunnel = place === 'city' ? tunnelOf(track) : null;
  /** Within the tunnel's stretch (any lap), with `pad` metres either side. */
  const underTunnel = (m: number, pad: number): boolean => {
    if (!tunnel) return false;
    const lap = track.lapLen / S_PER_M;
    const p = ((m % lap) + lap) % lap;
    return p > tunnel.from - pad && p < tunnel.to + pad;
  };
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
  const horizon = new THREE.Color(look.horizon);
  const fogC = new THREE.Color(look.fog);
  scene.fog = new THREE.Fog(fogC, 95, 385);
  const startHeading = headingAt(0);
  const sunDir = new THREE.Vector3(-0.65, dark ? 0.37 : 0.8, 0.67)
    .applyAxisAngle(new THREE.Vector3(0, 1, 0), -startHeading)
    .normalize();
  const sky = new THREE.Mesh(
    keep(new THREE.SphereGeometry(1240, 24, 16)),
    keep(alpineSky(new THREE.Color(look.skyTop), horizon, sunDir, dark))
  );
  sky.frustumCulled = false;
  sky.renderOrder = -1;
  scene.add(sky);
  const hemi = new THREE.HemisphereLight(
    look.hemiSky,
    look.hemiGround,
    look.hemiI
  );
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(look.sun, look.sunI);
  sun.position.copy(sunDir);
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
  type RibbonEdge = {
    lateral: Edge;
    height: Edge;
    paint?: (m: number) => THREE.Color;
  };
  const ribbonGeometry = (
    paths: RibbonEdge[][],
    repeat: number
  ): THREE.BufferGeometry => {
    const stride = paths.reduce((n, path) => n + path.length, 0);
    const pos = new Float32Array((nSeg + 1) * stride * 3);
    const uv = new Float32Array((nSeg + 1) * stride * 2);
    const colors = paths[0]?.[0]?.paint && new Float32Array(pos.length);
    const idx: number[] = [];
    for (let k = 0; k <= nSeg; k++) {
      const m = mStart + k * STEP;
      let i = k * stride;
      for (const path of paths) {
        for (const [j, edge] of path.entries()) {
          const point = wp(m, edgeAt(edge.lateral, m), edgeAt(edge.height, m));
          point.toArray(pos, i * 3);
          uv.set([j / (path.length - 1), m / repeat], i * 2);
          if (colors) edge.paint?.(m).toArray(colors, i * 3);
          if (j < path.length - 1 && k < nSeg)
            idx.push(i, i + stride, i + 1, i + 1, i + stride, i + stride + 1);
          i++;
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    if (colors) g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return keep(g);
  };
  const ribbon = (
    left: Edge,
    right: Edge,
    repeat: number
  ): THREE.BufferGeometry =>
    ribbonGeometry(
      [
        [
          { lateral: left, height: 0 },
          { lateral: right, height: 0 },
        ],
      ],
      repeat
    );
  const tex = (t: THREE.CanvasTexture | null): THREE.CanvasTexture | null => {
    if (!t) return null;
    t.anisotropy = maxAniso;
    t.wrapS = THREE.ClampToEdgeWrapping;
    t.wrapT = THREE.RepeatWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    return keep(t);
  };
  const half = ROAD_HALF_M;
  const asphalt = (extra: boolean): THREE.CanvasTexture | null => {
    const width = extra ? 128 : 512;
    const pxM = width / (extra ? LANE_WIDTH_M + 0.3 : LANES * LANE_WIDTH_M);
    return tex(
      canvasTexture(width, 256, (c) => {
        const grit = makeRng(`asphalt:${track.seed}:${extra}`);
        c.fillStyle = dark ? '#343849' : '#4a5360';
        c.fillRect(0, 0, width, 256);
        // Longitudinal wear runs through the repeat. Its edges fade before the taper joins.
        for (let lane = 0; lane < (extra ? 1 : LANES); lane++) {
          for (const offset of [-0.74, 0.74]) {
            const x =
              (lane * LANE_WIDTH_M +
                LANE_WIDTH_M / 2 +
                offset +
                (extra ? 0.3 : 0)) *
              pxM;
            const gradient = c.createLinearGradient(x - 13, 0, x + 13, 0);
            gradient.addColorStop(0, 'transparent');
            gradient.addColorStop(0.5, 'rgba(10,15,22,0.13)');
            gradient.addColorStop(1, 'transparent');
            c.fillStyle = gradient;
            c.fillRect(x - 13, 0, 26, 256);
          }
        }
        for (const tone of [
          'rgba(220,230,240,0.047)',
          'rgba(12,18,24,0.077)',
        ]) {
          c.fillStyle = tone;
          for (let i = 0; i < width * 19; i++)
            c.fillRect(
              grit.int(width),
              grit.int(256),
              1 + grit.int(2),
              1 + grit.int(3)
            );
        }
        c.fillStyle = pal.lane;
        if (extra) c.fillRect(7, 0, 4, 256 / 3);
        else {
          for (let l = 1; l < LANES; l++) {
            const x = l * LANE_WIDTH_M * pxM;
            c.fillRect(x - 0.08 * pxM, 0, 0.16 * pxM, 256 / 3);
          }
          c.fillStyle = pal.edge;
          c.fillRect(2, 0, 0.2 * pxM, 256);
        }
      })
    );
  };
  const roadSurface = (
    map: THREE.Texture | null,
    bias: number,
    color = 0xffffff
  ) =>
    keep(
      new THREE.MeshBasicMaterial({
        map,
        color,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: bias,
        polygonOffsetUnits: bias,
      })
    );
  const roadMesh = new THREE.Mesh(
    ribbon(-half, half, 6),
    roadSurface(asphalt(false), -1)
  );
  const roadRight = (m: number) => half + extraAt(m);
  const extraMesh = new THREE.Mesh(
    ribbon((m) => half - (0.3 * extraAt(m)) / LANE_WIDTH_M, roadRight, 6),
    roadSurface(asphalt(true), -2)
  );
  // A single continuous edge line follows the full shoulder through both tapers.
  const rightPaint = new THREE.Mesh(
    ribbon(
      (m) =>
        roadRight(m) -
        THREE.MathUtils.lerp(0.2625, 0.26875, extraAt(m) / LANE_WIDTH_M),
      (m) =>
        roadRight(m) -
        THREE.MathUtils.lerp(0.0625, 0.10078, extraAt(m) / LANE_WIDTH_M),
      6
    ),
    roadSurface(null, -3, colour(pal.edge).getHex())
  );
  const kerbTex = tex(
    canvasTexture(4, 64, (c) => {
      c.fillStyle = pal.kerbA;
      c.fillRect(0, 0, 4, 32);
      c.fillStyle = dark ? '#dedfe9' : '#f1eee5';
      c.fillRect(0, 32, 4, 32);
    })
  );
  const kerbMat = keep(
    new THREE.MeshBasicMaterial({
      map: kerbTex,
      vertexColors: true,
      side: THREE.DoubleSide,
    })
  );
  const corners = track.segments.filter((g) => g.kind === 'corner');
  const bendWeight = (m: number): number => {
    const p = ((m % lapM) + lapM) % lapM;
    return Math.max(
      0,
      ...corners.map((g) => {
        const mid = (g.start + g.len / 2) / S_PER_M;
        const d =
          Math.min(Math.abs(p - mid), lapM - Math.abs(p - mid)) -
          g.len / (2 * S_PER_M);
        return 1 - THREE.MathUtils.smoothstep(d, 1, 14);
      })
    );
  };
  const shoulder = new THREE.Color(dark ? 0x62697c : 0x8795a3);
  kerbMat.onBeforeCompile = (shader) => {
    shader.uniforms.shoulder = { value: shoulder };
    shader.fragmentShader =
      'uniform vec3 shoulder;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        'diffuseColor.rgb = mix(shoulder, diffuseColor.rgb, vColor.r) * vColor.g;'
      );
  };
  const snowMat = keep(
    alpineSnow(
      new THREE.Color(look.groundBase),
      new THREE.Color(look.groundShade)
    )
  );
  const ribbons: THREE.Mesh[] = [roadMesh, extraMesh, rightPaint];
  const e = half + KERB_M;
  const vergeLat = (m: number, side: number, distance: number): number =>
    side * (e + distance) + (side > 0 ? extraAt(m) : 0);
  const snowOffsets = [0, 1.35, 7, 15, VERGE_M];
  const snowHeight = (m: number, row: number): number => {
    const { x, y: z } = pointAt(geo, m);
    const relief =
      Math.sin(x * 0.21 + z * 0.15) * 0.24 + Math.cos(z * 0.13) * 0.14;
    // Snow banks fall away; Coast has a low dune before the beach; City is a flat street.
    const rows =
      look.verge === 'sand'
        ? [-0.07, -0.14, 0.25 + relief * 1.6, -1.3 + relief, VALLEY_Y - hill(m)]
        : look.verge === 'street'
          ? [-0.07, -0.1, -0.13, -0.18, VALLEY_Y - hill(m)]
          : [-0.07, -0.22, -1.55 + relief, -2.95 + relief, VALLEY_Y - hill(m)];
    return rows[row]!;
  };
  const vergeHeight = (m: number, distance: number): number => {
    const row = snowOffsets.findIndex((d) => d > distance);
    if (row < 0) return VALLEY_Y;
    const t =
      (distance - snowOffsets[row - 1]!) /
      (snowOffsets[row]! - snowOffsets[row - 1]!);
    return (
      hill(m) +
      THREE.MathUtils.lerp(snowHeight(m, row - 1), snowHeight(m, row), t)
    );
  };
  const snowTones = (
    place === 'city' ? [0.54, 0.57, 0.75, 0.88, 1] : [0.63, 0.74, 1, 0.9, 1]
  ).map((v) => new THREE.Color().setScalar(v));
  const sides = [-1, 1];
  const kerbPaint =
    (shade: number) =>
    (m: number): THREE.Color =>
      new THREE.Color().setRGB(bendWeight(m), shade, 1);
  const kerbs = sides.map((side): RibbonEdge[] => {
    const edge = (m: number) => (side < 0 ? -half : roadRight(m));
    return [
      { lateral: edge, height: 0, paint: kerbPaint(1) },
      {
        lateral: (m) => edge(m) + side * 0.67,
        height: 0.045,
        paint: kerbPaint(1),
      },
      {
        lateral: (m) => vergeLat(m, side, 0),
        height: -0.07,
        paint: kerbPaint(0.72),
      },
    ];
  });
  const banks = sides.map((side) =>
    snowOffsets.map((distance, row): RibbonEdge => ({
      lateral: (m) => vergeLat(m, side, distance),
      height: (m) => snowHeight(m, row),
      paint: () => snowTones[row]!,
    }))
  );
  ribbons.push(
    new THREE.Mesh(ribbonGeometry(kerbs, 8), kerbMat),
    new THREE.Mesh(ribbonGeometry(banks, 50), snowMat)
  );
  if (place === 'city') {
    const stone = new THREE.Color(dark ? 0x777385 : 0xb5b0a7);
    const gutter = new THREE.Color(dark ? 0x535363 : 0x777a7b);
    const top = new THREE.Color(dark ? 0x92909b : 0xc6c0b5);
    const paths = sides.flatMap((side): RibbonEdge[][] => {
      const edge = (
        distance: number,
        height: number,
        colour: THREE.Color
      ): RibbonEdge => ({
        lateral: (m) => vergeLat(m, side, distance),
        height,
        paint: () => colour,
      });
      return [
        [
          edge(2.64, -0.084, gutter),
          edge(3.03, -0.084, gutter),
          edge(3.12, 0.105, top),
        ],
        [
          edge(3.12, 0.105, top),
          edge(5.43, 0.095, stone),
          edge(7.74, 0.075, stone),
        ],
        [edge(7.74, 0.075, stone), edge(7.85, -0.1, gutter)],
      ];
    });
    ribbons.push(
      new THREE.Mesh(ribbonGeometry(paths, 2), keep(pavementMaterial()))
    );
  }

  // ---- Tyre marks: the rubber today's accepted runs laid (plans/tyre-marks.md). ----
  // One lap of cells (2 m × 0.5 m) in a texture: red = the driven line, green = dark marks.
  const wearLv = dayWear();
  if (wearLv) {
    const w0 = latOf(WEAR_X0);
    const wSpan = ((WEAR_COLS * WEAR_COL_X) / 100) * LANE_WIDTH_M;
    const geo = ribbonGeometry(
      [
        [
          { lateral: -half, height: 0 },
          { lateral: roadRight, height: 0 },
        ],
      ],
      1
    );
    // Across: the road's edges on the wear grid (v is the distance, metres).
    const uv = geo.getAttribute('uv');
    for (let k = 0; k <= nSeg; k++) {
      const m = mStart + k * STEP;
      uv.setX(k * 2, (-half - w0) / wSpan);
      uv.setX(k * 2 + 1, (roadRight(m) - w0) / wSpan);
    }
    const data = new Uint8Array(wearLv.line.length * 4);
    for (let c = 0; c < wearLv.line.length; c++) {
      data[c * 4] = wearLv.line[c] ?? 0;
      data[c * 4 + 1] = wearLv.marks[c] ?? 0;
      data[c * 4 + 3] = 255;
    }
    const wearTex = keep(
      new THREE.DataTexture(data, WEAR_COLS, wearLv.rows, THREE.RGBAFormat)
    );
    wearTex.magFilter = THREE.LinearFilter;
    wearTex.minFilter = THREE.LinearFilter;
    wearTex.wrapT = THREE.RepeatWrapping;
    wearTex.needsUpdate = true;
    const fog = scene.fog;
    const wearMat = keep(
      new THREE.ShaderMaterial({
        uniforms: {
          wear: { value: wearTex },
          lapM: { value: lapM },
          gridM: { value: wearLv.rows * WEAR_ROW_M },
          cols: { value: WEAR_COLS },
          rubber: { value: colour(pal.rubber) },
          fogNear: { value: fog instanceof THREE.Fog ? fog.near : 95 },
          fogFar: { value: fog instanceof THREE.Fog ? fog.far : 385 },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          varying float vDepth;
          void main() {
            vUv = uv;
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vDepth = -mv.z;
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform sampler2D wear;
          uniform float lapM, gridM, cols;
          uniform vec3 rubber;
          uniform float fogNear, fogFar;
          varying vec2 vUv;
          varying float vDepth;
          float hash(float n) { return fract(sin(n) * 43758.5453); }
          void main() {
            vec4 w = texture2D(wear, vec2(vUv.x, mod(vUv.y, lapM) / gridM));
            // Marks are streaks along the road (a few per cell across), not a smear.
            float across = floor(vUv.x * cols * 5.0);
            float streak = 0.45 + 0.55 * hash(across);
            float grain = 0.8 + 0.2 * hash(across * 3.1 + floor(vUv.y * 2.5));
            float a = w.r * 0.26 + w.g * 0.6 * streak * grain;
            a *= 1.0 - smoothstep(fogNear, fogFar, vDepth);
            if (a < 0.004) discard;
            gl_FragColor = vec4(rubber, a);
          }
        `,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      })
    );
    const wearMesh = new THREE.Mesh(geo, wearMat);
    // Under everything else on the road: the painted line, hazards and live skids draw on top.
    wearMesh.renderOrder = -1;
    ribbons.push(wearMesh);
  }
  const ribbonIndices = ribbons.map((r) => r.geometry.index!.count / nSeg);
  for (const r of ribbons) {
    r.frustumCulled = false;
    scene.add(r);
  }

  // Include all rendered laps, since the sampled course need not close to the exact metre.
  const bounds = new THREE.Box3();
  const roadSamples: { p: THREE.Vector3; halfWidth: number }[] = [];
  for (let m = mStart; m <= mEnd; m += 2) {
    const p = wp(m, extraAt(m) / 2);
    roadSamples.push({ p, halfWidth: e + extraAt(m) / 2 });
    bounds.expandByPoint(p);
  }
  // Test the footprint against the swept shoulder, including neighboring straights and tapers.
  const clearsRoad = (p: THREE.Vector3, radius: number): boolean => {
    for (let i = 1; i < roadSamples.length; i++) {
      const a = roadSamples[i - 1]!;
      const b = roadSamples[i]!;
      const dx = b.p.x - a.p.x;
      const dz = b.p.z - a.p.z;
      const x = p.x - a.p.x;
      const z = p.z - a.p.z;
      const t = THREE.MathUtils.clamp(
        (x * dx + z * dz) / (dx * dx + dz * dz),
        0,
        1
      );
      const width = THREE.MathUtils.lerp(a.halfWidth, b.halfWidth, t);
      if ((x - t * dx) ** 2 + (z - t * dz) ** 2 < (width + radius) ** 2)
        return false;
    }
    return true;
  };
  const roadside = (
    m: number,
    side: number,
    distance: number
  ): THREE.Vector3 => {
    const p = wp(m, vergeLat(m, side, distance));
    p.y = vergeHeight(m, distance);
    return p;
  };
  const centre = bounds.getCenter(new THREE.Vector3());
  centre.y = VALLEY_Y;
  const innerRadius =
    Math.max(...roadSamples.map(({ p }) => p.distanceTo(centre))) +
    e +
    VERGE_M +
    18;
  const groundGeo = keep(new THREE.PlaneGeometry(2600, 2600));
  groundGeo.rotateX(-Math.PI / 2);
  groundGeo.setAttribute(
    'color',
    new THREE.Float32BufferAttribute(new Float32Array(12).fill(1), 3)
  );
  const ground: THREE.Mesh = new THREE.Mesh(groundGeo, snowMat);
  ground.position.copy(centre);
  scene.add(ground);
  const beach =
    place === 'coast' ? coastShore(centre, roadSamples, VERGE_M) : null;
  const surfMat =
    beach && look.water !== null ? keep(coastWater(look.water, dark)) : null;
  if (beach && surfMat) {
    ground.geometry = keep(beach.sand);
    const sea = new THREE.Mesh(keep(beach.sea), surfMat);
    sea.position.copy(centre);
    scene.add(sea);
  } else if (look.water !== null) {
    const shore = innerRadius + 26;
    const island = keep(new THREE.CircleGeometry(shore, 96));
    island.rotateX(-Math.PI / 2);
    island.setAttribute(
      'color',
      new THREE.Float32BufferAttribute(
        new Float32Array(island.getAttribute('position').count * 3).fill(1),
        3
      )
    );
    ground.geometry = island;
    const sea = new THREE.Mesh(
      keep(new THREE.PlaneGeometry(5000, 5000).rotateX(-Math.PI / 2)),
      keep(
        new THREE.MeshPhongMaterial({
          color: look.water,
          specular: dark ? 0x553344 : 0x8fb8cc,
          shininess: 28,
        })
      )
    );
    sea.position.copy(centre);
    sea.position.y -= 0.45;
    scene.add(sea);
  }
  const ridge = new THREE.Mesh(
    keep(
      alpineRidges(
        track.seed,
        centre,
        innerRadius,
        wp(0),
        startHeading,
        sunDir,
        fogC,
        look.ridge
      )
    ),
    keep(
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        fog: false,
        side: THREE.DoubleSide,
      })
    )
  );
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
    pine: new THREE.Color(0x243e38),
    pineHi: new THREE.Color(0x36554a),
    snow: colour(pal.pineSnow),
    trunk: colour(pal.trunk),
    post: colour(pal.post),
    edge: colour(pal.edge),
    chalet: new THREE.Color(dark ? 0x86543b : 0xa36946),
    roof: new THREE.Color(0x35404c),
    window: colour(pal.window),
    bank:
      place === 'alpine' ? colour(pal.snowA) : new THREE.Color(look.groundBase),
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
  const roofSlope = Math.atan2(1.7, 3.5);
  const gable = new THREE.Shape();
  gable.moveTo(-3, 0);
  gable.lineTo(3, 0);
  gable.lineTo(0, 1.46);
  gable.closePath();
  const gableGeo = new THREE.ExtrudeGeometry(gable, {
    depth: 8,
    bevelEnabled: false,
  });
  gableGeo.rotateY(Math.PI / 2);
  gableGeo.translate(-4, 3.45, 0);
  const chaletGeo = merged([
    tint(placed(new THREE.BoxGeometry(8.35, 1.5, 6.35), 0, -0.27, 0), C.roof),
    tint(placed(new THREE.BoxGeometry(8, 3.15, 6), 0, 1.875, 0), C.chalet),
    tint(gableGeo, C.chalet),
    ...[-1, 1].flatMap((side) => {
      const roof = new THREE.BoxGeometry(8.8, 0.23, 3.94).rotateX(
        side * roofSlope
      );
      const cap = new THREE.BoxGeometry(8.64, 0.15, 3.87).rotateX(
        side * roofSlope
      );
      return [
        tint(placed(roof, 0, 4.32, side * 1.75), C.roof),
        tint(placed(cap, 0, 4.5, side * 1.72), C.snow),
        tint(
          placed(
            new THREE.BoxGeometry(1.42, 1.14, 0.11),
            -2.02,
            2.06,
            side * 3.02
          ),
          C.roof
        ),
        tint(
          placed(
            new THREE.BoxGeometry(1.17, 0.86, 0.12),
            -2.02,
            2.06,
            side * 3.06
          ),
          C.window
        ),
        tint(
          placed(
            new THREE.BoxGeometry(1.13, 2.05, 0.11),
            1.4,
            1.47,
            side * 3.02
          ),
          C.trunk
        ),
      ];
    }),
  ]);
  const rockGeo = tint(
    placed(new THREE.IcosahedronGeometry(1, 0), 0, 0.26, 0, 1.35, 0.71, 0.92),
    new THREE.Color(place === 'coast' ? 0x968473 : dark ? 0x515b76 : 0x596a7d)
  );
  const railGeo = merged([
    tint(placed(new THREE.BoxGeometry(0.16, 0.24, 3), 0, 0.78, 0), C.roof),
    tint(placed(new THREE.BoxGeometry(0.19, 0.055, 3), 0, 0.88, 0), C.post),
    ...[-1.2, 1.2].map((z) =>
      tint(placed(new THREE.BoxGeometry(0.13, 0.95, 0.14), 0, 0.33, z), C.roof)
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
  const boardGeo = new THREE.PlaneGeometry(2.2, 1.3);
  const boardMat = keep(
    new THREE.MeshBasicMaterial({ map: chevTex, side: THREE.DoubleSide })
  );

  const props: Prop[] = [];
  const boards: Prop[] = [];
  {
    const prng = makeRng(`chase-props:${track.seed}`);
    type Template = {
      m: number;
      side: number;
      distance: number;
      kind: PropKind;
      size: number;
      yaw: number;
      radius?: number;
      /** Building dimensions across, up and along the street. */
      scale?: THREE.Vector3;
      colour?: THREE.Color;
    };
    const tmpl: Template[] = [];
    // The start approach stays open around the gantry and marshal hut. (City has buildings.)
    for (const side of place === 'city' ? [] : [-1, 1]) {
      for (
        let stand = 40 + prng.int(20);
        stand < lapM - 28;
        stand += 38 + prng.int(43)
      ) {
        const first = 6 + prng.int(7);
        const trees: PropKind[] =
          place === 'coast'
            ? ['palm', 'palm', 'agave', 'palm', 'agave']
            : ['pine', 'pineB', 'pine', 'pineB', 'birch'];
        const treeCount = 5 + prng.int(4);
        for (let k = 0; k < treeCount; k++) {
          const kind = trees[prng.int(trees.length)]!;
          tmpl.push({
            m: stand + k * 3.8 + prng.next() * 2,
            side,
            distance: first + prng.next() * 12,
            kind,
            size: 0.74 + prng.next() * (place === 'coast' ? 0.58 : 0.46),
            yaw: prng.next() * Math.PI * 2,
            radius: 2.6,
          });
        }
        if (prng.next() < 0.6)
          for (let k = 0; k < 3; k++)
            tmpl.push({
              m: stand - 9 + k * 2.7,
              side,
              distance: 4 + prng.next() * 4,
              kind: k === 2 ? 'bank' : 'rock',
              size: 0.55 + prng.next() * 0.55,
              yaw: prng.next() * Math.PI * 2,
              radius: k === 2 ? 3 : 1.6,
            });
        // Coast: a beach hut now and then, and parasols out toward the sea.
        if (place === 'coast') {
          const hutColours = [0x8bcbd9, 0xf2baaa, 0xf0dda0, 0xa2d3b8, 0xfff0db];
          if (prng.next() < 0.45)
            tmpl.push({
              m: stand + 14,
              side,
              distance: 11 + prng.next() * 4,
              kind: 'hut',
              size: 1,
              yaw: (side * Math.PI) / 2,
              radius: 3.4,
              colour: new THREE.Color(
                hutColours[prng.int(hutColours.length)] ?? 0xffffff
              ),
            });
          if (prng.next() < 0.5)
            for (let k = 0; k < 3; k++)
              tmpl.push({
                m: stand + 22 + k * 3.6,
                side,
                distance: 14 + prng.next() * 5,
                kind: k % 2 ? 'parasolBlue' : 'parasol',
                size: 1,
                yaw: prng.next() * Math.PI * 2,
                radius: 1.6,
              });
        }
      }
    }
    const hut = [1, -1]
      .flatMap((side) =>
        [18, 12, 24, -10].map((m): Template => ({
          m: (m + lapM) % lapM,
          side,
          distance: 7.8,
          kind: place === 'coast' ? 'tower' : 'chalet',
          size: 1,
          yaw: place === 'coast' ? (side * Math.PI) / 2 : Math.PI / 2,
          radius: 5.5,
        }))
      )
      .find((t) => clearsRoad(roadside(t.m, t.side, t.distance), t.radius!));
    if (hut && place !== 'city') tmpl.push(hut);
    if (place === 'coast') {
      const dunes = makeRng(`coast-dunes:${track.seed}`);
      for (const side of [-1, 1]) {
        for (let m = 2 + dunes.int(7); m < lapM - 2; m += 7 + dunes.int(8)) {
          const distance = 4.8 + dunes.next() * 12;
          for (let i = 0; i < 2; i++)
            tmpl.push({
              m: m + i * 1.4,
              side,
              distance: distance + dunes.next() * 1.8,
              kind: 'duneGrass',
              size: 0.7 + dunes.next() * 0.75,
              yaw: dunes.next() * Math.PI * 2,
              radius: 1.25,
            });
        }
      }
      const groveSide = hut?.side === -1 ? 1 : -1;
      for (const [m, distance, size] of [
        [4, 8.6, 1.08],
        [10, 12.2, 0.82],
        [25, 10.1, 1.23],
      ]) {
        tmpl.push({
          m: m!,
          side: groveSide,
          distance: distance!,
          size: size!,
          kind: 'palm',
          yaw: dunes.next() * Math.PI * 2,
          radius: 3.6,
        });
      }
    }
    const openingBend = corners[0];
    if (openingBend && place !== 'city') {
      const side = openingBend.dir === 'R' ? -1 : 1;
      const start = openingBend.start / S_PER_M;
      for (let i = 0; i < 5; i++)
        tmpl.push({
          m: start - 9 + i * 5.2,
          side,
          distance: 19 + prng.next() * 5,
          kind: place === 'coast' ? 'palm' : i % 2 ? 'pine' : 'pineB',
          size: 0.8 + prng.next() * 0.32,
          yaw: prng.next() * Math.PI * 2,
          radius: 2.65,
        });
    }
    for (const g of corners) {
      const start = g.start / S_PER_M;
      const end = (g.start + g.len) / S_PER_M;
      const side = g.dir === 'R' ? -1 : 1;
      for (let m = start - 14; m < end - 4; m += 7)
        tmpl.push({
          m,
          side,
          distance: 0.9,
          kind: 'chevron',
          size: g.dir === 'R' ? 1 : -1,
          yaw: 0,
        });
      if (g.len / S_PER_M < 15 || place === 'city') continue;
      for (let m = start + 2; m < Math.min(end - 2, start + 23); m += 3.1)
        tmpl.push({
          m,
          side,
          distance: 2.15,
          kind: place === 'coast' ? 'fence' : 'rail',
          size: 1,
          yaw: 0,
          radius: 0.42,
        });
    }
    if (place === 'city') {
      // A street circuit (its own random stream): barriers all the way round, just past the
      // furthest a car can run wide (red-and-white blocks through the corners), a pavement with
      // lamps and planters, then buildings: a row on the street and a taller row behind.
      const crng = makeRng(`city-props:${track.seed}`);
      const inCorner = (m: number): boolean =>
        corners.some(
          (g) =>
            m > g.start / S_PER_M - 6 && m < (g.start + g.len) / S_PER_M + 6
        );
      const facades = [
        0xe3cfb1, 0xcd967a, 0xe5c48e, 0xa6bcc0, 0xd6ad9e, 0xa9b8a1, 0xe6ded0,
        0xc2a182,
      ];
      for (const side of [-1, 1]) {
        for (let m = 1.5; m < lapM - 1.5; m += 3)
          tmpl.push({
            m,
            side,
            distance: 2.8,
            kind: inCorner(m) ? 'block' : 'barrier',
            size: 1,
            yaw: 0,
            radius: 0.42,
          });
        for (let m = 8 + crng.int(10); m < lapM - 8; m += 26 + crng.int(8))
          if (!underTunnel(m, 3))
            tmpl.push({
              m,
              side,
              distance: 3.75,
              kind: 'lamp',
              size: 1,
              yaw: side > 0 ? 0 : Math.PI,
              radius: 0.5,
            });
        for (let m = 20 + crng.int(15); m < lapM - 8; m += 38 + crng.int(20))
          if (!underTunnel(m, 3))
            tmpl.push({
              m,
              side,
              distance: 5.55,
              kind: 'planter',
              size: 0.9 + crng.next() * 0.25,
              yaw: crng.next() * Math.PI * 2,
              radius: 1.6,
            });
        const rows = [
          { front: 7.8, min: 8.5, storeys: 4, depth: 6.8 },
          { front: 21, min: 14.5, storeys: 5, depth: 9.5 },
        ];
        for (const { front, min, storeys, depth } of rows)
          for (let m = crng.next() * 6; m < lapM;) {
            const w = 7.5 + crng.next() * 7.5;
            const d = depth + crng.next() * 3.7;
            const h = min + crng.int(storeys) * 3;
            tmpl.push({
              m: m + w / 2,
              side,
              distance: front + d / 2 + crng.next() * 1.65,
              kind:
                crng.next() < (front < 10 ? 0.64 : 0.31)
                  ? 'tiledBuilding'
                  : 'building',
              size: 1,
              yaw: 0,
              radius: 2.4,
              scale: new THREE.Vector3(d, h, w),
              colour: new THREE.Color(
                facades[crng.int(facades.length)] ?? 0xe9dcc4
              ),
            });
            m += w + 1.45 + crng.next() * 3;
          }
      }
    }
    // Choose fixtures once, and use the same positions and orientations relative to each lap.
    const positions = (t: Template, m: number) => {
      const p = roadside(m, t.side, t.distance);
      const yaw = -headingAt(m) + t.yaw;
      return { p, yaw };
    };
    const shadowOf = (
      t: Template,
      m: number,
      p: THREE.Vector3
    ): THREE.Matrix4 | undefined => {
      if (place !== 'coast') return;
      const size =
        t.kind === 'palm'
          ? 3.0
          : t.kind === 'hut' || t.kind === 'tower'
            ? 5.2
            : t.kind === 'rock' || t.kind === 'agave'
              ? 1.65
              : 0;
      if (!size) return;
      const at = (move: number, across: number): THREE.Vector3 =>
        roadside(m + move, t.side, t.distance + across);
      const along = at(0.65, 0).sub(at(-0.65, 0));
      const across = at(0, 0.65).sub(at(0, -0.65));
      const normal = along.cross(across).normalize();
      if (normal.y < 0) normal.negate();
      const up = new THREE.Vector3(0, 1, 0);
      const facing = new THREE.Quaternion()
        .setFromUnitVectors(up, normal)
        .multiply(
          new THREE.Quaternion().setFromAxisAngle(
            up,
            Math.atan2(sunDir.x, sunDir.z)
          )
        );
      const center = p.clone().addScaledVector(normal, 0.055);
      return new THREE.Matrix4().compose(
        center,
        facing,
        new THREE.Vector3(size, 1, size * 1.21).multiplyScalar(t.size)
      );
    };
    for (const t of tmpl) {
      const copies = [-1, 0, 1, 2, 3]
        .map((lap) => t.m + lap * lapM)
        .filter((m) => m >= mStart + 2 && m <= mEnd - 2);
      if (
        t.radius !== undefined &&
        copies.some((m) => {
          const { p, yaw } = positions(t, m);
          const r = t.radius!;
          if (!clearsRoad(p, r)) return true;
          if (t.scale) {
            const across = new THREE.Vector3(
              Math.cos(yaw),
              0,
              -Math.sin(yaw)
            ).multiplyScalar(t.scale.x * 0.54);
            const along = new THREE.Vector3(
              Math.sin(yaw),
              0,
              Math.cos(yaw)
            ).multiplyScalar(t.scale.z * 0.54);
            return [-1, 0, 1].some((x) =>
              [-1, 0, 1].some(
                (z) =>
                  (x !== 0 || z !== 0) &&
                  !clearsRoad(
                    p
                      .clone()
                      .addScaledVector(across, x)
                      .addScaledVector(along, z),
                    r
                  )
              )
            );
          }
          if (!SECTION.has(t.kind)) return false;
          // The beam is straight even where the verge curves. Check its actual endpoints.
          const axis = new THREE.Vector3(
            Math.sin(yaw) * 1.5,
            0,
            Math.cos(yaw) * 1.5
          );
          return (
            !clearsRoad(p.clone().add(axis), r) ||
            !clearsRoad(p.clone().sub(axis), r)
          );
        })
      )
        continue;
      for (const m of copies) {
        const { p, yaw } = positions(t, m);
        const q = new THREE.Quaternion().setFromEuler(
          new THREE.Euler(0, yaw, 0)
        );
        const matrix = new THREE.Matrix4();
        if (t.kind === 'chevron') {
          matrix.compose(p, q, new THREE.Vector3(t.size, 1, 1));
          boards.push({ m, kind: t.kind, matrix });
        } else {
          const shadow = shadowOf(t, m, p);
          p.y += t.scale
            ? -0.6
            : SECTION.has(t.kind) || t.kind === 'chalet' || t.kind === 'hut'
              ? -0.06
              : t.kind === 'lamp' || t.kind === 'planter'
                ? 0.17
                : t.kind === 'duneGrass'
                  ? -0.07 * t.size
                  : -0.22 * t.size;
          matrix.compose(
            p,
            q,
            t.scale ?? new THREE.Vector3().setScalar(t.size)
          );
          props.push({ m, kind: t.kind, matrix, colour: t.colour, shadow });
        }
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
    const im = keep(new THREE.InstancedMesh(keep(g), mat, n));
    im.count = 0;
    im.frustumCulled = false;
    scene.add(im);
    return im;
  };
  const propMat = lit();
  const thinPropMat = new Set<PropKind>([
    'palm',
    'agave',
    'duneGrass',
    'parasol',
    'parasolBlue',
  ]);
  const foliage = place === 'coast' ? lit({ side: THREE.DoubleSide }) : propMat;
  // Only the kinds this scene uses get a mesh (an empty one would still cost a draw call).
  const used = new Set<PropKind>([...props.map((p) => p.kind), 'chevron']);
  const makers: Record<PropKind, () => [THREE.BufferGeometry, number]> = {
    pine: () => [pineGeo, 300],
    pineB: () => [pineGeo.clone(), 200],
    birch: () => [birchGeo, 120],
    chalet: () => [chaletGeo, 8],
    bank: () => [bankGeo, 80],
    chevron: () => [postGeo, 80],
    rock: () => [rockGeo, 80],
    rail: () => [railGeo, 160],
    palm: () => [palmGeometry(), 300],
    agave: () => [agaveGeometry(), 160],
    duneGrass: () => [duneGrassGeometry(), 200],
    hut: () => [hutGeometry(), 30],
    parasol: () => [parasolGeometry(), 60],
    parasolBlue: () => [parasolGeometry(true), 60],
    tower: () => [towerGeometry(), 8],
    fence: () => [fenceGeometry(), 160],
    lamp: () => [lampGeometry(), 80],
    planter: () => [planterGeometry(), 60],
    barrier: () => [barrierGeometry(), 520],
    block: () => [blockGeometry(), 260],
    building: () => [buildingGeometry(), 260],
    tiledBuilding: () => [buildingGeometry(true), 260],
  };
  const pools: Partial<Record<PropKind, THREE.InstancedMesh>> = {};
  const buildingMat = place === 'city' ? keep(buildingMaterial(dark)) : null;
  for (const kind of used) {
    const [g, n] = makers[kind]();
    const im = instanced(
      g,
      (kind === 'building' || kind === 'tiledBuilding') && buildingMat
        ? buildingMat
        : thinPropMat.has(kind)
          ? foliage
          : propMat,
      n
    );
    // Kinds coloured per instance get their colour buffer from the start (one shader).
    if (props.some((p) => p.kind === kind && p.colour))
      for (let i = 0; i < n; i++) im.setColorAt(i, new THREE.Color(1, 1, 1));
    pools[kind] = im;
  }
  // Models from the packs replace the drawn shapes as they arrive (shared by every view: not ours
  // to dispose). Alpine only: they're snowy pines, birches and banks.
  if (place === 'alpine')
    void loadProps().then((geos) => {
      const swaps: [
        THREE.InstancedMesh | undefined,
        THREE.BufferGeometry | undefined,
      ][] = [
        [pools.pine, geos.pine],
        [pools.pineB, geos.pineB],
        [pools.birch, geos.birch],
        [pools.bank, geos.bank],
      ];
      for (const [im, g] of swaps) if (im && g) im.geometry = g;
    });
  // Coast: a lighthouse on the shore, off the end of the start straight's far side.
  if (beach) {
    const out = wp(0, 54)
      .sub(centre)
      .addScaledVector(
        new THREE.Vector3(Math.sin(startHeading), 0, -Math.cos(startHeading)),
        170
      )
      .setY(0)
      .normalize();
    const lh = new THREE.Mesh(keep(lighthouseGeometry()), propMat);
    lh.position
      .copy(centre)
      .addScaledVector(out, beach.shoreAt(Math.atan2(out.z, out.x)) - 8);
    lh.position.y = VALLEY_Y - 0.2;
    lh.scale.setScalar(0.52);
    scene.add(lh);
  }
  const boardPool = instanced(boardGeo, boardMat, 80);
  const boardOffset = new THREE.Matrix4().makeTranslation(0, 1.95, 0);
  const tmpM = new THREE.Matrix4();
  const fillProps = (m0: number, m1: number): void => {
    for (const im of Object.values(pools)) im.count = 0;
    if (propShadows) propShadows.count = 0;
    for (const p of props) {
      if (p.m < m0) continue;
      if (p.m > m1) break;
      const im = pools[p.kind];
      if (!im || im.count >= im.instanceMatrix.count) continue;
      im.setMatrixAt(im.count, p.matrix);
      if (p.colour) im.setColorAt(im.count, p.colour);
      im.count++;
      if (
        p.shadow &&
        propShadows &&
        propShadows.count < propShadows.instanceMatrix.count
      )
        propShadows.setMatrixAt(propShadows.count++, p.shadow);
    }
    boardPool.count = 0;
    const posts = pools.chevron;
    for (const b of boards) {
      if (b.m < m0) continue;
      if (b.m > m1) break;
      if (!posts || boardPool.count >= boardPool.instanceMatrix.count) break;
      posts.setMatrixAt(posts.count, b.matrix);
      posts.count++;
      tmpM.multiplyMatrices(b.matrix, boardOffset);
      boardPool.setMatrixAt(boardPool.count, tmpM);
      boardPool.count++;
    }
    for (const im of [...Object.values(pools), boardPool]) {
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
    if (propShadows) propShadows.instanceMatrix.needsUpdate = true;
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
  const banner = canvasTexture(384, 64, (c) => {
    c.fillStyle = '#283744';
    c.fillRect(0, 0, 384, 64);
    c.fillStyle = '#8293a1';
    c.fillRect(0, 0, 384, 3);
    c.fillRect(0, 61, 384, 3);
    c.fillStyle = '#f1f3eb';
    c.font = '800 43px system-ui, sans-serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText('SLIPSTREAM', 192, 34);
  });
  if (banner) keep(banner);
  const bannerMat = keep(
    new THREE.MeshBasicMaterial({ map: banner, side: THREE.DoubleSide })
  );
  const plaqueGeo = keep(new THREE.PlaneGeometry(7.1, 1.18));
  const gantryMat = lit();
  const gantryM = 1;
  const left = -e - 2.3;
  const right = e + 2.3 + extraAt(gantryM);
  const span = right - left;
  const mid = (right + left) / 2;
  const beamY = 6.1;
  const fixture = keep(
    merged([
      tint(
        placed(new THREE.BoxGeometry(span + 0.55, 0.42, 0.39), mid, beamY, 0),
        C.roof
      ),
      ...[-1, 1].map((side) =>
        tint(
          placed(
            new THREE.BoxGeometry(0.66, 0.22, 0.46),
            mid + side * 4.5,
            beamY - 0.29,
            0
          ),
          new THREE.Color(0x252b34)
        )
      ),
    ])
  );
  const leg = keep(tint(new THREE.BoxGeometry(0.32, 1, 0.38), C.roof));
  const footing = keep(tint(new THREE.BoxGeometry(0.65, 0.47, 0.66), C.post));
  for (let lap = -1; lap <= 3; lap++) {
    const m = lap * lapM;
    const line = decal(m, m + 2, -half, half, chequer, 0.03, 1);
    scene.add(line);
    fixed.push({ m, obj: line });

    const centreM = m + gantryM;
    const p = wp(centreM);
    const yaw = -headingAt(centreM);
    const axis = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    const feet = [left, right].map((lat) =>
      p.clone().addScaledVector(axis, lat)
    );
    if (feet.some((foot) => !clearsRoad(foot, 0.51))) continue;
    const g = new THREE.Group();
    g.add(new THREE.Mesh(fixture, gantryMat));
    const plaque = new THREE.Mesh(plaqueGeo, bannerMat);
    plaque.position.set(mid, beamY, 0.225);
    g.add(plaque);
    for (const lat of [left, right]) {
      const base = vergeHeight(centreM, 2.3) - p.y;
      const post = new THREE.Mesh(leg, gantryMat);
      post.scale.y = beamY - base;
      post.position.set(lat, (beamY + base) / 2, 0);
      const foot = new THREE.Mesh(footing, gantryMat);
      foot.position.set(lat, base + 0.08, 0);
      g.add(post, foot);
    }
    g.position.copy(p);
    g.rotation.y = yaw;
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
  // (Not on a Hard day: you find the line yourself.)
  for (const g of aids.line ? racingLines(track).guides : []) {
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
  const shadowTex = canvasTexture(64, 64, (c) => {
    const g = c.createRadialGradient(32, 32, 4, 32, 32, 32);
    g.addColorStop(0, 'rgba(7,11,18,0.65)');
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
  const shadowGeo = keep(new THREE.PlaneGeometry().rotateX(-Math.PI / 2));
  const propShadows =
    place === 'coast' && shadowTex
      ? instanced(
          shadowGeo.clone(),
          keep(
            new THREE.MeshBasicMaterial({
              map: shadowTex,
              transparent: true,
              depthWrite: false,
              opacity: dark ? 0.5 : 0.64,
            })
          ),
          200
        )
      : null;
  const groundShadow = (width: number, length: number): THREE.Mesh => {
    const shadow = new THREE.Mesh(shadowGeo, shadowMat);
    shadow.scale.set(width, 1, length);
    shadow.position.y = 0.04;
    return shadow;
  };
  /**
   * Draw the front surface into the depth buffer before tinting a faded object.
   * This keeps its rear faces and inset details from showing through.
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
  // Hazards: oil and cones.
  const oilMat = decalMat(canvasTexture(256, 512, (c) => paintOil(c, pal.oil)));
  const coneGeo = keep(coneGeometry(colour(pal.cone)));
  const coneMat = lit({ flatShading: false });
  const coneAt = (m: number, lat: number, yaw: number): THREE.Mesh => {
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.position.copy(wp(m, lat, 0.015));
    cone.rotation.y = -headingAt(m) + yaw;
    return cone;
  };
  for (let lap = -1; lap <= 3; lap++)
    for (const hz of track.hazards) {
      if (!hazardOn(hz, lap)) continue;
      const m = lap * lapM + hz.at / S_PER_M;
      const lat = latOf(hz.lane * 100);
      if (hz.kind === 'oil') {
        const to = m + hz.len / S_PER_M;
        const d = decal(m, to, lat - 1.6, lat + 1.6, oilMat, 0.04, 6);
        scene.add(d);
        fixed.push({ m, to, obj: d });
      } else {
        const g = new THREE.Group();
        const layout = [
          [0, -1.2, -0.16],
          [0, 0, 0.08],
          [0, 1.2, 0.25],
          [1, -0.6, 0.2],
          [1, 0.6, -0.24],
        ] as const;
        for (const [dm, dl, yaw] of layout)
          g.add(coneAt(m + dm, lat + dl, yaw));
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
        g.add(coneAt(at + k * 2, out + ((inn - out) * k) / 5, 0));
      }
      if (sp.kind === 'narrow') {
        const to = lap * lapM + sp.to / S_PER_M;
        end = to;
        for (let m = at + 14; m < to; m += 5) {
          g.add(coneAt(m, inn, 0));
        }
        const d = decal(at, to, lat - 1.8, lat + 1.8, hatch, 0.035, 6);
        scene.add(d);
        fixed.push({ m: at, to, obj: d });
      }
      scene.add(g);
      fixed.push({ m: at, to: end, obj: g });
    }
  // Gold item boxes float above their shadows. While carrying an item, fade the box shell.
  const crateMat = lit({ flatShading: false });
  const crateFaded = lit({
    flatShading: false,
    transparent: true,
    opacity: 0.35,
    depthWrite: false,
    depthFunc: THREE.EqualDepth,
  });
  const crateGeo = keep(crateGeometry(colour(pal.crate), colour(pal.crateHi)));
  type CrateObj = {
    m: number;
    group: THREE.Group;
    shell: THREE.Group;
    mesh: THREE.Mesh;
    depth: THREE.Mesh;
    shadow: THREE.Mesh;
  };
  const crates: CrateObj[] = [];
  for (let lap = -1; lap <= 3; lap++)
    for (const cr of track.crates)
      for (const l of cr.lanes) {
        const m = lap * lapM + cr.at / S_PER_M;
        const group = new THREE.Group();
        const shell = new THREE.Group();
        const mesh = new THREE.Mesh(crateGeo, crateMat);
        const depth = new THREE.Mesh(crateGeo, depthOnly);
        const shadow = groundShadow(2.9, 3);
        depth.renderOrder = FADE_DEPTH;
        depth.visible = false;
        shell.add(mesh, depth);
        group.add(shell, shadow);
        group.position.copy(wp(m, latOf(l * 100)));
        scene.add(group);
        crates.push({ m, group, shell, mesh, depth, shadow });
        fixed.push({ m, obj: group });
      }
  // ---- City: a tunnel over part of one straight (`tunnelOf`), with the town built over it. ----
  const TUNNEL_H = 7.2;
  if (tunnel) {
    const concrete = lit({ flatShading: true, side: THREE.DoubleSide });
    const lampMat = keep(new THREE.MeshBasicMaterial({ color: 0xffe2a6 }));
    const wallC = new THREE.Color(dark ? 0x797777 : 0xa39e92);
    const shellC = new THREE.Color(dark ? 0x898185 : 0xb1a699);
    const tileC = new THREE.Color(0x35646a);
    const railC = new THREE.Color(0xb2b1a1);
    const frameC = new THREE.Color(0x6a8081);
    const housingC = new THREE.Color(0x555c60);
    const roofGeometry = pools.building?.geometry ?? keep(buildingGeometry());
    /** A strip along the road between m0 and m1 through (lateral, up) points, as triangles. */
    const strip = (
      m0: number,
      m1: number,
      path: (m: number) => [number, number][],
      c: THREE.Color
    ): THREE.BufferGeometry => {
      const pos: number[] = [];
      const n = Math.max(2, Math.ceil((m1 - m0) / 2));
      for (let k = 0; k < n; k++) {
        const a = m0 + ((m1 - m0) * k) / n;
        const b = m0 + ((m1 - m0) * (k + 1)) / n;
        const pa = path(a).map(([l, u]) => wp(a, l, u));
        const pb = path(b).map(([l, u]) => wp(b, l, u));
        for (let i = 0; i + 1 < pa.length; i++) {
          const q = [
            pa[i]!,
            pb[i]!,
            pa[i + 1]!,
            pa[i + 1]!,
            pb[i]!,
            pb[i + 1]!,
          ];
          for (const v of q) pos.push(v.x, v.y, v.z);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.computeVertexNormals();
      return tint(g, c);
    };
    const left = -half - KERB_M - 3.4;
    const right = (m: number): number => roadRight(m) + KERB_M + 3.4;
    const inner = (m: number): [number, number][] => [
      [left, -0.1],
      [left, TUNNEL_H - 0.65],
      [left + 0.74, TUNNEL_H],
      [right(m) - 0.74, TUNNEL_H],
      [right(m), TUNNEL_H - 0.65],
      [right(m), -0.1],
    ];
    const outer = (m: number): [number, number][] => [
      [left - 1.2, -0.1],
      [left - 1.2, TUNNEL_H + 1.87],
      [left - 1.2, TUNNEL_H + 2.6],
      [right(m) + 1.2, TUNNEL_H + 2.6],
      [right(m) + 1.2, TUNNEL_H + 1.87],
      [right(m) + 1.2, -0.1],
    ];
    for (let lap = -1; lap <= 3; lap++) {
      const m0 = tunnel.from + lap * lapM;
      const m1 = tunnel.to + lap * lapM;
      if (m1 < mStart || m0 > mEnd) continue;
      const parts: THREE.BufferGeometry[] = [
        strip(m0, m1, inner, wallC),
        strip(m0, m1, outer, shellC),
      ];
      for (const side of [-1, 1]) {
        const wall = (m: number): number =>
          side < 0 ? left + 0.027 : right(m) - 0.027;
        parts.push(
          strip(
            m0,
            m1,
            (m) => [
              [wall(m), 0.05],
              [wall(m), 1.28],
            ],
            tileC
          ),
          strip(
            m0,
            m1,
            (m) => [
              [wall(m), 1.28],
              [wall(m), 1.4],
            ],
            railC
          )
        );
      }
      // The portal's recessed rim follows the chamfer around the opening.
      for (const at of [m0, m1]) {
        const face = (
          innerEdge: THREE.Vector3[],
          outerEdge: THREE.Vector3[],
          colour: THREE.Color
        ): THREE.BufferGeometry => {
          const pos: number[] = [];
          for (let i = 0; i + 1 < innerEdge.length; i++) {
            for (const v of [
              innerEdge[i]!,
              outerEdge[i]!,
              innerEdge[i + 1]!,
              innerEdge[i + 1]!,
              outerEdge[i]!,
              outerEdge[i + 1]!,
            ])
              pos.push(v.x, v.y, v.z);
          }
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
          g.computeVertexNormals();
          return tint(g, colour);
        };
        const line = inner(at);
        const rim = line.map(([l, u], i) =>
          wp(
            at + (at === m0 ? -0.08 : 0.08),
            l + (i < 3 ? -0.31 : 0.31),
            u + (i === 0 || i === 5 ? 0 : 0.33)
          )
        );
        parts.push(
          face(
            line.map(([l, u]) => wp(at, l, u)),
            rim,
            frameC
          ),
          face(
            rim,
            outer(at).map(([l, u]) => wp(at, l, u)),
            shellC
          )
        );
        for (const side of [-1, 1]) {
          const pillar = wp(
            at,
            side < 0 ? left - 0.84 : right(at) + 0.84,
            3.32
          );
          parts.push(
            tint(
              new THREE.BoxGeometry(0.23, 6.82, 0.31)
                .rotateY(-headingAt(at))
                .translate(...pillar.toArray()),
              railC
            )
          );
        }
      }
      const group = new THREE.Group();
      const lamps: THREE.BufferGeometry[] = [];
      for (let m = m0 + 3; m < m1 - 2; m += 5)
        for (const l of [-3.2, 3.2]) {
          const p = wp(m, l, TUNNEL_H - 0.18);
          const yaw = -headingAt(m);
          parts.push(
            tint(
              new THREE.BoxGeometry(0.64, 0.16, 1.78)
                .rotateY(yaw)
                .translate(p.x, p.y + 0.07, p.z),
              housingC
            )
          );
          lamps.push(
            new THREE.BoxGeometry(0.43, 0.055, 1.5)
              .rotateY(yaw)
              .translate(p.x, p.y, p.z)
          );
        }
      group.add(new THREE.Mesh(keep(merged(parts)), concrete));
      if (lamps.length) group.add(new THREE.Mesh(keep(merged(lamps)), lampMat));
      // The town over the top: a few buildings on the slab.
      if (buildingMat) {
        const facade = [0xe3cfb1, 0xcd967a, 0xe5c48e, 0xa6bcc0];
        const buildings = keep(
          new THREE.InstancedMesh(roofGeometry, buildingMat, 6)
        );
        buildings.count = 0;
        const up = new THREE.Vector3(0, 1, 0);
        for (let k = 0, m = m0 + 4; m < m1 - 6; k++) {
          const w = Math.min(m1 - 2 - m, 9 + (k % 3) * 3);
          const mid = m + w / 2;
          const p = wp(mid, (left + right(mid)) / 2, TUNNEL_H + 2.6);
          const across = right(mid) - left;
          buildings.setMatrixAt(
            k,
            new THREE.Matrix4().compose(
              p,
              new THREE.Quaternion().setFromAxisAngle(up, -headingAt(mid)),
              new THREE.Vector3(across * 0.9, 8 + (k % 2) * 6, w)
            )
          );
          buildings.setColorAt(k, new THREE.Color(facade[k % facade.length]!));
          buildings.count++;
          m += w + 1;
        }
        group.add(buildings);
      }
      scene.add(group);
      fixed.push({ m: m0 - 10, to: m1 + 10, obj: group });
    }
  }
  /** Inside (or about to enter) the tunnel at race metre m: 1, else 0. */
  const inTunnel = (m: number, before: number): number => {
    if (!tunnel) return 0;
    const p = ((m % lapM) + lapM) % lapM;
    return p > tunnel.from - before && p < tunnel.to + 1 ? 1 : 0;
  };
  let tunnelDim = 0;
  const baseHemi = hemi.intensity;
  const baseSun = sun.intensity;
  fixed.sort((a, b) => a.m - b.m);

  // Pool the road traps. Share a light material between traps with the same owner.
  const trapParts = trapGeometry(colour(pal.trap));
  const trapBody = keep(trapParts.body);
  const trapLights = keep(trapParts.lights);
  const trapMat = lit({ flatShading: false });
  const trapGlow = colour(pal.trap).lerp(colour(pal.trapHi), 0.2);
  const trapMineGlow = colour(pal.trapHi).lerp(colour(pal.trap), 0.17);
  const trapLightMat = keep(new THREE.MeshBasicMaterial({ color: trapGlow }));
  const trapMineMat = keep(
    new THREE.MeshBasicMaterial({ color: trapMineGlow })
  );
  type TrapObj = { group: THREE.Group; lights: THREE.Mesh };
  const traps: TrapObj[] = [];
  // Dropped oil: a slick on the road (the track's oil, smaller).
  const oilDropGeo = keep(new THREE.PlaneGeometry(2.6, 3.6));
  oilDropGeo.rotateX(-Math.PI / 2);
  const oilDrops: THREE.Mesh[] = [];

  // ---- Cars: low-poly, front toward −z, origin at the middle of the car on the road. ----
  type WheelObj = { pivot: THREE.Group; radius: number };
  type CarObj = {
    g: THREE.Group;
    body: THREE.MeshPhongMaterial;
    decal: DecalUniforms;
    geos: CarGeos;
    head: THREE.MeshBasicMaterial;
    tail: THREE.MeshBasicMaterial;
    /** Every material of the car, faded together when it's see-through. */
    fade: THREE.Material[];
    /** Its coloured parts, and their depth-only twins (shown while it's see-through). */
    parts: THREE.Mesh[];
    depth: THREE.Mesh[];
    wheels: WheelObj[];
    shadow: THREE.Mesh;
    colourKey: string;
    model: CarModelId;
  };
  const carL = CAR_LEN / S_PER_M;
  /** Each model's geometry, shared by every view; null until its file has loaded. */
  const geosOf = (id: CarModelId): CarGeos | null => carGeos(id);
  const reflections = keep(carReflections(dark));
  const detailMat = keep(
    new THREE.MeshPhongMaterial({
      vertexColors: true,
      specular: 0x202328,
      shininess: 28,
    })
  );
  const glassMat = keep(
    new THREE.MeshBasicMaterial({
      color: colour(pal.glass).multiplyScalar(0.7),
      vertexColors: true,
      envMap: reflections,
      combine: THREE.MixOperation,
      reflectivity: dark ? 0.12 : 0.14,
    })
  );
  const headMat = keep(
    new THREE.MeshBasicMaterial({ color: colour(pal.headlight) })
  );
  // From the shaded lower edge to a warm internal reflector and the lens's upper lip.
  const lensRows = [
    [153, 85, 100],
    [204, 139, 151],
    [224, 172, 181],
    [229, 188, 180],
    [235, 190, 166],
    [255, 242, 192],
    [240, 218, 183],
    [177, 108, 120],
  ];
  const lensMap = keep(
    new THREE.DataTexture(
      new Uint8Array(lensRows.flatMap((rgb) => [...rgb, 255])),
      1,
      lensRows.length
    )
  );
  lensMap.magFilter = lensMap.minFilter = THREE.LinearFilter;
  lensMap.needsUpdate = true;
  const runningLight = colour(pal.tail).multiplyScalar(1.54);
  const brakeLight = colour(pal.brake);
  const finishHeadlight = headMat.color.clone().multiplyScalar(0.45);
  const flashHeadlight = headMat.color.clone().multiplyScalar(1.8);
  const flashTailLight = brakeLight.clone().multiplyScalar(3);
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const makeWheel = (
    car: THREE.Group,
    wheel: CarGeos['wheels'][number],
    material: THREE.Material,
    depthOrder: number
  ): WheelObj & { part: THREE.Mesh; depth: THREE.Mesh } => {
    const pivot = new THREE.Group();
    pivot.position.copy(wheel.pivot);
    const part = new THREE.Mesh(wheel.geometry, material);
    const depth = new THREE.Mesh(wheel.geometry, depthOnly);
    depth.renderOrder = depthOrder;
    pivot.add(part, depth);
    car.add(pivot);
    return { pivot, radius: wheel.radius, part, depth };
  };
  const rollWheels = (wheels: WheelObj[], s: number): void => {
    // Arc length = radius × angle. The car rolls forward along local −z.
    const metres = s / S_PER_M;
    for (const { pivot, radius } of wheels)
      pivot.rotation.x = (-metres / radius) % (2 * Math.PI);
  };
  const makeCar = (model: CarModelId, geos: CarGeos): CarObj => {
    const g = new THREE.Group();
    const body = keep(
      new THREE.MeshPhongMaterial({
        vertexColors: true,
        specular: 0x3c3e42,
        shininess: 38,
        envMap: reflections,
        combine: THREE.AddOperation,
        reflectivity: dark ? 0.026 : 0.034,
        transparent: true,
      })
    );
    const decal = withDecals(body);
    const tail = keep(
      new THREE.MeshBasicMaterial({
        color: runningLight,
        map: lensMap,
        vertexColors: true,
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
    const parts: THREE.Mesh[] = [
      new THREE.Mesh(geos.paint, body),
      new THREE.Mesh(geos.detail, detail),
      new THREE.Mesh(geos.glass, glass),
      new THREE.Mesh(geos.tail, tail),
      new THREE.Mesh(geos.head, head),
    ];
    g.add(...parts);
    const depth: THREE.Mesh[] = parts.map((m) => {
      const d = new THREE.Mesh(m.geometry, depthOnly);
      d.renderOrder = FADE_DEPTH;
      g.add(d);
      return d;
    });
    const wheels = geos.wheels.map((wheel) => {
      const w = makeWheel(g, wheel, detail, FADE_DEPTH);
      parts.push(w.part);
      depth.push(w.depth);
      return w;
    });
    for (const d of depth) d.visible = false;
    const shadow = groundShadow(CAR_W * 1.5, geos.length * 1.15);
    g.add(shadow);
    scene.add(g);
    const fade = [body, detail, tail, glass, head];
    return {
      g,
      body,
      decal,
      geos,
      head,
      tail,
      fade,
      parts,
      depth,
      wheels,
      shadow,
      colourKey: '',
      model,
    };
  };
  const cars = new Map<string, CarObj>();
  // Ghosts: see-through shells with a dashed outline.
  type GhostObj = {
    g: THREE.Group;
    model: CarModelId;
    rank: number;
    wheels: WheelObj[];
  };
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
    if (!m) return { g, model, rank, wheels: [] };
    const d = new THREE.Mesh(geos.shell, depthOnly);
    d.renderOrder = FADE_DEPTH + 2;
    const c = new THREE.Mesh(geos.shell, m.shell);
    c.renderOrder = FADE_COLOUR + 2;
    g.add(d, c);
    const wheels = geos.wheels.map((wheel) => {
      const w = makeWheel(g, wheel, m.shell, FADE_DEPTH + 2);
      w.part.renderOrder = FADE_COLOUR + 2;
      return w;
    });
    scene.add(g);
    return { g, model, rank, wheels };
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
    if (surfMat) surfMat.uniforms.time!.value = f.time;
    // Size. A pixel budget: a big desktop window draws at a lower ratio so the frame rate holds.
    const budget = Math.sqrt(PIXEL_BUDGET / Math.max(1, w * h));
    const wantPr = Math.max(
      0.75,
      Math.min(2, window.devicePixelRatio || 1, budget)
    );
    if (Math.abs(renderer.getPixelRatio() - wantPr) > 0.01)
      renderer.setPixelRatio(wantPr);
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
    // Let the light follow the cars through the tunnel.
    tunnelDim += (inTunnel(focus, 2) - tunnelDim) * ease(0.1, dt);
    hemi.intensity = baseHemi * (1 - 0.55 * tunnelDim);
    sun.intensity = baseSun * (1 - 0.85 * tunnelDim);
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
    // A wide screen sits the camera further back and higher, so the car isn't huge and the road
    // ahead fills the width (portrait phones keep the tuned framing).
    const wide = aspect > 1 ? Math.min(1.7, 1 + (aspect - 1) * 0.9) : 1;
    const backDistance = CAM_BACK * wide;
    let want = new THREE.Vector3(
      base.x - Math.sin(camHead) * backDistance,
      hill(focus) + CAM_H * wide,
      base.z + Math.cos(camHead) * backDistance
    );
    let look = wp(focus + LOOK_M, camLat * 0.6, 0);
    if (f.orbit >= 0 && meCar) {
      // After the finish: a broadcast camera, low and to the side, slowly circling your car.
      const carM = meCar.s / S_PER_M - carL / 2;
      const at = wp(carM, latOf(meCar.x), 0);
      const turn = 0.55 + Math.min(1.6, f.orbit * 0.16);
      const ang = camHead + turn;
      const r = 9 + Math.min(3, f.orbit * 0.5);
      want = new THREE.Vector3(
        at.x - Math.sin(ang) * r,
        at.y + 2.4,
        at.z + Math.cos(ang) * r
      );
      look = wp(carM + 1.5, latOf(meCar.x), 0.9);
    }
    if (tunnel) {
      // The camera is still under the roof after the car exits. Follow the road through
      // both portals so the chase angle cannot swing through a wall as the car turns.
      const cameraM = focus - backDistance;
      const along =
        THREE.MathUtils.euclideanModulo(
          cameraM - tunnel.from + lapM / 2,
          lapM
        ) -
        lapM / 2;
      const length = tunnel.to - tunnel.from;
      const follow =
        THREE.MathUtils.smoothstep(along, -13, -3) *
        (1 - THREE.MathUtils.smoothstep(along, length + 4, length + 15));
      if (follow > 0) want.lerp(wp(cameraM, camLat, 4.8), follow);
    }
    if (!camInit) {
      camPos.copy(want);
      camLook.copy(look);
      camInit = true;
    }
    camPos.lerp(want, ease(0.35, dt));
    camLook.lerp(look, ease(0.35, dt));
    camera.position.copy(camPos);
    camera.lookAt(camLook);
    if (f.orbit >= 0) {
      // Turn the view so your car sits in the part of the screen the finish panel leaves clear.
      const k = Math.min(1, f.orbit / 1.2);
      const tv = Math.tan((camera.fov * Math.PI) / 360);
      camera.rotateY(-Math.atan((0.5 - f.clear.x) * 2 * tv * aspect) * k);
      camera.rotateX(-Math.atan((0.5 - f.clear.y) * 2 * tv) * k);
    }
    sky.position.copy(camPos);

    // What's near enough to draw.
    // Exactly one lap: up to AHEAD_M in front and the rest of the loop behind, each place once.
    const m0 = focus - Math.max(BEHIND_M, lapM - AHEAD_M - 1);
    const m1 = focus + AHEAD_M;
    const s0 = segOf(m0);
    const s1 = segOf(m1);
    for (const [i, r] of ribbons.entries()) {
      const count = ribbonIndices[i]!;
      r.geometry.setDrawRange(s0 * count, Math.max(0, s1 - s0) * count);
    }
    fillProps(m0, m1);
    for (const x of fixed) x.obj.visible = x.m < m1 && (x.to ?? x.m) >= m0;
    for (const c of crates) {
      if (!c.group.visible) continue;
      c.shell.position.y = 1.2 + Math.sin(f.time * 4 + c.m) * 0.15;
      c.shell.rotation.y = f.time * 1.6;
      c.mesh.material = ex.carrying ? crateFaded : crateMat;
      c.mesh.renderOrder = ex.carrying ? FADE_COLOUR : 0;
      c.depth.visible = ex.carrying;
      c.shadow.visible = !ex.carrying;
    }

    // Traps.
    const pulse = 0.83 + Math.sin(f.time * 5) * 0.17;
    trapLightMat.color.copy(trapGlow).multiplyScalar(pulse);
    trapMineMat.color.copy(trapMineGlow).multiplyScalar(pulse);
    let ti = 0;
    let oi = 0;
    for (const t of ex.traps) {
      const m = t.s / S_PER_M;
      if (m < m0 || m > m1) continue;
      if (t.kind === 'oil') {
        let slick = oilDrops[oi];
        if (!slick) {
          slick = new THREE.Mesh(oilDropGeo, oilMat);
          slick.renderOrder = 1;
          scene.add(slick);
          oilDrops.push(slick);
        }
        slick.visible = true;
        slick.position.copy(wp(m, latOf(t.lane * 100), 0.03));
        slick.rotation.y = -headingAt(m);
        oi++;
        continue;
      }
      let trap = traps[ti];
      if (!trap) {
        const group = new THREE.Group();
        const lights = new THREE.Mesh(trapLights, trapLightMat);
        group.add(
          groundShadow(2.73, 2.73),
          new THREE.Mesh(trapBody, trapMat),
          lights
        );
        scene.add(group);
        trap = { group, lights };
        traps.push(trap);
      }
      trap.lights.material = t.mine ? trapMineMat : trapLightMat;
      trap.group.visible = true;
      trap.group.position.copy(wp(m, latOf(t.lane * 100), 0.026));
      trap.group.rotation.y = -headingAt(m);
      ti++;
    }
    for (let i = ti; i < traps.length; i++) {
      traps[i]!.group.visible = false;
    }
    for (let i = oi; i < oilDrops.length; i++) {
      oilDrops[i]!.visible = false;
    }

    // Cars.
    const finishLights =
      f.finishScreen && f.orbit >= 0 && !reducedMotion.matches;
    // Two quick flashes, with a pause between them, every five seconds.
    const flashPhase = (f.orbit - 2.5) % 5;
    const pulseTime = flashPhase < 0.32 ? flashPhase : flashPhase - 0.32;
    const lightFlash =
      finishLights && flashPhase >= 0
        ? 1 - THREE.MathUtils.smoothstep(pulseTime, 0.1, 0.18)
        : 0;
    const seen = new Set<string>();
    for (const c of f.cars) {
      if (c.done && !c.me) continue;
      // Not drawn until its model has loaded (a moment, the first time). A car changing model
      // (your car on the Customize screen) keeps the old one until the new one is in.
      const geos = geosOf(c.model);
      let o = cars.get(c.key);
      if (!geos && !o) continue;
      seen.add(c.key);
      if (geos && (!o || o.model !== c.model)) {
        if (o) scene.remove(o.g);
        o = makeCar(c.model, geos);
        cars.set(c.key, o);
      }
      if (!o) continue;
      const paintKey = `${o.model}|${c.colour}|${c.decal}|${c.decalColour}`;
      if (o.colourKey !== paintKey) {
        o.body.color.copy(colour(c.colour));
        setDecal(o.decal, o.geos, c.decal, colour(c.decalColour));
        o.colourKey = paintKey;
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
      const carFlash = c.me ? lightFlash : 0;
      o.head.color
        .copy(c.me && finishLights ? finishHeadlight : headMat.color)
        .lerp(flashHeadlight, carFlash);
      o.tail.color
        .copy(c.braking ? brakeLight : runningLight)
        .lerp(flashTailLight, carFlash);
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
      placeCar(o.g, c.s, p.lat, yawOff, p.roll, c.me ? ex.spin : c.spin);
      // Use unwrapped race distance so the camera's lap reset keeps the wheels in phase.
      rollWheels(o.wheels, c.s + back);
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
      rollWheels(o.wheels, g.s + back);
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
    // Not on a Hard day: you judge the braking yourself.
    const bl = aids.bands ? f.brakeLine : null;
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
    // BRAKE over your lane's brake band, so it reads at a glance (Easy days only).
    // It fades as the band reaches your car's nose, so it's never drawn over the car.
    const labelA = bl ? Math.min(1, (bl.m - 1.6 - meS / S_PER_M - 1) / 6) : 0;
    if (aids.labels && bl && labelA > 0) {
      const lat = latOf(bl.lane * 100);
      const hw = LANE_WIDTH_M / 2;
      const a = toScreen(bl.m - 0.8, lat - hw, 0);
      const b = toScreen(bl.m - 0.8, lat + hw, 0);
      if (a.ok && b.ok && a.y > 64 && a.y < h - 70) {
        const lane = Math.hypot(b.x - a.x, b.y - a.y);
        const size = Math.max(10, Math.min(22, lane * 0.26));
        const x = (a.x + b.x) / 2;
        const y = (a.y + b.y) / 2 - size * 0.9;
        tctx.save();
        tctx.font = `italic 800 ${size}px 'Barlow Condensed', system-ui, sans-serif`;
        tctx.textAlign = 'center';
        tctx.textBaseline = 'middle';
        const tw = tctx.measureText('BRAKE').width + size * 0.9;
        tctx.globalAlpha =
          labelA * (bl.urgent ? 0.8 + 0.2 * Math.sin(f.time * 8) : 1);
        tctx.fillStyle = pal.brakeBand;
        tctx.beginPath();
        tctx.roundRect(
          x - tw / 2,
          y - size * 0.62,
          tw,
          size * 1.24,
          size * 0.3
        );
        tctx.fill();
        tctx.fillStyle = '#fff';
        tctx.fillText('BRAKE', x, y + size * 0.04);
        tctx.restore();
      }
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
      fill = '',
      avatar: HTMLImageElement | null = null
    ): void => {
      if (y < 64 || y > h - 70 || x < 0 || x > w) return;
      ctx.font = `${ghost ? 600 : 700} ${ghost ? 10 : 11}px system-ui, sans-serif`;
      // Bots are named …Bot (pool.ts HOUSE); the tag adds BOT only to a bot not named so.
      const label = bot && !/bot$/i.test(text) ? `${text}  BOT` : text;
      // A real player's tag leads with their Reddit avatar: a big face (AV px) on the pill's left end.
      const av = avatar ? AV + 4 : 0;
      const tw = ctx.measureText(label).width + 12 + av;
      const half = avatar ? AV / 2 + 1 : 9;
      const box = {
        x0: x - tw / 2,
        x1: x + tw / 2,
        y0: y - half,
        y1: y + half,
      };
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
      ctx.roundRect(box.x0, y - 9, tw, 18, 9);
      ctx.fill();
      ctx.fillStyle = fill
        ? pal.ghostText
        : alert || hot
          ? '#ffffff'
          : pal.tagText;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, x + av / 2, y + 0.5);
      if (avatar) {
        const r = AV / 2;
        const cx = box.x0 + r;
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, y, r + 1.5, 0, Math.PI * 2);
        ctx.fillStyle =
          fill || (alert ? pal.tagAlert : hot ? pal.draft : pal.tagBg);
        ctx.fill();
        ctx.beginPath();
        ctx.arc(cx, y, r, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.fill();
        ctx.clip();
        // Snoovatars are tall full-body pictures: a square from the top is the head.
        const side = Math.min(avatar.naturalWidth, avatar.naturalHeight);
        const sx = (avatar.naturalWidth - side) / 2;
        ctx.drawImage(avatar, sx, 0, side, side, cx - r, y - r, AV, AV);
        ctx.restore();
      }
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
          c.drafted,
          '',
          c.avatar
        );
    }
    for (const g of f.ghosts) {
      if (g.s < meS + 4 * S_PER_M || g.s > meS + 150 * S_PER_M) continue;
      const p = toScreen(g.s / S_PER_M - carL / 2, latOf(g.x), 1.9);
      const medal = [pal.ghostGold, pal.ghostSilver, pal.ghostBronze][
        g.rank - 1
      ];
      if (p.ok)
        tag(
          g.key,
          p.x,
          p.y - 12,
          g.label,
          true,
          false,
          false,
          false,
          medal,
          g.avatar
        );
    }
    lastTags = shown;
  };

  let warming: Promise<void> | null = null;
  return {
    render,
    tunnel: () => tunnelDim,
    warm: async () => {
      // Without parallel compiling, compileAsync blocks just like the first frame: no gain.
      if (!renderer.extensions.has('KHR_parallel_shader_compile')) return;
      warming = renderer.compileAsync(scene, camera).then(
        () => undefined,
        (e: unknown) => console.warn('shader warm-up skipped', e)
      );
      await warming;
    },
    dispose: () => {
      const free = (): void => {
        for (const d of disposables) d.dispose();
        renderer.dispose();
      };
      // three polls the compile on its own timer: freeing the materials under it throws.
      if (warming) void warming.then(free);
      else free();
    },
  };
};
