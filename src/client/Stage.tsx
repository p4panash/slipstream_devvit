import { useEffect, useRef } from 'react';
import {
  BRAKE,
  LAPS,
  METER_MAX,
  SLIDE_TOLERANCE,
  SLING_MIN,
  S_PER_M,
  TICK_HZ,
  VMAX,
} from '../shared/physics';
import type { InputKey, Placed } from '../shared/recording';
import { formatTime, placedPos } from '../shared/recording';
import type { Driver, Race } from '../shared/sim';
import {
  createReplay,
  finishPlace,
  lateral,
  rivalTimeMs,
  step,
} from '../shared/sim';
import { displayName } from '../shared/story';
import { nextCorner, segmentAt } from '../shared/track';
import type { ChaseScene, DrawTrap } from './chase';
import { readArcade, renderChase } from './chase';
import type { GlView } from './gl';
import { createGlView } from './gl';
import { latOf } from './geometry';
import type {
  BrakeLine,
  DrawCar,
  DrawGhost,
  Frame,
  Scene,
  Skid,
  View,
} from './render';
import { makeCam, pxPerM, readPalette, render } from './render';
import { sfx, updateLoops } from './sound';
import { colourFor, decelerating, recVisual } from './visuals';

export type StageMode =
  | {
      k: 'live';
      race: Race;
      started: boolean;
      frozen: boolean;
      driver: Driver | null;
      onFinish: (r: Race) => void;
    }
  | { k: 'champions'; field: Placed[]; onDone: () => void };

type Props = {
  scene: Scene;
  mode: StageMode;
  ghosts: Placed[];
  ghostsOn: boolean;
  /** Called with a key the player pressed before the start (to pick a lane). */
  onPreStart?: (k: InputKey) => void;
  theme: string;
  /** Day rank by time of each run (pool runs only; house drivers have none). */
  rankOf: Map<string, number>;
  /**
   * '3d': the WebGL chase view (three.js); 'chase': the 2D pseudo-3D chase view (also the fallback
   * when WebGL isn't available); 'top': the earlier tilted top-down view.
   */
  cam: '3d' | 'chase' | 'top';
  chase: ChaseScene;
};

/** The chase-camera tilt: the road plane leans back by TILT under a perspective of PERSP × height. */
const TILT = (30 * Math.PI) / 180;
const PERSP = 2;
/** The camera centre sits this far up from the bottom of the screen (fraction of its height). */
const CAR_FROM_BOTTOM = 0.27;

const kmh = (mmps: number): number => Math.round((mmps * 3.6) / 1000);

export const Stage = ({
  scene,
  mode,
  ghosts,
  ghostsOn,
  onPreStart,
  theme,
  rankOf,
  cam: camKind,
  chase,
}: Props) => {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const tagCanvas = useRef<HTMLCanvasElement>(null);
  const speedTarget = useRef<HTMLElement>(null);
  const hudLap = useRef<HTMLSpanElement>(null);
  const hudPos = useRef<HTMLSpanElement>(null);
  const hudTime = useRef<HTMLSpanElement>(null);
  const callout = useRef<HTMLDivElement>(null);
  const speedEl = useRef<HTMLDivElement>(null);
  const meterEl = useRef<HTMLDivElement>(null);
  const meterLabel = useRef<HTMLDivElement>(null);
  const trapEl = useRef<HTMLDivElement>(null);
  const toastEl = useRef<HTMLDivElement>(null);
  const board = useRef<HTMLOListElement>(null);
  const keys = useRef<InputKey[]>([]);
  const modeRef = useRef(mode);
  const ghostRef = useRef({ ghosts, ghostsOn, rankOf });
  const preStart = useRef(onPreStart);
  useEffect(() => {
    modeRef.current = mode;
    ghostRef.current = { ghosts, ghostsOn, rankOf };
    preStart.current = onPreStart;
  });

  // Input: swipe = lane change (fires as soon as the finger has moved 22 px sideways),
  // hold = brake (after 80 ms without a swipe). Arrow keys / A, D and Space / Down too.
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const push = (k: InputKey): void => {
      const m = modeRef.current;
      if (m.k !== 'live' || m.frozen || m.driver) return;
      if (!m.started) {
        if (k === 'L' || k === 'R') preStart.current?.(k);
        return;
      }
      keys.current.push(k);
      if (k === 'L' || k === 'R') sfx.swipe();
      if (k === 'T' && m.race.me.trap) sfx.drop();
      if (k === 'B') sfx.brake();
    };
    let start: { x: number; y: number; id: number } | null = null;
    let swiped = false;
    let braking = false;
    let timer = 0;
    const down = (e: PointerEvent): void => {
      if (e.target instanceof Element && e.target.closest('button')) return;
      start = { x: e.clientX, y: e.clientY, id: e.pointerId };
      swiped = false;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (start && !swiped) {
          braking = true;
          push('B');
        }
      }, 80);
    };
    const move = (e: PointerEvent): void => {
      if (!start || e.pointerId !== start.id || swiped) return;
      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      if (dy > 26 && dy > Math.abs(dx) * 1.2) {
        // Swipe down: drop the trap you carry behind you.
        swiped = true;
        window.clearTimeout(timer);
        if (braking) {
          braking = false;
          push('b');
        }
        push('T');
        return;
      }
      if (Math.abs(dx) > 22 && Math.abs(dx) > Math.abs(e.clientY - start.y)) {
        swiped = true;
        window.clearTimeout(timer);
        if (braking) {
          braking = false;
          push('b');
        }
        push(dx < 0 ? 'L' : 'R');
      }
    };
    const up = (e: PointerEvent): void => {
      if (!start || e.pointerId !== start.id) return;
      window.clearTimeout(timer);
      if (braking) push('b');
      braking = false;
      start = null;
    };
    const racing = (): boolean => {
      const m = modeRef.current;
      return m.k === 'live' && m.started && !m.frozen;
    };
    const kd = (e: KeyboardEvent): void => {
      // While racing, Space and Enter belong to the car, never to a focused button.
      if (racing() && (e.key === ' ' || e.key === 'Enter')) e.preventDefault();
      if (e.repeat) {
        if (e.key === ' ') e.preventDefault();
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'a') push('L');
      else if (e.key === 'ArrowRight' || e.key === 'd') push('R');
      else if (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'x') {
        e.preventDefault();
        push('T');
      } else if (e.key === ' ' || e.key === 's') {
        e.preventDefault();
        push('B');
      }
    };
    const ku = (e: KeyboardEvent): void => {
      if (racing() && e.key === ' ') e.preventDefault();
      if (e.key === ' ' || e.key === 's') push('b');
    };
    el.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    window.addEventListener('keydown', kd);
    window.addEventListener('keyup', ku);
    return () => {
      el.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      window.removeEventListener('keydown', kd);
      window.removeEventListener('keyup', ku);
    };
  }, []);

  useEffect(() => {
    const cv = canvas.current;
    const el = wrap.current;
    if (!cv || !el) return;
    const tcv = tagCanvas.current;
    const tctx = tcv ? tcv.getContext('2d') : null;
    const pal = readPalette(el);
    const apal = readArcade(el);
    // The 3D view takes the road canvas for WebGL; without WebGL it falls back to the 2D chase view.
    let gl: GlView | null = null;
    if (camKind === '3d') {
      cv.style.left = '0px';
      cv.style.top = '0px';
      cv.style.transform = 'none';
      gl = createGlView(cv, scene.track, apal, theme === 'dark');
    }
    const kind = camKind === '3d' && !gl ? 'chase' : camKind;
    const ctx = gl ? null : cv.getContext('2d');
    if (!gl && !ctx) return;
    const sc: Scene = { ...scene, pal };
    const cam = makeCam();
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    let champTick = 0;
    let champ: Race | null = null;
    // The sim steps at a fixed 60 Hz; the screen may refresh faster or unevenly. Each frame is drawn
    // at the exact moment between the last two steps (alpha), so motion is smooth on any display.
    let prevMeS = Number.NaN;
    let prevMeX = 0;
    let lastX = 100;
    let skids: Skid[] = [];
    let logSeen = 0;
    let toastUntil = 0;
    let finishedSent = false;
    let wasDrafting = false;
    let doneAt = 0;
    const preOff = (kind === 'top' ? -16 : -7) * S_PER_M;
    let camOff = preOff;

    const toast = (text: string, kind: string): void => {
      const t = toastEl.current;
      if (!t) return;
      t.textContent = text;
      t.dataset.kind = kind;
      t.classList.add('show');
      toastUntil = performance.now() + 1300;
    };

    const nameOf = (field: Placed[], i: number): string => {
      const rec = field[i]?.rec;
      return rec ? displayName(rec.name, rec.house) : 'a car';
    };

    const frame = (now: number): void => {
      const m = modeRef.current;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const w = el.clientWidth;
      const h = el.clientHeight;
      // The road canvas is larger than the screen and tilted back, so its far edge still covers the top.
      const p = PERSP * h;
      const cs = Math.cos(TILT);
      const sn = Math.sin(TILT);
      const topU = (h * p) / (cs * p - h * sn);
      const ch = Math.ceil(topU + 4);
      const cw = Math.ceil((w * (p + topU * sn)) / p + 8);
      const dpr = Math.min(1.5, window.devicePixelRatio || 1);
      if (gl) {
        // The WebGL view sizes its own canvas.
      } else if (kind === 'chase') {
        // The chase view draws flat, full screen, tags included.
        const cdpr = Math.min(2, window.devicePixelRatio || 1);
        if (
          cv.width !== Math.round(w * cdpr) ||
          cv.height !== Math.round(h * cdpr)
        ) {
          cv.width = Math.round(w * cdpr);
          cv.height = Math.round(h * cdpr);
          cv.style.width = `${w}px`;
          cv.style.height = `${h}px`;
          cv.style.left = '0px';
          cv.style.top = '0px';
          cv.style.transform = 'none';
        }
        ctx?.setTransform(cdpr, 0, 0, cdpr, 0, 0);
      } else if (
        cv.width !== Math.round(cw * dpr) ||
        cv.height !== Math.round(ch * dpr)
      ) {
        cv.width = Math.round(cw * dpr);
        cv.height = Math.round(ch * dpr);
        cv.style.width = `${cw}px`;
        cv.style.height = `${ch}px`;
        cv.style.left = `${(w - cw) / 2}px`;
        cv.style.top = `${h - ch}px`;
        cv.style.transformOrigin = '50% 100%';
        cv.style.transform = `perspective(${p}px) rotateX(${TILT}rad)`;
      }
      if (kind === 'top') ctx?.setTransform(dpr, 0, 0, dpr, 0, 0);
      const tdpr = Math.min(2, window.devicePixelRatio || 1);
      if (
        tcv &&
        (tcv.width !== Math.round(w * tdpr) ||
          tcv.height !== Math.round(h * tdpr))
      ) {
        tcv.width = Math.round(w * tdpr);
        tcv.height = Math.round(h * tdpr);
      }
      tctx?.setTransform(tdpr, 0, 0, tdpr, 0, 0);
      // Canvas point → screen point under rotateX(TILT) and perspective(p) about the bottom centre.
      const project = (
        x: number,
        y: number
      ): { x: number; y: number; s: number } => {
        const X = x - cw / 2;
        const Y = y - ch;
        const s = p / (p - Y * sn);
        return { x: w / 2 + X * s, y: h + Y * cs * s, s };
      };
      const u = (CAR_FROM_BOTTOM * h * p) / (cs * p - CAR_FROM_BOTTOM * h * sn);
      const view: View = {
        anchorX: cw / 2,
        anchorY: ch - u,
        k: pxPerM(w, h),
        project,
        tagCtx: tctx,
        sw: w,
        sh: h,
      };
      const { ghosts: gs, ghostsOn: gOn, rankOf } = ghostRef.current;
      const labelOf = (rec: {
        id: string;
        name: string;
        house: boolean;
      }): string => {
        const rank = rankOf.get(rec.id);
        return rank
          ? `#${rank} ${displayName(rec.name, rec.house)}`
          : displayName(rec.name, rec.house);
      };

      let f: Frame;
      let traps: DrawTrap[];
      let carrying = false;
      let spin = 0;
      if (m.k === 'live') {
        const r = m.race;
        if (m.started && !m.frozen && r.me.finishTick < 0) {
          acc += dt;
          let n = 0;
          while (acc >= 1 / TICK_HZ && n < 6) {
            const k = m.driver ? m.driver(r) : keys.current.splice(0);
            prevMeS = r.me.s;
            prevMeX = lateral(r.me);
            step(r, k);
            acc -= 1 / TICK_HZ;
            n++;
            if (r.me.skidT > 0)
              skids.push({
                m: r.me.s / S_PER_M - 3.6,
                lat: latOf(lateral(r.me)),
                age: 0,
              });
            if (r.me.finishTick >= 0) break;
          }
          if (n >= 6) acc = 0;
        } else if (r.me.finishTick >= 0 && !m.frozen) {
          // Let the field roll on past the line for a moment.
          acc += dt;
          while (acc >= 1 / TICK_HZ) {
            prevMeS = r.me.s;
            prevMeX = lateral(r.me);
            step(r);
            acc -= 1 / TICK_HZ;
          }
        }
        const running = !m.frozen && (m.started || r.me.finishTick >= 0);
        if (Number.isNaN(prevMeS) || !running) {
          prevMeS = r.me.s;
          prevMeX = lateral(r.me);
        }
        const alpha = running ? Math.min(1, acc * TICK_HZ) : 1;
        const lerp = (a: number, b: number): number => a + (b - a) * alpha;
        const meS = lerp(prevMeS, r.me.s);
        // Events → sounds and toasts.
        if (!m.frozen) {
          for (; logSeen < r.log.length; logSeen++) {
            const e = r.log[logSeen];
            if (!e || r.tick - e.t > 30) continue;
            const who = nameOf(r.field, e.car);
            if (e.k === 'blocked') {
              sfx.held();
              toast(`Held behind ${who}`, 'bad');
            } else if (e.k === 'refused') {
              sfx.refused();
              toast(`${who} is alongside`, 'bad');
            } else if (e.k === 'sling') {
              sfx.sling();
              toast('Slingshot!', 'good');
            } else if (e.k === 'slide') {
              sfx.slide();
              toast('Too fast: slid wide', 'bad');
            } else if (e.k === 'verge') {
              sfx.verge();
              toast('Into the snow', 'bad');
            } else if (e.k === 'bump') {
              sfx.slide();
              toast(`Slid into ${who}`, 'bad');
            } else if (e.k === 'cone') {
              sfx.cone();
              toast('Cones!', 'bad');
            } else if (e.k === 'oil') {
              sfx.oil();
              toast('Oil!', 'bad');
            } else if (e.k === 'pass') sfx.pass();
            else if (e.k === 'passedBy') sfx.passed();
            else if (e.k === 'lap') {
              sfx.lap();
              toast(
                `Lap ${Math.min(LAPS, Math.floor(r.me.s / r.track.lapLen) + 1)} of ${LAPS}`,
                'info'
              );
            } else if (e.k === 'crate') {
              sfx.crate();
              toast('Trap! Swipe ↓ to drop it', 'good');
            } else if (e.k === 'drop') {
              toast('Trap dropped: it waits for later drivers', 'good');
            } else if (e.k === 'trap') {
              sfx.trap();
              toast(`Spun on ${who}'s trap!`, 'bad');
            } else if (e.k === 'draft' && !wasDrafting) sfx.draft();
          }
        } else logSeen = r.log.length;
        wasDrafting = r.me.draftOf >= 0;
        if (r.me.finishTick >= 0 && !finishedSent) {
          finishedSent = true;
          if (!m.frozen) sfx.finish();
          doneAt = now;
        }
        if (
          finishedSent &&
          now - doneAt > (m.frozen ? 0 : 1400) &&
          doneAt > 0
        ) {
          doneAt = -1;
          m.onFinish(r);
        }
        updateLoops(
          Math.min(1, r.me.v / VMAX),
          r.me.draftOf >= 0,
          m.started && !m.frozen && r.me.finishTick < 0
        );

        const x = lerp(prevMeX, lateral(r.me));
        const refusedBy =
          r.me.refusedT >= 0 && r.tick - r.me.refusedT < 30
            ? lastRefused(r)
            : -1;
        const cars: DrawCar[] = r.field.map((p, i) => {
          const pos = r.pos[i] ?? placedPos(p, r.tick);
          const prev = r.prevPos[i] ?? pos;
          const held = (r.rv[i]?.heldT ?? 0) > 0;
          const vis = recVisual(p.rec);
          const t = r.tick - p.delay;
          return {
            key: p.rec.id,
            s: lerp(prev.s, pos.s),
            x: lerp(prev.x, pos.x),
            dx: pos.x - prev.x,
            braking: vis.braking(t) || held || decelerating(p, r.tick),
            colour: colourFor(p.rec.name),
            label: labelOf(p.rec),
            bot: p.rec.house,
            me: false,
            wind: segmentAt(r.track, pos.s).kind === 'straight',
            drafted: r.me.draftOf === i,
            holding: r.me.blockedBy === i,
            refused: refusedBy === i,
            skid: vis.skid(t),
            sling: 0,
            done: pos.done || pos.s >= r.track.raceLen,
            phase: false,
          };
        });
        cars.push({
          key: 'me',
          s: meS,
          x,
          dx: (x - lastX) / Math.max(1, dt * TICK_HZ),
          braking: r.me.brake || r.me.blockedBy >= 0,
          colour: '',
          label: 'You',
          bot: false,
          me: true,
          wind: segmentAt(r.track, r.me.s).kind === 'straight',
          drafted: false,
          holding: false,
          refused: false,
          skid: r.me.skidT > 0,
          sling: r.me.boostT > 0 ? r.me.boostT / 90 : 0,
          done: false,
          phase: false,
        });
        lastX = x;
        const ghostCars: DrawGhost[] = gOn
          ? gs.map((g, i) => {
              const p = placedPos(g, r.tick);
              const q = placedPos(g, r.tick - 1);
              return {
                key: g.rec.id,
                s: lerp(q.s, p.s),
                x: lerp(q.x, p.x),
                rank: i + 1,
                label: `#${i + 1} ${displayName(g.rec.name, g.rec.house)}`,
              };
            })
          : [];
        skids = skids.filter((s) => s.m > r.me.s / S_PER_M - 40).slice(-240);
        // Traps on the road: the field's (once landed, until hit) and the ones you dropped.
        traps = [
          ...r.traps
            .filter((t) => !t.hit && r.tick >= t.from)
            .map((t) => ({ key: t.id, s: t.s, lane: t.lane, mine: false })),
          ...r.dropped.map((t, i) => ({
            key: `mine-${i}`,
            s: t.s,
            lane: t.lane,
            mine: true,
          })),
        ];
        carrying = r.me.trap;
        const lastTrap = [...r.log].reverse().find((e) => e.k === 'trap');
        spin =
          lastTrap && r.tick - lastTrap.t < 48
            ? 1 - (r.tick - lastTrap.t) / 48
            : 0;
        if (trapEl.current)
          trapEl.current.dataset.on =
            r.me.trap && r.me.finishTick < 0 ? '1' : '0';
        // Recorded cars pass through each other: draw the one behind see-through while they overlap.
        for (let i = 0; i < cars.length; i++) {
          const a = cars[i];
          if (!a || a.me || a.drafted || a.holding) continue;
          for (let j = 0; j < cars.length; j++) {
            const b = cars[j];
            if (!b || b.me || i === j) continue;
            if (Math.abs(a.x - b.x) < 75 && a.s < b.s && b.s - a.s < 4_500 * 60)
              a.phase = true;
          }
        }
        camOff += ((m.started ? 0 : preOff) - camOff) * Math.min(1, dt * 3);
        // The brake line: where you must start braking, at your speed, for your lane of the next corner.
        let brakeLine: BrakeLine | null = null;
        {
          const nc = nextCorner(r.track, r.me.s);
          const lane = r.me.lc >= 0 ? r.me.to : r.me.lane;
          const safe = nc.corner.hold[lane] ?? VMAX;
          const distM = (nc.at - r.me.s) / S_PER_M;
          if (r.me.s < nc.at && safe < VMAX && distM < 160 && r.me.v > safe) {
            const needM =
              (r.me.v * r.me.v - safe * safe) / (2 * BRAKE * TICK_HZ * 1000);
            brakeLine = {
              m: nc.at / S_PER_M - needM - 2,
              entry: nc.at / S_PER_M,
              lane,
              target: kmh(safe),
              urgent: distM < needM + 4,
            };
          }
        }
        f = {
          camS: meS + camOff,
          cars,
          ghosts: ghostCars,
          skids,
          time: now / 1000,
          showTags: true,
          brakeLine,
        };

        // HUD.
        const lap = Math.min(
          LAPS,
          Math.floor(Math.max(0, r.me.s) / r.track.lapLen) + 1
        );
        if (hudLap.current) hudLap.current.textContent = `Lap ${lap}/${LAPS}`;
        const place =
          r.me.finishTick >= 0
            ? finishPlace(r)
            : 1 + r.pos.filter((p) => p.s > r.me.s).length;
        if (hudPos.current)
          hudPos.current.textContent = `P${place}/${r.field.length + 1}`;
        if (hudTime.current)
          hudTime.current.textContent = formatTime(
            r.me.finishTick >= 0
              ? r.me.timeMs
              : Math.floor((r.tick * 1000) / TICK_HZ)
          );
        if (speedEl.current) speedEl.current.textContent = String(kmh(r.me.v));
        const meter = r.me.meter / METER_MAX;
        if (meterEl.current)
          meterEl.current.style.transform = `scaleX(${meter})`;
        if (meterLabel.current) {
          const ready = r.me.meter >= SLING_MIN;
          meterLabel.current.textContent =
            r.me.boostT > 0
              ? 'Slingshot!'
              : ready
                ? 'Swipe to slingshot'
                : r.me.draftOf >= 0
                  ? 'Drafting…'
                  : 'Slipstream';
          meterLabel.current.dataset.ready =
            ready || r.me.boostT > 0 ? '1' : '0';
        }
        const nc = nextCorner(r.track, r.me.s);
        const co = callout.current;
        if (co) {
          const distM = Math.max(0, Math.round((nc.at - r.me.s) / S_PER_M));
          const lane = r.me.lc >= 0 ? r.me.to : r.me.lane;
          const safe = nc.corner.hold[lane] ?? VMAX;
          const inCorner = r.me.s >= nc.at;
          const hot = !inCorner && r.me.v * 100 > safe * SLIDE_TOLERANCE;
          // Braking distance at 20 m/s², plus 0.6 s to react (BRAKE) or 1.6 s (amber warning).
          const needM = Math.max(
            0,
            (r.me.v * r.me.v - safe * safe) / (2 * 330 * 60 * 1000)
          );
          const vM = r.me.v / 1000;
          const urgent = hot && distM < needM + vM * 0.6;
          const warn = hot && distM < needM + vM * 1.6;
          co.dataset.state = inCorner
            ? 'in'
            : urgent
              ? 'brake'
              : warn
                ? 'warn'
                : 'ok';
          const lanes = nc.corner.hold
            .map(
              (v, i) =>
                `<b data-me="${i === lane ? 1 : 0}" data-low="${v === Math.min(...nc.corner.hold) ? 1 : 0}">${v >= 32_000 ? 'flat' : kmh(v)}</b>`
            )
            .join('');
          const st = speedTarget.current;
          if (st) {
            const show = !inCorner && safe < VMAX && distM < 200;
            st.textContent = show
              ? `brake to ${kmh(safe)}`
              : inCorner
                ? `hold ${kmh(safe)}`
                : 'km/h';
            st.dataset.state = show
              ? urgent
                ? 'brake'
                : warn
                  ? 'warn'
                  : r.me.v * 100 > safe * SLIDE_TOLERANCE
                    ? 'warn'
                    : 'ok'
              : '';
          }
          co.innerHTML = `<span class="co-name">${nc.corner.name}</span><span class="co-dist">${inCorner ? 'now' : `${distM} m`}</span><span class="co-lanes">${lanes}</span>${urgent ? '<span class="co-brake">BRAKE</span>' : ''}`;
        }
      } else {
        // Race of Champions: replay the top runs together; the camera follows the leader.
        const field = m.field;
        // The champions race as solid traffic too: nobody drives through anybody.
        if (!champ || champ.field !== field)
          champ = createReplay(scene.track, field);
        const cr = champ;
        acc += dt;
        while (acc >= 1 / TICK_HZ) {
          champTick++;
          step(cr);
          acc -= 1 / TICK_HZ;
        }
        const raceLen = scene.track.raceLen;
        const ca = Math.min(1, acc * TICK_HZ);
        const poss = field.map((p, i) => {
          const b = cr.pos[i] ?? placedPos(p, champTick);
          const a = cr.prevPos[i] ?? b;
          return { ...b, s: a.s + (b.s - a.s) * ca, x: a.x + (b.x - a.x) * ca };
        });
        const order = field
          .map((_, i) => ({
            i,
            s: poss[i]?.s ?? 0,
            done: (poss[i]?.s ?? 0) >= raceLen,
            t: rivalTimeMs(cr, i),
          }))
          .sort((a, b) => (a.done && b.done ? a.t - b.t : b.s - a.s));
        const leader = order.find((o) => !o.done) ?? order[0];
        const camS = Math.min(
          poss[leader?.i ?? 0]?.s ?? 0,
          raceLen + 20 * S_PER_M
        );
        const cars: DrawCar[] = field.map((p, i) => {
          const pos = poss[i] ?? placedPos(p, champTick);
          const prev = cr.prevPos[i] ?? pos;
          const held = (cr.rv[i]?.heldT ?? 0) > 0;
          const vis = recVisual(p.rec);
          return {
            key: p.rec.id,
            s: pos.s,
            x: pos.x,
            dx: pos.x - prev.x,
            braking:
              vis.braking(champTick - p.delay) ||
              held ||
              decelerating(p, champTick),
            colour: colourFor(p.rec.name),
            label: labelOf(p.rec),
            bot: p.rec.house,
            me: p.rec.id.startsWith('me-'),
            wind: segmentAt(scene.track, pos.s).kind === 'straight',
            drafted: false,
            holding: false,
            refused: false,
            skid: vis.skid(champTick - p.delay),
            sling: 0,
            done: pos.s >= raceLen + 30 * S_PER_M,
            phase: false,
          };
        });
        traps = cr.traps
          .filter((t) => champTick >= t.from)
          .map((t) => ({ key: t.id, s: t.s, lane: t.lane, mine: false }));
        f = {
          camS,
          cars,
          ghosts: [],
          skids: [],
          time: now / 1000,
          showTags: true,
          brakeLine: null,
        };
        const lapNow = Math.min(
          LAPS,
          Math.max(1, Math.floor(camS / scene.track.lapLen) + 1)
        );
        if (hudLap.current)
          hudLap.current.textContent = `Lap ${lapNow}/${LAPS}`;
        if (hudTime.current)
          hudTime.current.textContent = formatTime(
            Math.floor((champTick * 1000) / TICK_HZ)
          );
        if (hudPos.current) hudPos.current.textContent = `Top ${field.length}`;
        const b = board.current;
        if (b) {
          b.innerHTML = order
            .map((o) => {
              const rec = field[o.i]?.rec;
              if (!rec) return '';
              return `<li data-me="${rec.id.startsWith('me-') ? 1 : 0}"><i style="background:${colourFor(rec.name)}"></i>${labelOf(rec)}${o.done ? `<em>${formatTime(o.t)}</em>` : ''}</li>`;
            })
            .join('');
        }
        if (order.every((o) => o.done) && doneAt === 0) {
          doneAt = now;
          sfx.finish();
        }
        if (doneAt > 0 && now - doneAt > 1500) {
          doneAt = -1;
          m.onDone();
        }
      }
      if (toastEl.current && now > toastUntil)
        toastEl.current.classList.remove('show');
      for (const s of f.skids) s.age += dt;
      if (gl) gl.render(f, { traps, carrying, spin }, w, h, tctx);
      else if (ctx && kind === 'chase') {
        tctx?.clearRect(0, 0, w, h);
        renderChase(ctx, w, h, chase, apal, f, { traps, carrying, spin });
      } else if (ctx) render(ctx, cw, ch, sc, f, cam, view);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      updateLoops(0, false, false);
      gl?.dispose();
    };
    // The loop reads the latest mode from a ref; restart only for a new scene or theme.
  }, [scene, theme, chase, camKind]);

  const champions = mode.k === 'champions';
  return (
    <div className="stage" ref={wrap} data-cam={camKind}>
      <canvas ref={canvas} className="road" />
      <canvas ref={tagCanvas} className="tags" />
      <div className="hud-top">
        <span ref={hudLap}>Lap 1/3</span>
        <span ref={hudPos} className="pos">
          P8/8
        </span>
        <span ref={hudTime} className="time">
          0:00.00
        </span>
      </div>
      {!champions && <div className="callout" ref={callout} />}
      {champions && <ol className="board" ref={board} />}
      <div className="toast" ref={toastEl} />
      {!champions && (
        <div className="hud-bottom">
          <div className="speed">
            <div ref={speedEl}>0</div>
            <small ref={speedTarget}>km/h</small>
          </div>
          <div className="meter">
            <div className="meter-bar">
              <div className="meter-fill" ref={meterEl} />
            </div>
            <div className="meter-label" ref={meterLabel}>
              Slipstream
            </div>
          </div>
          <div className="trap-slot" ref={trapEl} data-on="0">
            <span>✸</span>
            <small>Swipe ↓</small>
          </div>
        </div>
      )}
    </div>
  );
};

const lastRefused = (r: Race): number => {
  for (let i = r.log.length - 1; i >= 0; i--) {
    const e = r.log[i];
    if (e?.k === 'refused') return e.car;
  }
  return -1;
};
