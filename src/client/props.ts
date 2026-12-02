// Vertex-coloured scenery batched into one mesh per prop. Models are based at y = 0.
import * as THREE from 'three';
import { merged, placed, tint } from './mesh';

const C = (hex: number): THREE.Color => new THREE.Color(hex);

/** A tapered leaf with two facets on each side of its raised midrib. */
const leaf = (
  base: THREE.Vector3,
  middle: THREE.Vector3,
  tip: THREE.Vector3,
  across: THREE.Vector3,
  colour: THREE.Color
): THREE.BufferGeometry => {
  const edge = middle.clone().addScaledVector(across, 1);
  const other = middle.clone().addScaledVector(across, -1);
  const ridge = middle.clone();
  ridge.y += across.length() * 0.35;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [
        base,
        edge,
        ridge,
        edge,
        tip,
        ridge,
        base,
        ridge,
        other,
        ridge,
        tip,
        other,
      ].flatMap((point) => point.toArray()),
      3
    )
  );
  geometry.computeVertexNormals();
  return tint(geometry, colour);
};

/** A curved, continuous trunk with a crown of arching, feathered fronds. */
export const palmGeometry = (): THREE.BufferGeometry => {
  const parts: THREE.BufferGeometry[] = [];
  const height = 6.3;
  const lean = (t: number): number => 1.15 * t * t;
  const trunk = new THREE.CylinderGeometry(0.16, 0.28, height, 7, 18, true);
  const positions = trunk.getAttribute('position');
  const bark: number[] = [];
  const wood = C(0x9d8166);
  for (let i = 0; i < positions.count; i++) {
    const t = positions.getY(i) / height + 0.5;
    const ring = Math.round(t * 18);
    const flare = 1 + 0.26 * Math.pow(1 - t, 14);
    positions.setXYZ(
      i,
      positions.getX(i) * flare + lean(t),
      t * height,
      positions.getZ(i) * flare
    );
    const shade = ring % 3 === 1 ? 0.73 : ring % 3 === 2 ? 1.05 : 0.9;
    bark.push(wood.r * shade, wood.g * shade, wood.b * shade);
  }
  trunk.computeVertexNormals();
  trunk.setAttribute('color', new THREE.Float32BufferAttribute(bark, 3));
  trunk.deleteAttribute('uv');
  parts.push(trunk.toNonIndexed());

  const crown = new THREE.Vector3(lean(1), height, 0);
  parts.push(
    tint(
      placed(
        new THREE.IcosahedronGeometry(0.36, 0),
        crown.x,
        crown.y - 0.12,
        0,
        0.8,
        1.6,
        0.8
      ),
      C(0x867141)
    )
  );
  const green = [
    C(0x467c46),
    C(0x578b41),
    C(0x699e4a),
    C(0x3e754b),
    C(0x7ca34e),
  ];
  for (let k = 0; k < 10; k++) {
    const yaw = k * 2.4;
    const young = k >= 7;
    const direction = new THREE.Vector3(Math.cos(yaw), 0, Math.sin(yaw));
    const across = new THREE.Vector3(-direction.z, 0, direction.x);
    const length = (young ? 1.8 : 2.85) + 0.35 * Math.sin(k * 2.7);
    const rise = young ? 3.05 : 2.55 + 0.35 * Math.cos(k * 1.8);
    const fall = young ? 2.05 : 3.85 + 0.38 * Math.sin(k * 1.9);
    const spine = (t: number): THREE.Vector3 => {
      const point = crown.clone().addScaledVector(direction, length * t);
      point.y += rise * t - fall * t * t + (young ? 0.15 : -0.02);
      return point;
    };
    const colour = green[k % green.length]!;
    for (let j = 0; j < 5; j++) {
      const t = j / 5;
      parts.push(
        leaf(
          spine(t),
          spine(t + 0.1),
          spine(t + 0.2),
          across.clone().multiplyScalar(0.1 * (1 - t) + 0.033),
          colour
        )
      );
    }
    const leafletCount = young ? 5 : 8;
    for (let j = 0; j < leafletCount; j++) {
      const t = 0.11 + (j / leafletCount) * 0.79;
      const span = Math.pow(Math.sin(Math.PI * t), 0.8) * (young ? 0.48 : 0.75);
      for (const side of [-1, 1]) {
        const base = spine(t + (side > 0 ? 0.018 : 0));
        const middle = spine(t + 0.075).addScaledVector(
          across,
          span * side * 0.57
        );
        const tip = spine(t + 0.18).addScaledVector(across, span * side);
        middle.y -= span * 0.18;
        tip.y -= span * 0.51;
        const width = direction
          .clone()
          .multiplyScalar((0.093 + 0.04 * (1 - t)) * side);
        parts.push(leaf(base, middle, tip, width, colour));
      }
    }
  }
  return merged(parts);
};

/** Fleshy blue-green leaves with raised ribs and curled tips. */
export const agaveGeometry = (): THREE.BufferGeometry => {
  const parts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 12; k++) {
    const yaw = k * 2.4;
    const outer = k < 7;
    const reach = outer ? 0.94 : 0.52;
    const direction = new THREE.Vector3(Math.cos(yaw), 0, Math.sin(yaw));
    parts.push(
      leaf(
        new THREE.Vector3(0, 0.06, 0),
        new THREE.Vector3(
          direction.x * reach * 0.52,
          outer ? 0.62 : 0.95,
          direction.z * reach * 0.52
        ),
        new THREE.Vector3(
          direction.x * reach,
          (outer ? 0.53 : 1.46) + 0.12 * Math.sin(k),
          direction.z * reach
        ),
        new THREE.Vector3(-direction.z, 0, direction.x).multiplyScalar(
          outer ? 0.19 : 0.13
        ),
        C([0x477f72, 0x659b85, 0x85ad91][k % 3]!)
      )
    );
  }
  return merged(parts);
};

/** Beach grass in small, wind-swept clumps. */
export const duneGrassGeometry = (): THREE.BufferGeometry =>
  merged(
    Array.from({ length: 13 }, (_, i) => {
      const yaw = i * 2.4;
      const dx = Math.cos(yaw);
      const dz = Math.sin(yaw);
      const h = 0.32 + (i % 5) * 0.09;
      return leaf(
        new THREE.Vector3(dx * 0.17, 0, dz * 0.17),
        new THREE.Vector3(dx * 0.28 + 0.1, h * 0.64, dz * 0.28),
        new THREE.Vector3(dx * 0.52 + 0.34, h, dz * 0.52),
        new THREE.Vector3(-dz * 0.045, 0, dx * 0.045),
        C([0x97975c, 0xb5a977, 0x7d8c59][i % 3]!)
      );
    })
  );

/** A board-and-batten beach hut with a shaded porch. */
export const hutGeometry = (): THREE.BufferGeometry => {
  const box = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    hex: number
  ) => tint(placed(new THREE.BoxGeometry(w, h, d), x, y, z), C(hex));
  const parts = [
    box(4.5, 0.28, 4.65, 0, 0.35, -0.35, 0xe7d7b6),
    box(4.0, 2.4, 3.5, 0, 1.67, 0, 0xffffff),
    box(4.14, 0.16, 3.58, 0, 2.83, 0, 0xece9df),
    box(1.02, 1.98, 0.1, 0.97, 1.46, -1.78, 0xf1ece0),
    box(0.79, 1.77, 0.12, 0.97, 1.43, -1.81, 0x376c78),
    box(1.35, 0.93, 0.09, -0.88, 1.91, -1.78, 0xf9efe0),
    box(1.13, 0.7, 0.1, -0.88, 1.91, -1.82, 0x2d555f),
    box(0.06, 0.7, 0.12, -0.88, 1.91, -1.84, 0xeae3d5),
    box(1.48, 0.11, 0.22, -0.88, 1.49, -1.83, 0xf9efe0),
    box(1.32, 0.18, 0.5, 0.97, 0.12, -2.72, 0xb29771),
  ];
  for (const side of [-1, 1]) {
    parts.push(
      tint(
        placed(
          new THREE.BoxGeometry(4.53, 0.16, 2.27).rotateX(side * 0.34),
          0,
          3.27,
          side * 1.05
        ),
        C(0x617b83)
      ),
      box(0.15, 2.35, 0.15, side * 1.92, 1.6, -2.47, 0xf2eee3)
    );
    for (let k = 0; k < 8; k++)
      parts.push(
        box(0.025, 2.3, 0.045, side * 2.005, 1.65, (k - 3.5) * 0.46, 0xe8e5d7)
      );
  }
  const ends = new THREE.BufferGeometry();
  ends.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [
        -2, 3.03, -1.75, -2, 3.03, 1.75, -2, 3.63, 0, 2, 3.03, 1.75, 2, 3.03,
        -1.75, 2, 3.63, 0,
      ],
      3
    )
  );
  ends.computeVertexNormals();
  parts.push(tint(ends, C(0xdcded5)));
  return merged(parts);
};

/** An eight-panel parasol with a scalloped edge. */
export const parasolGeometry = (blue = false): THREE.BufferGeometry => {
  const parts = [
    tint(
      placed(new THREE.CylinderGeometry(0.035, 0.05, 2.38, 6), 0, 1.19, 0),
      C(0xc9a580)
    ),
    tint(
      placed(
        new THREE.BoxGeometry(0.92, 0.035, 1.73),
        0.73,
        0.035,
        0.33,
        1,
        1,
        1,
        -0.18
      ),
      C(blue ? 0xc98a63 : 0x6aaca7)
    ),
  ];
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const b = a + Math.PI / 4;
    const rim = (angle: number, y: number): number[] => [
      1.32 * Math.cos(angle),
      y,
      1.32 * Math.sin(angle),
    ];
    const left = rim(a, 2.12);
    const right = rim(b, 2.12);
    const scallop = rim((a + b) / 2, 1.99);
    const panel = new THREE.BufferGeometry();
    panel.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [0, 2.52, 0, ...right, ...left, ...left, ...right, ...scallop],
        3
      )
    );
    panel.computeVertexNormals();
    parts.push(tint(panel, C(i % 2 ? 0xf8ebd4 : blue ? 0x288eaa : 0xe16e53)));
  }
  return merged(parts);
};

/** The lifeguard station by the grid, with an open deck and stairs. */
export const towerGeometry = (): THREE.BufferGeometry => {
  const wood = 0xd7b68a;
  const frame = 0xf6ebd8;
  const glass = 0x426e78;
  const box = (
    w: number,
    h: number,
    d: number,
    x: number,
    y: number,
    z: number,
    hex: number
  ) => tint(placed(new THREE.BoxGeometry(w, h, d), x, y, z), C(hex));
  const parts = [
    box(3.55, 0.22, 4.0, 0, 2.24, -0.4, wood),
    box(3.05, 2.28, 2.55, 0, 3.45, 0.37, frame),
    box(3.52, 0.18, 3.33, 0, 4.58, 0.18, 0xd95741),
    tint(
      placed(
        new THREE.CylinderGeometry(1.23, 2.46, 0.68, 4).rotateY(Math.PI / 4),
        0,
        4.98,
        0.18
      ),
      C(0xd95741)
    ),
    box(2.58, 0.95, 0.07, 0, 3.67, -0.93, glass),
    box(0.09, 0.99, 0.09, 0, 3.67, -0.98, frame),
  ];
  for (const side of [-1, 1]) {
    for (const z of [-1.6, 1.18])
      parts.push(box(0.22, 2.3, 0.22, side * 1.51, 1.15, z, wood));
    parts.push(
      box(0.07, 0.98, 1.85, side * 1.53, 3.67, 0.32, glass),
      box(0.12, 1.03, 0.11, side * 1.55, 3.67, 0.32, frame),
      box(0.12, 0.85, 0.12, side * 1.65, 2.69, -2.25, frame),
      box(0.12, 0.1, 1.42, side * 1.65, 3.08, -1.61, frame),
      tint(
        placed(
          new THREE.BoxGeometry(0.13, 0.19, 3.25).rotateX(0.78),
          side * 0.66,
          1.15,
          -3.48
        ),
        C(wood)
      )
    );
  }
  for (let i = 0; i < 8; i++)
    parts.push(
      box(1.38, 0.11, 0.37, 0, 0.25 + 0.27 * i, -4.44 + 0.29 * i, wood)
    );
  return merged(parts);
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

/** A tapered street light with a curved arm, facing the road (toward −x). */
export const lampGeometry = (): THREE.BufferGeometry => {
  const post = C(0x424957);
  const arm = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(0, 4.65, 0),
    new THREE.Vector3(0, 6.08, 0),
    new THREE.Vector3(-1.28, 6.04, 0)
  );
  return merged([
    tint(
      placed(new THREE.CylinderGeometry(0.13, 0.2, 0.38, 6), 0, 0.19, 0),
      post
    ),
    tint(
      placed(new THREE.CylinderGeometry(0.065, 0.116, 4.69, 7), 0, 2.45, 0),
      post
    ),
    tint(new THREE.TubeGeometry(arm, 8, 0.065, 6, false), post),
    tint(placed(new THREE.BoxGeometry(0.66, 0.12, 0.27), -1.42, 6, 0), post),
    tint(
      placed(new THREE.BoxGeometry(0.54, 0.037, 0.21), -1.42, 5.94, 0),
      C(0xffe6aa)
    ),
  ]);
};

/** A broad-canopied street tree in a raised stone planter. */
export const planterGeometry = (): THREE.BufferGeometry => {
  const leaves = [0x53744b, 0x63814d, 0x708c56, 0x597c50];
  const bark = C(0x745a44);
  return merged([
    tint(
      placed(new THREE.BoxGeometry(1.58, 0.64, 1.58), 0, 0.32, 0),
      C(0x827d73)
    ),
    tint(
      placed(new THREE.BoxGeometry(1.72, 0.13, 1.72), 0, 0.63, 0),
      C(0xbeac91)
    ),
    tint(
      placed(new THREE.BoxGeometry(1.36, 0.04, 1.36), 0, 0.7, 0),
      C(0x635548)
    ),
    tint(
      placed(new THREE.CylinderGeometry(0.1, 0.17, 1.85, 7), 0, 1.61, 0),
      bark
    ),
    ...[0, 1, 2, 3].flatMap((i) => {
      const yaw = (i * Math.PI) / 2 + 0.15;
      const x = Math.cos(yaw);
      const z = Math.sin(yaw);
      const ht = 2.7 + 0.25 * Math.sin(i * 3);
      return [
        tint(
          placed(
            new THREE.CylinderGeometry(0.065, 0.095, 0.92, 5).rotateZ(-0.54),
            x * 0.23,
            ht - 0.62,
            z * 0.23,
            1,
            1,
            1,
            -yaw
          ),
          bark
        ),
        tint(
          placed(
            new THREE.IcosahedronGeometry(0.98, 1),
            x * 0.64,
            ht,
            z * 0.64,
            1.06,
            0.79,
            1.03
          ),
          C(leaves[i]!)
        ),
      ];
    }),
    tint(
      placed(
        new THREE.IcosahedronGeometry(1.08, 1),
        -0.08,
        3.25,
        0.03,
        1.07,
        0.74,
        1.03
      ),
      C(0x678550)
    ),
  ]);
};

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

/** A sloping concrete barrier with painted panels on both sides. */
export const blockGeometry = (): THREE.BufferGeometry => {
  const profile = new THREE.Shape();
  profile.moveTo(-0.35, 0);
  profile.lineTo(-0.35, 0.2);
  profile.lineTo(-0.17, 0.52);
  profile.lineTo(-0.13, 0.88);
  profile.lineTo(0.13, 0.88);
  profile.lineTo(0.17, 0.52);
  profile.lineTo(0.35, 0.2);
  profile.lineTo(0.35, 0);
  profile.closePath();
  const concrete = new THREE.ExtrudeGeometry(profile, {
    depth: 2.94,
    bevelEnabled: false,
  });
  return merged([
    tint(concrete.translate(0, 0, -1.47), C(0xd0c7bb)),
    ...[-1, 1].flatMap((side) =>
      [-1, 1].map((panel) =>
        tint(
          placed(
            new THREE.PlaneGeometry(1.43, 0.24)
              .rotateX(-0.11)
              .rotateY((side * Math.PI) / 2),
            side * 0.151,
            0.745,
            panel * 0.735
          ),
          C(panel < 0 ? 0xb83833 : 0xe7ddd0)
        )
      )
    ),
  ]);
};
