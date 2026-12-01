import { useCallback, useEffect, useMemo, useState } from 'react';
import { makeDriver } from '../shared/driver';
import { LANES, LAPS, S_PER_M } from '../shared/physics';
import type { DayPack, SubmitResult } from '../shared/api';
import type { CarDayTally } from '../shared/verify';
import type { Day } from '../shared/pool';
import { asGhost, expertSkill, placeField, topRuns } from '../shared/pool';
import type { InputKey, Placed, Recording } from '../shared/recording';
import { formatGap, formatTime } from '../shared/recording';
import type { Driver, Race } from '../shared/sim';
import {
  createRace,
  finishPlace,
  rivalTimeMs,
  runRace,
  step,
  toRecording,
} from '../shared/sim';
import { displayName, raceStory } from '../shared/story';
import { corners, makeTrack, nextCorner } from '../shared/track';
import type { Scene } from './frame';
import { lineup } from '../shared/lineup';
import { sendRun, startRace } from './net';
import { isMuted, setMuted, sfx, unlock } from './sound';
import { Stage } from './Stage';
import { colourFor, isMine } from './visuals';

const params = new URLSearchParams(window.location.search);
const VIEW = params.get('view');
const AUTO = params.get('drive') === 'bot';
const AT = params.get('at');
const MOMENT = params.get('moment');

type Result = {
  race: Race;
  rec: Recording;
  place: number;
  standings: { rec: Recording | null; ms: number; me: boolean }[];
  story: string[];
  dayBest: Recording | null;
  /** The server's answer once the run is saved (null while sending, or in the local glimpse). */
  saved: SubmitResult | null;
  /** This run's rank by time on today's board, the rows shown, and the board's size. */
  rank: number;
  board: { rec: Recording; rank: number }[];
  boardSize: number;
};

type Phase =
  | { k: 'grid' }
  | { k: 'count'; n: number }
  | { k: 'race' }
  | { k: 'results'; result: Result }
  | { k: 'champions' };

const autopilot = (day: Day): Driver =>
  makeDriver(day.track, expertSkill(day.track, 'quick'), 'you-autopilot');

/** For quick looks: the first tick of the autopilot race where a moment happens. */
const findMoment = (
  day: Day,
  field: Placed[],
  moment: string,
  spent: readonly string[]
): number => {
  const r = createRace(day.track, field, undefined, 1, spent);
  const drive = autopilot(day);
  let since = -1;
  while (r.me.finishTick < 0 && r.tick < 60 * 120) {
    step(r, drive(r));
    const lp = r.me.s % day.track.lapLen;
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
                ? r.me.trap &&
                  r.log.some((e) => e.k === 'crate' && r.tick - e.t === 40)
                : false;
    since = ok ? (since < 0 ? r.tick : since) : -1;
    const hold =
      moment === 'block' ? 20 : moment === 'trap' || moment === 'carry' ? 0 : 8;
    if (ok && r.tick - since >= hold) return r.tick;
  }
  return 600;
};

export const App = ({ pack, online }: { pack: DayPack; online: boolean }) => {
  const SEED = pack.seed;
  const [theme, setTheme] = useState<string>(params.get('theme') ?? 'light');
  const [ghostsOn, setGhostsOn] = useState(params.get('ghosts') !== 'off');
  const [sound, setSound] = useState(!isMuted());
  // Your runs: your best from earlier today (from the server), then this session's.
  const [mine, setMine] = useState<Recording[]>(() =>
    pack.me.best ? [pack.me.best] : []
  );
  // Attempts today, across sessions: your next run's id is prefix + (attempts + 1).
  const [attempts, setAttempts] = useState(pack.me.attempts);
  const [phase, setPhase] = useState<Phase>({ k: 'grid' });
  const [startLane, setStartLane] = useState(1);
  const [raceKey, setRaceKey] = useState(0);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  // The day: real runs from the server, bots to fill the field. Nothing is simulated.
  const day = useMemo(
    (): Day => ({
      track: makeTrack(pack.seed),
      house: pack.house,
      pool: pack.runs,
      bots: [],
      spent: pack.spent,
    }),
    [pack]
  );
  const track = day.track;
  const scene = useMemo((): Scene => ({ track }), [track]);

  const pool = useMemo(() => [...day.pool, ...mine], [day, mine]);
  // Traps spent today: by the day's drivers, then by your own earlier attempts.
  const spent = useMemo(
    () => [...day.spent, ...mine.flatMap((r) => r.hits)],
    [day, mine]
  );
  // 3 runs near your pace and 2 strangers drawn at random from today's board, bots to fill; the
  // ghosts are today's top 3 real runs (never bots, and none at all until someone has raced).
  const { field, ghosts: ghostRecs } = useMemo(
    () => lineup(day.pool, day.house, mine, `${SEED}:${attempts}`),
    [day, mine, attempts, SEED]
  );
  // The field lines up on a grid around your start lane; the top-3 ghosts start on your spot.
  const placed = useMemo(
    () => placeField(field, startLane),
    [field, startLane]
  );
  const ghosts = useMemo(
    () => ghostRecs.map((r) => asGhost(r, startLane)),
    [ghostRecs, startLane]
  );
  const realInField = field.filter((r) => !r.house).length;
  // Today's board: every run ranked by time.
  const rankOf = useMemo(
    () => new Map(topRuns(pool, pool.length).map((r, i) => [r.id, i + 1])),
    [pool]
  );

  const finish = useCallback(
    (r: Race): void => {
      const rec = toRecording(
        r,
        `${pack.me.prefix}${attempts + 1}`,
        pack.me.name ?? 'you',
        false
      );
      const all = [
        // Times in this race: a rival held up in traffic finishes later than its recording.
        ...r.field.map((p, i) => ({
          rec: p.rec,
          ms: rivalTimeMs(r, i),
          me: false,
        })),
        { rec: null, ms: rec.timeMs, me: true },
      ].sort((a, b) => a.ms - b.ms);
      const ranked = topRuns([...pool, rec], pool.length + 1);
      const best = ranked[0] ?? null;
      const rank = ranked.indexOf(rec) + 1;
      const result: Result = {
        race: r,
        rec,
        place: finishPlace(r),
        standings: all,
        story: raceStory(r),
        dayBest: best,
        saved: null,
        rank,
        board: ranked
          .map((x, i) => ({ rec: x, rank: i + 1 }))
          .filter((x) => x.rank <= 3 || Math.abs(x.rank - rank) <= 2),
        boardSize: ranked.length,
      };
      setMine((m) => [...m, rec]);
      setAttempts((n) => n + 1);
      setPhase({ k: 'results', result });
      // Save the run: your car joins the next drivers' fields (if it's your best), and your traps
      // and the traps you hit count for everyone after you.
      if (online && !VIEW)
        void sendRun(rec).then((saved) => {
          if (!saved) return;
          setPhase((p) =>
            p.k === 'results' && p.result.rec === rec
              ? {
                  k: 'results',
                  result: {
                    ...p.result,
                    saved,
                    // The server's board is the whole day (the client may hold a sample).
                    ...(saved.saved
                      ? { rank: saved.rank, boardSize: saved.boardSize }
                      : {}),
                  },
                }
              : p
          );
        });
    },
    [attempts, online, pack.me.name, pack.me.prefix, pool]
  );

  // The live race object for the current attempt.
  const race = useMemo(() => {
    void raceKey;
    return createRace(track, placed, undefined, startLane, spent);
  }, [track, placed, startLane, raceKey, spent]);
  useEffect(() => {
    // Dev hook for tools/play.mjs (a scripted player that reads car positions like eyes would).
    if (params.get('debug') === '1') Object.assign(window, { __slip: race });
  }, [race]);

  // Quick looks from the URL.
  const [frozen, setFrozen] = useState(false);
  const quickLook = (): void => {
    if (VIEW === 'results' || VIEW === 'champions') {
      const r = runRace(track, placed, autopilot(day), undefined, 1, spent);
      finish(r);
      if (VIEW === 'champions')
        window.setTimeout(() => setPhase({ k: 'champions' }), 80);
      return;
    }
    if (AT || MOMENT) {
      const tick = MOMENT ? findMoment(day, placed, MOMENT, spent) : Number(AT);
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

  const begin = (): void => {
    unlock();
    if (online) startRace();
    setPhase({ k: 'count', n: 3 });
  };
  useEffect(() => {
    if (phase.k !== 'count') return;
    sfx.beep(phase.n === 0);
    const id = window.setTimeout(
      () =>
        setPhase(
          phase.n === 0 ? { k: 'race' } : { k: 'count', n: phase.n - 1 }
        ),
      phase.n === 0 ? 350 : 650
    );
    return () => window.clearTimeout(id);
  }, [phase]);

  // Enter starts the race from the start card.
  useEffect(() => {
    if (phase.k !== 'grid') return;
    const kd = (e: KeyboardEvent): void => {
      if (e.key !== 'Enter' || e.repeat) return;
      e.preventDefault();
      unlock();
      if (online) startRace();
      setPhase({ k: 'count', n: 3 });
    };
    window.addEventListener('keydown', kd);
    return () => window.removeEventListener('keydown', kd);
  }, [phase.k, online]);

  const preStart = (k: InputKey): void => {
    setStartLane((l) =>
      Math.max(0, Math.min(LANES - 1, l + (k === 'L' ? -1 : 1)))
    );
    sfx.swipe();
  };

  const again = (): void => {
    setRaceKey((n) => n + 1);
    setPhase({ k: 'grid' });
  };

  const started = phase.k === 'race' || phase.k === 'results';
  const live = phase.k !== 'champions';
  const champField = useMemo(() => placeField(topRuns(pool, 5)), [pool]);
  const hasRuns = pool.length > 0;

  return (
    <div className="app" data-phase={phase.k}>
      {live ? (
        <Stage
          key={`live-${raceKey}-${startLane}`}
          scene={scene}
          theme={theme}
          ghosts={ghosts}
          ghostsOn={ghostsOn}
          rankOf={rankOf}
          onPreStart={preStart}
          mode={{
            k: 'live',
            // While the results are up, keep showing the race just run (the next one is already matched).
            race: phase.k === 'results' ? phase.result.race : race,
            started,
            frozen,
            driver: AUTO ? autopilot(day) : null,
            onFinish: phase.k === 'race' ? finish : () => {},
          }}
        />
      ) : (
        <Stage
          key="champions"
          scene={scene}
          theme={theme}
          ghosts={[]}
          ghostsOn={false}
          rankOf={rankOf}
          mode={{ k: 'champions', field: champField, onDone: () => {} }}
        />
      )}

      <div className="toolbar">
        {live && ghosts.length > 0 && (
          <button
            type="button"
            className="chip"
            data-on={ghostsOn ? 1 : 0}
            onClick={() => setGhostsOn((g) => !g)}
            aria-pressed={ghostsOn}
          >
            Top 3 {ghostsOn ? 'on' : 'off'}
          </button>
        )}
        <button
          type="button"
          className="chip icon"
          aria-label={sound ? 'Sound off' : 'Sound on'}
          onClick={() => {
            setMuted(sound);
            setSound(!sound);
          }}
        >
          {sound ? '♪' : '×'}
        </button>
        <button
          type="button"
          className="chip icon"
          aria-label="Switch colours"
          onClick={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))}
        >
          ◐
        </button>
      </div>

      {phase.k === 'grid' && (
        <div className="card start">
          <h1>Slipstream</h1>
          <p className="lede">
            Today · {LAPS} laps ·{' '}
            {[...new Set(corners(track).map((c) => c.name))].join(', ')}
          </p>
          <p>
            {realInField === 0 ? (
              <>
                No one has raced today yet: the grid is <b>bots</b>. Your run
                becomes a <b>solid car</b> in the next drivers' races.
              </>
            ) : (
              <>
                {realInField} of the {field.length} cars on the grid drove
                earlier today
                {realInField < field.length ? ', bots fill the rest' : ''}.{' '}
                <b>They're solid</b>: they hold you up, and you can ride their
                slipstream.
              </>
            )}
            {ghosts.length > 0 &&
              ` The see-through ghost${ghosts.length === 1 ? ' is' : 's are'} today's top ${ghosts.length === 1 ? 'run' : ghosts.length}, starting with you.`}
          </p>
          {pack.me.yesterday && (
            <p className="carday-line">
              <b>Yesterday</b> #{pack.me.yesterday.rank} of{' '}
              {pack.me.yesterday.boardSize} ·{' '}
              {formatTime(pack.me.yesterday.bestMs)}.{' '}
              {tallyText(pack.me.yesterday.carDay, 'Your car')}
            </p>
          )}
          {pack.me.carDay && (
            <p className="carday-line">
              <b>Today so far</b> {tallyText(pack.me.carDay, 'Your car')}
            </p>
          )}
          <p className="how">
            <span>Swipe ← → to change lane, slide on for more</span>
            <span>Hold to brake to your lane's number</span>
            <span>
              Drive through a gold crate for a trap, swipe ↓ to drop it
            </span>
            <span>
              Keys: ← → lane (Shift: across) · Space brake · Enter trap
            </span>
          </p>
          <div className="row center">
            <button type="button" className="go" onClick={begin}>
              Start
            </button>
            <span className="small">
              Swipe (or ← →) to pick your start lane: {startLane + 1} of {LANES}{' '}
              · Enter to start
            </span>
          </div>
        </div>
      )}
      {phase.k === 'count' && (
        <div className="count">{phase.n === 0 ? 'Go' : phase.n}</div>
      )}
      {phase.k === 'results' && (
        <Results
          result={phase.result}
          onAgain={again}
          onChampions={() => setPhase({ k: 'champions' })}
          poolSize={day.pool.length}
          online={online}
          carDay={pack.me.carDay}
        />
      )}
      {phase.k === 'champions' && (
        <div className="champ-head">
          <b>Race of Champions</b>
          <span>Today's 5 fastest runs, together</span>
          <button type="button" className="chip" onClick={again}>
            Race again
          </button>
        </div>
      )}
      {phase.k === 'champions' && !hasRuns && (
        <div className="card">No runs yet today.</div>
      )}
    </div>
  );
};

const Results = ({
  result,
  onAgain,
  onChampions,
  poolSize,
  online,
  carDay,
}: {
  result: Result;
  onAgain: () => void;
  onChampions: () => void;
  poolSize: number;
  online: boolean;
  carDay: CarDayTally | null;
}) => {
  const {
    rec,
    place,
    standings,
    story,
    dayBest,
    saved,
    rank,
    board,
    boardSize,
  } = result;
  const n = standings.length;
  const best = dayBest && dayBest.id !== rec.id ? dayBest : null;
  const ord = (k: number): string => ['st', 'nd', 'rd'][k - 1] ?? 'th';
  return (
    <div className="card results">
      <div className="res-head">
        <div className="place">
          <small>#</small>
          {rank}
          <small> of {boardSize} today</small>
        </div>
        <div className="res-time">
          <b>{formatTime(rec.timeMs)}</b>
          <span>
            {best && isMine(best)
              ? `${formatGap(rec.timeMs - best.timeMs)} to your best today`
              : best
                ? `${formatGap(rec.timeMs - best.timeMs)} to #1 (${displayName(best.name, best.house)})`
                : poolSize === 0
                  ? 'First run of the day: yours is the time to beat'
                  : 'Fastest run of the day!'}
          </span>
          <span>
            Race: {place}
            {ord(place)} of {n}
          </span>
        </div>
      </div>
      {story.length > 0 && (
        <ul className="story">
          {story.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ul>
      )}
      <ol className="day-board">
        {board.map((b, i) => (
          <li
            key={b.rec.id}
            data-me={b.rec === rec ? 1 : 0}
            data-gap={i > 0 && b.rank - (board[i - 1]?.rank ?? 0) > 1 ? 1 : 0}
          >
            <span className="rk">#{b.rank}</span>
            <i
              style={{
                background: isMine(b.rec)
                  ? 'var(--c-me)'
                  : colourFor(b.rec.name),
              }}
            />
            <span className="nm">
              {b.rec === rec
                ? 'You'
                : isMine(b.rec)
                  ? 'You (earlier)'
                  : displayName(b.rec.name, b.rec.house)}
            </span>
            <time>{formatTime(b.rec.timeMs)}</time>
          </li>
        ))}
      </ol>
      <div className="carday">
        <b>Your car's day</b>
        {carDay && <span>So far: {tallyText(carDay, 'Your car')}</span>}
        {!online ? (
          <span>
            Local glimpse: nothing is saved. On Reddit, your run joins the next
            drivers' fields at your pace.
          </span>
        ) : saved === null ? (
          <span>Saving your run…</span>
        ) : !saved.saved ? (
          <span>{saved.reason ?? 'Your run was not saved.'}</span>
        ) : saved.improved ? (
          <span>
            Saved. Your car joins the next drivers' fields at your pace: it can
            tow them, or hold them up. Check back later today, or tomorrow, for
            how it did.
          </span>
        ) : (
          <span>
            Saved. Your best run today stays your car in other drivers' fields.
          </span>
        )}
        {rec.traps.length > 0 && (
          <span className="traps-line">
            You dropped {rec.traps.length} trap
            {rec.traps.length === 1 ? '' : 's'}: lying in wait for the drivers
            after you.
          </span>
        )}
      </div>
      <div className="row">
        <button type="button" className="go" onClick={onAgain}>
          Race again
        </button>
        <button type="button" className="ghost-btn" onClick={onChampions}>
          Race of Champions
        </button>
      </div>
      <small className="inputs">
        {rec.inputs.filter((i) => i.k !== 'b').length} inputs
      </small>
    </div>
  );
};

/** "Your car raced 7 times: won 2, podium 5, towed others for 4.1 s … It beat u/a. Its traps spun u/c." */
const tallyText = (t: CarDayTally | null, who: string): string => {
  if (!t || t.raced === 0) return `${who} hasn't been in anyone's race yet.`;
  const parts = [
    `${who} raced ${t.raced} time${t.raced === 1 ? '' : 's'}: won ${t.won}, podium ${t.podiums}, towed others for ${(t.towedMs / 1000).toFixed(1)} s and held them up for ${(t.heldMs / 1000).toFixed(1)} s.`,
  ];
  if (t.beat.length)
    parts.push(
      `It beat ${t.beat.map((n) => displayName(n, false)).join(', ')}.`
    );
  if (t.trapped.length)
    parts.push(
      `Its traps spun ${t.trapped.map((n) => displayName(n, false)).join(', ')}.`
    );
  return parts.join(' ');
};
