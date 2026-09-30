import { Icon, IconName } from '@/assets/icons/icon';
import AlertConfirm from '@/components/custom/alert-confirm';
import CustomTooltip from '@/components/custom/custom-tooltip';
import { capitalizeFirstLetter, formatDate, handleAlert } from '@/lib/utils';
import {
  cancelWhatsappCampaignApi,
  listWhatsappCampaigns,
  pauseWhatsappCampaignApi,
  resumeWhatsappCampaignApi,
  sendWhatsappCampaignApi,
  WhatsappCampaign,
} from '@/services/api/whatsapp-broadcast-api';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import Loader from '@/components/custom/loader';
import { useState } from 'react';
import BroadcastPage from '@/pages/admin-settings/broadcast/shared/broadcast-page';

/* Scheduled — broadcasts waiting on their send time, from inbox-api. Pause
 * holds a scheduled broadcast; Resume re-arms it while its time is still in
 * the future; Send now fires immediately; Cancel refunds. Mirrors the
 * Floatchat app's Schedule page, which lists only scheduled/paused
 * campaigns — Send now here is this build's own addition on top of that,
 * so it explicitly clears the stale scheduled_at server-side (see
 * sendWhatsappCampaignApi's sendImmediately param) rather than relying on
 * the reference's pause/resume/cancel-only set. */

const STATUS_BADGE_CLASS: Record<string, string> = {
  scheduled: 'bg-violet-100 text-violet-700',
  paused: 'bg-orange-100 text-orange-700',
};

const ScheduledBroadcasts = () => {
  const [cancelTarget, setCancelTarget] = useState<WhatsappCampaign | null>(null);
  const queryClient: any = useQueryClient();

  const scheduledQuery = useQuery({
    queryKey: ['whatsappScheduled', 'scheduled'],
    queryFn: () => listWhatsappCampaigns({ status: 'scheduled', take: 100 }),
  });
  const pausedQuery = useQuery({
    queryKey: ['whatsappScheduled', 'paused'],
    queryFn: () => listWhatsappCampaigns({ status: 'paused', take: 100 }),
  });

  const rows: WhatsappCampaign[] = [
    ...(scheduledQuery.data?.data?.data || []),
    ...(pausedQuery.data?.data?.data || []),
  ];

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['whatsappScheduled'] });
    queryClient.invalidateQueries({ queryKey: ['whatsappCampaigns'] });
    queryClient.invalidateQueries({ queryKey: ['whatsappCampaignStats'] });
  };

  const onError = (fallback: string) => (error: any) =>
    handleAlert({ text: error?.response?.data?.error?.message || fallback, type: 'error' });

  const { mutate: mutatePause } = useMutation({
    mutationFn: (id: number) => pauseWhatsappCampaignApi(id),
    onSuccess: () => {
      handleAlert({ text: 'Broadcast paused', type: 'success' });
      invalidate();
    },
    onError: onError('Failed to pause'),
  });

  const { mutate: mutateResume } = useMutation({
    mutationFn: (id: number) => resumeWhatsappCampaignApi(id),
    onSuccess: () => {
      handleAlert({ text: 'Broadcast resumed', type: 'success' });
      invalidate();
    },
    onError: onError('Failed to resume'),
  });

  const { mutate: mutateSendNow } = useMutation({
    mutationFn: (id: number) => sendWhatsappCampaignApi(id, true),
    onSuccess: () => {
      handleAlert({ text: 'Broadcast is sending', type: 'success' });
      invalidate();
    },
    onError: onError('Failed to send'),
  });

  const { mutate: mutateCancel, isPending: cancelPending } = useMutation({
    mutationFn: (id: number) => cancelWhatsappCampaignApi(id),
    onSuccess: () => {
      handleAlert({ text: 'Broadcast cancelled', type: 'success' });
      setCancelTarget(null);
      invalidate();
    },
    onError: onError('Failed to cancel'),
  });

  const isLoading = scheduledQuery.isLoading || pausedQuery.isLoading;

  return (
    <BroadcastPage title="Scheduled" description="Broadcasts waiting on their send time, plus anything paused.">
      <div className="panel-card">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-200 dark:border-border text-left text-xs uppercase text-gray-500 dark:text-muted-foreground">
              <th className="px-4 py-3">Broadcast</th>
              <th className="px-4 py-3">Scheduled for</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-border">
            {isLoading ? (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-gray-500 dark:text-muted-foreground">
                  <div className="flex items-center justify-center"><Loader variant="blue" size="md" /></div>
                </td>
              </tr>
            ) : !rows.length ? (
              <tr>
                <td colSpan={4} className="px-4 py-8 text-center text-gray-500 dark:text-muted-foreground">
                  Nothing scheduled or paused.
                </td>
              </tr>
            ) : (
              rows.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-3">
                    <div className="flex flex-col">
                      <span className="text-gray-900 dark:text-foreground">
                        {capitalizeFirstLetter(c.name)}
                      </span>
                      <span className="text-xs text-gray-500 dark:text-muted-foreground">
                        {c.total_recipients} recipient{c.total_recipients === 1 ? '' : 's'}
                      </span>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-gray-700 dark:text-foreground">
                    {c.scheduled_at ? formatDate(c.scheduled_at) : '—'}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`px-2 py-0.5 rounded-full text-xs font-medium ${STATUS_BADGE_CLASS[c.status] || ''}`}
                    >
                      {capitalizeFirstLetter(c.status)}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      {c.status === 'scheduled' && (
                        <>
                          <CustomTooltip text="Send now" side="top">
                            <div
                              className="cursor-pointer flex items-center justify-center rounded-full w-8 h-8 bg-blue-100 text-blue-700 hover:bg-blue-600 hover:text-white"
                              onClick={() => mutateSendNow(c.id)}
                            >
                              <Icon name={'Send' as IconName} className="w-5 h-5" />
                            </div>
                          </CustomTooltip>
                          <CustomTooltip text="Pause" side="top">
                            <div
                              className="cursor-pointer flex items-center justify-center rounded-full w-8 h-8 bg-orange-100 text-orange-700 hover:bg-orange-500 hover:text-white"
                              onClick={() => mutatePause(c.id)}
                            >
                              <Icon name={'PauseCircle' as IconName} className="w-5 h-5" />
                            </div>
                          </CustomTooltip>
                        </>
                      )}
                      {c.status === 'paused' && (
                        <CustomTooltip text="Resume" side="top">
                          <div
                            className="cursor-pointer flex items-center justify-center rounded-full w-8 h-8 bg-green-100 text-green-700 hover:bg-green-600 hover:text-white"
                            onClick={() => mutateResume(c.id)}
                          >
                            <Icon name={'Play' as IconName} className="w-5 h-5" />
                          </div>
                        </CustomTooltip>
                      )}
                      <CustomTooltip text="Cancel" side="top">
                        <div
                          className="cursor-pointer flex items-center justify-center rounded-full w-8 h-8 bg-red-100 text-red-500 hover:bg-red-500 hover:text-white"
                          onClick={() => setCancelTarget(c)}
                        >
                          <Icon name={'CloseIcon' as IconName} className="w-5 h-5" />
                        </div>
                      </CustomTooltip>
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {cancelTarget && (
        <AlertConfirm
          {...{
            apiLoading: cancelPending,
            onConfirm: () => mutateCancel(cancelTarget.id),
            open: Boolean(cancelTarget),
            setOpen: () => setCancelTarget(null),
            headerText: 'Cancel Broadcast',
            descriptionTextComp: 'The scheduled send will not run and the campaign will be closed.',
          }}
        />
      )}
    </BroadcastPage>
  );
};

export default ScheduledBroadcasts;
