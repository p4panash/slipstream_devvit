// The day's place: Alpine, Coast or City (`sceneOf` in shared/track.ts). The driving is the same
// everywhere; this is what each looks like: sky, light, the ground beside the road, the far
// hills, the sea, and (City) where the tunnel is.
import { makeRng } from '../shared/rng';
import { S_PER_M } from '../shared/physics';
import type { SceneId, Track } from '../shared/track';
import { SCENES, sceneOf } from '../shared/track';

/** `?scene=coast` (dev pages, local glimpse) overrides the day's scene. */
export const pickScene = (seed: string): SceneId => {
  const q = new URLSearchParams(window.location.search).get('scene');
  return SCENES.find((s) => s === q) ?? sceneOf(seed);
};

/** How the far ring of hills looks (see `alpineRidges`). */
export type RidgeStyle = {
  /** The near ring (right behind the verge); off where the sea starts at the shore. */
  near: boolean;
  /** Height multiplier, and metres added (negative: hills sink into the sea, as islands). */
  scale: number;
  lift: number;
  rock: number;
  shadedSnow: number;
  litSnow: number;
  forest: number;
  /** Snow on the tops (Alpine only). */
  snow: boolean;
  /** Specks of houses on the slopes (City). */
  town: boolean;
};

export type SceneLook = {
  skyTop: number;
  horizon: number;
  fog: number;
  hemiSky: number;
  hemiGround: number;
  hemiI: number;
  sun: number;
  sunI: number;
  /** The ground beside the road and the valley floor: two tones (snow, sand, paving). */
  groundBase: number;
  groundShade: number;
  /** How the verge falls away from the kerb: snow banks, dunes, or a flat street. */
  verge: 'snow' | 'sand' | 'street';
  ridge: RidgeStyle;
  /** The sea around the circuit (Coast, City's harbour), or none. */
  water: number | null;
  /** What running wide puts you onto (the toast). */
  offRoad: string;
};

const ALPINE = (dark: boolean): SceneLook => ({
  skyTop: dark ? 0x363c72 : 0x508bc1,
  horizon: dark ? 0xb18a9a : 0xb9d4e4,
  fog: dark ? 0xaaaac2 : 0xc3d6e5,
  hemiSky: dark ? 0xc2d0ff : 0xe9f3ff,
  hemiGround: dark ? 0x66678a : 0x9caec2,
  hemiI: dark ? 1.65 : 1.85,
  sun: dark ? 0xffc19b : 0xfff0d7,
  sunI: dark ? 1.3 : 1.45,
  groundBase: dark ? 0xc4cbe0 : 0xe8eff4,
  groundShade: dark ? 0x929fbc : 0xb7cddd,
  verge: 'snow',
  ridge: {
    near: true,
    scale: 1,
    lift: 0,
    rock: dark ? 0x434b68 : 0x52667c,
    shadedSnow: dark ? 0x8e9abb : 0xa5bed6,
    litSnow: dark ? 0xffd5bd : 0xf4f8fc,
    forest: dark ? 0x343f53 : 0x344e59,
    snow: true,
    town: false,
  },
  water: null,
  offRoad: 'Into the snow',
});

const COAST = (dark: boolean): SceneLook => ({
  skyTop: dark ? 0x3b3a7a : 0x2f8fd8,
  horizon: dark ? 0xe0a08a : 0xbfe3f2,
  fog: dark ? 0xc6a5b0 : 0xcfe6ee,
  hemiSky: dark ? 0xffd0c0 : 0xfff7e8,
  hemiGround: dark ? 0x7a6a78 : 0xc9b48e,
  hemiI: dark ? 1.6 : 1.8,
  sun: dark ? 0xffb38a : 0xfff1d2,
  sunI: dark ? 1.35 : 1.55,
  groundBase: dark ? 0xd8bca0 : 0xf3e2bd,
  groundShade: dark ? 0xa98f80 : 0xd9c08f,
  verge: 'sand',
  ridge: {
    near: false,
    scale: 0.42,
    lift: -14,
    rock: dark ? 0x7a6260 : 0xb59a72,
    shadedSnow: 0,
    litSnow: 0,
    forest: dark ? 0x3e5548 : 0x3f7a4c,
    snow: false,
    town: false,
  },
  water: dark ? 0x2c4f7c : 0x1f8fb8,
  offRoad: 'Into the sand',
});

const CITY = (dark: boolean): SceneLook => ({
  skyTop: dark ? 0x2f3366 : 0x5f9ad0,
  horizon: dark ? 0xd59a7c : 0xd2e2ea,
  fog: dark ? 0xb69ca4 : 0xd3dde3,
  hemiSky: dark ? 0xffd6c4 : 0xf4f6ff,
  hemiGround: dark ? 0x6c6470 : 0xa8a49c,
  hemiI: dark ? 1.55 : 1.8,
  sun: dark ? 0xffb894 : 0xfff3dc,
  sunI: dark ? 1.3 : 1.45,
  groundBase: dark ? 0xa9a3a8 : 0xc9c5bc,
  groundShade: dark ? 0x8a8590 : 0xaaa69e,
  verge: 'street',
  ridge: {
    near: false,
    scale: 0.5,
    lift: -6,
    rock: dark ? 0x6d6670 : 0x8d8a7e,
    shadedSnow: 0,
    litSnow: 0,
    forest: dark ? 0x3c4a45 : 0x5a7458,
    snow: false,
    town: true,
  },
  water: dark ? 0x2b4870 : 0x2a7ea6,
  offRoad: 'Onto the run-off',
});

export const sceneLook = (id: SceneId, dark: boolean): SceneLook =>
  id === 'coast' ? COAST(dark) : id === 'city' ? CITY(dark) : ALPINE(dark);

/** A City tunnel over part of a straight: from and to, race metres within a lap. */
export type Tunnel = { from: number; to: number };

/**
 * Where the City tunnel goes (its own random stream, so nothing else changes): on a straight
 * other than the start straight, 24–60 m long, starting 4 m or more into it and ending 6 m or
 * more before its end (you come out into the braking zone), and 10 m clear of where a lane opens
 * or closes.
 * None on a day without such a straight.
 */
export const tunnelOf = (track: Track): Tunnel | null => {
  const rng = makeRng(`tunnel:${track.seed}`);
  const M = S_PER_M;
  const spans = track.spans.map((sp): [number, number] => [
    sp.from / M,
    sp.to / M,
  ]);
  const options: Tunnel[] = [];
  track.segments.forEach((g, i) => {
    if (g.kind !== 'straight' || i === 0 || g.start === 0) return;
    // The straight's usable stretch, minus lane changes (10 m clear either side).
    let free: [number, number][] = [
      [g.start / M + 4, (g.start + g.len) / M - 6],
    ];
    for (const [s0, s1] of spans)
      free = free.flatMap(([a, b]): [number, number][] => {
        const c0 = s0 - 10;
        const c1 = s1 + 10;
        if (c1 <= a || c0 >= b) return [[a, b]];
        const out: [number, number][] = [];
        if (c0 > a) out.push([a, c0]);
        if (c1 < b) out.push([c1, b]);
        return out;
      });
    const best = free.sort((x, y) => y[1] - y[0] - (x[1] - x[0]))[0];
    if (!best || best[1] - best[0] < 24) return;
    const [a, b] = best;
    const len = Math.min(b - a, 24 + rng.int(37));
    const from = a + rng.next() * (b - a - len);
    options.push({ from, to: from + len });
  });
  return options[rng.int(options.length)] ?? null;
};
