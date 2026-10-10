import { useEffect, useMemo, useState } from 'react';
import { SettingCard, SettingRow } from '@/components/mcm/setting-card';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { count } from 'sms-length';
import { LifeBuoy, MessageSquare, MessageSquareText, ShieldAlert } from 'lucide-react';

import Loader from '@/components/custom/loader';
import { Button } from '@/components/ui/button';
import { SectionHeading } from './section-heading';
import { SectionActions } from './section-actions';
import { Switch } from '@/components/ui/switch';
import { handleAlert } from '@/lib/utils';
import { getDLCStatus } from '@/services/api';
import {
  COMPANY_DEFAULTS_QUERY_KEY,
  fetchCompanyDefaults,
  saveCompanyDefaults,
} from '@/lib/company-defaults';
import { companySaveGate } from '@/lib/company-settings-save';

/**
 * Company messaging
 * -----------------------------------------------------------------------------
 * The SMS/MMS half of the company level, kept beside Company policies and stored
 * the same way: in the reserved user_template row called "Company Default". Its
 * `settings` column is a free-form JSON blob, so everything written from here is
 * namespaced under `settings.company_messaging` and the rest of the blob is
 * merged back untouched on save.
 *
 * Since 9 Sep 2026 the SMS gateway (default-api, SmsController.sendSms and
 * getInboundSms, with lib/companySection.ts + lib/smsMessagingRules.ts) reads
 * every key on this screen at the moment a text is sent or received:
 *
 *   - sms_mms.enabled === false        -> POST /api/v1/sms/send answers 403 for
 *     the whole company (Inbox, Send SMS window, Zapier, API keys) and an
 *     inbound text to any company number is dropped with a log line instead
 *     of being delivered to an inbox. STOP is still recorded while off.
 *   - unregistered_us_numbers.outbound_allowed !== true -> a text FROM a US
 *     number is refused (403) when the company's 10DLC brand is not verified.
 *     The Inbox and the Send SMS window still refuse before that, in the
 *     browser, when the brand is known-unverified (src/hooks/use-messaging-permissions.ts).
 *   - help_message.text -> sent back when someone texts HELP or INFO to a
 *     company number, once per sender per hour, through the ordinary send path.
 *     STOP gets the standard unsubscribe line the same way.
 *
 * The browser hook above is still only a guard rail; the server is the lock.
 * Staged copies of the server patch: backend-patches/default-api/patch_sms_messaging_rules.py
 * (+ tests/sms-messaging-rules.test.cjs). If that patch is ever rolled back on
 * the server, flip SERVER_RULES_LIVE below so the badges stop over-promising.
 */

/* Whether the server-side rules described above are running on the API this
   build talks to. True since 9 Sep 2026 on api2 (mcm-new). One flag, three
   badges: an admin must never read "Active" on a rule the server ignores. */
const SERVER_RULES_LIVE = true;

const MESSAGING_KEY = 'company_messaging';
const MESSAGING_SCHEMA_VERSION = 1;

/* Route paths for the registration screens that already exist in this product.
   Kept next to each other so a rename is a one-line fix, and taken from the
   admin sidebar (src/pages/admin-settings/sidebar/index.tsx) rather than guessed. */
const TEN_DLC_BRANDS_PATH = '/admin-settings/compliance/brands';
const TEN_DLC_CAMPAIGNS_PATH = '/admin-settings/compliance/brands/campaigns';

/* A starting point, not a finished HELP reply. It carries the five things US
   carriers look for — who you are, what the messages are, how to reach a human,
   that rates may apply, and how to stop — with the account-specific parts left
   in braces so an admin cannot accidentally register the placeholder text. */
const HELP_MESSAGE_TEMPLATE =
  '{Business name}: this is our customer support line. For help, reply to this message, ' +
  'email {support email} or call {support phone}. Message frequency varies. ' +
  'Msg & data rates may apply. Reply STOP to opt out.';

/* One SMS segment is 160 GSM-7 characters. Past that the message is split and
   billed per part, so the count below warns rather than blocks. The hard limit
   is where a HELP reply stops being a HELP reply. */
const HELP_SINGLE_SEGMENT_CHARS = 160;
const HELP_MAX_CHARS = 500;

interface MessagingForm {
  sms_mms_enabled: boolean;
  unregistered_us_outbound_allowed: boolean;
  help_message: string;
}

const DEFAULT_FORM: MessagingForm = {
  /* On, like the safe default ships it: an account that has bought SMS-capable numbers
     expects to be able to text. */
  sms_mms_enabled: true,
  /* Off, and deliberately so. US A2P 10DLC registration is mandatory, and
     unregistered traffic is the kind that gets filtered and surcharged. */
  unregistered_us_outbound_allowed: false,
  help_message: '',
};

const toSettingsObject = (rawSettings: any): Record<string, any> => {
  if (!rawSettings) return {};
  if (typeof rawSettings === 'string') {
    try {
      const parsed = JSON.parse(rawSettings);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return typeof rawSettings === 'object' ? rawSettings : {};
};

const toGreetingsObject = (rawGreetings: any): Record<string, any> =>
  toSettingsObject(rawGreetings);

const toBoolean = (value: any, fallback: boolean): boolean =>
  typeof value === 'boolean' ? value : fallback;

const buildFormFromSettings = (settings: Record<string, any>): MessagingForm => {
  const messaging = settings?.[MESSAGING_KEY] || {};
  const smsMms = messaging?.sms_mms || {};
  const unregistered = messaging?.unregistered_us_numbers || {};
  const help = messaging?.help_message || {};

  return {
    sms_mms_enabled: toBoolean(smsMms?.enabled, DEFAULT_FORM.sms_mms_enabled),
    unregistered_us_outbound_allowed: toBoolean(
      unregistered?.outbound_allowed,
      DEFAULT_FORM.unregistered_us_outbound_allowed,
    ),
    help_message: typeof help?.text === 'string' ? help.text : DEFAULT_FORM.help_message,
  };
};

const buildMessagingPayload = (form: MessagingForm) => ({
  version: MESSAGING_SCHEMA_VERSION,
  updated_at: new Date().toISOString(),
  sms_mms: {
    enabled: form.sms_mms_enabled,
  },
  unregistered_us_numbers: {
    outbound_allowed: form.unregistered_us_outbound_allowed,
  },
  help_message: {
    text: form.help_message.trim(),
  },
});

const validateForm = (form: MessagingForm): Record<string, string> => {
  const errors: Record<string, string> = {};
  const help = form.help_message.trim();

  if (form.sms_mms_enabled && !help) {
    errors.help_message =
      'Write a HELP reply. US carriers expect one on any number that sends business texts.';
  }
  if (help.length > HELP_MAX_CHARS) {
    errors.help_message = `Keep it under ${HELP_MAX_CHARS} characters — this is ${help.length}.`;
  }

  return errors;
};

/* Kept as a thin name over SettingRow so the call sites below read as they did,
   while the markup is the same one every other settings screen uses. */
const ToggleRow = ({
  title,
  description,
  checked,
  onCheckedChange,
}: {
  title: string;
  description: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) => (
  <SettingRow
    label={title}
    description={description}
    control={<Switch checked={checked} onCheckedChange={onCheckedChange} />}
  />
);

const CompanyMessaging = () => {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<MessagingForm>(DEFAULT_FORM);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const {
    data: companyDefaultTemplate = null,
    isLoading,
    isError,
  } = useQuery({
    queryKey: COMPANY_DEFAULTS_QUERY_KEY,
    queryFn: fetchCompanyDefaults,
  });

  /* Not a company setting — this is the live 10DLC brand check the send paths
     already run, shown here so the card can say what is really happening rather
     than only what has been recorded. Same endpoint and same shape the Inbox
     composer uses (src/pages/inbox/index.tsx line 936). */
  const {
    data: dlcStatus,
    isLoading: isDlcLoading,
    isError: isDlcError,
  } = useQuery({
    queryKey: ['getDLCStatus'],
    queryFn: () => getDLCStatus(),
    select: (response: any) => response?.data?.data?.result,
    staleTime: 5 * 60 * 1000,
  });

  const savedSettings = useMemo(
    () => toSettingsObject(companyDefaultTemplate?.settings),
    [companyDefaultTemplate],
  );

  const savedForm = useMemo(() => buildFormFromSettings(savedSettings), [savedSettings]);

  useEffect(() => {
    setForm(savedForm);
    setErrors({});
  }, [savedForm]);


  const helpCount = useMemo(() => count(form.help_message), [form.help_message]);

  const { mutate: saveMessaging, isPending: isSaving } = useMutation({
    mutationFn: saveCompanyDefaults,
    onSuccess: (response: any) => {
      handleAlert({
        text: response?.data?.message || 'Company messaging saved',
        type: 'success',
      });
      /* The whole company record is invalidated, not just this card. Policies,
         holidays and emergency address read the same row, so a save here must
         make them re-read — otherwise the next card saves a merge built on a
         stale blob and silently drops what was just written. */
      queryClient.invalidateQueries({ queryKey: COMPANY_DEFAULTS_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: ['userTemplateList'] });
    },
  });

  const updateForm = (patch: Partial<MessagingForm>) => setForm((prev) => ({ ...prev, ...patch }));

  /* Saving is refused while the company record is still loading, already
     saving, or - the one that loses data - failed to load. With the read
     failed the form below holds this screen's built-in defaults rather than
     the company's saved values, and `only` does not help: it protects every
     OTHER section and writes the defaults straight over this one. The banner
     further down already said as much and the button stayed live anyway. */
  const gate = companySaveGate({ loading: isLoading, loadFailed: isError, saving: isSaving });

  const handleSave = () => {
    if (!gate.canSave) {
      handleAlert({ text: gate.reason as string, type: 'error' });
      return;
    }

    const nextErrors = validateForm(form);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      handleAlert({ text: 'Please fix the highlighted fields', type: 'error' });
      return;
    }

    // Merge, never replace: the Company Default row also carries the rest of the
    // company defaults blob, and other screens write into it.
    const nextSettings = {
      ...savedSettings,
      [MESSAGING_KEY]: buildMessagingPayload(form),
    };

    saveMessaging({
      uuid: companyDefaultTemplate?.uuid,
      settings: nextSettings,
      greetings: toGreetingsObject(companyDefaultTemplate?.greetings),
      only: [MESSAGING_KEY],
    });
  };

  if (isLoading) {
    return (
      <div className="flex h-full w-full items-center justify-center py-10">
        <Loader />
      </div>
    );
  }

  const isBrandVerified = dlcStatus?.verified === true;
  const isBrandUnverified = dlcStatus?.verified === false;

  return (
    <section className="cs-section flex w-full flex-col gap-4">
      <div className="cs-block">
        <SectionHeading
          icon={<MessageSquareText className="h-[18px] w-[18px]" />}
          title="Messaging"
          description="Company SMS and MMS rules."
        />
      </div>

      <div className="w-full">
        <div className="flex w-full flex-col gap-4">
          {isError && (
            <div className="rounded-xl border border-dashed border-gray-300 bg-white px-4 py-6 text-center">
              <p className="text-sm font-semibold text-gray-900">
                We could not load the saved messaging settings
              </p>
              <p className="text-xs text-gray-500">
                Showing defaults, not saved values. Saving is off. Reload the page.
              </p>
            </div>
          )}

          {!companyDefaultTemplate && !isError && (
            <div className="rounded-xl border border-dashed border-gray-300 bg-white px-4 py-4">
              <p className="text-sm font-semibold text-gray-900">No messaging settings saved yet</p>
            </div>
          )}

          <SettingCard
            icon={<MessageSquare className="h-5 w-5" />}
            title="Inbound and outbound SMS/MMS"
            description="Texting with people outside the company."
            status={SERVER_RULES_LIVE ? 'active' : 'app-only'}
          >
            <ToggleRow
              title="Allow SMS and MMS"
              description="Off stops all customer texting."
              checked={form.sms_mms_enabled}
              onCheckedChange={(checked) => updateForm({ sms_mms_enabled: checked })}
            />
          </SettingCard>

          <SettingCard
            icon={<ShieldAlert className="h-5 w-5" />}
            title="Outbound SMS/MMS from unregistered numbers (US only)"
            description="Texting from US numbers without an approved campaign."
            status={SERVER_RULES_LIVE ? 'active' : 'app-only'}
          >
            <ToggleRow
              title="Allow texting from unregistered US numbers"
              description="Keep off unless registered."
              checked={form.unregistered_us_outbound_allowed}
              onCheckedChange={(checked) =>
                updateForm({ unregistered_us_outbound_allowed: checked })
              }
            />
            <div className="rounded-lg border border-gray-200 p-3">
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold text-gray-900">
                  Your 10DLC registration right now
                </p>
                {isDlcLoading && (
                  <span className="rounded-sm bg-gray-100 px-2 py-1 text-[11px] font-semibold text-gray-600">
                    Checking...
                  </span>
                )}
                {!isDlcLoading && isBrandVerified && (
                  <span className="rounded-sm bg-green-50 px-2 py-1 text-[11px] font-semibold text-green-700">
                    Brand verified
                  </span>
                )}
                {!isDlcLoading && isBrandUnverified && (
                  <span className="rounded-sm bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700">
                    Brand not verified
                  </span>
                )}
                {!isDlcLoading && !isBrandVerified && !isBrandUnverified && (
                  <span className="rounded-sm bg-gray-100 px-2 py-1 text-[11px] font-semibold text-gray-600">
                    {isDlcError ? 'Could not check' : 'Not known'}
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-gray-500">
                {isBrandUnverified
                  ? 'Unverified brand: US texts are refused.'
                  : !isBrandVerified
                    ? 'Verification unknown.'
                    : ''}
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <Link
                  to={TEN_DLC_BRANDS_PATH}
                  className="rounded-lg border border-gray-200 px-3 py-2 text-xs font-semibold text-primary hover:bg-gray-50"
                >
                  Register or check your brand
                </Link>
                <Link
                  to={TEN_DLC_CAMPAIGNS_PATH}
                  className="rounded-lg border border-gray-200 px-3 py-2 text-xs font-semibold text-primary hover:bg-gray-50"
                >
                  Register an SMS campaign
                </Link>
              </div>
            </div>
          </SettingCard>

          <SettingCard
            icon={<LifeBuoy className="h-5 w-5" />}
            title="HELP message"
            description="Auto-reply when someone texts HELP."
            status={SERVER_RULES_LIVE ? 'active' : 'coming-soon'}
          >
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm font-semibold text-gray-900">HELP reply</p>
                <Button
                  type="button"
                  variant="transparent"
                  onClick={() => updateForm({ help_message: HELP_MESSAGE_TEMPLATE })}
                >
                  Use the template
                </Button>
              </div>
              <textarea
                className="w-full resize-none rounded-xl border border-gray-200 p-3 text-sm leading-6 text-gray-900 shadow-none placeholder:text-gray-400 focus:ring-0 focus-visible:shadow-none focus-visible:outline-0"
                rows={4}
                value={form.help_message}
                placeholder={HELP_MESSAGE_TEMPLATE}
                onChange={(event) => updateForm({ help_message: event.target.value })}
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-gray-500">
                  {helpCount.length} characters · {helpCount.messages}{' '}
                  {helpCount.messages === 1 ? 'segment' : 'segments'} ·{' '}
                  {helpCount.characterPerMessage} characters per segment ({helpCount.encoding})
                </p>
                {helpCount.length > HELP_SINGLE_SEGMENT_CHARS && (
                  <p className="text-xs text-amber-700">
                    Over one segment. It will arrive as {helpCount.messages} texts and be billed as{' '}
                    {helpCount.messages}.
                  </p>
                )}
              </div>
              {errors.help_message && (
                <p className="text-xs font-semibold text-red-600">{errors.help_message}</p>
              )}
            </div>
          </SettingCard>

          <div className="cs-savebar">
            <p className="text-xs text-gray-500">Applies to the whole company.</p>
            <SectionActions>
              <Button
                type="button"
                variant="primary"
                size="sm"
                className="cs-save"
                onClick={handleSave}
                disabled={gate.disabled}
                title={gate.reason ?? undefined}
              >
                {isSaving ? 'Saving...' : 'Save settings'}
              </Button>
            </SectionActions>
          </div>
        </div>
      </div>
    </section>
  );
};

export default CompanyMessaging;
