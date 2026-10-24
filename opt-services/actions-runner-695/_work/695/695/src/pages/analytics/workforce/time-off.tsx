import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Ic } from '@/components/mcm/icons';
import { browserTimeZone } from '@/hooks/use-agent-day';
import { useAgentDuty } from '@/hooks/use-agent-duty';
import { useDecideTimeOff, useTimeOff } from '@/hooks/use-workforce';
import { daysBetween } from '@/lib/workforce';
import { covers, timeOffFigures, type TimeOffRowLike } from '@/lib/workforce-analytics';
import { StackBars } from '../kit/charts';
import { useExportRows } from '../kit/head-actions';
import { EmptyState, Kpis, PageHead, Panel, Pill, Who } from '../kit/ui';
import { useAnalyticsAccess } from '../access';
import { useWfClock, useWfCodes, useWfNames } from './data';
import { Note, dayText, WfTag } from './parts';

/* Workforce › Planning › Time off (agents: My time off). time_off_request,
   read from POST /workforce/timeoff/list. Approve and Decline are the same
   call the time-off screen makes (useDecideTimeOff), offered to the same
   people (duty.others); an approval writes whole-day time-off blocks into the
   schedule. 695 has no balances or limits, so none are shown. */

const errorText = (error: any, fallback: string) => error?.response?.data?.error?.message || error?.response?.data?.message || error?.message || fallback;
const STATUS_TONE: Record<string, string> = { approved: 'good', pending: 'warn', declined: 'crit' };
const ago = (iso: string | null | undefined, nowMs: number) => {
  const t = Date.parse(String(iso || ''));
  if (!Number.isFinite(t)) return '';
  const d = Math.floor((nowMs - t) / 86400000);
  return d <= 0 ? 'Today' : d === 1 ? 'Yesterday' : `${d} days ago`;
};

const TimeOffPage = () => {
  const { isAgent } = useAnalyticsAccess();
  const clock = useWfClock();
  const codes = useWfCodes();
  const nameOf = useWfNames();
  const { canManageOthers, myUuid } = useAgentDuty();
  const list = useTimeOff({});
  const decide = useDecideTimeOff();
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const rows = useMemo(() => ((list.data?.rows || []) as TimeOffRowLike[]).filter((r) => !isAgent || !myUuid || r.user_uuid === myUuid), [list.data, isAgent, myUuid]);
  const f = useMemo(() => timeOffFigures(rows, clock.today, clock.nowMs), [rows, clock.today, clock.nowMs]);
  const sorted = useMemo(
    () => [...rows].sort((a, b) => (a.status === 'pending' ? 0 : 1) - (b.status === 'pending' ? 0 : 1) || b.date_from.localeCompare(a.date_from)),
    [rows],
  );
  const canDecide = !isAgent && canManageOthers;

  /* The time-off screen's own decision handler, unchanged. */
  const judge = async (id: string, decision: 'approved' | 'declined') => {
    setError('');
    try {
      const reply = await decide.mutateAsync({ id, decision, timezone: browserTimeZone() });
      setNotice(decision === 'approved' ? `Approved: ${reply?.days ?? 0} day${reply?.days === 1 ? '' : 's'} written to the schedule.` : 'Declined.');
    } catch (e: any) {
      setError(errorText(e, 'Could not decide.'));
    }
  };

  useExportRows(
    isAgent ? 'my-time-off' : 'time-off',
    ['Person', 'Code', 'From', 'To', 'Days', 'Note', 'Asked', 'Status', 'Decided by', 'Decided at', 'Decision note'],
    list.isPending
      ? null
      : sorted.map((r) => [nameOf(r.user_uuid), codes.nameOf(r.code), r.date_from, r.date_to, daysBetween(r.date_from, r.date_to), r.note || '', r.created_at || '', r.status, r.decided_by ? nameOf(String(r.decided_by)) : '', r.decided_at || '', r.decision_note || '']),
  );

  const next = rows.filter((r) => r.status === 'approved' && r.date_to >= clock.today).sort((a, b) => a.date_from.localeCompare(b.date_from))[0];

  return (
    <div className="ab-page">
      <PageHead
        tag={<WfTag />}
        title={isAgent ? 'My time off' : 'Time off'}
        sub={
          isAgent
            ? 'Your requests and what was decided.'
            : 'Every time-off request, who is off, and who decided. An approval writes whole-day time-off blocks into the schedule, so adherence expects the person off.'
        }
        actions={
          <Link className={`ab-btn${isAgent ? ' pri' : ''}`} to="/analytics/workforce/manage?tab=time-off">
            <Ic n={isAgent ? 'plus' : 'sliders'} size={13} />
            {isAgent ? 'Request time off' : 'Ask on someone’s behalf'}
          </Link>
        }
      />
      <Kpis
        items={
          isAgent
            ? [
                { label: 'Waiting', icon: 'clock', value: String(f.pending), sub: 'requests not decided yet' },
                { label: 'Next time off', icon: 'sun', value: next ? dayText(next.date_from > clock.today ? next.date_from : clock.today, clock.today) : 'None booked', sub: next ? `${codes.nameOf(next.code)} · ${daysBetween(next.date_from, next.date_to)} ${daysBetween(next.date_from, next.date_to) === 1 ? 'day' : 'days'}` : ' ' },
                { label: 'Approved ahead', icon: 'cal', value: `${f.approvedAheadDays} ${f.approvedAheadDays === 1 ? 'day' : 'days'}`, sub: 'next 14 days' },
                { label: 'Declined', icon: 'x', value: String(rows.filter((r) => r.status === 'declined').length), sub: 'with the reason given' },
              ]
            : [
                {
                  label: 'Waiting for a decision',
                  icon: 'clock',
                  value: String(f.pending),
                  sub: f.pending ? `oldest ${f.oldestWaitingDays === null ? 'waiting' : f.oldestWaitingDays === 0 ? 'asked today' : `${f.oldestWaitingDays} days`}` : 'nothing waiting',
                  tone: f.pending > 3 ? 'warn' : '',
                },
                { label: 'Off today', icon: 'sun', value: String(f.offToday.length), sub: f.offToday.length ? f.offToday.map((r) => nameOf(r.user_uuid)).slice(0, 3).join(', ') : 'nobody' },
                { label: 'Approved ahead', icon: 'cal', value: `${f.approvedAheadDays} ${f.approvedAheadDays === 1 ? 'day' : 'days'}`, sub: 'next 14 days, already in the schedule' },
                { label: 'Decided, last 30 days', icon: 'check', value: String(f.decided30.approved + f.decided30.declined), sub: `${f.decided30.approved} approved · ${f.decided30.declined} declined` },
              ]
        }
      />
      {isAgent ? null : (
        <Panel title="People off per day, next two weeks">
          <StackBars data={f.perDay.map((d) => ({ label: dayText(d.date), approved: d.approved, waiting: d.waiting }))} keys={[{ key: 'approved', label: 'Approved' }, { key: 'waiting', label: 'Waiting' }]} height={180} format={(v) => (Number.isInteger(v) ? String(v) : v.toFixed(1))} />
          <Note>Calendar days, weekends included, as the server counts them. There is no limit on how many may be off.</Note>
        </Panel>
      )}
      {notice || error ? <p className={`wf-note ${error ? 'ab-dn' : 'ab-up'}`}>{error || notice}</p> : null}
      <Panel title={isAgent ? 'My requests' : 'Requests'} flush>
        {list.isPending ? (
          <EmptyState title="Loading requests" icon="clock" />
        ) : (
          <div className="ab-tw">
            <table className="ab-table wf-tbl">
              <thead>
                <tr>
                  {isAgent ? null : <th>Person</th>}
                  <th>Code</th>
                  <th>Dates</th>
                  <th className="n">Days</th>
                  <th>Note</th>
                  <th>Asked</th>
                  <th>Status</th>
                  <th>Decided</th>
                  {canDecide ? <th /> : null}
                </tr>
              </thead>
              <tbody>
                {/* No requests: the columns stay, with one row that says so. */}
                {!sorted.length ? (
                  <tr>
                    <td colSpan={(isAgent ? 0 : 1) + 7 + (canDecide ? 1 : 0)} className="ab-muted" style={{ textAlign: 'center', padding: '18px 12px' }}>
                      No time-off requests
                    </td>
                  </tr>
                ) : null}
                {sorted.map((r, i) => (
                  <tr key={r.id || i} data-request={r.id}>
                    {isAgent ? null : (
                      <td>
                        <Who name={nameOf(r.user_uuid)} />
                      </td>
                    )}
                    <td>{codes.nameOf(r.code)}</td>
                    <td className="ab-tnum ab-small wrap-sm">
                      {dayText(r.date_from, clock.today)}
                      {r.date_to !== r.date_from ? ` to ${dayText(r.date_to, clock.today)}` : ''}
                      {covers(r, clock.today) && r.status === 'approved' ? (
                        <>
                          {' '}
                          <Pill tone="wfm">Off today</Pill>
                        </>
                      ) : null}
                    </td>
                    <td className="n">{daysBetween(r.date_from, r.date_to)}</td>
                    <td className="ab-small ab-muted wrap">
                      {r.note || ''}
                      {r.decision_note ? (
                        <>
                          {r.note ? <br /> : null}
                          <i>Decision: {r.decision_note}</i>
                        </>
                      ) : null}
                    </td>
                    <td className="ab-small ab-muted">{ago(r.created_at, clock.nowMs)}</td>
                    <td>
                      <Pill tone={STATUS_TONE[r.status] || 'mute'}>{r.status.charAt(0).toUpperCase() + r.status.slice(1)}</Pill>
                    </td>
                    <td className="ab-small ab-muted">{r.decided_at ? `${r.decided_by ? nameOf(String(r.decided_by)) : ''} · ${ago(r.decided_at, clock.nowMs)}` : ''}</td>
                    {canDecide ? (
                      <td>
                        {r.status === 'pending' && r.id ? (
                          <span className="wf-acts">
                            <button type="button" className="ab-btn sm pri" disabled={decide.isPending} onClick={() => judge(String(r.id), 'approved')}>
                              Approve
                            </button>
                            <button type="button" className="ab-btn sm" disabled={decide.isPending} onClick={() => judge(String(r.id), 'declined')}>
                              Decline
                            </button>
                          </span>
                        ) : null}
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      <Note>Source: time-off requests (code, dates, note, status, decided by and when, decision note). Codes are activity codes with the category Time off.</Note>
    </div>
  );
};

export default TimeOffPage;
