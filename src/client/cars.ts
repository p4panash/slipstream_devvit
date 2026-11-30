import * as THREE from 'three';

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

type Sampler = (u: number, v: number) => THREE.Color;

/** Reads the palette texture's pixels once (sRGB in, linear out, as three's vertex colours want). */
const samplerOf = (tex: THREE.Texture | null): Sampler | null => {
  const img: unknown = tex?.image;
  if (!(img instanceof ImageBitmap || img instanceof HTMLImageElement))
    return null;
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, c.width, c.height).data;
  return (u, v) => {
    const x = Math.max(0, Math.min(c.width - 1, Math.floor(u * c.width)));
    const y = Math.max(0, Math.min(c.height - 1, Math.floor(v * c.height)));
    const i = (y * c.width + x) * 4;
    return new THREE.Color().setRGB(
      (data[i] ?? 0) / 255,
      (data[i + 1] ?? 0) / 255,
      (data[i + 2] ?? 0) / 255,
      THREE.SRGBColorSpace
    );
  };
};

const cellOf = (u: number, v: number): Cell => [
  Math.floor((u * TEX_W) / CELL),
  Math.floor((v * TEX_H) / CELL),
];

type Kind = 'paint' | 'detail' | 'glass' | 'lamp';

/** Builds a model's geometry from its loaded scene. */
const build = (id: CarModelId, root: THREE.Object3D): CarGeos => {
  root.updateMatrixWorld(true);
  const paint = PAINT[id];
  const isPaint = (c: Cell): boolean =>
    paint.some(([a, b]) => a === c[0] && b === c[1]);

  // Triangles in model space: positions, normals, colour and what they are.
  type Tri = { p: number[]; n: number[]; c: THREE.Color; kind: Kind };
  const tris: Tri[] = [];
  const samplers = new Map<THREE.Texture, Sampler | null>();
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const src: unknown = o.geometry;
    if (!(src instanceof THREE.BufferGeometry)) return;
    const mat: unknown = o.material;
    const std = mat instanceof THREE.MeshStandardMaterial ? mat : null;
    const name = std?.name ?? '';
    // Wheels are never paint (they share the body's greys).
    let wheel = false;
    o.traverseAncestors((a) => {
      if (a.name.startsWith('wheel')) wheel = true;
    });
    if (o.name.startsWith('wheel')) wheel = true;
    let sampler: Sampler | null = null;
    if (std?.map) {
      if (!samplers.has(std.map)) samplers.set(std.map, samplerOf(std.map));
      sampler = samplers.get(std.map) ?? null;
    }
    const g = (src.index ? src.toNonIndexed() : src.clone()).applyMatrix4(
      o.matrixWorld
    );
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const pos = g.getAttribute('position');
    const nrm = g.getAttribute('normal');
    const uv = g.getAttribute('uv');
    for (let i = 0; i + 2 < pos.count; i += 3) {
      const p: number[] = [];
      const n: number[] = [];
      for (let k = 0; k < 3; k++) {
        p.push(pos.getX(i + k), pos.getY(i + k), pos.getZ(i + k));
        n.push(nrm.getX(i + k), nrm.getY(i + k), nrm.getZ(i + k));
      }
      let u = 0;
      let v = 0;
      if (uv) {
        for (let k = 0; k < 3; k++) {
          u += uv.getX(i + k) / 3;
          v += uv.getY(i + k) / 3;
        }
      }
      const c =
        sampler && uv
          ? sampler(u, v)
          : (std?.color.clone() ?? new THREE.Color(0x888888));
      const kind: Kind =
        name === 'glass'
          ? 'glass'
          : name === 'light'
            ? 'lamp'
            : uv && !wheel && isPaint(cellOf(u, v))
              ? 'paint'
              : 'detail';
      tris.push({ p, n, c, kind });
    }
    g.dispose();
  });

  // Fit: the pack's cars face +z; turn them to −z, scale to the sim's length, wheels on the road.
  const box = new THREE.Box3();
  const v3 = new THREE.Vector3();
  for (const t of tris)
    for (let k = 0; k < 9; k += 3)
      box.expandByPoint(v3.set(t.p[k] ?? 0, t.p[k + 1] ?? 0, t.p[k + 2] ?? 0));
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
      t.kind === 'lamp'
        ? zSum > 0
          ? buckets.tail
          : buckets.head
        : buckets[t.kind];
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
      const { GLTFLoader } = await import(
        'three/examples/jsm/loaders/GLTFLoader.js'
      );
      const gltf = await new GLTFLoader().loadAsync(`cars/${id}.glb`);
      const geos = build(id, gltf.scene);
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
