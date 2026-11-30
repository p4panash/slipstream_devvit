/**
 * Bot tuning report: `npm run tune` (skipped in `npm test`).
 * Prints the numbers used in REPORT.md and writes them to docs/tuning/tune.txt.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { test } from 'vitest';
import type { Skill, SkillTier } from './driver';
import { constPlan, makeDriver, tierSkill } from './driver';
import { LANES } from './physics';
import type { Bot, Day } from './pool';
import {
  expertLines,
  expertSkill,
  chooseField,
  placeField,
  raceBot,
  simulateDay,
  soloTime,
} from './pool';
import type { Recording } from './recording';
import { formatTime } from './recording';
import { racingLines } from './line';
import type { RaceOpts } from './sim';
import { runRace } from './sim';
import type { Track } from './track';
import { corners, makeTrack } from './track';

const SEEDS = [
  'dec-01',
  'dec-02',
  'dec-03',
  'dec-04',
  'dec-05',
  'dec-06',
  'dec-07',
];
const lines: string[] = [];
const out = (s = ''): void => {
  lines.push(s);
  console.log(s);
};
const sec = (ms: number): string => (ms / 1000).toFixed(2);
const pct = (a: number, b: number): string =>
  `${b === 0 ? 0 : Math.round((100 * a) / b)}%`;
const mean = (xs: number[]): number =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;

const placeOf = (myMs: number, field: Recording[]): number =>
  1 + field.filter((f) => f.timeMs < myMs).length;

/** Per race corner: -1 drives the racing line, 0–3 holds that lane through the corner. */
const withChoices = (track: Track, skill: Skill, plan: number[]): Skill => {
  const lines = expertLines(track);
  return {
    ...skill,
    plan: plan.map((c, i) => (c < 0 ? (lines[i]?.entry ?? 1) : c)),
    lines: plan.map((c, i) => (c < 0 ? (lines[i] ?? null) : null)),
  };
};

/** The live car's time with a plan of choices, against a field. */
const planTime = (
  track: Track,
  field: Recording[],
  skill: Skill,
  plan: number[],
  opts?: RaceOpts
): number => {
  const sk = withChoices(track, skill, plan);
  return runRace(
    track,
    placeField(field),
    makeDriver(track, sk, 'probe'),
    opts,
    sk.plan[0] ?? 1
  ).me.timeMs;
};

/** Coordinate descent over the corners (the racing line or a lane each), starting from `start`. */
const bestPlan = (
  track: Track,
  field: Recording[],
  skill: Skill,
  start: number[]
): { plan: number[]; ms: number } => {
  let plan = [...start];
  let ms = planTime(track, field, skill, plan);
  for (let pass = 0; pass < 2; pass++) {
    let improved = false;
    for (let i = 0; i < plan.length; i++) {
      for (let l = -1; l < LANES; l++) {
        if (l === plan[i]) continue;
        const cand = [...plan];
        cand[i] = l;
        const t = planTime(track, field, skill, cand);
        if (t < ms) {
          ms = t;
          plan = cand;
          improved = true;
        }
      }
    }
    if (!improved) break;
  }
  return { plan, ms };
};

/** L = the racing line, a digit = held in that lane. */
const choiceStr = (plan: number[]): string =>
  plan.map((c) => (c < 0 ? 'L' : String(c))).join('');

test.skipIf(!process.env.TUNE)(
  'tuning report',
  () => {
    const days = new Map<string, Day>();
    for (const seed of SEEDS) days.set(seed, simulateDay(makeTrack(seed), 40));

    out('# Slipstream tuning report');
    out();
    out('## Circuits');
    for (const seed of SEEDS) {
      const tr = makeTrack(seed);
      const cs = corners(tr)
        .map(
          (c) =>
            `${c.type} ${c.dir} (safe ${c.safe.map((v) => (v / 1000).toFixed(1)).join('/')} m/s)`
        )
        .join(', ');
      out(
        `- ${seed}: lap ${(tr.lapLen / 60000).toFixed(0)} m; ${cs}; hazards ${tr.hazards.map((h) => `${h.kind} lane ${h.lane}`).join(', ')}; racing line ${racingLines(
          tr
        )
          .lines.map((l) =>
            l.entry === l.apex && l.apex === l.exit
              ? `${l.entry}`
              : `${l.entry}>${l.apex}>${l.exit}`
          )
          .join(' ')}`
      );
    }

    // 1. Spread by skill (solo, 10 noise seeds per tier per circuit, expert line).
    out();
    out(
      '## 1. Race time by bot skill (solo, expert line, 10 bots per tier per circuit)'
    );
    out('| Tier | Mean race | Mean lap | Fastest | Slowest | Inputs per run |');
    out('|---|---|---|---|---|---|');
    const tiers: SkillTier[] = ['rookie', 'club', 'quick', 'expert'];
    for (const tier of tiers) {
      const ts: number[] = [];
      const inputs: number[] = [];
      for (const seed of SEEDS) {
        const tr = makeTrack(seed);
        for (let i = 0; i < 10; i++) {
          const r = runRace(
            tr,
            [],
            makeDriver(tr, expertSkill(tr, tier), `${tier}-${i}`),
            undefined,
            expertSkill(tr, tier).plan[0]
          );
          ts.push(r.me.timeMs);
          inputs.push(r.inputCount);
        }
      }
      out(
        `| ${tier} | ${sec(mean(ts))} s | ${sec(mean(ts) / 3)} s | ${sec(Math.min(...ts))} | ${sec(Math.max(...ts))} | ${mean(inputs).toFixed(1)} |`
      );
    }
    const allPool = [...days.values()].flatMap((d) =>
      d.pool.map((r) => r.timeMs)
    );
    out(
      `Pool of 40 per circuit (raced in arrival order with fields): fastest ${sec(Math.min(...allPool))} s, median ${sec([...allPool].sort((a, b) => a - b)[Math.floor(allPool.length / 2)] ?? 0)} s, slowest ${sec(Math.max(...allPool))} s.`
    );

    // 2 + 3. Drafting and blocking: each day's 40 bots race their field again with the rule switched off.
    out();
    out(
      '## 2–3. How much the solid field matters (every pool bot re-raced against its field, 7 circuits × 40)'
    );
    let races = 0;
    let draftChanged = 0;
    let draftGainMs: number[] = [];
    let blockedAny = 0;
    let blockedCostly = 0;
    const blockLossMs: number[] = [];
    let blockChanged = 0;
    const soloVsField: number[] = [];
    for (const day of days.values()) {
      for (const bot of day.bots) {
        const own = day.pool.find((r) => r.id === bot.id);
        const field = chooseField(day.pool, day.house, own?.timeMs ?? 62_000, [
          bot.id,
        ]);
        const on = raceBot(day.track, bot, field);
        const noDraft = raceBot(day.track, bot, field, {
          drafting: false,
          blocking: true,
        });
        const noBlock = raceBot(day.track, bot, field, {
          drafting: true,
          blocking: false,
        });
        const solo = soloTime(day.track, bot.skill, bot.id);
        races++;
        if (placeOf(on.me.timeMs, field) !== placeOf(noDraft.me.timeMs, field))
          draftChanged++;
        draftGainMs.push(noDraft.me.timeMs - on.me.timeMs);
        if (on.blockedTicks > 0) blockedAny++;
        const loss = on.me.timeMs - noBlock.me.timeMs;
        blockLossMs.push(loss);
        if (loss > 300) blockedCostly++;
        if (placeOf(on.me.timeMs, field) !== placeOf(noBlock.me.timeMs, field))
          blockChanged++;
        soloVsField.push(solo - on.me.timeMs);
      }
    }
    draftGainMs = draftGainMs.sort((a, b) => a - b);
    out(`- Races: ${races}.`);
    out(
      `- **Drafting changes the finishing position in ${pct(draftChanged, races)} of races.** Mean time gained by drafting ${sec(mean(draftGainMs))} s (median ${sec(draftGainMs[Math.floor(draftGainMs.length / 2)] ?? 0)} s, best ${sec(draftGainMs[draftGainMs.length - 1] ?? 0)} s).`
    );
    out(
      `- **Blocking:** held at least once in ${pct(blockedAny, races)} of races; costs more than 0.3 s in ${pct(blockedCostly, races)}; mean cost ${sec(mean(blockLossMs))} s; changes the finishing position in ${pct(blockChanged, races)}.`
    );
    out(
      `- Net effect of the field (solo time − race time): mean ${sec(mean(soloVsField))} s (positive = the field made the bot faster).`
    );

    // 4. Expert vs naive.
    out();
    out('## 4. Expert line vs naive line (solo and in a pool-40 field)');
    out(
      '| Circuit | Expert (plan + slingshot) | Same braking, middle lane | Naive (club braking, middle, no traffic play) | Expert in field | Naive in field |'
    );
    out('|---|---|---|---|---|---|');
    const margins: number[] = [];
    const fieldMargins: number[] = [];
    for (const seed of SEEDS) {
      const tr = makeTrack(seed);
      const day = days.get(seed);
      if (!day) continue;
      const expert = expertSkill(tr, 'expert');
      const midSame = { ...expert, plan: constPlan(tr, 1), lines: [] };
      const naive: Skill = {
        ...tierSkill('club', constPlan(tr, 1)),
        noise: 0,
        patience: 0,
        slingAt: 0,
        hazardSeeing: 0,
      };
      const e = soloTime(tr, expert, 'e');
      const m = soloTime(tr, midSame, 'e');
      const n = soloTime(tr, naive, 'n');
      const field = chooseField(day.pool, day.house, e);
      const eb: Bot = { id: 'e', name: 'e', house: false, skill: expert };
      const nb: Bot = { id: 'n', name: 'n', house: false, skill: naive };
      const ef = raceBot(tr, eb, field).me.timeMs;
      const nf = raceBot(tr, nb, chooseField(day.pool, day.house, n)).me.timeMs;
      margins.push(n - e);
      fieldMargins.push(nf - ef);
      out(
        `| ${seed} | ${formatTime(e)} | ${formatTime(m)} (+${sec(m - e)}) | ${formatTime(n)} (+${sec(n - e)}) | ${formatTime(ef)} (P${placeOf(ef, field)}) | ${formatTime(nf)} |`
      );
    }
    out(
      `Mean margin, expert over naive: solo ${sec(mean(margins))} s, in a field ${sec(mean(fieldMargins))} s.`
    );

    // 5. Does the solid field change the best line?
    out();
    out(
      '## 5. Does the solid field change the best line? (expert driver, coordinate descent: the racing line or a held lane at each corner; L = the line)'
    );
    out(
      '| Pool | Circuits where the best line changes | Corners changed (mean of 9) | Solo-best line in the field loses | Field-best vs solo-best, in the field |'
    );
    out('|---|---|---|---|---|');
    for (const n of [0, 3, -3, 40]) {
      let changed = 0;
      const cornersChanged: number[] = [];
      const loses: number[] = [];
      for (const seed of SEEDS) {
        const tr = makeTrack(seed);
        const day = days.get(seed);
        if (!day) continue;
        const expert = expertSkill(tr, 'expert');
        const solo = bestPlan(
          tr,
          [],
          expert,
          constPlan(tr, 0).map(() => -1)
        );
        const pool = day.pool.slice(0, Math.abs(n));
        // n = -3: only the 3 strangers' runs, no house drivers at all.
        const field = n < 0 ? pool : chooseField(pool, day.house, solo.ms);
        const soloInField = planTime(tr, field, expert, solo.plan);
        const fieldBest = bestPlan(tr, field, expert, solo.plan);
        const diff = fieldBest.plan.filter((l, i) => l !== solo.plan[i]).length;
        if (diff > 0) changed++;
        cornersChanged.push(diff);
        loses.push(soloInField - fieldBest.ms);
        out(
          `  - pool ${n < 0 ? `${-n} runs only` : n}, ${seed}: solo-best ${choiceStr(solo.plan)} → field-best ${choiceStr(fieldBest.plan)}; solo line in field ${formatTime(soloInField)}, best ${formatTime(fieldBest.ms)}`
        );
      }
      out(
        `| ${n < 0 ? `${-n} runs only, no house drivers` : n} | ${changed} of ${SEEDS.length} | ${mean(cornersChanged).toFixed(1)} | ${sec(mean(loses))} s | ${sec(Math.max(...loses))} s at most |`
      );
    }

    mkdirSync('docs/tuning', { recursive: true });
    writeFileSync('docs/tuning/tune.txt', lines.join('\n') + '\n');
  },
  600_000
);
