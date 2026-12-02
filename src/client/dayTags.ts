// The day's labels under the circuit (feed card) and on the start card: Track, Time, difficulty.
import type { Difficulty, SceneId, TimeOfDay } from '../shared/day';
import { DIFFICULTY_NAMES, SCENE_NAMES, TIME_NAMES } from '../shared/day';

export type DayTag = {
  /** The small caption (none for the difficulty chip). */
  label: string | null;
  value: string;
  /** Set on the difficulty chip, for its colour. */
  level: Difficulty | null;
};

export const dayTags = (d: {
  scene: SceneId;
  time: TimeOfDay;
  difficulty: Difficulty;
}): DayTag[] => [
  { label: 'Track', value: SCENE_NAMES[d.scene], level: null },
  { label: 'Time', value: TIME_NAMES[d.time], level: null },
  { label: null, value: DIFFICULTY_NAMES[d.difficulty], level: d.difficulty },
];

/** The same as HTML (the feed card is plain DOM). Values are fixed names, never user text. */
export const dayTagsHtml = (tags: DayTag[]): string =>
  tags
    .map((t) =>
      t.level
        ? `<span class="day-tag day-level" data-level="${t.level}">${t.value}</span>`
        : `<span class="day-tag"><span class="day-key">${t.label ?? ''}</span> ${t.value}</span>`
    )
    .join('');
