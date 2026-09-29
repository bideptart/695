import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import type { AddInboxDraft, ChannelTypeKey, Inbox } from '@/interfaces/channel-interface';
import type { TwilioWhatsappFields } from '@/lib/channels/channel-type-mapping';

/**
 * Shared state for the routed Add Inbox wizard (src/pages/channels/inboxes/*).
 * Each step now lives on its own URL (see router/index.tsx's `channels`
 * route) instead of being internal Dialog state, but the draft still needs
 * to survive navigating between those routes — this Provider is mounted
 * once by wizard-shell.tsx, which stays mounted across all nested step
 * routes (only the <Outlet/> content swaps), so its useState here behaves
 * like the old Dialog's local state did.
 *
 * `selectedProvider` distinguishes the three ways a 'whatsapp' inbox can be
 * created (cloud / infobip / twilio) — set by whichever whatsapp-*-step
 * the user lands on, and read back by add-agents-step.tsx to decide which
 * channel_type + channel_attributes builder to submit with (Twilio creates
 * a completely different Channel::TwilioSms row, not Channel::Whatsapp).
 * 'cloud' and 'infobip' both create Channel::Whatsapp — see
 * whatsapp-cloud-step.tsx and whatsapp-infobip-step.tsx's header
 * comments for how their Embedded Signup behavior differs (adaptive
 * fallback-to-manual vs. always-on pitch card with a disabled button).
 */

export const EMPTY_DRAFT: AddInboxDraft = {
  channelType: null,
  name: '',
  identifier: '',
  channelFields: {},
  agentIds: [],
};

export const EMPTY_TWILIO_FIELDS: TwilioWhatsappFields = {
  useMessagingService: false,
  phoneNumber: '',
  messagingServiceSid: '',
  accountSid: '',
  useApiKeyAuth: false,
  authToken: '',
  apiKeySid: '',
  apiKeySecret: '',
};

export type WhatsappProvider = 'cloud' | 'twilio' | 'infobip';

/** SMS inbox provider, picked on sms-provider-step.tsx. `numbers` = one of the
 * company's own DIDs (Channel::Sms provider "mcm", sent through default-api). */
export type SmsProvider = 'numbers' | 'twilio';

interface WizardContextValue {
  draft: AddInboxDraft;
  setDraft: React.Dispatch<React.SetStateAction<AddInboxDraft>>;
  setChannelField: (key: string, value: string) => void;
  resetDraft: () => void;

  selectedProvider: WhatsappProvider | null;
  setSelectedProvider: (p: WhatsappProvider | null) => void;

  smsProvider: SmsProvider | null;
  setSmsProvider: (p: SmsProvider | null) => void;

  twilioFields: TwilioWhatsappFields;
  setTwilioFields: React.Dispatch<React.SetStateAction<TwilioWhatsappFields>>;

  createdInbox: Inbox | null;
  setCreatedInbox: (inbox: Inbox | null) => void;

  isSubmitting: boolean;
  setIsSubmitting: (v: boolean) => void;
  submitError: string | null;
  setSubmitError: (msg: string | null) => void;
}

const WizardContext = createContext<WizardContextValue | null>(null);

export const WizardProvider = ({ children }: { children: ReactNode }) => {
  const [draft, setDraft] = useState<AddInboxDraft>(EMPTY_DRAFT);
  const [selectedProvider, setSelectedProvider] = useState<WhatsappProvider | null>(null);
  const [smsProvider, setSmsProvider] = useState<SmsProvider | null>(null);
  const [twilioFields, setTwilioFields] = useState<TwilioWhatsappFields>(EMPTY_TWILIO_FIELDS);
  const [createdInbox, setCreatedInbox] = useState<Inbox | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const setChannelField = useCallback((key: string, value: string) => {
    setDraft((prev) => ({ ...prev, channelFields: { ...prev.channelFields, [key]: value } }));
  }, []);

  const resetDraft = useCallback(() => {
    setDraft(EMPTY_DRAFT);
    setSelectedProvider(null);
    setSmsProvider(null);
    setTwilioFields(EMPTY_TWILIO_FIELDS);
    setCreatedInbox(null);
    setIsSubmitting(false);
    setSubmitError(null);
  }, []);

  const value = useMemo<WizardContextValue>(
    () => ({
      draft,
      setDraft,
      setChannelField,
      resetDraft,
      selectedProvider,
      setSelectedProvider,
      smsProvider,
      setSmsProvider,
      twilioFields,
      setTwilioFields,
      createdInbox,
      setCreatedInbox,
      isSubmitting,
      setIsSubmitting,
      submitError,
      setSubmitError,
    }),
    [
      draft,
      setChannelField,
      resetDraft,
      selectedProvider,
      smsProvider,
      twilioFields,
      createdInbox,
      isSubmitting,
      submitError,
    ],
  );

  return <WizardContext.Provider value={value}>{children}</WizardContext.Provider>;
};

export const useWizard = () => {
  const ctx = useContext(WizardContext);
  if (!ctx) {
    throw new Error('useWizard must be used within a WizardProvider (see wizard-shell.tsx)');
  }
  return ctx;
};

/** Narrow helper so step components don't each redeclare this cast. */
export const asChannelTypeKey = (key: string | undefined): ChannelTypeKey | null =>
  (key as ChannelTypeKey) || null;
