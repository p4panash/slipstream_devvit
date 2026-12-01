import { useEffect, useRef, useState } from 'react';
import {
  LANES,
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
import { brakeTarget } from '../shared/line';
import { displayName } from '../shared/story';
import { cornersPerLap, nextCorner, segmentAt } from '../shared/track';
import type { GlView } from './gl';
import { createGlView } from './gl';
import { latOf } from './geometry';
import type {
  BrakeLine,
  DrawCar,
  DrawGhost,
  DrawTrap,
  Frame,
  Scene,
  Skid,
} from './frame';
import { readPalette } from './frame';
import type { HintId } from '../shared/api';
import type { HintState } from './hints';
import { hintHtml, newHintState, stepHints } from './hints';
import type { Platform } from './platform';
import { avatarImg } from './avatars';
import { sfx, updateLoops } from './sound';
import {
  colourFor,
  decelerating,
  isMine,
  myModel,
  recModel,
  recVisual,
} from './visuals';

/** Fired once the 3D view has drawn its first frame. */
export const FIRST_FRAME = 'slipstream:first-frame';
/** The longest the race waits for its shaders before drawing anyway. */
const WARM_CAP_MS = 4000;

export type StageMode =
  | {
      k: 'live';
      race: Race;
      started: boolean;
      frozen: boolean;
      finishScreen: boolean;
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
  /** The race's environment: the scene's colours ("day"; "dusk" for later races). */
  env: string;
  /** In-race hints: on for live races, worded for the platform, minus those already done. */
  hints: HintCfg;
  /** Day rank by time of each run (pool runs only; house drivers have none). */
  rankOf: Map<string, number>;
};

export type HintCfg = {
  on: boolean;
  platform: Platform;
  seen: ReadonlySet<HintId>;
  onDone: (id: HintId) => void;
  /** How often each hint was shown this session (shared across races). */
  shown: Partial<Record<HintId, number>>;
};

const kmh = (mmps: number): number => Math.round((mmps * 3.6) / 1000);

/** The slipstream meter's segments. */
const METER_SEGS = 10;

/** A small arrow for the pace note: which way the corner turns. */
const ARROW = {
  L: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M18 20V11a3 3 0 0 0-3-3H7M11 4 7 8l4 4"/></svg>',
  R: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 20V11a3 3 0 0 1 3-3h8M13 4l4 4-4 4"/></svg>',
};

export const Stage = ({
  scene,
  mode,
  ghosts,
  ghostsOn,
  onPreStart,
  env,
  hints,
  rankOf,
}: Props) => {
  const [noGl, setNoGl] = useState(false);
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const tagCanvas = useRef<HTMLCanvasElement>(null);
  const hudLap = useRef<HTMLElement>(null);
  const hudPips = useRef<HTMLDivElement>(null);
  const hudPos = useRef<HTMLElement>(null);
  const hudPosOf = useRef<HTMLSpanElement>(null);
  const hudPosBox = useRef<HTMLDivElement>(null);
  const hudTime = useRef<HTMLElement>(null);
  const hudSplit = useRef<HTMLSpanElement>(null);
  const bannerEl = useRef<HTMLDivElement>(null);
  const hintEl = useRef<HTMLDivElement>(null);
  const callout = useRef<HTMLDivElement>(null);
  const speedEl = useRef<HTMLElement>(null);
  const meterEl = useRef<HTMLDivElement>(null);
  const meterLabel = useRef<HTMLDivElement>(null);
  const trapEl = useRef<HTMLDivElement>(null);
  const toastEl = useRef<HTMLDivElement>(null);
  const board = useRef<HTMLOListElement>(null);
  const keys = useRef<InputKey[]>([]);
  const modeRef = useRef(mode);
  const ghostRef = useRef({ ghosts, ghostsOn, rankOf });
  const preStart = useRef(onPreStart);
  const hintRef = useRef(hints);
  useEffect(() => {
    modeRef.current = mode;
    ghostRef.current = { ghosts, ghostsOn, rankOf };
    preStart.current = onPreStart;
    hintRef.current = hints;
  });

  // Input: swipe = lane change (fires as soon as the finger has moved 22 px sideways; sliding on
  // another 70 px carries the same swipe one lane further), hold = brake (after 80 ms without a
  // swipe). Arrow keys / A, D (Shift: across the road) and Space / Down too.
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
    /** After a sideways swipe: its direction and where it last moved a lane (for carrying on). */
    let lateralAt: { dir: -1 | 1; x: number } | null = null;
    let braking = false;
    let timer = 0;
    const down = (e: PointerEvent): void => {
      if (e.target instanceof Element && e.target.closest('button')) return;
      start = { x: e.clientX, y: e.clientY, id: e.pointerId };
      swiped = false;
      lateralAt = null;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (start && !swiped) {
          braking = true;
          push('B');
        }
      }, 80);
    };
    const move = (e: PointerEvent): void => {
      if (!start || e.pointerId !== start.id) return;
      if (swiped) {
        // Still sliding the same way: one lane further for every 70 px.
        if (lateralAt && (e.clientX - lateralAt.x) * lateralAt.dir > 70) {
          lateralAt.x += 70 * lateralAt.dir;
          push(lateralAt.dir < 0 ? 'l' : 'r');
        }
        return;
      }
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
        lateralAt = { dir: dx < 0 ? -1 : 1, x: e.clientX };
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
      const across = (k: 'l' | 'r'): void => {
        for (let i = 1; i < LANES; i++) push(k);
      };
      if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        push('L');
        if (e.shiftKey) across('l');
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        push('R');
        if (e.shiftKey) across('r');
      } else if (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'x') {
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
    const gl: GlView | null = createGlView(
      cv,
      scene.track,
      readPalette(el),
      env === 'dusk'
    );
    // The game is drawn with WebGL only.
    setNoGl(!gl);
    if (!gl) return;
    let raf = 0;
    let last = performance.now();
    let acc = 0;
    let champTick = 0;
    let champ: Race | null = null;
    // The sim steps at a fixed 60 Hz; the screen may refresh faster or unevenly. Each frame is drawn
    // at the exact moment between the last two steps (alpha), so motion is smooth on any display.
    const perLap = Math.max(1, cornersPerLap(scene.track));
    let prevMeS = Number.NaN;
    let prevMeX = 0;
    let lastX = 100;
    let skids: Skid[] = [];
    let logSeen = 0;
    let toastUntil = 0;
    let finishedSent = false;
    let wasDrafting = false;
    let doneAt = 0;
    const preOff = -7 * S_PER_M;
    let camOff = preOff;
    // HUD state between frames.
    let lastPlace = 0;
    let flashUntil = 0;
    let lapStartTick = 0;
    let splitUntil = 0;
    let bannerUntil = 0;
    let shownLap = 0;
    let finishedAt = 0;
    const hintSt: HintState = newHintState(hintRef.current.shown);
    let hintShown: HintId | null = null;
    let hintWhy = hintSt.why;
    let hintOk = false;
    const banner = (text: string, ms: number): void => {
      const b = bannerEl.current;
      if (!b) return;
      b.textContent = text;
      b.classList.add('show');
      bannerUntil = performance.now() + ms;
    };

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
      // The tags canvas keeps to the same pixel budget as the 3D view (gl.ts).
      const tdpr = Math.max(
        0.75,
        Math.min(
          2,
          window.devicePixelRatio || 1,
          Math.sqrt(3_600_000 / Math.max(1, w * h))
        )
      );
      if (
        tcv &&
        (tcv.width !== Math.round(w * tdpr) ||
          tcv.height !== Math.round(h * tdpr))
      ) {
        tcv.width = Math.round(w * tdpr);
        tcv.height = Math.round(h * tdpr);
      }
      tctx?.setTransform(tdpr, 0, 0, tdpr, 0, 0);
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
            // Marks on the road while the tyres slide: running wide, or spinning on a trap or oil.
            if (r.me.drift > 0 || (r.me.skidT > 0 && r.me.slipT > 0))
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
            } else if (e.k === 'contact') {
              sfx.hit();
              toast(`Hit ${who}`, 'bad');
            } else if (e.k === 'rammed') {
              sfx.hit();
              toast(`${who} hit you`, 'bad');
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
              // The lap just done, under the timer.
              const split = Math.floor(((e.t - lapStartTick) * 1000) / TICK_HZ);
              const done = Math.floor(r.me.s / r.track.lapLen);
              lapStartTick = e.t;
              if (hudSplit.current && done >= 1 && done <= LAPS) {
                hudSplit.current.textContent = `L${done} ${formatTime(split)}`;
                splitUntil = now + 3500;
              }
              if (done + 1 === LAPS) banner('Final lap', 1600);
            } else if (e.k === 'crate') {
              sfx.crate();
              toast('Trap picked up', 'good');
            } else if (e.k === 'drop') {
              toast('Trap dropped for later drivers', 'good');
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
          finishedAt = now;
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
            model: recModel(p.rec),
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
            drift: vis.skid(t) ? 0.6 : 0,
            sling: 0,
            done: pos.done || pos.s >= r.track.raceLen,
            phase: false,
            avatar: p.rec.house ? null : avatarImg(p.rec.name),
          };
        });
        cars.push({
          key: 'me',
          model: myModel(),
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
          drift: r.me.drift > 0 ? Math.min(1, 0.4 + r.me.drift / 12) : 0,
          sling: r.me.boostT > 0 ? r.me.boostT / 90 : 0,
          done: false,
          phase: false,
          avatar: null,
        });
        lastX = x;
        const ghostCars: DrawGhost[] = gOn
          ? gs.map((g, i) => {
              const p = placedPos(g, r.tick);
              const q = placedPos(g, r.tick - 1);
              return {
                key: g.rec.id,
                model: recModel(g.rec),
                s: lerp(q.s, p.s),
                x: lerp(q.x, p.x),
                rank: i + 1,
                label: `${['1st', '2nd', '3rd'][i] ?? `${i + 1}th`} ghost · ${displayName(g.rec.name, g.rec.house)}`,
                avatar: avatarImg(g.rec.name),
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
          const safe = brakeTarget(r.track, nc.corner, nc.index % perLap, lane);
          const distM = (nc.at - r.me.s) / S_PER_M;
          if (r.me.s < nc.at && safe < VMAX && distM < 160 && r.me.v > safe) {
            const needM =
              (r.me.v * r.me.v - safe * safe) / (2 * BRAKE * TICK_HZ * 1000);
            brakeLine = {
              m: nc.at / S_PER_M - needM - 2,
              entry: nc.at / S_PER_M,
              lane,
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
          // After the line: the broadcast camera (not in frozen quick looks of the race).
          orbit:
            r.me.finishTick >= 0 && finishedAt > 0 && !m.frozen
              ? (now - finishedAt) / 1000
              : -1,
          finishScreen: m.finishScreen,
          // The finish panel: a side panel on a wide screen (the car in the space to its left),
          // a bottom sheet on a phone (the car in the top part).
          clear:
            w >= 900 && w >= h
              ? { x: Math.max(0.25, (w - 500) / 2 / w), y: 0.55 }
              : { x: 0.5, y: 0.3 },
        };

        // HUD.
        const lap = Math.min(
          LAPS,
          Math.floor(Math.max(0, r.me.s) / r.track.lapLen) + 1
        );
        if (lap !== shownLap) {
          shownLap = lap;
          if (hudLap.current) hudLap.current.textContent = String(lap);
          hudPips.current
            ?.querySelectorAll('i')
            .forEach((p, i) => (p.dataset.on = i < lap ? '1' : '0'));
        }
        const place =
          r.me.finishTick >= 0
            ? finishPlace(r)
            : 1 + r.pos.filter((p) => p.s > r.me.s).length;
        if (place !== lastPlace) {
          // Flash green on a place gained, red on one lost (not at the start).
          if (lastPlace > 0 && m.started && hudPosBox.current) {
            hudPosBox.current.dataset.flash = place < lastPlace ? 'up' : 'down';
            flashUntil = now + 700;
          }
          lastPlace = place;
          if (hudPos.current) hudPos.current.textContent = String(place);
          if (hudPosOf.current)
            hudPosOf.current.textContent = `/${r.field.length + 1}`;
        }
        if (flashUntil && now > flashUntil && hudPosBox.current) {
          flashUntil = 0;
          hudPosBox.current.dataset.flash = '';
        }
        if (splitUntil && now > splitUntil && hudSplit.current) {
          splitUntil = 0;
          hudSplit.current.textContent = '';
        }
        // Hints: one at a time, at their moment; done, ticked for a moment, then gone.
        const hc = hintRef.current;
        if (hc.on && m.started && !m.frozen && !m.driver) {
          const hs = stepHints(hintSt, r, hc.seen);
          if (hs.done) hc.onDone(hs.done);
          if (
            hs.show !== hintShown ||
            (hs.show && (hintSt.why !== hintWhy || hs.ok !== hintOk))
          ) {
            hintShown = hs.show;
            hintWhy = hintSt.why;
            hintOk = hs.ok;
            const el = hintEl.current;
            if (el) {
              if (hs.show) {
                el.innerHTML = hintHtml(
                  hs.show,
                  hc.platform,
                  hintSt.why,
                  hs.ok
                );
                el.dataset.hint = hs.show;
                el.dataset.ok = hs.ok ? '1' : '0';
                el.classList.add('show');
              } else el.classList.remove('show');
            }
          }
        } else if (hintShown) {
          hintShown = null;
          hintEl.current?.classList.remove('show');
        }
        if (hudTime.current)
          hudTime.current.textContent = formatTime(
            r.me.finishTick >= 0
              ? r.me.timeMs
              : Math.floor((r.tick * 1000) / TICK_HZ)
          );
        if (speedEl.current) speedEl.current.textContent = String(kmh(r.me.v));
        const meter = r.me.meter / METER_MAX;
        if (meterEl.current) {
          const lit = Math.round(meter * METER_SEGS);
          meterEl.current
            .querySelectorAll('i')
            .forEach((seg, i) => (seg.dataset.on = i < lit ? '1' : '0'));
        }
        if (meterLabel.current) {
          const ready = r.me.meter >= SLING_MIN;
          meterLabel.current.textContent =
            r.me.boostT > 0
              ? 'Slingshot!'
              : ready
                ? 'Change lane to slingshot!'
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
          const safe = brakeTarget(r.track, nc.corner, nc.index % perLap, lane);
          const inCorner = r.me.s >= nc.at;
          const hot = !inCorner && r.me.v * 100 > safe * SLIDE_TOLERANCE;
          // Braking distance at 20 m/s², plus 0.6 s to react (BRAKE) or 1.6 s (amber warning).
          const needM = Math.max(
            0,
            (r.me.v * r.me.v - safe * safe) / (2 * BRAKE * TICK_HZ * 1000)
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
          co.innerHTML = `<span class="pn-arrow">${ARROW[nc.corner.dir]}</span><span class="pn-name">${nc.corner.name}</span><span class="pn-dist">${inCorner ? 'now' : `${distM} m`}</span>${urgent ? '<span class="pn-brake">Brake</span>' : ''}`;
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
            model: recModel(p.rec),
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
            me: isMine(p.rec),
            wind: segmentAt(scene.track, pos.s).kind === 'straight',
            drafted: false,
            holding: false,
            refused: false,
            skid: vis.skid(champTick - p.delay),
            drift: vis.skid(champTick - p.delay) ? 0.6 : 0,
            sling: 0,
            done: pos.s >= raceLen + 30 * S_PER_M,
            phase: false,
            avatar: p.rec.house ? null : avatarImg(p.rec.name),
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
          orbit: -1,
          finishScreen: false,
          clear: { x: 0.5, y: 0.5 },
        };
        const lapNow = Math.min(
          LAPS,
          Math.max(1, Math.floor(camS / scene.track.lapLen) + 1)
        );
        if (hudLap.current) hudLap.current.textContent = String(lapNow);
        if (hudTime.current)
          hudTime.current.textContent = formatTime(
            Math.floor((champTick * 1000) / TICK_HZ)
          );
        if (hudPos.current) hudPos.current.textContent = String(field.length);
        const b = board.current;
        if (b) {
          b.innerHTML = order
            .map((o) => {
              const rec = field[o.i]?.rec;
              if (!rec) return '';
              return `<li data-me="${isMine(rec) ? 1 : 0}"><i style="background:${colourFor(rec.name)}"></i>${labelOf(rec)}${o.done ? `<em>${formatTime(o.t)}</em>` : ''}</li>`;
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
      if (bannerUntil && now > bannerUntil) {
        bannerUntil = 0;
        bannerEl.current?.classList.remove('show');
      }
      for (const s of f.skids) s.age += dt;
      gl.render(f, { traps, carrying, spin }, w, h, tctx);
      if (!drawn) {
        drawn = true;
        // The loading screen (boot.ts) waits for this before it fades out.
        window.dispatchEvent(new Event(FIRST_FRAME));
      }
      raf = requestAnimationFrame(frame);
    };
    let drawn = false;
    let gone = false;
    // Shaders first (capped, so a slow compile never holds the race back), then the frame loop.
    void Promise.race([
      gl.warm(),
      new Promise((r) => window.setTimeout(r, WARM_CAP_MS)),
    ]).then(() => {
      if (!gone) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    });
    return () => {
      gone = true;
      cancelAnimationFrame(raf);
      updateLoops(0, false, false);
      gl?.dispose();
    };
    // The loop reads the latest mode from a ref; restart only for a new scene or environment.
  }, [scene, env]);

  const champions = mode.k === 'champions';
  return (
    <div className="stage" ref={wrap}>
      <canvas ref={canvas} className="road" />
      {noGl && (
        <p className="no-gl">
          Slipstream needs WebGL, and this browser has it turned off.
        </p>
      )}
      <canvas ref={tagCanvas} className="tags" />
      <div className="hud">
        <div className="hud-box hud-pos" ref={hudPosBox}>
          <small>Pos</small>
          <span className="hud-big">
            <b ref={hudPos}>1</b>
            <span ref={hudPosOf} className="hud-of">
              /1
            </span>
          </span>
        </div>
        <div className="hud-box hud-lap">
          <small>Lap</small>
          <span className="hud-big">
            <b ref={hudLap}>1</b>
            <span className="hud-of">/{LAPS}</span>
          </span>
          <div className="pips" ref={hudPips} aria-hidden="true">
            {Array.from({ length: LAPS }, (_, i) => (
              <i key={i} data-on={i === 0 ? '1' : '0'} />
            ))}
          </div>
        </div>
        <div className="hud-box hud-time">
          <small>Time</small>
          <b ref={hudTime}>0:00.00</b>
          <span ref={hudSplit} className="hud-split" />
        </div>
      </div>
      {!champions && <div className="pacenote" ref={callout} />}
      {champions && <ol className="board" ref={board} />}
      <div className="toast" ref={toastEl} />
      <div className="banner" ref={bannerEl} />
      <div className="hint" ref={hintEl} aria-live="polite" />
      {!champions && (
        <div className="hud-bottom">
          <div className="speed">
            <b ref={speedEl}>0</b>
            <small>km/h</small>
          </div>
          <div className="meter">
            <div className="meter-bar" ref={meterEl}>
              {Array.from({ length: METER_SEGS }, (_, i) => (
                <i key={i} data-on="0" />
              ))}
            </div>
            <div className="meter-label" ref={meterLabel}>
              Slipstream
            </div>
          </div>
          <div className="trap-slot" ref={trapEl} data-on="0">
            <span>✸</span>
            <small>Trap</small>
          </div>
        </div>
      )}
    </div>
  );
};

const lastRefused = (r: Race): number => {
  for (let i = r.log.length - 1; i >= 0; i--) {
    const e = r.log[i];
    if (e?.k === 'refused' || e?.k === 'contact') return e.car;
  }
  return -1;
};
