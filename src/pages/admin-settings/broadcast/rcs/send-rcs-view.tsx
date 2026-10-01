import { useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import PhoneInput from 'react-phone-input-2';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import CustomSelect from '@/components/custom/custom-select';
import { Icon } from '@/assets/icons/icon';
import { handleAlert } from '@/lib/utils';
import {
  createInboxApiRcsCampaign,
  getInboxApiRcsTemplateBrands,
  getInboxApiRcsTemplates,
  type InboxApiRcsCarouselCard,
  type InboxApiRcsRichCard,
  type InboxApiRcsTemplate,
} from '@/services/api/inbox-api';
import RcsPreview, { RcsTemplateContentPreview } from '@/pages/admin-settings/templates/rcs/preview';
import type { IRcsSuggestion } from '@/pages/admin-settings/templates/rcs/types';
import TimezoneCombobox from '@/pages/admin-settings/captain/timezone-combobox';
import BroadcastRecipientPicker, {
  type BroadcastRecipientProfile,
} from '@/components/broadcasting/broadcast-recipient-picker';

type RcsRecipientProfile = BroadcastRecipientProfile & { phone: string };
import { zonedTimeToUtcIso } from './schedule-utils';
import BroadcastPage from '../shared/broadcast-page';

const REPEAT_OPTIONS = [
  { label: "Doesn't repeat", value: '' },
  { label: 'Daily', value: 'daily' },
  { label: 'Weekly', value: 'weekly' },
  { label: 'Monthly', value: 'monthly' },
];

// Copies a picked RcsTemplate's `content` into the field names
// Broadcasting::Rcs::ContentBuilder (mcm-repos/inbox-api) expects on the
// campaign itself — mirrors the reference app's own BroadcastComposer.vue
// #buildCampaignRequest for `isRcs`, adapted to this app's template
// content shape (card_width/image_height rather than a single rich_card
// blob carrying its own orientation/alignment).
const templateToCampaignFields = (template: InboxApiRcsTemplate) => {
  const content = template.content || {};
  if (template.template_type === 'rich_card') {
    const rich_card: InboxApiRcsRichCard = {
      title: content.title,
      description: content.description,
      media_url: content.media_url || undefined,
      media_height: content.image_height,
      orientation: 'VERTICAL',
      alignment: 'LEFT',
      suggestions: (content.suggestions || []) as IRcsSuggestion[],
    };
    return { message_kind: 'rich_card' as const, body_text: content.title || template.name, rich_card };
  }
  if (template.template_type === 'carousel') {
    const carousel_cards: InboxApiRcsCarouselCard[] = (content.cards || []).map((card) => ({
      title: card.title,
      description: card.description,
      media_url: card.media_url || undefined,
      media_height: content.image_height,
      suggestions: (card.suggestions || []) as IRcsSuggestion[],
    }));
    return {
      message_kind: 'carousel' as const,
      body_text: `${carousel_cards.length} card carousel`,
      rich_card: { cardWidth: content.card_width } as InboxApiRcsRichCard,
      carousel_cards,
    };
  }
  return { message_kind: 'text' as const, body_text: content.message || '', suggestions: (content.suggestions || []) as IRcsSuggestion[] };
};

const templateSummary = (template: InboxApiRcsTemplate) => {
  const content = template.content || {};
  if (template.template_type === 'text') return content.message || '';
  if (template.template_type === 'rich_card') return content.title || template.name;
  return `${content.cards?.length || 0} card carousel — ${template.name}`;
};

interface IProps {
  onOpenBrands: () => void;
}

const blankProfile = (phone: string): RcsRecipientProfile => ({ phone, first_name: '', last_name: '', company_name: '', email: '' });

const SendRcsView = ({ onOpenBrands }: IProps) => {
  const [brandId, setBrandId] = useState<string>('');
  const [selectedTemplate, setSelectedTemplate] = useState<InboxApiRcsTemplate | null>(null);
  const [showTemplatePicker, setShowTemplatePicker] = useState(false);
  const [showContactsModal, setShowContactsModal] = useState(false);
  const [showSendConfirm, setShowSendConfirm] = useState(false);
  const [phoneDraft, setPhoneDraft] = useState('');
  const [dialCode, setDialCode] = useState('91');
  const [recipientChips, setRecipientChips] = useState<RcsRecipientProfile[]>([]);
  const [isScheduling, setIsScheduling] = useState(false);
  const [scheduledDate, setScheduledDate] = useState('');
  const [scheduledTime, setScheduledTime] = useState('');
  const [scheduledTimezone, setScheduledTimezone] = useState(() => Intl.DateTimeFormat().resolvedOptions().timeZone);
  const [repeatPattern, setRepeatPattern] = useState('');
  const hasScheduleFields = Boolean(scheduledDate) && Boolean(scheduledTime);

  const { data: brandsData } = useQuery({ queryKey: ['getRcsTemplateBrands'], queryFn: () => getInboxApiRcsTemplateBrands() });
  // Only a brand this build can actually send through (Channel::RcsInfobip
  // #configured? — has a sender_name/API key set) AND one that's actually
  // usable: either fully launched (status 'approved') or still in
  // Infobip's own READY_FOR_TESTING state, which Infobip already allows
  // sending through (to registered test numbers) ahead of full launch.
  // A Super Admin rejection always wins over that, even if Infobip's own
  // state still says READY_FOR_TESTING.
  const brands = (brandsData?.data?.data || []).filter(
    (b) => b.configured && b.status !== 'rejected' && (b.status === 'approved' || b.infobip_sender_status === 'READY_FOR_TESTING'),
  );
  const brandOptions = brands.map((b) => ({ label: b.name, value: String(b.inbox_id) }));
  const selectedBrand = brands.find((b) => String(b.inbox_id) === brandId);

  const { data: templatesData } = useQuery({
    queryKey: ['getRcsTemplatesForCompose', brandId],
    queryFn: () => getInboxApiRcsTemplates({ channel_rcs_infobip_id: selectedBrand?.channel_rcs_infobip_id }),
    enabled: Boolean(brandId),
  });
  const templates: InboxApiRcsTemplate[] = templatesData?.data?.data || [];

  const preview = useMemo(() => {
    if (!selectedTemplate) return null;
    const content = selectedTemplate.content || {};
    if (selectedTemplate.template_type === 'text') return { templateType: 'text' as const, message: content.message, suggestions: content.suggestions };
    if (selectedTemplate.template_type === 'rich_card') {
      return {
        templateType: 'rich_card' as const,
        mediaUrl: content.media_url || undefined,
        mediaType: content.media_type || undefined,
        title: content.title,
        description: content.description,
        suggestions: content.suggestions,
        cardWidth: content.card_width,
        imageHeight: content.image_height,
      };
    }
    return {
      templateType: 'carousel' as const,
      cards: (content.cards || []).map((card) => ({ ...card, media_url: card.media_url || undefined, media_type: card.media_type || undefined })),
      cardWidth: content.card_width,
      imageHeight: content.image_height,
    };
  }, [selectedTemplate]);

  // A number the user typed but never pressed Enter/comma on still counts —
  // requiring that extra keystroke before Send/Preview would enable itself
  // was confusing (every required field looked filled in, yet nothing
  // happened). Deduped against already-added chips so re-typing one already
  // committed doesn't double-count.
  // Reset-to-dial-code (not '') after adding a chip leaves just the
  // country prefix sitting in the box (see addPhoneChip below) so the
  // next number doesn't need it retyped -- that bare prefix must not
  // itself count as a draft recipient.
  const rawDraft = phoneDraft.replace(/[^\d+]/g, '');
  const draftPhone = rawDraft && rawDraft !== dialCode ? rawDraft : '';
  const allRecipients =
    draftPhone && !recipientChips.some((r) => r.phone === draftPhone) ? [...recipientChips, blankProfile(draftPhone)] : recipientChips;
  const recipientCount = allRecipients.length;
  const hasRecipients = allRecipients.length > 0;
  const canSend = Boolean(brandId) && Boolean(selectedTemplate) && hasRecipients;

  const addPhoneChip = () => {
    const value = phoneDraft.replace(/[^\d+]/g, '');
    if (!value || value === dialCode || recipientChips.some((r) => r.phone === value)) return;
    setRecipientChips((prev) => [...prev, blankProfile(value)]);
    // Leave the dial code prefix in place (e.g. "91") instead of clearing
    // to '' -- the flag/country selection was already being preserved,
    // but the typed prefix wasn't, so every subsequent number needed it
    // retyped.
    setPhoneDraft(dialCode);
  };

  const resetForm = () => {
    setSelectedTemplate(null);
    setRecipientChips([]);
    setPhoneDraft('');
    setIsScheduling(false);
    setScheduledDate('');
    setScheduledTime('');
    setScheduledTimezone(Intl.DateTimeFormat().resolvedOptions().timeZone);
    setRepeatPattern('');
  };

  const { mutate: submit, isPending: isSending } = useMutation({
    mutationFn: () => {
      if (!selectedTemplate) throw new Error('Select a template first');
      const fields = templateToCampaignFields(selectedTemplate);
      return createInboxApiRcsCampaign({
        name: 'RCS broadcast',
        inbox_id: brandId,
        contact_group_id: null,
        recipients_raw: allRecipients.length ? JSON.stringify(allRecipients) : null,
        scheduled_at: isScheduling && hasScheduleFields ? zonedTimeToUtcIso(scheduledDate, scheduledTime, scheduledTimezone) : null,
        repeat_pattern: isScheduling && repeatPattern ? repeatPattern : null,
        repeat_timezone: isScheduling && repeatPattern ? scheduledTimezone : null,
        ...fields,
      });
    },
    onSuccess: () => {
      handleAlert({ text: isScheduling ? 'Broadcast scheduled' : 'Broadcast is sending', type: 'success' });
      setShowSendConfirm(false);
      resetForm();
    },
    onError: (error: any) => handleAlert({ text: error?.response?.data?.error?.message || 'Failed to create broadcast', type: 'error' }),
  });

  return (
    <BroadcastPage title="Send RCS" description="Compose and send a rich RCS broadcast to your contacts.">
      <div className="panel-card p-5 sm:p-6 flex flex-col gap-6">
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between">
          <Label>From</Label>
          <button type="button" className="text-sm font-medium text-primary flex items-center gap-1" onClick={onOpenBrands}>
            <Icon name="MessageStrokIcon" className="w-3.5 h-3.5" /> Register Brand
          </button>
        </div>
        <CustomSelect
          options={brandOptions}
          value={brandOptions.find((o) => o.value === brandId) || null}
          placeholder={brandOptions.length ? 'Select registered brand' : 'No approved RCS brand yet'}
          handleChange={(option: any) => {
            setBrandId(option?.value || '');
            setSelectedTemplate(null);
          }}
        />
        {!brandOptions.length && (
          <p className="text-xs text-amber-600">
            No RCS brand is both configured and approved yet. Set a Sender ID and Infobip API key on an RCS inbox's Settings
            tab, then wait for Super Admin approval under Register Brand.
          </p>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between">
          <Label>To</Label>
          <button type="button" className="text-sm font-medium text-primary flex items-center gap-1" onClick={() => setShowContactsModal(true)}>
            <Icon name="ContactIcon" className="w-3.5 h-3.5" /> Contacts
          </button>
        </div>
        <PhoneInput
          country="in"
          value={phoneDraft}
          onChange={(value: string, country: any) => {
            setPhoneDraft(value);
            if (country?.dialCode) setDialCode(country.dialCode);
          }}
          inputProps={{
            onKeyDown: (e: React.KeyboardEvent) => {
              if (e.key === 'Enter' || e.key === ',') {
                e.preventDefault();
                addPhoneChip();
              }
            },
            placeholder: 'Start typing a number, then press Enter to add',
          }}
          containerClass="w-full"
        />
        {recipientChips.length > 0 && (
          <div className="flex flex-wrap gap-2 mt-1">
            {recipientChips.map((r, i) => (
              <span key={r.phone} className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-full bg-gray-100 dark:bg-muted text-xs font-medium">
                {[r.first_name, r.last_name].filter(Boolean).join(' ') || r.phone}
                <button type="button" className="hover:opacity-70" onClick={() => setRecipientChips((prev) => prev.filter((_, idx) => idx !== i))}>
                  <Icon name="CloseIcon" className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between">
          <Label>Message</Label>
          <button
            type="button"
            className="text-sm font-medium text-primary flex items-center gap-1 disabled:opacity-40"
            disabled={!brandId}
            onClick={() => setShowTemplatePicker(true)}
          >
            <Icon name="EditStrokIcon" className="w-3.5 h-3.5" /> Insert template
          </button>
        </div>
        {selectedTemplate ? (
          <RcsTemplateContentPreview
            templateType={selectedTemplate.template_type}
            content={selectedTemplate.content || {}}
            fallbackName={selectedTemplate.name}
          />
        ) : (
          <div className="min-h-[160px] rounded-lg border border-gray-200 dark:border-border bg-white dark:bg-card px-3 py-2.5">
            <p className="text-sm text-gray-400">
              {brandId ? 'Select an RCS template to populate the message.' : 'Select a registered brand first, then insert a template.'}
            </p>
          </div>
        )}
      </div>

      {isScheduling ? (
        <div className="flex flex-col gap-3 pt-2 border-t border-gray-100 dark:border-border">
          <div className="rounded-xl border border-gray-200 dark:border-border bg-gray-50 dark:bg-muted/30 p-4 flex flex-col gap-3">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <Input type="date" label="First send date" value={scheduledDate} onChange={(e) => setScheduledDate(e.target.value)} />
              <Input type="time" label="Time" value={scheduledTime} onChange={(e) => setScheduledTime(e.target.value)} />
              <div className="flex flex-col gap-1.5">
                <Label>Timezone</Label>
                <TimezoneCombobox value={scheduledTimezone} onChange={setScheduledTimezone} className="w-full" />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label>Repeat</Label>
                <CustomSelect
                  options={REPEAT_OPTIONS}
                  value={REPEAT_OPTIONS.find((o) => o.value === repeatPattern)}
                  handleChange={(option: any) => setRepeatPattern(option?.value || '')}
                />
              </div>
            </div>
            <p className="text-xs text-gray-500 dark:text-muted-foreground">
              Scheduled times automatically account for daylight saving time (DST) changes in the selected timezone.
            </p>
          </div>
          <div className="flex items-center justify-between">
            <button
              type="button"
              className="text-sm font-medium text-gray-500 dark:text-muted-foreground hover:text-gray-700 dark:hover:text-foreground"
              onClick={() => setIsScheduling(false)}
            >
              Cancel schedule
            </button>
            <Button type="button" variant={'primary'} disabled={!canSend || !hasScheduleFields} onClick={() => setShowSendConfirm(true)}>
              <Icon name="CalendarIcon" className="w-4 h-4" /> Schedule
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between pt-2 border-t border-gray-100 dark:border-border">
          <Button type="button" variant="outline" onClick={() => setIsScheduling(true)}>
            <Icon name="CalendarIcon" className="w-4 h-4" /> Schedule message
          </Button>
          <Button type="button" variant={'primary'} disabled={!canSend} onClick={() => setShowSendConfirm(true)}>
            <Icon name="Send" className="w-4 h-4" /> Preview &amp; Send
          </Button>
        </div>
      )}

      {showTemplatePicker && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setShowTemplatePicker(false)}>
          <div
            className="bg-white dark:bg-card rounded-xl max-w-md w-full max-h-[70vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-border shrink-0">
              <p className="font-semibold text-gray-900 dark:text-foreground">Insert RCS template</p>
              <button
                type="button"
                onClick={() => setShowTemplatePicker(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-gray-100 dark:hover:bg-muted text-gray-500"
              >
                <Icon name="CloseIcon" className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">
              {templates.length === 0 && (
                <div className="p-8 text-center text-sm text-gray-500 dark:text-muted-foreground">
                  No templates for this brand yet. Create one under Broadcasting &gt; RCS.
                </div>
              )}
              {templates.map((template) => (
                <button
                  key={template.id}
                  type="button"
                  onClick={() => {
                    setSelectedTemplate(template);
                    setShowTemplatePicker(false);
                  }}
                  className="w-full text-left px-5 py-3 border-b border-gray-100 dark:border-border last:border-b-0 hover:bg-gray-50 dark:hover:bg-muted/40"
                >
                  <div className="flex items-center gap-2">
                    <p className="text-sm font-medium text-gray-900 dark:text-foreground flex-1 truncate">{template.name}</p>
                    <span className="text-xs px-1.5 py-0.5 rounded bg-gray-100 dark:bg-muted text-gray-500 capitalize shrink-0">
                      {template.template_type.replace('_', ' ')}
                    </span>
                  </div>
                  <p className="text-xs text-gray-500 truncate mt-0.5">{templateSummary(template)}</p>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      <BroadcastRecipientPicker
        open={showContactsModal}
        onClose={() => setShowContactsModal(false)}
        mode="phone"
        onAdd={(profiles) => {
          setRecipientChips((prev) => {
            const byPhone = new Map(prev.map((p) => [p.phone, p]));
            profiles.forEach((p) => {
              const phone = (p.phone || '').trim();
              if (!phone) return;
              const next: RcsRecipientProfile = {
                phone,
                first_name: p.first_name,
                last_name: p.last_name,
                company_name: p.company_name,
                email: p.email,
              };
              const existing = byPhone.get(phone);
              byPhone.set(
                phone,
                existing
                  ? {
                      ...existing,
                      ...next,
                      first_name: next.first_name || existing.first_name,
                      last_name: next.last_name || existing.last_name,
                      company_name: next.company_name || existing.company_name,
                      email: next.email || existing.email,
                    }
                  : next,
              );
            });
            return Array.from(byPhone.values());
          });
        }}
      />
      </div>

      {showSendConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setShowSendConfirm(false)}>
          <div
            className="bg-white dark:bg-card rounded-xl max-w-md w-full max-h-[85vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-gray-100 dark:border-border shrink-0">
              <p className="font-semibold text-gray-900 dark:text-foreground">{isScheduling ? 'Confirm & Schedule' : 'Preview & Send'}</p>
              <button
                type="button"
                onClick={() => setShowSendConfirm(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-gray-100 dark:hover:bg-muted text-gray-500"
              >
                <Icon name="CloseIcon" className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 flex flex-col items-center gap-3">
              {preview && <RcsPreview brandName={selectedBrand?.name} {...preview} />}
              <p className="text-sm text-gray-500 dark:text-muted-foreground text-center">
                Sending to <span className="font-semibold text-gray-900 dark:text-foreground">{recipientCount || 'the recipients you picked'}</span>
                {isScheduling && hasScheduleFields && (
                  <>
                    {' '}
                    on{' '}
                    <span className="font-semibold text-gray-900 dark:text-foreground">
                      {new Date(`${scheduledDate}T${scheduledTime}`).toLocaleString()} ({scheduledTimezone})
                    </span>
                  </>
                )}
              </p>
            </div>
            <div className="flex justify-end gap-2 px-5 py-3.5 border-t border-gray-100 dark:border-border shrink-0">
              <Button type="button" variant={'transparent'} onClick={() => setShowSendConfirm(false)}>
                Back
              </Button>
              <Button type="button" variant={'primary'} disabled={isSending || (isScheduling && !hasScheduleFields)} onClick={() => submit()}>
                {isSending ? 'Sending...' : isScheduling ? 'Schedule broadcast' : 'Send now'}
              </Button>
            </div>
          </div>
        </div>
      )}
    </BroadcastPage>
  );
};

export default SendRcsView;
