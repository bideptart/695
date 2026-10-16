import moment from 'moment';
import { useUsersDirectory } from '@/hooks/use-users-directory';
import { useAnalyticsAccess } from '../access';
import { StackBars } from '../kit/charts';
import { fmtN, fmtP, pct } from '../kit/format';
import { EmptyState, FilterBar, Kpis, PageHead, Panel } from '../kit/ui';
import { usePeopleNames } from '../data/phone-data';
import { Loading, SettingsLink, sinceLabel, useCaptainReport } from '../data/captain-data';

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
const ORDER = ['suggest_reply', 'summary', 'ask', 'recap', 'chat'];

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
    const requests = d.requests ?? 0;
    const actions = Array.isArray(d.by_action) ? d.by_action : [];
    const people = Array.isArray(d.people) ? d.people : [];
    const cards = d.cards || { shown: 0, up: 0, down: 0 };
    const days = (Array.isArray(d.by_day) ? d.by_day : []).map((x) => ({ ...x, label: moment(x.day).format('D MMM'), failed: x.requests - x.ok }));
    const cols = [...ORDER.filter((a) => actions.some((x) => x.action === a)), ...actions.map((x) => x.action).filter((a) => !ORDER.includes(a))];
    const nameOf = (uuid: string | null) => (uuid && names.byUuid[uuid]) || (uuid ? 'Person no longer listed' : 'Not recorded');
    body = (
      <>
        <Kpis
          items={[
            { label: 'Copilot requests', value: fmtN(requests), sub: sinceLabel(d.measured_since).replace(/^C/, 'c') },
            { label: 'Answered', value: fmtP(pct(d.succeeded ?? 0, requests), 0, 'No requests'), sub: `${fmtN(d.failed)} failed` },
            { label: 'People using it', value: fmtN(people.filter((p) => p.requests || p.cards_shown).length) },
            { label: 'Live call cards shown', value: fmtN(cards.shown), sub: `${fmtN(cards.up)} thumbs up, ${fmtN(cards.down)} down` },
          ]}
        />
        <Panel title="Requests per day">
          <StackBars data={days} keys={[{ key: 'ok', label: 'Answered' }, { key: 'failed', label: 'Failed' }]} />
        </Panel>
        <div className="ab-cols2">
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
          <Panel title={own ? 'My use' : 'By person'} flush>
            {people.length ? (
              <div className="ab-tw">
                <table className="ab-table">
                  <thead>
                    <tr>
                      <th>Person</th>
                      {cols.map((a) => (
                        <th key={a} className="n">{(ACTION[a] || a).replace(/ \(.*\)$/, '')}</th>
                      ))}
                      <th className="n">Failed</th>
                      <th className="n">Call cards</th>
                      <th>Last used</th>
                    </tr>
                  </thead>
                  <tbody>
                    {people.map((p) => (
                      <tr key={p.user_uuid || 'none'}>
                        <td><b>{nameOf(p.user_uuid)}</b></td>
                        {cols.map((a) => (
                          <td key={a} className="n">{fmtN(p.by_action?.[a] ?? 0)}</td>
                        ))}
                        <td className="n">{fmtN(p.failed)}</td>
                        <td className="n">{p.cards_shown ? `${fmtN(p.cards_shown)} (${fmtN(p.cards_up)} up)` : '0'}</td>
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
        </div>
        <p className="ab-small ab-muted" style={{ margin: 0 }}>
          Each request is one time a person asked Copilot for something; answered means Copilot replied without an error. Rewrite, suggested
          replies and Ask in Messenger are not counted: Captain does not provide them yet, so the Messenger uses its own built-in text instead.
          Live call cards are the suggestions shown on the phone console during calls.
        </p>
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
