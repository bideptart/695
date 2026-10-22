import { useMemo } from 'react';
import { useAnalyticsAccess } from '../access';
import { StackBars } from '../kit/charts';
import { fmtN } from '../kit/format';
import { EmptyState, FilterBar, Kpis, PageHead, Panel, SkelBlock } from '../kit/ui';
import { useDigitalData } from './digital-data';
import { useExportRows } from '../kit/head-actions';

/* Conversations handled on WhatsApp, email, web chat and the other messaging
   channels. The server report answers it all when installed; otherwise the
   counts come from inbox-api's own filter (exact) and the reply time from the
   latest conversations (said so on the page). */

const duration = (secs: number | null | undefined) => {
  if (secs == null || !Number.isFinite(secs)) return '—';
  const s = Math.round(secs);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
};

const dayLabel = (ymd: string) =>
  new Date(`${ymd}T00:00:00`).toLocaleDateString([], { day: 'numeric', month: 'short' });

const CcDigitalPage = () => {
  const { reach } = useAnalyticsAccess();
  const { range, query, ownOnly, ready, unconfigured } = useDigitalData();
  const data = query.data;
  const title = reach === 'self' ? 'My conversations' : 'Digital channels';

  const chart = useMemo(
    () => (data?.days || []).map((d) => ({ label: dayLabel(d.day), resolved: d.resolved, open: d.open })),
    [data],
  );

  useExportRows(
    ownOnly ? 'my-conversations-by-inbox' : 'conversations-by-inbox',
    ['Inbox', 'Channel', 'Conversations', 'Resolved', 'Still open', 'Average first reply seconds'],
    data ? data.inboxes.map((r) => [r.name, r.channel, r.total, r.resolved, r.open, r.firstReplyAvgS == null ? '' : Math.round(r.firstReplyAvgS)]) : null,
  );

  const loading = !ready || query.isPending || query.isFetching;
  const sampled = data?.source === 'inbox' && data.rowsOfTotal > data.rowsRead;

  return (
    <div className="ab-page">
      <PageHead saveView
        title={title}
        sub={
          ownOnly
            ? 'Conversations assigned to you on WhatsApp, email, web chat and the other channels'
            : 'Conversations handled on WhatsApp, email, web chat and the other messaging channels'
        }
      />
      <FilterBar interval={false} />

      {unconfigured ? (
        <div data-testid="digital-unconfigured">
          <EmptyState title="The messaging service is not connected to this site" icon="alert">
            This site has no address for the inbox service, so conversations cannot be read here. Nothing is counted until it is set.
          </EmptyState>
        </div>
      ) : query.isError ? (
        <EmptyState title="Could not load conversations">Try again in a moment.</EmptyState>
      ) : !data && loading ? (
        <SkelBlock />
      ) : !data ? (
        <EmptyState title="Your conversations could not be identified">Sign in again to see your own figures.</EmptyState>
      ) : (
        <>
          <Kpis
            items={[
              { label: 'Conversations', value: fmtN(data.total), sub: `started ${range.label.toLowerCase()}` },
              { label: 'Resolved', value: fmtN(data.resolved), tone: 'good', sub: 'of those started in the range' },
              {
                label: 'Still open',
                value: fmtN(data.open),
                tone: data.open ? 'warn' : '',
                sub: 'open, pending or snoozed',
              },
              {
                label: 'Average first reply',
                value: duration(data.firstReplyAvgS),
                sub:
                  data.firstReplyAvgS == null
                    ? 'no replied conversations in the range'
                    : sampled
                      ? `from the latest ${fmtN(data.rowsRead)} conversations`
                      : 'time to the first answer',
              },
            ]}
          />

          {data.source === 'report' ? null : (
            <div className="ab-small ab-muted" style={{ margin: '0 0 12px' }}>
              Resolution time is not recorded for these channels yet, so it is not shown. Customer satisfaction{' '}
              {data.csatAvg != null
                ? `averages ${data.csatAvg.toFixed(1)} out of 5 across the ratings in the latest ${fmtN(data.rowsRead)} conversations.`
                : 'has no ratings in this range.'}
              {ownOnly ? '' : ' A per-person breakdown needs the conversations report.'}
            </div>
          )}
          {data.source === 'report' && (data.resolutionAvgS != null || data.csatAvg != null) ? (
            <div className="ab-small ab-muted" style={{ margin: '0 0 12px' }}>
              {data.resolutionAvgS != null ? `Average resolution time ${duration(data.resolutionAvgS)}. ` : ''}
              {data.csatAvg != null ? `Customer satisfaction ${data.csatAvg.toFixed(1)} out of 5.` : ''}
            </div>
          ) : null}

          <Panel title="Resolved and still open, by day">
            {chart.length ? (
              <StackBars
                data={chart}
                keys={[
                  { key: 'resolved', label: 'Resolved' },
                  { key: 'open', label: 'Still open' },
                ]}
              />
            ) : (
              <EmptyState title="No daily chart for this range">
                {data.daysSkipped
                  ? 'Daily counts are made one day at a time, so they are shown for ranges of up to 14 days. Pick a shorter range.'
                  : 'Pick a range of two or more days to see conversations day by day.'}
              </EmptyState>
            )}
          </Panel>

          <Panel title="By inbox" flush>
            {data.inboxes.length === 0 ? (
              <EmptyState title="No conversations in this range">
                When customers message your inboxes, the counts appear here.
              </EmptyState>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table className="ab-table">
                  <thead>
                    <tr>
                      <th>Inbox</th>
                      <th>Channel</th>
                      <th className="n">Conversations</th>
                      <th className="n">Resolved</th>
                      <th className="n">Still open</th>
                      <th className="n">Average first reply</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.inboxes.map((r) => (
                      <tr key={r.id}>
                        <td>
                          <b>{r.name}</b>
                        </td>
                        <td>{r.channel}</td>
                        <td className="n">{fmtN(r.total)}</td>
                        <td className="n">{fmtN(r.resolved)}</td>
                        <td className="n">{fmtN(r.open)}</td>
                        <td className="n">{duration(r.firstReplyAvgS)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </>
      )}
    </div>
  );
};

export default CcDigitalPage;
