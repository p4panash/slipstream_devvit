// Canvas renderer. Everything is drawn in world metres around a camera that follows the road.
import { CAR_LEN, DRAFT_RANGE, LANE_WIDTH_M, S_PER_M } from '../shared/physics';
import type { Track } from '../shared/track';
import type { Geo, Tree } from './geometry';
import { ROAD_HALF_M, latOf, pointAt } from './geometry';

export type Palette = Record<
  | 'snow'
  | 'snowShade'
  | 'verge'
  | 'road'
  | 'roadEdge'
  | 'dash'
  | 'kerbA'
  | 'kerbB'
  | 'pine'
  | 'pineHi'
  | 'birch'
  | 'trunk'
  | 'lamp'
  | 'lampGlow'
  | 'cabin'
  | 'roof'
  | 'window'
  | 'headlight'
  | 'tail'
  | 'brake'
  | 'shadow'
  | 'outline'
  | 'wind'
  | 'windHot'
  | 'oil'
  | 'cone'
  | 'paint'
  | 'paintWarn'
  | 'ghost'
  | 'tagBg'
  | 'tagText'
  | 'skid'
  | 'me'
  | 'meStripe'
  | 'dusk',
  string
>;

export const readPalette = (el: HTMLElement): Palette => {
  const cs = getComputedStyle(el);
  const v = (name: string): string =>
    cs.getPropertyValue(`--c-${name}`).trim() || '#f0f';
  return {
    snow: v('snow'),
    snowShade: v('snow-shade'),
    verge: v('verge'),
    road: v('road'),
    roadEdge: v('road-edge'),
    dash: v('dash'),
    kerbA: v('kerb-a'),
    kerbB: v('kerb-b'),
    pine: v('pine'),
    pineHi: v('pine-hi'),
    birch: v('birch'),
    trunk: v('trunk'),
    lamp: v('lamp'),
    lampGlow: v('lamp-glow'),
    cabin: v('cabin'),
    roof: v('roof'),
    window: v('window'),
    headlight: v('headlight'),
    tail: v('tail'),
    brake: v('brake'),
    shadow: v('shadow'),
    outline: v('outline'),
    wind: v('wind'),
    windHot: v('wind-hot'),
    oil: v('oil'),
    cone: v('cone'),
    paint: v('paint'),
    paintWarn: v('paint-warn'),
    ghost: v('ghost'),
    tagBg: v('tag-bg'),
    tagText: v('tag-text'),
    skid: v('skid'),
    me: v('me'),
    meStripe: v('me-stripe'),
    dusk: v('dusk'),
  };
};

export type DrawCar = {
  key: string;
  s: number; // S units
  x: number; // lane × 100
  /** Lateral speed (lane × 100 per tick), for the lean. */
  dx: number;
  braking: boolean;
  colour: string;
  label: string;
  bot: boolean;
  me: boolean;
  /** Draw wind lines (the car is on a straight). */
  wind: boolean;
  /** We are drafting this car: hot wind lines. */
  drafted: boolean;
  /** We are held behind this car. */
  holding: boolean;
  /** Flash: it refused our lane change. */
  refused: boolean;
  skid: boolean;
  sling: number; // 0..1 slingshot glow on the player
  done: boolean;
  /** Overlapping another recorded car (they pass through each other). */
  phase: boolean;
};

export type DrawGhost = {
  key: string;
  s: number;
  x: number;
  rank: number;
  label: string;
};

export type Skid = { m: number; lat: number; age: number };

export type Frame = {
  camS: number;
  cars: DrawCar[];
  ghosts: DrawGhost[];
  skids: Skid[];
  time: number; // seconds, for animation
  showTags: boolean;
};

export type Scene = {
  track: Track;
  geo: Geo;
  trees: Tree[];
  pal: Palette;
  dark: boolean;
};

type Cam = { h: number; init: boolean };
export const makeCam = (): Cam => ({ h: 0, init: false });

const LOOK_BACK_M = 26;
const CONE_V: [number, number][] = [
  [0, 0],
  [1.4, -0.9],
  [1.4, 0.9],
  [2.8, -1.7],
  [2.8, 1.7],
];
const LOOK_AHEAD_M = 140;

export const pxPerM = (w: number, h: number): number =>
  Math.max(6.5, Math.min(9, Math.min(w / 46, h / 66)));

export const render = (
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  scene: Scene,
  f: Frame,
  cam: Cam
): void => {
  const { geo, pal } = scene;
  const camM = f.camS / S_PER_M;
  const c = pointAt(geo, camM);
  // Look a little ahead for the heading so the view turns into corners smoothly.
  const ahead = pointAt(geo, camM + 9);
  let target = ahead.h;
  if (!cam.init) {
    cam.h = target;
    cam.init = true;
  }
  while (target - cam.h > Math.PI) target -= 2 * Math.PI;
  while (target - cam.h < -Math.PI) target += 2 * Math.PI;
  cam.h += (target - cam.h) * 0.12;
  const k = pxPerM(w, h);

  ctx.save();
  ctx.fillStyle = pal.snow;
  ctx.fillRect(0, 0, w, h);
  ctx.translate(w / 2, h * 0.72);
  ctx.scale(k, k);
  ctx.rotate(-cam.h);
  ctx.translate(-c.x, -c.y);

  const m0 = Math.max(-geo.pre, camM - LOOK_BACK_M);
  const m1 = camM + LOOK_AHEAD_M;

  drawRoad(ctx, scene, m0, m1, k);
  drawPaint(ctx, scene, m0, m1, f);
  drawHazards(ctx, scene, m0, m1);
  for (const s of f.skids) drawSkid(ctx, scene, s);

  // Wind lines first (under the cars).
  for (const car of f.cars)
    if (car.wind && !car.done) drawWind(ctx, scene, car, f.time);
  // Shadows, then cars, so shadows never sit on top of a neighbour.
  for (const car of f.cars) drawShadow(ctx, scene, car);
  for (const car of f.cars) if (!car.me) drawCar(ctx, scene, car, f.time);
  for (const g of f.ghosts) drawGhost(ctx, scene, g);
  const me = f.cars.find((x) => x.me);
  if (me) drawCar(ctx, scene, me, f.time);

  drawTrees(ctx, scene, m0, m1);
  if (scene.dark) drawLampGlow(ctx, scene, m0, m1);
  ctx.restore();

  // Tags in screen space so they stay upright and crisp. Most important first; never overlapping.
  if (f.showTags) {
    const cs = Math.cos(-cam.h);
    const sn = Math.sin(-cam.h);
    const toScreen = (m: number, lat: number): { x: number; y: number } => {
      const p = pointAt(geo, m, lat);
      const dx = p.x - c.x;
      const dy = p.y - c.y;
      return {
        x: w / 2 + (dx * cs - dy * sn) * k,
        y: h * 0.72 + (dx * sn + dy * cs) * k,
      };
    };
    const placed: { x0: number; x1: number; y0: number; y1: number }[] = [];
    const tryTag = (
      x: number,
      y: number,
      text: string,
      ghost: boolean,
      bot: boolean,
      alert: boolean
    ): void => {
      if (y < 70 || y > h - 60) return;
      ctx.font = `${ghost ? 500 : 650} ${ghost ? 10 : 11}px system-ui, sans-serif`;
      const tw = ctx.measureText(bot ? `${text}  BOT` : text).width + 10;
      const box = {
        x0: x - tw / 2 - 2,
        x1: x + tw / 2 + 2,
        y0: y - 9,
        y1: y + 9,
      };
      if (
        placed.some(
          (b) =>
            b.x0 < box.x1 && box.x0 < b.x1 && b.y0 < box.y1 && box.y0 < b.y1
        )
      )
        return;
      placed.push(box);
      drawTag(ctx, x, y, text, pal, ghost, bot, alert);
    };
    const meCar = f.cars.find((x) => x.me);
    const meS = meCar ? meCar.s : f.camS;
    const solid = f.cars
      .filter((x) => !x.me && !x.done)
      .sort(
        (a, b) =>
          Number(b.holding || b.refused || b.drafted) -
            Number(a.holding || a.refused || a.drafted) ||
          Math.abs(a.s - meS) - Math.abs(b.s - meS)
      );
    for (const car of solid) {
      const p = toScreen(car.s / S_PER_M, latOf(car.x));
      tryTag(
        p.x,
        p.y - 2.9 * k,
        car.label,
        false,
        car.bot,
        car.holding || car.refused
      );
    }
    for (const g of f.ghosts) {
      if (g.rank > 3) continue;
      const p = toScreen(g.s / S_PER_M, latOf(g.x));
      tryTag(p.x, p.y + 3.2 * k, g.label, true, false, false);
    }
  }
};

const strokeAlong = (
  ctx: CanvasRenderingContext2D,
  g: Geo,
  m0: number,
  m1: number,
  lat: number,
  stepM = 1
): void => {
  ctx.beginPath();
  const start = Math.floor(m0 / stepM) * stepM;
  for (let m = start; m <= m1; m += stepM) {
    const p = pointAt(g, m, lat);
    if (m === start) ctx.moveTo(p.x, p.y);
    else ctx.lineTo(p.x, p.y);
  }
  ctx.stroke();
};

const drawRoad = (
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  m0: number,
  m1: number,
  k: number
): void => {
  const { geo, pal, track } = scene;
  ctx.lineCap = 'butt';
  ctx.lineJoin = 'round';
  // Ploughed snow banks, verge, then asphalt.
  ctx.strokeStyle = pal.snowShade;
  ctx.lineWidth = ROAD_HALF_M * 2 + 6.5;
  strokeAlong(ctx, geo, m0, m1, 0);
  ctx.strokeStyle = pal.verge;
  ctx.lineWidth = ROAD_HALF_M * 2 + 2.6;
  strokeAlong(ctx, geo, m0, m1, 0);
  ctx.strokeStyle = pal.road;
  ctx.lineWidth = ROAD_HALF_M * 2;
  strokeAlong(ctx, geo, m0, m1, 0);
  // Edge lines.
  ctx.strokeStyle = pal.roadEdge;
  ctx.lineWidth = 0.22;
  strokeAlong(ctx, geo, m0, m1, -ROAD_HALF_M + 0.35);
  strokeAlong(ctx, geo, m0, m1, ROAD_HALF_M - 0.35);
  // Lane dashes, fixed to the road.
  ctx.strokeStyle = pal.dash;
  ctx.lineWidth = 0.18;
  ctx.setLineDash([3, 4]);
  for (const lat of [-LANE_WIDTH_M / 2, LANE_WIDTH_M / 2]) {
    ctx.lineDashOffset = 0;
    strokeAlong(ctx, geo, Math.floor(m0 / 7) * 7, m1, lat, 0.5);
  }
  ctx.setLineDash([]);
  // Kerbs on corners.
  const lapM = geo.lapM;
  for (
    let lap = Math.max(0, Math.floor(m0 / lapM));
    lap <= Math.floor(m1 / lapM);
    lap++
  ) {
    for (const seg of track.segments) {
      if (seg.kind !== 'corner') continue;
      const a = lap * lapM + seg.start / S_PER_M;
      const b = a + seg.len / S_PER_M;
      if (b < m0 || a > m1) continue;
      for (const side of [-1, 1]) {
        ctx.lineWidth = 0.6;
        ctx.setLineDash([1.2, 1.2]);
        ctx.strokeStyle = pal.kerbA;
        strokeAlong(
          ctx,
          geo,
          Math.max(a, m0),
          Math.min(b, m1),
          side * (ROAD_HALF_M + 0.3),
          0.5
        );
        ctx.lineDashOffset = 1.2;
        ctx.strokeStyle = pal.kerbB;
        strokeAlong(
          ctx,
          geo,
          Math.max(a, m0),
          Math.min(b, m1),
          side * (ROAD_HALF_M + 0.3),
          0.5
        );
        ctx.lineDashOffset = 0;
        ctx.setLineDash([]);
      }
    }
  }
  // Start/finish line.
  for (let lap = 0; lap <= 3; lap++) {
    const m = lap * lapM;
    if (m < m0 || m > m1) continue;
    const p = pointAt(geo, m);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.h);
    const sq = 0.75;
    for (let i = 0; i < Math.round((ROAD_HALF_M * 2) / sq); i++)
      for (let j = 0; j < 2; j++) {
        ctx.fillStyle = (i + j) % 2 === 0 ? '#f4f4f4' : '#1b1b1f';
        ctx.fillRect(-ROAD_HALF_M + i * sq, -sq + j * sq, sq, sq);
      }
    ctx.restore();
  }
  void k;
};

/** Each lane's safe speed painted on the road before the corner, and chevrons at the turn-in. */
const drawPaint = (
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  m0: number,
  m1: number,
  f: Frame
): void => {
  const { geo, pal, track } = scene;
  const lapM = geo.lapM;
  void f;
  for (
    let lap = Math.max(0, Math.floor(m0 / lapM));
    lap <= Math.floor(m1 / lapM) + 1;
    lap++
  ) {
    for (const seg of track.segments) {
      if (seg.kind !== 'corner') continue;
      const entry = lap * lapM + seg.start / S_PER_M;
      const signs = [entry - 42, entry - 6];
      const minSafe = Math.min(...seg.safe);
      if (minSafe >= 32_000) continue; // flat out in every lane: nothing to paint
      for (const m of signs) {
        if (m < m0 || m > m1) continue;
        for (let lane = 0; lane < 3; lane++) {
          const safe = seg.safe[lane] ?? 0;
          const kmh = Math.round((safe * 3.6) / 1000);
          const p = pointAt(geo, m, latOf(lane * 100));
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.h);
          ctx.fillStyle = safe === minSafe ? pal.paintWarn : pal.paint;
          ctx.font = `700 2.3px system-ui, sans-serif`;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(safe >= 32_000 ? '—' : String(kmh), 0, 0);
          ctx.restore();
        }
      }
      // Chevrons on the outside verge at the turn-in.
      const outer = seg.dir === 'R' ? -1 : 1;
      for (let i = 0; i < 4; i++) {
        const m = entry + i * 3;
        if (m < m0 || m > m1) continue;
        const p = pointAt(geo, m, outer * (ROAD_HALF_M + 1.7));
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.h);
        ctx.fillStyle = pal.kerbA;
        ctx.fillRect(-0.55, -0.25, 1.1, 0.5);
        ctx.fillStyle = pal.kerbB;
        ctx.beginPath();
        const d = seg.dir === 'R' ? 1 : -1;
        ctx.moveTo(-0.35 * d, -0.2);
        ctx.lineTo(0.3 * d, 0);
        ctx.lineTo(-0.35 * d, 0.2);
        ctx.fill();
        ctx.restore();
      }
    }
  }
};

const drawHazards = (
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  m0: number,
  m1: number
): void => {
  const { geo, pal, track } = scene;
  const lapM = geo.lapM;
  for (let lap = 0; lap < 3; lap++) {
    for (const hz of track.hazards) {
      const m = lap * lapM + hz.at / S_PER_M;
      if (m < m0 - 8 || m > m1) continue;
      const lat = latOf(hz.lane * 100);
      if (hz.kind === 'oil') {
        const p = pointAt(geo, m + 3, lat);
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.h);
        // Glossy black slick with a rainbow sheen, so it reads on a dark road too.
        ctx.fillStyle = pal.oil;
        ctx.strokeStyle = 'rgba(190,170,255,0.75)';
        ctx.lineWidth = 0.18;
        ctx.beginPath();
        ctx.ellipse(0, 0, 1.7, 3.4, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.beginPath();
        ctx.ellipse(0.7, -1.6, 1.0, 1.4, 0.4, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        const sheen = ctx.createLinearGradient(-1.2, -2, 1.2, 2);
        sheen.addColorStop(0, 'rgba(120,90,255,0.55)');
        sheen.addColorStop(0.5, 'rgba(60,220,200,0.45)');
        sheen.addColorStop(1, 'rgba(255,200,80,0.5)');
        ctx.strokeStyle = sheen;
        ctx.lineWidth = 0.32;
        ctx.beginPath();
        ctx.ellipse(-0.2, 0.4, 0.9, 1.8, 0.2, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      } else {
        // A V of five cones closing the lane.
        for (const [dm, dl] of CONE_V) {
          const p = pointAt(geo, m + dm, lat + dl);
          ctx.fillStyle = 'rgba(0,0,0,0.3)';
          ctx.beginPath();
          ctx.arc(p.x + 0.15, p.y + 0.2, 0.62, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = pal.cone;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 0.6, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 0.16;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 0.36, 0, Math.PI * 2);
          ctx.stroke();
          ctx.fillStyle = pal.cone;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 0.16, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }
};

const drawSkid = (
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  s: Skid
): void => {
  const p = pointAt(scene.geo, s.m, s.lat);
  ctx.save();
  ctx.globalAlpha = Math.max(0, 0.55 - s.age * 0.05);
  ctx.translate(p.x, p.y);
  ctx.rotate(p.h);
  ctx.fillStyle = scene.pal.skid;
  ctx.fillRect(-0.85, -0.6, 0.32, 1.2);
  ctx.fillRect(0.53, -0.6, 0.32, 1.2);
  ctx.restore();
};

const carPose = (
  scene: Scene,
  car: { s: number; x: number; dx?: number }
): { x: number; y: number; h: number; lean: number } => {
  const m = car.s / S_PER_M - CAR_LEN / S_PER_M / 2;
  const p = pointAt(scene.geo, m, latOf(car.x));
  const lean = Math.max(-0.32, Math.min(0.32, (car.dx ?? 0) * 0.055));
  return { x: p.x, y: p.y, h: p.h, lean };
};

const drawWind = (
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  car: DrawCar,
  t: number
): void => {
  const { geo, pal } = scene;
  const rearM = car.s / S_PER_M - CAR_LEN / S_PER_M;
  const zone = DRAFT_RANGE / S_PER_M;
  const lat = latOf(car.x);
  ctx.save();
  ctx.lineCap = 'round';
  const hot = car.drafted;
  if (hot) {
    // The draft zone itself, lit up while you are in it.
    ctx.strokeStyle = pal.windHot;
    ctx.globalAlpha = 0.16;
    ctx.lineWidth = 2.4;
    strokeAlong(ctx, geo, rearM - zone, rearM - 0.2, lat, 0.5);
  }
  ctx.strokeStyle = hot ? pal.windHot : pal.wind;
  ctx.lineWidth = hot ? 0.3 : 0.17;
  ctx.globalAlpha = car.me ? 0.35 : hot ? 0.95 : 0.6;
  for (const dl of [-0.75, 0, 0.75]) {
    for (let k = 0; k < 3; k++) {
      // Streaks flow back from the car's tail through the draft zone.
      const phase = (((t * 1.6 + k / 3 + dl * 0.37) % 1) + 1) % 1;
      const a = rearM - 0.4 - phase * zone;
      const b = Math.max(rearM - zone, a - 1.6 - (hot ? 0.8 : 0));
      if (a <= b) continue;
      const pa = pointAt(geo, a, lat + dl * 0.9);
      const pb = pointAt(geo, b, lat + dl * 0.9);
      ctx.globalAlpha = (car.me ? 0.3 : hot ? 1 : 0.7) * (1 - phase * 0.6);
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
    }
  }
  ctx.restore();
};

const drawShadow = (
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  car: DrawCar
): void => {
  const q = carPose(scene, car);
  ctx.save();
  ctx.translate(q.x + 0.35, q.y + 0.5);
  ctx.rotate(q.h + q.lean);
  ctx.fillStyle = scene.pal.shadow;
  roundRect(ctx, -1.15, -2.4, 2.3, 4.9, 0.7);
  ctx.fill();
  ctx.restore();
};

const roundRect = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void => {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
};

const drawCar = (
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  car: DrawCar,
  t: number
): void => {
  const { pal } = scene;
  const q = carPose(scene, car);
  ctx.save();
  ctx.translate(q.x, q.y);
  ctx.rotate(q.h + q.lean);
  if (car.done) ctx.globalAlpha = 0.55;
  else if (car.phase) ctx.globalAlpha = 0.6;
  // Headlight beams.
  if (scene.dark) {
    const grad = ctx.createLinearGradient(0, -2.2, 0, -13);
    grad.addColorStop(0, car.me ? pal.headlight : 'rgba(255,226,160,0.22)');
    grad.addColorStop(1, 'rgba(255,220,150,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(-0.8, -2.2);
    ctx.lineTo(-3.0, -13);
    ctx.lineTo(3.0, -13);
    ctx.lineTo(0.8, -2.2);
    ctx.closePath();
    ctx.fill();
  }
  // Slingshot glow.
  if (car.sling > 0) {
    ctx.fillStyle = pal.windHot;
    ctx.globalAlpha = 0.35 * car.sling;
    ctx.beginPath();
    ctx.ellipse(0, 3.2, 1.0, 2.6 * car.sling + 0.6, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }
  // Body.
  ctx.fillStyle = car.me ? pal.me : car.colour;
  ctx.strokeStyle =
    car.refused && Math.floor(t * 10) % 2 === 0 ? pal.brake : pal.outline;
  ctx.lineWidth = car.refused ? 0.35 : 0.2;
  roundRect(ctx, -1.0, -2.25, 2.0, 4.5, 0.62);
  ctx.fill();
  ctx.stroke();
  if (car.me) {
    ctx.fillStyle = pal.meStripe;
    ctx.fillRect(-0.32, -2.2, 0.22, 4.4);
    ctx.fillRect(0.1, -2.2, 0.22, 4.4);
  }
  // Cabin and glass.
  ctx.fillStyle = 'rgba(15,20,35,0.55)';
  roundRect(ctx, -0.78, -1.05, 1.56, 2.1, 0.4);
  ctx.fill();
  ctx.fillStyle = pal.window;
  roundRect(ctx, -0.7, -1.0, 1.4, 0.55, 0.2);
  ctx.fill();
  // Snow on the roof.
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  roundRect(ctx, -0.55, -0.35, 1.1, 0.9, 0.3);
  ctx.fill();
  // Head and tail lights.
  ctx.fillStyle = '#fff6d8';
  ctx.fillRect(-0.85, -2.25, 0.45, 0.22);
  ctx.fillRect(0.4, -2.25, 0.45, 0.22);
  const braking = car.braking || car.holding;
  ctx.fillStyle = braking ? pal.brake : pal.tail;
  ctx.fillRect(-0.88, 2.0, 0.5, 0.25);
  ctx.fillRect(0.38, 2.0, 0.5, 0.25);
  if (braking) {
    const g = ctx.createRadialGradient(0, 2.4, 0.1, 0, 2.4, 2.6);
    g.addColorStop(0, 'rgba(255,40,40,0.55)');
    g.addColorStop(1, 'rgba(255,40,40,0)');
    ctx.fillStyle = g;
    ctx.fillRect(-2.6, 1.6, 5.2, 3.4);
  }
  // Skid smoke.
  if (car.skid) {
    ctx.fillStyle = 'rgba(235,240,250,0.55)';
    for (let i = 0; i < 4; i++) {
      const r = 0.6 + ((t * 3 + i * 0.37) % 1) * 1.1;
      ctx.beginPath();
      ctx.arc((i % 2 === 0 ? -1 : 1) * 0.9, 2.6 + i * 0.5, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.restore();
};

const drawGhost = (
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  g: DrawGhost
): void => {
  const q = carPose(scene, g);
  ctx.save();
  ctx.translate(q.x, q.y);
  ctx.rotate(q.h);
  // See-through, no shadow, no lights, dashed outline: never mistaken for a solid car.
  ctx.globalAlpha = 0.26;
  ctx.fillStyle = scene.pal.ghost;
  roundRect(ctx, -1.0, -2.25, 2.0, 4.5, 0.62);
  ctx.fill();
  ctx.globalAlpha = 0.75;
  ctx.setLineDash([0.45, 0.35]);
  ctx.strokeStyle = scene.pal.ghost;
  ctx.lineWidth = 0.14;
  ctx.stroke();
  ctx.setLineDash([]);
  // Rank on the roof, kept upright-ish along the road.
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = scene.pal.ghost;
  ctx.font = '700 1.5px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(g.rank), 0, 0.1);
  ctx.restore();
};

const drawTrees = (
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  m0: number,
  m1: number
): void => {
  const { geo, pal, trees } = scene;
  const lapM = geo.lapM;
  for (let lap = Math.floor(m0 / lapM); lap <= Math.floor(m1 / lapM); lap++) {
    for (const tr of trees) {
      // Behind the grid the road is a plain straight: reuse the lap's last stretch of scenery only where it fits.
      const m = lap * lapM + tr.m;
      if (lap < 0 && (lapM - tr.m > geo.pre || Math.abs(tr.lat) < 9)) continue;
      if (m < m0 - 5 || m > m1 + 5) continue;
      const p = pointAt(geo, m, tr.lat);
      if (tr.kind === 'lamp') {
        ctx.fillStyle = pal.trunk;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 0.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = pal.lamp;
        ctx.beginPath();
        ctx.arc(p.x, p.y, 0.22, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      if (tr.kind === 'cabin') {
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.h + 0.2);
        ctx.fillStyle = 'rgba(0,0,0,0.18)';
        ctx.fillRect(-2.6, -2.0, 5.6, 4.6);
        ctx.fillStyle = pal.cabin;
        ctx.fillRect(-2.8, -2.2, 5.6, 4.4);
        ctx.fillStyle = pal.roof;
        ctx.fillRect(-3.0, -2.4, 6.0, 2.3);
        ctx.fillStyle = pal.snow;
        ctx.fillRect(-3.0, -0.1, 6.0, 2.5);
        ctx.fillStyle = pal.window;
        ctx.fillRect(-1.9, 2.2, 1.0, 0.25);
        ctx.fillRect(0.9, 2.2, 1.0, 0.25);
        ctx.restore();
        continue;
      }
      // Trees from above: a shadow, then layered snowy crowns.
      ctx.fillStyle = 'rgba(0,0,0,0.16)';
      ctx.beginPath();
      ctx.arc(p.x + tr.r * 0.35, p.y + tr.r * 0.45, tr.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = tr.kind === 'birch' ? pal.birch : pal.pine;
      ctx.beginPath();
      ctx.arc(p.x, p.y, tr.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = pal.pineHi;
      ctx.beginPath();
      ctx.arc(
        p.x - tr.r * 0.15,
        p.y - tr.r * 0.15,
        tr.r * 0.62,
        0,
        Math.PI * 2
      );
      ctx.fill();
      ctx.fillStyle = pal.snow;
      ctx.globalAlpha = 0.8;
      ctx.beginPath();
      ctx.arc(p.x - tr.r * 0.25, p.y - tr.r * 0.25, tr.r * 0.3, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
  }
};

const drawLampGlow = (
  ctx: CanvasRenderingContext2D,
  scene: Scene,
  m0: number,
  m1: number
): void => {
  const { geo, pal, trees } = scene;
  const lapM = geo.lapM;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let lap = Math.floor(m0 / lapM); lap <= Math.floor(m1 / lapM); lap++) {
    for (const tr of trees) {
      if (tr.kind !== 'lamp' && tr.kind !== 'cabin') continue;
      const m = lap * lapM + tr.m;
      if (m < m0 - 8 || m > m1 + 8) continue;
      const p = pointAt(geo, m, tr.lat);
      const r = tr.kind === 'cabin' ? 9 : 6;
      const g = ctx.createRadialGradient(p.x, p.y, 0.2, p.x, p.y, r);
      g.addColorStop(0, pal.lampGlow);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(p.x - r, p.y - r, r * 2, r * 2);
    }
  }
  ctx.restore();
};

const drawTag = (
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  text: string,
  pal: Palette,
  ghost: boolean,
  bot = false,
  alert = false
): void => {
  ctx.save();
  ctx.font = `${ghost ? 500 : 650} ${ghost ? 10 : 11}px system-ui, sans-serif`;
  const label = bot ? `${text}  BOT` : text;
  const w = ctx.measureText(label).width + 10;
  ctx.globalAlpha = ghost ? 0.7 : 0.94;
  ctx.fillStyle = alert ? pal.brake : pal.tagBg;
  roundRect(ctx, x - w / 2, y - 8, w, 16, 8);
  ctx.fill();
  ctx.fillStyle = alert ? '#fff' : pal.tagText;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x, y + 0.5);
  ctx.restore();
};
