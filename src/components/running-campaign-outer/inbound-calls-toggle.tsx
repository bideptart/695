import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getCallQueueInvolvements, makeCallQueueAvailable } from '@/services/api';
import { handleAlert } from '@/lib/utils';
import { useDialpad } from '@/hooks/use-dialpad';
import { sipContactField } from '@/lib/ring-contact-payload';

/* "Pause my calls" for one inbound campaign, the way a call queue is switched
 * off in Assigned Queues (owner, 19 Oct 2026). An inbound campaign rings its
 * team through its own queue (type CAMPAIGN); this reads the person's seat on
 * that queue and flips it between Available and On Break. Their duty and
 * every other queue stay as they are. A supervisor pausing the whole campaign
 * is the campaign's own Pause. */

export const campaignQueueExtension = (campaign: any): string =>
  String(campaign?.queue_extension || String(campaign?.queue || '').split('@')[0] || '').trim();

export const useInboundCallsSeat = (campaign: any, enabled = true) => {
  const extension = campaignQueueExtension(campaign);
  return useQuery({
    queryKey: ['inboundCampaignSeat', extension],
    queryFn: () =>
      getCallQueueInvolvements({
        filter: [
          { key: 'type', value: '^CAMPAIGN$' },
          { key: 'extension', value: `^${extension.replace(/[^0-9A-Za-z_-]/g, '')}$` },
        ],
      }),
    select: (res: any) => {
      const row = (res?.data?.data?.result || [])[0];
      if (!row) return null;
      return { queueUuid: String(row?.uuid || row?._id || ''), status: String(row?.agent?.[0]?.status || '') };
    },
    enabled: enabled && Boolean(extension),
    refetchInterval: 30 * 1000,
  });
};

const InboundCallsToggle = ({ campaign, compact = false }: { campaign: any; compact?: boolean }) => {
  const queryClient: any = useQueryClient();
  const { sipContact } = useDialpad();
  const seat = useInboundCallsSeat(campaign);
  const taking = seat.data ? seat.data.status === 'Available' : null;
  const flip = useMutation({
    mutationFn: (next: boolean) =>
      makeCallQueueAvailable({
        queue_uuid: seat.data?.queueUuid,
        status: next ? 'Available' : 'On Break',
        state: next ? 'Waiting' : 'Idle',
        ...sipContactField(sipContact),
      }),
    onSuccess: (_res: any, next: boolean) => {
      handleAlert({
        text: next
          ? `Calls from ${campaign?.name || 'this campaign'} reach you again.`
          : `Paused: calls from ${campaign?.name || 'this campaign'} go to the rest of its team.`,
        type: 'success',
      });
      queryClient.invalidateQueries({ queryKey: ['inboundCampaignSeat'], exact: false });
      queryClient.invalidateQueries({ queryKey: ['getCallQueueInvolvements'], exact: false });
    },
  });

  if (!seat.data) {
    return seat.isLoading ? null : (
      <span className="cx-ib-seat muted" title="You have no seat on this campaign's queue yet - it is made when you are added to its team.">
        Not on its queue
      </span>
    );
  }
  return (
    <span className={`cx-ib-seat${taking ? ' on' : ' off'}${compact ? ' compact' : ''}`}>
      <span>{taking ? 'Taking its calls' : 'Calls paused'}</span>
      <button
        type="button"
        className="cx-ib-switch"
        role="switch"
        aria-checked={Boolean(taking)}
        aria-label={taking ? 'Pause calls from this campaign' : 'Take calls from this campaign again'}
        disabled={flip.isPending || !seat.data.queueUuid}
        onClick={() => flip.mutate(!taking)}
      />
    </span>
  );
};

export default InboundCallsToggle;
