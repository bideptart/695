import { useMemo } from 'react';

import { Icon } from '@/assets/icons/icon';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import type { CampaignProgress } from '@/mock/broadcasting/sms-api';
import type { SmsMetrics } from '@/lib/broadcasting/sms-segments';
import type { RecipientChip, SelectedGroup } from './use-composer';

/** 'confirm' shows what will be sent; 'sending' and 'done' track the batch. */
export type SendMode = 'confirm' | 'sending' | 'done';

interface SendDialogProps {
  open: boolean;
  mode: SendMode;
  onClose: () => void;
  onConfirm: () => void;
  channelLabel: string;
  from: string;
  body: string;
  chips: RecipientChip[];
  group: SelectedGroup | null;
  metrics: SmsMetrics;
  recipientCount: number;
  costCents: number;
  walletCents: number;
  currency?: string;
  progress: CampaignProgress;
  schedule: { date: string; time: string; timezone: string; repeat: string } | null;
  onRemoveRecipient: (id: string) => void;
}

const StatChip = ({
  value,
  label,
  tone,
}: {
  value: number;
  label: string;
  tone: 'neutral' | 'blue' | 'green' | 'red';
}) => (
  <div
    className={cn(
      'flex flex-col items-center gap-1 rounded-xl border px-2 py-3',
      tone === 'neutral' && 'border-gray-200 bg-gray-50 dark:border-border dark:bg-muted',
      tone === 'blue' && 'border-blue-200 bg-blue-50 dark:border-primary/40 dark:bg-primary/10',
      tone === 'green' && 'border-green-200 bg-green-50 dark:border-green-900 dark:bg-green-950/30',
      tone === 'red' && 'border-red-200 bg-red-50 dark:border-red-900 dark:bg-red-950/30',
    )}
  >
    <span
      className={cn(
        'text-xl font-bold tabular-nums',
        tone === 'blue' && 'text-primary',
        tone === 'green' && 'text-green-600 dark:text-green-400',
        tone === 'red' && 'text-red-600 dark:text-red-400',
      )}
    >
      {value.toLocaleString()}
    </span>
    <span className="text-[10px] font-semibold uppercase tracking-wide text-gray-500">{label}</span>
  </div>
);

const SendDialog = ({
  open,
  mode,
  onClose,
  onConfirm,
  channelLabel,
  from,
  body,
  chips,
  group,
  metrics,
  recipientCount,
  costCents,
  walletCents,
  currency = '₹',
  progress,
  schedule,
  onRemoveRecipient,
}: SendDialogProps) => {
  /* Duplicates are flagged rather than removed: the same number can legitimately
     appear twice (typed once, and inside a pasted block), and silently dropping
     one would be a surprise at send time. */
  const entries = useMemo(() => {
    const counts = new Map<string, number>();
    chips.forEach((chip) => counts.set(chip.phone, (counts.get(chip.phone) || 0) + 1));
    return chips.map((chip) => ({ ...chip, duplicate: (counts.get(chip.phone) || 0) > 1 }));
  }, [chips]);

  const total = progress.total || recipientCount;
  const processed = progress.sent + progress.delivered + progress.failed;
  const pct = total ? Math.min(Math.round((processed / total) * 100), 100) : 0;

  const cost = costCents / 100;
  const isTracking = mode === 'sending' || mode === 'done';

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        /* A send in flight must not be dismissed by a stray click outside. */
        if (!next && mode !== 'sending') onClose();
      }}
    >
      <DialogContent className="flex max-h-[85vh] flex-col gap-0 p-0 sm:max-w-lg">
        <DialogHeader className="flex-row items-center gap-2.5 border-b border-gray-200 px-5 py-4 dark:border-border">
          <DialogTitle>{isTracking ? 'Broadcast status' : 'Confirm & send'}</DialogTitle>
          {mode === 'sending' && (
            <span className="flex items-center gap-1 rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-primary dark:bg-primary/10">
              <span className="inline-block h-1.5 w-1.5 animate-pulse rounded-full bg-primary" />
              Live
            </span>
          )}
        </DialogHeader>

        {isTracking ? (
          <div className="flex flex-1 flex-col gap-5 overflow-y-auto p-6">
            <div className="flex items-center gap-4">
              <span
                className={cn(
                  'grid size-12 shrink-0 place-items-center rounded-full',
                  mode === 'done'
                    ? 'bg-green-50 text-green-600 dark:bg-green-950/40 dark:text-green-400'
                    : 'bg-blue-50 text-primary dark:bg-primary/10',
                )}
              >
                <Icon name={mode === 'done' ? 'ChecksLineIcon' : 'Send'} className="h-6 w-6" />
              </span>
              <div>
                <p className="text-sm font-semibold">
                  {mode === 'done' ? 'Broadcast complete' : 'Broadcast queued'}
                </p>
                <p className="mt-0.5 text-xs text-gray-500">
                  {mode === 'done'
                    ? 'All messages have been processed.'
                    : 'Messages are being dispatched. You can safely close this.'}
                </p>
              </div>
            </div>

            <div>
              <div className="mb-1.5 flex items-center justify-between text-xs text-gray-600 dark:text-muted-foreground">
                <span>Delivery progress</span>
                <span className="font-medium tabular-nums">{pct}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-gray-100 dark:bg-muted">
                <div
                  className={cn(
                    'h-full rounded-full transition-all duration-500',
                    mode === 'done' ? 'bg-green-500' : 'bg-primary',
                  )}
                  style={{ width: `${pct}%` }}
                />
              </div>
            </div>

            <div className="grid grid-cols-4 gap-2">
              <StatChip value={progress.queued} label="Queued" tone="neutral" />
              <StatChip value={progress.sent} label="Sent" tone="blue" />
              <StatChip value={progress.delivered} label="Delivered" tone="green" />
              <StatChip value={progress.failed} label="Failed" tone="red" />
            </div>

            <div className="flex items-center justify-between rounded-xl border border-gray-200 bg-gray-50 px-4 py-3 text-sm dark:border-border dark:bg-muted">
              <span className="text-gray-600 dark:text-muted-foreground">Total recipients</span>
              <span className="font-semibold tabular-nums">{total.toLocaleString()}</span>
            </div>
          </div>
        ) : (
          <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-5">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="shrink-0 rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-primary dark:bg-primary/10">
                {channelLabel}
              </span>
              <span className="shrink-0 text-xs text-gray-500">From:</span>
              <span className="min-w-0 truncate text-sm font-medium">{from}</span>
            </div>

            <div className="flex flex-col gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                To · {recipientCount.toLocaleString()} contact{recipientCount === 1 ? '' : 's'}
              </span>

              {group && (
                <div className="flex items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2.5 dark:border-border dark:bg-muted">
                  <Icon name="UsersGroup" className="h-4 w-4 shrink-0 text-gray-400" />
                  <span className="flex-1 truncate text-sm font-medium">{group.name}</span>
                  <span className="text-xs text-gray-500">
                    {group.count.toLocaleString()} contacts
                  </span>
                </div>
              )}

              {entries.length > 0 && (
                <div className="max-h-72 divide-y divide-gray-100 overflow-y-auto rounded-lg border border-gray-200 dark:divide-border dark:border-border">
                  {entries.map((entry) => (
                    <div key={entry.id} className="flex items-center gap-2 px-3 py-2.5">
                      <div className="min-w-0 flex-1 truncate">
                        {entry.name && <span className="text-sm font-medium">{entry.name}</span>}
                        <span
                          className={cn('text-sm', entry.name ? 'ml-1.5 text-gray-500' : '')}
                        >
                          {entry.phone}
                        </span>
                      </div>
                      {entry.duplicate && (
                        <>
                          <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-700 dark:bg-amber-950/40 dark:text-amber-400">
                            Duplicate
                          </span>
                          <button
                            type="button"
                            title="Remove"
                            onClick={() => onRemoveRecipient(entry.id)}
                            className="grid size-7 shrink-0 place-items-center rounded-md text-gray-400 hover:bg-gray-100 hover:text-red-500 dark:hover:bg-muted"
                          >
                            <Icon name="XIcon" className="h-4 w-4" />
                          </button>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                Body
              </span>
              <div
                className={cn(
                  'whitespace-pre-line rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 text-sm dark:border-border dark:bg-muted',
                  !body && 'text-gray-400',
                )}
              >
                {body || 'No content'}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 dark:border-border dark:bg-muted">
              <div className="flex flex-col gap-0.5">
                <span className="text-xs text-gray-500">Parts</span>
                <span className="text-sm font-semibold tabular-nums">{metrics.parts}</span>
              </div>
              <div className="flex flex-col gap-0.5">
                <span className="text-xs text-gray-500">Encoding</span>
                <span className="text-sm font-semibold">{metrics.encoding}</span>
              </div>
              <div className="flex flex-col gap-0.5">
                <span className="text-xs text-gray-500">Total SMS</span>
                <span className="text-sm font-semibold tabular-nums">
                  {(metrics.parts * recipientCount).toLocaleString()}
                </span>
              </div>
            </div>

            {schedule && (
              <div className="flex flex-col gap-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-gray-500">
                  Schedule
                </span>
                <div className="rounded-lg border border-gray-200 bg-gray-50 px-4 py-2.5 text-sm dark:border-border dark:bg-muted">
                  {schedule.date} at {schedule.time} ({schedule.timezone})
                  {schedule.repeat !== 'none' && ` · repeats ${schedule.repeat}`}
                </div>
              </div>
            )}

            <div className="flex flex-col gap-2 rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 dark:border-border dark:bg-muted">
              <div className="flex items-center justify-between text-sm">
                <span className="text-gray-600 dark:text-muted-foreground">Wallet balance</span>
                <span className="font-medium tabular-nums">
                  {currency}
                  {(walletCents / 100).toFixed(2)}
                </span>
              </div>
              <div className="flex items-center justify-between text-sm">
                <span className="text-gray-600 dark:text-muted-foreground">This send (cost)</span>
                <span className="font-medium tabular-nums text-red-600 dark:text-red-400">
                  − {currency}
                  {cost.toFixed(2)}
                </span>
              </div>
              <div className="flex items-center justify-between border-t border-gray-200 pt-2 text-sm dark:border-border">
                <span className="font-semibold">Balance after</span>
                <span className="font-semibold tabular-nums text-green-600 dark:text-green-400">
                  {currency}
                  {(walletCents / 100 - cost).toFixed(2)}
                </span>
              </div>
            </div>
          </div>
        )}

        {mode !== 'sending' && (
          <div className="flex items-center justify-end gap-3 border-t border-gray-200 px-5 py-3.5 dark:border-border">
            {mode === 'done' ? (
              <Button variant="primary" onClick={onClose}>
                Done
              </Button>
            ) : (
              <>
                <Button variant="secondary" onClick={onClose}>
                  Cancel
                </Button>
                <Button variant="primary" onClick={onConfirm}>
                  <Icon name="Send" className="h-4 w-4" />
                  Confirm send
                </Button>
              </>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default SendDialog;
