import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { campaignList, getCampaignComplianceReport } from '@/services/api';
import { DIAL_METHOD_LABEL } from '@/pages/auto-dialer/campaign/campaign-ui';
import buildCampaignRows, {
  ABANDON_CAP_PERCENT,
  summariseCampaignRows,
  type CampaignPerfRow,
  type ComplianceDayRow,
} from '@/pages/performance/campaign-rows';
import { useExportRows } from '../kit/head-actions';
import { StackBars } from '../kit/charts';
import { fmtN } from '../kit/format';
import { useAnalyticsRange } from '../kit/range';
import { CompanyFiguresOnly, EmptyState, FilterBar, Kpis, PageHead, Panel, Pill, SkelBlock } from '../kit/ui';
import { useViewerLevel } from '../reach';
import { navLabel } from '../nav';

/* What the outbound campaigns achieved in the chosen range: how much they
   dialled, how much connected and whether any went over the abandon cap.
   Same report and same arithmetic as the live Campaigns page, so the two
   cannot disagree; this page is the range view, that one is the live board. */

const pctText = (v: number | null, digits = 1) => (v === null || !Number.isFinite(v) ? '—' : `${v.toFixed(digits)}%`);

const talk = (seconds: number) => {
  const t = Math.max(0, Math.round(Number(seconds) || 0));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m}m ${t % 60}s`;
};

const dayLabel = (ymd: string) =>
  new Date(`${String(ymd).slice(0, 10)}T00:00:00`).toLocaleDateString([], { day: 'numeric', month: 'short' });

const CcOutboundPage = () => {
  const range = useAnalyticsRange('7d');
  /* The compliance report is the whole company's; a viewer cut to their own calls does not see it. */
  const viewer = useViewerLevel();
  const hidden = !viewer.ready || viewer.level === 'own';
  const { from, to } = range.value;
  const timezone = range.value.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';

  const { data: campaigns = [] } = useQuery({
    queryKey: ['performanceCampaignActivityList'],
    queryFn: () => campaignList({ page: 1, limit: 500, filters: [] }),
    select: (res: any) => res?.data?.data?.result?.rows || [],
    staleTime: 30 * 1000,
    enabled: !hidden,
  });

  const { data: report, isLoading, isError, error } = useQuery({
    queryKey: ['performanceCampaignCompliance', from, to, timezone],
    queryFn: () => getCampaignComplianceReport({ from, to, timezone, abandonCapPercent: ABANDON_CAP_PERCENT }),
    select: (res: any) => res?.data?.data?.result || null,
    staleTime: 60 * 1000,
    enabled: !hidden,
  });

  const byDay = useMemo(() => (report?.byDay || []) as ComplianceDayRow[], [report]);
  const rows = useMemo(
    () => buildCampaignRows({ byDay, campaigns, liveBoardFor: () => null }).filter((r) => r.calls > 0),
    [byDay, campaigns],
  );
  const totals = useMemo(() => summariseCampaignRows(rows), [rows]);

  const chart = useMemo(() => {
    const days = new Map<string, { connected: number; notReached: number }>();
    byDay.forEach((d) => {
      const key = String(d.day).slice(0, 10);
      const cur = days.get(key) || { connected: 0, notReached: 0 };
      const calls = Number(d.calls) || 0;
      const live = Number(d.answeredLive) || 0;
      cur.connected += live;
      cur.notReached += Math.max(0, calls - live);
      days.set(key, cur);
    });
    return [...days.entries()].sort().map(([day, v]) => ({ label: dayLabel(day), ...v }));
  }, [byDay]);

  /* The page head's Export writes these rows (the same columns this page has always exported). */
  useExportRows(
    `campaign-performance-${String(from).slice(0, 10)}-to-${String(to).slice(0, 10)}`,
    ['campaign', 'mode', 'status', 'attempts', 'connected', 'connect_rate_percent', 'abandoned', 'abandon_rate_percent', 'abandon_cap_percent', 'over_cap', 'answering_machine', 'busy', 'no_answer', 'callbacks', 'talk_seconds'],
    hidden || isLoading || isError ? null : rows.map((r: CampaignPerfRow) => [
      r.name,
      DIAL_METHOD_LABEL[r.dialMethod] || r.dialMethod || '',
      r.status,
      r.calls,
      r.answeredLive,
      r.connectRatePct === null ? '' : r.connectRatePct.toFixed(1),
      r.abandoned,
      r.abandonRatePct === null ? '' : r.abandonRatePct.toFixed(1),
      r.capPercent,
      r.overCap ? 'yes' : 'no',
      r.machine,
      r.busy,
      r.noAnswer,
      r.callbacks,
      r.talkSeconds,
    ]),
  );

  return (
    <div className="ab-page">
      <PageHead saveView
        title={navLabel('cc-outbound')}
        sub="What your campaigns dialled and connected in the range, and whether they stayed inside the abandon cap"
      />
      <FilterBar interval={false} />

      {!viewer.ready ? (
        <SkelBlock />
      ) : viewer.level === 'own' ? (
        <CompanyFiguresOnly what="Campaign results" />
      ) : isError && Number((error as any)?.response?.status) === 503 ? (
        /* The server cannot cut this report to the viewer's reach yet; it never sends the company's figures instead. */
        <EmptyState title="Campaign results for your reach are not available yet" icon="shield">
          The server cannot count campaign calls for only the people you look after yet. They appear here once it can.
        </EmptyState>
      ) : isError ? (
        <EmptyState title="Could not load campaign results">Try again in a moment.</EmptyState>
      ) : isLoading ? (
        <SkelBlock />
      ) : (
        <>
          <Kpis
            items={[
              { label: 'Attempts', value: fmtN(totals.calls), sub: `calls placed ${range.label.toLowerCase()}` },
              { label: 'Connected', value: fmtN(totals.answeredLive), tone: 'good', sub: 'answered by a person' },
              { label: 'Connect rate', value: pctText(totals.connectRatePct), sub: 'connected out of attempts' },
              {
                label: 'Campaigns over the cap',
                value: String(totals.campaignsOverCap),
                tone: totals.campaignsOverCap ? 'crit' : 'good',
                sub: `abandon rate above the cap (${ABANDON_CAP_PERCENT}% unless a campaign sets its own)`,
              },
            ]}
          />

          <Panel title="Attempts by day">
            {chart.length ? (
              <StackBars
                data={chart}
                keys={[
                  { key: 'connected', label: 'Connected' },
                  { key: 'notReached', label: 'Not reached' },
                ]}
              />
            ) : (
              <EmptyState title="No outbound calls in this range">Campaign calls appear here once a campaign has dialled.</EmptyState>
            )}
          </Panel>

          <Panel title="By campaign" flush>
            {rows.length === 0 ? (
              <EmptyState title="No campaign calls in this range">Try a longer range.</EmptyState>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table className="ab-table">
                  <thead>
                    <tr>
                      <th>Campaign</th>
                      <th>Mode</th>
                      <th className="n">Attempts</th>
                      <th className="n">Connected</th>
                      <th>Abandon rate</th>
                      <th className="n">Machines</th>
                      <th className="n">Talk time</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id}>
                        <td>
                          <b>{r.name}</b>
                        </td>
                        <td>{DIAL_METHOD_LABEL[r.dialMethod] || r.dialMethod || '—'}</td>
                        <td className="n">{fmtN(r.calls)}</td>
                        <td className="n">
                          {fmtN(r.answeredLive)} <span className="ab-small ab-muted">({pctText(r.connectRatePct, 0)})</span>
                        </td>
                        <td>
                          {r.paced ? (
                            <Pill tone={r.overCap ? 'crit' : 'good'} dot>
                              {pctText(r.abandonRatePct)} · cap {r.capPercent}%
                            </Pill>
                          ) : (
                            <span className="ab-small ab-muted">Not applicable</span>
                          )}
                        </td>
                        <td className="n">{fmtN(r.machine)}</td>
                        <td className="n">{talk(r.talkSeconds)}</td>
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

export default CcOutboundPage;
