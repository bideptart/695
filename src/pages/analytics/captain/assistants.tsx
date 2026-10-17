import { useAnalyticsAccess } from '../access';
import { HBars, StackBars } from '../kit/charts';
import { fmtN, fmtP, pct } from '../kit/format';
import { useAnalyticsRange } from '../kit/range';
import { EmptyState, FilterBar, Kpis, Meter, PageHead, Panel, Pill } from '../kit/ui';
import {
  CaptainDown,
  Loading,
  NoAssistants,
  ReportMissing,
  ReportUnreachable,
  SettingsLink,
  inRange,
  sinceLabel,
  useCaptainAssistants,
  useCaptainConversations,
  useCaptainReport,
} from '../data/captain-data';
import { Foot, type Reason, count, dayRows, lengthOf, mergeReasons, ranged, sparkOf } from './parts';

interface ChatFigures {
  conversations: number;
  ai_only: number;
  handed: number;
  handed_by_ai: number;
  taken_over: number;
  no_message?: number;
  resolved?: number;
  open?: number;
  avg_seconds?: number | null;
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
  call_avg_seconds?: number | null;
  call_median_seconds: number | null;
}

export interface ServerAssistants {
  totals: ChatFigures & CallFigures & { leads: number };
  assistants: (ChatFigures & CallFigures & { id: string; name: string; leads: number })[];
  by_day: { day: string; conversations: number; ai_only: number; handed: number; calls: number; calls_ai_resolved: number; calls_transferred: number }[];
  handover: { chat: Reason[]; chat_ai_reasons: Reason[]; chat_ai_reasons_since: string | null; voice: Reason[] };
}

/** Solved without a person, chats and calls together: the AI's containment. */
export const solvedByAi = (r: ChatFigures & CallFigures) => pct((r.ai_only || 0) + (r.calls_ai_resolved || 0), (r.conversations || 0) + (r.calls || 0));

/** Every hand-over reason the report has, chats and calls in one list. */
export const handoverReasons = (data: ServerAssistants) => {
  const chat = (data.handover?.chat || []).filter((x) => x.count > 0);
  const ai = data.handover?.chat_ai_reasons || [];
  /* The AI's own reasons replace "The AI handed the chat over" when they were logged. */
  const chatList = ai.length ? [...ai, ...chat.filter((x) => !/^The AI handed/i.test(x.reason))] : chat;
  return mergeReasons(chatList, data.handover?.voice);
};

const GOAL = 60;

const ServerView = ({ data, range, lines }: { data: ServerAssistants; range: string; lines: any[] }) => {
  const t = data.totals;
  const rows = (Array.isArray(data.assistants) ? data.assistants : []).filter((r) => r.conversations || r.calls || r.leads || r.id !== 'none');
  const days = dayRows(data.by_day);
  const reasons = handoverReasons(data);
  const all = (t.conversations || 0) + (t.calls || 0);
  const solved = solvedByAi(t);
  const lineOf = (id: string) => lines.filter((v: any) => String(v?.assistant_id) === id).map((v: any) => String(v?.phone_number || '')).filter(Boolean);
  return (
    <>
      <Kpis
        items={[
          {
            label: 'Conversations',
            icon: 'spark',
            value: fmtN(all),
            sub: ranged(range, `${count(t.conversations, 'chat')}, ${count(t.calls, 'call')}`),
            spark: sparkOf(days.map((d) => d.conversations + d.calls)),
          },
          {
            label: 'Solved by AI',
            icon: 'check',
            value: fmtP(solved, 0, 'No conversations'),
            sub: ranged(range, `goal ${GOAL}%`),
            tone: solved != null && solved < GOAL ? 'warn' : '',
            tip: 'Chats the AI answered with no person stepping in, and calls that ended without a transfer after a real exchange.',
          },
          {
            label: 'Handed to a person',
            icon: 'users',
            value: fmtN((t.handed || 0) + (t.calls_transferred || 0)),
            sub: ranged(range, `${count(t.handed, 'chat')}, ${count(t.calls_transferred, 'call')}`),
          },
          {
            label: 'Customer rating',
            icon: 'star',
            value: t.csat_avg == null ? 'No ratings' : `${t.csat_avg.toFixed(1)} / 5`,
            sub: ranged(range, count(t.csat_count, 'rating')),
          },
          {
            label: 'Avg length',
            icon: 'clock',
            value: lengthOf(t.avg_seconds ?? t.median_seconds, 'No chats'),
            sub: ranged(range, `chats; calls ${lengthOf(t.call_avg_seconds ?? t.call_median_seconds, 'none')}`),
          },
        ]}
      />
      <div className="ab-cols3">
        <Panel title="Assistants" flush>
          <div className="ab-tw">
            <table className="ab-table">
              <thead>
                <tr>
                  <th>Assistant</th>
                  <th className="n">Conversations</th>
                  <th>Solved by AI</th>
                  <th className="n">Handed over</th>
                  <th className="n">Avg length</th>
                  <th className="n">Rating</th>
                  <th className="n">Leads</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const where = lineOf(r.id);
                  const n = (r.conversations || 0) + (r.calls || 0);
                  const channel = [r.calls || where.length ? 'Voice' : '', r.conversations ? 'Web chat' : ''].filter(Boolean).join(', ');
                  return (
                    <tr key={r.id}>
                      <td>
                        <b>{r.name}</b>
                        <span className="cap-sub">
                          {channel || 'Nothing in this range'}
                          {where.length ? <span className="cap-mono"> · {where.join(', ')}</span> : null}
                        </span>
                      </td>
                      <td className="n">{fmtN(n)}</td>
                      <td>{n ? <Meter value={solvedByAi(r)} goal={GOAL} /> : <span className="ab-muted ab-small">No conversations</span>}</td>
                      <td className="n">{fmtN((r.handed || 0) + (r.calls_transferred || 0))}</td>
                      <td className="n">{r.conversations ? lengthOf(r.avg_seconds ?? r.median_seconds) : <span className="ab-muted">No chats</span>}</td>
                      <td className="n">{r.csat_avg == null ? <span className="ab-muted">No ratings</span> : `${r.csat_avg.toFixed(1)} / 5`}</td>
                      <td className="n">{fmtN(r.leads)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>
        <Panel title="Why conversations were handed over">
          {reasons.length ? <HBars items={reasons} color="var(--ab-ai, var(--ab-s1))" /> : <EmptyState title="No hand-overs in this range" />}
        </Panel>
      </div>
      {days.length > 1 ? (
        <div className="ab-cols2">
          <Panel title="Chats per day">
            <StackBars data={days} keys={[{ key: 'ai_only', label: 'Answered by AI only' }, { key: 'handed', label: 'Handed over' }]} />
          </Panel>
          <Panel title="AI calls per day">
            <StackBars data={days} keys={[{ key: 'calls_ai_resolved', label: 'Resolved by AI' }, { key: 'calls_transferred', label: 'Transferred' }]} />
          </Panel>
        </div>
      ) : null}
      <Foot>
        Solved by AI: a chat the assistant answered with no person stepping in, or a call that ended without a transfer after the caller and the AI
        both spoke ({fmtN(t.calls_no_exchange)} calls ended before that, {fmtN(t.calls_unfinished)} never closed). Rating is the score customers
        gave at the end of a chat. Hand-over reasons the AI gives are {sinceLabel(data.handover?.chat_ai_reasons_since).replace(/^C/, 'c')}.
      </Foot>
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
    body = report.isPending ? (
      <Loading />
    ) : report.isError || !report.data ? (
      <EmptyState title="Could not load this report">Try again in a moment.</EmptyState>
    ) : (
      <ServerView data={report.data} range={report.rangeLabel} lines={data?.voiceChannels || []} />
    );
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
        {report.capsFailed ? <ReportUnreachable onRetry={report.retryCaps} /> : null}
        <Kpis
          items={[
            { label: 'Assistants', value: fmtN(list.length), sub: `${list.filter(isOn).length} switched on` },
            { label: 'Voice lines', value: fmtN(data.voiceChannels.length), sub: 'numbers answered by an assistant' },
            { label: 'Chats', value: have ? fmtN(mine.length) : 'Not shown', sub: have ? ranged(report.rangeLabel, 'website and messaging') : 'owner only' },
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
