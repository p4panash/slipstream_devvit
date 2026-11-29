import { useEffect, useRef } from 'react';
import {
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
import { finishPlace, lateral, step } from '../shared/sim';
import { displayName } from '../shared/story';
import { nextCorner, segmentAt } from '../shared/track';
import { latOf } from './geometry';
import type { DrawCar, DrawGhost, Frame, Scene, Skid } from './render';
import { makeCam, readPalette, render } from './render';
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
};

const kmh = (mmps: number): number => Math.round((mmps * 3.6) / 1000);

export const Stage = ({
  scene,
  mode,
  ghosts,
  ghostsOn,
  onPreStart,
  theme,
}: Props) => {
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const hudLap = useRef<HTMLSpanElement>(null);
  const hudPos = useRef<HTMLSpanElement>(null);
  const hudTime = useRef<HTMLSpanElement>(null);
  const callout = useRef<HTMLDivElement>(null);
  const speedEl = useRef<HTMLDivElement>(null);
  const meterEl = useRef<HTMLDivElement>(null);
  const meterLabel = useRef<HTMLDivElement>(null);
  const toastEl = useRef<HTMLDivElement>(null);
  const board = useRef<HTMLOListElement>(null);
  const keys = useRef<InputKey[]>([]);
  const modeRef = useRef(mode);
  const ghostRef = useRef({ ghosts, ghostsOn });
  const preStart = useRef(onPreStart);
  useEffect(() => {
    modeRef.current = mode;
    ghostRef.current = { ghosts, ghostsOn };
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
    const kd = (e: KeyboardEvent): void => {
      if (e.repeat) {
        if (e.key === ' ') e.preventDefault();
        return;
      }
      if (e.key === 'ArrowLeft' || e.key === 'a') push('L');
      else if (e.key === 'ArrowRight' || e.key === 'd') push('R');
      else if (e.key === ' ' || e.key === 'ArrowDown' || e.key === 's') {
        e.preventDefault();
        push('B');
      }
    };
    const ku = (e: KeyboardEvent): void => {
      if (e.key === ' ' || e.key === 'ArrowDown' || e.key === 's') push('b');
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
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    const pal = readPalette(el);
    const sc: Scene = { ...scene, pal };
    const cam = makeCam();
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    let champTick = 0;
    let lastX = 100;
    let skids: Skid[] = [];
    let logSeen = 0;
    let toastUntil = 0;
    let finishedSent = false;
    let wasDrafting = false;
    let doneAt = 0;
    let camOff = -16 * S_PER_M;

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
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      if (
        cv.width !== Math.round(w * dpr) ||
        cv.height !== Math.round(h * dpr)
      ) {
        cv.width = Math.round(w * dpr);
        cv.height = Math.round(h * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const { ghosts: gs, ghostsOn: gOn } = ghostRef.current;

      let f: Frame;
      if (m.k === 'live') {
        const r = m.race;
        if (m.started && !m.frozen && r.me.finishTick < 0) {
          acc += dt;
          let n = 0;
          while (acc >= 1 / TICK_HZ && n < 6) {
            const k = m.driver ? m.driver(r) : keys.current.splice(0);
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
            step(r);
            acc -= 1 / TICK_HZ;
          }
        }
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

        const x = lateral(r.me);
        const refusedBy =
          r.me.refusedT >= 0 && r.tick - r.me.refusedT < 30
            ? lastRefused(r)
            : -1;
        const cars: DrawCar[] = r.field.map((p, i) => {
          const pos = r.pos[i] ?? placedPos(p, r.tick);
          const prev = placedPos(p, r.tick - 1);
          const vis = recVisual(p.rec);
          const t = r.tick - p.delay;
          return {
            key: p.rec.id,
            s: pos.s,
            x: pos.x,
            dx: pos.x - prev.x,
            braking: vis.braking(t) || decelerating(p, r.tick),
            colour: colourFor(p.rec.name),
            label: displayName(p.rec.name, p.rec.house),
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
          s: r.me.s,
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
              return {
                key: g.rec.id,
                s: p.s,
                x: p.x,
                rank: i + 1,
                label:
                  i < 3
                    ? `#${i + 1} ${displayName(g.rec.name, g.rec.house)}`
                    : `#${i + 1}`,
              };
            })
          : [];
        skids = skids.filter((s) => s.m > r.me.s / S_PER_M - 40).slice(-240);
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
        camOff +=
          ((m.started ? 0 : -16 * S_PER_M) - camOff) * Math.min(1, dt * 3);
        f = {
          camS: r.me.s + camOff,
          cars,
          ghosts: ghostCars,
          skids,
          time: now / 1000,
          showTags: true,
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
          const safe = nc.corner.safe[lane] ?? VMAX;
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
          const lanes = nc.corner.safe
            .map(
              (v, i) =>
                `<b data-me="${i === lane ? 1 : 0}" data-low="${v === Math.min(...nc.corner.safe) ? 1 : 0}">${v >= 32_000 ? 'flat' : kmh(v)}</b>`
            )
            .join('');
          co.innerHTML = `<span class="co-name">${nc.corner.name}</span><span class="co-dist">${inCorner ? 'now' : `${distM} m`}</span><span class="co-lanes">${lanes}</span>${urgent ? '<span class="co-brake">BRAKE</span>' : ''}`;
        }
      } else {
        // Race of Champions: replay the top runs together; the camera follows the leader.
        const field = m.field;
        acc += dt;
        while (acc >= 1 / TICK_HZ) {
          champTick++;
          acc -= 1 / TICK_HZ;
        }
        const raceLen = scene.track.raceLen;
        const poss = field.map((p) => placedPos(p, champTick));
        const order = field
          .map((p, i) => ({
            i,
            s: poss[i]?.s ?? 0,
            done: (poss[i]?.s ?? 0) >= raceLen,
            t: p.rec.timeMs,
          }))
          .sort((a, b) => (a.done && b.done ? a.t - b.t : b.s - a.s));
        const leader = order.find((o) => !o.done) ?? order[0];
        const camS = Math.min(
          poss[leader?.i ?? 0]?.s ?? 0,
          raceLen + 20 * S_PER_M
        );
        const cars: DrawCar[] = field.map((p, i) => {
          const pos = poss[i] ?? placedPos(p, champTick);
          const prev = placedPos(p, champTick - 1);
          const vis = recVisual(p.rec);
          return {
            key: p.rec.id,
            s: pos.s,
            x: pos.x,
            dx: pos.x - prev.x,
            braking:
              vis.braking(champTick - p.delay) || decelerating(p, champTick),
            colour: colourFor(p.rec.name),
            label: displayName(p.rec.name, p.rec.house),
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
        f = {
          camS,
          cars,
          ghosts: [],
          skids: [],
          time: now / 1000,
          showTags: true,
        };
        const lapNow = Math.min(
          LAPS,
          Math.floor(camS / scene.track.lapLen) + 1
        );
        if (hudLap.current)
          hudLap.current.textContent = `Lap ${lapNow}/${LAPS}`;
        if (hudTime.current)
          hudTime.current.textContent = formatTime(
            Math.floor((champTick * 1000) / TICK_HZ)
          );
        if (hudPos.current) hudPos.current.textContent = 'Top 8';
        const b = board.current;
        if (b) {
          b.innerHTML = order
            .map((o) => {
              const rec = field[o.i]?.rec;
              if (!rec) return '';
              return `<li data-me="${rec.id.startsWith('me-') ? 1 : 0}"><i style="background:${colourFor(rec.name)}"></i>${displayName(rec.name, rec.house)}${o.done ? `<em>${formatTime(rec.timeMs)}</em>` : ''}</li>`;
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
      render(ctx, w, h, sc, f, cam);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      updateLoops(0, false, false);
    };
    // The loop reads the latest mode from a ref; restart only for a new scene or theme.
  }, [scene, theme]);

  const champions = mode.k === 'champions';
  return (
    <div className="stage" ref={wrap}>
      <canvas ref={canvas} />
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
            <small>km/h</small>
          </div>
          <div className="meter">
            <div className="meter-bar">
              <div className="meter-fill" ref={meterEl} />
            </div>
            <div className="meter-label" ref={meterLabel}>
              Slipstream
            </div>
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
