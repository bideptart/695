import { Icon, IconName } from '@/assets/icons/icon';
import AlertConfirm from '@/components/custom/alert-confirm';
import CustomTooltip from '@/components/custom/custom-tooltip';
import SideDrawer from '@/components/custom/side-drawer';
import { Input } from '@/components/ui/input';
import { LinearProgress } from '@/components/ui/linear-progress';
import useDebounce from '@/hooks/use-debounce';
import { capitalizeFirstLetter, formatDate, handleAlert } from '@/lib/utils';
import {
  cancelWhatsappCampaignApi,
  deleteWhatsappCampaignApi,
  getWhatsappCampaignStatsApi,
  listWhatsappCampaigns,
  WhatsappCampaign,
} from '@/services/api/whatsapp-broadcast-api';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Loader from '@/components/custom/loader';
import { useState } from 'react';
import CampaignRecipients from './campaign-recipients';
import BroadcastPage from '@/pages/admin-settings/broadcast/shared/broadcast-page';

/* Delivery Reports — every broadcast with its live progress, served by
 * inbox-api's Ruby campaign engine. Polls while anything is in flight. */

const STATUS_BADGE_CLASS: Record<string, string> = {
  draft: 'bg-gray-100 text-gray-700 dark:bg-muted dark:text-muted-foreground',
  queued: 'bg-amber-100 text-amber-700',
  preparing: 'bg-amber-100 text-amber-700',
  sending: 'bg-blue-100 text-blue-700',
  sent: 'bg-green-100 text-green-700',
  failed: 'bg-red-100 text-red-500',
  scheduled: 'bg-violet-100 text-violet-700',
  cancelled: 'bg-gray-200 text-gray-500 dark:bg-muted dark:text-muted-foreground',
  paused: 'bg-orange-100 text-orange-700',
};

const IN_FLIGHT = ['queued', 'preparing', 'sending'];
const PAGE_SIZE = 25;

const DeliveryReports = () => {
  const [viewing, setViewing] = useState<WhatsappCampaign | null>(null);
  const [cancelTarget, setCancelTarget] = useState<WhatsappCampaign | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<WhatsappCampaign | null>(null);
  const [searchedText, setSearchedText] = useState('');
  const [page, setPage] = useState(0);
  const debouncedSearch = useDebounce(searchedText || '', 800);
  const queryClient: any = useQueryClient();

  const { data: statsData } = useQuery({
    queryKey: ['whatsappCampaignStats'],
    queryFn: getWhatsappCampaignStatsApi,
    refetchInterval: 15000,
  });
  const stats = statsData?.data?.data;

  const { data, isLoading } = useQuery({
    queryKey: ['whatsappCampaigns', debouncedSearch, page],
    queryFn: () =>
      listWhatsappCampaigns({
        q: debouncedSearch || undefined,
        take: PAGE_SIZE,
        skip: page * PAGE_SIZE,
      }),
    refetchInterval: 5000,
  });
  const campaigns = data?.data?.data || [];
  const total = Number(data?.data?.meta?.total) || 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['whatsappCampaigns'] });
    queryClient.invalidateQueries({ queryKey: ['whatsappCampaignStats'] });
  };

  const onError = (fallback: string) => (error: any) =>
    handleAlert({ text: error?.response?.data?.error?.message || fallback, type: 'error' });

  const { mutate: mutateCancel, isPending: cancelPending } = useMutation({
    mutationFn: (id: number) => cancelWhatsappCampaignApi(id),
    onSuccess: () => {
      handleAlert({ text: 'Broadcast cancelled', type: 'success' });
      setCancelTarget(null);
      invalidate();
    },
    onError: onError('Failed to cancel'),
  });

  const { mutate: mutateDelete, isPending: deletePending } = useMutation({
    mutationFn: (id: number) => deleteWhatsappCampaignApi(id),
    onSuccess: () => {
      handleAlert({ text: 'Broadcast deleted', type: 'success' });
      setDeleteTarget(null);
      invalidate();
    },
    onError: onError('Failed to delete'),
  });

  return (
    <BroadcastPage
      title="Delivery Reports"
      description="Every WhatsApp broadcast with its live progress."
      actions={
        <Input
          type="search"
          placeholder="Search broadcasts"
          onChange={(e) => {
            const value = e.target.value;
            if (value.startsWith(' ')) return;
            setSearchedText(value);
            setPage(0);
          }}
          className="w-64 min-h-9 rounded-lg"
        />
      }
    >
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
        {[
          { label: 'Messages sent', value: stats?.messages_sent ?? 0 },
          { label: 'Failed', value: stats?.messages_failed ?? 0 },
          { label: 'Active broadcasts', value: stats?.active ?? 0 },
          { label: 'Approved templates', value: stats?.approved_templates ?? 0 },
        ].map((item) => (
          <div key={item.label} className="card px-4 py-3">
            <p className="text-2xl font-semibold text-gray-900 dark:text-foreground">{item.value}</p>
            <p className="text-xs text-gray-500 dark:text-muted-foreground">{item.label}</p>
          </div>
        ))}
      </div>

      <div className="panel-card">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-200 dark:border-border text-left text-xs uppercase text-gray-500 dark:text-muted-foreground">
              <th className="px-4 py-3">Broadcast</th>
              <th className="px-4 py-3">Progress</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Sent at</th>
              <th className="px-4 py-3">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-border">
            {isLoading ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-gray-500 dark:text-muted-foreground">
                  <div className="flex items-center justify-center"><Loader variant="blue" size="md" /></div>
                </td>
              </tr>
            ) : !campaigns.length ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-gray-500 dark:text-muted-foreground">
                  No broadcasts yet. Send one from the Compose tab.
                </td>
              </tr>
            ) : (
              campaigns.map((c) => {
                const done = (c.sent_count || 0) + (c.failed_count || 0);
                return (
                  <tr key={c.id}>
                    <td className="px-4 py-3">
                      <div className="flex flex-col">
                        <span className="text-primary cursor-pointer" onClick={() => setViewing(c)}>
                          {capitalizeFirstLetter(c.name)}
                        </span>
                        <span className="text-xs text-gray-500 dark:text-muted-foreground">
                          {c.kind === 'template' ? `Template: ${c.template_name || '—'}` : 'Free text'}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-col gap-1 min-w-[140px]">
                        <LinearProgress
                          outOfValue={c.total_recipients || 1}
                          taskDoneValue={done}
                          color="bg-primary"
                        />
                        <span className="text-xs text-gray-500 dark:text-muted-foreground">
                          {c.sent_count || 0} sent
                          {(c.failed_count || 0) > 0 ? `, ${c.failed_count} failed` : ''} of{' '}
                          {c.total_recipients}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      {c.status === 'failed' && c.error_message ? (
                        <CustomTooltip text={c.error_message} side="top">
                          <span
                            className={`px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_BADGE_CLASS[c.status]}`}
                          >
                            {capitalizeFirstLetter(c.status)}
                          </span>
                        </CustomTooltip>
                      ) : (
                        <span
                          className={`px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_BADGE_CLASS[c.status] || STATUS_BADGE_CLASS.draft}`}
                        >
                          {capitalizeFirstLetter(c.status)}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-gray-600 dark:text-muted-foreground">
                      {c.started_at ? formatDate(c.started_at) : '—'}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <CustomTooltip text="Recipients" side="top">
                          <div
                            className="cursor-pointer flex items-center justify-center rounded-full w-8 h-8 bg-gray-100 dark:bg-muted text-gray-900/80 dark:text-foreground/80 hover:bg-primary hover:text-white"
                            onClick={() => setViewing(c)}
                          >
                            <Icon name={'Eye' as IconName} className="w-5 h-5" />
                          </div>
                        </CustomTooltip>
                        {IN_FLIGHT.includes(c.status) ? (
                          <CustomTooltip text="Cancel" side="top">
                            <div
                              className="cursor-pointer flex items-center justify-center rounded-full w-8 h-8 bg-red-100 text-red-500 hover:bg-red-500 hover:text-white"
                              onClick={() => setCancelTarget(c)}
                            >
                              <Icon name={'CloseIcon' as IconName} className="w-5 h-5" />
                            </div>
                          </CustomTooltip>
                        ) : (
                          <CustomTooltip text="Delete" side="top">
                            <div
                              className="cursor-pointer flex items-center justify-center rounded-full w-8 h-8 bg-red-100 text-red-500 hover:bg-red-500 hover:text-white"
                              onClick={() => setDeleteTarget(c)}
                            >
                              <Icon name={'TrashBin' as IconName} className="w-5 h-5" />
                            </div>
                          </CustomTooltip>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
        {totalPages > 1 && (
          <div className="flex items-center justify-between px-4 py-2 border-t border-gray-200 dark:border-border text-sm">
            <button
              type="button"
              className="text-primary disabled:text-gray-400"
              disabled={page <= 0}
              onClick={() => setPage((p) => p - 1)}
            >
              Previous
            </button>
            <span className="text-gray-500 dark:text-muted-foreground">
              Page {page + 1} of {totalPages} · {total} broadcast{total === 1 ? '' : 's'}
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

      {viewing && (
        <SideDrawer
          width="min(600px, 92vw)"
          isOpen={Boolean(viewing)}
          isTab={false}
          enableResponsive
          responsiveWidth="96vw"
          responsiveBreakpoint={1024}
          title={`Recipients — ${viewing?.name}`}
          handleClose={() => setViewing(null)}
          content={<CampaignRecipients campaign={viewing} />}
        />
      )}

      {cancelTarget && (
        <AlertConfirm
          {...{
            apiLoading: cancelPending,
            onConfirm: () => mutateCancel(cancelTarget.id),
            open: Boolean(cancelTarget),
            setOpen: () => setCancelTarget(null),
            headerText: 'Cancel Broadcast',
            descriptionTextComp:
              'Recipients not yet messaged will be skipped and their cost refunded. Messages already sent cannot be recalled.',
          }}
        />
      )}

      {deleteTarget && (
        <AlertConfirm
          {...{
            apiLoading: deletePending,
            onConfirm: () => mutateDelete(deleteTarget.id),
            open: Boolean(deleteTarget),
            setOpen: () => setDeleteTarget(null),
            headerText: 'Delete Confirmation',
            descriptionTextComp: 'This removes the broadcast and its recipient history. Are you sure?',
          }}
        />
      )}
    </BroadcastPage>
  );
};

export default DeliveryReports;
