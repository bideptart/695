import { Fragment, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { ReportsPageLayout } from '../reports-content-layout';
import CalendarDateInput from '@/components/custom/calendar-date-input';
import ClientPager, { usePagedRows } from '@/components/custom/client-pager';
import { WF } from './workforce-ui';
import { browserTimeZone, useAgentDay } from '@/hooks/use-agent-day';
import { useUsersDirectory } from '@/hooks/use-users-directory';
import { clockText } from '@/lib/agent-day';
import { directoryName } from '@/lib/agent-day-rows';
import { adherenceText, averageOf, shiftDate, todayIn } from '@/lib/workforce';

/* Reports › Adherence: the agent-day summary rows, read for their adherence
   figures. A day has a number only when a published schedule exists for it;
   the rest say "Needs schedules" rather than pretending. Exceptions are the
   minutes where the schedule said one thing and the duty history another. */

const pct = (v: unknown) => (typeof v === 'number' ? `${v}%` : '—');

const Adherence = () => {
  const timeZone = browserTimeZone();
  const today = todayIn(timeZone);
  const [from, setFrom] = useState(shiftDate(today, -6));
  const [to, setTo] = useState(today);
  const [open, setOpen] = useState<string>('');
  const { users } = useUsersDirectory();
  const day = useAgentDay('summary', { date_from: from, date_to: to });
  const nameOf = useMemo(() => {
    const map = new Map<string, string>();
    users.forEach((u: any) => u?.uuid && map.set(u.uuid, directoryName(u)));
    return (row: any) => map.get(row.user_uuid) || row.name || row.user_uuid;
  }, [users]);
  const rows = day.rows;
  const measured = rows.filter((r) => typeof r.adherence === 'number');
  const average = averageOf(measured.map((r) => r.adherence));
  const conformance = averageOf(measured.map((r) => r.conformance_pct));

  const paged = usePagedRows(rows, `${from}|${to}`);

  const filters = (
    <div className="filters flex flex-wrap items-center gap-2">
      <label className="flex items-center gap-1.5">
        From
        <CalendarDateInput value={from} max={to} onChange={setFrom} ariaLabel="From" />
      </label>
      <label className="flex items-center gap-1.5">
        To
        <CalendarDateInput value={to} min={from} onChange={setTo} ariaLabel="To" />
      </label>
      <span className={WF.zone}>{timeZone}</span>
    </div>
  );

  return (
    <ReportsPageLayout filters={filters}>
      <div className="space-y-3">
        <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ['Adherence', average === null ? '—' : `${average}%`, 'average of measured days'],
            [
              'Conformance',
              conformance === null ? '—' : `${conformance}%`,
              'scheduled time actually worked',
            ],
            ['Measured days', String(measured.length), 'person-days with a published schedule'],
            ['Needs schedules', String(rows.length - measured.length), 'person-days without one'],
          ].map(([label, value, hint]) => (
            <div key={label} className={WF.stat}>
              <div className={WF.statLabel}>{label}</div>
              <div className={WF.statValue}>{value}</div>
              <div className={WF.statHint}>{hint}</div>
            </div>
          ))}
        </div>
        <p className={WF.note}>
          Source: {day.sources?.adherence || 'needs schedules'}. Write and publish weeks under
          Reports › Schedules.
        </p>
        {day.isError && (
          <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-900">
            {day.error?.message || 'Could not load.'}
          </div>
        )}
        <div className={WF.tableWrap}>
          <table className={WF.table}>
            <thead className={WF.thead}>
              <tr>
                <th className={WF.th}>Person</th>
                <th className={WF.th}>Date</th>
                <th className={WF.th}>Scheduled</th>
                <th className={WF.th}>In adherence</th>
                <th className={WF.th}>Adherence</th>
                <th className={WF.th}>Conformance</th>
                <th className={WF.th}>Exceptions</th>
              </tr>
            </thead>
            <tbody>
              {day.isPending && (
                <tr>
                  <td className={WF.empty} colSpan={7}>
                    <Loader2 className="inline h-4 w-4 animate-spin" /> Loading…
                  </td>
                </tr>
              )}
              {!day.isPending && rows.length === 0 && (
                <tr>
                  <td className={WF.empty} colSpan={7}>
                    No duty history in these days.
                  </td>
                </tr>
              )}
              {paged.pageRows.map((row: any) => {
                const key = `${row.user_uuid}|${row.date}`;
                const exceptions: any[] = Array.isArray(row.exceptions) ? row.exceptions : [];
                const measuredRow = typeof row.adherence === 'number';
                return (
                  <Fragment key={key}>
                    <tr className={WF.tr}>
                      <td className={`${WF.td} whitespace-nowrap font-medium`}>{nameOf(row)}</td>
                      <td className={`${WF.td} whitespace-nowrap`}>{row.date}</td>
                      <td className={`${WF.td} tabular-nums`}>
                        {measuredRow ? clockText(row.scheduled_s) : '—'}
                      </td>
                      <td className={`${WF.td} tabular-nums`}>
                        {measuredRow ? clockText(row.in_adherence_s) : '—'}
                      </td>
                      <td
                        className={`${WF.td} tabular-nums ${measuredRow ? (row.adherence >= 90 ? 'text-emerald-700' : row.adherence >= 75 ? 'text-amber-700' : 'text-rose-700') : 'text-gray-500'}`}
                      >
                        {adherenceText(row)}
                      </td>
                      <td className={`${WF.td} tabular-nums`}>{pct(row.conformance_pct)}</td>
                      <td className={WF.td}>
                        {exceptions.length ? (
                          <button
                            className="text-blue-700 underline"
                            onClick={() => setOpen(open === key ? '' : key)}
                          >
                            {exceptions.length} {open === key ? '▾' : '▸'}
                          </button>
                        ) : measuredRow ? (
                          'none'
                        ) : (
                          '—'
                        )}
                      </td>
                    </tr>
                    {open === key && (
                      <tr className="bg-gray-50">
                        <td colSpan={7} className="px-3 py-2 text-xs">
                          <ul className="space-y-0.5">
                            {exceptions.map((x, i) => (
                              <li key={i}>
                                {x.start}–{x.end}: expected <strong>{x.expected}</strong>, was{' '}
                                <strong>{x.actual}</strong> ({clockText(x.seconds)})
                              </li>
                            ))}
                          </ul>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        <ClientPager {...paged} />
      </div>
    </ReportsPageLayout>
  );
};

export default Adherence;
