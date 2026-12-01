// Scenery for the Coast and City scenes, drawn in code like the Alpine pines (stacked cones):
// palms, agaves, beach huts, parasols, a lifeguard tower, white fences and a lighthouse; street
// lamps, planters, steel barriers, red-and-white blocks, and buildings whose windows are drawn in
// their shader (so one box geometry, scaled freely, never stretches them). Each geometry stands
// on y = 0, front toward −z, with vertex colours (instance colours multiply them).
import * as THREE from 'three';
import { merged, placed, tint } from './mesh';

const C = (hex: number): THREE.Color => new THREE.Color(hex);

/** A palm: a leaning trunk of tapered rings, a crown of drooping fronds and coconuts. */
export const palmGeometry = (): THREE.BufferGeometry => {
  const trunk = C(0x9c7b52);
  const ring = C(0x84663f);
  const frond = C(0x3f8f42);
  const frondHi = C(0x5aaa4a);
  const parts: THREE.BufferGeometry[] = [];
  const lean = (y: number): number => 0.045 * y * y;
  const segs = 7;
  const segH = 0.95;
  for (let i = 0; i < segs; i++) {
    const r0 = 0.27 - i * 0.018;
    const g = new THREE.CylinderGeometry(r0 - 0.018, r0, segH, 6);
    const y = i * segH + segH / 2;
    parts.push(tint(placed(g, lean(y), y, 0), i % 2 ? ring : trunk));
  }
  const topY = segs * segH;
  const topX = lean(topY);
  for (let k = 0; k < 7; k++) {
    const yaw = (k / 7) * Math.PI * 2;
    const leaf = new THREE.BoxGeometry(0.55, 0.05, 2.9);
    leaf.translate(0, 0, 1.45);
    leaf.rotateX(0.42 + (k % 2) * 0.16);
    leaf.rotateY(yaw);
    leaf.translate(topX, topY, 0);
    parts.push(tint(leaf, k % 2 ? frond : frondHi));
  }
  for (let k = 0; k < 3; k++) {
    const a = (k / 3) * Math.PI * 2;
    parts.push(
      tint(
        placed(
          new THREE.IcosahedronGeometry(0.17, 0),
          topX + Math.cos(a) * 0.22,
          topY - 0.18,
          Math.sin(a) * 0.22
        ),
        C(0x6b4a2a)
      )
    );
  }
  return merged(parts);
};

/** An agave clump: spiky blue-green leaves fanning out. */
export const agaveGeometry = (): THREE.BufferGeometry => {
  const parts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 9; k++) {
    const yaw = (k / 9) * Math.PI * 2;
    const leaf = new THREE.ConeGeometry(0.16, 1.5, 4);
    leaf.translate(0, 0.75, 0);
    leaf.rotateZ(0.55 + (k % 3) * 0.18);
    leaf.rotateY(yaw);
    parts.push(tint(leaf, C(k % 2 ? 0x5f8f7a : 0x77a58a)));
  }
  parts.push(
    tint(placed(new THREE.ConeGeometry(0.2, 1.8, 4), 0, 0.9, 0), C(0x5f8f7a))
  );
  return merged(parts);
};

/** A beach hut: a pastel box (white trim), a pitched roof, a door and a shuttered window. */
export const hutGeometry = (): THREE.BufferGeometry => {
  const wall = C(0xffffff);
  const trim = C(0xf4efe4);
  const roof = C(0xc85a48);
  const door = C(0x3b6d8f);
  const slope = Math.atan2(1.1, 2.1);
  return merged([
    tint(placed(new THREE.BoxGeometry(4.6, 0.4, 4.2), 0, 0.2, 0), trim),
    tint(placed(new THREE.BoxGeometry(4.2, 2.6, 3.8), 0, 1.7, 0), wall),
    ...[-1, 1].map((side) =>
      tint(
        placed(
          new THREE.BoxGeometry(4.7, 0.18, 2.5).rotateX(side * slope),
          0,
          3.45,
          side * 1.05
        ),
        roof
      )
    ),
    tint(placed(new THREE.BoxGeometry(1.0, 1.9, 0.08), 0.9, 1.35, -1.94), door),
    tint(placed(new THREE.BoxGeometry(1.0, 0.8, 0.08), -1.0, 1.9, -1.94), door),
  ]);
};

/** A parasol: a pole and a canopy (the canopy's colour comes from the instance). */
export const parasolGeometry = (): THREE.BufferGeometry =>
  merged([
    tint(
      placed(new THREE.CylinderGeometry(0.05, 0.05, 2.4, 5), 0, 1.2, 0),
      C(0xdedede)
    ),
    tint(placed(new THREE.ConeGeometry(1.5, 0.6, 8), 0, 2.35, 0), C(0xffffff)),
    tint(
      placed(new THREE.BoxGeometry(0.8, 0.04, 1.8), 0.9, 0.04, 0),
      C(0xffffff)
    ),
  ]);

/** A lifeguard tower: four stilts, a cabin, a ramp and a red roof. */
export const towerGeometry = (): THREE.BufferGeometry => {
  const wood = C(0xe9e2d0);
  const red = C(0xd64532);
  return merged([
    ...[-1, 1].flatMap((x) =>
      [-1, 1].map((z) =>
        tint(
          placed(new THREE.BoxGeometry(0.2, 2.6, 0.2), x * 1.2, 1.3, z * 1.2),
          wood
        )
      )
    ),
    tint(placed(new THREE.BoxGeometry(3.0, 2.0, 3.0), 0, 3.6, 0), wood),
    tint(
      placed(new THREE.BoxGeometry(2.4, 0.9, 0.05), 0, 3.9, -1.53),
      C(0x36506a)
    ),
    tint(
      placed(
        new THREE.ConeGeometry(2.5, 1.0, 4),
        0,
        5.1,
        0,
        1,
        1,
        1,
        Math.PI / 4
      ),
      red
    ),
    tint(
      placed(new THREE.BoxGeometry(0.9, 0.08, 3.6).rotateX(0.75), 0, 1.3, -2.6),
      wood
    ),
  ]);
};

/** A white post-and-rope fence section, 3 m long (along z). */
export const fenceGeometry = (): THREE.BufferGeometry =>
  merged([
    ...[-1.4, 0, 1.4].map((z) =>
      tint(
        placed(new THREE.BoxGeometry(0.12, 1.0, 0.12), 0, 0.5, z),
        C(0xf6f4ee)
      )
    ),
    tint(placed(new THREE.BoxGeometry(0.05, 0.05, 3), 0, 0.85, 0), C(0xc9a978)),
    tint(placed(new THREE.BoxGeometry(0.05, 0.05, 3), 0, 0.5, 0), C(0xc9a978)),
  ]);

/** A lighthouse: a white tapered tower with red bands, a gallery and a lamp room. */
export const lighthouseGeometry = (): THREE.BufferGeometry => {
  const white = C(0xf4f2ec);
  const red = C(0xcf3b2f);
  const parts: THREE.BufferGeometry[] = [
    tint(
      placed(new THREE.CylinderGeometry(4.2, 5, 3, 10), 0, 1.5, 0),
      C(0x8d8a80)
    ),
  ];
  for (let i = 0; i < 5; i++) {
    const r0 = 3.2 - i * 0.42;
    parts.push(
      tint(
        placed(
          new THREE.CylinderGeometry(r0 - 0.42, r0, 5, 10),
          0,
          5.5 + i * 5,
          0
        ),
        i % 2 ? red : white
      )
    );
  }
  parts.push(
    tint(
      placed(new THREE.CylinderGeometry(1.9, 1.9, 0.4, 10), 0, 28.2, 0),
      C(0x333a44)
    ),
    tint(
      placed(new THREE.CylinderGeometry(1.1, 1.1, 2.2, 8), 0, 29.5, 0),
      C(0xfff1b0)
    ),
    tint(placed(new THREE.ConeGeometry(1.4, 1.6, 8), 0, 31.4, 0), red)
  );
  return merged(parts);
};

/** A street lamp: a dark post, an arm over the road (toward −x) and a lamp head. */
export const lampGeometry = (): THREE.BufferGeometry => {
  const post = C(0x2f3540);
  return merged([
    tint(placed(new THREE.CylinderGeometry(0.08, 0.11, 6, 6), 0, 3, 0), post),
    tint(placed(new THREE.BoxGeometry(1.6, 0.08, 0.08), -0.8, 5.95, 0), post),
    tint(placed(new THREE.BoxGeometry(0.5, 0.14, 0.26), -1.5, 5.85, 0), post),
    tint(
      placed(new THREE.BoxGeometry(0.42, 0.04, 0.2), -1.5, 5.76, 0),
      C(0xfff2c4)
    ),
  ]);
};

/** A small tree in a stone planter. */
export const planterGeometry = (): THREE.BufferGeometry =>
  merged([
    tint(placed(new THREE.BoxGeometry(1.4, 0.7, 1.4), 0, 0.35, 0), C(0xb8b0a2)),
    tint(
      placed(new THREE.CylinderGeometry(0.1, 0.13, 1.6, 5), 0, 1.4, 0),
      C(0x6b5038)
    ),
    tint(
      placed(new THREE.IcosahedronGeometry(1.1, 0), 0, 2.8, 0, 1, 1.1, 1),
      C(0x4f8a46)
    ),
  ]);

/** A steel barrier section on posts, 3 m long (along z). */
export const barrierGeometry = (): THREE.BufferGeometry => {
  const steel = C(0xc3c8cf);
  const dark = C(0x5d636d);
  return merged([
    tint(placed(new THREE.BoxGeometry(0.1, 0.36, 3), 0, 0.62, 0), steel),
    tint(placed(new THREE.BoxGeometry(0.12, 0.06, 3), 0, 0.82, 0), dark),
    ...[-1.2, 1.2].map((z) =>
      tint(placed(new THREE.BoxGeometry(0.14, 0.8, 0.14), 0, 0.4, z), dark)
    ),
  ]);
};

/** A concrete block with a red and white stripe, 3 m long (the corners' barrier). */
export const blockGeometry = (): THREE.BufferGeometry =>
  merged([
    tint(
      placed(new THREE.BoxGeometry(0.6, 0.9, 2.96), 0, 0.45, 0),
      C(0xd9d6cf)
    ),
    tint(
      placed(new THREE.BoxGeometry(0.62, 0.22, 1.48), 0, 0.62, -0.74),
      C(0xd8352a)
    ),
    tint(
      placed(new THREE.BoxGeometry(0.62, 0.22, 1.48), 0, 0.62, 0.74),
      C(0xf6f4ef)
    ),
  ]);

/** A building: a unit box on y = 0 (scaled per instance; windows come from its material). */
export const buildingGeometry = (): THREE.BufferGeometry =>
  tint(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), C(0xffffff));

/**
 * The buildings' material: walls in the instance's colour, with windows every 2.6 m across and
 * 3 m up, worked out from the world position on each wall (so any size of box gets whole
 * windows), a darker ground floor band, and a roof colour on top. At dusk some windows are lit.
 */
export const buildingMaterial = (dark: boolean): THREE.MeshLambertMaterial => {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.dusk = { value: dark ? 1 : 0 };
    shader.vertexShader =
      'varying vec3 vBWorld;\nvarying vec3 vBNormal;\n' +
      shader.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        #ifdef USE_INSTANCING
          mat4 bModel = modelMatrix * instanceMatrix;
        #else
          mat4 bModel = modelMatrix;
        #endif
        vBWorld = (bModel * vec4(transformed, 1.0)).xyz;
        vBNormal = normalize(mat3(bModel) * objectNormal);`
      );
    shader.fragmentShader =
      'varying vec3 vBWorld;\nvarying vec3 vBNormal;\nuniform float dusk;\n' +
      'float bHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec3 bn = normalize(vBNormal);
        if (bn.y > 0.5) {
          diffuseColor.rgb = vec3(0.42, 0.36, 0.33);
        } else if (bn.y > -0.5) {
          vec2 t = normalize(vec2(-bn.z, bn.x));
          float u = dot(vBWorld.xz, t) / 2.6;
          float v = vBWorld.y / 3.0;
          vec2 cell = floor(vec2(u, v));
          vec2 f = fract(vec2(u, v));
          float win = step(0.28, f.x) * step(f.x, 0.72) * step(0.32, f.y) * step(f.y, 0.82);
          float lit = step(0.55, bHash(cell + floor(vBWorld.xz * 0.05))) * dusk;
          vec3 glass = mix(vec3(0.16, 0.2, 0.26), vec3(1.0, 0.82, 0.48), lit);
          vec3 shutter = diffuseColor.rgb * 0.62;
          float side = step(0.18, f.x) * step(f.x, 0.28) + step(0.72, f.x) * step(f.x, 0.82);
          side *= step(0.32, f.y) * step(f.y, 0.82);
          diffuseColor.rgb = mix(diffuseColor.rgb, shutter, side);
          diffuseColor.rgb = mix(diffuseColor.rgb, glass, win);
        }`
      );
  };
  mat.customProgramCacheKey = () => `buildings-${dark ? 1 : 0}`;
  return mat;
};
