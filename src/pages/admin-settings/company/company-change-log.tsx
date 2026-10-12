import { useMemo, useState, type ReactNode } from 'react';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Clock,
  Download,
  Filter,
  History,
  List,
  RefreshCw,
  Search,
  Server,
  XCircle,
} from 'lucide-react';
import {
  NOT_RECORDED,
  buildChangeLog,
  entriesForAuditLog,
  changeLogToCsv,
  filterChangeLog,
  isRefusal,
  outcomeLabel,
  sectionLabel,
  type AuditLogRow,
  type ChangeLogEntry,
  type HistoryRow,
} from '@/lib/change-log';
import { listAuditLog } from '@/services/api';
import {
  isListResult,
  listSections,
  sectionHistory,
} from '@/lib/company-settings-api';
import { getCentralAuditHistory } from '@/lib/central-audit-api';
import { migrateLegacyAllowlist } from '@/lib/ip-allowlist';
import {
  getPropagationDashboard,
  propagationToCsv,
  type PropagationDashboard,
  type PropagationEvent,
  type PropagationState,
  type PropagationSystemKey,
} from '@/lib/propagation-audit-api';
import {
  CrBanner,
  CrCard,
  CrEmpty,
  CrGlance,
  CrPill,
  CrSection,
  CrSeg,
  CrSkeleton,
  type CrTone,
} from './rules-kit';
import { CrdDrawer, Timeline, type TimelineItem } from './crd-parts';

/* Company › Change log.
 *
 * Who changed which company rule, when, and what it was before. The server
 * has written one history row per section per save since 3 Sep 2026 and the
 * Security page keeps its own list of IP-allowlist decisions; until now no
 * screen read either. This one reads both and shows one line per changed
 * field, newest first, with a CSV for the auditor.
 *
 * The third source is the server's own configuration-change log
 * (GET /api/audit/log): people, roles, numbers, locations, desk phones and
 * recording access, written by the audit trail on those routers. Until that
 * build is on the server the request 404s and this screen simply shows the
 * two older sources; the note at the top says which it has.
 *
 * Laid out after the owner's Company Rules prototype (12 Oct 2026): a
 * Delivery / Configuration history switch, a detail drawer on every row,
 * date range and CSV on the history. Every row and count comes from the
 * server; where the prototype drew delivery rows of its own, this reads the
 * propagation dashboard, and says so plainly when it cannot. */

const HISTORY_PER_SECTION = 50;
const CHANGE_LOG_QUERY_KEY = ['companyChangeLog'];
const PROPAGATION_QUERY_KEY = ['companyPropagationDashboard'];

interface ChangeLogData {
  entries: ChangeLogEntry[];
  auditAvailable: boolean;
  warnings: string[];
}

const fetchChangeLog = async (): Promise<ChangeLogData> => {
  const warnings: string[] = [];
  let settings: Record<string, any> = {};
  try {
    const listed = await listSections();
    if (!isListResult(listed)) throw new Error('Invalid settings response');
    settings = listed.sections || {};
  } catch {
    warnings.push('Company-rule history and security decisions could not be read.');
  }
  const sections = Object.keys(settings);
  const histories: Record<string, HistoryRow[]> = {};
  await Promise.all(
    sections.map(async (section) => {
      try {
        histories[section] = await sectionHistory(section, HISTORY_PER_SECTION);
      } catch {
        histories[section] = [];
        warnings.push(`History unavailable: ${sectionLabel(section)}.`);
      }
    }),
  );
  const security = settings.security?.settings;
  const allowlist = migrateLegacyAllowlist(security?.ip_allowlist);
  let auditRows: AuditLogRow[] = [];
  let auditAvailable = false;
  try {
    const response: any = await listAuditLog({ limit: 200 });
    const result = response?.data?.data?.result ?? response?.data?.result ?? response?.data;
    if (!Array.isArray(result?.rows)) throw new Error('Invalid audit response');
    auditRows = result.rows;
    auditAvailable = true;
  } catch {
    /* Older server without the audit route: the two other sources still read. */
    auditAvailable = false;
    warnings.push('General audit history could not be read.');
  }
  return { entries: buildChangeLog(histories, allowlist.audit_log || [], auditRows), auditAvailable, warnings };
};

const whenLabel = (iso: string): string => {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso || '—';
  return date.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const PAGE_SIZE = 25;

const download = (name: string, text: string) => {
  const blob = new Blob([text], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};

const ago = (iso?: string | null): string => {
  const t = Date.parse(String(iso || ''));
  if (Number.isNaN(t)) return '—';
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
};

/* ---------- Delivery -------------------------------------------------- */

const STATE_LABEL: Record<PropagationState, string> = {
  delivered: 'Acknowledged',
  pending: 'Pending',
  failed: 'Failed',
  not_connected: 'Not connected',
  not_required: 'Not required',
};

const STATE_TONE: Record<PropagationState, CrTone> = {
  delivered: 'ok',
  pending: 'info',
  failed: 'danger',
  not_connected: 'danger',
  not_required: 'neutral',
};

const STATE_ICON: Record<PropagationState, ReactNode> = {
  delivered: <CheckCircle2 size={12} aria-hidden />,
  pending: <Clock size={12} aria-hidden />,
  failed: <XCircle size={12} aria-hidden />,
  not_connected: <XCircle size={12} aria-hidden />,
  not_required: null,
};

const EVENT_STATUS: Record<PropagationEvent['status'], [string, CrTone]> = {
  delivered: ['All acknowledged', 'ok'],
  pending: ['Pending', 'info'],
  failed: ['Failed', 'danger'],
  coverage_gap: ['Coverage gap', 'warn'],
};

const StatePill = ({ state, deferred }: { state: PropagationState; deferred?: boolean }) =>
  deferred ? (
    <CrPill tone="neutral">Deferred</CrPill>
  ) : (
    <CrPill tone={STATE_TONE[state]} icon={STATE_ICON[state]}>
      {STATE_LABEL[state]}
    </CrPill>
  );

const EventTarget = ({ event, system }: { event: PropagationEvent; system: PropagationSystemKey }) => {
  const target = event.targets.find((item) => item.system === system);
  if (!target) return <span className="cr-mut">—</span>;
  return (
    <span title={target.last_error || `${target.label}: ${STATE_LABEL[target.state]}`}>
      <StatePill state={target.state} deferred={target.deferred} />
    </span>
  );
};

type SystemRow = PropagationDashboard['systems'][number];

const systemStatus = (item: SystemRow): [string, CrTone] => {
  const connected = item.connected_event_types.length > 0;
  const attention = item.failed + item.coverage_gaps > 0;
  if (item.deferred) return ['Deferred', 'neutral'];
  if (!connected) return ['Stale / absent', 'danger'];
  if (attention) return ['Attention', 'danger'];
  if (item.pending) return ['Pending', 'info'];
  return ['Fresh heartbeat', 'ok'];
};

const eventsFor = (events: PropagationEvent[], system: PropagationSystemKey) =>
  events.filter((event) =>
    event.targets.some((t) => t.system === system && t.state !== 'not_required'),
  );

const DeliveryView = ({
  query,
}: {
  query: UseQueryResult<PropagationDashboard>;
}) => {
  const { data, isLoading, isError, error, refetch } = query;
  const [status, setStatus] = useState('');
  const [system, setSystem] = useState('');
  const [search, setSearch] = useState('');
  const [openSystem, setOpenSystem] = useState<SystemRow | null>(null);
  const [openEvent, setOpenEvent] = useState<PropagationEvent | null>(null);

  const events = data?.events ?? [];
  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return events.filter((event) => {
      if (status && event.status !== status) return false;
      if (system) {
        const target = event.targets.find((item) => item.system === system);
        if (!target || target.state === 'not_required') return false;
      }
      return needle
        ? [event.label, event.subject, event.correlation_id, ...event.changed_fields]
            .filter(Boolean)
            .some((value) => String(value).toLowerCase().includes(needle))
        : true;
    });
  }, [events, search, status, system]);

  if (isLoading) return <CrSkeleton lines={5} />;
  if (isError || !data) {
    return (
      <CrEmpty
        icon={<XCircle size={20} />}
        title="The propagation dashboard could not be read"
        body={String((error as any)?.message || 'Unknown error')}
        why="The page could not load its data at that moment. Report it to the platform team if it persists."
        actions={
          <button type="button" className="cr-btn primary" onClick={() => refetch()}>
            <RefreshCw size={14} aria-hidden />
            Retry
          </button>
        }
      />
    );
  }

  const attention = data.summary.failed + data.summary.coverage_gaps;
  const systemLabel = (key: string) => data.systems.find((s) => s.key === key)?.label || key;

  return (
    <>
      <CrGlance
        items={[
          { icon: <List size={16} />, label: 'Recent changes', value: String(data.summary.total) },
          {
            icon: <CheckCircle2 size={16} />,
            label: 'All required acknowledgements',
            value: String(data.summary.delivered),
            tone: 'ok',
          },
          {
            icon: <Clock size={16} />,
            label: 'Still moving',
            value: String(data.summary.pending),
            tone: data.summary.pending ? 'info' : 'neutral',
          },
          {
            icon: <AlertTriangle size={16} />,
            label: 'Need attention',
            value: String(attention),
            tone: attention ? 'warn' : 'neutral',
          },
        ]}
      />

      {attention ? (
        <CrBanner
          tone="danger"
          compact
          title={`${attention} change${attention === 1 ? '' : 's'} did not reach every product`}
        >
          Open the row for details.
        </CrBanner>
      ) : data.summary.pending ? (
        <CrBanner tone="info" compact title="Delivery in progress">
          Some products have not acknowledged the latest changes yet.
        </CrBanner>
      ) : null}

      <div className="cr-tblwrap">
        <table className="cr-tbl">
          <caption className="sr-only">Delivery status by product</caption>
          <thead>
            <tr>
              <th>Product</th>
              <th>Latest change</th>
              <th>Status</th>
              <th>Counts</th>
              <th className="crd-r">Details</th>
            </tr>
          </thead>
          <tbody>
            {data.systems.map((item) => {
              const [label, tone] = systemStatus(item);
              const latest = eventsFor(events, item.key)[0];
              return (
                <tr key={item.key} className="clickable" onClick={() => setOpenSystem(item)}>
                  <th scope="row">{item.label}</th>
                  <td>
                    {latest ? (
                      <>
                        {latest.label}
                        <small>{ago(latest.occurred_at)}</small>
                      </>
                    ) : (
                      <span className="cr-mut">None recently</span>
                    )}
                  </td>
                  <td>
                    <CrPill tone={tone}>{label}</CrPill>
                  </td>
                  <td className="cr-mut">
                    {item.deferred
                      ? 'Scheduled for a later phase'
                      : item.connected_event_types.length
                        ? `${item.delivered} acknowledged · ${item.pending} pending${item.failed ? ` · ${item.failed} failed` : ''}`
                        : 'No fresh heartbeat'}
                  </td>
                  <td className="crd-r">
                    <button
                      type="button"
                      className="cr-btn ghost sm"
                      onClick={(event) => {
                        event.stopPropagation();
                        setOpenSystem(item);
                      }}
                    >
                      Details
                    </button>
                  </td>
                </tr>
              );
            })}
            {!data.systems.length ? (
              <tr>
                <td colSpan={5} className="cr-mut">
                  The dashboard lists no products.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <div className="cr-toolbar">
        <label className="cr-tb-s">
          <Search size={14} aria-hidden />
          <input
            placeholder="Search change, person or correlation ID"
            aria-label="Search propagation events"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <select
          className="cr-sel"
          value={status}
          onChange={(event) => setStatus(event.target.value)}
          aria-label="Filter delivery status"
        >
          <option value="">All delivery states</option>
          <option value="delivered">All required acknowledgements</option>
          <option value="pending">Pending</option>
          <option value="failed">Failed</option>
          <option value="coverage_gap">Coverage gap</option>
        </select>
        <select
          className="cr-sel"
          value={system}
          onChange={(event) => setSystem(event.target.value)}
          aria-label="Filter target system"
        >
          <option value="">All products</option>
          {data.systems.map((item) => (
            <option key={item.key} value={item.key}>
              {item.label}
            </option>
          ))}
        </select>
        <div className="cr-tb-r">
          <span className="cr-mut">
            {filtered.length} of {events.length} events
          </span>
          <button
            type="button"
            className="cr-btn sm"
            disabled={!filtered.length}
            onClick={() =>
              download(
                `central-propagation-${new Date().toISOString().slice(0, 10)}.csv`,
                propagationToCsv(filtered),
              )
            }
          >
            <Download size={14} aria-hidden />
            Export delivery CSV
          </button>
        </div>
      </div>

      <div className="cr-tblwrap">
        <table className="cr-tbl">
          <caption className="sr-only">Recent central changes and where they reached</caption>
          <thead>
            <tr>
              <th>When</th>
              <th>Change</th>
              <th>Subject</th>
              {data.systems.map((item) => (
                <th key={item.key}>{item.label}</th>
              ))}
              <th className="crd-r">Details</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((event) => (
              <tr key={event.event_id} className="clickable" onClick={() => setOpenEvent(event)}>
                <td className="whitespace-nowrap">{whenLabel(String(event.occurred_at || ''))}</td>
                <td>
                  {event.label}
                  <small>{event.changed_fields.join(', ') || 'Central record'}</small>
                </td>
                <td className="crd-clamp">{event.subject}</td>
                {data.systems.map((item) => (
                  <td key={item.key}>
                    <EventTarget event={event} system={item.key} />
                  </td>
                ))}
                <td className="crd-r">
                  <button
                    type="button"
                    className="cr-btn ghost sm"
                    onClick={(e) => {
                      e.stopPropagation();
                      setOpenEvent(event);
                    }}
                  >
                    Details
                  </button>
                </td>
              </tr>
            ))}
            {!filtered.length ? (
              <tr>
                <td colSpan={data.systems.length + 4} className="cr-mut">
                  No central propagation events match these filters.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </div>

      <CrCard title="Coverage map" desc="Which products each kind of central change must reach.">
        <div className="cr-tblwrap">
          <table className="cr-tbl">
            <thead>
              <tr>
                <th>Central change</th>
                <th>Must reach</th>
                <th>Fresh heartbeat</th>
                <th>Stale / absent</th>
              </tr>
            </thead>
            <tbody>
              {data.coverage.map((row, index) => (
                <tr key={`${row.label}-${index}`}>
                  <th scope="row">{row.label}</th>
                  <td>
                    {row.expected.map(systemLabel).join(', ')}
                    {row.deferred?.length
                      ? ` (${row.deferred.map(systemLabel).join(', ')} deferred)`
                      : ''}
                  </td>
                  <td>{row.connected.map(systemLabel).join(', ') || 'None yet'}</td>
                  <td>
                    {row.missing.length ? (
                      <CrPill tone="danger">{row.missing.map(systemLabel).join(', ')}</CrPill>
                    ) : (
                      <span className="cr-mut">None</span>
                    )}
                  </td>
                </tr>
              ))}
              {!data.coverage.length ? (
                <tr>
                  <td colSpan={4} className="cr-mut">
                    No coverage rules reported.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      </CrCard>

      <CrCard title="Stored name verification" desc="Read-only check of the 25 newest users.">
        {data.projection_verification?.generated_at ? (
          <p className="cr-fld-h" style={{ marginTop: 0 }}>
            {data.projection_verification.sampled_users} of{' '}
            {data.projection_verification.total_users} users checked ·{' '}
            {data.projection_verification.unverified_users} outside this sample ·{' '}
            {whenLabel(data.projection_verification.generated_at)}
          </p>
        ) : null}
        <div className="crd-sys">
          {data.projection_verification?.systems?.map((item) => (
            <div key={item.system} className="crd-sys-c">
              <b>
                {item.system === 'video' ? 'Video' : 'Campaigns'}
                <CrPill
                  tone={
                    item.state === 'matched' ? 'ok' : item.state === 'drift' ? 'danger' : 'neutral'
                  }
                >
                  {item.state === 'matched'
                    ? 'Sample matched'
                    : item.state === 'drift'
                      ? 'Mismatch found'
                      : item.state === 'source_changed'
                        ? 'Changed during check — refresh'
                        : item.state === 'no_users'
                          ? 'No active users'
                          : 'Verification unavailable'}
                </CrPill>
              </b>
              <p>
                {item.checked_users !== undefined
                  ? `${item.checked_users} profiles · ${item.checked_references} stored references · ${item.mismatched_profiles} profile mismatches · ${item.mismatched_references} reference mismatches`
                  : item.reason || 'No success is assumed.'}
              </p>
            </div>
          ))}
        </div>
        {!data.projection_verification?.systems?.length ? (
          <p className="cr-mut" style={{ margin: 0 }}>
            Verification unavailable. No success is assumed.
          </p>
        ) : null}
      </CrCard>

      <CrdDrawer
        open={openSystem !== null}
        onOpenChange={(open) => !open && setOpenSystem(null)}
        title={openSystem?.label ?? ''}
        desc="Delivery details"
      >
        {openSystem ? (
          <>
            <dl className="cr-kv">
              <dt>Status</dt>
              <dd>
                <CrPill tone={systemStatus(openSystem)[1]}>{systemStatus(openSystem)[0]}</CrPill>
              </dd>
              <dt>Acknowledged</dt>
              <dd>{openSystem.delivered}</dd>
              <dt>Pending</dt>
              <dd>{openSystem.pending}</dd>
              <dt>Failed</dt>
              <dd>{openSystem.failed}</dd>
              <dt>Coverage gaps</dt>
              <dd>{openSystem.coverage_gaps}</dd>
            </dl>
            <div style={{ marginTop: 14 }}>
              <CrBanner
                tone={openSystem.deferred ? 'neutral' : systemStatus(openSystem)[1] === 'ok' ? 'ok' : 'info'}
                compact
              >
                {openSystem.deferred
                  ? 'This integration is scheduled for a later phase.'
                  : openSystem.connected_event_types.length
                    ? `Connected for: ${openSystem.connected_event_types.join(', ')}.`
                    : 'No fresh dispatcher heartbeat. Earlier receipts do not establish current health.'}
              </CrBanner>
            </div>
            <h3 className="crd-dr-h">Recent changes</h3>
            {eventsFor(events, openSystem.key).length ? (
              <Timeline
                items={eventsFor(events, openSystem.key)
                  .slice(0, 10)
                  .map((event) => {
                    const target = event.targets.find((t) => t.system === openSystem.key);
                    const state = target?.state ?? 'not_required';
                    return {
                      title: event.label,
                      meta: `${whenLabel(String(event.occurred_at || ''))} · ${target?.deferred ? 'Deferred' : STATE_LABEL[state]}`,
                      body: target?.last_error || undefined,
                      tone: state === 'delivered' ? 'ok' : state === 'failed' || state === 'not_connected' ? 'danger' : 'neutral',
                    } as TimelineItem;
                  })}
              />
            ) : (
              <p className="cr-mut">No recent change was meant for this product.</p>
            )}
          </>
        ) : null}
      </CrdDrawer>

      <CrdDrawer
        open={openEvent !== null}
        onOpenChange={(open) => !open && setOpenEvent(null)}
        title={openEvent?.label ?? ''}
        desc={openEvent ? `${openEvent.subject} · ${whenLabel(String(openEvent.occurred_at || ''))}` : ''}
      >
        {openEvent ? (
          <>
            <dl className="cr-kv">
              <dt>Status</dt>
              <dd>
                <CrPill tone={EVENT_STATUS[openEvent.status]?.[1] ?? 'neutral'}>
                  {EVENT_STATUS[openEvent.status]?.[0] ?? openEvent.status}
                </CrPill>
              </dd>
              <dt>Changed</dt>
              <dd>{openEvent.changed_fields.join(', ') || 'Central record'}</dd>
              {openEvent.actor ? (
                <>
                  <dt>Changed by</dt>
                  <dd>{openEvent.actor}</dd>
                </>
              ) : null}
              <dt>Correlation</dt>
              <dd className="crd-mono">{openEvent.correlation_id || '—'}</dd>
              <dt>Event</dt>
              <dd className="crd-mono">{openEvent.event_id}</dd>
            </dl>
            <h3 className="crd-dr-h">Timeline</h3>
            <Timeline
              items={[
                {
                  title: 'Change committed',
                  meta: whenLabel(String(openEvent.occurred_at || '')),
                  tone: 'ok',
                },
                ...openEvent.targets
                  .filter((t) => t.state !== 'not_required')
                  .map(
                    (t): TimelineItem => ({
                      title: `${t.label}: ${t.deferred ? 'Deferred' : STATE_LABEL[t.state]}`,
                      meta: [
                        t.delivered_at ? whenLabel(t.delivered_at) : null,
                        t.attempts ? `${t.attempts} attempt${t.attempts === 1 ? '' : 's'}` : null,
                        t.response_code ? `response ${t.response_code}` : null,
                      ]
                        .filter(Boolean)
                        .join(' · '),
                      body: t.last_error || undefined,
                      tone:
                        t.state === 'delivered'
                          ? 'ok'
                          : t.state === 'failed' || t.state === 'not_connected'
                            ? 'danger'
                            : 'neutral',
                    }),
                  ),
              ]}
            />
          </>
        ) : null}
      </CrdDrawer>
    </>
  );
};

/* A 200 that is not the dashboard (an older server's catch-all answer) used
   to reach the table and take the whole page down. Now it is an error the
   Delivery view can say plainly. */
const readPropagation = async (): Promise<PropagationDashboard> => {
  const d = await getPropagationDashboard(150);
  if (!d || !d.summary || !Array.isArray(d.systems) || !Array.isArray(d.events)) {
    throw new Error('The server answered in a shape this page does not understand');
  }
  return { ...d, coverage: Array.isArray(d.coverage) ? d.coverage : [] };
};

/* ---------- Configuration history ------------------------------------- */

type Outcome = '' | 'refusals' | 'succeeded' | 'denied' | 'rejected' | 'failed';

const sourceLabel = (entry: ChangeLogEntry) =>
  entry.source === 'central'
    ? 'Central commit'
    : entry.source === 'settings'
      ? 'Company settings'
      : entry.source === 'security'
        ? 'Security page'
        : 'Server audit log';

const OutcomeText = ({ entry }: { entry: ChangeLogEntry }) => (
  <span
    className={
      entry.outcome === undefined
        ? 'cr-mut'
        : isRefusal(entry.outcome)
          ? 'text-[var(--crit)]'
          : entry.outcome === 'failed'
            ? 'text-[var(--warn)]'
            : ''
    }
  >
    {outcomeLabel(entry.outcome)}
    {entry.status_code ? <span className="cr-mut"> {entry.status_code}</span> : null}
  </span>
);

const CompanyChangeLog = () => {
  const [view, setView] = useState<'delivery' | 'history'>('delivery');
  const [centralCursors, setCentralCursors] = useState<string[]>([]);
  const centralCursor = centralCursors[centralCursors.length - 1];
  const propagation = useQuery<PropagationDashboard>({
    queryKey: PROPAGATION_QUERY_KEY,
    queryFn: readPropagation,
    staleTime: 20 * 1000,
    refetchInterval: 30 * 1000,
    enabled: view === 'delivery',
  });
  const central = useQuery({
    queryKey: ['companyCentralHistory', centralCursor || 'latest'],
    queryFn: () => getCentralAuditHistory(centralCursor),
    enabled: view === 'history',
    staleTime: 60 * 1000,
  });
  const { data, isLoading, isError, error, refetch, isFetching } = useQuery({
    queryKey: CHANGE_LOG_QUERY_KEY,
    queryFn: fetchChangeLog,
    staleTime: 60 * 1000,
  });
  const entries = useMemo(() => [...(data?.entries ?? []), ...entriesForAuditLog(central.data?.rows ?? [])]
    .sort((a, b) => b.at.localeCompare(a.at)), [data, central.data]);

  const [section, setSection] = useState('');
  const [actor, setActor] = useState('');
  const [text, setText] = useState('');
  /* "Show me every refusal" is the question the outcome column exists for. */
  const [outcome, setOutcome] = useState<Outcome>('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(0);
  const [openEntry, setOpenEntry] = useState<ChangeLogEntry | null>(null);

  const sections = useMemo(
    () => Array.from(new Set(entries.map((entry) => entry.section))).sort(),
    [entries],
  );
  const actors = useMemo(
    () => Array.from(new Set(entries.map((entry) => entry.actor))).sort(),
    [entries],
  );
  /* The date range is read in the admin's own time zone, whole days. */
  const rows = useMemo(() => {
    const lo = from ? new Date(`${from}T00:00:00`).getTime() : -Infinity;
    const hi = to ? new Date(`${to}T23:59:59.999`).getTime() : Infinity;
    return filterChangeLog(entries, { section, actor, text, outcome }).filter((entry) => {
      if (!from && !to) return true;
      const t = Date.parse(entry.at);
      return !Number.isNaN(t) && t >= lo && t <= hi;
    });
  }, [entries, section, actor, text, outcome, from, to]);
  const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const shownPage = Math.min(page, pages - 1);
  const pageRows = rows.slice(shownPage * PAGE_SIZE, (shownPage + 1) * PAGE_SIZE);

  /* How many rows could carry an outcome at all. Until the server change is
     deployed this is 0, and the screen says so rather than showing an empty
     refusal list as if it meant there were none. */
  const withOutcome = useMemo(() => entries.filter((entry) => entry.outcome !== undefined).length, [entries]);

  const filtersOn = Boolean(section || actor || text || outcome || from || to);
  const clearFilters = () => {
    setSection('');
    setActor('');
    setText('');
    setOutcome('');
    setFrom('');
    setTo('');
    setPage(0);
  };
  const filter = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setPage(0);
  };

  const refreshing = view === 'delivery' ? propagation.isFetching : isFetching || central.isFetching;

  return (
    <div className="cr-stack">
      <CrSection
        id="delivery"
        icon={<Server />}
        title="Change and propagation log"
        desc="Delivery shows whether each product received the latest changes. Configuration history shows who changed what, and when."
        actions={
          <button
            type="button"
            className="cr-btn sm"
            disabled={refreshing}
            onClick={() => {
              if (view === 'delivery') void propagation.refetch();
              else {
                void refetch();
                void central.refetch();
              }
            }}
          >
            <RefreshCw size={14} aria-hidden />
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </button>
        }
      >
        <CrCard>
          <div className="cr-stack" style={{ gap: 16 }} data-setting="history">
            <CrSeg
              label="Change log view"
              value={view}
              onChange={setView}
              options={[
                { value: 'delivery', label: 'Delivery' },
                { value: 'history', label: 'Configuration history' },
              ]}
            />

            {view === 'delivery' ? (
              <DeliveryView query={propagation} />
            ) : (
              <>
                {central.isError || data?.warnings.length ? (
                  <CrBanner tone="danger" compact title="Partial history — do not treat missing rows as no changes">
                    {central.isError ? <div>Central transactional history is unavailable.</div> : null}
                    {data?.warnings.map((warning) => <div key={warning}>{warning}</div>)}
                  </CrBanner>
                ) : null}

                <div className="cr-toolbar">
                  <label className="cr-tb-s">
                    <Search size={14} aria-hidden />
                    <input
                      placeholder="Search changes, people, values…"
                      aria-label="Search configuration history"
                      value={text}
                      onChange={(e) => filter(setText)(e.target.value)}
                    />
                  </label>
                  <select
                    className="cr-sel"
                    value={actor}
                    onChange={(e) => filter(setActor)(e.target.value)}
                    aria-label="Filter by person"
                  >
                    <option value="">All users</option>
                    {actors.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                  <select
                    className="cr-sel"
                    value={section}
                    onChange={(e) => filter(setSection)(e.target.value)}
                    aria-label="Filter by section"
                  >
                    <option value="">All sections</option>
                    {sections.map((key) => (
                      <option key={key} value={key}>
                        {sectionLabel(key)}
                      </option>
                    ))}
                  </select>
                  <select
                    className="cr-sel"
                    value={outcome}
                    onChange={(e) => filter(setOutcome)(e.target.value as Outcome)}
                    aria-label="Filter by what happened"
                  >
                    <option value="">Anything that happened</option>
                    <option value="refusals">Refusals only</option>
                    <option value="denied">Refused (not allowed)</option>
                    <option value="rejected">Rejected</option>
                    <option value="failed">Failed</option>
                    <option value="succeeded">Done</option>
                  </select>
                  <div className="crd-dates">
                    <input
                      type="date"
                      className="cr-inp"
                      aria-label="From date"
                      value={from}
                      onChange={(e) => filter(setFrom)(e.target.value)}
                    />
                    <span className="cr-mut">to</span>
                    <input
                      type="date"
                      className="cr-inp"
                      aria-label="To date"
                      value={to}
                      onChange={(e) => filter(setTo)(e.target.value)}
                    />
                  </div>
                  <div className="cr-tb-r">
                    <span className="cr-mut">
                      {rows.length === entries.length
                        ? `${rows.length} change${rows.length === 1 ? '' : 's'}`
                        : `${rows.length} of ${entries.length} changes`}
                    </span>
                    <button type="button" className="cr-btn ghost sm" onClick={clearFilters} disabled={!filtersOn}>
                      Clear
                    </button>
                    <button
                      type="button"
                      className="cr-btn sm"
                      disabled={!rows.length}
                      onClick={() =>
                        download(
                          `company-change-log-${new Date().toISOString().slice(0, 10)}.csv`,
                          changeLogToCsv(rows),
                        )
                      }
                    >
                      <Download size={14} aria-hidden />
                      Export CSV
                    </button>
                  </div>
                </div>

                {withOutcome === 0 && entries.length ? (
                  <div className="cr-row-n">
                    <AlertTriangle size={13} aria-hidden />
                    No row records an outcome, so outcome filters show nothing.
                  </div>
                ) : null}

                {isLoading || central.isLoading ? (
                  <CrSkeleton lines={5} />
                ) : isError ? (
                  <CrEmpty
                    icon={<XCircle size={20} />}
                    title="The change log could not be read"
                    body={String((error as any)?.message || 'Unknown error')}
                    actions={
                      <button type="button" className="cr-btn primary" onClick={() => refetch()}>
                        <RefreshCw size={14} aria-hidden />
                        Retry
                      </button>
                    }
                  />
                ) : !entries.length ? (
                  <CrEmpty
                    icon={<History size={20} />}
                    title="No configuration history"
                    body="Every saved change to Company Rules is recorded here with who made it and when."
                    why="No changes are available in the loaded history. Check any source warnings above."
                  />
                ) : !rows.length ? (
                  <CrEmpty
                    icon={<Filter size={20} />}
                    title="No changes match your filters"
                    body="Try a wider date range or clear a filter."
                    actions={
                      <button type="button" className="cr-btn" onClick={clearFilters}>
                        Clear filters
                      </button>
                    }
                  />
                ) : (
                  <div className="cr-tblwrap">
                    <table className="cr-tbl">
                      <caption className="sr-only">Configuration history</caption>
                      <thead>
                        <tr>
                          <th>User</th>
                          <th>Change</th>
                          <th>Section</th>
                          <th>Previous value</th>
                          <th>New value</th>
                          <th>Date / time</th>
                          <th>What happened</th>
                          <th className="crd-r">Details</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pageRows.map((entry, index) => (
                          <tr
                            key={`${entry.at}-${entry.section}-${entry.field}-${index}`}
                            className="clickable"
                            onClick={() => setOpenEntry(entry)}
                          >
                            <td className="whitespace-nowrap">{entry.actor}</td>
                            <td className="crd-mono crd-clamp">{entry.field || '—'}</td>
                            <td>{sectionLabel(entry.section)}</td>
                            <td className={`crd-clamp ${entry.before === NOT_RECORDED ? 'cr-mut italic' : 'crd-old'}`}>
                              {entry.before}
                            </td>
                            <td className="crd-clamp crd-new">{entry.after}</td>
                            <td className="whitespace-nowrap">{whenLabel(entry.at)}</td>
                            <td className="whitespace-nowrap">
                              <OutcomeText entry={entry} />
                            </td>
                            <td className="crd-r">
                              <button
                                type="button"
                                className="cr-btn ghost sm"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setOpenEntry(entry);
                                }}
                              >
                                Details
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <div className="crd-pager">
                  {pages > 1 ? (
                    <>
                      <button
                        type="button"
                        className="cr-btn sm"
                        disabled={shownPage === 0}
                        onClick={() => setPage(shownPage - 1)}
                      >
                        Previous
                      </button>
                      <span className="cr-mut">
                        Page {shownPage + 1} of {pages}
                      </span>
                      <button
                        type="button"
                        className="cr-btn sm"
                        disabled={shownPage >= pages - 1}
                        onClick={() => setPage(shownPage + 1)}
                      >
                        Next
                      </button>
                    </>
                  ) : null}
                  <span className="cr-mut" style={{ marginLeft: 'auto' }}>
                    Central page {centralCursors.length + 1} · {central.data?.rows.length ?? 0} events
                  </span>
                  <button
                    type="button"
                    className="cr-btn ghost sm"
                    disabled={!centralCursors.length || central.isFetching}
                    onClick={() => {
                      setCentralCursors((items) => items.slice(0, -1));
                      setPage(0);
                    }}
                  >
                    Newer central events
                  </button>
                  <button
                    type="button"
                    className="cr-btn ghost sm"
                    disabled={!central.data?.next_cursor || central.isFetching}
                    onClick={() => {
                      if (central.data?.next_cursor) {
                        setCentralCursors((items) => [...items, central.data!.next_cursor!]);
                        setPage(0);
                      }
                    }}
                  >
                    Older central events
                  </button>
                </div>
              </>
            )}
          </div>
        </CrCard>
      </CrSection>

      <CrdDrawer
        open={openEntry !== null}
        onOpenChange={(open) => !open && setOpenEntry(null)}
        title={openEntry ? openEntry.field || sectionLabel(openEntry.section) : ''}
        desc={openEntry ? `${sectionLabel(openEntry.section)} · ${whenLabel(openEntry.at)}` : ''}
      >
        {openEntry ? (
          <>
            <dl className="cr-kv">
              <dt>Changed by</dt>
              <dd>{openEntry.actor}</dd>
              <dt>Section</dt>
              <dd>{sectionLabel(openEntry.section)}</dd>
              <dt>Date / time</dt>
              <dd>{whenLabel(openEntry.at)}</dd>
              <dt>What happened</dt>
              <dd>
                <OutcomeText entry={openEntry} />
              </dd>
              <dt>Recorded by</dt>
              <dd>
                {sourceLabel(openEntry)}
                {openEntry.version !== undefined ? ` · v${openEntry.version}` : ''}
              </dd>
            </dl>
            <div className="crd-diff">
              <div className="crd-diff-c">
                <small>Previous value</small>
                <div className="crd-diff-v old">{openEntry.before}</div>
              </div>
              <ChevronRight size={16} aria-hidden />
              <div className="crd-diff-c">
                <small>New value</small>
                <div className="crd-diff-v new">{openEntry.after}</div>
              </div>
            </div>
            <h3 className="crd-dr-h">Audit timeline</h3>
            <Timeline
              items={[
                { title: `Changed by ${openEntry.actor}`, meta: whenLabel(openEntry.at) },
                {
                  title:
                    openEntry.source === 'central'
                      ? 'Committed to the central record'
                      : 'Saved to company configuration',
                  meta: whenLabel(openEntry.at),
                  tone:
                    openEntry.outcome && openEntry.outcome !== 'succeeded' ? 'danger' : 'ok',
                },
                ...(openEntry.correlation_id || openEntry.event_id || openEntry.entity_uuid
                  ? [
                      {
                        title: 'Evidence',
                        body: (
                          <span className="crd-mono">
                            {[
                              openEntry.entity_uuid ? `Subject: ${openEntry.entity_uuid}` : '',
                              openEntry.correlation_id ? `Correlation: ${openEntry.correlation_id}` : '',
                              openEntry.event_id ? `Event: ${openEntry.event_id}` : '',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        ),
                      } as TimelineItem,
                    ]
                  : []),
              ]}
            />
            <p className="cr-fld-h">
              Delivery to each product is shown in the Delivery view; this record shows what was
              saved.
            </p>
          </>
        ) : null}
      </CrdDrawer>
    </div>
  );
};

export default CompanyChangeLog;
