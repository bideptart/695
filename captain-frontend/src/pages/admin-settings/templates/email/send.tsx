import { useCallback, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import moment from 'moment';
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import CustomSelect from '@/components/custom/custom-select';
import { Icon } from '@/assets/icons/icon';
import { handleAlert } from '@/lib/utils';
import { getEmailTemplateList } from '@/services/api';
import {
  createInboxApiEmailCampaign,
  getInboxApiEmailCampaignInboxes,
  sendInboxApiEmailCampaign,
} from '@/services/api/inbox-api';
import BroadcastRecipientPicker, {
  type BroadcastRecipientProfile,
} from '@/components/broadcasting/broadcast-recipient-picker';
import BroadcastPage from '@/pages/admin-settings/broadcast/shared/broadcast-page';

type EmailRecipientProfile = BroadcastRecipientProfile & { email: string };
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DYNAMIC_FIELDS = [
  { label: 'First name', token: '{{first_name}}' },
  { label: 'Last name', token: '{{last_name}}' },
  { label: 'Company name', token: '{{company_name}}' },
  { label: 'Phone', token: '{{phone}}' },
  { label: 'Email', token: '{{email}}' },
  { label: 'Unsubscribe', token: '{{unsubscribeUrl}}' },
];

const chipLabel = (p: EmailRecipientProfile) => {
  const name = `${p.first_name || ''} ${p.last_name || ''}`.trim();
  return name ? `${name} <${p.email}>` : p.email;
};

const mergeProfiles = (
  prev: EmailRecipientProfile[],
  next: EmailRecipientProfile[],
): EmailRecipientProfile[] => {
  const byEmail = new Map<string, EmailRecipientProfile>();
  prev.forEach((p) => byEmail.set(p.email, p));
  next.forEach((p) => {
    const existing = byEmail.get(p.email);
    if (!existing) {
      byEmail.set(p.email, p);
      return;
    }
    // Prefer non-empty fields from the newer profile.
    byEmail.set(p.email, {
      email: p.email,
      first_name: p.first_name || existing.first_name || '',
      last_name: p.last_name || existing.last_name || '',
      company_name: p.company_name || existing.company_name || '',
      phone: p.phone || existing.phone || '',
    });
  });
  return Array.from(byEmail.values());
};

/** Client-side sample of server VariableRenderer for preview. */
const renderTemplateVars = (template: string, profile?: EmailRecipientProfile | null) => {
  if (!template) return '';
  const first = (profile?.first_name || '').trim();
  const last = (profile?.last_name || '').trim();
  const company = (profile?.company_name || '').trim();
  const phone = (profile?.phone || '').trim();
  const email = (profile?.email || '').trim();
  const fullName = `${first} ${last}`.trim() || email.split('@')[0] || '';
  const vars: Record<string, string> = {
    first_name: first,
    last_name: last,
    firstName: first,
    lastName: last,
    name: fullName,
    fullName,
    company_name: company,
    companyName: company,
    company,
    phone,
    phone_number: phone,
    phoneNumber: phone,
    email,
    unsubscribeUrl: 'https://example.com/unsubscribe/…',
    unsubscribe_url: 'https://example.com/unsubscribe/…',
    unsubscribe: 'Unsubscribe',
  };
  return template.replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? vars[key] : match,
  );
};

const stripHtml = (html?: string) =>
  (html || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<[^>]+>/g, '').trim();

const DATETIME_INPUT_FORMAT = 'YYYY-MM-DDTHH:mm';

const SendEmailPage = () => {
  const navigate = useNavigate();
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);

  const [fromInboxId, setFromInboxId] = useState('');
  const [toInput, setToInput] = useState('');
  const [recipientChips, setRecipientChips] = useState<EmailRecipientProfile[]>([]);
  const [toError, setToError] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [previewOpen, setPreviewOpen] = useState(false);
  const [templatePickerOpen, setTemplatePickerOpen] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduleAt, setScheduleAt] = useState('');
  const [scheduleError, setScheduleError] = useState('');
  const [contactPickerOpen, setContactPickerOpen] = useState(false);

  const { data: inboxesData, isLoading: inboxesLoading } = useQuery({
    queryKey: ['getInboxApiEmailCampaignInboxes'],
    queryFn: () => getInboxApiEmailCampaignInboxes(),
  });
  // Email inboxes are verified by default in this build; SMTP must still be
  // on to deliver. Prefer SMTP-ready ones first in the picker.
  const inboxes = useMemo(() => {
    const rows = inboxesData?.data?.data || [];
    return [...rows].sort((a, b) => Number(b.smtp_enabled) - Number(a.smtp_enabled));
  }, [inboxesData]);

  const { data: templatesData } = useQuery({
    queryKey: ['getEmailTemplate', 'send-picker'],
    queryFn: () => getEmailTemplateList({ page: 1, limit: 100 }),
    enabled: templatePickerOpen,
  });
  const templates =
    templatesData?.data?.data?.result?.rows || templatesData?.data?.data?.rows || [];

  const inboxOptions = useMemo(
    () =>
      inboxes.map((inbox) => ({
        value: String(inbox.id),
        label: `${inbox.business_name || inbox.name} <${inbox.email}>${
          inbox.smtp_enabled ? '' : ' · SMTP off'
        }`,
      })),
    [inboxes],
  );

  const selectedInbox = inboxes.find((i) => String(i.id) === fromInboxId);

  const previewSample = useMemo(() => {
    const profile = recipientChips[0] || null;
    return {
      profile,
      subject: renderTemplateVars(subject, profile),
      body: renderTemplateVars(body, profile),
    };
  }, [recipientChips, subject, body]);

  const addRecipients = useCallback((raw: string) => {
    const parts = raw
      .split(/[\n,;]+/)
      .map((p) => p.trim())
      .filter(Boolean);
    if (!parts.length) return;

    const next: EmailRecipientProfile[] = [];
    let error = '';
    for (const part of parts) {
      const angle = part.match(/^(.*?)\s*<([^>]+)>$/);
      const email = (angle?.[2] || part).trim().toLowerCase();
      const display = (angle?.[1] || '').trim();
      if (!EMAIL_REGEX.test(email)) {
        error = `"${part}" is not a valid email address`;
        continue;
      }
      const nameParts = display.split(/\s+/).filter(Boolean);
      next.push({
        email,
        first_name: nameParts[0] || '',
        last_name: nameParts.slice(1).join(' ') || '',
        company_name: '',
        phone: '',
      });
    }
    setToError(error);
    if (next.length) {
      setRecipientChips((prev) => mergeProfiles(prev, next));
    }
  }, []);

  const addProfiles = useCallback((profiles: BroadcastRecipientProfile[]) => {
    const withEmail = profiles.filter((p): p is EmailRecipientProfile => Boolean(p.email));
    if (!withEmail.length) return;
    setRecipientChips((prev) => mergeProfiles(prev, withEmail));
  }, []);

  const removeChip = (email: string) => {
    setRecipientChips((prev) => prev.filter((p) => p.email !== email));
  };

  const insertVariable = (token: string) => {
    const el = bodyRef.current;
    const start = el?.selectionStart ?? body.length;
    const end = el?.selectionEnd ?? body.length;
    const next = `${body.slice(0, start)}${token}${body.slice(end)}`;
    setBody(next);
    requestAnimationFrame(() => {
      el?.focus();
      const cursor = start + token.length;
      el?.setSelectionRange(cursor, cursor);
    });
  };

  const applyTemplate = (tpl: any) => {
    setSubject(tpl.subject || '');
    setBody(stripHtml(tpl.body_html) || tpl.body_text || '');
    setTemplatePickerOpen(false);
    handleAlert({ text: `Template "${tpl.name}" inserted.`, type: 'success' });
  };

  const validate = () => {
    if (!fromInboxId || !selectedInbox) {
      handleAlert({ text: 'Select a verified email sender (From).', type: 'error' });
      return false;
    }
    if (!selectedInbox.smtp_enabled) {
      handleAlert({
        text: 'This sender is verified but SMTP is not enabled. Enable SMTP in inbox settings to send.',
        type: 'error',
      });
      return false;
    }
    if (!recipientChips.length) {
      handleAlert({ text: 'Add at least one recipient.', type: 'error' });
      return false;
    }
    if (!subject.trim()) {
      handleAlert({ text: 'Email subject line is required.', type: 'error' });
      return false;
    }
    if (!body.trim()) {
      handleAlert({ text: 'Message body is required.', type: 'error' });
      return false;
    }
    return true;
  };

  // Same fields `validate()` checks -- disables Preview & Send/Schedule
  // upfront (matching RCS/WhatsApp's Send views) rather than only failing on
  // click; validate() still runs on click for the specific error message.
  const canSend = Boolean(
    fromInboxId && selectedInbox?.smtp_enabled && recipientChips.length && subject.trim() && body.trim(),
  );

  const openPreview = () => {
    if (!validate()) return;
    setPreviewOpen(true);
  };

  const openSchedule = () => {
    if (!validate()) return;
    setScheduleError('');
    // Default to the next round half hour, so the picker opens on a valid time.
    if (!scheduleAt) {
      setScheduleAt(moment().add(30, 'minutes').startOf('minute').format(DATETIME_INPUT_FORMAT));
    }
    setScheduleOpen(true);
  };

  const { mutate: mutateSend, isPending } = useMutation({
    mutationFn: async ({ scheduledAt }: { scheduledAt?: string }) => {
      const created = await createInboxApiEmailCampaign({
        name: subject.trim().slice(0, 200) || 'Email broadcast',
        inbox_id: fromInboxId,
        // JSON profiles so {{first_name}} / {{company}} / {{phone}} fill at send.
        recipients_raw: JSON.stringify(
          recipientChips.map((p) => ({
            email: p.email,
            first_name: p.first_name || '',
            last_name: p.last_name || '',
            company_name: p.company_name || '',
            phone: p.phone || '',
          })),
        ),
        subject: subject.trim(),
        body_html: body.replace(/\n/g, '<br>'),
        body_text: body,
        from_name: selectedInbox?.business_name || selectedInbox?.name,
        from_email: selectedInbox?.email,
        scheduled_at: scheduledAt,
      });
      const campaign = created.data.data;
      // Pass scheduled_at again on send so the schedule can't be lost if
      // create omitted/rounded it — send_campaign is the source of truth.
      return sendInboxApiEmailCampaign(
        campaign.id,
        scheduledAt ? { scheduled_at: scheduledAt } : undefined,
      );
    },
    onSuccess: (data, { scheduledAt }) => {
      handleAlert({
        text: data?.data?.data?.message || 'Campaign queued',
        type: 'success',
      });
      setPreviewOpen(false);
      setScheduleOpen(false);
      setFromInboxId('');
      setRecipientChips([]);
      setToInput('');
      setSubject('');
      setBody('');
      setScheduleAt('');
      navigate(
        scheduledAt
          ? '/admin-settings/templates/email/scheduled'
          : '/admin-settings/templates/email/delivery',
      );
    },
    onError: (error: any) => {
      handleAlert({
        text:
          error?.response?.data?.error?.message ||
          error?.response?.data?.message ||
          'Failed to send campaign',
        type: 'error',
      });
    },
  });

  const confirmSchedule = () => {
    const at = moment(scheduleAt, DATETIME_INPUT_FORMAT, true);
    if (!scheduleAt || !at.isValid()) {
      setScheduleError('Pick a date and time.');
      return;
    }
    if (!at.isAfter(moment())) {
      setScheduleError('Pick a time in the future.');
      return;
    }
    setScheduleError('');
    mutateSend({ scheduledAt: at.toISOString() });
  };

  return (
    <BroadcastPage title="Send Email" description="Compose and send an email broadcast to your contacts.">
      <div className="panel-card">
          <div className="flex flex-col gap-5 p-5 sm:p-6">
            {/* From */}
            <div className="flex flex-col sm:flex-row sm:items-start gap-3">
              <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                <label className="text-sm font-medium text-gray-700 dark:text-foreground">From</label>
                {inboxesLoading ? (
                  <p className="text-sm text-muted-foreground py-2">Loading senders…</p>
                ) : inboxOptions.length ? (
                  <CustomSelect
                    options={inboxOptions}
                    value={inboxOptions.find((o) => o.value === fromInboxId) || null}
                    handleChange={(opt: any) => setFromInboxId(opt?.value || '')}
                    placeholder="Select verified email"
                  />
                ) : (
                  <div className="flex items-center gap-2 px-3 py-2 text-sm border border-dashed rounded-lg min-h-9 border-gray-300 dark:border-border bg-gray-50 dark:bg-muted/40 text-gray-500 dark:text-muted-foreground">
                    <Icon name="InfoIcon" className="w-4 h-4 shrink-0" />
                    <span>No email senders yet. Add an email channel inbox to get started.</span>
                  </div>
                )}
              </div>
              <div className="sm:pt-7">
                <button
                  type="button"
                  onClick={() => navigate('/channels/inboxes/new/email')}
                  className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline whitespace-nowrap"
                >
                  <Icon name="MailIcon" className="w-4 h-4" />
                  Add new email
                </button>
              </div>
            </div>

            {/* To */}
            <div className="flex flex-col sm:flex-row sm:items-start gap-3">
              <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                <label className="text-sm font-medium text-gray-700 dark:text-foreground">To</label>
                <div className="rounded-lg border border-gray-200 dark:border-border bg-white dark:bg-card px-3 py-2 min-h-9 focus-within:ring-2 focus-within:ring-primary/30">
                  {recipientChips.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mb-2">
                      {recipientChips.map((chip) => (
                        <span
                          key={chip.email}
                          className="inline-flex items-center gap-1 rounded-full bg-gray-100 dark:bg-muted px-2.5 py-0.5 text-xs text-gray-800 dark:text-foreground max-w-full"
                        >
                          <span className="truncate">{chipLabel(chip)}</span>
                          <button
                            type="button"
                            className="hover:text-red-600 shrink-0"
                            onClick={() => removeChip(chip.email)}
                            aria-label={`Remove ${chip.email}`}
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                  <input
                    type="text"
                    value={toInput}
                    onChange={(e) => {
                      setToInput(e.target.value);
                      setToError('');
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ',' || e.key === ';') {
                        e.preventDefault();
                        addRecipients(toInput);
                        setToInput('');
                      } else if (e.key === 'Backspace' && !toInput && recipientChips.length) {
                        removeChip(recipientChips[recipientChips.length - 1].email);
                      }
                    }}
                    onBlur={() => {
                      if (toInput.trim()) {
                        addRecipients(toInput);
                        setToInput('');
                      }
                    }}
                    onPaste={(e) => {
                      const text = e.clipboardData.getData('text');
                      if (/[\n,;]/.test(text)) {
                        e.preventDefault();
                        addRecipients(text);
                      }
                    }}
                    placeholder="Paste emails, or pick from Contacts"
                    className="w-full bg-transparent text-sm outline-none placeholder:text-gray-400"
                  />
                </div>
                {toError && <p className="text-xs text-destructive">{toError}</p>}
                {recipientChips.length > 0 && (
                  <p className="text-xs text-muted-foreground">
                    Recipients: {recipientChips.length}
                  </p>
                )}
              </div>
              <div className="sm:pt-7">
                <button
                  type="button"
                  onClick={() => setContactPickerOpen(true)}
                  className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline whitespace-nowrap"
                >
                  <Icon name="PersonSupport" className="w-4 h-4" />
                  Contacts
                </button>
              </div>
            </div>

            {/* Subject */}
            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium text-gray-700 dark:text-foreground">Subject</label>
              <Input
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Email subject line"
                maxLength={998}
              />
            </div>

            {/* Message body */}
            <div className="flex flex-col gap-1.5">
              <div className="flex flex-wrap items-center justify-between gap-2 min-h-7">
                <label className="text-sm font-medium text-gray-700 dark:text-foreground">
                  Message body
                </label>
                <div className="flex items-center gap-1">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button type="button" variant="outline" size="sm" className="h-8 text-xs">
                        {'{ }'} Add dynamic field
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {DYNAMIC_FIELDS.map((f) => (
                        <DropdownMenuItem key={f.token} onClick={() => insertVariable(f.token)}>
                          {f.label}
                          <span className="ml-2 text-xs text-muted-foreground">{f.token}</span>
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs"
                    onClick={() => setTemplatePickerOpen(true)}
                  >
                    Use template
                  </Button>
                </div>
              </div>
              <textarea
                ref={bodyRef}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="Write your email..."
                maxLength={20000}
                rows={10}
                className="w-full rounded-lg border border-gray-200 dark:border-border bg-white dark:bg-card px-3 py-2.5 text-sm min-h-[8rem] max-h-[20rem] resize-y outline-none focus:ring-2 focus:ring-primary/30"
              />
              <p className="text-xs text-muted-foreground">
                Tip: include{' '}
                <code className="px-1 py-0.5 rounded bg-gray-100 dark:bg-muted text-foreground">
                  {'{{unsubscribeUrl}}'}
                </code>{' '}
                to insert a one-click unsubscribe link automatically.
              </p>
            </div>
          </div>

          {/* Footer */}
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 border-t border-gray-200 dark:border-border sm:px-6">
            <Button type="button" variant="outline" disabled={!canSend} onClick={openSchedule}>
              <Icon name="CalendarIcon" className="w-4 h-4" />
              Schedule message
            </Button>
            <Button type="button" variant="primary" disabled={!canSend} onClick={openPreview}>
              <Icon name="MailIcon" className="w-4 h-4" />
              Preview & Send
            </Button>
          </div>
        </div>

      {/* Preview & confirm */}
      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Confirm & send</DialogTitle>
            <DialogDescription>Review this email before it goes out.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 text-sm">
            <span className="inline-flex rounded-full bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200 px-2.5 py-0.5 text-xs font-medium">
              Email
            </span>
            <div>
              <p className="text-xs text-muted-foreground">From</p>
              <p>
                {selectedInbox
                  ? `${selectedInbox.business_name || selectedInbox.name} <${selectedInbox.email}>`
                  : '—'}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted-foreground">
                To · {recipientChips.length} contact{recipientChips.length === 1 ? '' : 's'}
              </p>
              <ul className="mt-1 max-h-28 overflow-y-auto space-y-0.5">
                {recipientChips.map((chip) => (
                  <li key={chip.email} className="truncate">
                    {chipLabel(chip)}
                  </li>
                ))}
              </ul>
            </div>
            {previewSample.profile && recipientChips.length > 1 ? (
              <p className="text-xs text-muted-foreground">
                Preview shows merge fields for{' '}
                <span className="font-medium text-foreground">
                  {chipLabel(previewSample.profile)}
                </span>
                .
              </p>
            ) : null}
            <div className="rounded-lg bg-gray-50 dark:bg-muted/40 px-3 py-2">
              <p className="text-xs text-muted-foreground">Subject</p>
              <p className="mt-0.5 font-medium">{previewSample.subject || '—'}</p>
            </div>
            <div className="rounded-lg border border-gray-200 dark:border-border px-3 py-2 max-h-40 overflow-y-auto whitespace-pre-line">
              {previewSample.body || '—'}
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button type="button" variant="transparent" onClick={() => setPreviewOpen(false)} disabled={isPending}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              onClick={() => mutateSend({})}
              disabled={isPending}
            >
              {isPending ? 'Sending…' : 'Confirm send'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Schedule */}
      <Dialog open={scheduleOpen} onOpenChange={setScheduleOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Schedule email</DialogTitle>
            <DialogDescription>
              This email goes out automatically at the time you pick. You can reschedule or cancel
              it until then.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3 text-sm">
            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium text-gray-700 dark:text-foreground">
                Send at
              </label>
              <input
                type="datetime-local"
                value={scheduleAt}
                min={moment().format(DATETIME_INPUT_FORMAT)}
                onChange={(e) => {
                  setScheduleAt(e.target.value);
                  setScheduleError('');
                }}
                className="w-full rounded-lg border border-gray-200 dark:border-border bg-white dark:bg-card px-3 py-2 text-sm min-h-9 outline-none focus:ring-2 focus:ring-primary/30"
              />
              {scheduleError ? (
                <p className="text-xs text-destructive">{scheduleError}</p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {moment(scheduleAt, DATETIME_INPUT_FORMAT, true).isValid()
                    ? `Goes out ${moment(scheduleAt, DATETIME_INPUT_FORMAT).format(
                        'ddd, DD MMM YYYY [at] h:mm A',
                      )} (your time zone, UTC${moment().format('Z')}).`
                    : 'Times are in your device time zone.'}
                </p>
              )}
            </div>
            <div className="rounded-lg bg-gray-50 dark:bg-muted/40 px-3 py-2">
              <p className="text-xs text-muted-foreground">Summary</p>
              <p className="mt-0.5">
                {recipientChips.length} recipient{recipientChips.length === 1 ? '' : 's'} ·{' '}
                {subject || 'No subject'}
              </p>
            </div>
          </div>
          <DialogFooter className="gap-2">
            <Button
              type="button"
              variant="transparent"
              onClick={() => setScheduleOpen(false)}
              disabled={isPending}
            >
              Cancel
            </Button>
            <Button type="button" variant="primary" onClick={confirmSchedule} disabled={isPending}>
              {isPending ? 'Scheduling…' : 'Schedule'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Template picker */}
      <Dialog open={templatePickerOpen} onOpenChange={setTemplatePickerOpen}>
        <DialogContent className="sm:max-w-md max-h-[80vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Email templates</DialogTitle>
            <DialogDescription>Pick a template to fill subject and body.</DialogDescription>
          </DialogHeader>
          <div className="divide-y divide-gray-100 dark:divide-border rounded-lg border border-gray-200 dark:border-border">
            {!templates.length ? (
              <div className="p-4 text-sm text-muted-foreground space-y-2">
                <p>No templates yet.</p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setTemplatePickerOpen(false);
                    navigate('/admin-settings/templates/email/templates');
                  }}
                >
                  Manage templates
                </Button>
              </div>
            ) : (
              templates.map((tpl: any) => (
                <button
                  key={tpl.uuid || tpl.id}
                  type="button"
                  className="w-full text-left px-4 py-3 hover:bg-gray-50 dark:hover:bg-muted/40 transition-colors"
                  onClick={() => applyTemplate(tpl)}
                >
                  <p className="text-sm font-medium">{tpl.name}</p>
                  <p className="text-xs text-muted-foreground line-clamp-1 mt-0.5">{tpl.subject}</p>
                </button>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>

      <BroadcastRecipientPicker
        open={contactPickerOpen}
        onClose={() => setContactPickerOpen(false)}
        mode="email"
        onAdd={addProfiles}
      />
    </BroadcastPage>
  );
};

export default SendEmailPage;
