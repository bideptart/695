import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Link, useBlocker } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Info, Lock, RotateCcw } from 'lucide-react';
import { Ic } from '@/components/mcm/icons';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useCompanyFeatures } from '@/hooks/rbac';
import { useCompanyTimeZone } from '@/hooks/use-company-time-zone';
import { useUser } from '@/hooks/use-user';
import { personalTimeZone } from '@/lib/company-time-zone';
import { describeRequestError, isVersionConflict, saveSection } from '@/lib/company-settings-api';
import { queueKeyOf, serviceLevelTargetOf } from '@/lib/queue-service-target';
import { handleAlert } from '@/lib/utils';
import { callQueueList } from '@/services/api';
import { QUEUES_PATH } from '@/pages/admin-settings/phone-systems/call-queue/queue-tabs';
import {
  ANALYTICS_TARGETS_QUERY_KEY,
  ANALYTICS_TARGETS_SECTION,
  ANALYTICS_TARGET_DEFAULTS,
  ANALYTICS_TARGET_LIMITS,
  checkTarget,
  useAnalyticsTargets,
  type AnalyticsTargets,
  type TargetKey,
} from '../data/targets';
import { EmptyState, PageHead, Panel } from '../kit/ui';
import './set-definitions.css';

/**
 * Analytics › Settings › Targets & settings.
 *
 * The goals and thresholds the Analytics pages judge figures against, saved
 * once for the company (company-settings section `analytics_targets`, read
 * everywhere through data/targets.ts). Only the account owner (ADMIN) may
 * save - tenant-api refuses anyone else; everyone who can open the page reads.
 *
 * A queue's own service-level goal and short-abandon floor stay on the queue:
 * this page lists them and links to the queue's settings.
 */

type Field = {
  key: TargetKey;
  label: string;
  unit: string;
  hint: string;
  tip?: string;
};

const FIELDS: Record<'sl' | 'quality' | 'captain' | 'workforce', Field[]> = {
  sl: [
    {
      key: 'nearGoalPts',
      label: 'Near-goal band',
      unit: 'points',
      hint: 'Under a goal by this much or less shows amber; further under shows red.',
      tip: 'Every goal meter and status pill uses it: service level, solved by AI, the Overview cards and dashboards.',
    },
  ],
  quality: [
    {
      key: 'mosGood',
      label: 'Good call from',
      unit: 'MOS',
      hint: 'An average at or above this is on track.',
      tip: 'MOS is the 1 to 4.5 sound score the switch works out for each call.',
    },
    {
      key: 'mosPoor',
      label: 'Poor call below',
      unit: 'MOS',
      hint: 'A call under this is poor; an average under it is act now.',
    },
  ],
  captain: [
    {
      key: 'captainSolvedGoalPct',
      label: 'Solved by AI goal',
      unit: '%',
      hint: 'Chats and calls an assistant finishes without a person.',
      tip: 'Captain Live, Assistants, Voice AI calls, Chat and the Overview card judge against it.',
    },
  ],
  workforce: [
    {
      key: 'adherenceGoalPct',
      label: 'Adherence goal',
      unit: '%',
      hint: 'Share of scheduled time spent in the scheduled activity.',
    },
    {
      key: 'outOfAdherenceMinutes',
      label: 'Out-of-adherence alert after',
      unit: 'minutes',
      hint: 'How long an agent may be off schedule before it is flagged.',
    },
    {
      key: 'occupancyTargetPct',
      label: 'Occupancy target',
      unit: '%',
      hint: 'Share of available time spent on calls and wrap-up.',
    },
  ],
};

const ALL_FIELDS = Object.values(FIELDS).flat();
const LABEL_OF = Object.fromEntries(ALL_FIELDS.map((f) => [f.key, f.label])) as Record<TargetKey, string>;
const KEYS = Object.keys(ANALYTICS_TARGET_DEFAULTS) as TargetKey[];

type Draft = Record<TargetKey, string>;

const fmtValue = (key: TargetKey, v: number) => (ANALYTICS_TARGET_LIMITS[key].step < 1 ? v.toFixed(1) : String(v));
const toDraft = (t: AnalyticsTargets): Draft => Object.fromEntries(KEYS.map((k) => [k, fmtValue(k, t[k])])) as Draft;

/* The first thing wrong with a field, as a sentence; '' when it is fine. */
const problemOf = (key: TargetKey, draft: Draft): string => {
  const { min, max, step } = ANALYTICS_TARGET_LIMITS[key];
  const text = draft[key].trim();
  if (text === '') return 'Enter a value.';
  const n = Number(text);
  const range = `${fmtValue(key, min)} to ${fmtValue(key, max)}`;
  if (!Number.isFinite(n) || n < min || n > max) return `Enter ${range}.`;
  if (step >= 1 && !Number.isInteger(n)) return `Enter a whole number, ${range}.`;
  if (key === 'mosPoor' && n >= Number(draft.mosGood)) return 'Must be below the good-call score.';
  return '';
};

const InfoTip = ({ text, label }: { text: string; label: string }) => (
  <Tooltip>
    <TooltipTrigger asChild>
      <button type="button" className="ab-set-info" aria-label={`About ${label}`}>
        <Info size={13} aria-hidden />
      </button>
    </TooltipTrigger>
    <TooltipContent className="mcm-infotip">{text}</TooltipContent>
  </Tooltip>
);

const FieldRow = ({
  field,
  draft,
  saved,
  canEdit,
  error,
  onChange,
}: {
  field: Field;
  draft: Draft;
  saved: AnalyticsTargets;
  canEdit: boolean;
  error: string;
  onChange: (key: TargetKey, value: string) => void;
}) => {
  const { key, label, unit, hint, tip } = field;
  const lim = ANALYTICS_TARGET_LIMITS[key];
  const def = fmtValue(key, ANALYTICS_TARGET_DEFAULTS[key]);
  const changed = Number(draft[key]) !== saved[key] || draft[key].trim() === '';
  const id = `ab-set-${key}`;
  return (
    <div className={`ab-set-row${changed ? ' changed' : ''}`} data-field={key}>
      <div className="ab-set-txt">
        <span className="ab-set-l">
          <label htmlFor={id}>{label}</label>
          {tip ? <InfoTip text={tip} label={label} /> : null}
        </span>
        <small id={`${id}-h`}>{error ? <span className="ab-set-err">{error}</span> : hint}</small>
      </div>
      <div className="ab-set-ctl">
        <span className={`ab-set-in${error ? ' bad' : ''}${canEdit ? '' : ' ro'}`}>
          <input
            id={id}
            type="number"
            inputMode="decimal"
            min={lim.min}
            max={lim.max}
            step={lim.step}
            value={draft[key]}
            readOnly={!canEdit}
            aria-invalid={error ? true : undefined}
            aria-describedby={`${id}-h`}
            onChange={(e) => onChange(key, e.target.value)}
          />
          <span>{unit}</span>
        </span>
        {canEdit && draft[key] === def ? (
          <span className="ab-set-reset is-default" title="This is the default">
            Default
          </span>
        ) : canEdit ? (
          <button
            type="button"
            className="ab-set-reset"
            title={`Default ${def} ${unit}`}
            aria-label={`Reset ${label} to default (${def} ${unit})`}
            onClick={() => onChange(key, def)}
          >
            <RotateCcw size={12} aria-hidden />
            <span>Default {def}</span>
          </button>
        ) : null}
      </div>
    </div>
  );
};

/* Read-only: each queue's own goal, edited on the queue. */
const QueueGoals = () => {
  /* Campaign queues too (include_campaign; a server without it ignores the
     flag and answers phone queues only, as before). Its own cache key: the
     live contact-centre hook keeps the phone-queue list. */
  const { data: queues = [], isPending, isError } = useQuery({
    queryKey: ['analyticsGoalQueueList'],
    queryFn: () => callQueueList({ page: 1, limit: 200, filters: [], search: '', include_campaign: true } as any),
    select: (res: any) => (res?.data?.data?.result?.rows || []) as any[],
  });
  if (isPending) return <p className="ab-small ab-muted ab-set-pad">Loading queues…</p>;
  if (isError) return <p className="ab-small ab-muted ab-set-pad">The queue list did not load. Reload the page to try again.</p>;
  if (!queues.length)
    return (
      <EmptyState title="No queues yet" icon="list">
        Each queue’s goal shows here once a queue exists.
      </EmptyState>
    );
  return (
    <div className="ab-tw">
      <table className="ab-table ab-set-q">
        <thead>
          <tr>
            <th>Queue</th>
            <th>Service-level goal</th>
            <th>Short abandons</th>
            <th>
              <span className="sr-only">Edit</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {queues.map((row: any, i: number) => {
            const t = serviceLevelTargetOf(row);
            const key = queueKeyOf(row);
            const campaign = String(row?.type ?? '').toUpperCase() === 'CAMPAIGN';
            return (
              <tr key={key || i}>
                <td>
                  <b>{row.name || 'Untitled queue'}</b>
                </td>
                <td>
                  {t.percent != null ? `${t.percent}% within ${t.seconds} s` : <span className="ab-muted">No goal · measured at {t.seconds} s</span>}
                </td>
                <td>Under {t.shortAbandonSeconds} s left out</td>
                <td className="ab-set-qa">
                  {campaign ? (
                    <span className="ab-muted ab-small">Set by its campaign</span>
                  ) : key ? (
                    <Link to={`${QUEUES_PATH}/${key}/routing`} className="ab-lk">
                      Edit in queue settings
                    </Link>
                  ) : null}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};

const HOW: [string, string][] = [
  ['Service level', 'Calls answered within the queue’s seconds, of calls answered plus abandoned.'],
  ['Abandoned', 'A queue caller who hung up before an agent answered.'],
  ['Short abandon', 'A hang-up quicker than the queue’s floor; left out of both figures above.'],
  ['Average handle', 'Talk, hold and wrap-up time, per call handled.'],
  ['MOS', 'The switch’s 1 to 4.5 sound score for a call, from loss, delay and jitter.'],
  ['Solved by AI', 'Chats and calls an assistant finished without handing over to a person.'],
  ['Adherence', 'Time in the scheduled activity, of all scheduled time.'],
  ['Occupancy', 'Time on calls and wrap-up, of time signed in and available.'],
];

const LeaveDialog = ({ count, onStay, onLeave }: { count: number; onStay: () => void; onLeave: () => void }) => {
  const stay = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    stay.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onStay();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onStay]);
  return (
    <div className="ab-set-ov" role="presentation" onClick={onStay}>
      <div className="ab-set-dlg" role="alertdialog" aria-modal="true" aria-labelledby="ab-set-dlg-t" onClick={(e) => e.stopPropagation()}>
        <h2 id="ab-set-dlg-t">Leave without saving?</h2>
        <p>{count === 1 ? 'One change' : `${count} changes`} to the targets will be lost.</p>
        <div className="ab-set-dlg-a">
          <button type="button" className="ab-btn" onClick={onLeave}>
            Discard and leave
          </button>
          <button type="button" className="ab-btn pri" ref={stay} onClick={onStay}>
            Keep editing
          </button>
        </div>
      </div>
    </div>
  );
};

const Section = ({ title, id, children }: { title: string; id: string; children: ReactNode }) => (
  <Panel title={title} id={id} flush>
    {children}
  </Panel>
);

const browserZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {
    return '';
  }
};

/* Asia/Calcutta is the old name some browsers still report for Asia/Kolkata. */
const zoneName = (tz: string) => (tz === 'Asia/Calcutta' ? 'Asia/Kolkata' : tz);

const SetDefinitionsPage = () => {
  const { IS_ADMIN } = useCompanyFeatures();
  const canEdit = Boolean(IS_ADMIN);
  const queryClient = useQueryClient();
  const { targets: saved, ready, stored, version, failed } = useAnalyticsTargets();

  const [draft, setDraft] = useState<Draft>(() => toDraft(saved));
  const [touched, setTouched] = useState(false);
  /* Until the person types, the form follows what is stored. */
  useEffect(() => {
    if (!touched) setDraft(toDraft(saved));
  }, [saved, touched]);

  const errors = useMemo(() => Object.fromEntries(KEYS.map((k) => [k, problemOf(k, draft)])) as Record<TargetKey, string>, [draft]);
  const changedKeys = KEYS.filter((k) => Number(draft[k]) !== saved[k] || draft[k].trim() === '');
  const dirty = canEdit && changedKeys.length > 0;
  const invalid = KEYS.some((k) => errors[k]);

  const onChange = (key: TargetKey, value: string) => {
    setTouched(true);
    setDraft((d) => ({ ...d, [key]: value }));
  };
  const discard = () => {
    setDraft(toDraft(saved));
    setTouched(false);
  };

  const { mutate: save, isPending: saving } = useMutation({
    mutationFn: () => {
      const values = Object.fromEntries(KEYS.map((k) => [k, checkTarget(k, draft[k]) as number])) as AnalyticsTargets;
      /* A save replaces the section: keys this screen does not know are kept. */
      return saveSection({
        section: ANALYTICS_TARGETS_SECTION,
        settings: { ...(stored || {}), ...values },
        ...(typeof version === 'number' ? { version } : {}),
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ANALYTICS_TARGETS_QUERY_KEY });
      setTouched(false);
      handleAlert({ type: 'success', text: 'Targets saved. Every Analytics page now uses them.' });
    },
    onError: (error: any) => {
      if (isVersionConflict(error)) {
        handleAlert({ type: 'error', text: 'Someone else saved these targets first. Their values are loaded; make your change again.' });
        setTouched(false);
        queryClient.invalidateQueries({ queryKey: ANALYTICS_TARGETS_QUERY_KEY });
        return;
      }
      handleAlert({ type: 'error', text: `Targets not saved. ${describeRequestError(error)}` });
    },
  });

  const canSave = dirty && !invalid && !saving && ready;
  const canDiscard = dirty && !saving;

  /* Unsaved changes: ask before leaving the page or closing the tab. */
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const rows = (list: Field[]) => (
    <div className="ab-set-rows">
      {list.map((f) => (
        <FieldRow
          key={f.key}
          field={f}
          draft={draft}
          saved={saved}
          canEdit={canEdit && ready}
          error={canEdit ? errors[f.key] : ''}
          onChange={onChange}
        />
      ))}
    </div>
  );

  const mosMoved = saved.mosGood !== ANALYTICS_TARGET_DEFAULTS.mosGood || saved.mosPoor !== ANALYTICS_TARGET_DEFAULTS.mosPoor;
  const tz = zoneName(browserZone());
  const company = useCompanyTimeZone();
  const { user } = useUser();
  const companyZone = company.source === 'company' ? zoneName(company.timeZone) : '';
  const regional = zoneName(personalTimeZone(user));

  return (
    <div className={`ab-page ab-set${canEdit ? ' has-bar' : ''}`}>
      <PageHead title="Targets & settings" sub="The goals and thresholds Analytics judges figures against, for the whole company." />

      {!canEdit ? (
        <div className="ab-set-note" role="note">
          <Lock size={14} aria-hidden />
          Only the account owner can change these. You are seeing what is set.
        </div>
      ) : null}
      {failed ? (
        <div className="ab-set-note warn" role="alert">
          <Ic n="alert" size={14} />
          The saved targets could not be read, so the defaults are shown.
          <button type="button" className="ab-btn sm" onClick={() => queryClient.invalidateQueries({ queryKey: ANALYTICS_TARGETS_QUERY_KEY })}>
            Try again
          </button>
        </div>
      ) : null}

      <Section title="Service level" id="service-level">
        {rows(FIELDS.sl)}
        <div className="ab-set-sub">
          <h4>Goal by queue</h4>
          <small>Each queue sets its own goal and short-abandon floor in its settings.</small>
        </div>
        <QueueGoals />
      </Section>

      <div className="ab-cols2 ab-set-cols">
        <Section title="Call quality" id="call-quality">
          {rows(FIELDS.quality)}
          {mosMoved ? <p className="ab-set-foot">The server’s poor-call count on Call quality still uses 4.0 and 3.6; that page labels it so.</p> : null}
        </Section>
        <Section title="Captain" id="captain">
          {rows(FIELDS.captain)}
        </Section>
      </div>

      <Section title="Workforce" id="workforce">
        {rows(FIELDS.workforce)}
      </Section>

      <Section title="Reports" id="reports">
        <div className="ab-set-rows">
          <div className="ab-set-row ro">
            <div className="ab-set-txt">
              <span className="ab-set-l">Time zone</span>
              <small data-testid="set-time-zone-rule">
                {/* What the code does: call, queue, message and Captain reports send this browser's zone with the dates
                    (kit/range.ts body.tz = handleDate's BROWSER_TIMEZONE) and tenant-api counts in the zone it is
                    sent (helpers/callReports.js reads body.tz); Workforce, a person's Today and Workforce tabs and
                    Agent performance › Day and Breaks send the company zone (useWfClock / useCompanyTimeZone) to
                    campaign-api's agent-day reports. */}
                {`Call, queue, message and Captain reports count days and hours in this browser’s zone (${tz || 'not known'}): the browser sends it with the dates and the server counts in the zone it is sent. Workforce (schedules, adherence, breaks and a person’s duty) and Agent performance › Day and Breaks count in ${
                  companyZone ? `the company’s zone (${companyZone})` : `${zoneName(company.timeZone)} (${company.source === 'personal' ? 'your regional setting; no company zone is set' : 'this browser; no company zone is set'})`
                }${companyZone ? ', so everyone reads the same day' : ''}.`}
                {regional && regional !== tz ? ` Your regional setting is ${regional}.` : ''}
              </small>
            </div>
            <div className="ab-set-ctl">
              <b className="ab-set-ro" data-testid="set-time-zone">
                {`Company: ${company.isPending ? 'Loading' : companyZone || 'Not set'} · Yours: ${tz || 'Not known'}`}
              </b>
            </div>
          </div>
        </div>
        <details className="ab-set-how">
          <summary>How figures are counted</summary>
          <dl>
            {HOW.map(([t, d]) => (
              <div key={t}>
                <dt>{t}</dt>
                <dd>{d}</dd>
              </div>
            ))}
          </dl>
        </details>
      </Section>

      {canEdit ? (
        <div className={`ab-set-bar${dirty ? ' on' : ''}`} role="region" aria-label="Save changes">
          <span className="ab-set-bar-t" aria-live="polite">
            {!ready
              ? 'Loading the saved targets…'
              : dirty
                ? invalid
                  ? 'Fix the highlighted value to save.'
                  : `${changedKeys.length === 1 ? 'One unsaved change' : `${changedKeys.length} unsaved changes`}: ${changedKeys.map((k) => LABEL_OF[k]).join(', ')}`
                : 'No unsaved changes.'}
          </span>
          {/* aria-disabled, not disabled: index.css greys every disabled
              button with a layered !important, which no page rule can undo in dark mode. */}
          <button type="button" className="ab-btn" aria-disabled={!canDiscard} onClick={() => canDiscard && discard()}>
            Discard
          </button>
          <button type="button" className="ab-btn pri" aria-disabled={!canSave} onClick={() => canSave && save()}>
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      ) : null}

      {blocker.state === 'blocked' ? (
        <LeaveDialog count={changedKeys.length} onStay={() => blocker.reset?.()} onLeave={() => blocker.proceed?.()} />
      ) : null}
    </div>
  );
};

export default SetDefinitionsPage;
