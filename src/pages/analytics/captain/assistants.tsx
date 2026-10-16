import { useAnalyticsAccess } from '../access';
import { HBars } from '../kit/charts';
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
  useCaptainAssistants,
  useCaptainConversations,
  useCaptainReport,
} from '../data/captain-data';

interface ServerAssistants {
  conversations: number;
  solved: number;
  handed: number;
  csat: number | null;
  avg_seconds: number | null;
  rows: { id: string; name: string; channel: string; conversations: number; solved: number; handed: number; avg_seconds: number | null; csat: number | null; leads: number }[];
  handover_reasons: { reason: string; count: number }[];
}

const ServerView = ({ data }: { data: ServerAssistants }) => {
  const rows = Array.isArray(data.rows) ? data.rows : [];
  const reasons = Array.isArray(data.handover_reasons) ? data.handover_reasons : [];
  return (
    <>
      <Kpis
        items={[
          { label: 'Conversations', value: fmtN(data.conversations) },
          { label: 'Solved by AI', value: fmtP(pct(data.solved, data.conversations)), sub: 'goal 60%' },
          { label: 'Handed to a person', value: fmtN(data.handed) },
          { label: 'Predicted CSAT', value: data.csat == null ? 'Not measured' : `${data.csat.toFixed(1)} / 5` },
          { label: 'Avg length', value: data.avg_seconds == null ? 'Not measured' : mmss(data.avg_seconds) },
        ]}
      />
      <div className="ab-cols3">
        <Panel title="Assistants" flush>
          <div className="ab-tw">
            <table className="ab-table">
              <thead>
                <tr>
                  <th>Assistant</th>
                  <th>Channel</th>
                  <th className="n">Conversations</th>
                  <th>Solved by AI</th>
                  <th className="n">Handed over</th>
                  <th className="n">Avg length</th>
                  <th className="n">CSAT</th>
                  <th className="n">Leads</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td><b>{r.name}</b></td>
                    <td>{r.channel}</td>
                    <td className="n">{fmtN(r.conversations)}</td>
                    <td><Meter value={pct(r.solved, r.conversations)} goal={60} /></td>
                    <td className="n">{fmtN(r.handed)}</td>
                    <td className="n">{r.avg_seconds == null ? 'Not measured' : mmss(r.avg_seconds)}</td>
                    <td className="n">{r.csat == null ? 'Not measured' : r.csat.toFixed(1)}</td>
                    <td className="n">{fmtN(r.leads)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
        <Panel title="Why conversations were handed over">
          {reasons.length ? <HBars items={reasons.map((x) => ({ label: x.reason, value: x.count }))} /> : <EmptyState title="No hand-overs in this range" />}
        </Panel>
      </div>
    </>
  );
};

const AiAssistantsPage = () => {
  const range = useAnalyticsRange();
  const { reach } = useAnalyticsAccess();
  const report = useCaptainReport<ServerAssistants>('captain-reports', 'assistants');
  const owner = reach === 'company';
  const { data, isPending } = useCaptainAssistants();
  const chats = useCaptainConversations(owner && !report.on);

  let body;
  if (report.on) {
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
      <PageHead title="Assistants" sub="Each Captain assistant: whether it is on, which model and lines it uses, and how many chats it handled." />
      <FilterBar interval={false} />
      {body}
    </div>
  );
};

export default AiAssistantsPage;
