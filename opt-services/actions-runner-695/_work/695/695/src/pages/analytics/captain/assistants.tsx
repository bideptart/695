import moment from 'moment';
import { useAnalyticsAccess } from '../access';
import { HBars, StackBars } from '../kit/charts';
import { fmtN, fmtP, mmss, pct } from '../kit/format';
import { useAnalyticsRange } from '../kit/range';
import { EmptyState, FilterBar, Kpis, Meter, PageHead, Panel, Pill } from '../kit/ui';
import {
  CaptainDown,
  Loading,
  NoAssistants,
  ReportMissing,
  SettingsLink,
  inRange,
  sinceLabel,
  useCaptainAssistants,
  useCaptainConversations,
  useCaptainReport,
} from '../data/captain-data';

interface ChatFigures {
  conversations: number;
  ai_only: number;
  handed: number;
  handed_by_ai: number;
  taken_over: number;
  median_seconds: number | null;
  csat_avg: number | null;
  csat_count: number;
}

interface CallFigures {
  calls: number;
  calls_ai_resolved: number;
  calls_transferred: number;
  calls_unfinished: number;
  calls_no_exchange: number;
  call_median_seconds: number | null;
}

interface Reason {
  reason: string;
  count: number;
}

interface ServerAssistants {
  totals: ChatFigures & CallFigures & { leads: number };
  assistants: (ChatFigures & CallFigures & { id: string; name: string; leads: number })[];
  by_day: { day: string; conversations: number; ai_only: number; handed: number; calls: number; calls_ai_resolved: number; calls_transferred: number }[];
  handover: { chat: Reason[]; chat_ai_reasons: Reason[]; chat_ai_reasons_since: string | null; voice: Reason[] };
}

const length = (s: number | null | undefined) => (s == null ? 'Not measured' : s >= 3600 ? `${(s / 3600).toFixed(1)} h` : mmss(s));

const ServerView = ({ data }: { data: ServerAssistants }) => {
  const t = data.totals;
  const rows = (Array.isArray(data.assistants) ? data.assistants : []).filter((r) => r.conversations || r.calls || r.leads || r.id !== 'none');
  const days = (Array.isArray(data.by_day) ? data.by_day : []).map((d) => ({ ...d, label: moment(d.day).format('D MMM') }));
  const chatReasons = (data.handover?.chat || []).filter((x) => x.count > 0);
  const aiReasons = data.handover?.chat_ai_reasons || [];
  const voiceReasons = data.handover?.voice || [];
  return (
    <>
      <Kpis
        items={[
          { label: 'Chats', value: fmtN(t.conversations), sub: 'started in this range' },
          { label: 'Answered by AI only', value: fmtP(pct(t.ai_only, t.conversations), 0, 'No chats'), sub: `${fmtN(t.ai_only)} chats, no person stepped in` },
          { label: 'Chats handed to a person', value: fmtN(t.handed), sub: `${fmtN(t.handed_by_ai)} by the AI, ${fmtN(t.taken_over)} taken over` },
          { label: 'AI calls resolved', value: fmtN(t.calls_ai_resolved), sub: `of ${fmtN(t.calls)} calls, ${fmtN(t.calls_transferred)} transferred` },
          { label: 'Leads', value: fmtN(t.leads), sub: 'forms and lead tools submitted' },
        ]}
      />
      <div className="ab-cols2">
        <Panel title="Chats per day">
          <StackBars data={days} keys={[{ key: 'ai_only', label: 'Answered by AI only' }, { key: 'handed', label: 'Handed over' }]} />
        </Panel>
        <Panel title="AI calls per day">
          <StackBars data={days} keys={[{ key: 'calls_ai_resolved', label: 'Resolved by AI' }, { key: 'calls_transferred', label: 'Transferred' }]} />
        </Panel>
      </div>
      <div className="ab-cols3">
        <Panel title="Assistants" flush>
          <div className="ab-tw">
            <table className="ab-table">
              <thead>
                <tr>
                  <th>Assistant</th>
                  <th className="n">Chats</th>
                  <th>AI only</th>
                  <th className="n">Handed over</th>
                  <th className="n">Typical chat</th>
                  <th className="n">Calls</th>
                  <th>Resolved by AI</th>
                  <th className="n">Transferred</th>
                  <th className="n">CSAT</th>
                  <th className="n">Leads</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td><b>{r.name}</b></td>
                    <td className="n">{fmtN(r.conversations)}</td>
                    <td>{r.conversations ? <Meter value={pct(r.ai_only, r.conversations)} goal={60} /> : <span className="ab-muted">No chats</span>}</td>
                    <td className="n">{fmtN(r.handed)}</td>
                    <td className="n">{r.conversations ? length(r.median_seconds) : <span className="ab-muted">No chats</span>}</td>
                    <td className="n">{fmtN(r.calls)}</td>
                    <td>{r.calls ? <Meter value={pct(r.calls_ai_resolved, r.calls)} goal={60} /> : <span className="ab-muted">No calls</span>}</td>
                    <td className="n">{fmtN(r.calls_transferred)}</td>
                    <td className="n">{r.csat_avg == null ? <span className="ab-muted">No ratings</span> : `${r.csat_avg.toFixed(1)} (${fmtN(r.csat_count)})`}</td>
                    <td className="n">{fmtN(r.leads)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
        <Panel title="Why conversations were handed over">
          {chatReasons.length || voiceReasons.length || aiReasons.length ? (
            <div style={{ display: 'grid', gap: 14 }}>
              {chatReasons.length ? <HBars items={chatReasons.map((x) => ({ label: x.reason, value: x.count }))} /> : null}
              {aiReasons.length ? (
                <div>
                  <div className="ab-small ab-muted" style={{ marginBottom: 6 }}>Reasons the AI gave ({sinceLabel(data.handover.chat_ai_reasons_since).replace(/^C/, 'c')})</div>
                  <HBars items={aiReasons.map((x) => ({ label: x.reason, value: x.count }))} />
                </div>
              ) : null}
              {voiceReasons.length ? (
                <div>
                  <div className="ab-small ab-muted" style={{ marginBottom: 6 }}>Calls transferred to a person</div>
                  <HBars items={voiceReasons.map((x) => ({ label: x.reason, value: x.count }))} />
                </div>
              ) : null}
            </div>
          ) : (
            <EmptyState title="No hand-overs in this range" />
          )}
        </Panel>
      </div>
      <p className="ab-small ab-muted" style={{ margin: 0 }}>
        Answered by AI only: the assistant replied and no person ever stepped in. A chat counts as handed over when the AI passed it on or an agent
        replied. A call is resolved by AI when it ended without a transfer and the caller and the AI both spoke; {fmtN(t.calls_no_exchange)} calls
        ended before that and {fmtN(t.calls_unfinished)} never closed. Typical length is the median from the first to the last message.
      </p>
    </>
  );
};

const AiAssistantsPage = () => {
  const range = useAnalyticsRange();
  const { reach } = useAnalyticsAccess();
  const report = useCaptainReport<ServerAssistants>('captain-reports', 'assistants');
  const owner = reach === 'company';
  const { data, isPending } = useCaptainAssistants();
  const chats = useCaptainConversations(owner && report.ready && !report.on);

  let body;
  if (!report.ready) {
    body = <Loading />;
  } else if (report.on) {
    body = report.isPending ? <Loading /> : report.isError || !report.data ? <EmptyState title="Could not load this report">Try again in a moment.</EmptyState> : <ServerView data={report.data} />;
  } else if (isPending) {
    body = <Loading />;
  } else if (!data || !data.reachable) {
    body = <CaptainDown />;
  } else if (!data.assistants.length) {
    body = <NoAssistants />;
  } else {
    const list = data.assistants;
    const mine = (chats.data?.rows || []).filter((c) => inRange(c.created_at, range.value.from, range.value.to));
    const have = owner && chats.data?.ok;
    const countFor = (id: string) => mine.filter((c) => c.assistant_id === id);
    const isOn = (a: (typeof list)[number]) =>
      Object.prototype.hasOwnProperty.call(a.config, 'enabled') ? !!a.config.enabled : data.defaults.enabled !== false;
    const voiceFor = (id: string) => data.voiceChannels.filter((v: any) => String(v?.assistant_id) === id).length;
    const handed = have ? mine.filter((c) => c.owner === 'human').length : null;
    body = (
      <>
        <Kpis
          items={[
            { label: 'Assistants', value: fmtN(list.length), sub: `${list.filter(isOn).length} switched on` },
            { label: 'Voice lines', value: fmtN(data.voiceChannels.length), sub: 'numbers answered by an assistant' },
            { label: 'Chats in this range', value: have ? fmtN(mine.length) : 'Not shown', sub: have ? 'website and messaging' : 'owner only' },
            { label: 'Handed to a person', value: handed == null ? 'Not shown' : fmtN(handed), sub: have ? fmtP(pct(handed || 0, mine.length)) + ' of chats' : 'owner only' },
            { label: 'Solved by AI', value: 'Needs report', sub: 'waits for the Captain report' },
          ]}
        />
        <div className="ab-cols3">
          <Panel title="Assistants" flush>
            <div className="ab-tw">
              <table className="ab-table">
                <thead>
                  <tr>
                    <th>Assistant</th>
                    <th>Status</th>
                    <th>Model</th>
                    <th className="n">Voice lines</th>
                    <th className="n">Chats</th>
                    <th className="n">Handed over</th>
                    <th className="n">Guardrails</th>
                  </tr>
                </thead>
                <tbody>
                  {list.map((a) => {
                    const mineA = countFor(a.id);
                    return (
                      <tr key={a.id}>
                        <td>
                          <b>{a.name}</b>
                          {a.description ? <div className="ab-muted ab-small">{a.description}</div> : null}
                        </td>
                        <td>{isOn(a) ? <Pill tone="good" dot>On</Pill> : <Pill tone="mute" dot>Off</Pill>}</td>
                        <td>{String(a.config.model || data.defaults.model || '') || <span className="ab-muted">Company default</span>}</td>
                        <td className="n">{fmtN(voiceFor(a.id))}</td>
                        <td className="n">{have ? fmtN(mineA.length) : <span className="ab-muted">Not shown</span>}</td>
                        <td className="n">{have ? fmtN(mineA.filter((c) => c.owner === 'human').length) : <span className="ab-muted">Not shown</span>}</td>
                        <td className="n">{fmtN(a.guardrails.length)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Panel>
          <Panel title="Why conversations were handed over">
            <ReportMissing title="Hand-over reasons are not recorded yet" />
          </Panel>
        </div>
        <p className="ab-small ab-muted" style={{ margin: 0 }}>
          Solved by AI, predicted CSAT, average length and leads per assistant wait for the Captain report on the server.
          {owner ? ' Chat counts are taken from the latest conversations Captain lists, not a full count.' : ' Chat counts are shown to the account owner only.'}{' '}
          <SettingsLink to="/admin-settings/captain/assistants">Open Captain assistants</SettingsLink>
        </p>
      </>
    );
  }

  return (
    <div className="ab-page">
      <PageHead title="Assistants" sub="Each Captain assistant: the chats and calls it handled, how many it resolved and how many went to a person." />
      <FilterBar interval={false} />
      {body}
    </div>
  );
};

export default AiAssistantsPage;
