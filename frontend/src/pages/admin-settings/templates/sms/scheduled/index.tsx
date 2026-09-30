import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { Icon } from '@/assets/icons/icon';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useSocketEvents } from '@/hooks/use-socket-events';
import { handleAlert } from '@/lib/utils';
import {
  cancelScheduledCampaign,
  fetchScheduledCampaigns,
  setScheduledCampaignPaused,
} from '@/mock/broadcasting/sms-api';
import type { ScheduledCampaign } from '@/mock/broadcasting/sms';

import EditScheduledDialog from './edit-dialog';

/* Anything already sending, sent or cancelled is past the point where a
   reschedule means anything, so Edit is offered only for these two. */
const EDITABLE_STATUSES: ScheduledCampaign['status'][] = ['scheduled', 'paused'];

const REPEAT_LABELS: Record<string, string> = {
  daily: 'Daily',
  weekly: 'Weekly',
  monthly: 'Monthly',
};

const formatWhen = (value: string) =>
  new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

const SmsScheduled = () => {
  const navigate = useNavigate();
  const { socketEventsManager } = useSocketEvents();

  const [campaigns, setCampaigns] = useState<ScheduledCampaign[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [pendingCancel, setPendingCancel] = useState<ScheduledCampaign | null>(null);
  const [editing, setEditing] = useState<ScheduledCampaign | null>(null);

  const reload = () =>
    fetchScheduledCampaigns().then((next) => {
      setCampaigns(next);
      setLoading(false);
    });

  useEffect(() => {
    let live = true;
    fetchScheduledCampaigns()
      .then((next) => {
        if (!live) return;
        setCampaigns(next);
        setLoading(false);
      })
      .catch(() => {
        if (!live) return;
        setLoading(false);
      });
    return () => {
      live = false;
    };
  }, []);

  useEffect(() => {
    const socket = socketEventsManager;
    if (!socket) return undefined;
    const onUpdated = () => {
      reload();
    };
    socket.on('broadcasting.campaign.updated', onUpdated);
    return () => {
      socket.off('broadcasting.campaign.updated', onUpdated);
    };
  }, [socketEventsManager]);

  const togglePaused = async (campaign: ScheduledCampaign) => {
    const pausing = campaign.status !== 'paused';
    setBusyId(campaign.id);
    try {
      setCampaigns(await setScheduledCampaignPaused(campaign.id, pausing));
      handleAlert({ text: pausing ? 'Campaign paused.' : 'Campaign resumed.', type: 'success' });
    } finally {
      setBusyId(null);
    }
  };

  const confirmCancel = async () => {
    if (!pendingCancel) return;
    setBusyId(pendingCancel.id);
    try {
      setCampaigns(await cancelScheduledCampaign(pendingCancel.id));
      handleAlert({ text: 'Campaign cancelled.', type: 'success' });
    } finally {
      setBusyId(null);
      setPendingCancel(null);
    }
  };

  /* Scheduling happens in the composer, so "new" opens it with the schedule
     panel already expanded rather than duplicating the form here. */
  const goToCompose = () => navigate('../compose');

  return (
    <div className="flex min-h-full flex-col">
      <div className="sticky top-0 z-10 flex flex-col justify-between gap-3 border-b border-gray-200 bg-white px-6 py-4 dark:border-border dark:bg-card sm:flex-row sm:items-center">
        <h1 className="text-lg font-semibold text-gray-900 dark:text-foreground">Scheduled</h1>
        {campaigns.length > 0 && (
          <Button variant="primary" size="sm" onClick={goToCompose}>
            <Icon name="AddIcon" className="h-4 w-4" />
            Schedule a broadcast
          </Button>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-4 px-6 py-6">
      {loading ? (
        <p className="py-16 text-center text-sm text-gray-400">Loading scheduled broadcasts…</p>
      ) : !campaigns.length ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-gray-200 py-16 text-center dark:border-border">
          <Icon name="CalendarLine" className="h-10 w-10 text-gray-300" />
          <div>
            <p className="text-sm font-semibold">No scheduled broadcasts</p>
            <p className="mt-1 text-sm text-gray-500">
              Broadcasts queued for a future send will appear here.
            </p>
          </div>
          <Button variant="primary" size="sm" className="mt-1" onClick={goToCompose}>
            <Icon name="AddIcon" className="h-4 w-4" />
            Schedule a broadcast
          </Button>
        </div>
      ) : (
        <>
          <p className="text-sm text-gray-600 dark:text-muted-foreground">
            {campaigns.length} scheduled broadcast{campaigns.length === 1 ? '' : 's'}
          </p>

          <div className="flex max-w-4xl flex-col gap-3">
            {campaigns.map((campaign) => (
              <div
                key={campaign.id}
                className="flex items-start gap-4 rounded-xl border border-gray-200 p-4 dark:border-border"
              >
                <span className="mt-0.5 inline-flex shrink-0 items-center rounded-md bg-green-100 px-2 py-0.5 text-xs font-semibold text-green-700 dark:bg-green-950/40 dark:text-green-400">
                  SMS
                </span>

                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 truncate text-sm font-semibold">
                    {campaign.name}
                    {campaign.status === 'paused' && (
                      <span className="inline-flex shrink-0 items-center rounded-md bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-700 dark:bg-amber-950/40 dark:text-amber-400">
                        Paused
                      </span>
                    )}
                  </p>

                  <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600 dark:text-muted-foreground">
                    <span className="flex items-center gap-1">
                      <Icon name="CalendarLine" className="h-3.5 w-3.5" />
                      Sends on{' '}
                      <strong className="font-medium text-gray-900 dark:text-foreground">
                        {formatWhen(campaign.scheduled_at)}
                      </strong>
                    </span>
                    <span className="flex items-center gap-1">
                      <Icon name="ClockSquare" className="h-3.5 w-3.5" />
                      Created {formatWhen(campaign.created_at)}
                    </span>
                    {campaign.repeat_pattern && (
                      <span className="flex items-center gap-1">
                        <Icon name="Refresh" className="h-3.5 w-3.5" />
                        {REPEAT_LABELS[campaign.repeat_pattern] ?? campaign.repeat_pattern}
                      </span>
                    )}
                    <span className="flex items-center gap-1">
                      <Icon name="UsersGroup" className="h-3.5 w-3.5" />
                      {campaign.total_recipients.toLocaleString()} recipients
                    </span>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-3">
                  {EDITABLE_STATUSES.includes(campaign.status) && (
                    <button
                      type="button"
                      onClick={() => setEditing(campaign)}
                      className="flex items-center gap-1 text-xs text-gray-500 transition-colors hover:text-gray-900 dark:hover:text-foreground"
                    >
                      <Icon name="EditIcon" className="h-3.5 w-3.5" />
                      Edit
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busyId === campaign.id}
                    onClick={() => togglePaused(campaign)}
                    className="flex items-center gap-1 text-xs text-gray-500 transition-colors hover:text-gray-900 disabled:opacity-50 dark:hover:text-foreground"
                  >
                    <Icon
                      name={campaign.status === 'paused' ? 'PlayCircle' : 'PauseCircle'}
                      className="h-3.5 w-3.5"
                    />
                    {campaign.status === 'paused' ? 'Resume' : 'Pause'}
                  </button>
                  <button
                    type="button"
                    disabled={busyId === campaign.id}
                    onClick={() => setPendingCancel(campaign)}
                    className="flex items-center gap-1 text-xs text-gray-500 transition-colors hover:text-red-600 disabled:opacity-50"
                  >
                    <Icon name="XIcon" className="h-3.5 w-3.5" />
                    Cancel
                  </button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}

      <EditScheduledDialog
        campaign={editing}
        onClose={() => setEditing(null)}
        onSaved={setCampaigns}
      />

      <Dialog open={Boolean(pendingCancel)} onOpenChange={(open) => !open && setPendingCancel(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Cancel broadcast</DialogTitle>
            <DialogDescription>
              Cancel “{pendingCancel?.name}”? This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setPendingCancel(null)}>
              Keep it
            </Button>
            <Button variant="destructive" onClick={confirmCancel}>
              Cancel broadcast
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      </div>
    </div>
  );
};

export default SmsScheduled;
