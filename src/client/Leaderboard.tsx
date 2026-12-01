// The day's board: Today and Yesterday. From the server on Reddit; the local glimpse shows the
// runs it has (today only).
import { useEffect, useState } from 'react';
import type { BoardRow, BoardView } from '../shared/api';
import { formatTime } from '../shared/recording';
import { displayName } from '../shared/story';
import { fetchBoard } from './net';
import { Panel, Plate } from './ui';
import { colourFor } from './visuals';

type Which = 'today' | 'yesterday';
const WHICH: readonly Which[] = ['today', 'yesterday'];
type Loaded = { which: Which; view: BoardView | null };

const Row = ({ r }: { r: BoardRow }) => (
  <li data-me={r.me ? 1 : 0}>
    <span className="lb-rank">
      {r.rank <= 3 ? <Plate text={String(r.rank)} place={r.rank} /> : r.rank}
    </span>
    <i style={{ background: r.me ? 'var(--me)' : colourFor(r.name) }} />
    <span className="lb-name">{r.me ? 'You' : displayName(r.name, false)}</span>
    <time>{formatTime(r.timeMs)}</time>
  </li>
);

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
    void fetchBoard(which).then((view) => {
      if (live) setLoaded({ which, view });
    });
    return () => {
      live = false;
    };
  }, [which, online]);

  const view: BoardView | null | 'loading' = !online
    ? which === 'today'
      ? localToday
      : null
    : loaded?.which === which
      ? loaded.view
      : which === 'today'
        ? localToday
        : 'loading';

  return (
    <Panel title="Leaderboard" kind="board" onClose={onClose}>
      <div className="tabs" role="tablist">
        {WHICH.map((w) => (
          <button
            key={w}
            type="button"
            role="tab"
            aria-selected={which === w}
            className="tab"
            onClick={() => setWhich(w)}
          >
            {w === 'today' ? 'Today' : 'Yesterday'}
          </button>
        ))}
      </div>
      {view === 'loading' ? (
        <p className="lb-empty">Loading…</p>
      ) : !view || view.size === 0 ? (
        <p className="lb-empty">
          {which === 'today'
            ? 'No one has raced today yet.'
            : 'No races yesterday.'}
        </p>
      ) : (
        <>
          <p className="lb-size">
            {view.size} redditor{view.size === 1 ? '' : 's'} raced
            {view.myRank ? ` · you're #${view.myRank}` : ''}
          </p>
          <ol className="lb">
            {view.top.map((r) => (
              <Row key={`t${r.rank}`} r={r} />
            ))}
            {view.around.length > 0 && (
              <li className="lb-gap" aria-hidden="true" />
            )}
            {view.around.map((r) => (
              <Row key={`a${r.rank}`} r={r} />
            ))}
          </ol>
        </>
      )}
    </Panel>
  );
};
