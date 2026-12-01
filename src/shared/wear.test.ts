import { describe, expect, test } from 'vitest';
import { S_PER_M, SAMPLE_EVERY } from './physics';
import type { Recording } from './recording';
import { makeTrack } from './track';
import {
  WEAR_COLS,
  addWear,
  emptyWear,
  fromBase64,
  packWear,
  readWear,
  storeWear,
  toBase64,
  unpackWear,
  wearCell,
  wearOf,
  wearRows,
} from './wear';

const track = makeTrack('2026-12-02');

/** A run in one lane at 30 m/s from the grid to the finish, braking from tick `brakeAt` for 1 s. */
const run = (lane: number, brakeAt = -1): Recording => {
  const s: number[] = [];
  const x: number[] = [];
  const v = 30_000;
  let t = 0;
  for (let at = -11 * S_PER_M; at < track.raceLen; at += v * SAMPLE_EVERY) {
    s.push(at);
    x.push(lane * 100);
    t += SAMPLE_EVERY;
  }
  s.push(track.raceLen);
  x.push(lane * 100);
  return {
    id: `r${lane}`,
    name: 'r',
    house: false,
    seed: track.seed,
    luck: '',
    inputs:
      brakeAt >= 0
        ? [
            { t: brakeAt, k: 'B' },
            { t: brakeAt + 60, k: 'b' },
          ]
        : [],
    fx: [],
    s,
    x,
    finishTick: t,
    timeMs: Math.floor((t * 1000) / 60),
    field: [],
  };
};

describe('tyre marks', () => {
  test('a run lays two wheel tracks in its lane, the whole lap round, laps folded into one', () => {
    const w = wearOf(track, run(1));
    const rows = wearRows(track);
    const cols = new Set(w.line.map((c) => c % WEAR_COLS));
    expect(cols.size).toBe(2);
    const rowsHit = new Set(w.line.map((c) => Math.floor(c / WEAR_COLS)));
    expect(rowsHit.size).toBe(rows);
    expect(Math.max(...w.line)).toBeLessThan(rows * WEAR_COLS);
    // Each cell once, though the run went round three times.
    expect(new Set(w.line).size).toBe(w.line.length);
    expect(w.marks).toEqual([]);
  });

  test('the grid before the line lays nothing; braking lays marks', () => {
    expect(wearCell(track, -S_PER_M, 100)).toBe(-1);
    const w = wearOf(track, run(2, 600));
    expect(w.marks.length).toBeGreaterThan(10);
    expect(w.marks.length).toBeLessThan(w.line.length);
  });

  test('runs add up; stored and read back, then sent as levels that rise with the counts', () => {
    const rows = wearRows(track);
    let w = emptyWear(rows);
    for (let i = 0; i < 5; i++) w = addWear(w, wearOf(track, run(1, 600)));
    w = addWear(w, wearOf(track, run(3)));
    expect(w.runs).toBe(6);
    const back = readWear(storeWear(w), rows);
    expect(back).toEqual(w);
    expect(readWear(storeWear(w), rows + 1)).toBeNull();
    expect(readWear('junk', rows)).toBeNull();
    const lv = unpackWear(packWear(w));
    const lane1 = wearOf(track, run(1)).line[0] ?? 0;
    const lane3 = wearOf(track, run(3)).line[0] ?? 0;
    expect(lv.line[lane1]).toBeGreaterThan(lv.line[lane3] ?? 0);
    expect(lv.line[lane3]).toBeGreaterThan(0);
    // Untouched road stays clean.
    expect(lv.line.filter((n) => n > 0).length).toBe(
      w.line.filter((n) => n > 0).length
    );
  });

  test('base64 round trips any length', () => {
    for (const n of [0, 1, 2, 3, 4, 5, 100]) {
      const bytes = Array.from({ length: n }, (_, i) => (i * 37) & 255);
      expect(fromBase64(toBase64(bytes))).toEqual(bytes);
    }
  });
});
