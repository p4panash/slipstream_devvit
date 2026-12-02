// What a day is, from its seed alone (so the client and the server always agree): the date, the
// difficulty, the place and the time of day. A normal day's seed is its date (`2026-12-08`): the
// difficulty follows the weekday (harder at the weekend) and the place and time are random per
// date. A moderator's past-date post names its own (`2026-11-20~hard.city.sunset`). Anything else
// (tests, tools) is a Medium day at Alpine in daylight.
import { makeRng } from './rng';

export type SceneId = 'alpine' | 'coast' | 'city';
export const SCENES: readonly SceneId[] = ['alpine', 'coast', 'city'];

export type TimeOfDay = 'day' | 'sunset';
export const TIMES: readonly TimeOfDay[] = ['day', 'sunset'];

/**
 * - Easy (Mon–Tue): the racing line, the brake bands and their BRAKE labels; gentler circuits,
 *   one hazard a lap, slower house bots.
 * - Medium (Wed–Thu): the racing line and the brake bands, no BRAKE labels.
 * - Hard (Fri–Sun): no racing line and no brake bands; tighter circuits, up to three hazards a
 *   lap (house bots as on Medium).
 */
export type Difficulty = 'easy' | 'medium' | 'hard';
export const DIFFICULTIES: readonly Difficulty[] = ['easy', 'medium', 'hard'];

export type DayInfo = {
  /** The UTC date (YYYY-MM-DD), or null for a seed that isn't a day. */
  date: string | null;
  difficulty: Difficulty;
  scene: SceneId;
  time: TimeOfDay;
  /** A past-date post with chosen settings: its own board, no trophies or week points. */
  custom: boolean;
};

/** The share of days at sunset. */
const SUNSET_PCT = 40;

const SEED_RE =
  /^(\d{4}-\d{2}-\d{2})(?:~(easy|medium|hard)\.(alpine|coast|city)\.(day|sunset))?$/;

const pick = <T extends string>(list: readonly T[], v: string): T | null =>
  list.find((x) => x === v) ?? null;

/** Easy Monday and Tuesday, Medium Wednesday and Thursday, Hard Friday to Sunday (UTC). */
export const weekdayDifficulty = (date: string): Difficulty => {
  const wd = new Date(`${date}T12:00:00Z`).getUTCDay();
  return wd === 1 || wd === 2
    ? 'easy'
    : wd === 3 || wd === 4
      ? 'medium'
      : 'hard';
};

export const dayOf = (seed: string): DayInfo => {
  const m = SEED_RE.exec(seed);
  const date = m?.[1];
  if (!m || !date || !Number.isFinite(Date.parse(`${date}T00:00:00Z`)))
    return {
      date: null,
      difficulty: 'medium',
      scene: 'alpine',
      time: 'day',
      custom: false,
    };
  const difficulty = pick(DIFFICULTIES, m[2] ?? '');
  const scene = pick(SCENES, m[3] ?? '');
  const time = pick(TIMES, m[4] ?? '');
  if (difficulty && scene && time)
    return { date, difficulty, scene, time, custom: true };
  return {
    date,
    difficulty: weekdayDifficulty(date),
    scene: SCENES[makeRng(`place:${date}`).int(SCENES.length)] ?? 'alpine',
    time: makeRng(`time:${date}`).int(100) < SUNSET_PCT ? 'sunset' : 'day',
    custom: false,
  };
};

/** A past-date post's seed with its chosen settings. */
export const customSeed = (
  date: string,
  difficulty: Difficulty,
  scene: SceneId,
  time: TimeOfDay
): string => `${date}~${difficulty}.${scene}.${time}`;

export const sceneOf = (seed: string): SceneId => dayOf(seed).scene;

/** What each difficulty shows on the road. */
export type Aids = { line: boolean; bands: boolean; labels: boolean };
export const aidsOf = (d: Difficulty): Aids => ({
  line: d !== 'hard',
  bands: d !== 'hard',
  labels: d === 'easy',
});

export const DIFFICULTY_NAMES: Record<Difficulty, string> = {
  easy: 'Easy',
  medium: 'Medium',
  hard: 'Hard',
};
export const SCENE_NAMES: Record<SceneId, string> = {
  alpine: 'Alpine',
  coast: 'Coast',
  city: 'City',
};
export const TIME_NAMES: Record<TimeOfDay, string> = {
  day: 'Day',
  sunset: 'Sunset',
};
