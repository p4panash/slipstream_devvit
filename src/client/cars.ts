import * as THREE from 'three';
import type { Tri } from './packs';
import { boxOf, loadGlb, trianglesOf } from './packs';

/**
 * The cars: "Low Poly Cars" by Cosmo (CC0, cosmo-art.itch.io), one GLB per model in
 * `public/cars/`, renamed to generic names (no brands). Loaded on demand with GLTFLoader (its own
 * chunk), then split for drawing: the paint (recoloured per run), the lamps (tail lights turn into
 * brake lights), the glass, and everything else with the pack's palette baked into vertex colours.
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
  /** Trim, wheels, interior: vertex colours from the pack's palette. */
  detail: THREE.BufferGeometry;
  glass: THREE.BufferGeometry;
  /** Lamps in the back half (tail and brake lights) and the front half (headlights). */
  tail: THREE.BufferGeometry;
  head: THREE.BufferGeometry;
  /** The whole car as one shell (ghosts, see-through). */
  shell: THREE.BufferGeometry;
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

type Kind = 'paint' | 'detail' | 'glass' | 'lamp';

/** Builds a model's geometry from its loaded scene. */
const build = (id: CarModelId, root: THREE.Object3D): CarGeos => {
  const paint = PAINT[id];
  const isPaint = (c: Cell): boolean =>
    paint.some(([a, b]) => a === c[0] && b === c[1]);
  const tris = trianglesOf(root);
  const kindOf = (t: Tri): Kind => {
    if (t.mat === 'glass') return 'glass';
    if (t.mat === 'light') return 'lamp';
    if (t.uv && !t.wheel && isPaint(cellOf(t.uv[0], t.uv[1]))) return 'paint';
    return 'detail';
  };

  // Fit: the pack's cars face +z; turn them to −z, scale to the sim's length, wheels on the road.
  const box = boxOf(tris);
  const size = box.getSize(new THREE.Vector3());
  const centre = box.getCenter(new THREE.Vector3());
  const sc = CAR_LEN_M / Math.max(0.1, size.z);
  const buckets: Record<Kind | 'tail' | 'head' | 'shell', Bucket> = {
    paint: bucket(),
    detail: bucket(),
    glass: bucket(),
    lamp: bucket(),
    tail: bucket(),
    head: bucket(),
    shell: bucket(),
  };
  for (const t of tris) {
    const kind = kindOf(t);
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
    const target =
      kind === 'lamp'
        ? zSum > 0
          ? buckets.tail
          : buckets.head
        : buckets[kind];
    target.pos.push(...p);
    target.nrm.push(...n);
    for (let k = 0; k < 3; k++) target.col.push(t.c.r, t.c.g, t.c.b);
    buckets.shell.pos.push(...p);
    buckets.shell.nrm.push(...n);
  }
  return {
    paint: toGeo(buckets.paint, false),
    detail: toGeo(buckets.detail, true),
    glass: toGeo(buckets.glass, false),
    tail: toGeo(buckets.tail, false),
    head: toGeo(buckets.head, false),
    shell: toGeo(buckets.shell, false),
    width: size.x * sc,
  };
};

const loaded = new Map<CarModelId, CarGeos>();
const pending = new Map<CarModelId, Promise<CarGeos | null>>();

/** Loads a model (once); resolves to null if the file can't be read. */
export const loadCar = (id: CarModelId): Promise<CarGeos | null> => {
  const known = pending.get(id);
  if (known) return known;
  const p = (async (): Promise<CarGeos | null> => {
    try {
      const geos = build(id, await loadGlb(`cars/${id}.glb`));
      loaded.set(id, geos);
      return geos;
    } catch (e) {
      console.warn(`car ${id} failed to load`, e);
      return null;
    }
  })();
  pending.set(id, p);
  return p;
};

/** A model's geometry if it has loaded; otherwise starts loading it and returns null. */
export const carGeos = (id: CarModelId): CarGeos | null => {
  const g = loaded.get(id);
  if (g) return g;
  void loadCar(id);
  return null;
};
