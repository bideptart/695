import { useState } from 'react';
import type { QRow, Triple } from './qp-utils';
import { bandOf, belowGoal, clock, plural } from './qp-utils';
import { emptyFigure } from '@/lib/empty-figure';

/* The call log for the range has not answered yet. */
const LOADING = 'Loading';

/**
 * QUEUES TABLE (sheet 2): full width, last on the page. Sort chips re-order
 * rows client-side. Columns are fixed tracks sized for the narrowest content
 * box the page supports, so a row never scrolls sideways.
 */

type Sort = 'worst' | 'busiest' | 'abandoned';

const SORT_TEXT: Record<Sort, string> = {
  worst: 'worst service level',
  busiest: 'busiest',
  abandoned: 'most abandoned',
};

const VISIBLE = 8;

export const sortRows = (rows: QRow[], sort: Sort) => {
  const list = [...rows];
  if (sort === 'worst') {
    list.sort((a, b) => {
      if (a.sla === null && b.sla === null) return (b.offered ?? 0) - (a.offered ?? 0);
      if (a.sla === null) return 1;
      if (b.sla === null) return -1;
      return a.sla - b.sla;
    });
  } else if (sort === 'busiest') {
    list.sort((a, b) => (b.offered ?? 0) - (a.offered ?? 0) || a.name.localeCompare(b.name));
  } else {
    list.sort((a, b) => (b.abandoned ?? 0) - (a.abandoned ?? 0) || a.name.localeCompare(b.name));
  }
  return list;
};

const QueuesTable = ({
  rows,
  triple,
  hasTraffic,
  onOpen,
  onReports,
}: {
  rows: QRow[];
  triple: Triple | null;
  hasTraffic: boolean;
  onOpen: (uuid: string) => void;
  onReports: () => void;
}) => {
  const [sort, setSort] = useState<Sort>('worst');
  const sorted = sortRows(rows, sort);
  const visible = sorted.slice(0, VISIBLE);
  const more = sorted.length - visible.length;

  return (
    <section className="qp-card qp-table-card" aria-label="Queues">
      <div className="qp-table-head">
        <div>
          <h3>Queues</h3>
          <p>Sorted by {SORT_TEXT[sort]}</p>
        </div>
        <div className="qp-sorts" role="tablist" aria-label="Sort queues">
          {(['worst', 'busiest', 'abandoned'] as Sort[]).map((key) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={sort === key}
              className={sort === key ? 'is-on' : ''}
              onClick={() => setSort(key)}
            >
              {key === 'worst' ? 'Worst service level' : key === 'busiest' ? 'Busiest' : 'Most abandoned'}
            </button>
          ))}
        </div>
      </div>

      {rows.length ? (
        <div className="qp-table" role="table" aria-label="Queues">
          <div className="qp-tr is-head" role="row">
            <span role="columnheader">Queue</span>
            <span role="columnheader" className="num" title="Calls that reached the queue">
              Offered
            </span>
            <span role="columnheader" className="num" title="Calls an agent came on the line for">
              Answered
            </span>
            <span role="columnheader" className="num" title="Callers who hung up before an answer">
              Abandoned
            </span>
            <span role="columnheader" className="num" title="Average wait before an answer">
              Avg wait
            </span>
            <span role="columnheader" title="Share of calls answered within the queue's target seconds">
              Service level
            </span>
          </div>
          {visible.map((r) => {
            const tone = bandOf(r.sla);
            const abandonHigh = r.offered && r.abandoned !== null ? r.abandoned / r.offered > 0.15 : false;
            return (
              <button
                key={r.uuid}
                type="button"
                className="qp-tr"
                role="row"
                onClick={() => onOpen(r.uuid)}
                title={`Open ${r.name}`}
              >
                <span className="qp-tname" role="cell">
                  <i
                    className={`sl-${tone}`}
                    aria-label={r.sla === null ? 'not measured' : belowGoal(r.sla, r.goalPct) ? 'below goal' : 'on goal'}
                  />
                  <span className="main">
                    <span className="n">{r.name}</span>
                    <span className="d">{plural(r.members, 'member', 'members')}</span>
                  </span>
                </span>
                <span className="qp-mono num strong" role="cell">
                  {r.offered === null ? LOADING : r.offered.toLocaleString()}
                </span>
                <span className="qp-mono num" role="cell">
                  {r.answered === null ? LOADING : r.answered.toLocaleString()}
                </span>
                <span className={`qp-mono num${abandonHigh ? ' is-bad' : ''}`} role="cell">
                  {r.abandoned === null ? LOADING : r.abandoned.toLocaleString()}
                </span>
                <span className="qp-mono num" role="cell">
                  {r.offered === null ? LOADING : clock(r.avgWait, !r.answered)}
                </span>
                <span className="qp-slcell" role="cell">
                  <span className="track">
                    <span className={`fill sl-${tone}`} style={{ width: `${r.sla ?? 0}%` }} />
                  </span>
                  <span className={`qp-mono v sl-${tone}`}>{r.sla === null ? (r.offered === null ? LOADING : emptyFigure('rate', !r.offered)) : `${Math.round(r.sla)}%`}</span>
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <p className="qp-muted qp-table-empty">No call queues to list yet.</p>
      )}

      <div className="qp-table-foot">
        {more > 0 ? (
          <button type="button" className="qp-link" onClick={onReports}>
            See all queues ({plural(more, 'more', 'more')})
          </button>
        ) : (
          <span />
        )}
        <span className="qp-mono totals">
          {triple && hasTraffic
            ? `${triple.offered.toLocaleString()} offered · ${triple.answered.toLocaleString()} answered · ${triple.abandoned.toLocaleString()} abandoned`
            : triple
              ? '0 offered · 0 answered · 0 abandoned'
              : LOADING}
        </span>
      </div>
    </section>
  );
};

export default QueuesTable;
