import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BoardView, DayPack, HintId, Hints } from '../shared/api';
import { HINT_IDS, noHints, rankedLuck } from '../shared/api';
import { makeDriver } from '../shared/driver';
import { LANES, S_PER_M } from '../shared/physics';
import type { Day } from '../shared/pool';
import { asGhost, expertSkill, placeField, topRuns } from '../shared/pool';
import type { InputKey, Placed, Recording } from '../shared/recording';
import { formatTime } from '../shared/recording';
import type { Driver, Race } from '../shared/sim';
import {
  createRace,
  finishPlace,
  runRace,
  step,
  toRecording,
} from '../shared/sim';
import { makeTrack, nextCorner } from '../shared/track';
import { lineup } from '../shared/lineup';
import type { Result } from './Finish';
import { Finish } from './Finish';
import { CustomizeCar } from './CustomizeCar';
import type { Scene } from './frame';
import { Leaderboard } from './Leaderboard';
import { sendHint, sendRun, startRace } from './net';
import { inSmallPost, openBigWindow } from './expand';
import type { Platform } from './platform';
import { guessPlatform, watchPlatform } from './platform';
import { isMuted, setMuted, sfx, unlock } from './sound';
import type { HintCfg } from './Stage';
import { Stage } from './Stage';
import { HelpIcon, HowToCard, SoundIcon } from './ui';
import { avatarUrl } from './avatars';
import { dayWearRuns, isMine } from './visuals';
import type { Difficulty, TimeOfDay } from '../shared/day';
import { DIFFICULTIES, TIMES, aidsOf, dayOf } from '../shared/day';
import { dayTags } from './dayTags';
import { pickScene } from './scenes';

const params = new URLSearchParams(window.location.search);
const VIEW = params.get('view');
const AUTO = params.get('drive') === 'bot';
const AT = params.get('at');
const MOMENT = params.get('moment');
/** `?luck=` fixes a race's luck (what boxes give, rivals' items); quick looks use a fixed one. */
const LUCK = params.get('luck') ?? (VIEW || AT || MOMENT ? 'glimpse' : null);
/** `?time=day|sunset` (or the older `?env=dusk`) overrides the day's time on the dev pages. */
const TIME_OVERRIDE: TimeOfDay | null =
  TIMES.find((t) => t === params.get('time')) ??
  (params.get('env') === 'dusk' ? 'sunset' : null);
/** `?difficulty=easy|medium|hard` overrides what the road shows (the line, brake bands, BRAKE). */
const DIFFICULTY_OVERRIDE: Difficulty | null =
  DIFFICULTIES.find((d) => d === params.get('difficulty')) ?? null;

/** The start lights, a traffic light: red, then yellow, then green: go. */
const LAMPS = ['red', 'yellow', 'green'];
/** Red and yellow each stay on this long. */
const LIGHT_MS = 1000;

type Phase =
  | { k: 'grid' }
  | { k: 'count'; n: number }
  | { k: 'race' }
  | { k: 'results'; result: Result }
  | { k: 'champions' };

type Overlay = null | 'how' | 'board' | 'customize';

const autopilot = (day: Day): Driver =>
  makeDriver(day.track, expertSkill(day.track, 'quick'), 'you-autopilot');

/** For quick looks: the first tick of the autopilot race where a moment happens. */
const findMoment = (
  day: Day,
  field: Placed[],
  moment: string,
  luck: string
): number => {
  const r = createRace(day.track, field, undefined, 1, luck);
  const drive = autopilot(day);
  let since = -1;
  while (r.me.finishTick < 0 && r.tick < 60 * 120) {
    step(r, drive(r));
    const lp = r.me.s % day.track.lapLen;
    /** Between `from` and `to` metres ahead of you. */
    const near = (s: number, from: number, to: number): boolean =>
      s - r.me.s > from * S_PER_M && s - r.me.s < to * S_PER_M;
    const seg = day.track.segments.find(
      (g) =>
        g.kind === 'corner' &&
        g.type !== 'gentle' &&
        lp > g.start - 30 * S_PER_M &&
        lp < g.start + g.len
    );
    const ok =
      moment === 'draft'
        ? r.me.draftOf >= 0 &&
          r.me.meter > 500 &&
          r.tick > 900 &&
          nextCorner(day.track, r.me.s).at - r.me.s > 60 * S_PER_M
        : moment === 'block'
          ? r.me.blockedBy >= 0 && seg !== undefined
          : moment === 'slide'
            ? r.me.skidT > 20
            : moment === 'trap'
              ? r.log.some((e) => e.k === 'trap' && r.tick - e.t === 4)
              : moment === 'carry'
                ? r.me.item !== null &&
                  r.log.some((e) => e.k === 'crate' && r.tick - e.t === 40)
                : moment === 'ghost'
                  ? r.me.ghostT > 30 ||
                    r.rv.some((v) => v.ghostT > 30 && near(v.s, 6, 40))
                  : moment === 'drop'
                    ? r.drops.some((d) => !d.hit && near(d.s, 12, 50))
                    : moment === 'spin'
                      ? r.rv.some((v) => v.spinT > 20 && near(v.s, 8, 40))
                      : false;
    since = ok ? (since < 0 ? r.tick : since) : -1;
    const hold =
      moment === 'block' ? 20 : moment === 'trap' || moment === 'carry' ? 0 : 8;
    if (ok && r.tick - since >= hold) return r.tick;
  }
  return 600;
};

// Hints done, for players the server doesn't know (logged out, or the local glimpse).
const HINTS_KEY = 'ss:hints';
const PLATFORMS: readonly Platform[] = ['touch', 'keys'];
const loadLocalHints = (): Hints => {
  try {
    // `?reset=hints`: forget this device's hints (testing the tutorial again).
    if (params.get('reset') === 'hints') localStorage.removeItem(HINTS_KEY);
    const v: unknown = JSON.parse(localStorage.getItem(HINTS_KEY) ?? 'null');
    const out = noHints();
    if (typeof v !== 'object' || v === null) return out;
    for (const p of PLATFORMS) {
      const list: unknown = p in v ? Reflect.get(v, p) : null;
      if (Array.isArray(list))
        out[p] = HINT_IDS.filter((h) => list.includes(h));
    }
    return out;
  } catch {
    return noHints();
  }
};
const saveLocalHints = (h: Hints): void => {
  try {
    localStorage.setItem(HINTS_KEY, JSON.stringify(h));
  } catch {
    // Private window or storage blocked: the hints show again next time.
  }
};

export const App = ({ pack, online }: { pack: DayPack; online: boolean }) => {
  const SEED = pack.seed;
  const [sound, setSound] = useState(!isMuted());
  const [platform, setPlatform] = useState<Platform>(guessPlatform);
  useEffect(() => watchPlatform(setPlatform), []);

  // Logged in on Reddit (or the local glimpse, which plays as if you were; nothing is saved).
  const loggedIn = !online || pack.me.name !== null;
  // Your ranked race today: the first that finishes. Every race after it is practice.
  const [rankedRun, setRankedRun] = useState<Recording | null>(pack.me.ranked);
  const [rankedRank, setRankedRank] = useState<number | null>(pack.me.rank);
  // (`?view=practice` shows a practice result in the local glimpse.)
  const [rankedDone, setRankedDone] = useState(
    pack.me.ranked !== null || VIEW === 'practice'
  );
  const [saving, setSaving] = useState(false);
  // A finished day (a past date) is final: every race on it is practice.
  const nextRanked = loggedIn && !rankedDone && !pack.closed;
  // Races this session (for run ids and a fresh draw of strangers each time).
  const [attempts, setAttempts] = useState(pack.me.attempts);
  const [phase, setPhase] = useState<Phase>({ k: 'grid' });
  const [overlay, setOverlay] = useState<Overlay>(null);
  /** A note over the menus for a moment (your car saved). */
  const [menuToast, setMenuToast] = useState({ text: '', on: false });
  useEffect(() => {
    if (!menuToast.on) return;
    const id = window.setTimeout(
      () => setMenuToast((t) => ({ ...t, on: false })),
      2400
    );
    return () => window.clearTimeout(id);
  }, [menuToast]);
  const closeOverlay = useCallback(() => setOverlay(null), []);
  const carSaved = useCallback(() => {
    setOverlay(null);
    setMenuToast({ text: 'Car saved · others will see it', on: true });
  }, []);
  // The race whose finish entrance has played (closing the leaderboard doesn't play it again).
  const [introDone, setIntroDone] = useState<Recording | null>(null);
  const [go, setGo] = useState(false);
  const [startLane, setStartLane] = useState(1);
  const [raceKey, setRaceKey] = useState(0);

  // Hints done, per platform: from the server when logged in, else from this device.
  const serverHints = online && pack.me.name !== null;
  const [hints, setHints] = useState<Hints>(() =>
    serverHints ? pack.me.hints : loadLocalHints()
  );
  const hintsRef = useRef(hints);
  // How often each hint was shown this session (a hint not acted on shows at most twice).
  const [hintsShown] = useState<Partial<Record<HintId, number>>>(() => ({}));
  const hintDone = useCallback(
    (id: HintId): void => {
      const cur = hintsRef.current;
      if (cur[platform].includes(id)) return;
      const next = { ...cur, [platform]: [...cur[platform], id] };
      hintsRef.current = next;
      setHints(next);
      if (serverHints) sendHint(platform, id);
      else saveLocalHints(next);
    },
    [platform, serverHints]
  );

  // The day: real runs from the server, bots to fill the field. Nothing is simulated.
  const day = useMemo(
    (): Day => ({
      track: makeTrack(pack.seed),
      house: pack.house,
      pool: pack.runs,
      bots: [],
    }),
    [pack]
  );
  const track = day.track;
  // The day's place (Alpine, Coast, City), or `?scene=` on the dev pages.
  const place = useMemo(() => pickScene(pack.seed), [pack.seed]);
  useEffect(() => {
    document.documentElement.dataset.scene = place;
  }, [place]);
  const scene = useMemo((): Scene => ({ track }), [track]);
  // The day's time (Sunset is the dusk scene, whatever Reddit's theme) and what the road shows.
  const dayInfo = useMemo(() => dayOf(pack.seed), [pack.seed]);
  const env = (TIME_OVERRIDE ?? dayInfo.time) === 'sunset' ? 'dusk' : 'day';
  const aids = useMemo(
    () => aidsOf(DIFFICULTY_OVERRIDE ?? dayInfo.difficulty),
    [dayInfo]
  );
  useEffect(() => {
    document.documentElement.dataset.env = env;
  }, [env]);

  // Your one run in the day's pool is your ranked race (practice races never join it).
  const mine = useMemo(() => (rankedRun ? [rankedRun] : []), [rankedRun]);
  const pool = useMemo(() => [...day.pool, ...mine], [day, mine]);
  // A few redditors near your pace on the grid (one for every 4 who raced, at most one from the
  // top 5), bots to fill; the ghosts are today's top 3 real runs not on the grid (yours too).
  const { field, ghosts: ghostRecs } = useMemo(
    () => lineup(day.pool, day.house, mine, `${SEED}:${attempts}`),
    [day, mine, attempts, SEED]
  );
  const placed = useMemo(
    () => placeField(field, startLane),
    [field, startLane]
  );
  const ghosts = useMemo(
    () => ghostRecs.map((r) => asGhost(r, startLane)),
    [ghostRecs, startLane]
  );
  const realInField = field.filter((r) => !r.house).length;
  const ranking = useMemo(() => topRuns(pool, pool.length), [pool]);
  const rankOf = useMemo(
    () => new Map(ranking.map((r, i) => [r.id, i + 1])),
    [ranking]
  );

  const finish = useCallback(
    (r: Race): void => {
      const ranked = nextRanked;
      const rec = toRecording(
        r,
        `${pack.me.prefix}${attempts + 1}`,
        pack.me.name ?? 'you',
        false
      );
      // A ranked race joins the day's board; practice is compared with your ranked race.
      const board = ranked ? topRuns([...pool, rec], pool.length + 1) : ranking;
      const rank = ranked ? board.indexOf(rec) + 1 : (rankedRank ?? 0);
      const leader = board[0] && board[0] !== rec ? board[0] : null;
      const result: Result = {
        race: r,
        rec,
        ranked,
        place: finishPlace(r),
        of: r.field.length + 1,
        rank,
        boardSize: ranked
          ? board.length
          : Math.max(pack.boardSize, board.length),
        leader,
        saved: null,
        rankedRun,
        top3: board.slice(0, 3),
      };
      setAttempts((n) => n + 1);
      setPhase({ k: 'results', result });
      if (!ranked) return;
      if (!online || VIEW) {
        // The local glimpse: your first race plays as ranked, then practice (nothing is saved).
        setRankedDone(true);
        setRankedRun(rec);
        setRankedRank(rank);
        return;
      }
      setSaving(true);
      void sendRun(rec).then((saved) => {
        setSaving(false);
        const already = saved?.reason?.includes('already') ?? false;
        if (saved?.saved) {
          setRankedDone(true);
          setRankedRun(rec);
          setRankedRank(saved.rank);
        } else if (already) setRankedDone(true);
        setPhase((p) =>
          p.k === 'results' && p.result.rec === rec
            ? {
                k: 'results',
                result: {
                  ...p.result,
                  saved,
                  ...(saved?.saved
                    ? { rank: saved.rank, boardSize: saved.boardSize }
                    : {}),
                },
              }
            : p
        );
      });
    },
    [
      attempts,
      nextRanked,
      online,
      pack.boardSize,
      pack.me.name,
      pack.me.prefix,
      pool,
      rankedRank,
      rankedRun,
      ranking,
    ]
  );

  // The race's luck: your ranked race's is fixed by the day and you (the server replays it, and a
  // restart draws the same); practice draws fresh luck every race (this session's, plus the race).
  const [sessionLuck] = useState(() => Math.random().toString(36).slice(2));
  const luck = useMemo(() => {
    if (LUCK) return LUCK;
    if (nextRanked && online) return rankedLuck(SEED, pack.me.prefix);
    return `practice:${sessionLuck}:${raceKey}`;
  }, [raceKey, nextRanked, online, SEED, pack.me.prefix, sessionLuck]);

  // The live race object for the current attempt.
  const race = useMemo(
    () => createRace(track, placed, undefined, startLane, luck),
    [track, placed, startLane, luck]
  );
  useEffect(() => {
    // Dev hook for tools/play.mjs (a scripted player that reads car positions like eyes would).
    if (params.get('debug') === '1') Object.assign(window, { __slip: race });
  }, [race]);

  // Quick looks from the URL.
  const [frozen, setFrozen] = useState(false);
  const quickLook = (): void => {
    if (VIEW === 'results' || VIEW === 'practice' || VIEW === 'champions') {
      const r = runRace(track, placed, autopilot(day), undefined, 1, luck);
      finish(r);
      if (VIEW === 'champions')
        window.setTimeout(() => setPhase({ k: 'champions' }), 80);
      return;
    }
    if (AT || MOMENT) {
      const tick = MOMENT ? findMoment(day, placed, MOMENT, luck) : Number(AT);
      const drive = autopilot(day);
      while (race.tick < tick && race.me.finishTick < 0)
        step(race, drive(race));
      setFrozen(true);
      setPhase({ k: 'race' });
    }
  };
  useEffect(() => {
    const id = window.setTimeout(() => quickLook(), 0);
    return () => window.clearTimeout(id);
    // Once, on load.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const begin = useCallback((): void => {
    unlock();
    setOverlay(null);
    // Only a ranked race needs the server's clock (its real-time check).
    if (online && nextRanked) startRace();
    setPhase({ k: 'count', n: 1 });
  }, [online, nextRanked]);

  // The start lights: red, yellow, then green and go.
  useEffect(() => {
    if (phase.k !== 'count') return;
    sfx.beep(false);
    const id = window.setTimeout(() => {
      if (phase.n < LAMPS.length - 1) setPhase({ k: 'count', n: phase.n + 1 });
      else {
        sfx.beep(true);
        setGo(true);
        setPhase({ k: 'race' });
      }
    }, LIGHT_MS);
    return () => window.clearTimeout(id);
  }, [phase]);
  useEffect(() => {
    if (!go) return;
    const id = window.setTimeout(() => setGo(false), 800);
    return () => window.clearTimeout(id);
  }, [go]);

  const again = useCallback((): void => {
    setRaceKey((n) => n + 1);
    setOverlay(null);
    setPhase({ k: 'grid' });
  }, []);

  // Enter starts from the grid. (On the results, the focused Practice button takes Enter or Space.)
  useEffect(() => {
    if (overlay) return;
    if (phase.k !== 'grid' && phase.k !== 'results') return;
    const kd = (e: KeyboardEvent): void => {
      if (e.repeat) return;
      if (phase.k === 'grid' && e.key === 'Enter') {
        e.preventDefault();
        begin();
      }
    };
    window.addEventListener('keydown', kd);
    return () => window.removeEventListener('keydown', kd);
  }, [phase.k, overlay, begin]);

  const preStart = (k: InputKey): void => {
    setStartLane((l) =>
      Math.max(0, Math.min(LANES - 1, l + (k === 'L' ? -1 : 1)))
    );
    sfx.swipe();
  };

  const started = phase.k === 'race' || phase.k === 'results';
  const live = phase.k !== 'champions';
  const champField = useMemo(() => placeField(topRuns(pool, 5)), [pool]);

  // The board as this client knows it (the local glimpse; on Reddit until the server answers).
  const localBoard = useMemo((): BoardView => {
    const rows = ranking.slice(0, 25).map((r, i) => ({
      rank: i + 1,
      name: r.name,
      timeMs: r.timeMs,
      me: isMine(r),
      avatar: avatarUrl(r.name),
    }));
    const me = ranking.findIndex((r) => isMine(r));
    return {
      seed: SEED,
      size: ranking.length,
      top: rows,
      around: [],
      myRank: me >= 0 ? me + 1 : null,
    };
  }, [ranking, SEED]);

  const hintCfg = useMemo(
    (): HintCfg => ({
      on: phase.k === 'race' && !AUTO && !frozen,
      platform,
      seen: new Set(hints[platform]),
      onDone: hintDone,
      shown: hintsShown,
    }),
    [phase.k, frozen, platform, hints, hintDone, hintsShown]
  );

  // Tyre marks: how many accepted runs laid rubber today (none: no line).
  const rubberRuns = dayWearRuns();
  const gridNote = pack.closed
    ? 'This day is over and its board is final. This one is practice.'
    : !loggedIn
      ? 'Log in to race for the board. This one is practice.'
      : !nextRanked
        ? rankedRun
          ? `Your race today is in: #${rankedRank ?? '?'} · ${formatTime(rankedRun.timeMs)}. This one is practice.`
          : 'Your race today is in. This one is practice.'
        : realInField === 0
          ? "No one has raced today yet: you're up against bots. One race counts."
          : `${realInField} of ${field.length} cars are redditors from earlier today. One race counts.`;

  return (
    <div className="app" data-phase={phase.k}>
      {live ? (
        <Stage
          key={`live-${raceKey}-${startLane}`}
          scene={scene}
          env={env}
          place={place}
          aids={aids}
          ghosts={ghosts}
          ghostsOn
          rankOf={rankOf}
          hints={hintCfg}
          onPreStart={preStart}
          mode={{
            k: 'live',
            // While the results are up, keep showing the race just run (the next one is already matched).
            race: phase.k === 'results' ? phase.result.race : race,
            started,
            frozen,
            finishScreen: phase.k === 'results' && overlay === null,
            garage: overlay === 'customize',
            driver: AUTO ? autopilot(day) : null,
            onFinish: phase.k === 'race' ? finish : () => {},
          }}
        />
      ) : (
        <Stage
          key="champions"
          scene={scene}
          env={env}
          place={place}
          aids={aids}
          ghosts={[]}
          ghostsOn={false}
          rankOf={rankOf}
          hints={{ ...hintCfg, on: false }}
          mode={{ k: 'champions', field: champField, onDone: () => {} }}
        />
      )}

      {/* Out of the way while a panel (leaderboard, your car) is open. */}
      <div
        className="toolbar"
        hidden={overlay === 'board' || overlay === 'customize'}
      >
        {(phase.k === 'grid' || phase.k === 'results') && (
          <button
            type="button"
            className="icon-btn"
            aria-label="How to play"
            onClick={() => setOverlay((o) => (o === 'how' ? null : 'how'))}
          >
            <HelpIcon />
          </button>
        )}
        <button
          type="button"
          className="icon-btn"
          aria-label={sound ? 'Sound off' : 'Sound on'}
          onClick={() => {
            setMuted(sound);
            setSound(!sound);
          }}
        >
          <SoundIcon on={sound} />
        </button>
      </div>

      {phase.k === 'grid' && overlay === null && (
        <div className="grid-bar">
          <p className="day-tags">
            {dayTags({
              scene: place,
              time: env === 'dusk' ? 'sunset' : 'day',
              difficulty: DIFFICULTY_OVERRIDE ?? dayInfo.difficulty,
            }).map((t) =>
              t.level ? (
                <span
                  key={t.value}
                  className="day-tag day-level"
                  data-level={t.level}
                >
                  {t.value}
                </span>
              ) : (
                <span key={t.value} className="day-tag">
                  <span className="day-key">{t.label}</span> {t.value}
                </span>
              )
            )}
          </p>
          <p className="grid-note">
            <span
              className="badge"
              data-kind={nextRanked ? 'ranked' : 'practice'}
            >
              {nextRanked ? "Today's race" : 'Practice'}
            </span>
            {gridNote}
          </p>
          {rubberRuns > 0 && (
            <p className="grid-note grid-rubber">
              Rubber down from {rubberRuns} redditor
              {rubberRuns === 1 ? '' : 's'} today: their lines are on the road.
            </p>
          )}
          <div className="grid-row">
            <div className="lane-pick" aria-label="Start lane">
              <button
                type="button"
                className="icon-btn"
                aria-label="Start one lane left"
                disabled={startLane === 0}
                onClick={() => preStart('L')}
              >
                ‹
              </button>
              <span>
                <small>Lane</small>
                <b>{startLane + 1}</b>
                <span className="hud-of">/{LANES}</span>
              </span>
              <button
                type="button"
                className="icon-btn"
                aria-label="Start one lane right"
                disabled={startLane === LANES - 1}
                onClick={() => preStart('R')}
              >
                ›
              </button>
            </div>
            <button
              type="button"
              className="btn-race"
              onClick={(e) => {
                if (inSmallPost() && openBigWindow(e.nativeEvent)) return;
                begin();
              }}
            >
              <span>Start</span>
            </button>
          </div>
        </div>
      )}

      {(phase.k === 'count' || go) && (
        <div className="lights" data-go={go ? 1 : 0} aria-live="assertive">
          <div className="lights-row">
            {LAMPS.map((c, i) => (
              <i
                key={c}
                data-c={c}
                data-on={
                  (phase.k === 'count' ? i === phase.n - 1 : i === 2) ? 1 : 0
                }
              />
            ))}
          </div>
          {go && <b className="go">Go!</b>}
        </div>
      )}

      {phase.k === 'results' && overlay === null && (
        <Finish
          result={phase.result}
          online={online}
          loggedIn={loggedIn}
          saving={saving}
          nextRanked={nextRanked}
          carDay={pack.me.carDay}
          onAgain={again}
          onBoard={() => setOverlay('board')}
          onCustomize={() => setOverlay('customize')}
          intro={introDone !== phase.result.rec}
          onIntro={() => setIntroDone(phase.result.rec)}
        />
      )}

      {overlay === 'how' && (
        <HowToCard platform={platform} onClose={() => setOverlay(null)} />
      )}
      {overlay === 'board' && (
        <Leaderboard
          online={online}
          localToday={localBoard}
          onClose={() => setOverlay(null)}
        />
      )}
      {overlay === 'customize' && (
        <CustomizeCar
          online={online}
          onClose={closeOverlay}
          onSaved={carSaved}
        />
      )}

      <div
        className={`toast${menuToast.on ? ' show' : ''}`}
        data-kind="good"
        role="status"
      >
        {menuToast.text}
      </div>

      {phase.k === 'champions' && (
        <div className="champ-head">
          <b>Race of Champions</b>
          <span>Today's 5 fastest runs, together</span>
          <button type="button" className="btn-ghost" onClick={again}>
            Back
          </button>
        </div>
      )}
    </div>
  );
};
