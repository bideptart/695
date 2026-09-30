import { Fragment, useEffect, useState } from 'react';

import { Icon } from '@/assets/icons/icon';
import { campaignMeta, LIVE_CAMPAIGN_STATUSES, recipientMeta } from '@/lib/broadcasting/status';
import { cn } from '@/lib/utils';
import { fetchCampaignRecipients } from '@/mock/broadcasting/sms-api';
import type { CampaignStatus, DeliveryCampaign, DeliveryRecipient } from '@/mock/broadcasting/sms';

interface RecipientPage {
  data: DeliveryRecipient[];
  meta: { currentPage: number; totalPages: number; totalCount: number; perPage: number };
}

const formatWhen = (value: string | null) => {
  if (!value) return '—';
  return new Date(value).toLocaleString(undefined, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const isLive = (status: CampaignStatus) => LIVE_CAMPAIGN_STATUSES.includes(status);

const headerClass =
  'px-4 py-3 text-left text-xs font-semibold uppercase tracking-wide text-gray-500';

/**
 * Campaigns with their per-recipient detail one click away.
 *
 * Recipients load only when a row is opened, and are paginated separately: a
 * campaign can have tens of thousands, so fetching them alongside the list
 * would make the page unusable for exactly the sends people most want to
 * inspect.
 */
const DeliveryCampaignTable = ({
  campaigns,
  total,
  loading,
  search,
  onSearchChange,
  page,
  pageSize,
  onPageChange,
}: {
  campaigns: DeliveryCampaign[];
  total: number;
  loading: boolean;
  search: string;
  onSearchChange: (value: string) => void;
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
}) => {
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [recipients, setRecipients] = useState<Record<number, RecipientPage>>({});
  const [loadingRow, setLoadingRow] = useState<number | null>(null);
  const [searchRaw, setSearchRaw] = useState(search);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  useEffect(() => {
    const timer = setTimeout(() => onSearchChange(searchRaw), 350);
    return () => clearTimeout(timer);
  }, [searchRaw, onSearchChange]);

  const loadRecipients = async (campaignId: number, page = 1) => {
    setLoadingRow(campaignId);
    try {
      const result = await fetchCampaignRecipients(campaignId, page);
      setRecipients((prev) => ({ ...prev, [campaignId]: result }));
    } finally {
      setLoadingRow(null);
    }
  };

  const toggleRow = (campaign: DeliveryCampaign) => {
    if (expandedId === campaign.id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(campaign.id);
    if (!recipients[campaign.id]) loadRecipients(campaign.id);
  };

  return (
    <div className="panel-card">
      <div className="flex items-center justify-between gap-3 border-b border-gray-200 px-5 py-3 dark:border-border">
        <h2 className="text-sm font-semibold">Bulk SMS — live traffic</h2>
        <div className="relative">
          <Icon
            name="SearchLine"
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400"
          />
          <input
            value={searchRaw}
            onChange={(e) => setSearchRaw(e.target.value)}
            placeholder="Search by name or message…"
            className="w-52 rounded-lg border border-gray-200 py-2 pl-9 pr-3 text-sm outline-none focus:border-primary dark:border-border dark:bg-card"
          />
        </div>
      </div>

      {loading && !campaigns.length ? (
        <p className="py-16 text-center text-sm text-gray-400">Loading campaigns…</p>
      ) : !campaigns.length ? (
        <div className="flex flex-col items-center gap-3 py-16 text-center">
          <Icon name="InboxIcon" className="h-10 w-10 text-gray-300" />
          <p className="text-sm text-gray-500">No campaigns match these filters.</p>
        </div>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-gray-200 dark:border-border">
                <tr>
                  <th className="w-6 px-4 py-3" />
                  <th className={headerClass}>Sender</th>
                  <th className={headerClass}>Message</th>
                  <th className={headerClass}>Status</th>
                  <th className={headerClass}>Recipients</th>
                  <th className={headerClass}>Parts</th>
                  <th className={headerClass}>When</th>
                </tr>
              </thead>
              <tbody>
                {campaigns.map((campaign) => {
                  const page = recipients[campaign.id];
                  return (
                    <Fragment key={campaign.id}>
                      <tr
                        onClick={() => toggleRow(campaign)}
                        className={cn(
                          'cursor-pointer border-b border-gray-200 transition-colors hover:bg-gray-50 dark:border-border dark:hover:bg-muted',
                          expandedId === campaign.id && 'bg-gray-50 dark:bg-muted',
                        )}
                      >
                        <td className="px-4 py-3">
                          <Icon
                            name="ChevronIcon"
                            className={cn(
                              'h-4 w-4 text-gray-400 transition-transform duration-200',
                              expandedId === campaign.id ? 'rotate-90' : 'rotate-0',
                            )}
                          />
                        </td>
                        <td className="px-4 py-3 font-mono text-xs font-semibold">
                          {campaign.sender_name}
                        </td>
                        <td className="max-w-[260px] px-4 py-3">
                          <div className="truncate font-medium">{campaign.name}</div>
                          <div className="mt-0.5 truncate text-xs text-gray-500">
                            {campaign.body}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={cn(
                              'inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium',
                              campaignMeta(campaign.status).badge,
                            )}
                          >
                            {isLive(campaign.status) && (
                              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />
                            )}
                            {campaignMeta(campaign.status).label}
                          </span>
                        </td>
                        <td className="px-4 py-3 tabular-nums text-gray-600 dark:text-muted-foreground">
                          {campaign.total_recipients.toLocaleString()}
                        </td>
                        <td className="px-4 py-3 text-xs tabular-nums text-gray-500">
                          {(campaign.total_recipients * campaign.sms_parts).toLocaleString()}
                        </td>
                        <td className="px-4 py-3 text-xs text-gray-500">
                          {formatWhen(campaign.started_at || campaign.created_at)}
                        </td>
                      </tr>

                      {expandedId === campaign.id && (
                        <tr className="border-b border-gray-200 dark:border-border">
                          <td colSpan={7} className="px-6 py-5">
                            <div className="flex flex-col gap-4">
                              <div className="flex flex-col gap-2">
                                <span className="text-xs font-semibold uppercase tracking-wider text-gray-500">
                                  Body
                                </span>
                                <div className="whitespace-pre-wrap break-words rounded-lg border border-gray-200 dark:border-border bg-white dark:bg-card px-4 py-3 text-sm leading-relaxed">
                                  {campaign.body}
                                </div>
                              </div>

                              <div className="flex flex-col gap-2">
                                <div className="flex items-center justify-between">
                                  <span className="text-xs font-semibold uppercase tracking-wider text-gray-500">
                                    Recipients ({campaign.total_recipients.toLocaleString()})
                                  </span>
                                  {isLive(campaign.status) && (
                                    <span className="flex items-center gap-1 text-xs text-primary">
                                      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-primary" />
                                      Live
                                    </span>
                                  )}
                                </div>

                                {loadingRow === campaign.id ? (
                                  <p className="py-6 text-center text-xs text-gray-400">
                                    Loading recipients…
                                  </p>
                                ) : !page?.data.length ? (
                                  <p className="rounded-lg border border-gray-200 py-6 text-center text-xs text-gray-400 dark:border-border">
                                    No recipients yet.
                                  </p>
                                ) : (
                                  <div className="overflow-hidden rounded-lg border border-gray-200 dark:border-border bg-white dark:bg-card">
                                    <table className="w-full text-xs">
                                      <thead className="border-b border-gray-200 dark:border-border">
                                        <tr>
                                          <th className="px-4 py-2.5 text-left font-semibold uppercase tracking-wider text-gray-500">
                                            Number
                                          </th>
                                          <th className="px-4 py-2.5 text-left font-semibold uppercase tracking-wider text-gray-500">
                                            Status
                                          </th>
                                          <th className="px-4 py-2.5 text-left font-semibold uppercase tracking-wider text-gray-500">
                                            Reason
                                          </th>
                                          <th className="px-4 py-2.5 text-left font-semibold uppercase tracking-wider text-gray-500">
                                            Sent at
                                          </th>
                                          <th className="px-4 py-2.5 text-left font-semibold uppercase tracking-wider text-gray-500">
                                            Vendor msg ID
                                          </th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-gray-100 dark:divide-border">
                                        {page.data.map((recipient) => (
                                          <tr
                                            key={recipient.id}
                                            className="hover:bg-gray-50 dark:hover:bg-muted"
                                          >
                                            <td className="px-4 py-3 font-mono font-medium">
                                              {recipient.phone}
                                            </td>
                                            <td className="px-4 py-3">
                                              <span className="inline-flex items-center gap-1.5 text-gray-600 dark:text-muted-foreground">
                                                <span
                                                  className={cn(
                                                    'h-2 w-2 shrink-0 rounded-full',
                                                    recipientMeta(recipient.status).dot,
                                                  )}
                                                />
                                                {recipientMeta(recipient.status).label}
                                              </span>
                                            </td>
                                            <td
                                              className="max-w-[400px] whitespace-normal break-words px-4 py-3 text-gray-500"
                                              title={recipient.error_message ?? undefined}
                                            >
                                              {recipient.error_message || '—'}
                                            </td>
                                            <td className="px-4 py-3 text-gray-500">
                                              {formatWhen(recipient.sent_at)}
                                            </td>
                                            <td
                                              className="max-w-[180px] truncate px-4 py-3 font-mono text-primary"
                                              title={recipient.provider_message_id ?? undefined}
                                            >
                                              {recipient.provider_message_id || '—'}
                                            </td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>

                                    {page.meta.totalPages > 1 && (
                                      <div className="flex items-center justify-between border-t border-gray-200 px-4 py-2.5 text-xs text-gray-500 dark:border-border">
                                        <span>
                                          Showing{' '}
                                          {(page.meta.currentPage - 1) * page.meta.perPage + 1}–
                                          {Math.min(
                                            page.meta.currentPage * page.meta.perPage,
                                            page.meta.totalCount,
                                          )}{' '}
                                          of {page.meta.totalCount.toLocaleString()}
                                        </span>
                                        <div className="flex items-center gap-1">
                                          <button
                                            type="button"
                                            disabled={page.meta.currentPage <= 1}
                                            onClick={() =>
                                              loadRecipients(campaign.id, page.meta.currentPage - 1)
                                            }
                                            className="w-7 h-7 rounded-md border border-gray-200 dark:border-border flex items-center justify-center disabled:opacity-40 disabled:pointer-events-none hover:bg-gray-50 dark:hover:bg-muted"
                                          >
                                            <Icon
                                              name="ChevronIcon"
                                              className="h-3 w-3 rotate-180"
                                            />
                                          </button>
                                          <span className="px-2 font-medium tabular-nums">
                                            {page.meta.currentPage} / {page.meta.totalPages}
                                          </span>
                                          <button
                                            type="button"
                                            disabled={
                                              page.meta.currentPage >= page.meta.totalPages
                                            }
                                            onClick={() =>
                                              loadRecipients(campaign.id, page.meta.currentPage + 1)
                                            }
                                            className="w-7 h-7 rounded-md border border-gray-200 dark:border-border flex items-center justify-center disabled:opacity-40 disabled:pointer-events-none hover:bg-gray-50 dark:hover:bg-muted"
                                          >
                                            <Icon name="ChevronIcon" className="h-3 w-3" />
                                          </button>
                                        </div>
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between border-t border-gray-200 px-5 py-3 text-sm text-gray-500 dark:border-border">
            <span>
              Showing {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, total)} of{' '}
              {total.toLocaleString()}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => onPageChange(page - 1)}
                className="w-7 h-7 rounded-md border border-gray-200 dark:border-border flex items-center justify-center disabled:opacity-40 disabled:pointer-events-none hover:bg-gray-50 dark:hover:bg-muted"
              >
                <Icon name="ChevronIcon" className="h-4 w-4 rotate-180" />
              </button>
              <span className="px-2 text-xs font-medium tabular-nums">
                {page} / {totalPages}
              </span>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => onPageChange(page + 1)}
                className="w-7 h-7 rounded-md border border-gray-200 dark:border-border flex items-center justify-center disabled:opacity-40 disabled:pointer-events-none hover:bg-gray-50 dark:hover:bg-muted"
              >
                <Icon name="ChevronIcon" className="h-4 w-4" />
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default DeliveryCampaignTable;
