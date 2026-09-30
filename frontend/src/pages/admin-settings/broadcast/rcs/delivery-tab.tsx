import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Input } from '@/components/ui/input';
import CustomSelect from '@/components/custom/custom-select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Icon } from '@/assets/icons/icon';
import { formatDate, handleAlert } from '@/lib/utils';
import useDebounce from '@/hooks/use-debounce';
import Loader from '@/components/custom/loader';
import BroadcastPage from '../shared/broadcast-page';
import {
  getInboxApiRcsCampaignDashboard,
  getInboxApiRcsCampaignRecipients,
  getInboxApiRcsCampaignStats,
  getInboxApiRcsCampaigns,
  type InboxApiRcsCampaign,
} from '@/services/api/inbox-api';

// Reuses this app's own existing chart palette (reports/analytics/index.tsx's
// Outgoing/Incoming/Missed line chart: #007BFF/#00BB4B/#ff0000) plus two more
// hues for the extra series here, for visual consistency across the app
// rather than introducing a second unrelated palette.
const SERIES_COLOR = { sent: '#007BFF', delivered: '#00BB4B', read: '#8b5cf6', failed: '#ff0000', sms_fallback: '#f59e0b' };
const VOLUME_SERIES = ['delivered', 'failed', 'read', 'sms_fallback', 'sent'] as const;
const DISTRIBUTION_SERIES = ['delivered', 'read', 'failed'] as const;

const RANGE_OPTIONS = [
  { label: 'Today', value: 'today' },
  { label: 'Yesterday', value: 'yesterday' },
  { label: 'Last 7 Days', value: 'last_7_days' },
  { label: 'Last 30 Days', value: 'last_30_days' },
];
const REFRESH_OPTIONS = [
  { label: 'Off', value: '0' },
  { label: '10s', value: '10000' },
  { label: '30s', value: '30000' },
  { label: '60s', value: '60000' },
];
const STATUS_FILTER_OPTIONS = [
  { label: 'All statuses', value: '' },
  { label: 'Sending', value: 'sending' },
  { label: 'Sent', value: 'sent' },
  { label: 'Scheduled', value: 'scheduled' },
  { label: 'Failed', value: 'failed' },
  { label: 'Cancelled', value: 'cancelled' },
];
const STATUS_BADGE: Record<string, string> = {
  draft: 'bg-gray-100 text-gray-600',
  queued: 'bg-blue-100 text-blue-700',
  preparing: 'bg-blue-100 text-blue-700',
  sending: 'bg-blue-100 text-blue-700',
  sent: 'bg-green-100 text-green-700',
  failed: 'bg-red-100 text-red-700',
  scheduled: 'bg-amber-100 text-amber-700',
  cancelled: 'bg-gray-100 text-gray-600',
  paused: 'bg-purple-100 text-purple-700',
};

// Full-circle donut gauge for a single percentage — the ring beside each
// of the SENDS/DELIVERED/FAILED/READ RATE stat cards.
const RingGauge = ({ percent, color }: { percent: number; color: string }) => (
  <ResponsiveContainer width={48} height={48}>
    <PieChart>
      <Pie
        data={[{ value: percent }, { value: 100 - percent }]}
        dataKey="value"
        cx="50%"
        cy="50%"
        innerRadius={16}
        outerRadius={22}
        startAngle={90}
        endAngle={-270}
        stroke="none"
      >
        <Cell fill={color} />
        <Cell fill="var(--muted, #e5e7eb)" />
      </Pie>
    </PieChart>
  </ResponsiveContainer>
);

const RingStatCard = ({ label, percent, subtitle, color }: { label: string; percent: number; subtitle: string; color: string }) => (
  <div className="flex-1 min-w-[160px] card p-4 flex flex-col gap-2">
    <p className="text-xs font-medium uppercase tracking-wide text-gray-400">{label}</p>
    <div className="flex items-center gap-3">
      <RingGauge percent={percent} color={color} />
      <p className="text-2xl font-semibold text-gray-900 dark:text-foreground">{percent}%</p>
    </div>
    <p className="text-xs text-gray-500 dark:text-muted-foreground">{subtitle}</p>
  </div>
);

const PlainStatCard = ({ label, value, subtitle }: { label: string; value: number | string; subtitle: string }) => (
  <div className="flex-1 min-w-[160px] card p-4 flex flex-col gap-2">
    <p className="text-xs font-medium uppercase tracking-wide text-gray-400">{label}</p>
    <p className="text-2xl font-semibold text-gray-900 dark:text-foreground">{value}</p>
    <p className="text-xs text-gray-500 dark:text-muted-foreground">{subtitle}</p>
  </div>
);

// Green for a terminal "arrived" state, red for failed, gray for
// anything still in flight (pending/queued/sending/unsubscribed).
const RECIPIENT_STATUS_DOT: Record<string, string> = {
  sent: 'bg-emerald-500',
  delivered: 'bg-emerald-500',
  read: 'bg-emerald-500',
  failed: 'bg-red-500',
};

const RecipientStatusDot = ({ status }: { status: string }) => (
  <span className="inline-flex items-center gap-1.5">
    <span className={`w-1.5 h-1.5 rounded-full ${RECIPIENT_STATUS_DOT[status] || 'bg-gray-400'}`} />
    <span className="capitalize">{status}</span>
  </span>
);

const VendorMsgIdLink = ({ id }: { id: string }) => (
  <button
    type="button"
    className="text-primary hover:underline font-mono text-xs"
    title="Copy vendor message ID"
    onClick={(e) => {
      e.stopPropagation();
      navigator.clipboard?.writeText(id);
      handleAlert({ text: 'Vendor message ID copied', type: 'success' });
    }}
  >
    {id}
  </button>
);

const CampaignRow = ({ campaign }: { campaign: InboxApiRcsCampaign }) => {
  const [expanded, setExpanded] = useState(false);
  const { data, isLoading } = useQuery({
    queryKey: ['getRcsCampaignRecipients', campaign.id],
    queryFn: () => getInboxApiRcsCampaignRecipients(campaign.id, { take: 50 }),
    enabled: expanded,
  });
  const recipients = data?.data?.data || [];
  const pending = Math.max(campaign.total_count - campaign.rcs_sent_count - campaign.delivered_count - campaign.failed_count, 0);

  return (
    <>
      <TableRow className="cursor-pointer" onClick={() => setExpanded((prev) => !prev)}>
        <TableCell className="w-8">
          <Icon name="ChevronIcon" className={`w-3.5 h-3.5 text-gray-400 transition-transform ${expanded ? '-rotate-90' : 'rotate-90'}`} />
        </TableCell>
        <TableCell>
          <p className="font-medium text-gray-900 dark:text-foreground">{campaign.name}</p>
          <p className="text-xs text-gray-500 dark:text-muted-foreground truncate max-w-[220px]">{campaign.body_text}</p>
        </TableCell>
        <TableCell>
          <span className={`px-2 py-0.5 rounded-full text-xs font-medium capitalize whitespace-nowrap ${STATUS_BADGE[campaign.status] || STATUS_BADGE.draft}`}>
            {campaign.status}
          </span>
        </TableCell>
        <TableCell>{campaign.total_count}</TableCell>
        <TableCell className="text-green-600">{campaign.delivered_count}</TableCell>
        <TableCell className="text-red-600">{campaign.failed_count}</TableCell>
        <TableCell>{pending}</TableCell>
        <TableCell className="text-xs text-gray-500 whitespace-nowrap">{formatDate(campaign.created_at)}</TableCell>
      </TableRow>
      {expanded && (
        <TableRow>
          <TableCell colSpan={8} className="bg-gray-50 dark:bg-muted/30 p-4">
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-1.5">
                <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">Body</p>
                <div className="rounded-lg border border-gray-200 dark:border-border bg-white dark:bg-card px-3 py-2.5 text-sm text-gray-900 dark:text-foreground whitespace-pre-wrap">
                  {campaign.body_text || '—'}
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <p className="text-xs font-semibold uppercase tracking-wide text-gray-400">Recipients ({recipients.length})</p>
                <div className="rounded-lg border border-gray-200 dark:border-border bg-white dark:bg-card overflow-hidden">
                  {isLoading && <p className="text-sm text-gray-500 p-3">Loading recipients...</p>}
                  {!isLoading && recipients.length === 0 && <p className="text-sm text-gray-500 p-3">No recipients yet.</p>}
                  {!isLoading && recipients.length > 0 && (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Number</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead>Reason</TableHead>
                          <TableHead>Sent At</TableHead>
                          <TableHead>Vendor Msg ID</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {recipients.map((recipient) => (
                          <TableRow key={recipient.id}>
                            <TableCell className="text-gray-900 dark:text-foreground whitespace-nowrap">{recipient.number}</TableCell>
                            <TableCell>
                              <RecipientStatusDot status={recipient.status} />
                            </TableCell>
                            <TableCell className="text-gray-500 dark:text-muted-foreground">{recipient.error_message || '—'}</TableCell>
                            <TableCell className="text-gray-500 dark:text-muted-foreground whitespace-nowrap">
                              {recipient.sent_at ? formatDate(recipient.sent_at) : '—'}
                            </TableCell>
                            <TableCell>
                              {recipient.provider_message_id ? <VendorMsgIdLink id={recipient.provider_message_id} /> : '—'}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </div>
              </div>
            </div>
          </TableCell>
        </TableRow>
      )}
    </>
  );
};

const DeliveryTab = () => {
  const [range, setRange] = useState('last_30_days');
  const [refreshMs, setRefreshMs] = useState(10000);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);
  const debouncedSearch = useDebounce(search || '', 500);
  const CAMPAIGNS_PER_PAGE = 20;

  // A filter/search change invalidates whatever page we were on — jump back
  // to page 1 rather than risk landing on a page past the new, smaller result set.
  useEffect(() => setPage(1), [statusFilter, debouncedSearch]);

  const {
    data: statsData,
    isLoading: statsLoading,
    refetch: refetchStats,
  } = useQuery({
    queryKey: ['getRcsCampaignStats', range],
    queryFn: () => getInboxApiRcsCampaignStats({ range }),
    refetchInterval: refreshMs || false,
  });
  const stats = statsData?.data?.data;

  const {
    data: dashboardData,
    isLoading: dashboardLoading,
    refetch: refetchDashboard,
  } = useQuery({
    queryKey: ['getRcsCampaignDashboard', range],
    queryFn: () => getInboxApiRcsCampaignDashboard({ range }),
    refetchInterval: refreshMs || false,
  });
  const dashboard = dashboardData?.data?.data;
  const distribution = dashboard?.status_distribution;
  const totalDistribution = distribution ? distribution.delivered + distribution.read + distribution.failed : 0;
  const distributionData = DISTRIBUTION_SERIES.map((key) => ({ key, value: distribution?.[key] ?? 0 }));

  const { data: campaignsData, refetch: refetchCampaigns } = useQuery({
    queryKey: ['getRcsRecentCampaigns', statusFilter, debouncedSearch, page],
    queryFn: () =>
      getInboxApiRcsCampaigns({
        status: statusFilter || undefined,
        q: debouncedSearch || undefined,
        take: CAMPAIGNS_PER_PAGE,
        skip: (page - 1) * CAMPAIGNS_PER_PAGE,
      }),
    refetchInterval: refreshMs || false,
  });
  const campaigns: InboxApiRcsCampaign[] = campaignsData?.data?.data || [];
  const campaignsTotal: number = campaignsData?.data?.meta?.total ?? 0;
  const campaignsTotalPages = Math.max(Math.ceil(campaignsTotal / CAMPAIGNS_PER_PAGE), 1);
  const campaignsRangeStart = campaignsTotal === 0 ? 0 : (page - 1) * CAMPAIGNS_PER_PAGE + 1;
  const campaignsRangeEnd = Math.min(page * CAMPAIGNS_PER_PAGE, campaignsTotal);

  const submitted = stats?.submitted ?? 0;
  const deliveredPct = submitted ? Math.round(((stats?.delivered ?? 0) / submitted) * 100) : 0;
  const failedPct = submitted ? Math.round(((stats?.failed ?? 0) / submitted) * 100) : 0;

  const refreshAll = () => {
    refetchStats();
    refetchDashboard();
    refetchCampaigns();
  };

  return (
    <BroadcastPage
      title="Delivery Reports"
      description="Delivery performance and recent RCS broadcasts."
      actions={
        <>
          <div className="w-40">
            <CustomSelect options={RANGE_OPTIONS} value={RANGE_OPTIONS.find((o) => o.value === range)} handleChange={(o: any) => setRange(o.value)} />
          </div>
          <span className="text-xs text-gray-400">Refresh:</span>
          <div className="w-24">
            <CustomSelect
              options={REFRESH_OPTIONS}
              value={REFRESH_OPTIONS.find((o) => o.value === String(refreshMs))}
              handleChange={(o: any) => setRefreshMs(Number(o.value))}
            />
          </div>
          <button
            type="button"
            className="w-9 h-9 rounded-lg border border-gray-200 dark:border-border flex items-center justify-center hover:bg-gray-50 dark:hover:bg-muted"
            onClick={refreshAll}
          >
            <Icon name="Refresh" className="w-4 h-4 text-gray-500" />
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-3">
        <PlainStatCard label="Sends" value={statsLoading ? '—' : submitted} subtitle="in window" />
        <RingStatCard label="Delivered" percent={deliveredPct} subtitle={`${stats?.delivered ?? 0} delivered`} color={SERIES_COLOR.delivered} />
        <RingStatCard label="Failed" percent={failedPct} subtitle={`${stats?.failed ?? 0} failed`} color={SERIES_COLOR.failed} />
        <PlainStatCard label="Pending" value={statsLoading ? '—' : stats?.pending ?? 0} subtitle="awaiting send / DLR" />
      </div>
      <div className="flex flex-wrap gap-3">
        <RingStatCard label="Read rate" percent={stats?.read_rate ?? 0} subtitle={`${stats?.read ?? 0} reads`} color={SERIES_COLOR.read} />
        <PlainStatCard label="SMS fallback" value={statsLoading ? '—' : stats?.sms_fallback ?? 0} subtitle="non-RCS recipients" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-4">
        <div className="card p-4">
          <p className="text-sm font-semibold text-gray-900 dark:text-foreground mb-3">RCS volume — daily</p>
          {dashboardLoading && <div className="h-64 flex w-full items-center justify-center"><Loader variant="blue" size="md" /></div>}
          {!dashboardLoading && (
            <ResponsiveContainer width="100%" height={280}>
              <LineChart data={dashboard?.daily_volume || []}>
                <XAxis dataKey="date" tick={{ fontSize: 10 }} tickLine={false} axisLine={false} />
                <YAxis tick={{ fontSize: 11 }} tickLine={false} axisLine={false} allowDecimals={false} width={30} />
                <Tooltip />
                <Legend />
                {VOLUME_SERIES.map((key) => (
                  <Line
                    key={key}
                    type="monotone"
                    dataKey={key}
                    name={key === 'sms_fallback' ? 'SMS fallback' : key.charAt(0).toUpperCase() + key.slice(1)}
                    stroke={SERIES_COLOR[key]}
                    strokeWidth={2}
                    dot={{ r: 3 }}
                  />
                ))}
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>

        <div className="card p-4 flex flex-col">
          <p className="text-sm font-semibold text-gray-900 dark:text-foreground mb-3">Status distribution</p>
          <ResponsiveContainer width="100%" height={220}>
            <PieChart>
              <Pie data={distributionData} dataKey="value" nameKey="key" cx="50%" cy="50%" innerRadius={65} outerRadius={95} stroke="none">
                {distributionData.map((entry) => (
                  <Cell key={entry.key} fill={SERIES_COLOR[entry.key]} />
                ))}
              </Pie>
              <Tooltip />
            </PieChart>
          </ResponsiveContainer>
          <div className="flex items-center justify-center gap-4 mt-2">
            {DISTRIBUTION_SERIES.map((key) => (
              <div key={key} className="flex items-center gap-1.5 text-xs text-gray-600 dark:text-muted-foreground">
                <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: SERIES_COLOR[key] }} />
                <span className="capitalize">{key}</span>
              </div>
            ))}
          </div>
          {totalDistribution === 0 && <p className="text-xs text-center text-gray-400 mt-2">No data for this range.</p>}
        </div>
      </div>

      <div className="card overflow-hidden">
        <p className="text-sm font-semibold text-gray-900 dark:text-foreground p-4 pb-0 flex items-center gap-2">
          <Icon name="MessageStrokIcon" className="w-4 h-4" /> Top agents
        </p>
        {!dashboard?.top_inboxes?.length && <p className="text-sm text-gray-500 p-4">No data for this range.</p>}
        {Boolean(dashboard?.top_inboxes?.length) && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Brand</TableHead>
                <TableHead>Sent</TableHead>
                <TableHead>Delivered</TableHead>
                <TableHead>Read</TableHead>
                <TableHead>Failed</TableHead>
                <TableHead>Deliverability</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {dashboard?.top_inboxes?.map((row) => (
                <TableRow key={row.inbox_id}>
                  <TableCell className="font-medium text-gray-900 dark:text-foreground">{row.inbox_name}</TableCell>
                  <TableCell>{row.sent}</TableCell>
                  <TableCell className="text-green-600">{row.delivered}</TableCell>
                  <TableCell>{row.read}</TableCell>
                  <TableCell className="text-red-600">{row.failed}</TableCell>
                  <TableCell>{row.deliverability}%</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>

      <div className="card overflow-hidden">
        <div className="flex items-center justify-between gap-3 p-4">
          <p className="text-sm font-semibold text-gray-900 dark:text-foreground">Recent campaigns</p>
          <div className="flex items-center gap-2">
            <div className="w-36">
              <CustomSelect
                options={STATUS_FILTER_OPTIONS}
                value={STATUS_FILTER_OPTIONS.find((o) => o.value === statusFilter)}
                handleChange={(o: any) => setStatusFilter(o?.value || '')}
              />
            </div>
            <Input type="search" placeholder="Search by..." className="w-48 min-h-9" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
        </div>
        {campaigns.length === 0 && <p className="text-sm text-gray-500 p-4">No broadcasts match this filter.</p>}
        {campaigns.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead />
                <TableHead>Message</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Recipients</TableHead>
                <TableHead>Delivered</TableHead>
                <TableHead>Failed</TableHead>
                <TableHead>Pending</TableHead>
                <TableHead>When</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {campaigns.map((campaign) => (
                <CampaignRow key={campaign.id} campaign={campaign} />
              ))}
            </TableBody>
          </Table>
        )}
        {campaignsTotal > 0 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-gray-100 dark:border-border">
            <p className="text-xs text-gray-500 dark:text-muted-foreground">
              Showing {campaignsRangeStart}-{campaignsRangeEnd} of {campaignsTotal}
            </p>
            <div className="flex items-center gap-3">
              <button
                type="button"
                disabled={page <= 1}
                className="w-7 h-7 rounded-md border border-gray-200 dark:border-border flex items-center justify-center disabled:opacity-40 hover:bg-gray-50 dark:hover:bg-muted"
                onClick={() => setPage((p) => Math.max(p - 1, 1))}
              >
                <Icon name="ChevronIcon" className="w-3.5 h-3.5 text-gray-500 rotate-90" />
              </button>
              <span className="text-xs text-gray-600 dark:text-foreground tabular-nums">
                {page} / {campaignsTotalPages}
              </span>
              <button
                type="button"
                disabled={page >= campaignsTotalPages}
                className="w-7 h-7 rounded-md border border-gray-200 dark:border-border flex items-center justify-center disabled:opacity-40 hover:bg-gray-50 dark:hover:bg-muted"
                onClick={() => setPage((p) => Math.min(p + 1, campaignsTotalPages))}
              >
                <Icon name="ChevronIcon" className="w-3.5 h-3.5 text-gray-500 -rotate-90" />
              </button>
            </div>
          </div>
        )}
      </div>
      </div>
    </BroadcastPage>
  );
};

export default DeliveryTab;
