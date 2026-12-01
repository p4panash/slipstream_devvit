// The finish screen: over the race, which keeps going behind it. One hero (your race place, your
// time, your rank today), one highlight, a row into the leaderboard, your car's day in a line, and
// the actions: Practice (or Race again while your ranked race is still open) and Customize car.
import { useEffect, useRef, useState } from 'react';
import type { SubmitResult } from '../shared/api';
import type { Recording } from '../shared/recording';
import { formatGap, formatTime } from '../shared/recording';
import type { Race } from '../shared/sim';
import { displayName } from '../shared/story';
import type { CarDayTally } from '../shared/verify';
import { Avatar, ChevronIcon, PaintIcon, Plate } from './ui';
import { isMine } from './visuals';

export type Result = {
  race: Race;
  rec: Recording;
  /** Your ranked race of the day (on the board), or practice. */
  ranked: boolean;
  /** Your place in this race, of how many. */
  place: number;
  of: number;
  story: string[];
  /** Ranked: this run's rank today and the board's size (the server's, once it answers). */
  rank: number;
  boardSize: number;
  /** The day's fastest run, if it isn't this one. */
  leader: Recording | null;
  /** The server's answer (null while sending, and in the local glimpse). */
  saved: SubmitResult | null;
  /** Practice: your ranked race today, to compare with. */
  rankedRun: Recording | null;
  /** The day's top 3 (for the leaderboard row). */
  top3: Recording[];
};

const ord = (k: number): string =>
  k % 100 >= 11 && k % 100 <= 13
    ? 'th'
    : (['th', 'st', 'nd', 'rd'][k % 10] ?? 'th');

export const Finish = ({
  result,
  online,
  loggedIn,
  saving,
  /** True when the next race is ranked (your ranked race didn't get saved). */
  nextRanked,
  carDay,
  onAgain,
  onBoard,
  onCustomize,
  intro,
  onIntro,
}: {
  result: Result;
  online: boolean;
  loggedIn: boolean;
  saving: boolean;
  nextRanked: boolean;
  carDay: CarDayTally | null;
  onAgain: () => void;
  onBoard: () => void;
  onCustomize: () => void;
  /** The entrance (the FINISH band, the panel rising) plays once per race, not on coming back. */
  intro: boolean;
  onIntro: () => void;
}) => {
  const { rec, ranked, place, of, story, rank, boardSize, leader, saved } =
    result;
  const go = useRef<HTMLButtonElement>(null);
  // Decided when the screen opens: back from the leaderboard, the panel is simply there.
  const [playIntro] = useState(intro);
  useEffect(() => {
    if (playIntro) onIntro();
    // Once, when the screen opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    go.current?.focus({ preventScroll: true });
  }, []);

  const sub = ranked
    ? boardSize <= 1
      ? 'First race of the day: the time to beat'
      : rank === 1
        ? `Fastest of ${boardSize} today!`
        : `#${rank} of ${boardSize} today${leader ? ` · ${formatGap(rec.timeMs - leader.timeMs)} to #1` : ''}`
    : result.rankedRun
      ? rec.timeMs <= result.rankedRun.timeMs
        ? `${formatGap(result.rankedRun.timeMs - rec.timeMs).replace('+', '')} faster than your race today`
        : `${formatGap(rec.timeMs - result.rankedRun.timeMs)} to your race today`
      : loggedIn
        ? 'Practice: not on the board'
        : 'Log in to race for the board';

  const note = !ranked
    ? result.rankedRun && rec.timeMs < result.rankedRun.timeMs
      ? 'Only your first race of the day counts. Bring that pace tomorrow.'
      : 'Practice races stay off the board and out of other drivers’ grids.'
    : !online
      ? 'Local glimpse: nothing is saved. On Reddit, this race goes on the board and into the next drivers’ grids.'
      : saving || saved === null
        ? 'Saving your race…'
        : saved.saved
          ? 'On the board. Your car now races in the next drivers’ grids: it can tow them, or hold them up.'
          : (saved.reason ?? 'Your race was not saved.');

  const highlight = story[0];
  const top3 = result.top3;
  const myRank = ranked ? rank : null;

  return (
    <>
      {playIntro && (
        <div className="finish-flag" aria-hidden="true">
          <span>Finish</span>
        </div>
      )}
      <section
        className="finish"
        data-intro={playIntro ? 1 : 0}
        aria-label="Race result"
      >
        <div className="fin-hero">
          <div className="fin-place">
            {!ranked && <span className="badge">Practice</span>}
            <Plate text={`P${place}`} place={place} />
            <small>
              {place}
              {ord(place)} of {of}
            </small>
          </div>
          <div className="fin-time">
            <b>{formatTime(rec.timeMs)}</b>
            <span>{sub}</span>
          </div>
        </div>

        {highlight && <p className="fin-highlight">{highlight}</p>}

        <button type="button" className="standing" onClick={onBoard}>
          <span className="avatars" aria-hidden="true">
            {top3.map((r) => (
              <Avatar key={r.id} name={r.name} me={isMine(r)} />
            ))}
          </span>
          <span className="standing-t">
            {myRank
              ? `You're #${myRank} today`
              : top3[0]
                ? `#1 ${isMine(top3[0]) ? 'You' : displayName(top3[0].name, top3[0].house)}`
                : 'Leaderboard'}
          </span>
          <ChevronIcon />
        </button>

        {(carDay || rec.traps.length > 0) && (
          <p className="fin-carday">
            {carDay && carDay.raced > 0 && (
              <>
                <b>Your car</b> {carDay.raced} race
                {carDay.raced === 1 ? '' : 's'} · {carDay.won} won · towed
                others {(carDay.towedMs / 1000).toFixed(1)} s.{' '}
              </>
            )}
            {ranked && rec.traps.length > 0 && (
              <>
                You left {rec.traps.length} trap
                {rec.traps.length === 1 ? '' : 's'} for later drivers.
              </>
            )}
          </p>
        )}

        <div className="fin-actions">
          <button
            ref={go}
            type="button"
            className="btn-race"
            disabled={saving}
            onClick={onAgain}
          >
            <span>
              {saving ? 'Saving…' : nextRanked ? 'Race again' : 'Practice'}
            </span>
          </button>
          {loggedIn && (
            <button type="button" className="btn-ghost" onClick={onCustomize}>
              <PaintIcon />
              <span>Customize car</span>
            </button>
          )}
        </div>
        <p className="fin-note">{note}</p>
      </section>
    </>
  );
};
