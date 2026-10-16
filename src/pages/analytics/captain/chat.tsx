import { useMemo } from 'react';
import moment from 'moment';
import { HBars, StackBars } from '../kit/charts';
import { fmtN, fmtP, pct } from '../kit/format';
import { useAnalyticsRange } from '../kit/range';
import { EmptyState, FilterBar, Kpis, PageHead, Panel, Pill } from '../kit/ui';
import { Loading, inRange, sinceLabel, useCaptainConversations, useCaptainReport } from '../data/captain-data';

interface ChatFigures {
  conversations: number;
  ai_only: number;
  handed: number;
  handed_by_ai: number;
  taken_over: number;
  resolved: number;
  open: number;
  median_seconds: number | null;
}

interface ServerChat {
  totals: ChatFigures;
  ai_reply_time: { replies: number; avg_seconds: number | null; median_seconds: number | null; since: string | null } | null;
  by_inbox: (ChatFigures & { inbox: string })[];
  pages: { page: string; count: number }[];
  by_day: { day: string; chats: number; ai_only: number; handed: number }[];
}

const ServerView = ({ data }: { data: ServerChat }) => {
  const t = data.totals;
  const inboxes = Array.isArray(data.by_inbox) ? data.by_inbox : [];
  const pages = Array.isArray(data.pages) ? data.pages : [];
  const days = (Array.isArray(data.by_day) ? data.by_day : []).map((d) => ({ ...d, label: moment(d.day).format('D MMM') }));
  const reply = data.ai_reply_time;
  return (
    <>
      <Kpis
        items={[
          { label: 'Chats', value: fmtN(t.conversations), sub: 'started in this range' },
          { label: 'Answered by AI only', value: fmtP(pct(t.ai_only, t.conversations), 0, 'No chats'), sub: `${fmtN(t.ai_only)} chats` },
          { label: 'Handed to a person', value: fmtN(t.handed), sub: `${fmtN(t.handed_by_ai)} by the AI, ${fmtN(t.taken_over)} taken over` },
          { label: 'Still open', value: fmtN(t.open), sub: `${fmtN(t.resolved)} marked resolved`, tone: t.open ? 'warn' : '' },
          {
            label: 'AI reply time',
            value: reply && reply.median_seconds != null ? `${reply.median_seconds.toFixed(1)} s` : 'Not measured yet',
            sub: reply ? `median of ${fmtN(reply.replies)} replies · ${sinceLabel(reply.since).replace(/^C/, 'c')}` : 'waits for the reply log',
          },
        ]}
      />
      <Panel title="Chats per day">
        <StackBars data={days} keys={[{ key: 'ai_only', label: 'Answered by AI only' }, { key: 'handed', label: 'Handed to a person' }]} />
      </Panel>
      <div className="ab-cols2">
        <Panel title="By inbox" flush>
          <div className="ab-tw">
            <table className="ab-table">
              <thead>
                <tr><th>Inbox</th><th className="n">Chats</th><th className="n">AI only</th><th className="n">Handed over</th><th className="n">Open</th></tr>
              </thead>
              <tbody>
                {inboxes.map((c) => (
                  <tr key={c.inbox}><td><b>{c.inbox}</b></td><td className="n">{fmtN(c.conversations)}</td><td className="n">{fmtN(c.ai_only)}</td><td className="n">{fmtN(c.handed)}</td><td className="n">{fmtN(c.open)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
        <Panel title="Pages where chats start">
          {pages.length ? <HBars items={pages.map((p) => ({ label: p.page, value: p.count }))} /> : <EmptyState title="No page data in this range" />}
        </Panel>
      </div>
      <p className="ab-small ab-muted" style={{ margin: 0 }}>
        Every chat started in this range is counted. Answered by AI only means the assistant replied and no person stepped in. AI reply time is
        how long the assistant took to write each reply; it is logged from the day the Captain report was installed.
      </p>
    </>
  );
};

const STATUS_LABEL: Record<string, string> = { open: 'Open', pending: 'Pending', resolved: 'Resolved', snoozed: 'Snoozed' };

/* Website widget and messaging chats. Lists customer conversations, so it is the owner's page. */
const AiChatPage = () => {
  const range = useAnalyticsRange();
  const report = useCaptainReport<ServerChat>('captain-reports', 'chat');
  const { data, isPending } = useCaptainConversations(report.ready && !report.on);

  const view = useMemo(() => {
    const rows = (data?.rows || []).filter((c) => inRange(c.created_at, range.value.from, range.value.to));
    const days = new Map<string, { label: string; ai: number; human: number }>();
    const start = moment(range.value.from).startOf('day');
    const end = moment(range.value.to).startOf('day');
    for (let d = start.clone(); !d.isAfter(end) && days.size < 62; d.add(1, 'day')) {
      days.set(d.format('YYYY-MM-DD'), { label: d.format('D MMM'), ai: 0, human: 0 });
    }
    rows.forEach((c) => {
      const slot = days.get(moment(c.created_at).format('YYYY-MM-DD'));
      if (slot) slot[c.owner === 'human' ? 'human' : 'ai'] += 1;
    });
    const tally = (key: (c: (typeof rows)[number]) => string) => {
      const m = new Map<string, number>();
      rows.forEach((c) => m.set(key(c), (m.get(key(c)) || 0) + 1));
      return [...m.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value);
    };
    const latest = [...rows].sort((a, b) => moment(b.last_message_at || b.created_at).valueOf() - moment(a.last_message_at || a.created_at).valueOf()).slice(0, 10);
    return {
      rows,
      days: [...days.values()],
      byInbox: tally((c) => c.inbox_name || (c.source === 'messenger' ? 'Messaging' : 'Website widget')),
      byStatus: tally((c) => STATUS_LABEL[c.status] || c.status),
      handed: rows.filter((c) => c.owner === 'human').length,
      open: rows.filter((c) => c.status === 'open' || c.status === 'pending').length,
      latest,
    };
  }, [data, range.value.from, range.value.to]);

  let body;
  if (!report.ready) {
    body = <Loading />;
  } else if (report.on) {
    body = report.isPending ? <Loading /> : report.isError || !report.data ? <EmptyState title="Could not load this report">Try again in a moment.</EmptyState> : <ServerView data={report.data} />;
  } else if (isPending) {
    body = <Loading />;
  } else if (!data?.ok) {
    body = <EmptyState title="Chats could not be loaded" icon="alert">Captain did not answer. Try again in a moment.</EmptyState>;
  } else if (!view.rows.length) {
    body = (
      <EmptyState title="No chats in this range" icon="chat">
        Website and messaging chats answered by an assistant show here once visitors start them.
      </EmptyState>
    );
  } else {
    body = (
      <>
        <Kpis
          items={[
            { label: 'Chats', value: fmtN(view.rows.length), sub: 'started in this range' },
            { label: 'Handed to a person', value: fmtN(view.handed), sub: `${fmtP(pct(view.handed, view.rows.length))} of chats` },
            { label: 'Still with the AI', value: fmtN(view.rows.length - view.handed) },
            { label: 'Open or pending', value: fmtN(view.open), tone: view.open ? 'warn' : '' },
            { label: 'Solved by AI', value: 'Needs report', sub: 'waits for the Captain report' },
          ]}
        />
        <Panel title="Chats per day">
          <StackBars
            data={view.days}
            keys={[{ key: 'ai', label: 'With the AI' }, { key: 'human', label: 'Handed to a person' }]}
          />
        </Panel>
        <div className="ab-cols2">
          <Panel title="By inbox">
            <HBars items={view.byInbox} />
          </Panel>
          <Panel title="By status">
            <HBars items={view.byStatus} />
          </Panel>
        </div>
        <Panel title="Latest chats" flush>
          <div className="ab-tw">
            <table className="ab-table">
              <thead>
                <tr><th>Visitor</th><th>Inbox</th><th>Last message</th><th>Handled by</th><th>Status</th><th>When</th></tr>
              </thead>
              <tbody>
                {view.latest.map((c) => (
                  <tr key={c.id}>
                    <td><b>{c.visitor}</b></td>
                    <td>{c.inbox_name || (c.source === 'messenger' ? 'Messaging' : 'Website widget')}</td>
                    <td className="ab-small" style={{ maxWidth: 320, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.last_message || <span className="ab-muted">No message</span>}</td>
                    <td>{c.owner === 'human' ? <Pill tone="warn">Person</Pill> : <Pill tone="good">AI</Pill>}</td>
                    <td>{STATUS_LABEL[c.status] || c.status}</td>
                    <td className="ab-small">{c.last_message_at ? moment(c.last_message_at).format('D MMM, HH:mm') : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
        <p className="ab-small ab-muted" style={{ margin: 0 }}>
          Counted from the conversations Captain lists (a capped list, not a full count). First answer time, solved by AI and the pages where chats
          start wait for the Captain report on the server.
        </p>
      </>
    );
  }

  return (
    <div className="ab-page">
      <PageHead title="Chat & widget" sub="Website widget and messaging conversations answered by Captain." />
      <FilterBar interval={false} />
      {body}
    </div>
  );
};

export default AiChatPage;
