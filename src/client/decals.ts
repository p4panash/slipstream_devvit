// Decals on a car's paint (stripes, two-tone, a chequered roof, roundels), drawn in the paint's
// shader from where the surface is on the car. The cars are low poly and their paint is a single
// colour, with no UVs to put a picture on, and colouring whole triangles would come out jagged;
// in the shader the edges stay crisp on every model. Position is in the model's own metres
// (origin at the middle of the car on the road, front toward −z), so one pattern fits every car,
// scaled by its width and height.
import * as THREE from 'three';
import type { DecalId } from '../shared/looks';
import type { CarGeos } from './cars';

const KIND: Record<DecalId, number> = {
  none: 0,
  twin: 1,
  centre: 2,
  side: 3,
  twotone: 4,
  chequer: 5,
  roundel: 6,
};

export type DecalUniforms = {
  uDecal: { value: number };
  uDecalCol: { value: THREE.Color };
  /** Half width, height, half length (metres). */
  uDecalDim: { value: THREE.Vector3 };
};

const VERT_HEAD = /* glsl */ `
varying vec3 vDecalPos;
varying vec3 vDecalN;
`;

const VERT_BODY = /* glsl */ `
vDecalPos = position;
vDecalN = objectNormal;
`;

const FRAG_HEAD = /* glsl */ `
uniform float uDecal;
uniform vec3 uDecalCol;
uniform vec3 uDecalDim;
varying vec3 vDecalPos;
varying vec3 vDecalN;

/** 1 within halfW of 0 (d >= 0), with a soft pixel-wide edge. */
float decalBand(float d, float halfW) {
  float w = max(fwidth(d), 1e-4);
  return 1.0 - smoothstep(halfW - w, halfW + w, d);
}

float decalMask() {
  if (uDecal < 0.5) return 0.0;
  vec3 p = vDecalPos;
  vec3 n = normalize(vDecalN);
  float hw = uDecalDim.x;
  float h = uDecalDim.y;
  float lengthScale = uDecalDim.z / 2.25;
  float k = hw / 0.95;
  float side = smoothstep(0.55, 0.72, abs(n.x));
  float up = smoothstep(0.3, 0.5, n.y);
  if (uDecal < 1.5) {
    // Twin stripes, nose to tail over the top.
    return (1.0 - side) * decalBand(abs(abs(p.x) - 0.2 * k), 0.085 * k);
  }
  if (uDecal < 2.5) {
    // One wide stripe down the middle.
    return (1.0 - side) * decalBand(abs(p.x), 0.2 * k);
  }
  if (uDecal < 3.5) {
    // A band along each flank, at waist height.
    return side * decalBand(abs(p.y - 0.46 * h), 0.055 * h);
  }
  if (uDecal < 4.5) {
    // Two-tone: the lower body (a spoiler or fins make a low car's height read tall: kept above
    // the sills on every car).
    float cut = clamp(0.4 * h, 0.5, 0.85);
    float w = max(fwidth(p.y), 1e-4);
    return 1.0 - smoothstep(cut - w, cut + w, p.y);
  }
  if (uDecal < 5.5) {
    // A chequer over the top of the back half (what the cars behind see).
    float sq = 0.2 * k;
    float c = mod(floor(p.x / sq) + floor(p.z / sq), 2.0);
    return smoothstep(0.5, 0.7, n.y) * step(0.35 * lengthScale, p.z) * c;
  }
  // Roundels: a disc on each door and one on the bonnet.
  float r = 0.3 * min(1.0, h / 1.35);
  float door = side * decalBand(length(vec2(p.z - 0.1 * lengthScale, p.y - 0.47 * h)), r);
  float bonnet = up * step(p.y, 0.8 * h) * decalBand(length(vec2(p.x, p.z + 1.45 * lengthScale)), r);
  return max(door, bonnet);
}
`;

const FRAG_BODY = /* glsl */ `
#ifdef USE_COLOR
vec3 decalShade = vColor.rgb;
#else
vec3 decalShade = vec3(1.0);
#endif
diffuseColor.rgb = mix(diffuseColor.rgb, uDecalCol * decalShade, decalMask());
`;

/** Gives a car's paint material decals; set them with `setDecal`. Needs vertex colours on. */
export const withDecals = (mat: THREE.Material): DecalUniforms => {
  const u: DecalUniforms = {
    uDecal: { value: 0 },
    uDecalCol: { value: new THREE.Color('#ffffff') },
    uDecalDim: { value: new THREE.Vector3(0.95, 1.35, 2.25) },
  };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, u);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_HEAD}`)
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>\n${VERT_BODY}`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${FRAG_HEAD}`)
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>\n${FRAG_BODY}`
      );
  };
  // Every car's paint shares one program; the uniforms are each material's own.
  mat.customProgramCacheKey = () => 'car-decals';
  return u;
};

const heights = new WeakMap<THREE.BufferGeometry, number>();
/** The paint's height (its top, metres). */
const paintHeight = (g: THREE.BufferGeometry): number => {
  const known = heights.get(g);
  if (known !== undefined) return known;
  g.computeBoundingBox();
  const h = g.boundingBox ? g.boundingBox.max.y : 1.35;
  heights.set(g, h);
  return h;
};

/** Sets a car's decal, fitted to its model. */
export const setDecal = (
  u: DecalUniforms,
  geos: CarGeos,
  decal: DecalId,
  col: THREE.Color
): void => {
  u.uDecal.value = KIND[decal];
  u.uDecalCol.value.copy(col);
  u.uDecalDim.value.set(
    geos.width / 2,
    paintHeight(geos.paint),
    geos.length / 2
  );
};
