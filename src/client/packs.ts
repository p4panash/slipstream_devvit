import * as THREE from 'three';

/**
 * Models from free packs (all CC0, credited in README): loading GLB files with three's GLTFLoader
 * (imported on demand, so it's its own chunk), reading their palette textures, and baking a prop
 * into one geometry with vertex colours for the instanced roadside.
 */

/** Loads a GLB from the app's public folder; the loader is fetched the first time. */
export const loadGlb = async (url: string): Promise<THREE.Object3D> => {
  const { GLTFLoader } =
    await import('three/examples/jsm/loaders/GLTFLoader.js');
  const gltf = await new GLTFLoader().loadAsync(url);
  return gltf.scene;
};

export type Sampler = (u: number, v: number) => THREE.Color;

/** Reads a palette texture's pixels once (sRGB in, linear out, as three's vertex colours want). */
export const samplerOf = (tex: THREE.Texture | null): Sampler | null => {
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

/** One triangle of a loaded model, in the model's space, with the colour it shows. */
export type Tri = {
  p: number[];
  n: number[];
  c: THREE.Color;
  /** Its material's name, palette UV (centroid) and wheel node, if any. */
  mat: string;
  uv: [number, number] | null;
  wheel: THREE.Object3D | null;
};

/** Every triangle of a loaded scene, colour taken from the palette texture or the material. */
export const trianglesOf = (root: THREE.Object3D): Tri[] => {
  root.updateMatrixWorld(true);
  const tris: Tri[] = [];
  const samplers = new Map<THREE.Texture, Sampler | null>();
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const src: unknown = o.geometry;
    if (!(src instanceof THREE.BufferGeometry)) return;
    const m: unknown = o.material;
    const std = m instanceof THREE.MeshStandardMaterial ? m : null;
    let sampler: Sampler | null = null;
    if (std?.map) {
      if (!samplers.has(std.map)) samplers.set(std.map, samplerOf(std.map));
      sampler = samplers.get(std.map) ?? null;
    }
    let wheel: THREE.Object3D | null = o.name.startsWith('wheel') ? o : null;
    o.traverseAncestors((a) => {
      if (a.name.startsWith('wheel')) wheel = a;
    });
    const g = (src.index ? src.toNonIndexed() : src.clone()).applyMatrix4(
      o.matrixWorld
    );
    if (!g.getAttribute('normal')) g.computeVertexNormals();
    const pos = g.getAttribute('position');
    const nrm = g.getAttribute('normal');
    const uvA = g.getAttribute('uv');
    for (let i = 0; i + 2 < pos.count; i += 3) {
      const p: number[] = [];
      const n: number[] = [];
      let u = 0;
      let v = 0;
      for (let k = 0; k < 3; k++) {
        p.push(pos.getX(i + k), pos.getY(i + k), pos.getZ(i + k));
        n.push(nrm.getX(i + k), nrm.getY(i + k), nrm.getZ(i + k));
        if (uvA) {
          u += uvA.getX(i + k) / 3;
          v += uvA.getY(i + k) / 3;
        }
      }
      const c =
        sampler && uvA
          ? sampler(u, v)
          : (std?.color.clone() ?? new THREE.Color(0x888888));
      tris.push({
        p,
        n,
        c,
        mat: std?.name ?? '',
        uv: uvA ? [u, v] : null,
        wheel,
      });
    }
    g.dispose();
  });
  return tris;
};

/** The box around a set of triangles. */
export const boxOf = (tris: Tri[]): THREE.Box3 => {
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  for (const t of tris)
    for (let k = 0; k < 9; k += 3)
      box.expandByPoint(v.set(t.p[k] ?? 0, t.p[k + 1] ?? 0, t.p[k + 2] ?? 0));
  return box;
};

/**
 * A prop as one geometry with vertex colours: base on the ground, centred, `height` metres tall,
 * turned `turn` radians about the vertical.
 */
export const bakeProp = (
  root: THREE.Object3D,
  height: number,
  turn: number
): THREE.BufferGeometry => {
  const tris = trianglesOf(root);
  const box = boxOf(tris);
  const size = box.getSize(new THREE.Vector3());
  const centre = box.getCenter(new THREE.Vector3());
  const sc = height / Math.max(0.001, size.y);
  const pos: number[] = [];
  const nrm: number[] = [];
  const col: number[] = [];
  for (const t of tris)
    for (let k = 0; k < 9; k += 3) {
      pos.push(
        ((t.p[k] ?? 0) - centre.x) * sc,
        ((t.p[k + 1] ?? 0) - box.min.y) * sc,
        ((t.p[k + 2] ?? 0) - centre.z) * sc
      );
      nrm.push(t.n[k] ?? 0, t.n[k + 1] ?? 0, t.n[k + 2] ?? 0);
      col.push(t.c.r, t.c.g, t.c.b);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.rotateY(turn);
  return g;
};

/** The roadside props drawn from packs, by the scenery kind they replace or add. */
export type PropModel = 'pine' | 'pineB' | 'birch' | 'bank' | 'lamp' | 'stand';

const PROPS: Record<PropModel, { url: string; height: number; turn: number }> =
  {
    // Kenney Holiday Kit: snowy pines, a plain pine, snowy rocks.
    pine: { url: 'env/holiday/tree-snow-a.glb', height: 6.4, turn: 0 },
    pineB: { url: 'env/holiday/tree-snow-b.glb', height: 5.6, turn: 0 },
    birch: { url: 'env/holiday/tree.glb', height: 5.2, turn: 0 },
    bank: { url: 'env/holiday/rocks-large.glb', height: 1.5, turn: 0 },
    // Kenney City Kit Roads: a street light, its arm turned toward +x (over the road).
    lamp: { url: 'env/city/light-curved.glb', height: 6.2, turn: -Math.PI / 2 },
    // Kenney Racing Kit: a covered grandstand (only on maps with `SCENERY.stands` in gl.ts), its seats (+z in the pack) turned toward +x.
    stand: { url: 'env/racing/grandstand.glb', height: 7, turn: Math.PI / 2 },
  };

let props: Promise<Partial<Record<PropModel, THREE.BufferGeometry>>> | null =
  null;

/** Loads every pack prop once; any that fail are left out (the view keeps its own shape). */
export const loadProps = (): Promise<
  Partial<Record<PropModel, THREE.BufferGeometry>>
> => {
  if (props) return props;
  const out: Partial<Record<PropModel, THREE.BufferGeometry>> = {};
  const kinds = Object.keys(PROPS).filter((k): k is PropModel => k in PROPS);
  props = Promise.all(
    kinds.map(async (k) => {
      const spec = PROPS[k];
      try {
        out[k] = bakeProp(await loadGlb(spec.url), spec.height, spec.turn);
      } catch (e) {
        console.warn(`prop ${k} failed to load`, e);
      }
    })
  ).then(() => out);
  return props;
};
