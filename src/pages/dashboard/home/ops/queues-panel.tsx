import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import Timer from '@/components/timer';
import { Ic } from '@/components/mcm/icons';
import {
  getMonitoringMemberValue,
  isMonitoringCallForMember,
} from '@/pages/monitoring/live-call-helpers';
import { RANGE_WORD } from './range';
import type { Range } from './range';

/**
 * Queues, one card each: the name, the service level as a bar, and the live
 * line underneath — waiting, longest wait, and how many of the queue's people
 * are free.
 *
 * Waiting, longest and available are right-now readings. Service level and
 * abandoned cover the range in the page header, and the caption says so, so a
 * live number and a thirty-day number are never read as the same thing.
 */

const RANGE_LABEL: Record<Range, string> = {
  today: 'Today',
  '7d': 'Last 7 days',
  '30d': 'Last 30 days',
};

const slTone = (sla: number | null) =>
  sla === null ? 'none' : sla >= 90 ? 'ok' : sla >= 75 ? 'warn' : 'bad';

const VISIBLE = 4;

const QueuesPanel = ({
  range,
  queues,
  queueRows,
  usersOnlineStatus,
  activeCalls,
  serviceGoalText,
  serviceGoalPercent,
}: {
  range: Range;
  queues: any[];
  queueRows: any[];
  usersOnlineStatus: any[];
  activeCalls: any[];
  serviceGoalText: string;
  serviceGoalPercent: number | null;
}) => {
  const navigate = useNavigate();

  const onlineExtensions = useMemo(
    () =>
      new Set(
        (usersOnlineStatus || [])
          .filter((user: any) => user?.online)
          .map((user: any) => String(user?.userId ?? '')),
      ),
    [usersOnlineStatus],
  );

  const rows = useMemo(
    () =>
      queueRows.map((row: any) => {
        const queue = queues.find((item: any) => item.uuid === row.uuid) || row;
        const extensions = (queue.members || [])
          .map((member: any) => String(getMonitoringMemberValue(member) ?? ''))
          .filter(Boolean);
        const online = extensions.filter((ext: string) => onlineExtensions.has(ext));
        const busy = online.filter((ext: string) =>
          activeCalls.some((call: any) => isMonitoringCallForMember(call, ext)),
        ).length;
        const staffing = Number(queue.membersCount ?? extensions.length) || 0;
        return {
          ...row,
          staffing,
          available: Math.max(0, Math.min(staffing, online.length - busy)),
          sla: typeof row.sla === 'number' ? row.sla : null,
        };
      }),
    [queueRows, queues, onlineExtensions, activeCalls],
  );

  const withSla = rows.filter((row: any) => row.sla !== null);
  const headerSla = withSla.length
    ? withSla.reduce((sum: number, row: any) => sum + row.sla, 0) / withSla.length
    : null;
  const goal = serviceGoalPercent ?? 80;
  /* Totals across every queue for the summary row: callers waiting now, and
     people free out of everyone staffed. */
  const totalWaiting = rows.reduce((sum: number, row: any) => sum + (Number(row.waiting) || 0), 0);
  const totalFree = rows.reduce((sum: number, row: any) => sum + row.available, 0);
  const totalStaff = rows.reduce((sum: number, row: any) => sum + row.staffing, 0);

  return (
    <section className="ops-card ops-queues-panel h3-rise" aria-label="Queues">
      <div className="ops-card-head">
        <div>
          <h3 className="ops-qhead ops-with-icon">
            <span className="ops-card-icon" aria-hidden="true">
              <Ic n="list" size={15} />
            </span>
            Queues
            {rows.length ? <span className="ops-qcount">{rows.length}</span> : null}
            <span className="ops-qscope">{RANGE_LABEL[range]}</span>
          </h3>
          <p>
            Waiting and staff are live · service level covers{' '}
            {range === 'today' ? 'today' : `the last ${RANGE_WORD[range]}`}
          </p>
        </div>
      </div>

      {/* Summary across all queues, then the goal and a way to the detail. */}
      <div className="ops-qsum">
        <div className={`ops-qsum-item${totalWaiting ? ' is-warn' : ''}`}>
          <span className="v ops-mono">{totalWaiting}</span>
          <span className="l">waiting</span>
        </div>
        <div
          className={`ops-qsum-item ${headerSla === null ? '' : headerSla >= goal ? 'is-ok' : 'is-warn'}`}
        >
          <span className="v ops-mono">
            {headerSla === null ? '—' : `${Math.round(headerSla)}%`}
          </span>
          <span className="l">service level</span>
        </div>
        <div className="ops-qsum-item">
          <span className="v ops-mono">
            {totalFree}
            <small>/{totalStaff}</small>
          </span>
          <span className="l">free on queue</span>
        </div>
      </div>
      <div className="ops-qmeta">
        <span>Goal {serviceGoalText}</span>
        <button type="button" className="ops-link" onClick={() => navigate('/performance')}>
          Performance
          <Ic n="chev" size={12} />
        </button>
      </div>

      {rows.length ? (
        <>
          <ul className="ops-qcards">
            {rows.slice(0, VISIBLE).map((row: any) => {
              const tone = slTone(row.sla);
              return (
                <li key={row.uuid} className={`ops-qcard sl-${tone}`}>
                  <div className="ops-qcard-top">
                    <span className="ops-qcard-name">
                      <i className={`sl-${tone}`} aria-hidden="true" />
                      <span title={row.name}>{row.name}</span>
                    </span>
                    <span className={`ops-qcard-sla sl-${tone}`}>
                      {row.sla === null ? 'No calls' : `${Math.round(row.sla)}% SLA`}
                    </span>
                  </div>
                  <span className="ops-qcard-bar" aria-hidden="true">
                    <span className={`fill sl-${tone}`} style={{ width: `${row.sla ?? 0}%` }} />
                  </span>
                  <div className="ops-qcard-foot">
                    <span className={Number(row.waiting) ? 'is-warn' : ''}>
                      <Ic n="users" size={12} />
                      <b className="ops-mono">{row.waiting}</b>
                      <em>waiting</em>
                    </span>
                    <span>
                      <Ic n="clock" size={12} />
                      <b className="ops-mono">
                        {row.longestWaitTimestamp ? (
                          <Timer startTime={row.longestWaitTimestamp} />
                        ) : (
                          '—'
                        )}
                      </b>
                      <em>longest</em>
                    </span>
                    <span>
                      <Ic n="headset" size={12} />
                      <b className="ops-mono">
                        {row.available}/{row.staffing}
                      </b>
                      <em>on queue</em>
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
          {rows.length > VISIBLE ? (
            <button
              type="button"
              className="ops-link ops-qfoot"
              onClick={() => navigate('/performance')}
            >
              {rows.length - VISIBLE} more {rows.length - VISIBLE === 1 ? 'queue' : 'queues'} on
              Performance
            </button>
          ) : null}
        </>
      ) : (
        <div className="ops-qempty">
          <span className="ops-qempty-icon" aria-hidden="true">
            <Ic n="users" size={20} />
          </span>
          <p className="t">No call queues yet</p>
          <p className="d">
            Waiting callers, service level and agent availability show up here once you create a
            queue.
          </p>
          <button
            type="button"
            className="ops-btn is-primary"
            onClick={() => navigate('/admin-settings/phone/queues')}
          >
            Create a queue
          </button>
        </div>
      )}
    </section>
  );
};

export default QueuesPanel;
