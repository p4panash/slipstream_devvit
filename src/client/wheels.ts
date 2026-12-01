import * as THREE from 'three';
import type { CarModelId } from '../shared/looks';
import { merged, tint } from './mesh';

type Spokes = {
  count: number;
  root: number;
  tip: number;
  sweep?: number;
  split?: number;
};

type Rim = {
  radius: number;
  face: number;
  lip: number;
  dish?: number;
} & ({ spokes: Spokes } | { vents: { count: number; length: number } });

const RIMS: Record<CarModelId, Rim> = {
  saloon: {
    radius: 0.69,
    face: 0x929eab,
    lip: 0xb6c1cb,
    spokes: { count: 5, root: 0.09, tip: 0.13 },
  },
  hyper: {
    radius: 0.75,
    face: 0x555f70,
    lip: 0x8c99a9,
    spokes: { count: 7, root: 0.075, tip: 0.052, sweep: 0.16 },
  },
  wing: {
    radius: 0.72,
    face: 0xa97740,
    lip: 0xd6ac6b,
    spokes: { count: 6, root: 0.09, tip: 0.085 },
  },
  gt: {
    radius: 0.74,
    face: 0xb2bbca,
    lip: 0xc3cddb,
    spokes: { count: 5, root: 0.085, tip: 0.049, split: 0.16 },
  },
  wedge: {
    radius: 0.68,
    face: 0x8793a0,
    lip: 0xaeb8c2,
    spokes: { count: 10, root: 0.055, tip: 0.1, sweep: 0.24 },
  },
  muscle: {
    radius: 0.67,
    face: 0x696872,
    lip: 0xc3c0ba,
    dish: 0.022,
    spokes: { count: 5, root: 0.11, tip: 0.2 },
  },
  cruiser: {
    radius: 0.65,
    face: 0x9d8c77,
    lip: 0xc5b6a3,
    dish: 0.017,
    vents: { count: 6, length: 0.18 },
  },
  hatch: {
    radius: 0.65,
    face: 0xb9bec1,
    lip: 0xd0d5d8,
    spokes: { count: 10, root: 0.07, tip: 0.08 },
  },
  suv: {
    radius: 0.62,
    face: 0x586579,
    lip: 0x8a98ab,
    spokes: { count: 6, root: 0.15, tip: 0.17, sweep: 0.06 },
  },
  van: {
    radius: 0.61,
    face: 0x7d8590,
    lip: 0xa2a9ae,
    vents: { count: 8, length: 0.105 },
  },
};

/** Widen the track just enough to bring the wheel faces out under the arches, in metres. */
export const wheelOffset = (id: CarModelId, front: boolean): number =>
  OFFSETS[id]?.[front ? 0 : 1] ?? 0;

const OFFSETS: Partial<Record<CarModelId, readonly [number, number]>> = {
  gt: [0.015, 0.015],
  muscle: [0.02, 0.032],
  hatch: [0.058, 0.05],
  suv: [0.032, 0.037],
  van: [0.012, 0.012],
};

const SEGMENTS = 24;
const rubber = new THREE.Color(0x23262d);
const brakeDisc = new THREE.Color(0x353c46);

const revolve = (profile: readonly (readonly [number, number])[]) =>
  new THREE.LatheGeometry(
    profile.map(([radius, x]) => new THREE.Vector2(radius, x)),
    SEGMENTS
  ).rotateZ(-Math.PI / 2);

const disc = (outer: number, inner: number, width: number, x: number) =>
  new THREE.CylinderGeometry(outer, inner, width, SEGMENTS)
    .rotateZ(-Math.PI / 2)
    .translate(x, 0, 0);

const extrude = (shape: THREE.Shape, x: number) =>
  new THREE.ExtrudeGeometry(shape, {
    depth: 0.012,
    bevelEnabled: false,
    curveSegments: 8,
  })
    .rotateY(Math.PI / 2)
    .translate(x - 0.012, 0, 0);

const radial = (radius: number, angle: number, tangent: number) =>
  new THREE.Vector2(
    radius * Math.cos(angle) - tangent * Math.sin(angle),
    radius * Math.sin(angle) + tangent * Math.cos(angle)
  );

const spokeShape = (spoke: Spokes, r: number, angle: number): THREE.Shape => {
  const tipAngle = angle + (spoke.sweep ?? 0);
  const split = spoke.split ?? 0;
  const tip = spoke.tip * r;
  const points = [
    radial(r * 0.18, angle, -spoke.root * r),
    radial(r * 0.93, tipAngle - split, -tip),
  ];
  if (split) {
    // Both branches share one root and leave a cutout between the tips.
    points.push(
      radial(r * 0.93, tipAngle - split, tip),
      radial(r * 0.48, angle, 0),
      radial(r * 0.93, tipAngle + split, -tip)
    );
  }
  points.push(
    radial(r * 0.93, tipAngle + split, tip),
    radial(r * 0.18, angle, spoke.root * r)
  );
  return new THREE.Shape(points);
};

/** Build the tyre and rim around the original axle, with the rim facing out of the car. */
export const wheelGeometry = (
  id: CarModelId,
  radius: number,
  width: number,
  side: number
): THREE.BufferGeometry => {
  const rim = RIMS[id];
  const outer = width / 2;
  const r = radius * rim.radius;
  const faceX = outer - 0.015 - (rim.dish ?? 0);
  const face = new THREE.Color(rim.face);
  const lip = new THREE.Color(rim.lip);
  const tyre = revolve([
    [0, -outer],
    [radius * 0.83, -outer],
    [radius * 0.96, -outer + width * 0.11],
    [radius, -outer + width * 0.25],
    [radius, outer - width * 0.24],
    [radius * 0.96, outer - width * 0.085],
    [radius * 0.85, outer],
    [r * 0.995, outer],
    [r * 0.995, faceX - 0.055],
  ]);
  const rimLip = revolve([
    [r * 1.01, outer - 0.018],
    [r * 0.98, outer - 0.003],
    [r * 0.91, outer - 0.003],
    [r * 0.86, outer - 0.015],
    [r * 0.86, faceX - 0.015],
  ]);
  const parts = [
    tint(tyre, rubber),
    tint(rimLip, lip),
    tint(disc(r * 0.93, r * 0.93, 0.02, faceX - 0.05), brakeDisc),
    tint(disc(r * 0.22, r * 0.28, 0.017, faceX + 0.003), lip),
  ];
  if ('spokes' in rim) {
    const { spokes } = rim;
    for (let i = 0; i < spokes.count; i++) {
      const shape = spokeShape(spokes, r, (i * 2 * Math.PI) / spokes.count);
      parts.push(tint(extrude(shape, faceX), face));
    }
  } else {
    const plate = new THREE.Shape().absarc(0, 0, r * 0.93, 0, 2 * Math.PI);
    for (let i = 0; i < rim.vents.count; i++) {
      const angle = (i * 2 * Math.PI) / rim.vents.count;
      const centre = radial(r * 0.62, angle, 0);
      plate.holes.push(
        new THREE.Path().absellipse(
          centre.x,
          centre.y,
          r * 0.1,
          r * rim.vents.length,
          0,
          2 * Math.PI,
          true,
          angle
        )
      );
    }
    parts.push(tint(extrude(plate, faceX), face));
  }
  const wheel = merged(parts);
  if (side < 0) wheel.rotateY(Math.PI);
  return wheel;
};
