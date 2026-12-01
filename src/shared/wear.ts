// Tyre marks: the track wears in as redditors race. Every ranked run the server accepts lays
// rubber on one lap of today's road (laps 1–3 fold together): a light line where cars drove, and
// dark marks where they braked, slid wide, ran off or spun. Pure, so the server builds it from
// its own replay and the client draws what it's sent.
import { LANE_WIDTH_M, S_PER_M, SKID_TICKS } from './physics';
import type { Recording } from './recording';
import { playback } from './recording';
import type { Track } from './track';

/** A cell is 2 m along the lap... */
export const WEAR_ROW_M = 2;
/** ...by an eighth of a lane (0.5 m) across, from a lane left of lane 0 to past the extra lane. */
export const WEAR_COL_X = 12.5;
export const WEAR_X0 = -100;
export const WEAR_COLS = 48;
/** The rear wheels sit this far either side of the car's middle (lane-hundredths: 0.8 m). */
const WHEEL_X = Math.round((0.8 / LANE_WIDTH_M) * 100);
/** A slide, a run-off or a spin marks the road for this long after it starts. */
const MARK_TICKS = SKID_TICKS;

export const wearRows = (track: Track): number =>
  Math.ceil(track.lapLen / (WEAR_ROW_M * S_PER_M));

/** The cell under lateral x at race position s, or -1 off the grid (the start grid, or too wide). */
export const wearCell = (track: Track, s: number, x: number): number => {
  if (s < 0 || s >= track.raceLen) return -1;
  const col = Math.floor((x - WEAR_X0) / WEAR_COL_X);
  if (col < 0 || col >= WEAR_COLS) return -1;
  const row = Math.floor((s % track.lapLen) / (WEAR_ROW_M * S_PER_M));
  return row * WEAR_COLS + col;
};

/** The cells one run touched: its line, and where it left dark marks (each cell once). */
export type RunWear = { line: number[]; marks: number[] };

export const wearOf = (track: Track, rec: Recording): RunWear => {
  const line = new Set<number>();
  const marks = new Set<number>();
  const lay = (to: Set<number>, s: number, x: number): void => {
    for (const w of [-WHEEL_X, WHEEL_X]) {
      const c = wearCell(track, s, x + w);
      if (c >= 0) to.add(c);
    }
  };
  // The line: between position samples, every metre.
  for (let i = 1; i < rec.s.length; i++) {
    const s0 = rec.s[i - 1] ?? 0;
    const s1 = rec.s[i] ?? s0;
    const x0 = rec.x[i - 1] ?? 0;
    const x1 = rec.x[i] ?? x0;
    const steps = Math.max(1, Math.ceil((s1 - s0) / S_PER_M));
    for (let k = 0; k < steps; k++)
      lay(line, s0 + ((s1 - s0) * k) / steps, x0 + ((x1 - x0) * k) / steps);
  }
  // Marks: while braking, and for a moment after a slide, a run-off or a spin.
  const markTicks = (from: number, to: number): void => {
    for (let t = from; t <= Math.min(to, rec.finishTick); t += 2) {
      const p = playback(rec, t);
      lay(marks, p.s, p.x);
    }
  };
  let brakeFrom = -1;
  for (const e of rec.inputs) {
    if (e.k === 'B' && brakeFrom < 0) brakeFrom = e.t;
    else if (e.k === 'b' && brakeFrom >= 0) {
      markTicks(brakeFrom, e.t);
      brakeFrom = -1;
    }
  }
  if (brakeFrom >= 0) markTicks(brakeFrom, rec.finishTick);
  for (const f of rec.fx)
    if (f.k === 'slide' || f.k === 'verge' || f.k === 'trap' || f.k === 'oil')
      markTicks(f.t, f.t + MARK_TICKS);
  return { line: [...line], marks: [...marks] };
};

/** The day's counts: how many runs laid each cell (row-major, `rows` × WEAR_COLS). */
export type WearCounts = {
  runs: number;
  rows: number;
  line: number[];
  marks: number[];
};

export const emptyWear = (rows: number): WearCounts => ({
  runs: 0,
  rows,
  line: new Array<number>(rows * WEAR_COLS).fill(0),
  marks: new Array<number>(rows * WEAR_COLS).fill(0),
});

const CAP = 65_535;
export const addWear = (w: WearCounts, run: RunWear): WearCounts => {
  const line = [...w.line];
  const marks = [...w.marks];
  for (const c of run.line)
    if (c < line.length) line[c] = Math.min(CAP, (line[c] ?? 0) + 1);
  for (const c of run.marks)
    if (c < marks.length) marks[c] = Math.min(CAP, (marks[c] ?? 0) + 1);
  return { runs: w.runs + 1, rows: w.rows, line, marks };
};

// --- Base64 over bytes (no Buffer or btoa: the same everywhere) ---

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

export const toBase64 = (bytes: readonly number[]): string => {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i] ?? 0;
    const b = bytes[i + 1] ?? 0;
    const c = bytes[i + 2] ?? 0;
    const n = (a << 16) | (b << 8) | c;
    out += B64[(n >> 18) & 63] ?? '';
    out += B64[(n >> 12) & 63] ?? '';
    out += i + 1 < bytes.length ? (B64[(n >> 6) & 63] ?? '') : '=';
    out += i + 2 < bytes.length ? (B64[n & 63] ?? '') : '=';
  }
  return out;
};

export const fromBase64 = (s: string): number[] => {
  const out: number[] = [];
  for (let i = 0; i + 3 < s.length; i += 4) {
    const v = [0, 1, 2, 3].map((k) => B64.indexOf(s[i + k] ?? '='));
    const n =
      (Math.max(0, v[0] ?? 0) << 18) |
      (Math.max(0, v[1] ?? 0) << 12) |
      (Math.max(0, v[2] ?? 0) << 6) |
      Math.max(0, v[3] ?? 0);
    out.push((n >> 16) & 255);
    if ((v[2] ?? -1) >= 0) out.push((n >> 8) & 255);
    if ((v[3] ?? -1) >= 0) out.push(n & 255);
  }
  return out;
};

// --- Stored (server): the counts as 16-bit numbers ---

const u16 = (ns: readonly number[]): number[] =>
  ns.flatMap((n) => [n & 255, (n >> 8) & 255]);
const fromU16 = (bytes: readonly number[]): number[] => {
  const out: number[] = [];
  for (let i = 0; i + 1 < bytes.length; i += 2)
    out.push((bytes[i] ?? 0) | ((bytes[i + 1] ?? 0) << 8));
  return out;
};

export const storeWear = (w: WearCounts): string =>
  JSON.stringify({
    runs: w.runs,
    rows: w.rows,
    line: toBase64(u16(w.line)),
    marks: toBase64(u16(w.marks)),
  });

/** The stored counts, or null if missing, unreadable or for another lap length. */
export const readWear = (
  raw: string | null | undefined,
  rows: number
): WearCounts | null => {
  if (!raw) return null;
  try {
    const v: unknown = JSON.parse(raw);
    if (typeof v !== 'object' || v === null) return null;
    if (!('runs' in v && 'rows' in v && 'line' in v && 'marks' in v))
      return null;
    const { runs, line, marks } = v;
    if (v.rows !== rows || typeof runs !== 'number') return null;
    if (typeof line !== 'string' || typeof marks !== 'string') return null;
    const l = fromU16(fromBase64(line));
    const m = fromU16(fromBase64(marks));
    if (l.length !== rows * WEAR_COLS || m.length !== rows * WEAR_COLS)
      return null;
    return { runs, rows, line: l, marks: m };
  } catch {
    return null;
  }
};

// --- Sent (to the client): the cells with any rubber, as levels ---

/** What the day pack carries: `cells` is base64 of [cell (u16), line level, marks level] each. */
export type WearPack = { runs: number; rows: number; cells: string };

/**
 * A count as a level (0–255) on a log scale against the day's busiest cell, so the first runs
 * already show and a busy day doesn't turn the road black. The scale never goes below 12 runs,
 * so a single run stays faint.
 */
const level = (n: number, max: number): number =>
  n <= 0
    ? 0
    : Math.max(
        1,
        Math.round((255 * Math.log1p(n)) / Math.log1p(Math.max(12, max)))
      );

export const packWear = (w: WearCounts): WearPack => {
  const maxLine = Math.max(0, ...w.line);
  const maxMarks = Math.max(0, ...w.marks);
  const bytes: number[] = [];
  for (let c = 0; c < w.line.length; c++) {
    const l = w.line[c] ?? 0;
    const m = w.marks[c] ?? 0;
    if (l === 0 && m === 0) continue;
    bytes.push(c & 255, (c >> 8) & 255, level(l, maxLine), level(m, maxMarks));
  }
  return { runs: w.runs, rows: w.rows, cells: toBase64(bytes) };
};

/** The levels, cell by cell (row-major), for drawing. */
export type WearLevels = { rows: number; line: Uint8Array; marks: Uint8Array };

export const unpackWear = (p: WearPack): WearLevels => {
  const n = p.rows * WEAR_COLS;
  const line = new Uint8Array(n);
  const marks = new Uint8Array(n);
  const bytes = fromBase64(p.cells);
  for (let i = 0; i + 3 < bytes.length; i += 4) {
    const c = (bytes[i] ?? 0) | ((bytes[i + 1] ?? 0) << 8);
    if (c >= n) continue;
    line[c] = bytes[i + 2] ?? 0;
    marks[c] = bytes[i + 3] ?? 0;
  }
  return { rows: p.rows, line, marks };
};

/** A pack from untrusted JSON, or null. */
export const parseWearPack = (v: unknown): WearPack | null => {
  if (typeof v !== 'object' || v === null) return null;
  if (!('runs' in v && 'rows' in v && 'cells' in v)) return null;
  const { runs, rows, cells } = v;
  if (
    typeof runs !== 'number' ||
    typeof rows !== 'number' ||
    typeof cells !== 'string'
  )
    return null;
  return { runs, rows, cells };
};
