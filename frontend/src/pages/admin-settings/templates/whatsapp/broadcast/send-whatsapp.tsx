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
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import countryList from '@/lib/countries.json';
import { handleAlert } from '@/lib/utils';
import {
  createWhatsappCampaignApi,
  listWhatsappBroadcastChannels,
  listWhatsappBroadcastTemplates,
  sendWhatsappCampaignApi,
  type WhatsappBroadcastTemplate,
} from '@/services/api/whatsapp-broadcast-api';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import BroadcastRecipientPicker from '@/components/broadcasting/broadcast-recipient-picker';
import BroadcastPage from '@/pages/admin-settings/broadcast/shared/broadcast-page';
import SharedSchedulePanel, { SCHEDULE_TIMEZONES, defaultScheduleDateTime } from '@/pages/admin-settings/broadcast/shared/schedule-panel';

/* "Send WhatsApp" — the Floatchat-style compose, served by inbox-api's
 * Ruby campaign engine: From (a Channel::Whatsapp row), a country dial-code
 * picker + To (numbers + contact picker), Message populated from a
 * Meta-approved template, optional schedule, Preview & Send.
 *
 * Country picker: ported from the reference app's BroadcastComposer.vue
 * (getActiveCountryCode/getActiveDialCode + countries constant) — a number
 * typed without a leading "+" is resolved against the picked country's
 * dial code, the same "pick once, applies to every bare number" behaviour,
 * using this app's own src/lib/countries.json (name/isoCode/flag/phonecode)
 * instead of the source's separate countries.js + timezone-phone-codes
 * packages. The backend has no per-recipient country column (the source's
 * bc_whatsapp_recipients.number is a single string, same as this app's
 * whatsapp_campaign_recipients.number) — the dial code only ever normalises
 * what gets typed into that one column, it isn't stored separately.
 */


const getBrowserCountryIso = (): string => {
  try {
    const region = new Intl.Locale(navigator.language).maximize().region;
    return region || 'US';
  } catch {
    return 'US';
  }
};

const dialCodeOf = (iso: string): string => {
  const match = countryList.find((c: any) => c.isoCode === iso);
  return match ? `+${match.phonecode}` : '+1';
};

/* Bare digits get the active dial code prefixed; anything already starting
 * with "+" (or "00") is left as the international number it already is —
 * same split the source's normalizePhoneToken makes. */
const resolveNumber = (raw: string, dialCode: string): string => {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('+')) return trimmed;
  if (trimmed.startsWith('00')) return `+${trimmed.slice(2)}`;
  return `${dialCode}${trimmed.replace(/^0+/, '')}`;
};

const countValidNumbers = (raw: string, dialCode: string): number => {
  const seen = new Set<string>();
  for (const part of raw.split(/[\n,;]+/)) {
    if (!part.trim()) continue;
    const resolved = resolveNumber(part, dialCode);
    const digits = resolved.replace(/[^\d]/g, '');
    if (digits.length >= 7 && digits.length <= 15) seen.add(digits);
  }
  return seen.size;
};

/* Numbers actually sent to the backend, with the dial code applied to bare
 * entries — the contact picker already hands over full E.164 numbers, so
 * only manually typed lines need resolving. */
const buildManualNumbers = (raw: string, dialCode: string): string =>
  raw
    .split(/[\n,;]+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => resolveNumber(part, dialCode))
    .join('\n');

const templateBodyText = (components: any): string => {
  const list: any[] = Array.isArray(components) ? components : [];
  return list
    .filter((c) => ['HEADER', 'BODY', 'FOOTER'].includes(String(c?.type).toUpperCase()))
    .map((c) => c?.text)
    .filter(Boolean)
    .join('\n\n');
};

const SendWhatsapp = ({ onSent }: { onSent: () => void }) => {
  const [form, setForm] = useState({
    channel_key: '', // meta:ID or twilio:ID
    template_id: '',
    manual_numbers: '',
    scheduled_at: '',
  });
  const [numberChips, setNumberChips] = useState<string[]>([]);
  const [phoneInput, setPhoneInput] = useState('');
  const [showSchedule, setShowSchedule] = useState(false);
  const [scheduleDate, setScheduleDate] = useState('');
  const [scheduleTime, setScheduleTime] = useState('');
  const [scheduleTimezone, setScheduleTimezone] = useState(SCHEDULE_TIMEZONES[0].value);
  const [scheduleRepeat, setScheduleRepeat] = useState('none');
  const [showPreview, setShowPreview] = useState(false);
  const [showContacts, setShowContacts] = useState(false);
  const [activeCountryIso, setActiveCountryIso] = useState(getBrowserCountryIso());
  const [showCountryDropdown, setShowCountryDropdown] = useState(false);
  const [countrySearch, setCountrySearch] = useState('');
  const navigate = useNavigate();
  const queryClient: any = useQueryClient();

  const activeDialCode = dialCodeOf(activeCountryIso);
  const activeCountry = countryList.find((c: any) => c.isoCode === activeCountryIso);
  const filteredCountries = countrySearch
    ? countryList.filter(
        (c: any) =>
          c.name.toLowerCase().includes(countrySearch.toLowerCase()) ||
          c.phonecode.includes(countrySearch),
      )
    : countryList;

  const { data: channelsData } = useQuery({
    queryKey: ['whatsappBroadcastChannels'],
    queryFn: listWhatsappBroadcastChannels,
  });
  const channels = channelsData?.data?.data || [];

  const selectedChannel = channels.find((c) => {
    const key =
      c.provider === 'twilio'
        ? `twilio:${c.channel_twilio_sms_id || c.id}`
        : `meta:${c.channel_whatsapp_id || c.id}`;
    return key === form.channel_key;
  });
  const selectedProvider = (selectedChannel?.provider === 'twilio' ? 'twilio' : 'meta') as
    | 'meta'
    | 'twilio';

  const { data: templatesData } = useQuery({
    queryKey: ['whatsappBroadcastTemplates', form.channel_key],
    queryFn: () => {
      if (!selectedChannel) return Promise.resolve({ data: { data: [] } } as any);
      if (selectedProvider === 'twilio') {
        return listWhatsappBroadcastTemplates({
          provider: 'twilio',
          channel_twilio_sms_id: Number(selectedChannel.channel_twilio_sms_id || selectedChannel.id),
        });
      }
      return listWhatsappBroadcastTemplates({
        provider: 'meta',
        channel_whatsapp_id: Number(selectedChannel.channel_whatsapp_id || selectedChannel.id),
      });
    },
    enabled: Boolean(form.channel_key && selectedChannel),
  });
  const approvedTemplates: WhatsappBroadcastTemplate[] = templatesData?.data?.data ?? [];
  const selectedTemplate = approvedTemplates.find((t) => String(t.id) === form.template_id);
  const messagePreview = selectedTemplate ? templateBodyText(selectedTemplate.components) : '';

  const chipsAsRaw = numberChips.join('\n');

  const commitPhoneInput = () => {
    const val = phoneInput.trim();
    if (!val) return;
    setNumberChips((prev) => [...prev, val]);
    setPhoneInput('');
    setForm((prev) => ({ ...prev, manual_numbers: [...numberChips, val].join('\n') }));
  };

  const removeChip = (idx: number) => {
    const next = numberChips.filter((_, i) => i !== idx);
    setNumberChips(next);
    setForm((prev) => ({ ...prev, manual_numbers: next.join('\n') }));
  };

  const validCount = useMemo(
    () => countValidNumbers(chipsAsRaw, activeDialCode),
    [chipsAsRaw, activeDialCode],
  );

  const { mutate: mutateSend, isPending } = useMutation({
    mutationFn: async () => {
      const manualNumbers = buildManualNumbers(form.manual_numbers, activeDialCode);
      const scheduledIso =
        showSchedule && scheduleDate && scheduleTime
          ? new Date(`${scheduleDate}T${scheduleTime}:00`).toISOString()
          : null;
      const scheduleAttrs = scheduledIso ? { scheduled_at: scheduledIso } : {};

      const created =
        selectedProvider === 'twilio'
          ? await createWhatsappCampaignApi({
              name: `${selectedTemplate?.name || 'whatsapp'} — ${new Date().toLocaleString()}`,
              kind: 'template',
              channel_twilio_sms_id: Number(
                selectedChannel?.channel_twilio_sms_id || selectedChannel?.id,
              ),
              twilio_whatsapp_template_id: Number(form.template_id),
              manual_numbers: manualNumbers,
              ...scheduleAttrs,
            })
          : await createWhatsappCampaignApi({
              name: `${selectedTemplate?.name || 'whatsapp'} — ${new Date().toLocaleString()}`,
              kind: 'template',
              channel_whatsapp_id: Number(
                selectedChannel?.channel_whatsapp_id || selectedChannel?.id,
              ),
              whatsapp_message_template_id: Number(form.template_id),
              manual_numbers: manualNumbers,
              ...scheduleAttrs,
            });

      const id = created?.data?.data?.id;
      if (id) await sendWhatsappCampaignApi(id);
      return created;
    },
    onSuccess: () => {
      const wasScheduled = showSchedule && Boolean(scheduleDate && scheduleTime);
      handleAlert({
        text: wasScheduled ? 'Broadcast scheduled successfully.' : 'Broadcast is sending',
        type: 'success',
      });
      queryClient.invalidateQueries({ queryKey: ['whatsappCampaigns'] });
      setShowPreview(false);
      setShowSchedule(false);
      setScheduleDate('');
      setScheduleTime('');
      setScheduleRepeat('none');
      setNumberChips([]);
      setPhoneInput('');
      setForm({
        channel_key: form.channel_key,
        template_id: '',
        manual_numbers: '',
        scheduled_at: '',
      });
      if (wasScheduled) {
        navigate('/admin-settings/templates/whatsapp/scheduled');
      } else {
        onSent();
      }
    },
    onError: (error: any) => {
      setShowPreview(false);
      handleAlert({
        text:
          error?.message ||
          error?.response?.data?.error?.message ||
          'Failed to send broadcast',
        type: 'error',
      });
    },
  });

  const canSend = Boolean(form.channel_key && form.template_id && validCount > 0);

  return (
    <BroadcastPage title="Send WhatsApp" description="Compose and send a WhatsApp broadcast to your contacts.">
      <div className="panel-card p-5 flex flex-col gap-5">
        {/* From */}
        <div className="flex flex-col gap-1.5">
          <label className="text-sm font-medium text-gray-900 dark:text-foreground">From</label>
          <div className="flex items-center gap-3">
            {channels.length ? (
              <select
                className="flex-1 min-h-10 rounded-lg border border-gray-200 dark:border-border bg-white dark:bg-card px-3 text-sm"
                value={form.channel_key}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, channel_key: e.target.value, template_id: '' }))
                }
              >
                <option value="">Select a WhatsApp number</option>
                {channels.map((c) => {
                  const key =
                    c.provider === 'twilio'
                      ? `twilio:${c.channel_twilio_sms_id || c.id}`
                      : `meta:${c.channel_whatsapp_id || c.id}`;
                  const label = c.display_phone_number || c.phone_number;
                  const providerLabel = c.provider === 'twilio' ? 'Twilio' : 'Meta';
                  return (
                    <option key={key} value={key}>
                      {label} ({providerLabel})
                    </option>
                  );
                })}
              </select>
            ) : (
              <div className="flex-1 min-h-10 rounded-lg border border-gray-200 dark:border-border bg-gray-50 dark:bg-muted/40 px-3 flex items-center gap-2 text-sm text-gray-500 dark:text-muted-foreground">
                <Icon name="InfoIcon" className="w-4 h-4" />
                No WhatsApp numbers registered.
              </div>
            )}
            <button
              type="button"
              className="text-primary text-sm font-medium flex items-center gap-1.5 whitespace-nowrap"
              onClick={() => navigate('/channels/inboxes/new/whatsapp/infobip')}
            >
              <Icon name="Plus" className="w-4 h-4" />
              Register a number
            </button>
          </div>
        </div>

        {/* To */}
        <div className="flex flex-col gap-1.5">
          <label className="text-xs font-medium text-gray-600 dark:text-muted-foreground">To</label>
          <div className="flex flex-col gap-3 lg:flex-row lg:items-start">
            <div className="flex min-w-0 flex-1 flex-col gap-2">
              <div className="flex items-start gap-2">
                {/* Country dial-code picker */}
                <Popover open={showCountryDropdown} onOpenChange={setShowCountryDropdown}>
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      className="flex h-11 shrink-0 items-center gap-1 rounded-lg border border-gray-200 px-2.5 text-sm text-gray-900 hover:bg-gray-50 dark:border-border dark:text-foreground dark:hover:bg-muted"
                    >
                      <span>{activeCountry?.flag}</span>
                      <span className="tabular-nums">{activeDialCode}</span>
                      <Icon name="ChevronIcon" className="h-4 w-4" />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent align="start" className="w-64 p-0">
                    <input
                      autoFocus
                      value={countrySearch}
                      onChange={(e) => setCountrySearch(e.target.value)}
                      placeholder="Search country"
                      className="w-full border-b border-gray-200 bg-transparent px-3 py-2 text-sm outline-none dark:border-border"
                    />
                    <div className="max-h-56 overflow-y-auto">
                      {filteredCountries.map((c: any) => (
                        <button
                          key={c.isoCode}
                          type="button"
                          onClick={() => {
                            setActiveCountryIso(c.isoCode);
                            setShowCountryDropdown(false);
                            setCountrySearch('');
                          }}
                          className={`flex w-full items-center gap-2 px-3 py-2 text-left text-sm hover:bg-gray-100 dark:hover:bg-muted ${
                            c.isoCode === activeCountryIso ? 'bg-gray-100 dark:bg-muted' : ''
                          }`}
                        >
                          <span>{c.flag}</span>
                          <span className="flex-1 truncate">{c.name}</span>
                          <span className="shrink-0 text-xs tabular-nums text-gray-500">+{c.phonecode}</span>
                        </button>
                      ))}
                      {!filteredCountries.length && (
                        <p className="px-3 py-6 text-center text-sm text-gray-500">No country matches that.</p>
                      )}
                    </div>
                  </PopoverContent>
                </Popover>

                {/* Number input */}
                <div className="relative min-w-0 flex-1">
                  <Icon
                    name="SearchLine"
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400"
                  />
                  <input
                    type="tel"
                    value={phoneInput}
                    onChange={(e) => setPhoneInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ',' || e.key === ';') {
                        e.preventDefault();
                        commitPhoneInput();
                      } else if (e.key === 'Backspace' && !phoneInput && numberChips.length) {
                        removeChip(numberChips.length - 1);
                      }
                    }}
                    placeholder="Search contacts and lists, or type a number"
                    className="h-11 w-full rounded-lg border border-gray-200 bg-white pl-10 pr-3 text-sm outline-none transition-colors focus:border-primary dark:border-border dark:bg-card"
                  />
                </div>
              </div>

              {/* Chips */}
              {numberChips.length > 0 && (
                <div className="flex flex-col gap-2">
                  <span className="text-xs font-medium text-gray-600 dark:text-muted-foreground">
                    Recipients:{' '}
                    <strong className="text-gray-900 dark:text-foreground">
                      {validCount.toLocaleString()}
                    </strong>
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {numberChips.map((chip, idx) => (
                      <span
                        key={idx}
                        className="inline-flex items-center gap-2 rounded-full border border-gray-200 bg-gray-100 py-1 pl-3 pr-2 text-xs dark:border-border dark:bg-muted"
                      >
                        <span className="max-w-36 truncate">{chip}</span>
                        <button
                          type="button"
                          onClick={() => removeChip(idx)}
                          className="grid size-5 shrink-0 place-items-center rounded-full hover:bg-gray-200 dark:hover:bg-border"
                        >
                          <Icon name="XIcon" className="h-3 w-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              <p className="text-xs text-gray-500 dark:text-muted-foreground">
                {validCount} valid number{validCount === 1 ? '' : 's'} (duplicates removed). Max 5,000.
              </p>
            </div>

            <div className="flex w-full shrink-0 flex-col gap-1.5 lg:w-40">
              <button
                type="button"
                onClick={() => setShowContacts(true)}
                className="flex h-10 w-full items-center gap-2.5 rounded-lg border border-gray-200 px-3 text-sm font-medium transition-colors hover:bg-gray-50 dark:border-border dark:hover:bg-muted"
              >
                <Icon name="ContactIcon" className="h-4 w-4 text-primary" />
                <span>Contacts</span>
              </button>
            </div>
          </div>
        </div>

        {/* Message */}
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <label className="text-sm font-medium text-gray-900 dark:text-foreground">Message</label>
            <select
              className="text-primary text-sm font-medium bg-transparent cursor-pointer pr-1 max-w-56"
              value={form.template_id}
              onChange={(e) => setForm((prev) => ({ ...prev, template_id: e.target.value }))}
            >
              <option value="">Insert template…</option>
              {approvedTemplates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.language})
                </option>
              ))}
            </select>
          </div>
          <textarea
            readOnly
            className="w-full min-h-36 rounded-lg border border-gray-200 dark:border-border bg-gray-50 dark:bg-muted/40 px-3 py-2 text-sm text-gray-700 dark:text-foreground"
            placeholder="Select an approved WhatsApp template to populate the message."
            value={messagePreview}
          />
          <p className="text-xs text-gray-500 dark:text-muted-foreground flex items-center gap-1.5">
            <Icon name="LockFilled" className="w-3.5 h-3.5" />
            WhatsApp messages must use an approved template.
            {form.channel_key && !approvedTemplates.length && (
              <span className="text-amber-600">
                No approved templates on this number yet.
              </span>
            )}
          </p>
        </div>

        {/* Schedule panel */}
        {showSchedule && (
          <SharedSchedulePanel
            date={scheduleDate}
            onDateChange={setScheduleDate}
            time={scheduleTime}
            onTimeChange={setScheduleTime}
            timezone={scheduleTimezone}
            onTimezoneChange={setScheduleTimezone}
            repeat={scheduleRepeat}
            onRepeatChange={setScheduleRepeat}
            note="Please note that SMSLocal automatically considers daylight saving time (DST) changes."
          />
        )}

        {/* Footer actions */}
        <div className="flex items-center justify-between pt-2 border-t border-gray-100 dark:border-border">
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              if (!showSchedule) {
                const d = defaultScheduleDateTime();
                setScheduleDate(d.date);
                setScheduleTime(d.time);
              } else {
                setScheduleDate('');
                setScheduleTime('');
                setScheduleRepeat('none');
              }
              setShowSchedule((s) => !s);
            }}
          >
            <Icon name="CalendarIcon" className="w-4 h-4" />
            {showSchedule ? 'Cancel schedule' : 'Schedule message'}
          </Button>
          <Button
            type="button"
            variant="primary"
            disabled={!canSend || isPending}
            onClick={() => setShowPreview(true)}
          >
            <Icon name="Send" className="w-4 h-4" />
            Preview &amp; Send
          </Button>
        </div>
      </div>

      <BroadcastRecipientPicker
        open={showContacts}
        onClose={() => setShowContacts(false)}
        mode="phone"
        onAdd={(profiles) => {
          const phones = profiles.map((p) => (p.phone || '').trim()).filter(Boolean);
          if (!phones.length) return;
          setNumberChips((prev) => {
            const next = [...prev, ...phones];
            setForm((f) => ({ ...f, manual_numbers: next.join('\n') }));
            return next;
          });
        }}
      />

      {/* Preview & confirm */}
      <Dialog open={showPreview} onOpenChange={(open) => !open && setShowPreview(false)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Preview broadcast</DialogTitle>
            <DialogDescription>
              {form.scheduled_at
                ? `Scheduled for ${new Date(form.scheduled_at).toLocaleString()}`
                : 'Will send immediately'}{' '}
              to {validCount} recipient{validCount === 1 ? '' : 's'}.
            </DialogDescription>
          </DialogHeader>
          <div className="rounded-lg bg-[#e7ffdb] dark:bg-emerald-950/40 px-4 py-3 text-sm text-gray-800 dark:text-foreground whitespace-pre-wrap">
            {messagePreview || '—'}
          </div>
          <DialogFooter className="flex-row justify-end">
            <Button type="button" variant="transparent" onClick={() => setShowPreview(false)}>
              Back
            </Button>
            <Button type="button" variant="primary" disabled={isPending} onClick={() => mutateSend()}>
              {isPending ? 'Sending…' : form.scheduled_at ? 'Schedule' : 'Send'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </BroadcastPage>
  );
};

export default SendWhatsapp;
