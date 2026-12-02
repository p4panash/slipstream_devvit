import * as THREE from 'three';

type RoadSample = { p: THREE.Vector3; halfWidth: number };

const SECTORS = 128;
const TAU = Math.PI * 2;

/** Shore sampled around the circuit, far enough out to enclose the verge on every lap. */
export const coastShore = (
  centre: THREE.Vector3,
  road: RoadSample[],
  verge: number
): {
  sand: THREE.BufferGeometry;
  sea: THREE.BufferGeometry;
  shoreAt: (angle: number) => number;
} => {
  const bearing = Array.from({ length: SECTORS }, (_, i) => {
    const angle = (i / SECTORS) * TAU;
    return { x: Math.cos(angle), z: Math.sin(angle) };
  });
  const envelope = bearing.map(({ x, z }) => {
    let edge = 0;
    for (const { p, halfWidth } of road) {
      const dx = p.x - centre.x;
      const dz = p.z - centre.z;
      const across = dx * z - dz * x;
      const clearance = halfWidth + verge + 10;
      if (Math.abs(across) < clearance)
        edge = Math.max(
          edge,
          dx * x + dz * z + Math.sqrt(clearance ** 2 - across ** 2)
        );
    }
    return edge;
  });
  const radii = envelope.map((edge, i) => {
    const near = (offset: number): number =>
      envelope[(i + offset + SECTORS) % SECTORS]!;
    const smooth =
      (near(-2) + 2 * near(-1) + 3 * edge + 2 * near(1) + near(2)) / 9;
    const a = (i * TAU) / SECTORS;
    return (
      Math.max(edge, smooth) + 2 + Math.sin(a * 7) + Math.cos(a * 11) * 0.6
    );
  });
  const shoreAt = (angle: number): number => {
    const n = (THREE.MathUtils.euclideanModulo(angle, TAU) / TAU) * SECTORS;
    return THREE.MathUtils.lerp(
      radii[Math.floor(n)]!,
      radii[(Math.floor(n) + 1) % SECTORS]!,
      n % 1
    );
  };

  const surface = (
    rows: { offset: number; height: number; shade: number }[]
  ): THREE.BufferGeometry => {
    const positions: number[] = [];
    const colors: number[] = [];
    const uv: number[] = [];
    const indices: number[] = [];
    for (const [j, row] of rows.entries()) {
      for (const [i, angle] of bearing.entries()) {
        const radius = Math.max(0, radii[i]! + row.offset);
        positions.push(angle.x * radius, row.height, angle.z * radius);
        colors.push(row.shade, row.shade, row.shade);
        uv.push(row.offset, 0);
        if (j === rows.length - 1) continue;
        const a = j * SECTORS + i;
        const b = j * SECTORS + ((i + 1) % SECTORS);
        if (radius > 0) indices.push(a, b, a + SECTORS);
        indices.push(b, b + SECTORS, a + SECTORS);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(positions, 3)
    );
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geometry.setIndex(indices);
    return geometry;
  };
  return {
    sand: surface([
      { offset: -2600, height: 0, shade: 1 },
      { offset: -10, height: 0, shade: 1 },
      { offset: -3, height: -0.1, shade: 0.9 },
      { offset: 0, height: -0.44, shade: 0.72 },
      { offset: 3, height: -0.85, shade: 0.66 },
    ]),
    sea: surface([
      { offset: -3, height: -0.44, shade: 1 },
      { offset: 0, height: -0.44, shade: 1 },
      { offset: 9, height: -0.44, shade: 1 },
      { offset: 28, height: -0.44, shade: 1 },
      { offset: 2400, height: -0.44, shade: 1 },
    ]),
    shoreAt,
  };
};

/** One water mesh carries the shallows, ocean glints and shore break. */
export const coastWater = (
  water: number,
  dark: boolean
): THREE.ShaderMaterial =>
  new THREE.ShaderMaterial({
    fog: true,
    uniforms: {
      ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
      shallows: { value: new THREE.Color(dark ? 0x52859a : 0x50c5bb) },
      ocean: { value: new THREE.Color(water) },
      foam: { value: new THREE.Color(dark ? 0xd5bfc2 : 0xf0f6e2) },
      time: { value: 0 },
    },
    vertexShader: /* glsl */ `
      #include <fog_pars_vertex>
      varying vec2 waterXZ;
      varying float shoreDistance;
      void main() {
        waterXZ = position.xz;
        shoreDistance = uv.x;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <fog_pars_fragment>
      uniform vec3 shallows, ocean, foam;
      uniform float time;
      varying vec2 waterXZ;
      varying float shoreDistance;

      void main() {
        float swell = sin(dot(waterXZ, vec2(0.09, 0.17)) - time * 0.6);
        float wave = dot(waterXZ, vec2(-0.19, 0.51)) + swell * 1.65 - time * 0.9;
        float ripples = sin(wave) * (1.0 - smoothstep(0.22, 1.15, fwidth(wave)));
        float breeze = 0.6 + 0.4 * sin(dot(waterXZ, vec2(0.22, 0.03)) - time * 0.35);
        float depth = smoothstep(0.0, 29.0, shoreDistance + swell * 1.2);
        vec3 water = mix(shallows, ocean, depth);
        water *= 1.0 + 0.07 * swell + 0.06 * ripples * breeze;
        water = mix(water, foam, 0.06 * smoothstep(0.76, 1.0, ripples * breeze) * (1.0 - depth * 0.65));

        float advance = sin(time * 0.66) * 0.9 + swell * 0.65;
        float breakLine = abs(shoreDistance - 2.2 - advance);
        float wash = (1.0 - smoothstep(0.12, 0.80, breakLine)) * (0.62 + ripples * 0.30);
        float foamEdge = (1.0 - smoothstep(0.10, 0.43, abs(shoreDistance - 0.35 - swell * 0.3)));
        gl_FragColor = vec4(mix(water, foam, max(wash, foamEdge * 0.55)), 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });
