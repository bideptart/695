import CustomTooltip from '@/components/custom/custom-tooltip';
import { formatDate } from '@/lib/utils';
import {
  getWhatsappCampaignRecipientsApi,
  WhatsappCampaign,
} from '@/services/api/whatsapp-broadcast-api';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';

/* Per-recipient outcomes for one campaign (from inbox-api), polled while
 * it's still sending so statuses flip live. */

const STATUS_BADGE_CLASS: Record<string, string> = {
  pending: 'bg-gray-100 text-gray-700 dark:bg-muted dark:text-muted-foreground',
  sending: 'bg-blue-100 text-blue-700',
  sent: 'bg-green-100 text-green-700',
  delivered: 'bg-green-100 text-green-700',
  read: 'bg-emerald-100 text-emerald-700',
  failed: 'bg-red-100 text-red-500',
};

const FILTERS = ['', 'sent', 'failed', 'pending'] as const;
const PAGE_SIZE = 50;

const CampaignRecipients = ({ campaign }: { campaign: WhatsappCampaign }) => {
  const [page, setPage] = useState(0);
  const [status, setStatus] = useState<(typeof FILTERS)[number]>('');

  const inFlight = ['queued', 'preparing', 'sending'].includes(campaign?.status);

  const { data, isLoading } = useQuery({
    queryKey: ['whatsappCampaignRecipients', campaign?.id, page, status],
    queryFn: () =>
      getWhatsappCampaignRecipientsApi(campaign.id, {
        take: PAGE_SIZE,
        skip: page * PAGE_SIZE,
        ...(status ? { status } : {}),
      }),
    enabled: Boolean(campaign?.id),
    refetchInterval: inFlight ? 4000 : false,
  });

  const rows = data?.data?.data || [];
  const total = Number(data?.data?.meta?.total) || 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="flex flex-col gap-3 p-4">
      <div className="flex gap-2">
        {FILTERS.map((f) => (
          <button
            key={f || 'all'}
            type="button"
            onClick={() => {
              setStatus(f);
              setPage(0);
            }}
            className={`px-3 py-1 rounded-full text-xs border capitalize ${
              status === f
                ? 'border-primary text-primary bg-primary/5'
                : 'border-gray-200 dark:border-border text-gray-600 dark:text-muted-foreground'
            }`}
          >
            {f || 'All'}
          </button>
        ))}
      </div>

      {isLoading ? (
        <p className="text-sm text-gray-500 dark:text-muted-foreground py-6 text-center">
          Loading recipients…
        </p>
      ) : !rows.length ? (
        <p className="text-sm text-gray-500 dark:text-muted-foreground py-6 text-center">
          No recipients{status ? ` with status "${status}"` : ''}.
        </p>
      ) : (
        <div className="flex flex-col divide-y divide-gray-100 dark:divide-border rounded-lg border border-gray-200 dark:border-border">
          {rows.map((row) => (
            <div key={row.id} className="flex items-center justify-between px-3 py-2">
              <div className="flex flex-col">
                <span className="text-sm font-mono text-gray-900 dark:text-foreground">
                  +{row.number}
                </span>
                <span className="text-xs text-gray-500 dark:text-muted-foreground">
                  {row.sent_at
                    ? `Sent ${formatDate(row.sent_at)}`
                    : row.failed_at
                      ? `Failed ${formatDate(row.failed_at)}`
                      : '—'}
                </span>
              </div>
              {row.status === 'failed' && row.error_message ? (
                <CustomTooltip text={row.error_message} side="left">
                  <span
                    className={`px-2 py-0.5 rounded-full text-xs font-medium capitalize ${STATUS_BADGE_CLASS[row.status] || ''}`}
                  >
                    {row.status}
                  </span>
                </CustomTooltip>
              ) : (
                <span
                  className={`px-2 py-0.5 rounded-full text-xs font-medium capitalize ${STATUS_BADGE_CLASS[row.status] || ''}`}
                >
                  {row.status}
                </span>
              )}
            </div>
          ))}
        </div>
      )}

      {totalPages > 1 && (
        <div className="flex items-center justify-between text-sm">
          <button
            type="button"
            className="text-primary disabled:text-gray-400"
            disabled={page <= 0}
            onClick={() => setPage((p) => p - 1)}
          >
            Previous
          </button>
          <span className="text-gray-500 dark:text-muted-foreground">
            Page {page + 1} of {totalPages}
          </span>
          <button
            type="button"
            className="text-primary disabled:text-gray-400"
            disabled={page + 1 >= totalPages}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
};

export default CampaignRecipients;
