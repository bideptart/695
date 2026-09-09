import { useMemo } from 'react';
import { Download } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAgentDay, browserTimeZone } from '@/hooks/use-agent-day';
import { useBreakReasons } from '@/hooks/use-agent-duty';
import { clockText, pctText } from '@/lib/agent-day';

/* The "Day" and "Breaks" tabs of Reports › Call logs › Agent reports.

   Day: one row per agent per calendar day - signed in, on duty, on calls,
   wrap-up, free, breaks by reason, occupancy and productive time - from the
   duty history (start shift, breaks with a reason, end shift). Breaks: every
   break on its own line with how far over the company allowance it went.

   Time in each state is exact. On calls counts campaign calls only and
   wrap-up is what the dialer reported, so both carry a ≈ on screen.
   Adherence needs schedules the platform does not have; the column says so. */

const toCsvValue = (value: unknown) => {
  const text = String(value ?? '');
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

const downloadCsv = (name: string, head: string[], rows: (string | number)[][]) => {
  const lines = [head.map(toCsvValue).join(',')];
  rows.forEach((row) => lines.push(row.map(toCsvValue).join(',')));
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

const localTime = (ms: number | null | undefined, timeZone: string) => {
  if (!ms) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone,
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(new Date(ms));
};

const Table = ({ head, rows, empty }: { head: string[]; rows: (string | number)[][]; empty: string }) => (
  <div className="w-full overflow-x-auto rounded-lg border border-gray-200 bg-white">
    <table className="w-full text-sm">
      <thead className="bg-gray-50 text-left text-xs uppercase tracking-wide text-gray-500">
        <tr>
          {head.map((h) => (
            <th key={h} className="whitespace-nowrap px-3 py-2 font-medium">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.length ? (
          rows.map((row, i) => (
            <tr key={i} className="border-t border-gray-100">
              {row.map((cell, j) => (
                <td key={j} className="whitespace-nowrap px-3 py-2 tabular-nums text-gray-800">
                  {cell}
                </td>
              ))}
            </tr>
          ))
        ) : (
          <tr>
            <td colSpan={head.length} className="px-3 py-8 text-center text-gray-500">
              {empty}
            </td>
          </tr>
        )}
      </tbody>
    </table>
  </div>
);

const Note = ({ children }: { children: React.ReactNode }) => (
  <p className="text-xs text-gray-500">{children}</p>
);

export const AgentDayTab = ({ from, to, search }: { from: string; to: string; search: string }) => {
  const timezone = browserTimeZone();
  const { rows, isPending, isError, error } = useAgentDay('summary', { date_from: from, date_to: to, timezone });
  const needle = search.trim().toLowerCase();
  const shown = useMemo(
    () => rows.filter((row: any) => !needle || String(row?.name || '').toLowerCase().includes(needle)),
    [rows, needle],
  );

  const head = [
    'Agent',
    'Date',
    'Signed in',
    'On duty',
    'On calls ≈',
    'Wrap-up ≈',
    'Free on duty',
    'Time on breaks',
    'Breaks',
    'Missed too many',
    'Connected calls',
    'Occupancy',
    'Productive',
    'Adherence',
    'First start',
    'Last end',
  ];
  const tableRows = shown.map((row: any) => [
    row.name || row.user_uuid,
    row.date,
    clockText(row.signed_in_s),
    clockText(row.on_duty_s),
    clockText(row.on_call_s),
    clockText(row.wrapup_s),
    clockText(row.free_s),
    clockText(row.break_s),
    (row.breaks || []).map((b: any) => `${b.reason} ×${b.count} ${clockText(b.seconds)}`).join('; ') || '—',
    clockText(row.missed_s),
    Number(row.connected_calls || 0),
    pctText(row.occupancy_pct),
    pctText(row.productive_pct),
    'Needs schedules',
    localTime(row.first_start, timezone),
    localTime(row.last_end, timezone),
  ]);

  if (isPending) return <p className="p-3 text-sm text-gray-500">Loading the day…</p>;
  if (isError)
    return (
      <p className="p-3 text-sm text-red-600">
        The day report could not be loaded{error?.response?.data?.error?.message ? `: ${error.response.data.error.message}` : ''}.
      </p>
    );
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <Note>
          Days are {timezone}. ≈ On calls counts campaign calls only; wrap-up is what each agent's dialer
          reported. Occupancy = (on calls + wrap-up) ÷ (on calls + wrap-up + free on duty). Productive = (on
          calls + wrap-up) ÷ signed in. Adherence needs schedules, which do not exist yet.
        </Note>
        <Button
          type="button"
          variant="outline"
          className="h-8 shrink-0 gap-1 text-xs"
          disabled={!tableRows.length}
          onClick={() => downloadCsv(`agent-day_${from}_${to}.csv`, head, tableRows)}
        >
          <Download className="h-3.5 w-3.5" /> CSV
        </Button>
      </div>
      <Table head={head} rows={tableRows} empty="No shifts in this range. Rows appear once people start a shift, take breaks and end it." />
    </div>
  );
};

export const AgentBreaksTab = ({ from, to, search }: { from: string; to: string; search: string }) => {
  const timezone = browserTimeZone();
  const { reasons } = useBreakReasons();
  const allowances = useMemo(() => {
    const map: Record<string, number> = {};
    (reasons || []).forEach((r: any) => {
      if (r?.id && Number(r?.limit_minutes) > 0) map[r.id] = Number(r.limit_minutes);
    });
    return map;
  }, [reasons]);
  const { rows, isPending, isError, error } = useAgentDay('breaks', {
    date_from: from,
    date_to: to,
    timezone,
    allowances,
  });
  const needle = search.trim().toLowerCase();
  const shown = useMemo(
    () => rows.filter((row: any) => !needle || String(row?.name || '').toLowerCase().includes(needle)),
    [rows, needle],
  );

  const head = ['Agent', 'Reason', 'Started', 'Ended', 'Length', 'Allowance', 'Over allowance', 'Set by'];
  const tableRows = shown.map((row: any) => [
    row.name || row.user_uuid,
    row.reason,
    localTime(row.started, timezone),
    row.ended ? localTime(row.ended, timezone) : 'still on break',
    clockText(row.seconds),
    row.allowance_minutes ? `${row.allowance_minutes} min` : '—',
    row.over_by_s ? clockText(row.over_by_s) : '—',
    row.source === 'supervisor' ? 'a manager' : row.source === 'system' ? 'the system' : 'the agent',
  ]);
  const overCount = shown.filter((row: any) => row.over_by_s > 0).length;

  if (isPending) return <p className="p-3 text-sm text-gray-500">Loading breaks…</p>;
  if (isError)
    return (
      <p className="p-3 text-sm text-red-600">
        The breaks could not be loaded{error?.response?.data?.error?.message ? `: ${error.response.data.error.message}` : ''}.
      </p>
    );
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <Note>
          {shown.length} break{shown.length === 1 ? '' : 's'}, {overCount} over the allowance. Allowances come
          from Company › Break reasons; going over is shown and counted, never enforced.
        </Note>
        <Button
          type="button"
          variant="outline"
          className="h-8 shrink-0 gap-1 text-xs"
          disabled={!tableRows.length}
          onClick={() => downloadCsv(`agent-breaks_${from}_${to}.csv`, head, tableRows)}
        >
          <Download className="h-3.5 w-3.5" /> CSV
        </Button>
      </div>
      <Table head={head} rows={tableRows} empty="No breaks in this range." />
    </div>
  );
};
