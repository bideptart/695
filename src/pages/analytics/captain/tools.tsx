import { HBars, StackBars } from '../kit/charts';
import { fmtN, fmtP, pct } from '../kit/format';
import { EmptyState, FilterBar, Kpis, Meter, PageHead, Panel, Pill } from '../kit/ui';
import {
  CaptainDown,
  Loading,
  NoAssistants,
  ReportMissing,
  ReportUnreachable,
  SettingsLink,
  sinceLabel,
  useCaptainAssistants,
  useCaptainReport,
  useCaptainTools,
} from '../data/captain-data';
import { Foot, count, dayRows, ranged, sparkOf } from './parts';

interface ServerTools {
  measured_since?: string | null;
  calls?: number;
  succeeded?: number;
  failed?: number;
  apps?: number;
  tools?: {
    name: string;
    tool?: string;
    kind: string;
    app: string | null;
    assistant: string | null;
    channel: string;
    calls: number;
    succeeded?: number;
    failed: number;
    success_rate: number | null;
    avg_seconds: number | null;
  }[];
  by_day?: { day: string; calls: number; failed: number }[];
  history: { templates_presented: { name: string; kind: string; count: number }[]; voice_calls: number; voice_calls_with_tool: number };
}

const KIND: Record<string, string> = { builtin: 'Built in', custom: 'Custom tool', app: 'Connected app' };
const CHANNEL: Record<string, string> = { website: 'Chat', voice: 'Voice' };
const TEMPLATE: Record<string, string> = { widget: 'Widget', cards: 'Buttons', form: 'Form' };
const APP: Record<string, string> = { googlecalendar: 'Google Calendar', gmail: 'Gmail', hubspot: 'HubSpot', salesforce: 'Salesforce', zendesk: 'Zendesk', stripe: 'Stripe', shopify: 'Shopify', slack: 'Slack', zoho: 'Zoho' };
const appName = (s: string | null) => (s ? APP[s.toLowerCase()] || s.charAt(0).toUpperCase() + s.slice(1) : '');
/* "book_appointment" reads as "Book appointment". */
const actionName = (s: string) => (/^[a-z0-9_]+$/.test(s) ? (s.charAt(0).toUpperCase() + s.slice(1)).replace(/_/g, ' ') : s);

const ServerView = ({ data, range }: { data: ServerTools; range: string }) => {
  const tools = Array.isArray(data.tools) ? data.tools : [];
  const calls = data.calls ?? 0;
  const days = dayRows(data.by_day).map((d) => ({ ...d, ok: Math.max(0, d.calls - d.failed) }));
  const history = data.history || { templates_presented: [], voice_calls: 0, voice_calls_with_tool: 0 };
  const templates = Array.isArray(history.templates_presented) ? history.templates_presented : [];
  const okRate = pct(data.succeeded ?? 0, calls);
  return (
    <>
      <Kpis
        items={[
          { label: 'Tool calls', icon: 'bolt', value: fmtN(calls), sub: ranged(range, 'actions the AI ran'), spark: sparkOf(days.map((d) => d.calls)) },
          { label: 'Succeeded', icon: 'check', value: fmtP(okRate, 1, 'No calls'), sub: ranged(range, count(data.succeeded, 'call')), tone: okRate != null && okRate < 95 ? 'warn' : '' },
          { label: 'Failed', icon: 'alert', value: fmtN(data.failed), tone: data.failed ? 'warn' : '', sub: ranged(range, 'error or not done') },
          { label: 'Connected apps', icon: 'grid', value: fmtN(data.apps), sub: ranged(range, 'apps that ran') },
          {
            label: 'Voice calls that used a tool',
            icon: 'phone',
            value: fmtN(history.voice_calls_with_tool),
            sub: ranged(range, `of ${count(history.voice_calls, 'AI call')}`),
          },
        ]}
      />
      <Panel title="Tools" flush>
        {tools.length ? (
          <div className="ab-tw">
            <table className="ab-table">
              <thead>
                <tr>
                  <th>Action</th>
                  <th>App</th>
                  <th>Assistant</th>
                  <th>Where</th>
                  <th className="n">Calls</th>
                  <th>Success</th>
                  <th className="n">Failed</th>
                  <th className="n">Avg time</th>
                </tr>
              </thead>
              <tbody>
                {tools.map((t) => (
                  <tr key={`${t.assistant}-${t.channel}-${t.app}-${t.name}`}>
                    <td><b>{actionName(t.name)}</b></td>
                    <td>{t.app ? appName(t.app) : KIND[t.kind] || t.kind}</td>
                    <td>{t.assistant || <span className="ab-muted">Not recorded</span>}</td>
                    <td>{CHANNEL[t.channel] || t.channel}</td>
                    <td className="n">{fmtN(t.calls)}</td>
                    <td><Meter value={t.success_rate} goal={95} /></td>
                    <td className="n">{fmtN(t.failed)}</td>
                    <td className="n">{t.avg_seconds == null ? 'Not measured' : `${t.avg_seconds.toFixed(1)} s`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState title="No tool calls in this range" />
        )}
      </Panel>
      <div className="ab-cols2">
        {days.length > 1 ? (
          <Panel title="Tool calls per day">
            <StackBars data={days} keys={[{ key: 'ok', label: 'Succeeded' }, { key: 'failed', label: 'Failed' }]} />
          </Panel>
        ) : null}
        <Panel title="Forms, buttons and widgets shown in chats">
          {templates.length ? (
            <HBars items={templates.map((t) => ({ label: `${t.name} (${TEMPLATE[t.kind] || t.kind})`, value: t.count }))} />
          ) : (
            <EmptyState title="None shown in this range" />
          )}
        </Panel>
      </div>
      <Foot>
        Tool calls, success and time are logged from the day the Captain report was installed ({sinceLabel(data.measured_since).replace(/^C/, 'c')}).
        Forms, buttons and widgets, and voice calls that used a tool, are read from the chats and call records themselves, so they go back further. A
        call counts as failed when the tool raised an error or answered that it did not succeed.
      </Foot>
    </>
  );
};

const AiToolsPage = () => {
  const report = useCaptainReport<ServerTools>('captain-tools', 'tools');
  const { data, isPending } = useCaptainAssistants();
  const tools = useCaptainTools(report.on || !report.ready ? [] : data?.assistants || []);

  let body;
  if (!report.ready) {
    body = <Loading />;
  } else if (report.on) {
    body = report.isPending ? (
      <Loading />
    ) : report.isError || !report.data ? (
      <EmptyState title="Could not load this report">Try again in a moment.</EmptyState>
    ) : (
      <ServerView data={report.data} range={report.rangeLabel} />
    );
  } else if (isPending || (data?.assistants.length && tools.isPending)) {
    body = <Loading />;
  } else if (!data || !data.reachable) {
    body = <CaptainDown />;
  } else if (!data.assistants.length) {
    body = <NoAssistants />;
  } else {
    const rows = tools.data || [];
    const custom = rows.reduce((t, r) => t + r.custom.length, 0);
    const enabled = rows.reduce((t, r) => t + r.custom.filter((c) => c.enabled).length, 0);
    const apps = rows.reduce((t, r) => t + r.apps.length, 0);
    body = (
      <>
        {report.capsFailed ? <ReportUnreachable onRetry={report.retryCaps} /> : null}
        <Kpis
          items={[
            { label: 'Custom tools', value: fmtN(custom), sub: `${fmtN(enabled)} switched on` },
            { label: 'Connected apps', value: fmtN(apps), sub: 'across all assistants' },
            { label: 'Assistants with tools', value: fmtN(rows.filter((r) => r.custom.length || r.apps.length).length), sub: `of ${rows.length}` },
            { label: 'Tool calls', value: 'Needs report', sub: 'waits for the Captain report' },
            { label: 'Failed calls', value: 'Needs report', sub: 'waits for the Captain report' },
          ]}
        />
        <Panel title="What each assistant can do" flush>
          <div className="ab-tw">
            <table className="ab-table">
              <thead><tr><th>Assistant</th><th>Custom tools</th><th>Connected apps</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.assistantId}>
                    <td><b>{r.assistantName}</b></td>
                    <td>
                      {r.custom.length
                        ? r.custom.map((c) => (
                            <span key={c.id} style={{ marginRight: 6, display: 'inline-block' }}>
                              <Pill tone={c.enabled ? 'good' : 'mute'}>{c.title}{c.enabled ? '' : ' (off)'}</Pill>
                            </span>
                          ))
                        : <span className="ab-muted">None</span>}
                    </td>
                    <td>
                      {r.apps.length
                        ? r.apps.map((a) => (
                            <span key={a.slug + a.name} style={{ marginRight: 6, display: 'inline-block' }}>
                              <Pill tone="mute">{a.name}</Pill>
                            </span>
                          ))
                        : <span className="ab-muted">None</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
        <Panel title="Calls, success and time per tool">
          <ReportMissing title="Tool calls are not counted yet" />
        </Panel>
        <p className="ab-small ab-muted" style={{ margin: 0 }}>
          This is what each assistant is set up to do. How often each tool ran and whether it worked waits for the Captain report on the server.{' '}
          <SettingsLink to="/admin-settings/captain/actions">Open actions and tools</SettingsLink>
        </p>
      </>
    );
  }

  return (
    <div className="ab-page">
      <PageHead title="Actions & tools" sub="Things Captain can do in other systems during conversations: bookings, tickets, payments, CRM updates." />
      <FilterBar interval={false} />
      {body}
    </div>
  );
};

export default AiToolsPage;
