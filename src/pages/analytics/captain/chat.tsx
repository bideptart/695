import { useMemo } from 'react';
import moment from 'moment';
import { HBars, StackBars } from '../kit/charts';
import { fmtN, fmtP, pct } from '../kit/format';
import { useAnalyticsRange } from '../kit/range';
import { EmptyState, FilterBar, Kpis, PageHead, Panel, Pill } from '../kit/ui';
import { Loading, inRange, useCaptainConversations, useCaptainReport } from '../data/captain-data';

interface ServerChat {
  chats: number;
  solved: number;
  handed: number;
  first_answer_seconds: number | null;
  no_message: number | null;
  by_channel: { channel: string; chats: number; solved: number; handed: number }[];
  pages: { page: string; count: number }[];
}

const ServerView = ({ data }: { data: ServerChat }) => {
  const channels = Array.isArray(data.by_channel) ? data.by_channel : [];
  const pages = Array.isArray(data.pages) ? data.pages : [];
  return (
    <>
      <Kpis
        items={[
          { label: 'AI chats', value: fmtN(data.chats) },
          { label: 'Solved by AI', value: fmtP(pct(data.solved, data.chats)) },
          { label: 'Handed to a person', value: fmtN(data.handed) },
          { label: 'First answer', value: data.first_answer_seconds == null ? 'Not measured' : `${data.first_answer_seconds.toFixed(0)} s` },
          { label: 'Widget opened, no message', value: data.no_message == null ? 'Not measured' : fmtN(data.no_message) },
        ]}
      />
      <div className="ab-cols2">
        <Panel title="By channel" flush>
          <div className="ab-tw">
            <table className="ab-table">
              <thead>
                <tr><th>Channel</th><th className="n">Chats</th><th className="n">Solved by AI</th><th className="n">Handed over</th></tr>
              </thead>
              <tbody>
                {channels.map((c) => (
                  <tr key={c.channel}><td><b>{c.channel}</b></td><td className="n">{fmtN(c.chats)}</td><td className="n">{fmtN(c.solved)}</td><td className="n">{fmtN(c.handed)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
        <Panel title="Pages where chats start">
          {pages.length ? <HBars items={pages.map((p) => ({ label: p.page, value: p.count }))} /> : <EmptyState title="No page data in this range" />}
        </Panel>
      </div>
    </>
  );
};

const STATUS_LABEL: Record<string, string> = { open: 'Open', pending: 'Pending', resolved: 'Resolved', snoozed: 'Snoozed' };

/* Website widget and messaging chats. Lists customer conversations, so it is the owner's page. */
const AiChatPage = () => {
  const range = useAnalyticsRange();
  const report = useCaptainReport<ServerChat>('captain-reports', 'chat');
  const { data, isPending } = useCaptainConversations(true);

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
  if (report.on) {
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
