import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { formatDate } from '@/lib/utils';
import useDebounce from '@/hooks/use-debounce';
import Loader from '@/components/custom/loader';
import {
  getInboxApiEmailCampaignRecipients,
  getInboxApiEmailCampaigns,
  type InboxApiEmailCampaign,
} from '@/services/api/inbox-api';
import BroadcastPage from '@/pages/admin-settings/broadcast/shared/broadcast-page';

const STATUS_STYLES: Record<string, string> = {
  draft: 'bg-gray-100 text-gray-700 dark:bg-muted dark:text-muted-foreground',
  scheduled: 'bg-blue-100 text-blue-800',
  paused: 'bg-amber-100 text-amber-800',
  queued: 'bg-amber-100 text-amber-800',
  preparing: 'bg-amber-100 text-amber-800',
  sending: 'bg-blue-100 text-blue-800',
  sent: 'bg-emerald-100 text-emerald-800',
  failed: 'bg-red-100 text-red-800',
  cancelled: 'bg-gray-100 text-gray-500',
};

const statusLabel = (status: string) => {
  if (status === 'sent') return 'Completed';
  return status.charAt(0).toUpperCase() + status.slice(1);
};

const DeliveryReportsPage = () => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const debouncedSearch = useDebounce(search || '', 400);
  const [viewing, setViewing] = useState<InboxApiEmailCampaign | null>(null);

  const { data, isLoading, refetch } = useQuery({
    queryKey: ['getInboxApiEmailCampaigns', 'delivery', debouncedSearch, statusFilter],
    queryFn: () =>
      getInboxApiEmailCampaigns({
        q: debouncedSearch || undefined,
        status: statusFilter || undefined,
        exclude_drafts: 'true',
        // Scheduled campaigns live on the Scheduled page until they dispatch.
        exclude_scheduled: 'true',
      }),
    refetchInterval: (query) => {
      const rows = query.state.data?.data?.data || [];
      return rows.some((c) => ['queued', 'preparing', 'sending'].includes(c.status))
        ? 4000
        : false;
    },
  });
  const campaigns = data?.data?.data || [];

  const stats = useMemo(() => {
    const submitted = campaigns.reduce((s, c) => s + (c.total_recipients || 0), 0);
    const sent = campaigns.reduce((s, c) => s + (c.sent_count || 0), 0);
    const failed = campaigns.reduce((s, c) => s + (c.failed_count || 0), 0);
    const pending = Math.max(submitted - sent - failed, 0);
    return {
      sends: submitted,
      deliveredPct: submitted ? Math.round((sent / submitted) * 100) : 0,
      failedPct: submitted ? Math.round((failed / submitted) * 100) : 0,
      pending,
      sent,
      failed,
    };
  }, [campaigns]);

  const { data: recipientsData, isLoading: recipientsLoading } = useQuery({
    queryKey: ['getInboxApiEmailCampaignRecipients', viewing?.id],
    queryFn: () => getInboxApiEmailCampaignRecipients(viewing!.id),
    enabled: Boolean(viewing?.id),
  });
  const recipients = recipientsData?.data?.data || [];

  return (
    <BroadcastPage
      title="Delivery Reports"
      description="Delivery performance and recent email broadcasts."
      actions={
        <Button type="button" variant="outline" size="sm" onClick={() => refetch()}>
          Refresh
        </Button>
      }
    >
      <div className="flex flex-col gap-5">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: 'Sends', value: stats.sends },
            { label: 'Delivered %', value: `${stats.deliveredPct}%` },
            { label: 'Failed %', value: `${stats.failedPct}%` },
            { label: 'Pending', value: stats.pending },
          ].map((card) => (
            <div key={card.label} className="card px-4 py-3">
              <p className="text-xs text-muted-foreground">{card.label}</p>
              <p className="text-xl font-semibold mt-1 tabular-nums">{card.value}</p>
            </div>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row gap-2">
          <Input
            type="search"
            placeholder="Search by name or message…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full sm:w-72 min-h-9"
          />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="min-h-9 rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="">All statuses</option>
            <option value="queued">Queued</option>
            <option value="sending">Sending</option>
            <option value="sent">Completed</option>
            <option value="failed">Failed</option>
            <option value="cancelled">Cancelled</option>
          </select>
        </div>

        <div className="panel-card">
          <div className="px-4 py-3 border-b border-gray-200 dark:border-border">
            <h2 className="text-sm font-semibold">Recent campaigns</h2>
          </div>
          {isLoading ? (
            <div className="flex items-center justify-center p-6"><Loader variant="blue" size="md" /></div>
          ) : campaigns.length === 0 ? (
            <p className="p-6 text-sm text-muted-foreground">No campaigns yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 dark:bg-muted/40 text-left">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Message</th>
                    <th className="px-4 py-2.5 font-medium">Status</th>
                    <th className="px-4 py-2.5 font-medium">Recipients</th>
                    <th className="px-4 py-2.5 font-medium">Delivered</th>
                    <th className="px-4 py-2.5 font-medium">Failed</th>
                    <th className="px-4 py-2.5 font-medium">Pending</th>
                    <th className="px-4 py-2.5 font-medium">When</th>
                  </tr>
                </thead>
                <tbody>
                  {campaigns.map((c) => {
                    const pending = Math.max(
                      (c.total_recipients || 0) - (c.sent_count || 0) - (c.failed_count || 0),
                      0,
                    );
                    return (
                      <tr
                        key={c.id}
                        className="border-t border-gray-100 dark:border-border hover:bg-gray-50/80 dark:hover:bg-muted/20 cursor-pointer"
                        onClick={() => setViewing(c)}
                      >
                        <td className="px-4 py-3">
                          <p className="font-medium">{c.name}</p>
                          <p className="text-xs text-muted-foreground line-clamp-1">{c.subject}</p>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${
                              STATUS_STYLES[c.status] || STATUS_STYLES.draft
                            }`}
                          >
                            {statusLabel(c.status)}
                          </span>
                        </td>
                        <td className="px-4 py-3 tabular-nums">{c.total_recipients}</td>
                        <td className="px-4 py-3 tabular-nums">{c.sent_count}</td>
                        <td className="px-4 py-3 tabular-nums">{c.failed_count}</td>
                        <td className="px-4 py-3 tabular-nums">{pending}</td>
                        <td className="px-4 py-3 text-muted-foreground whitespace-nowrap">
                          {formatDate(c.started_at || c.created_at)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      <Dialog open={Boolean(viewing)} onOpenChange={(open) => !open && setViewing(null)}>
        <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{viewing?.name}</DialogTitle>
            <DialogDescription>{viewing?.subject}</DialogDescription>
          </DialogHeader>
          <div className="rounded-md border border-gray-200 dark:border-border divide-y max-h-72 overflow-y-auto">
            <div className="grid grid-cols-3 gap-2 px-3 py-2 text-xs font-medium text-muted-foreground bg-gray-50 dark:bg-muted/40">
              <span>Email</span>
              <span>Status</span>
              <span>Reason</span>
            </div>
            {recipientsLoading ? (
              <p className="p-3 text-sm text-muted-foreground">Loading recipients…</p>
            ) : recipients.length === 0 ? (
              <p className="p-3 text-sm text-muted-foreground">No recipients.</p>
            ) : (
              recipients.map((r) => (
                <div key={r.id} className="grid grid-cols-3 gap-2 px-3 py-2 text-sm">
                  <span className="truncate">{r.email}</span>
                  <span className="capitalize">{r.status}</span>
                  <span className="truncate text-muted-foreground">{r.bounce_reason || '—'}</span>
                </div>
              ))
            )}
          </div>
          <DialogFooter>
            <Button type="button" variant="transparent" onClick={() => setViewing(null)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </BroadcastPage>
  );
};

export default DeliveryReportsPage;
