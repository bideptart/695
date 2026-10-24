import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import moment from 'moment';
import { useUsersDirectory } from '@/hooks/use-users-directory';
import { meetingList } from '@/services/api';
import { meetingsReport } from '@/services/api/analytics-api';
import { useAnalyticsAccess } from '../access';
import { useAnalyticsCapabilities } from '../capabilities';
import { StackBars } from '../kit/charts';
import { fmtN, hhmm } from '../kit/format';
import { useAnalyticsRange } from '../kit/range';
import { EmptyState, FilterBar, Kpis, PageHead, Panel, Pill, Who } from '../kit/ui';
import { LoadingNote, ReportFailed, daysIn, dayLabel, useServerReport } from '../data/phone-data';
import { useExportRows } from '../kit/head-actions';

const PAGE = 200;

interface MeetingsReport {
  total: number;
  minutes: number;
  avg_participants: number;
  recorded: number;
  by_day: { day: string; count: number }[];
  by_host: { user_uuid: string; meetings: number; minutes: number; recorded: number }[];
}

const nameOf = (u: any) => `${u?.first_name || ''} ${u?.last_name || ''}`.trim() || u?.email || 'Unnamed';

const ServerMeetings = ({ users }: { users: any[] }) => {
  const { data, isPending, isError } = useServerReport<MeetingsReport>('meetings-report', meetingsReport);
  const names = useMemo(() => new Map(users.map((u: any) => [u?.uuid, nameOf(u)])), [users]);
  useExportRows(
    'meetings-by-host',
    ['Host', 'Meetings', 'Minutes', 'Recorded'],
    data ? (data.by_host || []).map((h) => [names.get(h.user_uuid) || 'Former colleague', h.meetings, Number(h.minutes) || 0, h.recorded]) : null,
  );
  if (isPending) return <LoadingNote />;
  if (isError || !data) return <ReportFailed />;
  const days = (data.by_day || []).map((d) => ({ label: dayLabel(d.day), count: d.count }));
  return (
    <>
      <Kpis
        items={[
          { label: 'Meetings', value: fmtN(data.total), sub: 'in this range' },
          { label: 'Meeting time', value: hhmm((Number(data.minutes) || 0) * 60), sub: 'total of all meetings' },
          { label: 'Avg people per meeting', value: (Number(data.avg_participants) || 0).toFixed(1), sub: 'people who joined, per meeting' },
          { label: 'Recorded', value: fmtN(data.recorded), sub: `of ${fmtN(data.total)} ${Number(data.total) === 1 ? 'meeting' : 'meetings'} had a recording` },
        ]}
      />
      {days.length > 1 ? (
        <Panel title="Meetings per day">
          <StackBars data={days} keys={[{ key: 'count', label: 'Meetings' }]} height={180} />
        </Panel>
      ) : null}
      <Panel title="By host" flush>
        {(data.by_host || []).length === 0 ? (
          <EmptyState title="No meetings in this range" icon="video" />
        ) : (
          <div className="ab-tw">
            <table className="ab-table">
              <thead>
                <tr>
                  <th>Host</th>
                  <th className="n">Meetings</th>
                  <th className="n">Meeting time</th>
                  <th className="n">Recorded</th>
                </tr>
              </thead>
              <tbody>
                {data.by_host.map((h) => (
                  <tr key={h.user_uuid}>
                    <td>
                      <Who name={names.get(h.user_uuid) || 'Former colleague'} />
                    </td>
                    <td className="n">{fmtN(h.meetings)}</td>
                    <td className="n">{hhmm((Number(h.minutes) || 0) * 60)}</td>
                    <td className="n">{fmtN(h.recorded)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </>
  );
};

/* Without the meetings report, the only list the platform has is the meetings
   the signed-in person hosted or was invited to. Times are the scheduled ones
   and "invited" is who was asked, not who joined. */
const OwnMeetings = ({ admin }: { admin: boolean }) => {
  const range = useAnalyticsRange();
  const { data, isPending, isError } = useQuery({
    queryKey: ['analyticsPhoneMyMeetings', range.value.from, range.value.to],
    queryFn: () =>
      meetingList({
        listType: 'past',
        page: 1,
        limit: PAGE,
        filter_date: { from: range.value.from, to: range.value.to },
      }),
    select: (res: any) => {
      const result = res?.data?.data?.result || {};
      return {
        rows: (Array.isArray(result.rows) ? result.rows : []) as any[],
        total: Number(result.totalItems ?? result.total ?? 0) || 0,
      };
    },
    staleTime: 60 * 1000,
  });

  const view = useMemo(() => {
    const rows = data?.rows || [];
    const list = rows.map((r) => {
      const start = moment(r?.startUtc || r?.startTimeLocal);
      const end = moment(r?.endUtc || r?.endTimeLocal);
      const minutes = start.isValid() && end.isValid() ? Math.max(0, end.diff(start, 'minutes')) : 0;
      return {
        key: String(r?.uuid || r?.meetingId || r?.name),
        title: String(r?.name || '').trim() || 'Meeting',
        host: String(r?.hostName || '').trim(),
        start,
        minutes,
        invited: Array.isArray(r?.members) ? r.members.length : 0,
        recorded: Boolean(r?.recording),
      };
    });
    const perDay = new Map<string, number>();
    list.forEach((m) => m.start.isValid() && perDay.set(m.start.format('YYYY-MM-DD'), (perDay.get(m.start.format('YYYY-MM-DD')) || 0) + 1));
    const chart = daysIn(range.value.from, range.value.to).map((d) => ({ label: dayLabel(d), count: perDay.get(d) || 0 }));
    return {
      list: list.sort((a, b) => b.start.valueOf() - a.start.valueOf()),
      chart,
      minutes: list.reduce((s, m) => s + m.minutes, 0),
      recorded: list.filter((m) => m.recorded).length,
    };
  }, [data, range.value.from, range.value.to]);
  useExportRows(
    'my-meetings',
    ['Meeting', 'Host', 'Start', 'Scheduled minutes', 'Invited', 'Recorded'],
    data ? view.list.map((m) => [m.title, m.host, m.start.isValid() ? m.start.format('YYYY-MM-DD HH:mm') : '', m.minutes, m.invited, m.recorded ? 'yes' : 'no']) : null,
  );

  if (isPending) return <LoadingNote />;
  if (isError) return <ReportFailed />;
  const total = data?.total || view.list.length;
  return (
    <>
      <Kpis
        items={[
          { label: admin ? 'Your meetings' : 'Meetings', value: fmtN(view.list.length), sub: 'held in this range' },
          { label: 'Scheduled time', value: hhmm(view.minutes * 60), sub: 'start to end as booked' },
          { label: 'Recorded', value: fmtN(view.recorded) },
        ]}
      />
      {admin ? (
        <Panel title="Company-wide meeting figures">
          <EmptyState title="Figures for everyone's meetings need the meetings report" icon="video">
            Today the platform lists only the meetings you hosted or were invited to, so the figures here are yours alone. Meetings held,
            time and people per host for your whole scope appear on this page once the meetings report is installed on the server.
          </EmptyState>
        </Panel>
      ) : null}
      {view.chart.length > 1 ? (
        <Panel title="My meetings per day">
          <StackBars data={view.chart} keys={[{ key: 'count', label: 'Meetings' }]} height={180} />
        </Panel>
      ) : null}
      <Panel
        title={admin ? 'Meetings you hosted or joined' : 'My meetings'}
        flush
        right={
          total > view.list.length ? (
            <span className="ab-sample">Showing the latest {view.list.length.toLocaleString('en-GB')} of {total.toLocaleString('en-GB')} meetings in this range</span>
          ) : undefined
        }
      >
        {view.list.length === 0 ? (
          <EmptyState title="No meetings in this range" icon="video">
            Meetings you host or are invited to appear here after they end. <Link to="/video">Open Meetings</Link>
          </EmptyState>
        ) : (
          <div className="ab-tw">
            <table className="ab-table">
              <thead>
                <tr>
                  <th>Meeting</th>
                  <th>Host</th>
                  <th>When</th>
                  <th className="n">Scheduled time</th>
                  <th className="n">Invited</th>
                  <th>Recording</th>
                </tr>
              </thead>
              <tbody>
                {view.list.map((m) => (
                  <tr key={m.key}>
                    <td>
                      <b>{m.title}</b>
                    </td>
                    <td>{m.host || 'Not recorded'}</td>
                    <td>{m.start.isValid() ? m.start.format('D MMM, HH:mm') : 'Not recorded'}</td>
                    <td className="n">{hhmm(m.minutes * 60)}</td>
                    <td className="n">{fmtN(m.invited)}</td>
                    <td>{m.recorded ? <Pill tone="good">Recorded</Pill> : <span className="ab-muted">Not recorded</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </>
  );
};

const PhoneMeetingsPage = () => {
  const { isAgent } = useAnalyticsAccess();
  const caps = useAnalyticsCapabilities();
  const { users } = useUsersDirectory();
  return (
    <div className="ab-page">
      <PageHead saveView
        title={isAgent ? 'My meetings' : 'Meetings'}
        sub={isAgent ? 'Video meetings you hosted or were invited to' : 'Video meetings held, their time and who hosted them'}
      />
      <FilterBar interval={false} />
      {!caps.ready ? <LoadingNote /> : caps.has('meetings-report') ? <ServerMeetings users={users} /> : <OwnMeetings admin={!isAgent} />}
    </div>
  );
};

export default PhoneMeetingsPage;
