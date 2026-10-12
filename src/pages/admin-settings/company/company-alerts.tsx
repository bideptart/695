import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Clock, Filter, List, Pencil, Plus, RefreshCw, Trash2, Users } from 'lucide-react';
import Loader from '@/components/custom/loader';
import { useGetQueueList } from '@/hooks/common';
import { useUser } from '@/hooks/use-user';
import { handleAlert } from '@/lib/utils';
import {
  QUEUE_ALERT_MAX_RULES,
  QUEUE_ALERT_METRICS,
  QUEUE_ALERT_OPERATORS,
  QUEUE_ALERT_WINDOWS,
  QueueAlertEvent,
  QueueAlertMetric,
  QueueAlertRule,
  blankQueueAlertRule,
  describeQueueAlertRecipients,
  describeQueueAlertRule,
  describeWhen,
  formatQueueAlertValue,
  metricInfo,
  normaliseQueueAlertRules,
  queueAlertRuleProblem,
  splitAddresses,
} from '@/lib/queue-alerts';
import { listQueueAlertHistory, listQueueAlertRules, saveQueueAlertRules } from '@/services/api';
import {
  CrBanner,
  CrCard,
  CrEmpty,
  CrField,
  CrGlance,
  CrPill,
  CrSection,
  CrSkeleton,
  CrStatus,
  CrToggle,
  useSaveUnit,
  type CrTone,
  type UnitChange,
} from './rules-kit';
import { CrcDrawer, CrcModal, onOff, useCrcConfirm, useDraft } from './crc-shared';

/* Company › Alerts.
 *
 * Who gets told when a queue is in trouble. One rule type today - Queue - and
 * the type is shown as a chip so a second kind (say, billing) has a place to
 * go without the screen changing shape. A rule reads as a sentence: "Service
 * level drops below 80% over the last 15 minutes on Sales", then who hears
 * about it and how. The server judges the rules every five minutes, sends one
 * email per new breach, and lists what it sent below the rules.
 *
 * All six things to watch are measured; the two "right now" ones are read off
 * the phone switch at each check (since 15 Sep 2026). A metric the server
 * cannot measure would be listed greyed with the reason rather than hidden.
 *
 * Laid out as the owner's prototype (12 Oct 2026): glance tiles, a rule table
 * with a details drawer, a rule builder dialog, and the recent alerts with
 * filters. Built from what the alert-rule API stores: the prototype's 30-minute
 * window and its "pick people from the directory" are not offered (the server
 * keeps 5, 15 or 60 minutes, and addresses rather than people), and a webhook
 * is shown as coming soon - the server's validator drops `webhook_url` on save
 * today, so an address typed here would never be kept. */

export const QUEUE_ALERT_RULES_QUERY_KEY = ['queueAlertRules'];
export const QUEUE_ALERT_HISTORY_QUERY_KEY = ['queueAlertHistory'];

const unwrap = (res: any) => res?.data?.data?.result ?? res?.data?.result ?? res?.data ?? {};

type Draft = QueueAlertRule & { emailsText: string; phonesText: string };

const toDraft = (rule: QueueAlertRule): Draft => ({
  ...rule,
  emailsText: rule.recipients.emails.join(', '),
  phonesText: rule.recipients.phones.join(', '),
});

const fromDraft = (draft: Draft): QueueAlertRule => {
  const { emailsText, phonesText, ...rest } = draft;
  return {
    ...rest,
    recipients: {
      mode: rest.recipients.mode,
      emails: splitAddresses(emailsText),
      phones: splitAddresses(phonesText),
    },
  };
};

const OP_SIGN: Record<string, string> = { '<': '<', '<=': '≤', '>': '>', '>=': '≥' };

/* "Service level < 80% · 15 min" for the table. */
const shortTrigger = (r: QueueAlertRule) => {
  const info = metricInfo(r.metric);
  if (!info) return r.metric;
  const unit =
    info.unit === 'percent'
      ? '%'
      : info.unit === 'seconds'
        ? ' s'
        : info.unit === 'calls'
          ? ' calls'
          : ' agents';
  const base = `${info.label} ${OP_SIGN[r.operator] || r.operator} ${r.threshold}${unit}`;
  return info.needs_calls ? `${base} · ${r.window_minutes} min` : `${base} · live`;
};

const howText = (r: QueueAlertRule) =>
  [r.channel.email ? 'Email' : null, r.channel.sms ? 'Text message' : null]
    .filter(Boolean)
    .join(', ') || 'Nothing selected';

/* What became of one history row, in the words the table shows. */
type EventStatus = 'sent' | 'partial' | 'failed' | 'recovered';
const eventStatus = (ev: QueueAlertEvent): EventStatus => {
  if (ev.status === 'recovered') return 'recovered';
  const sent = (ev.email_sent || 0) + (ev.sms_sent || 0);
  if (ev.delivery_error) return sent ? 'partial' : 'failed';
  return sent ? 'sent' : 'failed';
};
const STATUS_WORDS: Record<EventStatus, [string, CrTone]> = {
  sent: ['Sent', 'info'],
  partial: ['Sent, with errors', 'warn'],
  failed: ['Not delivered', 'danger'],
  recovered: ['Back to normal', 'ok'],
};

const deliveryText = (ev: QueueAlertEvent) => {
  if (ev.status !== 'breached') return '—';
  const parts = [];
  if (ev.email_sent) parts.push(`${ev.email_sent} email${ev.email_sent === 1 ? '' : 's'}`);
  if (ev.sms_sent) parts.push(`${ev.sms_sent} text${ev.sms_sent === 1 ? '' : 's'}`);
  return parts.join(', ') || 'Nobody reached';
};

const eventQueues = (ev: QueueAlertEvent) =>
  ev.queue_names?.length ? ev.queue_names.join(', ') : 'All queues';

const formatTime = (iso: string) => {
  const t = new Date(iso);
  if (!Number.isFinite(t.getTime())) return '';
  return t.toLocaleString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const CompanyAlerts = () => {
  const queryClient: any = useQueryClient();
  const { user = {} }: any = useUser();
  const isAdmin = String(user?.user_info?.role || '').toUpperCase() === 'ADMIN';
  const [confirm, confirmElement] = useCrcConfirm();

  const rulesQuery = useQuery({
    queryKey: QUEUE_ALERT_RULES_QUERY_KEY,
    queryFn: () => listQueueAlertRules(),
    staleTime: 60 * 1000,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const historyQuery = useQuery({
    queryKey: QUEUE_ALERT_HISTORY_QUERY_KEY,
    queryFn: () => listQueueAlertHistory({ limit: 50 }),
    refetchInterval: 60 * 1000,
    refetchOnWindowFocus: false,
    retry: false,
  });
  const { data: queueRows = [] } = useGetQueueList({ filters: [], search: '' });

  const saved = useMemo(
    () => normaliseQueueAlertRules(unwrap(rulesQuery.data)?.rules),
    [rulesQuery.data],
  );
  const version: number | undefined = unwrap(rulesQuery.data)?.version ?? undefined;
  const history: QueueAlertEvent[] = useMemo(
    () => unwrap(historyQuery.data)?.rows || [],
    [historyQuery.data],
  );
  const queueNames = useMemo(() => {
    const map: Record<string, string> = {};
    /* The queue list is Mongo documents keyed by `_id`, and `_id` is also the id
       the alert server scopes a rule by (QueueAlertService loads queues by
       `_id`). Keying on `uuid` here left the picker empty on every tenant and
       said "No queues found" over three live queues. */
    (queueRows as any[]).forEach((row) => {
      const id = row?._id ?? row?.uuid;
      if (id) map[String(id)] = String(row?.name || 'Untitled queue');
    });
    return map;
  }, [queueRows]);

  const {
    draft: rules,
    setDraft: setRules,
    baseline,
    dirty,
    markSaved,
    discard,
  } = useDraft<QueueAlertRule[]>(saved);
  const [editing, setEditing] = useState<Draft | null>(null);
  const [opened, setOpened] = useState<string>('');
  const [problem, setProblem] = useState<string | null>(null);
  const [details, setDetails] = useState<string | null>(null);
  const [queueFilter, setQueueFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | EventStatus>('all');

  const serverMissing = rulesQuery.isError;
  const canEdit = isAdmin && !serverMissing;

  const { mutateAsync: save, isPending } = useMutation({
    mutationFn: (next: QueueAlertRule[]) =>
      saveQueueAlertRules({ rules: next, ...(typeof version === 'number' ? { version } : {}) }),
    onSuccess: () => {
      handleAlert({ type: 'success', text: 'Alert rules saved' });
      queryClient.invalidateQueries({ queryKey: QUEUE_ALERT_RULES_QUERY_KEY });
    },
  });

  const changes = (): UnitChange[] => {
    const out: UnitChange[] = [];
    const before = new Map(baseline.map((r) => [r.id, r]));
    const after = new Map(rules.map((r) => [r.id, r]));
    const name = (r: QueueAlertRule) => r.name || describeQueueAlertRule(r);
    for (const r of rules) {
      const was = before.get(r.id);
      if (!was)
        out.push({
          label: `Rule “${name(r)}”`,
          from: 'Not there',
          to: 'Added',
          anchor: 'alert-rules',
        });
      else if (JSON.stringify(was) !== JSON.stringify(r)) {
        if (
          was.enabled !== r.enabled &&
          JSON.stringify({ ...was, enabled: r.enabled }) === JSON.stringify(r)
        )
          out.push({
            label: `Rule “${name(r)}”`,
            from: onOff(was.enabled),
            to: onOff(r.enabled),
            anchor: 'alert-rules',
          });
        else
          out.push({
            label: `Rule “${name(r)}”`,
            from: describeQueueAlertRule(was),
            to: describeQueueAlertRule(r),
            anchor: 'alert-rules',
          });
      }
    }
    for (const r of baseline) {
      if (!after.has(r.id))
        out.push({
          label: `Rule “${name(r)}”`,
          from: 'There',
          to: 'Deleted',
          anchor: 'alert-rules',
        });
    }
    return out;
  };

  useSaveUnit({
    id: 'alert-rules',
    label: 'Alert rules',
    anchor: 'alert-rules',
    dirty,
    saving: isPending,
    blockedReason: rulesQuery.isLoading
      ? 'Still loading the alert rules.'
      : serverMissing
        ? 'Queue alerts are not enabled on this server.'
        : null,
    save: async () => {
      const list = rules;
      try {
        await save(list);
        markSaved(list);
        return true;
      } catch {
        return false;
      }
    },
    discard,
    changes,
  });

  const startNew = () => {
    if (rules.length >= QUEUE_ALERT_MAX_RULES) {
      handleAlert({ type: 'error', text: `At most ${QUEUE_ALERT_MAX_RULES} rules.` });
      return;
    }
    const draft = toDraft(blankQueueAlertRule());
    setProblem(null);
    setEditing(draft);
    setOpened(JSON.stringify(draft));
  };
  const startEdit = (rule: QueueAlertRule) => {
    const draft = toDraft(rule);
    setProblem(null);
    setEditing(draft);
    setOpened(JSON.stringify(draft));
  };
  const remove = async (rule: QueueAlertRule) => {
    const ok = await confirm({
      title: `Delete “${rule.name || describeQueueAlertRule(rule)}”?`,
      message: 'Nobody will be told when this condition happens. The rule goes when you save.',
      confirmLabel: 'Delete rule',
      danger: true,
    });
    if (ok) setRules((prev) => prev.filter((r) => r.id !== rule.id));
  };
  const toggle = (id: string, enabled: boolean) =>
    setRules((prev) => prev.map((r) => (r.id === id ? { ...r, enabled } : r)));

  const commitEdit = () => {
    if (!editing) return;
    const rule = fromDraft(editing);
    const why = queueAlertRuleProblem(rule);
    if (why) {
      setProblem(why);
      return;
    }
    setRules((prev) => {
      const exists = prev.some((r) => r.id === rule.id);
      return exists ? prev.map((r) => (r.id === rule.id ? rule : r)) : [...prev, rule];
    });
    setEditing(null);
    setProblem(null);
  };

  /* Closing a draft that was changed asks first; an untouched one just closes. */
  const cancelEdit = async () => {
    if (editing && JSON.stringify(editing) !== opened) {
      const ok = await confirm({
        title: 'Discard this rule?',
        message: 'What you’ve typed hasn’t been saved.',
        confirmLabel: 'Discard',
        danger: true,
      });
      if (!ok) return;
    }
    setEditing(null);
    setProblem(null);
  };

  const patch = (changes: Partial<Draft>) => {
    setEditing((prev) => (prev ? { ...prev, ...changes } : prev));
    setProblem(null);
  };
  const changeMetric = (metric: QueueAlertMetric) => {
    const info = metricInfo(metric);
    if (!info) return;
    patch({ metric, operator: info.default_operator, threshold: info.default_threshold });
  };

  if (rulesQuery.isLoading) return <Loader />;

  const editingInfo = editing ? metricInfo(editing.metric) : undefined;
  const queueCount = Object.keys(queueNames).length;
  const enabled = rules.filter((r) => r.enabled);
  const covered = new Set<string>();
  let coversAll = false;
  enabled.forEach((r) => {
    if (!r.queue_uuids.length) coversAll = true;
    r.queue_uuids.forEach((id) => queueNames[id] && covered.add(id));
  });
  const coveredCount = coversAll ? queueCount : covered.size;
  const uncovered = coversAll
    ? []
    : Object.entries(queueNames)
        .filter(([id]) => !covered.has(id))
        .map(([, n]) => n);
  const last = history
    .slice()
    .sort((a, b) => new Date(b.evaluated_at).getTime() - new Date(a.evaluated_at).getTime())[0];

  const historyQueues = Array.from(new Set(history.map(eventQueues))).sort();
  const shown = history.filter(
    (ev) =>
      (queueFilter === 'all' || eventQueues(ev) === queueFilter) &&
      (statusFilter === 'all' || eventStatus(ev) === statusFilter),
  );
  const detailRule = details ? rules.find((r) => r.id === details) : undefined;
  const detailFired = detailRule ? history.filter((ev) => ev.rule_id === detailRule.id) : [];

  const queueChips = (r: QueueAlertRule) => {
    if (!r.queue_uuids.length) return <span className="cr-chip">All queues</span>;
    return r.queue_uuids.map((id) => (
      <span key={id} className="cr-chip">
        {queueNames[id] || 'A removed queue'}
      </span>
    ));
  };

  return (
    <div className="cr-stack">
      {serverMissing ? (
        <CrBanner
          tone="warn"
          title="Queue alerts are not enabled on this server. Saving is off."
          actions={
            <button type="button" className="cr-btn sm" onClick={() => rulesQuery.refetch()}>
              Try again
            </button>
          }
        />
      ) : null}
      {!isAdmin && !serverMissing ? (
        <CrBanner tone="neutral" compact>
          Only an administrator can change these rules.
        </CrBanner>
      ) : null}

      <CrGlance
        items={[
          {
            icon: <Bell />,
            label: 'Rules on',
            value: `${enabled.length} of ${rules.length}`,
            sub: !rules.length
              ? 'No rules yet'
              : rules.length - enabled.length
                ? `${rules.length - enabled.length} rule${rules.length - enabled.length === 1 ? '' : 's'} switched off`
                : 'All rules active',
            tone: enabled.length ? 'ok' : 'warn',
          },
          {
            icon: <Users />,
            label: 'Queues covered',
            value: queueCount
              ? `${coveredCount} of ${queueCount}`
              : coversAll
                ? 'All queues'
                : 'No queues',
            sub: queueCount
              ? uncovered.length
                ? uncovered.join(', ')
                : 'Every queue is watched'
              : 'No queues found',
            tone: queueCount && coveredCount === queueCount ? 'ok' : 'warn',
          },
          {
            icon: <Clock />,
            label: 'Last alert',
            value: last ? describeWhen(last.evaluated_at) : 'Nothing yet',
            sub: last
              ? `${last.rule_name} · ${STATUS_WORDS[eventStatus(last)][0]}`
              : 'No alert has fired',
          },
        ]}
      />

      <CrSection
        id="alert-rules"
        icon={<Bell />}
        title="Alert rules"
        badges={<CrStatus kind="active" />}
        desc="Alerts connect queue health to the right supervisor so problems are noticed quickly. Rules are checked every five minutes."
        actions={
          canEdit ? (
            <button
              type="button"
              className="cr-btn primary sm"
              onClick={startNew}
              disabled={rules.length >= QUEUE_ALERT_MAX_RULES}
              title={
                rules.length >= QUEUE_ALERT_MAX_RULES
                  ? `At most ${QUEUE_ALERT_MAX_RULES} rules.`
                  : undefined
              }
            >
              <Plus size={14} aria-hidden />
              Add rule
            </button>
          ) : null
        }
      >
        <CrCard>
          {!rules.length ? (
            <CrEmpty
              icon={<Bell />}
              title="No rules yet"
              body="Alert rules tell a supervisor when a queue is in trouble — for example when callers wait too long."
              actions={
                canEdit ? (
                  <button type="button" className="cr-btn primary" onClick={startNew}>
                    <Plus size={14} aria-hidden />
                    Add rule
                  </button>
                ) : null
              }
            />
          ) : (
            <div className="cr-tblwrap">
              <table className="cr-tbl crc-tbl">
                <caption className="sr-only">
                  Alert rules. Select a rule to see its details.
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Rule</th>
                    <th scope="col">Queues</th>
                    <th scope="col">Trigger</th>
                    <th scope="col">Who is told</th>
                    <th scope="col">Status</th>
                    <th scope="col" className="r">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rules.map((r) => (
                    <tr
                      key={r.id}
                      className={r.enabled ? 'clickable' : 'clickable crc-off'}
                      onClick={() => setDetails(r.id)}
                    >
                      <th scope="row">
                        <button
                          type="button"
                          className="cr-link crc-rule-name"
                          onClick={(e) => {
                            e.stopPropagation();
                            setDetails(r.id);
                          }}
                        >
                          {r.name || describeQueueAlertRule(r)}
                        </button>
                        {r.name ? (
                          <span className="crc-rule-sub">{describeQueueAlertRule(r)}</span>
                        ) : null}
                        {!metricInfo(r.metric)?.evaluated ? (
                          <CrPill tone="soon" title="Stored but not measured yet; will not fire.">
                            Not measured yet
                          </CrPill>
                        ) : null}
                      </th>
                      <td>
                        <div className="cr-chips">{queueChips(r)}</div>
                      </td>
                      <td>{shortTrigger(r)}</td>
                      <td>
                        {describeQueueAlertRecipients(r)}
                        {r.channel.sms ? (
                          <>
                            {' '}
                            <CrPill tone="warn">Costs credits</CrPill>
                          </>
                        ) : null}
                      </td>
                      <td onClick={(e) => e.stopPropagation()}>
                        <CrToggle
                          checked={r.enabled}
                          disabled={!canEdit}
                          label={`${r.enabled ? 'Disable' : 'Enable'} ${r.name || describeQueueAlertRule(r)}`}
                          onChange={(v) => toggle(r.id, v)}
                        />
                      </td>
                      <td className="r nowrap" onClick={(e) => e.stopPropagation()}>
                        {canEdit ? (
                          <>
                            <button
                              type="button"
                              className="crc-iconbtn"
                              aria-label={`Edit ${r.name || describeQueueAlertRule(r)}`}
                              onClick={() => startEdit(r)}
                            >
                              <Pencil size={14} aria-hidden />
                            </button>
                            <button
                              type="button"
                              className="crc-iconbtn del"
                              aria-label={`Delete ${r.name || describeQueueAlertRule(r)}`}
                              onClick={() => remove(r)}
                            >
                              <Trash2 size={14} aria-hidden />
                            </button>
                          </>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CrCard>
      </CrSection>

      <CrSection
        id="recent-alerts"
        icon={<List />}
        title="Recent alerts"
        desc="What has fired recently: the last 50 alerts and recoveries."
        actions={
          <button
            type="button"
            className="cr-btn sm"
            disabled={historyQuery.isFetching}
            onClick={() => historyQuery.refetch()}
          >
            <RefreshCw size={14} aria-hidden />
            {historyQuery.isFetching ? 'Refreshing…' : 'Refresh'}
          </button>
        }
      >
        <CrCard>
          <div className="crc-card-gap">
            {history.length ? (
              <div className="cr-toolbar">
                <select
                  className="cr-sel"
                  aria-label="Filter by queue"
                  value={queueFilter}
                  onChange={(e) => setQueueFilter(e.target.value)}
                >
                  <option value="all">All queues</option>
                  {historyQueues.map((q) => (
                    <option key={q} value={q}>
                      {q}
                    </option>
                  ))}
                </select>
                <select
                  className="cr-sel"
                  aria-label="Filter by status"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'all' | EventStatus)}
                >
                  <option value="all">All statuses</option>
                  {(Object.keys(STATUS_WORDS) as EventStatus[]).map((s) => (
                    <option key={s} value={s}>
                      {STATUS_WORDS[s][0]}
                    </option>
                  ))}
                </select>
              </div>
            ) : null}
            {historyQuery.isLoading ? (
              <CrSkeleton lines={4} />
            ) : !history.length ? (
              historyQuery.isError ? (
                <CrEmpty
                  icon={<Bell />}
                  title="Recent alerts could not be loaded."
                  actions={
                    <button type="button" className="cr-btn" onClick={() => historyQuery.refetch()}>
                      Try again
                    </button>
                  }
                />
              ) : (
                <CrEmpty
                  icon={<Bell />}
                  title="Nothing has fired yet"
                  body="Recent alerts appear here when a rule’s condition is met."
                />
              )
            ) : !shown.length ? (
              <CrEmpty
                icon={<Filter />}
                title="No alerts match"
                body="Clear a filter to see more."
              />
            ) : (
              <div className="cr-tblwrap">
                <table className="cr-tbl crc-tbl">
                  <caption className="sr-only">Recent alerts</caption>
                  <thead>
                    <tr>
                      <th scope="col">Time</th>
                      <th scope="col">Queue</th>
                      <th scope="col">Alert</th>
                      <th scope="col">Delivered</th>
                      <th scope="col">Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shown.map((ev) => {
                      const [word, tone] = STATUS_WORDS[eventStatus(ev)];
                      return (
                        <tr key={ev.uuid}>
                          <td className="nowrap">
                            {formatTime(ev.evaluated_at)}
                            <small>{describeWhen(ev.evaluated_at)}</small>
                          </td>
                          <td>{eventQueues(ev)}</td>
                          <td>
                            {ev.rule_name}
                            <small>
                              {metricInfo(ev.metric)?.label || ev.metric} was{' '}
                              {formatQueueAlertValue(ev.metric, ev.value)}
                              {metricInfo(ev.metric)?.needs_calls !== false
                                ? ` (${ev.offered} call${ev.offered === 1 ? '' : 's'} in ${ev.window_minutes} minutes)`
                                : ''}
                            </small>
                          </td>
                          <td>
                            {deliveryText(ev)}
                            {ev.delivery_error ? <small>{ev.delivery_error}</small> : null}
                          </td>
                          <td>
                            <CrPill tone={tone}>{word}</CrPill>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </CrCard>
      </CrSection>

      {/* The rule builder */}
      <CrcModal
        open={!!editing}
        onOpenChange={(o) => {
          if (!o) void cancelEdit();
        }}
        size="lg"
        title={
          editing && rules.some((r) => r.id === editing.id) ? 'Edit alert rule' : 'Add alert rule'
        }
        desc="Tell the right people when a queue is in trouble."
        footer={
          <>
            <button type="button" className="cr-btn" onClick={() => void cancelEdit()}>
              Cancel
            </button>
            <button type="button" className="cr-btn primary" onClick={commitEdit}>
              {editing && rules.some((r) => r.id === editing.id) ? 'Save rule' : 'Add rule'}
            </button>
          </>
        }
      >
        {editing ? (
          <form
            className="crc-form"
            noValidate
            onSubmit={(e) => {
              e.preventDefault();
              commitEdit();
            }}
          >
            <div className="crc-arb-head">
              <span className="crc-arb-type">Rule type: Queue</span>
              <span>{describeQueueAlertRule(fromDraft(editing))}</span>
            </div>

            <CrField label="Name (optional)" htmlFor="al-name">
              <input
                id="al-name"
                className="cr-inp"
                maxLength={80}
                placeholder={describeQueueAlertRule(fromDraft(editing))}
                value={editing.name}
                onChange={(e) => patch({ name: e.target.value })}
              />
            </CrField>

            <div>
              <div className="crc-arb-grid">
                <CrField label="Watch" htmlFor="al-watch">
                  <select
                    id="al-watch"
                    className="cr-sel"
                    value={editing.metric}
                    onChange={(e) => changeMetric(e.target.value as QueueAlertMetric)}
                  >
                    {QUEUE_ALERT_METRICS.map((m) => (
                      <option key={m.key} value={m.key}>
                        {m.label}
                        {m.evaluated ? '' : ' (not measured yet)'}
                      </option>
                    ))}
                  </select>
                </CrField>
                <CrField label="When it" htmlFor="al-op">
                  <select
                    id="al-op"
                    className="cr-sel"
                    value={editing.operator}
                    onChange={(e) =>
                      patch({ operator: e.target.value as QueueAlertRule['operator'] })
                    }
                  >
                    {QUEUE_ALERT_OPERATORS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </CrField>
                <CrField
                  label={
                    editingInfo?.unit === 'percent'
                      ? 'Percent'
                      : editingInfo?.unit === 'seconds'
                        ? 'Seconds'
                        : editingInfo?.unit === 'calls'
                          ? 'Calls'
                          : 'Agents'
                  }
                  htmlFor="al-value"
                >
                  <input
                    id="al-value"
                    className="cr-inp"
                    type="number"
                    inputMode="numeric"
                    min={0}
                    max={editingInfo?.unit === 'percent' ? 100 : 100000}
                    step={1}
                    value={Number.isFinite(editing.threshold) ? editing.threshold : ''}
                    onChange={(e) =>
                      patch({ threshold: e.target.value === '' ? NaN : Number(e.target.value) })
                    }
                  />
                </CrField>
                <CrField label="Over the" htmlFor="al-window">
                  <select
                    id="al-window"
                    className="cr-sel"
                    value={editing.window_minutes}
                    disabled={editingInfo?.needs_calls === false}
                    onChange={(e) =>
                      patch({
                        window_minutes: Number(e.target.value) as QueueAlertRule['window_minutes'],
                      })
                    }
                  >
                    {QUEUE_ALERT_WINDOWS.map((w) => (
                      <option key={w.value} value={w.value}>
                        {w.label}
                      </option>
                    ))}
                  </select>
                </CrField>
              </div>
              {editingInfo ? (
                <div className="cr-fld-h">
                  {editingInfo.help}{' '}
                  {editingInfo.unit === 'percent' ? 'Allowed 0–100%.' : 'Zero or more.'}
                  {/* Agents on duty and the two "right now" metrics are a reading
                      at one moment, so the window cannot apply to the reading. */}
                  {editingInfo.needs_calls === false
                    ? ' Checked live; the window sets the repeat delay.'
                    : ''}
                </div>
              ) : null}
            </div>

            {editingInfo?.needs_calls ? (
              <div className="crc-arb-min">
                <label htmlFor="al-min">Only judge once the window has at least</label>
                <input
                  id="al-min"
                  className="cr-inp"
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={1000}
                  value={editing.min_calls}
                  onChange={(e) =>
                    patch({
                      min_calls: Math.max(
                        1,
                        Math.min(1000, Math.round(Number(e.target.value) || 1)),
                      ),
                    })
                  }
                />
                <span className="crc-mut">calls</span>
              </div>
            ) : null}

            <div className="cr-fld">
              <div className="cr-fld-l" id="al-queues-l">
                On which queues
              </div>
              <div className="crc-qchips" role="group" aria-labelledby="al-queues-l">
                <button
                  type="button"
                  className="crc-qchip"
                  aria-pressed={editing.queue_uuids.length === 0}
                  onClick={() => patch({ queue_uuids: [] })}
                >
                  All queues
                </button>
                {Object.entries(queueNames).map(([uuid, name]) => {
                  const on = editing.queue_uuids.includes(uuid);
                  return (
                    <button
                      key={uuid}
                      type="button"
                      className="crc-qchip"
                      aria-pressed={on}
                      onClick={() =>
                        patch({
                          queue_uuids: on
                            ? editing.queue_uuids.filter((id) => id !== uuid)
                            : [...editing.queue_uuids, uuid],
                        })
                      }
                    >
                      {name}
                    </button>
                  );
                })}
              </div>
              {!queueCount ? (
                <div className="cr-fld-h">No queues found; the rule covers every queue.</div>
              ) : null}
            </div>

            <div className="crc-arb-cols">
              <div className="cr-fld">
                <div className="cr-fld-l" id="al-who-l">
                  Who is told
                </div>
                <div role="radiogroup" aria-labelledby="al-who-l">
                  <label className="crc-radio">
                    <input
                      type="radio"
                      name="al-who"
                      checked={editing.recipients.mode === 'admins'}
                      onChange={() =>
                        patch({ recipients: { ...editing.recipients, mode: 'admins' } })
                      }
                    />
                    <span>All admins and supervisors</span>
                  </label>
                  <label className="crc-radio">
                    <input
                      type="radio"
                      name="al-who"
                      checked={editing.recipients.mode === 'custom'}
                      onChange={() =>
                        patch({ recipients: { ...editing.recipients, mode: 'custom' } })
                      }
                    />
                    <span>These people</span>
                  </label>
                </div>
                {editing.recipients.mode === 'custom' ? (
                  <div className="cr-stack mt-2">
                    {editing.channel.email ? (
                      <CrField
                        label="Email addresses"
                        htmlFor="al-emails"
                        hint="Separate them with commas."
                      >
                        <textarea
                          id="al-emails"
                          className="cr-inp crc-ta"
                          value={editing.emailsText}
                          placeholder="ops@example.com, lead@example.com"
                          onChange={(e) => patch({ emailsText: e.target.value })}
                        />
                      </CrField>
                    ) : null}
                    {editing.channel.sms ? (
                      <CrField
                        label="Phone numbers for texts"
                        htmlFor="al-phones"
                        hint="Separate them with commas."
                      >
                        <textarea
                          id="al-phones"
                          className="cr-inp crc-ta"
                          value={editing.phonesText}
                          placeholder="+15551234567"
                          onChange={(e) => patch({ phonesText: e.target.value })}
                        />
                      </CrField>
                    ) : null}
                  </div>
                ) : null}
              </div>
              <div className="cr-fld">
                <div className="cr-fld-l">How</div>
                <div className="crc-how">
                  <CrToggle
                    labelledby="al-how-email"
                    checked={editing.channel.email}
                    onChange={(v) => patch({ channel: { ...editing.channel, email: v } })}
                  />
                  <span id="al-how-email">Email</span>
                </div>
                <div className="crc-how">
                  <CrToggle
                    labelledby="al-how-sms"
                    checked={editing.channel.sms}
                    onChange={(v) => patch({ channel: { ...editing.channel, sms: v } })}
                  />
                  <span id="al-how-sms">Text message</span>
                  <CrPill tone="warn">Costs credits</CrPill>
                </div>
                <div className="crc-how">
                  <CrToggle
                    labelledby="al-how-hook"
                    checked={false}
                    disabled
                    onChange={() => undefined}
                  />
                  <span id="al-how-hook">Webhook</span>
                  <CrStatus kind="soon" />
                  <div className="cr-fld-h">The server does not keep a webhook address yet.</div>
                </div>
              </div>
            </div>

            {problem ? (
              <CrBanner tone="danger" compact title="Fix before adding">
                {problem}
              </CrBanner>
            ) : null}
          </form>
        ) : null}
      </CrcModal>

      {/* Row details */}
      <CrcDrawer
        open={!!detailRule}
        onOpenChange={(o) => !o && setDetails(null)}
        title={detailRule ? detailRule.name || describeQueueAlertRule(detailRule) : ''}
        desc="Alert rule details"
        footer={
          detailRule && canEdit ? (
            <>
              <button
                type="button"
                className="cr-btn ghost"
                onClick={() => {
                  setDetails(null);
                  void remove(detailRule);
                }}
              >
                Delete
              </button>
              <button
                type="button"
                className="cr-btn primary"
                onClick={() => {
                  setDetails(null);
                  startEdit(detailRule);
                }}
              >
                <Pencil size={14} aria-hidden />
                Edit rule
              </button>
            </>
          ) : null
        }
      >
        {detailRule ? (
          <div>
            <dl className="cr-kv">
              <dt>Status</dt>
              <dd>{detailRule.enabled ? <CrPill tone="ok">On</CrPill> : <CrPill>Off</CrPill>}</dd>
              <dt>Condition</dt>
              <dd>{describeQueueAlertRule(detailRule)}</dd>
              <dt>Judged once</dt>
              <dd>
                {metricInfo(detailRule.metric)?.needs_calls
                  ? `${detailRule.min_calls} call${detailRule.min_calls === 1 ? '' : 's'} in the window`
                  : 'Checked live at each check'}
              </dd>
              <dt>Queues</dt>
              <dd>
                {detailRule.queue_uuids.length
                  ? detailRule.queue_uuids
                      .map((id) => queueNames[id] || 'A removed queue')
                      .join(', ')
                  : 'All queues'}
              </dd>
              <dt>Who is told</dt>
              <dd>
                {detailRule.recipients.mode === 'admins'
                  ? 'All admins and supervisors'
                  : [
                      ...(detailRule.channel.email ? detailRule.recipients.emails : []),
                      ...(detailRule.channel.sms ? detailRule.recipients.phones : []),
                    ].join(', ') || 'Nobody'}
              </dd>
              <dt>How</dt>
              <dd>{howText(detailRule)}</dd>
            </dl>
            <h3 className="crc-h3">Recently fired</h3>
            {detailFired.length ? (
              <ul className="crc-fired">
                {detailFired.map((ev) => {
                  const st = eventStatus(ev);
                  return (
                    <li
                      key={ev.uuid}
                      className={st === 'failed' ? 'bad' : st === 'recovered' ? 'ok' : ''}
                    >
                      {STATUS_WORDS[st][0]} · {eventQueues(ev)} ·{' '}
                      {formatQueueAlertValue(ev.metric, ev.value)}
                      <small>
                        {formatTime(ev.evaluated_at)} · {describeWhen(ev.evaluated_at)}
                      </small>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="crc-mut">
                {historyQuery.isError
                  ? 'Recent alerts could not be loaded.'
                  : 'This rule has not fired recently.'}
              </p>
            )}
          </div>
        ) : null}
      </CrcDrawer>
      {confirmElement}
    </div>
  );
};

export default CompanyAlerts;
