import { useCallback, useEffect, useMemo, useState } from 'react';

import { Icon } from '@/assets/icons/icon';
import { useSocketEvents } from '@/hooks/use-socket-events';
import BroadcastPage from '@/pages/admin-settings/broadcast/shared/broadcast-page';
import {
  fetchDeliveryCampaigns,
  fetchDeliveryStats,
  type DeliveryStats,
} from '@/mock/broadcasting/sms-api';
import type { DeliveryCampaign } from '@/mock/broadcasting/sms';

import DeliveryCampaignTable from './campaign-table';
import DeliveryStatCards, { type StatCard } from './stat-cards';

const RANGES = [
  { value: 'today', label: 'Today' },
  { value: 'yesterday', label: 'Yesterday' },
  { value: 'last_7_days', label: 'Last 7 days' },
  { value: 'last_30_days', label: 'Last 30 days' },
  { value: 'custom', label: 'Custom' },
];

const PAGE_SIZE = 20;

const EMPTY_STATS: DeliveryStats = {
  submitted: 0,
  delivered: 0,
  failed: 0,
  sent: 0,
  pending: 0,
};

const controlClass =
  'h-8 rounded-lg border border-gray-200 bg-white px-3 text-sm outline-none focus:border-primary dark:border-border dark:bg-card';

const SmsDelivery = () => {
  /* 30 days, not today. A reports page that opens on zero rows reads as broken,
     and it quietly defeats the search box too — the date scope is applied first,
     so searching a real campaign created yesterday still returns nothing. */
  const [range, setRange] = useState('last_30_days');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);

  const [stats, setStats] = useState<DeliveryStats>(EMPTY_STATS);
  const [statsLoading, setStatsLoading] = useState(true);
  const [campaigns, setCampaigns] = useState<DeliveryCampaign[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const { socketEventsManager } = useSocketEvents();

  const rangeParams = useMemo(
    () => ({
      range,
      from: range === 'custom' ? customFrom || undefined : undefined,
      to: range === 'custom' ? customTo || undefined : undefined,
    }),
    [range, customFrom, customTo],
  );

  useEffect(() => {
    let live = true;
    setStatsLoading(true);
    setLoading(true);
    Promise.all([
      fetchDeliveryStats(rangeParams),
      fetchDeliveryCampaigns({
        search,
        take: PAGE_SIZE,
        skip: (page - 1) * PAGE_SIZE,
        ...rangeParams,
      }),
    ])
      .then(([nextStats, result]) => {
        if (!live) return;
        setStats(nextStats);
        setStatsLoading(false);
        setCampaigns(result.data);
        setTotal(result.total);
        setLoading(false);
      })
      .catch(() => {
        if (!live) return;
        setStatsLoading(false);
        setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [search, page, rangeParams, refreshKey]);

  /* Live campaign counters arrive over the socket — no interval polling. */
  useEffect(() => {
    const socket = socketEventsManager;
    if (!socket) return undefined;
    const onUpdated = () => setRefreshKey((k) => k + 1);
    socket.on('broadcasting.campaign.updated', onUpdated);
    return () => {
      socket.off('broadcasting.campaign.updated', onUpdated);
    };
  }, [socketEventsManager]);

  const cards = useMemo<StatCard[]>(() => {
    const pct = (n: number) =>
      stats.submitted ? Math.min(Math.round((n / stats.submitted) * 100), 100) : 0;
    return [
      {
        type: 'plain',
        label: 'Submitted',
        value: stats.submitted.toLocaleString(),
        sublabel: 'Total recipients',
        loading: statsLoading,
      },
      {
        type: 'donut',
        label: 'Delivered',
        pct: pct(stats.delivered),
        sublabel: `${stats.delivered.toLocaleString()} msgs`,
        tone: 'teal',
        loading: statsLoading,
      },
      {
        type: 'donut',
        label: 'Failed',
        pct: pct(stats.failed),
        sublabel: `${stats.failed.toLocaleString()} msgs`,
        tone: 'ruby',
        loading: statsLoading,
      },
      {
        type: 'donut',
        label: 'Pending',
        pct: pct(stats.pending),
        sublabel: `${stats.pending.toLocaleString()} msgs`,
        tone: 'amber',
        loading: statsLoading,
      },
    ];
  }, [stats, statsLoading]);

  /* A new query can shrink the result set below the current page, which would
     otherwise leave you staring at an empty table. */
  const onSearchChange = useCallback((value: string) => {
    setSearch(value);
    setPage(1);
  }, []);

  return (
    <BroadcastPage
      title="Delivery Reports"
      description="Delivery performance and recent SMS broadcasts."
      actions={
        <>
          <select value={range} onChange={(e) => setRange(e.target.value)} className={controlClass}>
            {RANGES.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>

          {range === 'custom' && (
            <>
              <input
                type="date"
                value={customFrom}
                onChange={(e) => setCustomFrom(e.target.value)}
                className={controlClass}
              />
              <span className="text-sm text-gray-500">to</span>
              <input
                type="date"
                value={customTo}
                onChange={(e) => setCustomTo(e.target.value)}
                className={controlClass}
              />
            </>
          )}

          <button
            type="button"
            title="Refresh now"
            className="w-9 h-9 rounded-lg border border-gray-200 dark:border-border flex items-center justify-center hover:bg-gray-50 dark:hover:bg-muted"
            onClick={() => setRefreshKey((k) => k + 1)}
          >
            <Icon name="Refresh" className="w-4 h-4 text-gray-500" />
          </button>
        </>
      }
    >
      <div className="flex flex-col gap-6">
        <DeliveryStatCards cards={cards} />

        <DeliveryCampaignTable
          campaigns={campaigns}
          total={total}
          loading={loading}
          search={search}
          onSearchChange={onSearchChange}
          page={page}
          pageSize={PAGE_SIZE}
          onPageChange={setPage}
        />
      </div>
    </BroadcastPage>
  );
};

export default SmsDelivery;
