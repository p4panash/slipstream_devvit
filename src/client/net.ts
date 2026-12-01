// Talking to the Devvit server. Outside Reddit (the local glimpse) there is no server: every call
// resolves to null and the game runs on bots only.
import type { DayPack, SubmitResult, Summary } from '../shared/api';
import type { Recording } from '../shared/recording';

const getJson = async (url: string, timeoutMs: number): Promise<unknown> => {
  const ctl = new AbortController();
  const id = window.setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: ctl.signal });
    if (!res.ok) return null;
    const type = res.headers.get('content-type') ?? '';
    return type.includes('json') ? await res.json() : null;
  } catch {
    return null;
  } finally {
    window.clearTimeout(id);
  }
};

const hasKeys = <K extends string>(
  v: unknown,
  ks: readonly K[]
): v is Record<K, unknown> =>
  typeof v === 'object' && v !== null && ks.every((k) => k in v);

const isDay = (v: unknown): v is DayPack =>
  hasKeys(v, ['seed', 'lines', 'house', 'runs', 'spent', 'me', 'boardSize']) &&
  Array.isArray(v.house) &&
  Array.isArray(v.runs);

const isSummary = (v: unknown): v is Summary =>
  hasKeys(v, ['seed', 'boardSize', 'leader', 'myBestMs']);

const isSubmit = (v: unknown): v is SubmitResult =>
  hasKeys(v, ['saved', 'rank', 'boardSize', 'improved']);

export const fetchDay = async (): Promise<DayPack | null> => {
  const v = await getJson('/api/day', 15_000);
  return isDay(v) ? v : null;
};

export const fetchSummary = async (): Promise<Summary | null> => {
  const v = await getJson('/api/summary', 8_000);
  return isSummary(v) ? v : null;
};

export const sendRun = async (rec: Recording): Promise<SubmitResult | null> => {
  try {
    const res = await fetch('/api/run', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(rec),
    });
    const v: unknown = await res.json();
    return isSubmit(v) ? v : null;
  } catch {
    return null;
  }
};

/** Tells the server a race is starting (its clock for the real-time check). Fire and forget. */
export const startRace = (): void => {
  void fetch('/api/start', { method: 'POST' }).catch(() => {});
};
