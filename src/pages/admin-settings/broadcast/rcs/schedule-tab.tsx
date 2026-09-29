import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import moment from 'moment';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import CustomSelect from '@/components/custom/custom-select';
import TimezoneCombobox from '@/pages/admin-settings/captain/timezone-combobox';
import { Icon } from '@/assets/icons/icon';
import { handleAlert } from '@/lib/utils';
import {
  cancelInboxApiRcsCampaign,
  getInboxApiRcsCampaigns,
  pauseInboxApiRcsCampaign,
  resumeInboxApiRcsCampaign,
  updateInboxApiRcsCampaign,
  type InboxApiRcsCampaign,
} from '@/services/api/inbox-api';
import { RcsTemplateContentPreview } from '@/pages/admin-settings/templates/rcs/preview';
import { utcIsoToZonedParts, zonedTimeToUtcIso } from './schedule-utils';
import Loader from '@/components/custom/loader';
import BroadcastPage from '../shared/broadcast-page';

const REPEAT_OPTIONS = [
  { label: "Doesn't repeat", value: '' },
  { label: 'Daily', value: 'daily' },
  { label: 'Weekly', value: 'weekly' },
  { label: 'Monthly', value: 'monthly' },
];

interface IProps {
  onScheduleBroadcast: () => void;
}

const EditScheduleDialog = ({ campaign, onClose }: { campaign: InboxApiRcsCampaign; onClose: () => void }) => {
  const queryClient: any = useQueryClient();
  const timezone = campaign.repeat_timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
  const zoned = campaign.scheduled_at ? utcIsoToZonedParts(campaign.scheduled_at, timezone) : { date: '', time: '' };
  const [date, setDate] = useState(zoned.date);
  const [time, setTime] = useState(zoned.time);
  const [tz, setTz] = useState(timezone);
  const [repeatPattern, setRepeatPattern] = useState(campaign.repeat_pattern || '');
  const isTextMessage = campaign.message_kind === 'text';
  const [message, setMessage] = useState(campaign.body_text);

  const { mutate, isPending } = useMutation({
    mutationFn: () =>
      updateInboxApiRcsCampaign(campaign.id, {
        // Only text campaigns get an editable message here — rich
        // card/carousel content is a template snapshot (media, buttons,
        // multiple cards), not a single string this dialog could safely
        // rewrite, so it stays read-only below (see the render branch).
        ...(isTextMessage ? { body_text: message } : {}),
        scheduled_at: zonedTimeToUtcIso(date, time, tz),
        repeat_pattern: (repeatPattern || null) as 'daily' | 'weekly' | 'monthly' | null,
        repeat_timezone: repeatPattern ? tz : null,
      }),
    onSuccess: () => {
      handleAlert({ text: 'Schedule updated', type: 'success' });
      queryClient.invalidateQueries({ queryKey: ['getRcsScheduledCampaigns'] });
      onClose();
    },
    onError: (error: any) => handleAlert({ text: error?.response?.data?.error?.message || 'Failed to update schedule', type: 'error' }),
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div className="bg-white dark:bg-card rounded-xl max-w-xl w-full p-5 flex flex-col gap-4" onClick={(e) => e.stopPropagation()}>
        <div>
          <p className="text-lg font-semibold text-gray-900 dark:text-foreground">Edit scheduled broadcast</p>
          <p className="text-sm text-gray-500 dark:text-muted-foreground mt-1">Update the message content or reschedule before it sends.</p>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label>Message</Label>
          {isTextMessage ? (
            <textarea
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              rows={4}
              className="w-full rounded-lg border border-gray-300 dark:border-border bg-white dark:bg-card px-3 py-2.5 text-sm text-gray-900 dark:text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
            />
          ) : (
            <>
              <RcsTemplateContentPreview
                templateType={campaign.message_kind}
                content={campaign.message_kind === 'carousel' ? { cards: campaign.carousel_cards || [] } : campaign.rich_card || {}}
                fallbackName={campaign.name}
              />
              <p className="text-xs text-gray-400">
                Rich card/carousel content can't be edited here — cancel and send a new broadcast to change it.
              </p>
            </>
          )}
        </div>

        <div className="rounded-xl border border-gray-200 dark:border-border bg-gray-50 dark:bg-muted/30 p-4 flex flex-col gap-3">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <Input type="date" label="First send date" value={date} onChange={(e) => setDate(e.target.value)} />
            <Input type="time" label="Time" value={time} onChange={(e) => setTime(e.target.value)} />
            <div className="flex flex-col gap-1.5">
              <Label>Timezone</Label>
              <TimezoneCombobox value={tz} onChange={setTz} className="w-full" />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>Repeat</Label>
              <CustomSelect
                options={REPEAT_OPTIONS}
                value={REPEAT_OPTIONS.find((o) => o.value === repeatPattern)}
                handleChange={(o: any) => setRepeatPattern(o?.value || '')}
              />
            </div>
          </div>
          <p className="text-xs text-gray-500 dark:text-muted-foreground">
            Scheduled times automatically account for daylight saving time (DST) changes in the selected timezone.
          </p>
        </div>

        <div className="flex justify-end gap-2">
          <Button type="button" variant={'transparent'} onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" variant={'primary'} disabled={!date || !time || isPending} onClick={() => mutate()}>
            {isPending ? 'Saving...' : 'Save changes'}
          </Button>
        </div>
      </div>
    </div>
  );
};

const ScheduleTab = ({ onScheduleBroadcast }: IProps) => {
  const queryClient: any = useQueryClient();
  const [editingCampaign, setEditingCampaign] = useState<InboxApiRcsCampaign | null>(null);

  const { data, isLoading, refetch } = useQuery({
    queryKey: ['getRcsScheduledCampaigns'],
    queryFn: async () => {
      const [scheduled, paused] = await Promise.all([
        getInboxApiRcsCampaigns({ status: 'scheduled', take: 100 }),
        getInboxApiRcsCampaigns({ status: 'paused', take: 100 }),
      ]);
      return [...(scheduled.data?.data || []), ...(paused.data?.data || [])].sort(
        (a, b) => new Date(a.scheduled_at || 0).getTime() - new Date(b.scheduled_at || 0).getTime(),
      );
    },
    refetchInterval: 30_000,
  });
  const campaigns = data || [];

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ['getRcsScheduledCampaigns'] });

  const { mutate: mutatePause } = useMutation({
    mutationFn: (id: number) => pauseInboxApiRcsCampaign(id),
    onSuccess: () => {
      handleAlert({ text: 'Broadcast paused', type: 'success' });
      invalidate();
    },
    onError: (error: any) => handleAlert({ text: error?.response?.data?.error?.message || 'Failed to pause', type: 'error' }),
  });

  const { mutate: mutateResume } = useMutation({
    mutationFn: (id: number) => resumeInboxApiRcsCampaign(id),
    onSuccess: () => {
      handleAlert({ text: 'Broadcast resumed', type: 'success' });
      invalidate();
    },
    onError: (error: any) => handleAlert({ text: error?.response?.data?.error?.message || 'Failed to resume', type: 'error' }),
  });

  const { mutate: mutateCancel } = useMutation({
    mutationFn: (id: number) => cancelInboxApiRcsCampaign(id),
    onSuccess: () => {
      handleAlert({ text: 'Broadcast cancelled', type: 'success' });
      invalidate();
    },
    onError: (error: any) => handleAlert({ text: error?.response?.data?.error?.message || 'Failed to cancel', type: 'error' }),
  });

  return (
    <BroadcastPage
      title="Scheduled"
      description="Broadcasts scheduled to send later, plus anything paused before it went out."
      actions={
        <>
          <button
            type="button"
            title="Refresh now"
            className="w-9 h-9 rounded-lg border border-gray-200 dark:border-border flex items-center justify-center hover:bg-gray-50 dark:hover:bg-muted"
            onClick={() => refetch()}
          >
            <Icon name="Refresh" className="w-4 h-4 text-gray-500" />
          </button>
          <Button type="button" variant={'primary'} onClick={onScheduleBroadcast}>
            <Icon name="Plus" className="w-3.5 h-3.5" /> Schedule a broadcast
          </Button>
        </>
      }
    >
      {isLoading && <div className="p-6 flex w-full items-center justify-center"><Loader variant="blue" size="sm" /></div>}

      {!isLoading && campaigns.length === 0 && (
        <div className="flex flex-col items-center gap-3 text-center py-24">
          <p className="text-lg font-semibold text-gray-900 dark:text-foreground">Nothing scheduled yet</p>
          <p className="text-sm text-gray-500 dark:text-muted-foreground max-w-md">
            Broadcasts you schedule from Send RCS appear here, where you can pause or cancel them before they go out.
          </p>
          <Button type="button" variant={'primary'} onClick={onScheduleBroadcast}>
            <Icon name="Plus" className="w-3.5 h-3.5" /> Schedule a broadcast
          </Button>
        </div>
      )}

      {!isLoading && campaigns.length > 0 && (
        <>
          <p className="text-sm text-gray-500 dark:text-muted-foreground mb-3">
            {campaigns.length} scheduled broadcast{campaigns.length === 1 ? '' : 's'}
          </p>

          <div className="flex flex-col gap-3">
            {campaigns.map((campaign) => (
              <div
                key={campaign.id}
                className="card p-4 flex items-center gap-4"
              >
                <span className="text-xs font-bold uppercase tracking-wide text-gray-400 w-10 shrink-0">RCS</span>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-gray-900 dark:text-foreground truncate">{campaign.name}</p>
                  <div className="flex flex-wrap items-center gap-4 text-xs text-gray-500 dark:text-muted-foreground mt-1">
                    <span className="flex items-center gap-1.5">
                      <Icon name="CalendarIcon" className="w-3.5 h-3.5" />
                      Sends on{' '}
                      <span className="font-semibold text-gray-900 dark:text-foreground">
                        {moment(campaign.scheduled_at).format('D MMM YYYY, HH:mm')}
                      </span>
                      {campaign.repeat_pattern && (
                        <span className="capitalize"> · Repeats {campaign.repeat_pattern}</span>
                      )}
                    </span>
                    <span className="flex items-center gap-1.5">
                      <Icon name="ClockSquare" className="w-3.5 h-3.5" />
                      Created {moment(campaign.created_at).format('D MMM YYYY, HH:mm')}
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-4 shrink-0">
                  <button
                    type="button"
                    className="flex items-center gap-1.5 text-sm text-gray-500 dark:text-muted-foreground hover:text-gray-700 dark:hover:text-foreground"
                    onClick={() => setEditingCampaign(campaign)}
                  >
                    <Icon name="EditStrokIcon" className="w-4 h-4" /> Edit
                  </button>
                  {campaign.status === 'scheduled' && (
                    <button
                      type="button"
                      className="flex items-center gap-1.5 text-sm text-gray-500 dark:text-muted-foreground hover:text-gray-700 dark:hover:text-foreground"
                      onClick={() => mutatePause(campaign.id)}
                    >
                      <Icon name="PauseCircle" className="w-4 h-4" /> Pause
                    </button>
                  )}
                  {campaign.status === 'paused' && (
                    <button
                      type="button"
                      className="flex items-center gap-1.5 text-sm text-gray-500 dark:text-muted-foreground hover:text-gray-700 dark:hover:text-foreground"
                      onClick={() => mutateResume(campaign.id)}
                    >
                      <Icon name="Play" className="w-4 h-4" /> Resume
                    </button>
                  )}
                  <button
                    type="button"
                    className="flex items-center gap-1.5 text-sm text-destructive hover:opacity-80"
                    onClick={() => mutateCancel(campaign.id)}
                  >
                    <Icon name="CloseIcon" className="w-4 h-4" /> Cancel
                  </button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      {editingCampaign && <EditScheduleDialog campaign={editingCampaign} onClose={() => setEditingCampaign(null)} />}
    </BroadcastPage>
  );
};

export default ScheduleTab;
