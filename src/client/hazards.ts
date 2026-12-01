import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { merged, placed, tint } from './mesh';

const rubber = new THREE.Color(0x252731);
const metal = new THREE.Color(0x414653);

const paintedBox = (
  w: number,
  h: number,
  d: number,
  radius: number,
  color: THREE.Color
): THREE.BufferGeometry =>
  tint(new RoundedBoxGeometry(w, h, d, 1, radius), color);

/** A weighted boot and two reflective bands on a tapered shell. */
export const coneGeometry = (orange: THREE.Color): THREE.BufferGeometry => {
  const profile: [number, number, THREE.Color][] = [
    [0.105, 0.27, orange],
    [0.35, 0.205, new THREE.Color(0xdce9ee)],
    [0.475, 0.171, orange],
    [0.57, 0.146, new THREE.Color(0xdce9ee)],
    [0.695, 0.113, orange],
    [0.89, 0.06, orange],
  ];
  const parts: THREE.BufferGeometry[] = [
    placed(paintedBox(0.69, 0.115, 0.69, 0.035, rubber), 0, 0.058, 0),
    placed(paintedBox(0.54, 0.055, 0.54, 0.023, orange), 0, 0.115, 0),
  ];
  for (const [i, [y, radius, color]] of profile.entries()) {
    const next = profile[i + 1];
    if (!next) break;
    const [top, topRadius] = next;
    parts.push(
      tint(
        new THREE.CylinderGeometry(
          topRadius,
          radius,
          top - y,
          12,
          1,
          true
        ).translate(0, (top + y) / 2, 0),
        color
      )
    );
  }
  const lip = new THREE.LatheGeometry(
    [
      [0.06, 0.889],
      [0.06, 0.899],
      [0.052, 0.908],
      [0.036, 0.908],
      [0.028, 0.899],
      [0.028, 0.881],
    ].map(([r, y]) => new THREE.Vector2(r, y)),
    12
  );
  parts.push(
    tint(lip, orange),
    tint(
      new THREE.CylinderGeometry(0.029, 0.029, 0.008, 12).translate(
        0,
        0.879,
        0
      ),
      rubber
    )
  );
  return merged(parts);
};

/** The six-lobed outline also appears on the box that dispenses the trap. */
const trapOutline = (radius: number): THREE.Shape => {
  const points: THREE.Vector2[] = [];
  for (let arm = 0; arm < 6; arm++) {
    const angle = (arm * Math.PI) / 3 + Math.PI / 2;
    for (const [offset, scale] of [
      [-0.45, 0.73],
      [-0.17, 1],
      [0.17, 1],
      [0.45, 0.73],
    ] as const) {
      points.push(
        new THREE.Vector2(
          Math.cos(angle + offset) * radius * scale,
          Math.sin(angle + offset) * radius * scale
        )
      );
    }
  }
  const shape = new THREE.Shape(points);
  shape.closePath();
  return shape;
};

const trapStamp = (radius: number, depth: number): THREE.ExtrudeGeometry =>
  new THREE.ExtrudeGeometry(trapOutline(radius), {
    depth,
    bevelEnabled: false,
  });

/** A low armoured pad with a luminous core. The core doubles as the ownership indicator. */
export const trapGeometry = (
  magenta: THREE.Color
): { body: THREE.BufferGeometry; lights: THREE.BufferGeometry } => {
  const housing = new THREE.ExtrudeGeometry(trapOutline(1.03), {
    depth: 0.105,
    bevelThickness: 0.055,
    bevelSize: 0.065,
    bevelSegments: 1,
  })
    .rotateX(-Math.PI / 2)
    .translate(0, 0.057, 0);
  const body = [
    tint(housing, rubber),
    tint(
      trapStamp(0.98, 0.092)
        .rotateX(-Math.PI / 2)
        .translate(0, 0.159, 0),
      magenta
    ),
    tint(
      new THREE.CylinderGeometry(0.49, 0.59, 0.16, 6).translate(0, 0.27, 0),
      metal
    ),
    tint(
      new THREE.CylinderGeometry(0.39, 0.43, 0.055, 6).translate(0, 0.365, 0),
      rubber
    ),
  ];
  const light = new THREE.CylinderGeometry(0.32, 0.35, 0.07, 6).translate(
    0,
    0.402,
    0
  );
  const lights: THREE.BufferGeometry[] = [light];
  for (let arm = 0; arm < 6; arm++) {
    const angle = (arm * Math.PI) / 3 + Math.PI / 2;
    const x = Math.cos(angle);
    const z = -Math.sin(angle);
    body.push(
      paintedBox(0.32, 0.08, 0.29, 0.027, metal)
        .rotateY(angle)
        .translate(x * 0.79, 0.265, z * 0.79)
    );
    lights.push(
      new THREE.BoxGeometry(0.11, 0.014, 0.21)
        .rotateY(angle)
        .translate(x * 0.82, 0.309, z * 0.82)
    );
  }
  return { body: merged(body), lights: merged(lights) };
};

/** A gold, reinforced supply case with a trap badge on every side. */
/**
 * A question mark (a box gives a random item), about `size` × 2 tall, centred, facing +z: the hook
 * (a thick arc), its stem and the dot.
 */
const questionStamp = (size: number, depth: number): THREE.ExtrudeGeometry => {
  const s = size * 0.7;
  const cy = 0.33 * s;
  const outer = 0.32 * s;
  const inner = 0.15 * s;
  const from = (165 * Math.PI) / 180;
  const to = -Math.PI / 2;
  const hook = new THREE.Shape();
  hook.moveTo(Math.cos(from) * outer, cy + Math.sin(from) * outer);
  hook.absarc(0, cy, outer, from, to, true);
  hook.lineTo(0, cy - inner);
  hook.absarc(0, cy, inner, to, from, false);
  hook.closePath();
  const stem = new THREE.Shape();
  stem.moveTo(-0.085 * s, -0.2 * s);
  stem.lineTo(0.085 * s, -0.2 * s);
  stem.lineTo(0.085 * s, cy - inner + 0.02 * s);
  stem.lineTo(-0.085 * s, cy - inner + 0.02 * s);
  stem.closePath();
  const dot = new THREE.Shape();
  dot.absarc(0, -0.4 * s, 0.1 * s, 0, Math.PI * 2, false);
  return new THREE.ExtrudeGeometry([hook, stem, dot], {
    depth,
    bevelEnabled: false,
    curveSegments: 10,
  });
};

/** A gold box with a "?" on the lid and every side: it gives a random item. */
export const crateGeometry = (
  gold: THREE.Color,
  goldHi: THREE.Color
): THREE.BufferGeometry => {
  const goldShade = gold.clone().multiplyScalar(0.59);
  const parts = [
    placed(paintedBox(1.48, 1.18, 1.48, 0.11, gold), 0, -0.07, 0),
    placed(paintedBox(1.51, 0.125, 1.51, 0.055, rubber), 0, 0.385, 0),
    placed(paintedBox(1.55, 0.28, 1.55, 0.085, goldHi), 0, 0.53, 0),
    placed(paintedBox(1.48, 0.19, 1.48, 0.06, goldShade), 0, -0.57, 0),
    placed(paintedBox(1.09, 0.045, 1.09, 0.022, metal), 0, 0.661, 0),
    tint(
      questionStamp(0.95, 0.025)
        .rotateX(-Math.PI / 2)
        .rotateY(Math.PI)
        .translate(0, 0.681, 0.03),
      goldHi
    ),
  ];
  for (let side = 0; side < 4; side++) {
    const yaw = (side * Math.PI) / 2;
    parts.push(
      placed(
        paintedBox(0.94, 0.64, 0.105, 0.05, rubber),
        0,
        -0.054,
        0.731
      ).rotateY(yaw),
      tint(questionStamp(0.62, 0.019).translate(0, -0.1, 0.78), goldHi).rotateY(
        yaw
      ),
      placed(
        paintedBox(0.25, 0.15, 0.092, 0.034, metal),
        0,
        0.42,
        0.762
      ).rotateY(yaw),
      placed(
        paintedBox(0.19, 0.044, 0.034, 0.015, goldHi),
        0,
        0.435,
        0.814
      ).rotateY(yaw)
    );
    // Each wrap protects a corner of the shell and breaks up its silhouette.
    parts.push(
      placed(
        paintedBox(0.23, 0.88, 0.23, 0.055, goldShade),
        0.653,
        -0.115,
        0.653
      ).rotateY(yaw),
      placed(
        paintedBox(0.27, 0.17, 0.27, 0.045, metal),
        0.646,
        -0.573,
        0.646
      ).rotateY(yaw)
    );
  }
  return merged(parts);
};

/** An uneven film with a few bright streaks and isolated drops. */
export const paintOil = (c: CanvasRenderingContext2D, oil: string): void => {
  const spill = new Path2D(
    'M128 19 C150 27 166 53 168 86 C170 112 209 126 222 162 ' +
      'C239 209 203 226 217 263 C230 300 202 322 203 351 C204 388 177 387 170 414 ' +
      'C163 442 153 485 116 486 C88 484 94 457 74 441 C51 422 57 398 62 378 ' +
      'C68 343 33 340 30 302 C23 267 48 259 42 229 C37 205 18 201 25 174 ' +
      'C33 145 71 141 69 113 C66 82 90 75 94 53 C98 31 108 11 128 19 Z'
  );
  const rim = c.createLinearGradient(22, 275, 228, 213);
  rim.addColorStop(0, 'rgba(95,135,156,0.64)');
  rim.addColorStop(0.45, 'rgba(29,35,49,0.9)');
  rim.addColorStop(0.72, 'rgba(124,96,138,0.7)');
  rim.addColorStop(1, 'rgba(89,124,149,0.6)');
  c.strokeStyle = rim;
  c.lineWidth = 6;
  c.stroke(spill);
  c.fillStyle = oil;
  c.fill(spill);

  c.save();
  c.clip(spill);
  const sheen = c.createLinearGradient(32, 257, 227, 295);
  sheen.addColorStop(0, 'rgba(76,138,162,0.14)');
  sheen.addColorStop(0.27, 'rgba(89,108,151,0.53)');
  sheen.addColorStop(0.45, 'rgba(25,33,53,0.04)');
  sheen.addColorStop(0.67, 'rgba(95,57,120,0.56)');
  sheen.addColorStop(0.81, 'rgba(63,132,144,0.47)');
  sheen.addColorStop(1, 'rgba(12,21,35,0)');
  c.fillStyle = sheen;
  c.fillRect(0, 0, 256, 512);

  const gleam = c.createLinearGradient(72, 32, 183, 468);
  gleam.addColorStop(0, 'rgba(137,175,195,0.07)');
  gleam.addColorStop(0.28, 'rgba(160,206,222,0.82)');
  gleam.addColorStop(0.55, 'rgba(133,119,164,0.22)');
  gleam.addColorStop(0.8, 'rgba(129,192,192,0.69)');
  gleam.addColorStop(1, 'rgba(137,175,195,0.09)');
  c.fillStyle = gleam;
  c.fill(
    new Path2D(
      'M89 76 C74 108 95 120 76 147 C62 168 39 166 41 185 C44 201 63 210 63 233 ' +
        'C52 210 35 203 34 185 C30 163 57 160 68 141 C82 117 67 102 89 76 Z ' +
        'M176 136 C213 153 223 171 207 204 C210 172 198 158 176 136 Z ' +
        'M160 199 C141 229 166 249 158 277 C150 309 169 331 159 358 ' +
        'C149 382 121 388 126 423 C115 394 140 377 151 351 C160 328 140 304 148 275 ' +
        'C156 243 133 224 160 199 Z ' +
        'M68 279 C52 300 61 316 73 334 C51 322 48 296 68 279 Z'
    )
  );
  c.restore();

  for (const [x, y, rx, ry] of [
    [52, 94, 7, 12],
    [190, 96, 6, 9],
    [237, 237, 6, 12],
    [37, 365, 8, 14],
    [186, 437, 8, 14],
    [75, 469, 4, 8],
  ] as const) {
    c.beginPath();
    c.ellipse(x, y, rx, ry, 0.22, 0, 2 * Math.PI);
    c.lineWidth = 3;
    c.strokeStyle = 'rgba(101,136,157,0.67)';
    c.stroke();
    c.fillStyle = oil;
    c.fill();
  }
};
