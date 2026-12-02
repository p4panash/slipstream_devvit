import * as THREE from 'three';
import { merged, placed, tint } from './mesh';

/** Two rooflines for the same family of masonry street buildings. */
export const buildingGeometry = (tiled = false): THREE.BufferGeometry => {
  const white = new THREE.Color(0xffffff);
  const box = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number
  ) => tint(placed(new THREE.BoxGeometry(w, h, d), x, y, z), white);
  const eaves = box(1.075, 0.035, 1.075, 0, 0.99, 0);
  const roof = tiled
    ? [
        tint(
          new THREE.CylinderGeometry(0.39, 0.76, 0.15, 4)
            .rotateY(Math.PI / 4)
            .translate(0, 1.0825, 0),
          white
        ),
        box(0.11, 0.14, 0.09, -0.22, 1.17, 0.18),
      ]
    : [
        box(1.025, 0.05, 1.025, 0, 1.022, 0),
        box(0.45, 0.11, 0.36, 0.16, 1.085, -0.19),
        box(0.06, 0.09, 0.09, -0.27, 1.077, 0.31),
      ];
  return merged([box(1, 0.98, 1, 0, 0.49, 0), eaves, ...roof]);
};

/** Façades use each block's local axes and dimensions to fit whole bays to every wall. */
export const buildingMaterial = (dark: boolean): THREE.MeshLambertMaterial => {
  const mat = new THREE.MeshLambertMaterial({
    vertexColors: true,
    flatShading: true,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.dusk = { value: dark ? 1 : 0 };
    const varyings = `
      varying vec3 facadePosition, facadeNormal, facadeSize;
      varying float facadeSeed;
    `;
    shader.vertexShader =
      varyings +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
      facadePosition = position;
      facadeNormal = normal;
      mat4 facadeModel = modelMatrix;
      #ifdef USE_INSTANCING
        facadeModel *= instanceMatrix;
      #endif
      facadeSize = vec3(length(facadeModel[0].xyz), length(facadeModel[1].xyz), length(facadeModel[2].xyz));
      facadeSeed = dot(facadeSize, vec3(1.37, 2.71, 3.13));`
      );
    shader.fragmentShader =
      varyings +
      `
        uniform float dusk;
        float windowHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        float facadeBand(float value, float start, float end, float aa) {
          return smoothstep(start - aa, start + aa, value) * (1.0 - smoothstep(end - aa, end + aa, value));
        }
      ` +
      shader.fragmentShader
        .replace(
          '#include <color_fragment>',
          `#include <color_fragment>
        bool sideWall = abs(facadeNormal.x) > 0.5;
        float face = sideWall ? facadeNormal.x + 1.0 : facadeNormal.z + 2.0;
        float u = (sideWall ? facadePosition.z : facadePosition.x) + 0.5;
        float width = sideWall ? facadeSize.z : facadeSize.x;
        float bays = max(1.0, floor(width / 2.45 + 0.5));
        float floors = max(2.0, floor(facadeSize.y / 3.0 + 0.5));
        vec2 grid = vec2(u * bays, facadePosition.y * floors);
        vec2 aa = clamp(fwidth(grid) * 0.6, vec2(0.006), vec2(0.15));
        vec2 cell = fract(grid);
        float buildingStyle = fract(facadeSeed * 0.17);
        float lightInWindow = 0.0;

        if (facadePosition.y >= 0.975) {
          bool slope = abs(facadeNormal.y) > 0.05 && abs(facadeNormal.y) < 0.99;
          vec3 tile = mix(vec3(0.30, 0.115, 0.070), vec3(0.48, 0.205, 0.125), buildingStyle);
          diffuseColor.rgb = slope ? tile : mix(vec3(0.16, 0.17, 0.18), diffuseColor.rgb * 0.8, 0.37);
        } else if (abs(facadeNormal.y) < 0.5) {
          vec3 plaster = diffuseColor.rgb;
          vec3 stone = mix(plaster, vec3(0.69, 0.59, 0.46), 0.58);
          bool groundFloor = grid.y < 1.0;
          diffuseColor.rgb = groundFloor ? stone * 0.76 : plaster;
          float stringcourse = facadeBand(cell.y, 0.02, 0.07, aa.y);
          float groundCornice = facadeBand(grid.y, 0.87, 0.98, aa.y);
          float quoin = 1.0 - smoothstep(0.06, 0.16, min(grid.x, bays - grid.x));
          diffuseColor.rgb = mix(diffuseColor.rgb, stone * 0.92, max(quoin * 0.75, stringcourse * 0.60));
          diffuseColor.rgb = mix(diffuseColor.rgb, stone * 0.56, groundCornice);

          float broad = groundFloor ? 0.33 : mix(0.19, 0.24, buildingStyle);
          float x = abs(cell.x - 0.5);
          float arch = sqrt(max(0.0, 1.0 - pow(x / (broad + 0.055), 2.0)));
          float bottom = groundFloor ? 0.11 : 0.22;
          float top = (groundFloor ? 0.65 : 0.69) + (buildingStyle > 0.42 ? 0.13 * arch : 0.055);
          float trim = (1.0 - smoothstep(broad + 0.035 - aa.x, broad + 0.035 + aa.x, x))
            * facadeBand(cell.y, bottom - 0.04, top + 0.05, aa.y);
          float glass = (1.0 - smoothstep(broad - aa.x, broad + aa.x, x))
            * facadeBand(cell.y, bottom, top, aa.y);
          float sill = (1.0 - smoothstep(broad + 0.06 - aa.x, broad + 0.06 + aa.x, x))
            * facadeBand(cell.y, bottom - 0.065, bottom - 0.025, aa.y);
          vec3 windowTrim = mix(stone, vec3(0.53, 0.48, 0.39), 0.38);
          diffuseColor.rgb = mix(diffuseColor.rgb, windowTrim, trim);
          diffuseColor.rgb = mix(diffuseColor.rgb, windowTrim * 0.68, sill);

          float muntin = 1.0 - smoothstep(0.022 - aa.x, 0.022 + aa.x, x);
          muntin = max(muntin, facadeBand(cell.y, 0.52, 0.555, aa.y));
          float reflection = smoothstep(0.33, 0.73, cell.y + 0.38 * cell.x);
          vec3 glazing = mix(vec3(0.026, 0.054, 0.066), vec3(0.095, 0.164, 0.188), reflection);
          float rnd = windowHash(floor(grid) + vec2(facadeSeed, face * 3.1));
          float lit = dusk * step(0.56, rnd);
          glazing = mix(glazing, vec3(0.62, 0.31, 0.112) * (0.50 + reflection * 0.45), lit);
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(glazing, vec3(0.105, 0.122, 0.107), muntin * 0.87), glass);
          lightInWindow = lit * glass * (1.0 - muntin) * (0.4 + 0.6 * rnd);

          if (groundFloor) {
            float valance = facadeBand(cell.y, 0.73, 0.84, aa.y)
              * (1.0 - smoothstep(0.37 - aa.x, 0.37 + aa.x, x));
            vec3 awning = mix(vec3(0.045, 0.19, 0.18), vec3(0.32, 0.085, 0.053), step(0.6, buildingStyle));
            diffuseColor.rgb = mix(diffuseColor.rgb, awning, valance);
          }
        }`
        )
        .replace(
          '#include <emissivemap_fragment>',
          '#include <emissivemap_fragment>\n totalEmissiveRadiance += vec3(0.48, 0.23, 0.072) * lightInWindow;'
        );
  };
  mat.customProgramCacheKey = () => `city-facades-${dark ? 1 : 0}`;
  return mat;
};

/** Sidewalk slabs follow the track, with joints every two metres along the ribbon. */
export const pavementMaterial = (): THREE.MeshBasicMaterial => {
  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
  });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader =
      'varying vec2 paving;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n paving = uv;'
      );
    shader.fragmentShader =
      'varying vec2 paving;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
      float row = floor(paving.x * 2.0);
      float offset = paving.y + row * 0.5;
      float joint = abs(fract(offset + 0.5) - 0.5);
      float joinAA = min(0.3, fwidth(offset));
      float grouted = (1.0 - smoothstep(0.025, 0.025 + joinAA, joint)) * (1.0 - joinAA * 2.0);
      float centerJoint = 1.0 - smoothstep(0.003, 0.013 + fwidth(paving.x), abs(paving.x - 0.5));
      float variation = sin(floor(offset) * 2.4 + row * 7.0) * 0.025;
      diffuseColor.rgb *= 1.0 + variation - max(grouted * 0.16, centerJoint * 0.15);`
      );
  };
  return mat;
};
