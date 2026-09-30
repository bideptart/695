import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { Icon } from '@/assets/icons/icon';
import { Button } from '@/components/ui/button';
import { cn, handleAlert } from '@/lib/utils';
import { sendCampaign, type CampaignProgress } from '@/mock/broadcasting/sms-api';

import MessageMeter from './message-meter';
import RecipientField from './recipient-field';
import SchedulePanel from './schedule-panel';
import SendDialog, { type SendMode } from './send-dialog';
import { TemplatePickerDialog } from './pickers';
import { useSmsComposer } from './use-composer';
import BroadcastRecipientPicker from '@/components/broadcasting/broadcast-recipient-picker';

const EMPTY_PROGRESS: CampaignProgress = {
  total: 0,
  queued: 0,
  sent: 0,
  delivered: 0,
  failed: 0,
};

const SmsCompose = () => {
  const composer = useSmsComposer();
  const isDlt = composer.mode === 'dlt';
  const navigate = useNavigate();

  const [showTemplates, setShowTemplates] = useState(false);
  const [showContacts, setShowContacts] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const [sendMode, setSendMode] = useState<SendMode>('confirm');
  const [progress, setProgress] = useState<CampaignProgress>(EMPTY_PROGRESS);

  /* Held so an unmount mid-send stops the mock driving state into a dead tree. */
  const cancelSend = useRef<(() => void) | null>(null);
  useEffect(() => () => cancelSend.current?.(), []);

  const openSendDialog = () => {
    const error = composer.validate();
    if (error) {
      handleAlert({ text: error, type: 'error' });
      return;
    }
    setProgress(EMPTY_PROGRESS);
    setSendMode('confirm');
    setSendOpen(true);
  };

  const buildCampaignPayload = async (scheduledAt: string | null = null) => {
    /* Chips from the shared recipient picker (contacts / groups expand /
       CSV) plus typed numbers. Groups are expanded client-side into chips
       (same as RCS/Email); contact_group_id is only set when a group was
       attached via the To typeahead without expanding. */
    const chipRecipients = composer.chips.map((chip) => {
      const parts = (chip.name || '').trim().split(/\s+/).filter(Boolean);
      if (chip.name && parts.length) {
        return {
          phone: chip.phone,
          first_name: parts[0] || '',
          last_name: parts.slice(1).join(' ') || '',
        };
      }
      return { phone: chip.phone };
    });

    return {
      name:
        composer.message.slice(0, 60).trim() ||
        (isDlt ? 'SMS DLT broadcast' : 'SMS Quick broadcast'),
      campaign_type: (isDlt ? 'bulk_dlt' : 'quick') as 'quick' | 'bulk_dlt',
      body: composer.message,
      sms_sender_id_id: isDlt && typeof composer.senderId === 'number' ? composer.senderId : null,
      sms_template_id: isDlt ? composer.templateId : null,
      contact_group_id: composer.group ? String(composer.group.id) : null,
      recipients_raw: JSON.stringify(chipRecipients),
      scheduled_at: scheduledAt,
      repeat_pattern:
        scheduledAt && composer.scheduleRepeat !== 'none' ? composer.scheduleRepeat : null,
      repeat_timezone: scheduledAt ? composer.scheduleTimezone : null,
      sms_parts: composer.metrics.parts,
      recipientCount: composer.recipientCount,
    };
  };

  const confirmSend = async () => {
    setSendMode('sending');
    const payload = await buildCampaignPayload(null);
    cancelSend.current = sendCampaign(payload, (next, done) => {
      setProgress(next);
      if (done) {
        setSendMode('done');
        handleAlert({
          text: 'Campaign queued for sending.',
          type: 'success',
        });
      }
    });
  };

  const closeSendDialog = () => {
    cancelSend.current?.();
    cancelSend.current = null;
    /* Only wipe the composer once something actually went out — closing the
       confirm step is a change of mind, not a completed send. */
    if (sendMode === 'sending' || sendMode === 'done') composer.reset();
    setSendOpen(false);
    setSendMode('confirm');
    setProgress(EMPTY_PROGRESS);
  };

  const scheduleSend = async () => {
    const error = composer.validate();
    if (error) {
      handleAlert({ text: error, type: 'error' });
      return;
    }
    const at = new Date(`${composer.scheduleDate}T${composer.scheduleTime}:00`);
    if (Number.isNaN(at.getTime()) || at <= new Date()) {
      handleAlert({ text: 'Pick a schedule time in the future.', type: 'error' });
      return;
    }
    const payload = await buildCampaignPayload(at.toISOString());
    cancelSend.current = sendCampaign(payload, (_next, done) => {
      if (!done) return;
      handleAlert({
        text: 'Broadcast scheduled successfully.',
        type: 'success',
      });
      composer.reset();
      navigate('/admin-settings/templates/sms/scheduled');
    });
  };

  const senderLabel = isDlt
    ? composer.approvedSenders.find((s) => s.id === composer.senderId)?.sender_id || '—'
    : 'Shared sender ID configured by your administrator';

  return (
    <div className="flex min-h-full flex-col">
      <div className="sticky top-0 z-10 border-b border-gray-200 bg-white px-6 py-4 dark:border-border dark:bg-card">
        <h1 className="text-lg font-semibold text-gray-900 dark:text-foreground">Send SMS</h1>
      </div>

      <div className="flex-1 px-6 py-6">
        <div className="flex flex-col gap-4">
          {/* DLT vs Quick — product modes, styled like Email's quiet chrome. */}
          <div className="inline-flex w-fit gap-1 rounded-lg border border-gray-200 bg-gray-50 p-1 dark:border-border dark:bg-muted">
            {(['dlt', 'quick'] as const).map((value) => (
              <button
                key={value}
                type="button"
                onClick={() => composer.setMode(value)}
                className={cn(
                  'h-8 rounded-md px-4 text-xs font-medium transition-all',
                  composer.mode === value
                    ? 'bg-white text-gray-900 shadow-sm dark:bg-card dark:text-foreground'
                    : 'text-gray-600 hover:text-gray-900 dark:text-muted-foreground dark:hover:text-foreground',
                )}
              >
                {value === 'dlt' ? 'DLT SMS' : 'Quick SMS'}
              </button>
            ))}
          </div>

          {isDlt ? (
            <div className="flex flex-col items-start gap-3 rounded-xl border border-dashed border-gray-300 bg-gray-50 px-4 py-3 lg:flex-row lg:items-center dark:border-border dark:bg-muted/40">
              <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-white text-gray-500 dark:bg-card dark:text-muted-foreground">
                <Icon name="SecurityCheckLine" className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-gray-900 dark:text-foreground">
                  Required: verify your DLT registration
                </p>
                <p className="text-xs text-gray-500 dark:text-muted-foreground">
                  A DLT entity, sender ID and approved template are required before sending DLT SMS
                  in India.
                </p>
              </div>
              <Button asChild size="sm" variant="outline" className="w-full lg:w-auto">
                <Link to="../dlt-verify">Verify DLT registration</Link>
              </Button>
            </div>
          ) : (
            <div className="flex items-start gap-2.5 rounded-lg border border-dashed border-gray-300 bg-gray-50 px-3.5 py-2.5 text-sm dark:border-border dark:bg-muted/40">
              <Icon
                name="SecurityCheckLine"
                className="mt-0.5 h-4 w-4 shrink-0 text-gray-400"
              />
              <span className="text-gray-600 dark:text-muted-foreground">
                Quick SMS is content-moderated and sends from a shared sender ID. Promotional
                content may be rejected.
              </span>
            </div>
          )}

          <div className="overflow-hidden rounded-xl border border-gray-200 bg-white dark:border-border dark:bg-card">
            <div className="flex flex-col gap-5 p-5 sm:p-6">
              <RecipientField
                value={composer.toInput}
                onChange={composer.setToInput}
                onCommit={composer.commitToInput}
                onPaste={composer.pasteRecipients}
                error={composer.toError}
                country={composer.country}
                onCountryChange={composer.setCountry}
                suggestions={composer.suggestions}
                onSelectSuggestion={composer.applySuggestion}
                onDismissSuggestions={() => composer.setSuggestions([])}
                chips={composer.chips}
                onRemoveChip={composer.removeChip}
                group={composer.group}
                onClearGroup={composer.clearGroup}
                expanded={composer.chipsExpanded}
                onToggleExpanded={() => composer.setChipsExpanded(!composer.chipsExpanded)}
                recipientCount={composer.recipientCount}
                onOpenPicker={() => setShowContacts(true)}
              />

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-sm font-medium text-gray-700 dark:text-foreground">
                    From
                  </label>
                  {isDlt && (
                    <Button asChild type="button" variant="outline" size="sm" className="h-8 text-xs">
                      <Link to="../sender-ids">Manage senders</Link>
                    </Button>
                  )}
                </div>
                {isDlt ? (
                  composer.approvedSenders.length ? (
                    <select
                      value={composer.senderId}
                      onChange={(e) => composer.setSenderId(Number(e.target.value))}
                      className="min-h-9 w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary/30 dark:border-border dark:bg-card"
                    >
                      <option value="" disabled>
                        Select approved sender ID
                      </option>
                      {composer.approvedSenders.map((sender) => (
                        <option key={sender.id} value={sender.id}>
                          {sender.sender_id}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <div className="flex min-h-9 items-center gap-2 rounded-lg border border-dashed border-gray-300 bg-gray-50 px-3 py-2 text-sm text-gray-500 dark:border-border dark:bg-muted/40 dark:text-muted-foreground">
                      <Icon name="InfoIcon" className="h-4 w-4 shrink-0" />
                      <span>No approved sender IDs yet.</span>
                      <Link to="../sender-ids" className="text-primary hover:underline">
                        Request one
                      </Link>
                    </div>
                  )
                ) : (
                  <span className="inline-flex w-fit items-center gap-1.5 rounded-lg bg-gray-100 px-2.5 py-1 text-sm font-medium dark:bg-muted">
                    <Icon name="Send" className="h-3.5 w-3.5 text-gray-400" />
                    {senderLabel}
                  </span>
                )}
              </div>

              <div className="flex flex-col gap-3 lg:flex-row lg:items-start">
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                  <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
                    <label className="text-sm font-medium text-gray-700 dark:text-foreground">
                      Message
                    </label>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 text-xs"
                      onClick={() => setShowTemplates(true)}
                    >
                      Insert template
                    </Button>
                  </div>

                  {composer.templateLocked ? (
                    <div className="min-h-32 whitespace-pre-line rounded-lg border border-gray-200 bg-gray-50 px-3 py-2.5 text-sm dark:border-border dark:bg-muted">
                      {composer.message}
                    </div>
                  ) : (
                    <textarea
                      value={composer.message}
                      onChange={(e) => composer.setMessage(e.target.value)}
                      placeholder={
                        isDlt
                          ? 'Select an approved DLT template to populate the message.'
                          : 'Write your message. Use {{first_name}} to personalise it.'
                      }
                      readOnly={isDlt}
                      rows={8}
                      className={cn(
                        'min-h-[8rem] max-h-[20rem] w-full resize-y rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary/30 dark:border-border dark:bg-card',
                        isDlt && 'cursor-not-allowed bg-gray-50 dark:bg-muted',
                      )}
                    />
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
                    {composer.templateLocked ? (
                      <p className="flex items-center gap-1.5 text-xs text-gray-500">
                        <Icon name="LockFilled" className="h-3 w-3" />
                        Template applied — content is locked.
                        <button
                          type="button"
                          onClick={() => setShowTemplates(true)}
                          className="font-medium text-primary hover:underline"
                        >
                          Change
                        </button>
                      </p>
                    ) : composer.limitReached ? (
                      <p className="text-xs text-destructive">
                        Message is at the {composer.metrics.maxParts}-part limit.
                      </p>
                    ) : (
                      <span />
                    )}

                    <MessageMeter metrics={composer.metrics} costCents={composer.costCents} />
                  </div>
                </div>
              </div>

              {composer.isScheduling && (
                <SchedulePanel
                  date={composer.scheduleDate}
                  onDateChange={composer.setScheduleDate}
                  time={composer.scheduleTime}
                  onTimeChange={composer.setScheduleTime}
                  timezone={composer.scheduleTimezone}
                  onTimezoneChange={composer.setScheduleTimezone}
                  repeat={composer.scheduleRepeat}
                  onRepeatChange={composer.setScheduleRepeat}
                />
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-200 px-5 py-4 dark:border-border sm:px-6">
              {composer.isScheduling ? (
                <Button variant="outline" size="sm" onClick={composer.closeSchedule}>
                  Cancel schedule
                </Button>
              ) : (
                <Button variant="outline" size="sm" onClick={composer.openSchedule}>
                  <Icon name="CalendarLine" className="h-4 w-4" />
                  Schedule message
                </Button>
              )}

              <Button
                variant="primary"
                size="sm"
                disabled={composer.limitReached}
                onClick={composer.isScheduling ? scheduleSend : openSendDialog}
              >
                <Icon name={composer.isScheduling ? 'CalendarLine' : 'Send'} className="h-4 w-4" />
                {composer.isScheduling ? 'Schedule broadcast' : 'Send now'}
              </Button>
            </div>
          </div>
        </div>
      </div>

      <TemplatePickerDialog
        open={showTemplates}
        onOpenChange={setShowTemplates}
        templates={composer.availableTemplates}
        selectedId={composer.templateId}
        mode={composer.mode}
        onSelect={(template) => {
          composer.applyTemplate(template);
          setShowTemplates(false);
        }}
      />

      <BroadcastRecipientPicker
        open={showContacts}
        onClose={() => setShowContacts(false)}
        mode="phone"
        onAdd={(profiles) => composer.addProfiles(profiles)}
      />

      <SendDialog
        open={sendOpen}
        mode={sendMode}
        onClose={closeSendDialog}
        onConfirm={confirmSend}
        channelLabel={isDlt ? 'SMS — DLT' : 'SMS — Quick'}
        from={senderLabel}
        body={composer.message}
        chips={composer.chips}
        group={composer.group}
        metrics={composer.metrics}
        recipientCount={composer.recipientCount}
        costCents={composer.costCents}
        walletCents={composer.walletCents}
        progress={progress}
        schedule={
          composer.isScheduling
            ? {
                date: composer.scheduleDate,
                time: composer.scheduleTime,
                timezone: composer.scheduleTimezone,
                repeat: composer.scheduleRepeat,
              }
            : null
        }
        onRemoveRecipient={composer.removeChip}
      />
    </div>
  );
};

export default SmsCompose;
