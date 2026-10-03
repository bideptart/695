import { useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { ReportsPageLayout } from '../reports-content-layout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import CalendarDateInput from '@/components/custom/calendar-date-input';
import CustomSelect from '@/components/custom/custom-select';
import ClientPager, { usePagedRows } from '@/components/custom/client-pager';
import { WF } from './workforce-ui';
import { useAgentDuty, useBreakReasons } from '@/hooks/use-agent-duty';
import { browserTimeZone } from '@/hooks/use-agent-day';
import { useUsersDirectory } from '@/hooks/use-users-directory';
import { useDecideTimeOff, useRequestTimeOff, useTimeOff } from '@/hooks/use-workforce';
import { directoryName } from '@/lib/agent-day-rows';
import { daysBetween, timeOffCodes, timeOffTone, todayIn } from '@/lib/workforce';

/* Reports › Time off: anyone asks for their own days; a supervisor or
   administrator (duty.others) decides, and may ask on somebody's behalf. An
   approval writes a whole-day block of that code into the schedule, so
   adherence expects the person off. Codes come from Company › Activity codes
   (category Time off). */

const errorText = (error: any, fallback: string) =>
  error?.response?.data?.error?.message ||
  error?.response?.data?.message ||
  error?.message ||
  fallback;

const TimeOff = () => {
  const timeZone = browserTimeZone();
  const today = todayIn(timeZone);
  const { reasons } = useBreakReasons();
  const { users } = useUsersDirectory();
  const { canManageOthers, myUuid } = useAgentDuty();
  const codes = useMemo(() => timeOffCodes(reasons), [reasons]);
  const [status, setStatus] = useState('');
  const list = useTimeOff(status ? { status } : {});
  const request = useRequestTimeOff();
  const decide = useDecideTimeOff();
  const [form, setForm] = useState({
    code: '',
    date_from: today,
    date_to: today,
    note: '',
    user_uuid: '',
  });
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const nameOf = useMemo(() => {
    const map = new Map<string, string>();
    users.forEach((u: any) => u?.uuid && map.set(u.uuid, directoryName(u)));
    return (uuid: string) => map.get(uuid) || (uuid === myUuid ? 'You' : uuid);
  }, [users, myUuid]);
  const rows: any[] = list.data?.rows || [];
  const code = form.code || codes[0]?.id || '';
  const paged = usePagedRows(rows, status);
  const personOptions = useMemo(
    () => [
      { label: 'Myself', value: '' },
      ...users
        .filter((u: any) => u?.uuid && u.uuid !== myUuid)
        .map((u: any) => ({ label: directoryName(u) || u.uuid, value: u.uuid })),
    ],
    [users, myUuid],
  );
  const codeOptions = useMemo(() => codes.map((c) => ({ label: c.name, value: c.id })), [codes]);

  const submit = async () => {
    setError('');
    if (!code) {
      setError(
        'Add an activity code with the category Time off under Company › Activity codes first.',
      );
      return;
    }
    try {
      await request.mutateAsync({
        code,
        date_from: form.date_from,
        date_to: form.date_to,
        note: form.note,
        ...(form.user_uuid ? { user_uuid: form.user_uuid } : {}),
      });
      setNotice(
        `Request sent for ${daysBetween(form.date_from, form.date_to)} day${daysBetween(form.date_from, form.date_to) === 1 ? '' : 's'}.`,
      );
      setForm({ ...form, note: '' });
    } catch (e: any) {
      setError(errorText(e, 'Could not send the request.'));
    }
  };
  const judge = async (id: string, decision: 'approved' | 'declined') => {
    setError('');
    try {
      const reply = await decide.mutateAsync({ id, decision, timezone: timeZone });
      setNotice(
        decision === 'approved'
          ? `Approved: ${reply?.days ?? 0} day${reply?.days === 1 ? '' : 's'} written to the schedule.`
          : 'Declined.',
      );
    } catch (e: any) {
      setError(errorText(e, 'Could not decide.'));
    }
  };

  /* Status as one segmented control, like the All contacts / Groups switch
     in the Directory, rather than four separate buttons. */
  const filters = (
    <div className="filters flex flex-wrap items-center gap-2">
      <div className="inline-flex items-center gap-0.5 rounded-lg border border-gray-200 bg-gray-50 p-0.5">
        {['', 'pending', 'approved', 'declined'].map((s) => (
          <button
            key={s || 'all'}
            type="button"
            aria-pressed={status === s}
            onClick={() => setStatus(s)}
            className={`!h-[26px] !min-h-[26px] rounded-md !border-0 px-3 text-xs font-semibold transition-colors ${
              status === s
                ? 'bg-white text-primary shadow-sm'
                : 'bg-transparent text-gray-600 hover:text-gray-900'
            }`}
          >
            <span>{s ? s[0].toUpperCase() + s.slice(1) : 'All'}</span>
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <ReportsPageLayout filters={filters}>
      <div className="space-y-4">
        <div className={WF.card}>
          <h3 className="text-sm font-semibold text-gray-900">Ask for time off</h3>
          <div className="mt-2 grid gap-2 sm:grid-cols-5">
            {/* The app's own dropdown (CustomSelect), as on Directory and the
                other report pages, instead of the browser's plain list. */}
            {canManageOthers && (
              <CustomSelect
                options={personOptions}
                value={personOptions.find((o) => o.value === form.user_uuid) || personOptions[0]}
                handleChange={(o: any) => setForm({ ...form, user_uuid: o?.value || '' })}
              />
            )}
            <CustomSelect
              options={codeOptions}
              placeholder="No time-off codes yet"
              isDisabled={codeOptions.length === 0}
              value={codeOptions.find((o) => o.value === code) || null}
              handleChange={(o: any) => setForm({ ...form, code: o?.value || '' })}
            />
            <CalendarDateInput
              ariaLabel="First day"
              value={form.date_from}
              onChange={(v) =>
                setForm({ ...form, date_from: v, date_to: v > form.date_to ? v : form.date_to })
              }
            />
            <CalendarDateInput
              ariaLabel="Last day"
              value={form.date_to}
              min={form.date_from}
              onChange={(v) => setForm({ ...form, date_to: v })}
            />
            <Input
              className="h-9"
              placeholder="Note (optional)"
              value={form.note}
              onChange={(e) => setForm({ ...form, note: e.target.value })}
            />
          </div>
          <div className="mt-2 flex items-center gap-3">
            <Button size="sm" onClick={submit} disabled={request.isPending}>
              {request.isPending ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}
              <span>Send request</span>
            </Button>
            {notice && <span className="text-sm text-emerald-800">{notice}</span>}
            {error && <span className="text-sm text-rose-700">{error}</span>}
          </div>
        </div>

        <div className={WF.tableWrap}>
          <table className={WF.table}>
            <thead className={WF.thead}>
              <tr>
                <th className={WF.th}>Person</th>
                <th className={WF.th}>Code</th>
                <th className={WF.th}>Days</th>
                <th className={WF.th}>Note</th>
                <th className={WF.th}>Status</th>
                <th className={WF.th}>Decided</th>
                {canManageOthers && <th className={WF.th}></th>}
              </tr>
            </thead>
            <tbody>
              {list.isPending && (
                <tr>
                  <td className={WF.empty} colSpan={7}>
                    <Loader2 className="inline h-4 w-4 animate-spin" /> Loading…
                  </td>
                </tr>
              )}
              {!list.isPending && rows.length === 0 && (
                <tr>
                  <td className={WF.empty} colSpan={7}>
                    No requests{status ? ` (${status})` : ''}.
                  </td>
                </tr>
              )}
              {paged.pageRows.map((r) => (
                <tr key={r.id} className={WF.tr}>
                  <td className={`${WF.td} whitespace-nowrap font-medium`}>
                    {nameOf(r.user_uuid)}
                  </td>
                  <td className={WF.td}>{reasons.find((x) => x.id === r.code)?.name || r.code}</td>
                  <td className={`${WF.td} whitespace-nowrap`}>
                    {r.date_from}
                    {r.date_to !== r.date_from ? ` → ${r.date_to}` : ''} (
                    {daysBetween(r.date_from, r.date_to)})
                  </td>
                  <td className={`${WF.td} max-w-[240px] truncate text-gray-600`} title={r.note}>
                    {r.note || '—'}
                  </td>
                  <td className={WF.td}>
                    <span
                      className={`rounded px-2 py-0.5 text-xs font-semibold ${timeOffTone(r.status)}`}
                    >
                      {r.status}
                    </span>
                  </td>
                  <td className={`${WF.td} whitespace-nowrap text-gray-600`}>
                    {r.decided_at
                      ? `${nameOf(r.decided_by)} · ${new Date(r.decided_at).toLocaleDateString()}`
                      : '—'}
                    {r.decision_note ? ` · ${r.decision_note}` : ''}
                  </td>
                  {canManageOthers && (
                    <td className={`${WF.td} whitespace-nowrap`}>
                      {r.status === 'pending' && (
                        <span className="flex gap-1">
                          <Button
                            size="sm"
                            onClick={() => judge(r.id, 'approved')}
                            disabled={decide.isPending}
                          >
                            Approve
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => judge(r.id, 'declined')}
                            disabled={decide.isPending}
                          >
                            Decline
                          </Button>
                        </span>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ClientPager {...paged} />
      </div>
    </ReportsPageLayout>
  );
};

export default TimeOff;
