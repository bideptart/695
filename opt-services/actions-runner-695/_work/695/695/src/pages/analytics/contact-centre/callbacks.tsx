import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { callQueueCallbacksList, callQueueList } from '@/services/api';
import { useUser } from '@/hooks/use-user';
import { queueKeyOf } from '@/lib/queue-service-target';
import { useAnalyticsAccess } from '../access';
import { EmptyState, Kpis, PageHead, Panel, Pill } from '../kit/ui';

/* Callers who asked to be called back and are keeping their place in a queue.
   They are not on a channel, so only the queue service's open list knows them. */

const STATUS: Record<string, { text: string; tone: string }> = {
  pending: { text: 'Waiting', tone: 'warn' },
  dialing: { text: 'Calling back', tone: 'good' },
  answered: { text: 'Answered', tone: 'good' },
};

const clock = (secs: number) => {
  const s = Math.max(0, Math.round(secs));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m}:${String(s % 60).padStart(2, '0')}`;
};

const when = (epochSecs: number) =>
  epochSecs ? new Date(epochSecs * 1000).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : '—';

const parseMembers = (members: any): any[] => {
  try {
    const parsed = typeof members === 'string' ? JSON.parse(members || '[]') : members;
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};

const CcCallbacksPage = () => {
  const { reach } = useAnalyticsAccess();
  const { user } = useUser();
  const me = user?.user_info;

  const { data: queueRows = [] } = useQuery({
    queryKey: ['performanceQueueList'],
    queryFn: () => callQueueList({ page: 1, limit: 200, filters: [], search: '' }),
    select: (res: any) => (res?.data?.data?.result?.rows || []) as any[],
    refetchInterval: 10000,
  });

  const { data, isPending, isError } = useQuery({
    queryKey: ['analyticsQueueCallbacks'],
    queryFn: () => callQueueCallbacksList({}),
    select: (res: any) => (res?.data?.data?.result?.rows || []) as any[],
    refetchInterval: 10000,
  });

  const queueName = useMemo(() => {
    const map: Record<string, string> = {};
    queueRows.forEach((q: any) => (map[queueKeyOf(q) as string] = q.name));
    return map;
  }, [queueRows]);

  /* An agent sees the requests of the queues they belong to. */
  const rows = useMemo(() => {
    const all = data || [];
    if (reach !== 'self') return all;
    const mine = new Set(
      queueRows
        .filter((q: any) =>
          parseMembers(q.members).some(
            (m: any) =>
              (me?.uuid && (m?.user_uuid === me.uuid || m?.uuid === me.uuid)) ||
              (me?.extension && String(m?.extension) === String(me.extension)),
          ),
        )
        .map((q: any) => queueKeyOf(q)),
    );
    return all.filter((r: any) => mine.has(r.queue_uuid));
  }, [data, queueRows, reach, me?.uuid, me?.extension]);

  const waiting = rows.filter((r: any) => r.status === 'pending').length;
  const calling = rows.filter((r: any) => r.status === 'dialing').length;
  const oldest = rows.reduce(
    (min: number, r: any) => (r.requested_at && (!min || r.requested_at < min) ? r.requested_at : min),
    0,
  );
  const longestHold = rows.reduce((max: number, r: any) => Math.max(max, Number(r.holding_for) || 0), 0);

  return (
    <div className="ab-page">
      <PageHead
        title="Callbacks"
        sub="Callers who asked to be called back and are keeping their place in a queue"
        live="Live · updates every 10 seconds"
      />
      <Kpis
        items={[
          { label: 'Open requests', value: String(rows.length), sub: 'waiting or being called back' },
          { label: 'Waiting', value: String(waiting), tone: waiting ? 'warn' : '', sub: 'not yet called' },
          {
            label: 'Calling back now',
            value: String(calling),
            tone: calling ? 'good' : '',
            sub: calling ? 'the queue is dialling them' : 'nobody being dialled',
          },
          {
            label: 'Oldest request',
            value: oldest ? when(oldest) : '—',
            sub: oldest ? `holding for ${clock(longestHold)}` : 'nothing open',
          },
        ]}
      />
      <Panel title="Open requests" flush>
        {isPending ? (
          <div className="ab-empty-note">Loading…</div>
        ) : isError ? (
          <EmptyState title="Could not load callback requests">Try again in a moment.</EmptyState>
        ) : rows.length === 0 ? (
          <EmptyState title="No open callback requests">
            When a caller chooses to be called back instead of holding, the request appears here.
          </EmptyState>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="ab-table">
              <thead>
                <tr>
                  <th>Queue</th>
                  <th>Caller</th>
                  <th>Requested</th>
                  <th className="n">Holding for</th>
                  <th className="n">Attempts</th>
                  <th>Status</th>
                  <th>Expires</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r: any) => {
                  const st = STATUS[r.status] || { text: String(r.status || '—'), tone: 'mute' };
                  return (
                    <tr key={r.id ?? `${r.queue_uuid}-${r.number}-${r.requested_at}`}>
                      <td>{r.queue_name || queueName[r.queue_uuid] || 'Queue'}</td>
                      <td>
                        {r.caller_name ? <b>{r.caller_name}</b> : null}
                        <div className="ab-small ab-muted">{r.number || '—'}</div>
                      </td>
                      <td>{when(r.requested_at)}</td>
                      <td className="n">{r.holding_for != null ? clock(Number(r.holding_for)) : '—'}</td>
                      <td className="n">
                        {r.attempts ?? 0}
                        {r.max_attempts ? ` of ${r.max_attempts}` : ''}
                      </td>
                      <td>
                        <Pill tone={st.tone} dot>
                          {st.text}
                        </Pill>
                      </td>
                      <td>{when(r.expires_at)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
};

export default CcCallbacksPage;
