import moment from 'moment';
import { useUsersDirectory } from '@/hooks/use-users-directory';
import { useAnalyticsAccess } from '../access';
import { StackBars } from '../kit/charts';
import { fmtN, ofShare, pct } from '../kit/format';
import { EmptyState, FilterBar, Kpis, Meter, PageHead, Panel } from '../kit/ui';
import { usePeopleNames } from '../data/phone-data';
import { Loading, ReportUnreachable, SettingsLink, sinceLabel, useCaptainReport } from '../data/captain-data';
import { Foot, dayRows, ranged, sparkOf } from './parts';

interface ActionRow {
  action: string;
  requests: number;
  ok: number;
  failed: number;
  avg_seconds: number | null;
}

interface PersonRow {
  user_uuid: string | null;
  requests: number;
  ok: number;
  failed: number;
  by_action: Record<string, number>;
  cards_shown: number;
  cards_up: number;
  cards_down: number;
  last_at: string | null;
}

interface ServerCopilot {
  measured_since?: string | null;
  requests?: number;
  succeeded?: number;
  failed?: number;
  by_action?: ActionRow[];
  by_day?: { day: string; requests: number; ok: number }[];
  cards: { shown: number; up: number; down: number };
  people: PersonRow[];
}

/* What each logged request is, in the words the person saw it. */
const ACTION: Record<string, string> = {
  suggest_reply: 'Suggested replies (Inbox)',
  summary: 'Conversation summary (Inbox)',
  ask: 'Ask Copilot (on a call)',
  recap: 'Call summary (after a call)',
  chat: 'Copilot chat',
  rewrite: 'Rewrite',
  suggest_replies: 'Suggested replies (Messenger)',
  chat_ask: 'Ask Copilot (Messenger)',
};

const AiCopilotPage = () => {
  const { reach } = useAnalyticsAccess();
  /* Only the owner reads everyone's use; the server enforces the same rule. */
  const own = reach !== 'company';
  const report = useCaptainReport<ServerCopilot>('captain-copilot', 'copilot', own ? { mine: true } : {});
  const { users } = useUsersDirectory();
  const names = usePeopleNames(users || []);

  let body;
  if (!report.ready || report.isPending) {
    body = <Loading />;
  } else if (!report.on && report.capsFailed) {
    body = <ReportUnreachable onRetry={report.retryCaps} />;
  } else if (!report.on) {
    body = (
      <EmptyState title="Copilot use is not counted yet" icon="brain">
        Copilot suggests replies, summarises conversations and answers questions while people work in the Inbox and on calls. How often each person
        uses it is counted by the Captain report on the server, so nothing is shown here until it is installed.
        <span style={{ display: 'block', marginTop: 10 }}>
          <SettingsLink to="/admin-settings/captain/settings">Open Captain settings</SettingsLink>
        </span>
      </EmptyState>
    );
  } else if (report.isError || !report.data) {
    body = <EmptyState title="Could not load this report">Try again in a moment.</EmptyState>;
  } else {
    const d = report.data;
    const range = report.rangeLabel;
    const requests = d.requests ?? 0;
    const actions = Array.isArray(d.by_action) ? d.by_action : [];
    const people = Array.isArray(d.people) ? d.people : [];
    const cards = d.cards || { shown: 0, up: 0, down: 0 };
    const days = dayRows(d.by_day).map((x) => ({ ...x, failed: x.requests - x.ok }));
    const reqOf = (...names: string[]) => actions.filter((a) => names.includes(a.action)).reduce((t, a) => t + a.requests, 0);
    const okOf = (p: PersonRow, ...names: string[]) => names.reduce((t, n) => t + (p.by_action?.[n] ?? 0), 0);
    const nameOf = (uuid: string | null) => (uuid && names.byUuid[uuid]) || (uuid ? 'Person no longer listed' : 'Not recorded');
    const sorted = [...people].sort((a, b) => b.requests + b.cards_shown - (a.requests + a.cards_shown));
    body = (
      <>
        <Kpis
          items={[
            { label: 'Suggestions shown', icon: 'spark', value: fmtN(cards.shown), sub: ranged(range, 'live cards on calls') },
            {
              label: 'Marked helpful',
              icon: 'check',
              value: fmtN(cards.up),
              sub: ranged(range, `${ofShare(cards.up, cards.shown, 'of shown', 'none shown yet')}, ${fmtN(cards.down)} not helpful`),
            },
            { label: 'Rewrites', icon: 'note', value: fmtN(reqOf('rewrite')), sub: ranged(range, 'replies rewritten') },
            { label: 'Questions asked', icon: 'chat', value: fmtN(reqOf('ask', 'chat_ask', 'chat')), sub: ranged(range, 'on calls and in Messenger') },
            {
              label: 'Copilot requests',
              icon: 'brain',
              value: fmtN(requests),
              sub: ranged(range, `${ofShare(d.succeeded ?? 0, requests, 'answered', 'no requests')}, ${fmtN(d.failed)} failed`),
              spark: sparkOf(days.map((x) => x.requests)),
            },
          ]}
        />
        <Panel title={own ? 'My use' : 'By person'} flush>
          {sorted.length ? (
            <div className="ab-tw">
              <table className="ab-table">
                <thead>
                  <tr>
                    <th>Person</th>
                    <th className="n">Requests</th>
                    <th className="n">Cards shown</th>
                    <th>Marked helpful</th>
                    <th className="n">Rewrites</th>
                    <th className="n">Questions</th>
                    <th className="n">Failed</th>
                    <th>Last used</th>
                  </tr>
                </thead>
                <tbody>
                  {sorted.map((p) => (
                    <tr key={p.user_uuid || 'none'}>
                      <td><b>{nameOf(p.user_uuid)}</b></td>
                      <td className="n">{fmtN(p.requests)}</td>
                      <td className="n">{fmtN(p.cards_shown)}</td>
                      <td>{p.cards_shown ? <Meter value={pct(p.cards_up, p.cards_shown)} goal={50} /> : <span className="ab-muted ab-small">No cards</span>}</td>
                      <td className="n">{fmtN(okOf(p, 'rewrite'))}</td>
                      <td className="n">{fmtN(okOf(p, 'ask', 'chat_ask', 'chat'))}</td>
                      <td className="n">{fmtN(p.failed)}</td>
                      <td className="ab-small">{p.last_at ? moment(p.last_at).format('D MMM, HH:mm') : 'Not in this range'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState title="No Copilot use in this range" />
          )}
        </Panel>
        <div className="ab-cols2">
          {days.length > 1 ? (
            <Panel title="Requests per day">
              <StackBars data={days} keys={[{ key: 'ok', label: 'Answered' }, { key: 'failed', label: 'Failed' }]} />
            </Panel>
          ) : null}
          <Panel title="What it was used for" flush>
            {actions.length ? (
              <div className="ab-tw">
                <table className="ab-table">
                  <thead><tr><th>Feature</th><th className="n">Requests</th><th className="n">Answered</th><th className="n">Failed</th><th className="n">Avg time</th></tr></thead>
                  <tbody>
                    {actions.map((a) => (
                      <tr key={a.action}>
                        <td><b>{ACTION[a.action] || a.action}</b></td>
                        <td className="n">{fmtN(a.requests)}</td>
                        <td className="n">{fmtN(a.ok)}</td>
                        <td className="n">{fmtN(a.failed)}</td>
                        <td className="n">{a.avg_seconds == null ? 'Not measured' : `${a.avg_seconds.toFixed(1)} s`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <EmptyState title="No Copilot requests in this range" />
            )}
          </Panel>
        </div>
        <Foot>
          Suggestions are the cards Copilot shows on the phone console during calls; marked helpful is a thumbs up on a card. Each request is one time
          a person asked Copilot for something; answered means Copilot replied without an error. {sinceLabel(d.measured_since)}.
        </Foot>
      </>
    );
  }

  return (
    <div className="ab-page">
      <PageHead
        title={own ? 'My Copilot' : 'Copilot for agents'}
        sub="How people use Captain Copilot while they work: suggested replies, summaries and questions on calls."
      />
      <FilterBar interval={false} />
      {body}
    </div>
  );
};

export default AiCopilotPage;
