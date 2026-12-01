import * as THREE from 'three';
import { makeRng } from '../shared/rng';
import type { RidgeStyle } from './scenes';

export const alpineSky = (
  zenith: THREE.Color,
  horizon: THREE.Color,
  sun: THREE.Vector3,
  dark: boolean
): THREE.ShaderMaterial =>
  new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      zenith: { value: zenith },
      horizon: { value: horizon },
      sun: { value: sun },
      glow: { value: new THREE.Color(dark ? 0xf8a782 : 0xfff0d7) },
      strength: { value: dark ? 0.48 : 0.21 },
    },
    vertexShader: `
      varying vec3 bearing;
      void main() {
        bearing = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec3 bearing;
      uniform vec3 zenith, horizon, sun, glow;
      uniform float strength;
      void main() {
        vec3 ray = normalize(bearing);
        float elevation = smoothstep(-0.035, 0.52, ray.y);
        float light = pow(max(dot(ray, sun), 0.0), 9.0) * strength;
        gl_FragColor = vec4(mix(mix(horizon, zenith, elevation), glow, light), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

/**
 * Two closed ranges, with each contour sharing its vertices with the slopes on either side. The
 * style sets the colours and heights per scene: snowy peaks (Alpine), low islands sinking into the
 * sea (Coast: no near ring), green hills specked with houses (City).
 */
export const alpineRidges = (
  seed: string,
  centre: THREE.Vector3,
  innerRadius: number,
  start: THREE.Vector3,
  heading: number,
  sun: THREE.Vector3,
  horizon: THREE.Color,
  style: RidgeStyle
): THREE.BufferGeometry => {
  const rng = makeRng(`alpine:${seed}`);
  const count = 112;
  const tau = 2 * Math.PI;
  const positions: number[] = [];
  const colors: number[] = [];
  const face = new THREE.Color();
  const normal = new THREE.Vector3();
  const across = new THREE.Vector3();
  const rock = new THREE.Color(style.rock);
  const shadedSnow = new THREE.Color(style.shadedSnow);
  const litSnow = new THREE.Color(style.litSnow);
  const forest = new THREE.Color(style.forest);
  const house = new THREE.Color();
  const houses = [0xe8e0d0, 0xd98c5f, 0xf2d6a2, 0xc9d3dc, 0xb8695a];
  for (const far of style.near ? [false, true] : [true]) {
    const crest = Math.max(far ? 850 : 450, innerRadius + (far ? 480 : 125));
    const radius = far
      ? [crest - 255, crest - 155, crest - 67, crest, crest + 95, crest + 170]
      : [
          innerRadius,
          (innerRadius + crest) / 2,
          crest - 48,
          crest,
          crest + 57,
          crest + 105,
        ];
    const phase = rng.next() * tau;
    const summit = Math.atan2(
      start.z - Math.cos(heading) * crest - centre.z,
      start.x + Math.sin(heading) * crest - centre.x
    );
    const peak = (angle: number, at: number, width: number): number =>
      Math.exp(-((1 - Math.cos(angle - at)) / (width * width)));
    const height = (a: number): number =>
      (far ? 145 : 57) +
      (far ? 62 : 30) * Math.sin(3 * a + phase) +
      (far ? 39 : 18) * Math.cos(5 * a - phase) +
      (far ? 7 : 9) * Math.sin(11 * a + phase) +
      (far ? 135 : 96) * peak(a, summit - 0.17, 0.105) +
      (far ? 104 : 61) * peak(a, summit + 0.065, 0.075);
    const contours = radius.map((r, row) =>
      Array.from({ length: count }, (_, i) => {
        const a = phase + ((i + (row % 2) * 0.43) / count) * tau;
        const d = r + (row === 0 ? 0 : (rng.next() - 0.5) * 20);
        const scale = [0, 0.24, 0.69, 1, 0.43, 0][row]!;
        const h = height(a) * style.scale + style.lift;
        return new THREE.Vector3(
          centre.x + Math.cos(a) * d,
          centre.y +
            scale *
              Math.max(
                style.lift < 0 ? style.lift : 6,
                h + (rng.next() - 0.5) * (far ? 10 : 17) * style.scale
              ),
          centre.z + Math.sin(a) * d
        );
      })
    );
    const drawFace = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => {
      normal.subVectors(b, a).cross(across.subVectors(c, a)).normalize();
      if (normal.y < 0) normal.negate();
      const exposure = Math.max(0, normal.dot(sun));
      const y = (a.y + b.y + c.y) / 3 - centre.y;
      const treeLine =
        29 + 10 * Math.sin(a.x * 0.047 + phase) + 5 * Math.cos(b.z * 0.082);
      const snow = style.snow
        ? THREE.MathUtils.smoothstep(
            y - (1 - normal.y) * 104,
            far ? 56 : 43,
            far ? 146 : 98
          )
        : 0;
      const snowColor = shadedSnow.clone().lerp(litSnow, exposure);
      face
        .copy(rock)
        .multiplyScalar(0.65 + exposure * 0.46)
        .lerp(snowColor, snow);
      if (!far)
        face.lerp(
          forest,
          0.82 * (1 - THREE.MathUtils.smoothstep(y, treeLine - 8, treeLine + 7))
        );
      // Without snow, the slopes are green (scrub, woods) down to rock or sand at the water.
      if (!style.snow)
        face.lerp(
          forest,
          0.7 * THREE.MathUtils.smoothstep(y, 2, 12) * (0.6 + 0.4 * normal.y)
        );
      if (style.town && y > 1 && rng.next() < 0.45)
        face.lerp(
          house.setHex(houses[rng.int(houses.length)] ?? 0xe8e0d0),
          0.7
        );
      face.lerp(horizon, far ? 0.38 : 0.13);
      for (const v of [a, b, c]) {
        const color = face
          .clone()
          .lerp(
            horizon,
            1 - THREE.MathUtils.smoothstep(v.y - centre.y, 0, far ? 105 : 57)
          );
        positions.push(v.x, v.y, v.z);
        colors.push(color.r, color.g, color.b);
      }
    };
    for (let row = 1; row < contours.length; row++) {
      const inner = contours[row - 1]!;
      const outer = contours[row]!;
      for (let i = 0; i < count; i++) {
        const j = (i + 1) % count;
        drawFace(inner[i]!, outer[i]!, inner[j]!);
        drawFace(inner[j]!, outer[i]!, outer[j]!);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return geo;
};

/** The same world-space snow tones on the bank ribbons and the valley floor. */
export const alpineSnow = (
  base: THREE.Color,
  shade: THREE.Color
): THREE.MeshBasicMaterial => {
  const mat = new THREE.MeshBasicMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: 2,
    polygonOffsetUnits: 2,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.snowBase = { value: base };
    shader.uniforms.snowShade = { value: shade };
    shader.vertexShader =
      'varying vec2 snowXZ;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\n snowXZ = (modelMatrix * vec4(position, 1.0)).xz;'
      );
    shader.fragmentShader =
      'varying vec2 snowXZ;\n uniform vec3 snowBase, snowShade;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
      float drift = sin(dot(snowXZ, vec2(0.072, 0.044))) * sin(dot(snowXZ, vec2(-0.039, 0.084)));
      diffuseColor.rgb *= mix(snowBase, snowShade, smoothstep(-0.65, 0.72, drift) * 0.65);`
      );
  };
  return mat;
};
