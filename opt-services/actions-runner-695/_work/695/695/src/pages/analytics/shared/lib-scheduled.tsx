import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Ic } from '@/components/mcm/icons';
import { useCompanyTimeZone } from '@/hooks/use-company-time-zone';
import { useUser } from '@/hooks/use-user';
import { handleAlert } from '@/lib/utils';
import {
  createReportSchedule,
  deleteReportSchedule,
  listReportSchedules,
  runReportScheduleNow,
  toggleReportSchedule,
  updateReportSchedule,
} from '@/services/api';
import { useAnalyticsAccess } from '../access';
import { useAnalyticsCapabilities } from '../capabilities';
import { useLivePeople } from '../phone/live-sources';
import { nameOf } from '../phone/presence-model';
import { useTab } from '../kit/range';
import { EmptyState, PageHead, Panel, TabBar } from '../kit/ui';
import { useAnalyticsStore, type ExportRecord } from './analytics-store';
import { useScheduleTypes } from './library-hooks';
import { describeQuery } from './lib-saved';
import { downloadReportFile, isReportFileId } from './report-file-link';
import '../phone/kpi.css';
import './library.css';

/**
 * Library › Scheduled & exports.
 *
 * SCHEDULED REPORTS are the company's rows in its tenant table
 * `report_schedules`, read and written through default-api's
 * /api/tenant/report/schedules/* routes (which pass to tenant-api). What a
 * schedule is, exactly as the server takes it:
 *
 *   name (up to 120), report_type (one of /types - the cron's own list, less
 *   the agent reports for anyone without reports.agents.schedule),
 *   frequency daily | weekly | monthly, send_day (weekly 1 = Monday .. 7,
 *   monthly 1..28, none for daily), send_hour 0..23 in `timezone`,
 *   recipients (1..25 e-mail addresses), enabled. The format is always CSV;
 *   `filters` is stored and sent to the report as it is, and this screen keeps
 *   whatever a row already holds.
 *
 *   THE E-MAIL carries no call data (MCM_REPORT_MAIL_V1, owner's design of
 *   26 Oct 2026): it says the report is ready and links to this page with
 *   ?file=<id>. Signed in, the page downloads the CSV through default-api's
 *   GET /api/media/<company>/reports/<id>.csv, which needs the call reports
 *   permission, the caller's own company and the whole company's reach
 *   (ReportFileNotice below; report-file-link.ts).
 *
 * default-api's cron runs every quarter hour and sends the rows that are due;
 * each e-mail covers the day, 7 days or month before it (never a fixed
 * period). The row keeps only the last outcome (last_run_at, last_status,
 * last_error) - there is no send history. "Run now" marks the row due for the
 * next pass and switches it on. Reading the list needs the reports.action.call
 * permission; changing anything is ADMIN only (tenant-api refuses the rest).
 *
 * RECENT EXPORTS are the CSV files this person exported from Analytics pages.
 * Those files are made in the browser, so the server keeps no history; the
 * page header's Export notes each one on the person's own account
 * (users.settings.analytics.exports) and this tab lists those notes.
 */

const WEEKDAYS = ['', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const HOURS = Array.from({ length: 24 }, (_, h) => h);
const MONTH_DAYS = Array.from({ length: 28 }, (_, i) => i + 1);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MAX_RECIPIENTS = 25;

export interface Schedule {
  uuid: string;
  name: string;
  report_type: string;
  filters?: Record<string, unknown> | null;
  frequency: 'daily' | 'weekly' | 'monthly';
  send_hour: number;
  send_day: number | null;
  timezone: string;
  recipients: string[];
  format?: string;
  enabled: number | boolean;
  next_run_at?: string | null;
  last_run_at?: string | null;
  last_status?: string | null;
  last_error?: string | null;
  created_by_name?: string | null;
  created_at?: string | null;
  webhook_url?: string | null;
}

const ordinal = (n: number) => {
  const t = n % 10;
  const h = n % 100;
  if (t === 1 && h !== 11) return `${n}st`;
  if (t === 2 && h !== 12) return `${n}nd`;
  if (t === 3 && h !== 13) return `${n}rd`;
  return `${n}th`;
};
const hh = (h: number) => `${String(h).padStart(2, '0')}:00`;
const zoneWords = (z: string) => String(z || 'UTC').replace(/_/g, ' ');

/** "Every Monday at 07:00 Europe/London". */
export const describeSchedule = (s: Pick<Schedule, 'frequency' | 'send_day' | 'send_hour' | 'timezone'>) => {
  const at = `${hh(Number(s.send_hour ?? 0))} ${zoneWords(s.timezone)}`;
  if (s.frequency === 'weekly') return `Every ${WEEKDAYS[Number(s.send_day) || 1]} at ${at}`;
  if (s.frequency === 'monthly') return `On the ${ordinal(Number(s.send_day) || 1)} of each month at ${at}`;
  return `Every day at ${at}`;
};

/* The period each e-mail covers, as the cron's periodFor works it out. */
export const coverWords = (frequency: string) =>
  frequency === 'weekly' ? 'the 7 days before it is sent' : frequency === 'monthly' ? 'the month before it is sent' : 'the 24 hours before it is sent';

/* The server stores UTC; the reader wants their own clock. */
const localTime = (value: unknown): string => {
  if (!value) return '';
  const raw = String(value);
  const parsed = new Date(raw.includes('T') ? raw : `${raw.replace(' ', 'T')}Z`);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

const isOn = (s: Schedule) => Number(s.enabled) !== 0;
const errorText = (error: any, fallback: string) =>
  error?.response?.data?.message || error?.response?.data?.error?.message || error?.message || fallback;

/* ---------------------------------------------------------------- drawer */

const browserZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
};

const zoneList = (first: string[]): string[] => {
  let zones: string[] = [];
  try {
    zones = (Intl as any)?.supportedValuesOf?.('timeZone') || [];
  } catch {
    zones = [];
  }
  if (!zones.length) zones = ['UTC', 'Europe/London', 'Asia/Kolkata', 'America/New_York', 'America/Los_Angeles'];
  const lead = Array.from(new Set(first.filter(Boolean)));
  return [...lead, ...zones.filter((z) => !lead.includes(z))];
};

const WEBHOOK = /^https:\/\/[^\s/$.?#].[^\s]*$/i;

/* The report types the server cuts to chosen people (CONTRACT-backend-gaps.md item 3); it refuses
   a person filter on the others (call-volume, call-queue, call-analytics). */
export const PERSON_REPORT_TYPES = new Set(['call-history', 'call-list', 'inbound-calls', 'local-call-list', 'agents', 'agent-day', 'agent-breaks']);

/** What the server will refuse in a webhook address, said before saving. */
const webhookProblem = (raw: string): string => {
  const v = raw.trim();
  if (!v) return '';
  if (v.length > 500) return 'A webhook address can be 500 characters at most';
  if (!WEBHOOK.test(v)) return 'A webhook must be an https:// address';
  try {
    const u = new URL(v);
    if (u.username || u.password) return 'Leave the user name and password out of the webhook address';
    const host = u.hostname.toLowerCase();
    if (host === 'localhost' || !host.includes('.') || /\.(local|internal|localhost)$/.test(host)) return 'The webhook must be on a public address';
    if (/^(10|127|169\.254|192\.168|172\.(1[6-9]|2\d|3[01]))\./.test(host) || host.startsWith('[')) return 'The webhook must be on a public address';
  } catch {
    return 'A webhook must be an https:// address';
  }
  return '';
};

const userUuidsOf = (filters: Schedule['filters']): string[] => {
  const v = filters && typeof filters === 'object' ? (filters as any).user_uuids : null;
  return Array.isArray(v) ? v.map(String).filter(Boolean) : [];
};

/**
 * New or edit schedule. Two fields wait for the server and show only while
 * /api/analytics/capabilities says it has them:
 *  - People ("report-schedules-person"): filters.user_uuids, for the report
 *    types that are per person or per call; a person's page opens this drawer
 *    with that person already chosen;
 *  - Webhook ("report-schedules-webhook"): webhook_url, passed through on save.
 *    Without it, a webhook a row already has is said to be removed by saving.
 */
export const ScheduleDrawer = ({
  schedule,
  initialType,
  types,
  onClose,
  person,
}: {
  schedule: Schedule | null;
  initialType?: string;
  types: Map<string, string>;
  onClose: () => void;
  /** Opened from a person's page: the schedule starts cut to them, and offers only the reports that can be. */
  person?: { uuid: string; name: string };
}) => {
  const caps = useAnalyticsCapabilities();
  const personOn = caps.has('report-schedules-person');
  const webhookOn = caps.has('report-schedules-webhook');
  const roster = useLivePeople();
  const names = useMemo(() => {
    const map = new Map<string, string>();
    ((roster.data?.rows || []) as any[]).forEach((u) => u?.uuid && map.set(String(u.uuid), nameOf(u)));
    if (person) map.set(person.uuid, person.name);
    return map;
  }, [roster.data, person]);
  const [people, setPeople] = useState<string[]>(() => {
    const had = userUuidsOf(schedule?.filters);
    return had.length ? had : person ? [person.uuid] : [];
  });
  const [webhook, setWebhook] = useState(schedule?.webhook_url || '');
  const queryClient = useQueryClient();
  const company = useCompanyTimeZone();
  const isEdit = Boolean(schedule?.uuid);
  const typeList = Array.from(types.entries()).filter(([value]) => !(person && personOn) || PERSON_REPORT_TYPES.has(value));
  /* A row may name a type this person can no longer pick (an agent report
     without the right): it is kept, and said so, rather than silently changed. */
  const lostType = schedule && !types.has(schedule.report_type) ? schedule.report_type : null;

  const [name, setName] = useState(schedule?.name || (person ? `Report for ${person.name}` : ''));
  const [reportType, setReportType] = useState(schedule?.report_type || initialType || '');
  const [frequency, setFrequency] = useState<Schedule['frequency']>(schedule?.frequency || 'weekly');
  const [sendDay, setSendDay] = useState(Number(schedule?.send_day ?? 1) || 1);
  const [sendHour, setSendHour] = useState(Number(schedule?.send_hour ?? 7));
  const [timezone, setTimezone] = useState(schedule?.timezone || company.timeZone || browserZone());
  const [recipients, setRecipients] = useState<string[]>(Array.isArray(schedule?.recipients) ? schedule!.recipients : []);
  const [draft, setDraft] = useState('');
  const [enabled, setEnabled] = useState(schedule ? isOn(schedule) : true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const zones = useMemo(() => zoneList([schedule?.timezone || '', company.timeZone, browserZone(), 'UTC']), [schedule?.timezone, company.timeZone]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const addRecipient = (raw = draft): string[] | null => {
    const address = raw.trim().toLowerCase().replace(/[,;]+$/, '');
    if (!address) return recipients;
    if (!EMAIL.test(address)) {
      setErrors((e) => ({ ...e, recipients: `“${address}” is not an e-mail address` }));
      return null;
    }
    if (recipients.includes(address)) {
      setDraft('');
      return recipients;
    }
    if (recipients.length >= MAX_RECIPIENTS) {
      setErrors((e) => ({ ...e, recipients: `A schedule can go to ${MAX_RECIPIENTS} addresses at most` }));
      return null;
    }
    const next = [...recipients, address];
    setRecipients(next);
    setDraft('');
    setErrors((e) => ({ ...e, recipients: '' }));
    return next;
  };

  const save = useMutation({
    mutationFn: (payload: Record<string, unknown>) => (isEdit ? updateReportSchedule(payload) : createReportSchedule(payload)),
    onSuccess: () => {
      handleAlert({ text: isEdit ? 'Schedule saved.' : 'Schedule created. The server works out when it next sends.', type: 'success' });
      queryClient.invalidateQueries({ queryKey: ['analyticsReportSchedules'] });
      onClose();
    },
    onError: (error: any) => setErrors((e) => ({ ...e, form: errorText(error, 'The schedule could not be saved.') })),
  });

  /* The drawer body scrolls under a fixed footer, so a failed Create names the
     fields beside the button and moves to the first one. */
  const fieldRefs = {
    name: useRef<HTMLInputElement>(null),
    reportType: useRef<HTMLSelectElement>(null),
    recipients: useRef<HTMLInputElement>(null),
    webhook: useRef<HTMLInputElement>(null),
  };
  const FIELD_WORDS: Record<string, string> = { name: 'Name', reportType: 'Report', recipients: 'Send to', webhook: 'Webhook' };
  const missing = Object.keys(FIELD_WORDS).filter((k) => errors[k]);
  const clearError = (k: string) => setErrors((e) => (e[k] ? { ...e, [k]: '' } : e));

  const submit = () => {
    /* An address still in the box is what somebody means by pressing Save. */
    const list = draft.trim() ? addRecipient() : recipients;
    const next: Record<string, string> = {};
    if (!name.trim()) next.name = 'Give the schedule a name';
    if (!reportType) next.reportType = 'Choose a report';
    if (list === null) next.recipients = errors.recipients || 'Check the address';
    else if (!list.length) next.recipients = 'Add at least one e-mail address';
    if (webhookOn && webhookProblem(webhook)) next.webhook = webhookProblem(webhook);
    setErrors(next);
    if (Object.keys(next).length || !list) {
      const firstBad = (Object.keys(FIELD_WORDS) as (keyof typeof fieldRefs)[]).find((k) => next[k]);
      const el = firstBad ? fieldRefs[firstBad].current : null;
      if (el) {
        el.focus();
        el.scrollIntoView?.({ block: 'center' });
      }
      return;
    }
    save.mutate({
      ...(isEdit ? { uuid: schedule!.uuid } : {}),
      name: name.trim(),
      report_type: reportType,
      frequency,
      send_hour: sendHour,
      send_day: frequency === 'daily' ? null : sendDay,
      timezone,
      recipients: list,
      enabled,
      filters: filtersToSave(),
      ...(webhookOn ? { webhook_url: webhook.trim() || null } : {}),
    });
  };

  const filtersToSave = () => {
    const kept: Record<string, unknown> = schedule?.filters && typeof schedule.filters === 'object' ? { ...schedule.filters } : {};
    if (!personOn) return kept;
    delete kept.user_uuids;
    return people.length && PERSON_REPORT_TYPES.has(reportType) ? { ...kept, user_uuids: people } : kept;
  };

  const storedFilters = (schedule?.filters && typeof schedule.filters === 'object' ? Object.entries(schedule.filters) : []).filter(([k]) => !(personOn && k === 'user_uuids'));
  const addable = ((roster.data?.rows || []) as any[]).filter((u) => u?.uuid && !people.includes(String(u.uuid)));

  return (
    <>
      <div className="ab-drw-back" onClick={onClose} aria-hidden="true" />
      <aside className="ab-drw" role="dialog" aria-modal="true" aria-label={isEdit ? 'Edit schedule' : 'New schedule'}>
        <div className="ab-drw-h">
          <h2>{isEdit ? 'Edit schedule' : 'New schedule'}</h2>
          <button type="button" className="ab-btn ghost sm" aria-label="Close" onClick={onClose}>
            <Ic n="x" size={14} />
          </button>
        </div>
        <div className="ab-drw-b">
          <label className="ab-form-row">
            <span>Name</span>
            <input
              ref={fieldRefs.name}
              value={name}
              maxLength={120}
              aria-label="Name"
              aria-invalid={errors.name ? true : undefined}
              placeholder="Weekly queue performance"
              onChange={(e) => {
                setName(e.target.value);
                clearError('name');
              }}
            />
            {errors.name ? <em className="ab-form-err">{errors.name}</em> : null}
          </label>
          <label className="ab-form-row">
            <span>Report</span>
            <select
              ref={fieldRefs.reportType}
              value={reportType}
              onChange={(e) => {
                setReportType(e.target.value);
                clearError('reportType');
              }}
              aria-label="Report"
              aria-invalid={errors.reportType ? true : undefined}
            >
              <option value="">Choose a report</option>
              {lostType ? <option value={lostType}>{lostType} (you can no longer choose this)</option> : null}
              {typeList.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
            {errors.reportType ? <em className="ab-form-err">{errors.reportType}</em> : null}
            {!typeList.length ? <em className="ab-form-hint">The server has not said which reports it can send. Try again in a moment.</em> : null}
          </label>
          <div className="ab-form-grid">
            <label className="ab-form-row">
              <span>How often</span>
              <select value={frequency} onChange={(e) => setFrequency(e.target.value as Schedule['frequency'])} aria-label="How often">
                <option value="daily">Every day</option>
                <option value="weekly">Every week</option>
                <option value="monthly">Every month</option>
              </select>
            </label>
            {frequency === 'weekly' ? (
              <label className="ab-form-row">
                <span>On</span>
                <select value={sendDay} onChange={(e) => setSendDay(Number(e.target.value))} aria-label="Day of the week">
                  {WEEKDAYS.slice(1).map((d, i) => (
                    <option key={d} value={i + 1}>
                      {d}
                    </option>
                  ))}
                </select>
              </label>
            ) : frequency === 'monthly' ? (
              <label className="ab-form-row">
                <span>On day</span>
                <select value={Math.min(sendDay, 28)} onChange={(e) => setSendDay(Number(e.target.value))} aria-label="Day of the month">
                  {MONTH_DAYS.map((d) => (
                    <option key={d} value={d}>
                      {ordinal(d)}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <span />
            )}
            <label className="ab-form-row">
              <span>At</span>
              <select value={sendHour} onChange={(e) => setSendHour(Number(e.target.value))} aria-label="Hour">
                {HOURS.map((h) => (
                  <option key={h} value={h}>
                    {hh(h)}
                  </option>
                ))}
              </select>
            </label>
            <label className="ab-form-row">
              <span>Time zone</span>
              <select value={timezone} onChange={(e) => setTimezone(e.target.value)} aria-label="Time zone">
                {zones.map((z) => (
                  <option key={z} value={z}>
                    {zoneWords(z)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <p className="ab-form-hint">
            {describeSchedule({ frequency, send_day: sendDay, send_hour: sendHour, timezone })}. Each e-mail covers {coverWords(frequency)}.
            {frequency === 'monthly' ? ' Days stop at the 28th so that no month is skipped.' : ''}
          </p>
          <div className="ab-form-row">
            <span>Send to</span>
            <div className="ab-form-inline">
              <input
                ref={fieldRefs.recipients}
                type="email"
                value={draft}
                placeholder="name@company.com"
                aria-label="E-mail address to add"
                aria-invalid={errors.recipients ? true : undefined}
                onChange={(e) => {
                  setDraft(e.target.value);
                  clearError('recipients');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ',') {
                    e.preventDefault();
                    addRecipient();
                  }
                }}
              />
              <button type="button" className="ab-btn" onClick={() => addRecipient()}>
                Add
              </button>
            </div>
            {errors.recipients ? <em className="ab-form-err">{errors.recipients}</em> : null}
            {recipients.length ? (
              <div className="ab-recips" aria-label="Recipients">
                {recipients.map((r) => (
                  <span key={r} className="ab-recip">
                    {r}
                    <button type="button" aria-label={`Remove ${r}`} onClick={() => setRecipients((list) => list.filter((x) => x !== r))}>
                      <Ic n="x" size={11} />
                    </button>
                  </span>
                ))}
              </div>
            ) : null}
            <em className="ab-form-hint">
              Up to {MAX_RECIPIENTS} addresses. The e-mail carries a link to a CSV file (up to 10,000 rows), not an attachment.
            </em>
          </div>
          {personOn ? (
            <div className="ab-form-row" data-testid="schedule-people">
              <span>People</span>
              {people.length ? (
                <div className="ab-recips" aria-label="People in this schedule">
                  {people.map((id) => (
                    <span key={id} className="ab-recip">
                      {names.get(id) || 'A former colleague'}
                      <button type="button" aria-label={`Remove ${names.get(id) || 'this person'}`} onClick={() => setPeople((list) => list.filter((x) => x !== id))}>
                        <Ic n="x" size={11} />
                      </button>
                    </span>
                  ))}
                </div>
              ) : null}
              <select
                value=""
                aria-label="Add a person"
                onChange={(e) => {
                  const id = e.target.value;
                  if (id) setPeople((list) => (list.includes(id) ? list : [...list, id]));
                }}
              >
                <option value="">{people.length ? 'Add another person' : 'Everyone in the report'}</option>
                {addable.map((u) => (
                  <option key={u.uuid} value={u.uuid}>
                    {nameOf(u)}
                  </option>
                ))}
              </select>
              <em className="ab-form-hint">
                {reportType && !PERSON_REPORT_TYPES.has(reportType)
                  ? 'This report is not cut by person (queue, volume and call analytics reports cover everyone), so the people are not sent with it.'
                  : people.length
                    ? 'Only these people’s rows are sent: their calls in the call lists, their figures in the agent reports.'
                    : 'Leave empty to send the report for everyone it covers.'}
              </em>
            </div>
          ) : null}
          {webhookOn ? (
            <label className="ab-form-row">
              <span>Webhook (optional)</span>
              <input
                ref={fieldRefs.webhook}
                type="url"
                value={webhook}
                placeholder="https://hooks.example.com/reports"
                aria-label="Webhook URL"
                aria-invalid={errors.webhook ? true : undefined}
                onChange={(e) => {
                  setWebhook(e.target.value);
                  clearError('webhook');
                }}
              />
              {errors.webhook ? <em className="ab-form-err">{errors.webhook}</em> : null}
              <em className="ab-form-hint">A public https:// address. The server also posts the report’s link here each time it sends the e-mail; leave it empty for e-mail only.</em>
            </label>
          ) : null}
          <div className="ab-form-switch">
            <span>
              <b>Send this schedule</b>
              <em className="ab-form-hint">Off keeps the schedule without sending it.</em>
            </span>
            <button type="button" role="switch" aria-checked={enabled} aria-label="Send this schedule" className="ab-switch" onClick={() => setEnabled((v) => !v)} />
          </div>
          {storedFilters.length ? (
            <p className="ab-form-hint">
              Filters stored with this schedule, kept as they are: {storedFilters.map(([k, v]) => `${k} = ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`).join(', ')}.
            </p>
          ) : null}
          {schedule?.webhook_url && !webhookOn ? (
            <div className="ab-lib-note">
              <Ic n="alert" size={13} />
              <span>
                This schedule also posts to a webhook ({schedule.webhook_url}), set up outside this screen. The server does not pass a webhook through
                when a schedule is saved here, so saving removes it.
              </span>
            </div>
          ) : null}
          {errors.form ? (
            <p className="ab-form-err" role="alert">
              {errors.form}
            </p>
          ) : null}
        </div>
        <div className="ab-drw-f">
          {missing.length ? (
            <p className="ab-form-err ab-drw-fmsg" role="alert" data-testid="schedule-form-missing">
              Fill in: {missing.map((k) => FIELD_WORDS[k]).join(', ')}
            </p>
          ) : null}
          <button type="button" className="ab-btn" onClick={onClose} disabled={save.isPending}>
            Cancel
          </button>
          <button type="button" className="ab-btn pri" onClick={submit} disabled={save.isPending}>
            {save.isPending ? 'Saving' : isEdit ? 'Save changes' : 'Create schedule'}
          </button>
        </div>
      </aside>
    </>
  );
};

/* ---------------------------------------------------------- scheduled tab */

type Pending = { uuid: string; what: 'delete' | 'run' } | null;

const ScheduledTab = ({ onEdit }: { onEdit: (s: Schedule) => void }) => {
  const { isAdmin } = useAnalyticsAccess();
  const queryClient = useQueryClient();
  const types = useScheduleTypes(true);
  const [pending, setPending] = useState<Pending>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const list = useQuery({
    queryKey: ['analyticsReportSchedules'],
    queryFn: listReportSchedules,
    select: (res: any): Schedule[] => {
      const rows = res?.data?.data?.result;
      return Array.isArray(rows) ? rows : [];
    },
    retry: false,
  });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['analyticsReportSchedules'] });

  const run = async (uuid: string, work: () => Promise<unknown>, done: string, failed: string) => {
    setBusy(uuid);
    try {
      await work();
      handleAlert({ text: done, type: 'success' });
      setPending(null);
      await refresh();
    } catch (error: any) {
      handleAlert({ text: errorText(error, failed), type: 'error' });
    } finally {
      setBusy(null);
    }
  };

  const rows = list.data || [];
  const labelOf = (type: string) => types.get(type) || type;

  return (
    <>
      <div className="ab-lib-note info">
        <Ic n="send" size={13} />
        <span>
          The server checks every 15 minutes and e-mails the schedules that are due. The e-mail carries no call details: it links to this page,
          where the CSV downloads once the person has signed in, and only for people who can see all of the company’s calls. A daily e-mail
          covers the 24 hours before it is sent, a weekly one the 7 days before, a monthly one the month before. Only the last send is kept, not
          a history.
          {isAdmin ? '' : ' Only an administrator can create or change a schedule; you can see what is set up.'}
        </span>
      </div>
      {list.isPending ? (
        <p className="ab-muted">Loading scheduled reports</p>
      ) : list.isError ? (
        <EmptyState title="Scheduled reports could not be loaded" icon="alert">
          {errorText(list.error, 'The server did not answer.')} Reading them needs the call reports permission.
        </EmptyState>
      ) : !rows.length ? (
        <EmptyState title="No scheduled reports yet" icon="send">
          {isAdmin
            ? 'Choose New schedule to e-mail a report on its own every day, week or month. You can also start one from a report’s Schedule button under All reports.'
            : 'An administrator can set a report to be e-mailed every day, week or month.'}
        </EmptyState>
      ) : (
        <Panel title="Scheduled reports" right={<span className="ab-muted ab-small">{rows.length}</span>} flush>
          <div className="ab-tw">
            <table className="ab-table ab-lib-tbl">
              <thead>
                <tr>
                  <th>Schedule</th>
                  <th>When</th>
                  <th>Send to</th>
                  <th>Next send</th>
                  <th>Last send</th>
                  <th>On</th>
                  {isAdmin ? <th className="n">Actions</th> : null}
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => {
                  const on = isOn(s);
                  const confirm = pending?.uuid === s.uuid ? pending.what : null;
                  const recips = Array.isArray(s.recipients) ? s.recipients : [];
                  const failed = String(s.last_status || '') === 'failed';
                  return (
                    <tr key={s.uuid} data-testid="schedule-row" className={confirm === 'delete' ? 'confirming' : undefined}>
                      <td className="wrap">
                        <b>{s.name}</b>
                        <span className="ab-sub">
                          {labelOf(s.report_type)} · {String(s.format || 'csv').toUpperCase()}
                        </span>
                        {s.created_by_name ? <span className="ab-sub">Set up by {s.created_by_name}</span> : null}
                      </td>
                      <td className="wrap">
                        {describeSchedule(s)}
                        <span className="ab-sub">Covers {coverWords(s.frequency)}</span>
                      </td>
                      <td className="wrap" title={recips.join(', ')}>
                        {recips[0] || <span className="ab-muted">Nobody</span>}
                        {recips.length > 1 ? <span className="ab-sub">and {recips.length - 1} more</span> : null}
                      </td>
                      <td>
                        {on ? localTime(s.next_run_at) || <span className="ab-muted">Being worked out</span> : <span className="ab-tag">Paused</span>}
                      </td>
                      <td className="wrap">
                        {s.last_run_at ? (
                          <>
                            {localTime(s.last_run_at)}
                            <span className="ab-sub">
                              {failed ? <span className="ab-tag crit">Failed</span> : <span className="ab-tag good">Sent</span>}
                            </span>
                            {failed && s.last_error ? <span className="ab-sub" title={s.last_error}>{s.last_error.slice(0, 90)}</span> : null}
                          </>
                        ) : (
                          <span className="ab-muted">Not sent yet</span>
                        )}
                      </td>
                      <td>
                        <button
                          type="button"
                          role="switch"
                          className="ab-switch"
                          aria-checked={on}
                          aria-label={`${on ? 'Pause' : 'Switch on'} ${s.name}`}
                          title={isAdmin ? (on ? 'Pause this schedule' : 'Start sending again') : 'Only an administrator can change this'}
                          disabled={!isAdmin || busy === s.uuid}
                          onClick={() =>
                            run(
                              s.uuid,
                              () => toggleReportSchedule({ uuid: s.uuid, enabled: !on }),
                              on ? `“${s.name}” is paused.` : `“${s.name}” is on again. The server has worked out its next send.`,
                              'The schedule could not be changed.',
                            )
                          }
                        />
                      </td>
                      {isAdmin ? (
                        <td className="n">
                          {confirm ? (
                            <span className="ab-confirm" role="alert">
                              {confirm === 'delete' ? (
                                <span>
                                  Delete <b>{s.name}</b>? It stops being e-mailed. E-mails already sent are not affected.
                                </span>
                              ) : (
                                <span>
                                  E-mail <b>{s.name}</b> to {recips.length} {recips.length === 1 ? 'address' : 'addresses'} within 15 minutes?
                                  {on ? '' : ' It is paused, so this also switches it back on.'}
                                </span>
                              )}
                              <button type="button" className="ab-btn ghost sm" onClick={() => setPending(null)}>
                                Cancel
                              </button>
                              {confirm === 'delete' ? (
                                <button
                                  type="button"
                                  className="ab-btn danger sm"
                                  disabled={busy === s.uuid}
                                  onClick={() => run(s.uuid, () => deleteReportSchedule({ uuid: s.uuid }), 'Schedule deleted.', 'The schedule could not be deleted.')}
                                >
                                  Delete
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  className="ab-btn pri sm"
                                  disabled={busy === s.uuid}
                                  onClick={() =>
                                    run(
                                      s.uuid,
                                      () => runReportScheduleNow({ uuid: s.uuid }),
                                      'Queued. It will be e-mailed within the next 15 minutes.',
                                      'The schedule could not be queued.',
                                    )
                                  }
                                >
                                  Send now
                                </button>
                              )}
                            </span>
                          ) : (
                            <span className="ab-lib-row-acts">
                              <button type="button" className="ab-btn sm" onClick={() => setPending({ uuid: s.uuid, what: 'run' })}>
                                <Ic n="send" size={12} />
                                Run now
                              </button>
                              <button type="button" className="ab-btn sm" onClick={() => onEdit(s)}>
                                Edit
                              </button>
                              <button
                                type="button"
                                className="ab-btn ghost sm danger-t"
                                aria-label={`Delete ${s.name}`}
                                onClick={() => setPending({ uuid: s.uuid, what: 'delete' })}
                              >
                                <Ic n="trash" size={13} />
                              </button>
                            </span>
                          )}
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </>
  );
};

/* ------------------------------------------------------------ exports tab */

const ExportsTab = () => {
  const store = useAnalyticsStore();
  const navigate = useNavigate();
  const [clearing, setClearing] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const list = store.exports;
  const linkOf = (e: ExportRecord) => (e.query ? `${e.path}?${e.query}` : e.path);

  const work = async (id: string, fn: () => Promise<void>, done: string) => {
    setBusy(id);
    try {
      await fn();
      handleAlert({ text: done, type: 'success' });
      setClearing(false);
    } catch (error: any) {
      handleAlert({ text: error?.message || 'The list could not be changed.', type: 'error' });
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <div className="ab-lib-note">
        <Ic n="dl" size={13} />
        <span>
          CSV files exported from Analytics pages with your account, newest first (the last 20). The files are made in your browser, so the server keeps
          no copy. <b>Export again</b> opens the report with the same filters and makes a new file with the figures as they are now; a relative range
          such as “Last 7 Days” is counted from today.
        </span>
      </div>
      {store.loading ? (
        <p className="ab-muted">Loading your exports</p>
      ) : !list.length ? (
        <EmptyState title="No exports yet" icon="dl">
          Choose <b>Export</b> at the top of a report page. Each file you make is listed here, so you can make it again with the same filters.
        </EmptyState>
      ) : (
        <Panel
          title="Recent exports"
          right={
            clearing ? (
              <span className="ab-confirm" role="alert">
                <span>Clear the whole list? The files you saved are not touched.</span>
                <button type="button" className="ab-btn ghost sm" onClick={() => setClearing(false)}>
                  Cancel
                </button>
                <button type="button" className="ab-btn danger sm" disabled={busy === 'all'} onClick={() => work('all', store.clearExports, 'List cleared.')}>
                  Clear
                </button>
              </span>
            ) : (
              <button type="button" className="ab-btn ghost sm" onClick={() => setClearing(true)}>
                Clear list
              </button>
            )
          }
          flush
        >
          <div className="ab-tw">
            <table className="ab-table ab-lib-tbl">
              <thead>
                <tr>
                  <th>Report</th>
                  <th>Filters</th>
                  <th className="n">Rows</th>
                  <th>File</th>
                  <th>Exported</th>
                  <th className="n">Actions</th>
                </tr>
              </thead>
              <tbody>
                {list.map((e) => (
                  <tr key={e.id} data-testid="export-row">
                    <td className="wrap">
                      <b>{e.name}</b>
                    </td>
                    <td className="ab-muted wrap">{describeQuery(e.query)}</td>
                    <td className="n">{Number(e.rows || 0).toLocaleString('en-GB')}</td>
                    <td className="ab-muted ab-small wrap">{e.file}</td>
                    <td className="ab-small">{localTime(e.at)}</td>
                    <td className="n">
                      <span className="ab-lib-row-acts">
                        <Link to={linkOf(e)} className="ab-btn sm">
                          Open
                        </Link>
                        <button type="button" className="ab-btn pri sm" onClick={() => navigate(linkOf(e), { state: { exportAgain: true } })}>
                          <Ic n="dl" size={12} />
                          Export again
                        </button>
                        <button
                          type="button"
                          className="ab-btn ghost sm"
                          aria-label={`Remove ${e.name} from the list`}
                          disabled={busy === e.id}
                          onClick={() => work(e.id, () => store.removeExport(e.id), 'Removed from the list.')}
                        >
                          <Ic n="x" size={12} />
                        </button>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}
    </>
  );
};

/* ------------------------------------------------- the e-mail's report link */

type FileState =
  | { phase: 'working' }
  | { phase: 'done'; fileName: string }
  | { phase: 'refused'; status: number; message: string };

/* ?file=<id> from a scheduled report e-mail: the download, once, through the
   signed-in media route; a plain message when it is gone or not this person's. */
const ReportFileNotice = ({ fileId, onClose }: { fileId: string; onClose: () => void }) => {
  const { user } = useUser() as any;
  const company = String(user?.company_info?.uuid || '');
  const valid = isReportFileId(fileId);
  const [state, setState] = useState<FileState>(
    valid ? { phase: 'working' } : { phase: 'refused', status: 404, message: 'This is not a link to a scheduled report. Open the link from the e-mail again.' },
  );
  const started = useRef('');
  const fetchIt = async () => {
    setState({ phase: 'working' });
    const outcome = await downloadReportFile(company, fileId);
    setState(outcome.ok ? { phase: 'done', fileName: outcome.fileName } : { phase: 'refused', status: outcome.status, message: outcome.message });
  };
  useEffect(() => {
    if (!valid || !company || started.current === fileId) return;
    started.current = fileId;
    void fetchIt();
  }, [valid, company, fileId]);

  const refused = state.phase === 'refused';
  return (
    <div
      className={`ab-lib-note ab-report-file ${refused ? 'warn' : 'info'}`}
      role={refused ? 'alert' : 'status'}
      aria-live="polite"
      data-testid="report-file-notice"
    >
      <Ic n={refused ? 'alert' : state.phase === 'done' ? 'check' : 'dl'} size={13} />
      <span className="ab-report-file-text">
        {state.phase === 'working' ? 'Getting your scheduled report' : null}
        {state.phase === 'done' ? (
          <>
            Your scheduled report has downloaded as <b>{state.fileName}</b>. It holds call details, so keep it somewhere safe.
          </>
        ) : null}
        {refused ? state.message : null}
      </span>
      <span className="ab-report-file-actions">
        {state.phase === 'done' ? (
          <button type="button" className="ab-btn sm" onClick={() => void fetchIt()}>
            Download again
          </button>
        ) : null}
        {refused && valid && ![401, 403, 404].includes(state.status) ? (
          <button type="button" className="ab-btn sm" onClick={() => void fetchIt()}>
            Try again
          </button>
        ) : null}
        <button type="button" className="ab-btn ghost sm" aria-label="Close this message" onClick={onClose}>
          <Ic n="x" size={12} />
        </button>
      </span>
    </div>
  );
};

/* ------------------------------------------------------------------ page */

const TABS = ['scheduled', 'exports'] as const;

const LibScheduledPage = () => {
  const { isAdmin } = useAnalyticsAccess();
  const store = useAnalyticsStore();
  const [tab, setTab] = useTab(TABS, 'scheduled');
  const [params, setParams] = useSearchParams();
  const types = useScheduleTypes(true);
  const [drawer, setDrawer] = useState<{ schedule: Schedule | null; type?: string } | null>(null);

  /* A scheduled report e-mail links here with ?file=<id>. */
  const fileId = params.get('file');
  const closeFile = () => {
    const p = new URLSearchParams(params);
    p.delete('file');
    setParams(p, { replace: true });
  };

  /* All reports › Schedule opens here with ?new=<report type>. */
  const wanted = params.get('new');
  useEffect(() => {
    if (!wanted) return;
    if (isAdmin) setDrawer({ schedule: null, type: wanted });
    const p = new URLSearchParams(params);
    p.delete('new');
    setParams(p, { replace: true });
  }, [wanted]); // eslint-disable-line react-hooks/exhaustive-deps

  const { data: count } = useQuery({
    queryKey: ['analyticsReportSchedules'],
    queryFn: listReportSchedules,
    select: (res: any) => {
      const rows = res?.data?.data?.result;
      return Array.isArray(rows) ? rows.length : undefined;
    },
    retry: false,
  });

  return (
    <div className="ab-page ab-sched-page">
      <PageHead
        title="Scheduled & exports"
        sub="Reports the server e-mails on a schedule, and the files you exported."
        actions={
          isAdmin && tab === 'scheduled' ? (
            <button type="button" className="ab-btn pri" onClick={() => setDrawer({ schedule: null })}>
              <Ic n="plus" size={13} />
              New schedule
            </button>
          ) : null
        }
      />
      <TabBar
        tabs={[
          { key: 'scheduled' as const, label: 'Scheduled reports', count },
          { key: 'exports' as const, label: 'Recent exports', count: store.loading ? undefined : store.exports.length },
        ]}
        value={tab}
        onChange={setTab}
      />
      {fileId !== null ? <ReportFileNotice key={fileId} fileId={fileId} onClose={closeFile} /> : null}
      {tab === 'scheduled' ? <ScheduledTab onEdit={(schedule) => setDrawer({ schedule })} /> : <ExportsTab />}
      {drawer ? (
        <ScheduleDrawer
          key={drawer.schedule?.uuid || 'new'}
          schedule={drawer.schedule}
          initialType={drawer.type}
          types={types}
          onClose={() => setDrawer(null)}
        />
      ) : null}
    </div>
  );
};

export default LibScheduledPage;
