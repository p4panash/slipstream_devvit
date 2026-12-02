// The leaderboard: Today (the day's times), This week (points from each day's top 10) and the Hall
// of fame (trophies from each day's top 3). From the server on Reddit; the local glimpse has
// today's runs only.
import { useEffect, useState } from 'react';
import type {
  BoardRow,
  BoardView,
  StandingRow,
  StandingsView,
} from '../shared/api';
import { formatTime } from '../shared/recording';
import { displayName } from '../shared/story';
import { fetchBoard, fetchStandings } from './net';
import { Avatar, Panel, Plate } from './ui';

type Which = 'today' | 'week' | 'fame';
const TABS: readonly { id: Which; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'week', label: 'This week' },
  { id: 'fame', label: 'Hall of fame' },
];

type Loaded =
  | { which: 'today'; view: BoardView | null }
  | { which: 'week' | 'fame'; view: StandingsView | null };

const Rank = ({ rank }: { rank: number }) => (
  <span className="lb-rank">
    {rank <= 3 ? <Plate text={String(rank)} place={rank} /> : rank}
  </span>
);

const Who = ({
  r,
}: {
  r: { name: string; avatar: string | null; me: boolean };
}) => (
  <>
    <Avatar name={r.name} url={r.avatar} me={r.me && !r.avatar} />
    <span className="lb-name">{r.me ? 'You' : displayName(r.name, false)}</span>
  </>
);

const DayRow = ({ r }: { r: BoardRow }) => (
  <li data-me={r.me ? 1 : 0}>
    <Rank rank={r.rank} />
    <Who r={r} />
    <time>{formatTime(r.timeMs)}</time>
  </li>
);

const WeekRow = ({ r }: { r: StandingRow }) => (
  <li data-me={r.me ? 1 : 0}>
    <Rank rank={r.rank} />
    <Who r={r} />
    <span className="lb-points">
      {r.points}
      <small> pts</small>
      {r.live > 0 && <span className="lb-live">+{r.live} today</span>}
    </span>
  </li>
);

const MEDALS: readonly ('gold' | 'silver' | 'bronze')[] = [
  'gold',
  'silver',
  'bronze',
];

const FameRow = ({ r }: { r: StandingRow }) => (
  <li data-me={r.me ? 1 : 0}>
    <Rank rank={r.rank} />
    <Who r={r} />
    <span className="lb-medals">
      {MEDALS.map((m) => (
        <span
          key={m}
          className="lb-medal"
          data-tier={m}
          data-none={r[m] === 0 ? 1 : 0}
          aria-label={`${r[m]} ${m}`}
        >
          {r[m]}
        </span>
      ))}
    </span>
  </li>
);

const EMPTY: Record<Which, string> = {
  today: 'No one has raced today yet.',
  week: 'No points yet this week: the top 10 of each day score.',
  fame: 'No trophies yet: the top 3 of each finished day get one.',
};

const NOTE: Record<Which, string | null> = {
  today: null,
  week: 'Each day’s top 10 score 25, 18, 15, 12, 10, 8, 6, 4, 2, 1. Today’s points are provisional until the day ends.',
  fame: 'Gold, silver and bronze for each finished day’s top 3.',
};

export const Leaderboard = ({
  online,
  localToday,
  onClose,
}: {
  online: boolean;
  /** The board as this client knows it (the local glimpse, or before the server answers). */
  localToday: BoardView;
  onClose: () => void;
}) => {
  const [which, setWhich] = useState<Which>('today');
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  useEffect(() => {
    if (!online) return;
    let live = true;
    if (which === 'today')
      void fetchBoard('today').then((view) => {
        if (live) setLoaded({ which, view });
      });
    else
      void fetchStandings(which).then((view) => {
        if (live) setLoaded({ which, view });
      });
    return () => {
      live = false;
    };
  }, [which, online]);

  const current: Loaded | 'loading' | null = !online
    ? which === 'today'
      ? { which, view: localToday }
      : null
    : loaded?.which === which
      ? loaded
      : which === 'today'
        ? { which, view: localToday }
        : 'loading';

  const body = (() => {
    if (current === 'loading') return <p className="lb-empty">Loading…</p>;
    if (!current)
      return (
        <p className="lb-empty">
          On Reddit, this board fills up as redditors race.
        </p>
      );
    if (!current.view || current.view.size === 0)
      return <p className="lb-empty">{EMPTY[which]}</p>;
    const v = current.view;
    const size =
      current.which === 'today'
        ? `${v.size} redditor${v.size === 1 ? '' : 's'} raced`
        : current.which === 'week'
          ? `${v.size} redditor${v.size === 1 ? '' : 's'} scored this week`
          : `${v.size} redditor${v.size === 1 ? '' : 's'} with trophies`;
    const rows =
      current.which === 'today'
        ? [
            ...current.view.top.map((r) => <DayRow key={`t${r.rank}`} r={r} />),
            current.view.around.length > 0 && (
              <li key="gap" className="lb-gap" aria-hidden="true" />
            ),
            ...current.view.around.map((r) => (
              <DayRow key={`a${r.rank}`} r={r} />
            )),
          ]
        : [
            ...current.view.top.map((r) =>
              current.which === 'week' ? (
                <WeekRow key={`t${r.rank}`} r={r} />
              ) : (
                <FameRow key={`t${r.rank}`} r={r} />
              )
            ),
            current.view.around.length > 0 && (
              <li key="gap" className="lb-gap" aria-hidden="true" />
            ),
            ...current.view.around.map((r) =>
              current.which === 'week' ? (
                <WeekRow key={`a${r.rank}`} r={r} />
              ) : (
                <FameRow key={`a${r.rank}`} r={r} />
              )
            ),
          ];
    return (
      <>
        <p className="lb-size">
          {size}
          {v.myRank ? ` · you're #${v.myRank}` : ''}
        </p>
        <ol className="lb">{rows}</ol>
        {NOTE[which] && <p className="lb-note">{NOTE[which]}</p>}
      </>
    );
  })();

  return (
    <Panel title="Leaderboard" kind="board" onClose={onClose}>
      <div className="tabs" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={which === t.id}
            className="tab"
            onClick={() => setWhich(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      {body}
    </Panel>
  );
};
