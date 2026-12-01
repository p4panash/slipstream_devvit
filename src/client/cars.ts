import * as THREE from 'three';
import type { Tri } from './packs';
import { boxOf, loadGlb, trianglesOf } from './packs';

/**
 * The cars: "Low Poly Cars" by Cosmo (CC0, cosmo-art.itch.io), one GLB per model in
 * `public/cars/`, renamed to generic names (no brands). Loaded on demand with GLTFLoader (its own
 * chunk), then split for drawing: the paint (recoloured per run), the lamps (tail lights turn into
 * brake lights), the glass, the wheels, and trim with the pack's palette baked into vertex colours.
 * Front toward −z, origin at the middle of the car on the road, metres, every car the sim's length.
 */
export type CarModelId =
  | 'saloon'
  | 'hyper'
  | 'wing'
  | 'gt'
  | 'wedge'
  | 'muscle'
  | 'cruiser'
  | 'hatch'
  | 'suv'
  | 'van';

export const CAR_MODELS: readonly CarModelId[] = [
  'saloon',
  'hyper',
  'wing',
  'gt',
  'wedge',
  'muscle',
  'cruiser',
  'hatch',
  'suv',
  'van',
];

export const CAR_NAMES: Record<CarModelId, string> = {
  saloon: 'Saloon',
  hyper: 'Hyper',
  wing: 'Wing',
  gt: 'GT',
  wedge: 'Wedge',
  muscle: 'Muscle',
  cruiser: 'Cruiser',
  hatch: 'Hatch',
  suv: 'SUV',
  van: 'Van',
};

export const isCarModel = (s: string | null): s is CarModelId =>
  CAR_MODELS.some((m) => m === s);

/** A swatch of the pack's palette texture: 40 px cells, column then row from the top left. */
type Cell = readonly [number, number];

/** The swatches each model is painted in (the rest of its body keeps the pack's colours). */
const PAINT: Record<CarModelId, readonly Cell[]> = {
  saloon: [[24, 10]],
  hyper: [[16, 6]],
  wing: [
    [24, 9],
    [24, 8],
  ],
  gt: [[0, 7]],
  wedge: [[0, 8]],
  muscle: [
    [3, 7],
    [3, 8],
  ],
  cruiser: [[15, 6]],
  hatch: [
    [1, 6],
    [1, 7],
  ],
  suv: [[24, 10]],
  van: [[0, 15]],
};

/** Every car is drawn this long: the sim's car length, so gaps on screen match the race. */
export const CAR_LEN_M = 4.5;
const TEX_W = 1000;
const TEX_H = 720;
const CELL = 40;

export type CarGeos = {
  /** Recoloured per run. */
  paint: THREE.BufferGeometry;
  /** Trim and interior with vertex colours. Also includes the garage model's static wheels. */
  detail: THREE.BufferGeometry;
  glass: THREE.BufferGeometry;
  /** Lamps in the back half (tail and brake lights) and the front half (headlights). */
  tail: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  /** The body shell for see-through ghosts. */
  shell: THREE.BufferGeometry;
  wheels: {
    geometry: THREE.BufferGeometry;
    pivot: THREE.Vector3;
    radius: number;
  }[];
  /** Width over the body, metres. */
  width: number;
};

type Bucket = { pos: number[]; nrm: number[]; col: number[] };
const bucket = (): Bucket => ({ pos: [], nrm: [], col: [] });

const toGeo = (b: Bucket, colours: boolean): THREE.BufferGeometry => {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nrm, 3));
  if (colours)
    g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
  return g;
};

const cellOf = (u: number, v: number): Cell => [
  Math.floor((u * TEX_W) / CELL),
  Math.floor((v * TEX_H) / CELL),
];

type Kind = 'paint' | 'detail' | 'glass' | 'tail' | 'head';

const isCell = (cell: Cell | null, x: number, y: number): boolean =>
  cell?.[0] === x && cell[1] === y;

const pushFace = (
  b: Bucket,
  p: number[],
  n: number[],
  color: THREE.Color
): void => {
  b.pos.push(...p);
  b.nrm.push(...n);
  for (let k = 0; k < 3; k++) b.col.push(color.r, color.g, color.b);
};

const windowSeal = new THREE.Color(0x1e232a);
const wheelRubber = new THREE.Color(0x242831);
const wheelDrum = new THREE.Color(0x303742);
const alloy = new THREE.Color(0x919ca9);
const wheelFinish: Partial<Record<CarModelId, THREE.Color>> = {
  hyper: new THREE.Color(0x707c89),
  muscle: new THREE.Color(0xada7a1),
  wedge: new THREE.Color(0x82919c),
  cruiser: new THREE.Color(0xc3b7a3),
  suv: new THREE.Color(0x687785),
};

/** Weld each pane at its UV seams. Rebuild its outer ring as a seal around recessed glass. */
const insetGlass = (source: Bucket, glass: Bucket, trim: Bucket): void => {
  type Face = [number, number, number];
  const points: THREE.Vector3[] = [];
  const welded = new Map<string, number>();
  const pointAt = (offset: number): number => {
    const p = new THREE.Vector3().fromArray(source.pos, offset);
    const key = p
      .toArray()
      .map((v) => Math.round(v * 10000))
      .join('/');
    const known = welded.get(key);
    if (known !== undefined) return known;
    const index = points.push(p) - 1;
    welded.set(key, index);
    return index;
  };
  const faces: Face[] = [];
  for (let i = 0; i < source.pos.length; i += 9)
    faces.push([pointAt(i), pointAt(i + 3), pointAt(i + 6)]);

  const pending = new Set(faces.keys());
  const normal = new THREE.Vector3();
  const tint = new THREE.Color();
  for (const first of pending) {
    const pane = [first];
    pending.delete(first);
    const vertices = new Set<number>();
    const edges = new Map<
      string,
      { a: number; b: number; face: number; uses: number }
    >();
    normal.set(0, 0, 0);
    for (const i of pane) {
      const face = faces[i]!;
      face.forEach((a, k) => {
        vertices.add(a);
        const b = face[(k + 1) % 3]!;
        const key = a < b ? `${a}/${b}` : `${b}/${a}`;
        const edge = edges.get(key);
        if (edge) edge.uses++;
        else edges.set(key, { a, b, face: i, uses: 1 });
        normal.add(new THREE.Vector3().fromArray(source.nrm, i * 9 + k * 3));
      });
      for (const j of pending) {
        if (faces[j]!.some((v) => vertices.has(v))) {
          pane.push(j);
          pending.delete(j);
        }
      }
    }

    normal.normalize();
    const centre = new THREE.Vector3();
    const bounds = new THREE.Box3();
    for (const i of vertices) {
      centre.add(points[i]!);
      bounds.expandByPoint(points[i]!);
    }
    centre.divideScalar(vertices.size);
    const inner = new Map<number, THREE.Vector3>();
    for (const i of vertices) {
      inner.set(
        i,
        points[i]!.clone()
          .lerp(centre, normal.z > 0.2 ? 0.13 : 0.085)
          .addScaledVector(normal, -0.006)
      );
    }
    for (const i of pane) {
      for (const v of faces[i]!) {
        const p = points[v]!;
        const tone =
          0.78 +
          0.22 * THREE.MathUtils.smoothstep(p.y, bounds.min.y, bounds.max.y);
        glass.pos.push(...inner.get(v)!.toArray());
        glass.col.push(tone, tone, tone);
      }
      glass.nrm.push(...source.nrm.slice(i * 9, i * 9 + 9));
    }
    for (const { a, b, face, uses } of edges.values()) {
      if (uses !== 1) continue;
      const n = new THREE.Vector3().fromArray(source.nrm, face * 9).toArray();
      const p = points[a]!.toArray();
      const q = points[b]!.toArray();
      const r = inner.get(b)!.toArray();
      const s = inner.get(a)!.toArray();
      tint.copy(windowSeal).multiplyScalar(points[b]!.y > centre.y ? 1.3 : 1);
      pushFace(trim, [...p, ...q, ...r], [...n, ...n, ...n], tint);
      pushFace(trim, [...p, ...r, ...s], [...n, ...n, ...n], tint);
    }
  }
};

/** Two slim rear lamps on the Wedge's bare fascia, shaped to follow the original panel. */
const addWedgeTails = (paint: Bucket, tail: Bucket, trim: Bucket): void => {
  const ray = new THREE.Ray(new THREE.Vector3(), new THREE.Vector3(0, 0, -1));
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  const hit = new THREE.Vector3();
  const project = (x: number, y: number): THREE.Vector3 => {
    ray.origin.set(x, y, CAR_LEN_M / 2);
    let z = -Infinity;
    for (let i = 0; i < paint.pos.length; i += 9) {
      a.fromArray(paint.pos, i);
      b.fromArray(paint.pos, i + 3);
      c.fromArray(paint.pos, i + 6);
      if (ray.intersectTriangle(a, b, c, true, hit)) z = Math.max(z, hit.z);
    }
    return new THREE.Vector3(x, y, z + 0.008);
  };
  // Rear-facing strips in three bands. The centre band is the lens, with a seal either side.
  const bands = [0, 0.015, 0.075, 0.09];
  const profile = [
    [0.37, 0.458, 0],
    [0.39, 0.447, 1],
    [0.48, 0.45, 1],
    [0.57, 0.465, 1],
    [0.675, 0.49, 1],
    [0.69, 0.524, 0.5],
  ] as const;
  const lens = new THREE.Color(0xffffff);
  const n = new THREE.Vector3();
  for (const side of [-1, 1]) {
    const rows = bands.map((band) =>
      profile.map(([x, y, height]) => project(side * x, y + band * height))
    );
    if (rows.flat().some((p) => !Number.isFinite(p.z))) continue;
    for (let row = 0; row < bands.length - 1; row++) {
      for (let i = 0; i < profile.length - 1; i++) {
        const p = rows[row]![i]!;
        const q = rows[row]![i + 1]!;
        const r = rows[row + 1]![i + 1]!;
        const s = rows[row + 1]![i]!;
        const isLens = row === 1 && i > 0 && i < profile.length - 2;
        const target = isLens ? tail : trim;
        const color = isLens ? lens : windowSeal;
        const tris = [
          [p, q, r],
          [p, r, s],
        ] as const;
        for (const [a, b, c] of tris) {
          const second = side > 0 ? b : c;
          const third = side > 0 ? c : b;
          n.subVectors(second, a).cross(third.clone().sub(a));
          if (n.lengthSq() < 1e-12) continue;
          const norm = n.normalize().toArray();
          pushFace(
            target,
            [...a.toArray(), ...second.toArray(), ...third.toArray()],
            [...norm, ...norm, ...norm],
            color
          );
        }
      }
    }
  }
};

/** Builds a model's geometry from its loaded scene. */
const build = (
  id: CarModelId,
  root: THREE.Object3D,
  race: boolean
): CarGeos => {
  const paint = PAINT[id];
  const tris = trianglesOf(root);
  const kindOf = (t: Tri, cell: Cell | null, z: number): Kind => {
    if (t.wheel) return 'detail';
    if (t.mat === 'glass' && (!race || isCell(cell, 24, 12))) return 'glass';
    if (race && id === 'wedge' && isCell(cell, 24, 12)) return 'glass';
    if (t.mat === 'light') return z > 0 ? 'tail' : 'head';
    if (paint.some(([a, b]) => isCell(cell, a, b))) return 'paint';
    return 'detail';
  };

  // Fit: the pack's cars face +z; turn them to −z, scale to the sim's length, wheels on the road.
  const box = boxOf(tris);
  const size = box.getSize(new THREE.Vector3());
  const centre = box.getCenter(new THREE.Vector3());
  const sc = CAR_LEN_M / Math.max(0.1, size.z);
  const buckets: Record<Kind | 'shell', Bucket> = {
    paint: bucket(),
    detail: bucket(),
    glass: bucket(),
    tail: bucket(),
    head: bucket(),
    shell: bucket(),
  };
  const windowSource = bucket();
  const wheelBuckets = new Map<THREE.Object3D, Bucket>();
  const color = new THREE.Color();
  for (const t of tris) {
    let zSum = 0;
    const p: number[] = [];
    const n: number[] = [];
    for (let k = 0; k < 9; k += 3) {
      const x = -((t.p[k] ?? 0) - centre.x) * sc;
      const y = ((t.p[k + 1] ?? 0) - box.min.y) * sc;
      const z = -((t.p[k + 2] ?? 0) - centre.z) * sc;
      p.push(x, y, z);
      n.push(-(t.n[k] ?? 0), t.n[k + 1] ?? 0, -(t.n[k + 2] ?? 0));
      zSum += z;
    }
    const cell = t.uv ? cellOf(...t.uv) : null;
    const kind = kindOf(t, cell, zSum);
    let target = race && kind === 'glass' ? windowSource : buckets[kind];
    color.copy(t.c);
    if (race && kind === 'paint') {
      const secondary = !isCell(cell, ...paint[0]!);
      const y = (p[1]! + p[4]! + p[7]!) / 3;
      const sill = THREE.MathUtils.smoothstep(y, 0.25, 0.78);
      color.setScalar((0.84 + 0.16 * sill) * (secondary ? 0.89 : 1));
    } else if (race && t.wheel) {
      const rim =
        isCell(cell, 24, 8) ||
        isCell(cell, 24, 2) ||
        (id === 'wedge' && isCell(cell, 24, 10));
      const rubber =
        isCell(cell, 24, id === 'muscle' ? 10 : 11) &&
        (t.mat === 'texture' || id === 'wedge');
      color.copy(
        rim ? (wheelFinish[id] ?? alloy) : rubber ? wheelRubber : wheelDrum
      );
      let wheel = wheelBuckets.get(t.wheel);
      if (!wheel) {
        wheel = bucket();
        wheelBuckets.set(t.wheel, wheel);
      }
      target = wheel;
    } else if (race && kind === 'detail' && t.mat === 'glass') {
      color.setHex(0x46525e);
    }
    if (race && kind === 'tail') {
      target.pos.push(...p);
      target.nrm.push(...n);
      // The broad face is the brightest part of the lens. Its folded edges stay red, in shadow.
      for (let k = 0; k < 9; k += 3) {
        const face = Math.max(0, n[k + 2]!, n[k + 1]! * 0.85);
        target.col.push(
          0.56 + 0.56 * face,
          0.44 + 0.72 * face,
          0.48 + 0.67 * face
        );
      }
    } else {
      pushFace(target, p, n, color);
    }
    if (!race || !t.wheel) {
      buckets.shell.pos.push(...p);
      buckets.shell.nrm.push(...n);
    }
  }
  if (race) {
    insetGlass(windowSource, buckets.glass, buckets.detail);
    if (id === 'wedge')
      addWedgeTails(buckets.paint, buckets.tail, buckets.detail);
  }
  const tail = toGeo(buckets.tail, race);
  if (race && buckets.tail.pos.length) {
    tail.computeBoundingBox();
    const { min, max } = tail.boundingBox!;
    const height = Math.max(0.01, max.y - min.y);
    const uv: number[] = [];
    for (let k = 1; k < buckets.tail.pos.length; k += 3)
      uv.push(0.5, (buckets.tail.pos[k]! - min.y) / height);
    tail.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  }
  const wheels = Array.from(wheelBuckets, ([node, faces]) => {
    // Keep the pack's axle pivot after fitting the mesh to the car's dimensions.
    const pivot = node.getWorldPosition(new THREE.Vector3());
    pivot.set(
      -(pivot.x - centre.x) * sc,
      (pivot.y - box.min.y) * sc,
      -(pivot.z - centre.z) * sc
    );
    let radius = 0;
    for (let k = 0; k < faces.pos.length; k += 3)
      radius = Math.max(
        radius,
        Math.hypot(faces.pos[k + 1]! - pivot.y, faces.pos[k + 2]! - pivot.z)
      );
    const geometry = toGeo(faces, true).translate(-pivot.x, -pivot.y, -pivot.z);
    return { geometry, pivot, radius };
  });
  return {
    paint: toGeo(buckets.paint, race),
    detail: toGeo(buckets.detail, true),
    glass: toGeo(buckets.glass, race),
    tail,
    head: toGeo(buckets.head, false),
    shell: toGeo(buckets.shell, false),
    wheels,
    width: size.x * sc,
  };
};

const raceCars = new Map<CarModelId, CarGeos>();
const garageLoads = new Map<CarModelId, Promise<CarGeos | null>>();
const raceLoads = new Map<CarModelId, Promise<CarGeos | null>>();

const loadModel = (id: CarModelId, race: boolean): Promise<CarGeos | null> => {
  const pending = race ? raceLoads : garageLoads;
  const known = pending.get(id);
  if (known) return known;
  const p = (async (): Promise<CarGeos | null> => {
    try {
      const geos = build(id, await loadGlb(`cars/${id}.glb`), race);
      if (race) raceCars.set(id, geos);
      return geos;
    } catch (e) {
      console.warn(`car ${id} failed to load`, e);
      return null;
    }
  })();
  pending.set(id, p);
  return p;
};

/** The original model for the garage preview. */
export const loadCar = (id: CarModelId): Promise<CarGeos | null> =>
  loadModel(id, false);

/** Loads a race model ahead of time (the loading screen waits for the first race's cars). */
export const preloadCar = (id: CarModelId): Promise<CarGeos | null> =>
  loadModel(id, true);

/** The race model if it has loaded; otherwise starts loading it and returns null. */
export const carGeos = (id: CarModelId): CarGeos | null => {
  const g = raceCars.get(id);
  if (g) return g;
  void loadModel(id, true);
  return null;
};
