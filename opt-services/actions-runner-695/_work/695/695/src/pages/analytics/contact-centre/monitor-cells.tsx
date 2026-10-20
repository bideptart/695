import { Link } from 'react-router-dom';
import { Ic } from '@/components/mcm/icons';
import { mmss } from '../kit/format';
import { Pill, Timer } from '../kit/ui';
import { personPath } from './monitor-links';
import { DIR_TEXT, STATE_TEXT, STATE_TONE, isQueueLive, type LiveDir, type LiveRow, type Party, type PersonRef } from './monitor-model';

/* The cells the Monitoring tables share. */

/** A person's name, leading to their page under Analytics › People when the people list knows them. */
export const PersonName = ({ person, name, ext, sub }: { person: PersonRef | null; name?: string; ext?: string; sub?: string }) => {
  const label = person?.name || name || (ext ? `Ext ${ext}` : 'Unknown person');
  const second = sub ?? (ext && (person?.name || name) ? `Ext ${ext}` : '');
  return (
    <span className="mon-who">
      {person?.uuid ? (
        <Link className="mon-plink" to={personPath(person.uuid)} onClick={(e) => e.stopPropagation()} title={`Open ${label}'s reports`}>
          {label}
        </Link>
      ) : (
        <b>{label}</b>
      )}
      {second ? <small>{second}</small> : null}
    </span>
  );
};

export const CallerCell = ({ p }: { p: Party }) => (
  <span className="mon-who">
    <b>{p.name || (p.number ? 'Unknown contact' : 'Number not sent')}</b>
    {p.number ? <small className="mon-mono">{p.number}</small> : null}
  </span>
);

export const DirCell = ({ dir }: { dir: LiveDir }) => (
  <span className="mon-dir">
    <Ic n={dir === 'out' ? 'arrow-out' : dir === 'internal' ? 'merge' : 'arrow-in'} size={13} />
    {DIR_TEXT[dir]}
  </span>
);

export const RouteCell = ({ route }: { route: string[] }) =>
  route.length ? (
    <span className="mon-route" title={route.join(' › ')}>
      {route.map((s, i) => (
        <span key={`${s}-${i}`}>
          {i ? <i aria-hidden="true"> › </i> : null}
          {s}
        </span>
      ))}
    </span>
  ) : (
    <span className="ab-muted" title="The switch has not named a step for this call yet">
      Not named yet
    </span>
  );

export const RecFlag = () => (
  <span className="mon-rec" title="This call is being recorded">
    <i aria-hidden="true" />
    REC
  </span>
);

export const StateCell = ({ r }: { r: LiveRow }) => (
  <span className="mon-state">
    <Pill tone={STATE_TONE[r.state]} dot>
      {STATE_TEXT[r.state]}
    </Pill>
    {r.rec ? <RecFlag /> : null}
  </span>
);

export const DurationCell = ({ r, lateAfter }: { r: LiveRow; lateAfter?: number | null }) => {
  if (!r.clock)
    return (
      <span className="ab-muted" title="The call board has not sent a start time for this call yet">
        Not sent
      </span>
    );
  const late = r.state === 'waiting' && lateAfter != null && (Date.now() - r.clock) / 1000 > lateAfter;
  return (
    <span className={late ? 'mon-late' : undefined}>
      <Timer since={r.clock} />
    </span>
  );
};

export const WaitCell = ({ r }: { r: LiveRow }) => {
  const w = r.wait;
  if (w.kind === 'live') return <Timer since={w.since} />;
  if (w.kind === 'done')
    return (
      <span className="ab-tnum" title="From the call's start to the answer, any menu before the queue included">
        {mmss(w.seconds)}
      </span>
    );
  return <span className="ab-muted">{isQueueLive(r.call) ? 'Not sent' : 'No queue'}</span>;
};
