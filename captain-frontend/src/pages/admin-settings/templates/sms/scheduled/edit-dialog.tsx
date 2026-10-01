import { useEffect, useState } from 'react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { handleAlert } from '@/lib/utils';
import { fetchScheduledCampaign, updateScheduledCampaign } from '@/mock/broadcasting/sms-api';
import type { ScheduledCampaign } from '@/mock/broadcasting/sms';

import SchedulePanel from '../compose/schedule-panel';

const pad = (value: number) => String(value).padStart(2, '0');

interface EditScheduledDialogProps {
  /** The row that was clicked; null keeps the dialog closed. */
  campaign: ScheduledCampaign | null;
  onClose: () => void;
  onSaved: (campaigns: ScheduledCampaign[]) => void;
}

/**
 * Edits a broadcast that hasn't gone out yet.
 *
 * Only scheduled and paused campaigns reach here — rescheduling something
 * already sending or sent would be meaningless, so the list hides the action
 * for those states.
 */
const EditScheduledDialog = ({ campaign, onClose, onSaved }: EditScheduledDialogProps) => {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [timezone, setTimezone] = useState('Asia/Kolkata');
  const [repeat, setRepeat] = useState('none');

  useEffect(() => {
    if (!campaign) return undefined;
    let live = true;
    setLoading(true);
    fetchScheduledCampaign(campaign.id)
      .then((full) => {
        if (!live) return;
        const at = new Date(full.scheduled_at);
        setMessage(full.body);
        setDate(`${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`);
        setTime(`${pad(at.getHours())}:${pad(at.getMinutes())}`);
        setTimezone(full.repeat_timezone);
        setRepeat(full.repeat_pattern ?? 'none');
      })
      .catch(() => {
        if (!live) return;
        handleAlert({ text: 'Failed to load scheduled broadcast.', type: 'error' });
        onClose();
      })
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, [campaign, onClose]);

  const save = async () => {
    if (!campaign) return;
    const scheduledAt = new Date(`${date}T${time}:00`);
    if (Number.isNaN(scheduledAt.getTime()) || scheduledAt <= new Date()) {
      handleAlert({ text: 'Please choose a valid future date and time.', type: 'error' });
      return;
    }
    if (!message.trim()) {
      handleAlert({ text: 'The message cannot be empty.', type: 'error' });
      return;
    }

    setSaving(true);
    try {
      onSaved(
        await updateScheduledCampaign(campaign.id, {
          body: message,
          scheduled_at: scheduledAt.toISOString(),
          repeat_pattern: repeat === 'none' ? null : (repeat as ScheduledCampaign['repeat_pattern']),
          repeat_timezone: timezone,
        }),
      );
      handleAlert({ text: 'Scheduled broadcast updated.', type: 'success' });
      onClose();
    } catch {
      handleAlert({ text: 'Failed to update scheduled broadcast.', type: 'error' });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={Boolean(campaign)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Edit scheduled broadcast</DialogTitle>
          <DialogDescription>
            Update the message content or reschedule before it sends.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <p className="py-8 text-center text-sm text-gray-400">Loading broadcast…</p>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <label className="text-xs font-semibold text-gray-600 dark:text-muted-foreground">
                Message
              </label>
              <textarea
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                rows={4}
                className="w-full resize-none rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-primary dark:border-border dark:bg-card"
              />
            </div>

            <SchedulePanel
              date={date}
              onDateChange={setDate}
              time={time}
              onTimeChange={setTime}
              timezone={timezone}
              onTimezoneChange={setTimezone}
              repeat={repeat}
              onRepeatChange={setRepeat}
            />
          </div>
        )}

        <DialogFooter>
          <Button variant="secondary" onClick={onClose} disabled={saving}>
            Cancel
          </Button>
          <Button variant="primary" onClick={save} disabled={saving || loading}>
            {saving ? 'Saving…' : 'Save changes'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

export default EditScheduledDialog;
