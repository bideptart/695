import type { QRow, Triple } from './qp-utils';
import { plural } from './qp-utils';
import InfoTip from '@/pages/performance/info-tip';

/**
 * BREAKDOWN (sheet 2): the outcome mix donut and offered-by-queue bars. Both
 * read the same offered / answered / abandoned triple as the KPI band and the
 * table footer, so the three can never disagree.
 */

const C = 2 * Math.PI * 52; // 326.7

export const OutcomeMix = ({
  triple,
  rangeWord,
  hasTraffic,
}: {
  triple: Triple | null;
  rangeWord: string;
  hasTraffic: boolean;
}) => {
  const offered = triple?.offered ?? 0;
  const parts = [
    { key: 'answered', label: 'Answered', value: triple?.answered ?? 0, hint: 'An agent came on the line.' },
    { key: 'abandoned', label: 'Abandoned', value: triple?.abandoned ?? 0, hint: 'The caller hung up before anyone answered.' },
    {
      key: 'senton',
      label: 'Other outcomes',
      value: triple?.sentOn ?? 0,
      hint: 'Offered but neither answered nor abandoned: voicemail, a callback, or still running.',
    },
  ];
  /* One stroked circle per segment, with a 2px gap between neighbours. */
  let offset = 0;
  const segments = hasTraffic
    ? parts
        .filter((p) => p.value > 0)
        .map((p) => {
          const length = (p.value / offered) * C;
          const seg = { ...p, dash: Math.max(0, length - 2), offset };
          offset += length;
          return seg;
        })
    : [];
  const answeredShare = hasTraffic && offered ? Math.round(((triple?.answered ?? 0) / offered) * 100) : null;

  return (
    <section className="qp-card qp-mix" aria-label="Outcome mix">
      <div className="qp-card-head">
        <div>
          <h3>Outcome mix</h3>
          <p>Every queue call {rangeWord}, by how it ended</p>
        </div>
      </div>
      <div className="qp-mix-body">
        <InfoTip tip={answeredShare === null ? 'No queue calls in this range yet.' : `${answeredShare}% of the calls offered to a queue were answered.`}>
        <div className="qp-donut">
          <svg viewBox="0 0 132 132" width="132" height="132" aria-hidden="true">
            <g transform="rotate(-90 66 66)">
              <circle cx="66" cy="66" r="52" className="track" />
              {segments.map((s) => (
                <circle
                  key={s.key}
                  cx="66"
                  cy="66"
                  r="52"
                  className={`seg ${s.key}`}
                  strokeDasharray={`${s.dash} ${C - s.dash}`}
                  strokeDashoffset={-s.offset}
                />
              ))}
            </g>
          </svg>
          <div className="qp-donut-center">
            <b className="qp-mono">{answeredShare === null ? '—' : `${answeredShare}%`}</b>
            <span>Answered</span>
          </div>
        </div>
        </InfoTip>
        <ul className="qp-mix-legend">
          {parts.map((p) => (
            <InfoTip key={p.key} tip={p.hint}>
            <li>
              <i className={p.key} aria-hidden="true" />
              <span className="l">{p.label}</span>
              <b className="qp-mono">{hasTraffic ? p.value.toLocaleString() : '—'}</b>
              <span className="qp-mono p">{hasTraffic && offered ? `${Math.round((p.value / offered) * 100)}%` : '—'}</span>
            </li>
            </InfoTip>
          ))}
        </ul>
      </div>
    </section>
  );
};

export const OfferedByQueue = ({
  rows,
  totalQueues,
  offeredTotal,
  hasTraffic,
  onOpen,
}: {
  rows: QRow[];
  totalQueues: number;
  offeredTotal: number;
  hasTraffic: boolean;
  onOpen: (uuid: string) => void;
}) => {
  const busiest = Math.max(1, ...rows.map((r) => r.offered ?? 0));
  const shown = rows.length;
  const scope =
    shown === totalQueues
      ? `All ${plural(totalQueues, 'queue', 'queues')}`
      : `${shown} of ${plural(totalQueues, 'queue', 'queues')}`;

  return (
    <section className="qp-card qp-offered" aria-label="Offered by queue">
      <div className="qp-card-head">
        <div>
          <h3>Offered by queue</h3>
          <p>
            {scope} · {hasTraffic ? `share of ${offeredTotal.toLocaleString()} offered` : 'no calls offered yet'}
          </p>
        </div>
      </div>
      {rows.length ? (
        <ul className="qp-offered-list">
          {rows.map((r) => {
            const offered = r.offered ?? 0;
            const answered = Math.min(r.answered ?? 0, offered);
            const abandoned = Math.min(r.abandoned ?? 0, Math.max(0, offered - answered));
            return (
              <li key={r.uuid}>
                <button type="button" onClick={() => onOpen(r.uuid)} aria-label={`Open ${r.name}`}>
                  <span className="top">
                    <span className="n">{r.name}</span>
                    <b className="qp-mono">{r.offered === null ? '—' : offered.toLocaleString()}</b>
                    <span className="qp-mono s">
                      {hasTraffic && offeredTotal ? `${Math.round((offered / offeredTotal) * 100)}%` : '—'}
                    </span>
                  </span>
                  <span
                    className="bar"
                    aria-label={`${answered} answered, ${abandoned} abandoned of ${offered} offered`}
                  >
                    <i className="answered" style={{ width: `${(answered / busiest) * 100}%` }} />
                    <i className="abandoned" style={{ width: `${(abandoned / busiest) * 100}%` }} />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="qp-muted">No queues to show.</p>
      )}
      <div className="qp-offered-foot">
        <span>
          <i className="answered" /> Answered
        </span>
        <span>
          <i className="abandoned" /> Abandoned
        </span>
        <span>
          <i className="rest" /> Rest of the busiest queue&apos;s volume
        </span>
      </div>
    </section>
  );
};
