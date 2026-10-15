import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { count } from 'sms-length';
import {
  AlertTriangle,
  CheckCircle2,
  DollarSign,
  ExternalLink,
  FileText,
  Info,
  List,
  MessageSquare,
  Radio,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';

import { handleAlert } from '@/lib/utils';
import { getDLCStatus } from '@/services/api';
import { useCompanyFeatures } from '@/hooks/rbac';
import {
  COMPANY_DEFAULTS_QUERY_KEY,
  fetchCompanyDefaults,
  saveCompanyDefaults,
} from '@/lib/company-defaults';
import { companySaveGate } from '@/lib/company-settings-save';
import {
  CrBanner,
  CrCard,
  CrPill,
  CrRow,
  CrSection,
  CrSkeleton,
  CrStatus,
  CrToggle,
  sameValue,
  useCompanySave,
  useSaveUnit,
} from './rules-kit';
import { useRiskConfirm } from './crb-risk-confirm';
import './crb-calls2.css';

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

/* One SMS segment is 160 GSM-7 characters, or 70 once any character needs
   UCS-2. Past that the message is split and billed per part, so the count
   below warns rather than blocks. The hard limit is where a HELP reply stops
   being a HELP reply. */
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

/* The rest of the Admin Hub that a texting admin goes to next. Paths from the
   admin sidebar (src/pages/admin-settings/sidebar/index.tsx). */
const RELATED: { title: string; desc: string; to: string; icon: ReactNode; plan?: 'rates' }[] = [
  {
    title: '10DLC Compliance',
    desc: 'The registration US carriers require for business text messaging.',
    to: TEN_DLC_BRANDS_PATH,
    icon: <FileText size={16} />,
  },
  {
    title: 'SMS/Calling Rates',
    desc: 'What text messages and calls cost.',
    to: '/admin-settings/calling-rates/outbound-rates',
    icon: <DollarSign size={16} />,
    plan: 'rates',
  },
  {
    title: 'Templates',
    desc: 'Reusable message templates.',
    to: '/admin-settings/templates/sms/templates',
    icon: <List size={16} />,
  },
  {
    title: 'Canned Messages',
    desc: 'Quick replies for agents.',
    to: '/admin-settings/canned-responses',
    icon: <MessageSquare size={16} />,
  },
  {
    title: 'Broadcasting',
    desc: 'Send one message to many people.',
    to: '/admin-settings/broadcasting/send-sms',
    icon: <Radio size={16} />,
  },
];

const onOff = (v: boolean) => (v ? 'On' : 'Off');
const clip = (text: string) => (text.length > 60 ? `${text.slice(0, 57)}…` : text || 'Empty');

const CompanyMessaging = () => {
  const queryClient = useQueryClient();
  const { features } = useCompanyFeatures();
  const { problem } = useCompanySave();
  const { ask, dialog } = useRiskConfirm();
  const [form, setForm] = useState<MessagingForm>(DEFAULT_FORM);
  /* What the form is compared with: the loaded values, and the sent ones from
     the moment a save succeeds, so the header settles without waiting for the
     re-read. */
  const [baseline, setBaseline] = useState<MessagingForm>(DEFAULT_FORM);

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
    setBaseline(savedForm);
  }, [savedForm]);

  const helpCount = useMemo(() => count(form.help_message), [form.help_message]);

  const { mutateAsync: saveMessaging, isPending: isSaving } = useMutation({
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
     OTHER section and writes the defaults straight over this one. */
  const gate = companySaveGate({ loading: isLoading, loadFailed: isError, saving: isSaving });

  const errors = validateForm(form);
  const dirty = !isLoading && !sameValue(form, baseline);
  /* Shown at the field once the header has stopped here, and while typing
     after that. */
  const [showErrors, setShowErrors] = useState(false);
  useEffect(() => {
    if (problem?.unit.id === 'company-messaging') setShowErrors(true);
  }, [problem]);

  const isBrandVerified = dlcStatus?.verified === true;
  const isBrandUnverified = dlcStatus?.verified === false;

  /* The prototype's warnings before saving. Only the first stops the save to
     ask; the other two are shown beside their setting. */
  const risks = () =>
    baseline.sms_mms_enabled && !form.sms_mms_enabled
      ? [
          {
            title: 'All customer texting stops',
            message: 'Turning off “Allow SMS and MMS” stops every text to and from customers.',
          },
        ]
      : [];

  const handleSave = async (): Promise<boolean> => {
    if (!gate.canSave) {
      handleAlert({ text: gate.reason as string, type: 'error' });
      return false;
    }
    if (Object.keys(errors).length) {
      setShowErrors(true);
      return false;
    }
    if (!(await ask(risks()))) return false;

    // Merge, never replace: the Company Default row also carries the rest of the
    // company defaults blob, and other screens write into it.
    const nextSettings = {
      ...savedSettings,
      [MESSAGING_KEY]: buildMessagingPayload(form),
    };

    try {
      await saveMessaging({
        uuid: companyDefaultTemplate?.uuid,
        settings: nextSettings,
        greetings: toGreetingsObject(companyDefaultTemplate?.greetings),
        only: [MESSAGING_KEY],
      });
    } catch {
      return false;
    }
    setBaseline(form);
    setShowErrors(false);
    return true;
  };

  /* Saved by the header's Save settings (rules-kit/save-registry.tsx). */
  useSaveUnit({
    id: 'company-messaging',
    label: 'Messaging',
    anchor: 'sms-allow',
    dirty,
    saving: isSaving,
    blockedReason: gate.canSave || isSaving ? null : gate.reason,
    invalid: errors.help_message ? `HELP reply: ${errors.help_message}` : null,
    save: handleSave,
    discard: () => {
      setForm(baseline);
      setShowErrors(false);
    },
    changes: () => {
      const out = [];
      if (form.sms_mms_enabled !== baseline.sms_mms_enabled)
        out.push({
          label: 'Allow SMS and MMS',
          from: onOff(baseline.sms_mms_enabled),
          to: onOff(form.sms_mms_enabled),
          anchor: 'sms-allow',
        });
      if (form.unregistered_us_outbound_allowed !== baseline.unregistered_us_outbound_allowed)
        out.push({
          label: 'Allow texting from unregistered US numbers',
          from: onOff(baseline.unregistered_us_outbound_allowed),
          to: onOff(form.unregistered_us_outbound_allowed),
          anchor: 'sms-unregistered',
        });
      if (form.help_message.trim() !== baseline.help_message.trim())
        out.push({
          label: 'HELP reply',
          from: clip(baseline.help_message.trim()),
          to: clip(form.help_message.trim()),
          anchor: 'sms-help',
        });
      return out;
    },
  });

  if (isLoading) return <CrSkeleton lines={8} />;

  const status = <CrStatus kind={SERVER_RULES_LIVE ? 'active' : 'app'} />;
  const helpError = showErrors ? errors.help_message : undefined;
  const helpText = form.help_message.trim();

  return (
    <div className="cr-stack">
      {isError ? (
        <CrBanner tone="danger" title="We could not load the saved messaging settings">
          Showing defaults, not saved values. Saving is off. Reload the page.
        </CrBanner>
      ) : !companyDefaultTemplate ? (
        <CrBanner tone="neutral" compact title="No messaging settings saved yet">
          What you see are the starting values.
        </CrBanner>
      ) : null}

      <CrSection
        id="sms-allow"
        icon={<MessageSquare />}
        title="Inbound and outbound SMS/MMS"
        badges={status}
        desc="Texting with people outside the company."
      >
        <CrCard>
          <CrRow
            title="Allow SMS and MMS"
            titleId="sms-allow-t"
            desc="Off stops all customer texting."
            control={
              <CrToggle
                labelledby="sms-allow-t"
                checked={form.sms_mms_enabled}
                onChange={(checked) => updateForm({ sms_mms_enabled: checked })}
              />
            }
          />
          {baseline.sms_mms_enabled && !form.sms_mms_enabled ? (
            <CrBanner tone="warn" compact title="All customer texting stops">
              Every text to and from customers stops once you save. STOP replies are still
              recorded.
            </CrBanner>
          ) : null}
        </CrCard>
      </CrSection>

      <CrSection
        id="sms-unregistered"
        icon={<ShieldCheck />}
        title="Outbound SMS/MMS from unregistered numbers (US only)"
        badges={status}
        desc="Texting from US numbers without an approved campaign."
      >
        <CrCard>
          <CrRow
            title="Allow texting from unregistered US numbers"
            titleId="sms-unreg-t"
            disabled={!form.sms_mms_enabled}
            desc={
              form.sms_mms_enabled
                ? 'Keep off unless registered.'
                : 'Turn on “Allow SMS and MMS” first — with texting off, nothing is sent.'
            }
            control={
              <CrToggle
                labelledby="sms-unreg-t"
                checked={form.unregistered_us_outbound_allowed}
                disabled={!form.sms_mms_enabled}
                onChange={(checked) => updateForm({ unregistered_us_outbound_allowed: checked })}
              />
            }
          />
          {form.sms_mms_enabled && form.unregistered_us_outbound_allowed && isBrandUnverified ? (
            <CrBanner tone="warn" compact title="Allowed, but your brand is not verified">
              While the brand is unverified, US texts are still refused. Register your brand and an
              SMS campaign to send.
            </CrBanner>
          ) : null}
          <div className="crb-tenlc">
            <div className="crb-tenlc-h">
              <b>Your 10DLC registration right now</b>
              {isDlcLoading ? (
                <CrPill>Checking…</CrPill>
              ) : isBrandVerified ? (
                <CrPill tone="ok" icon={<CheckCircle2 size={12} aria-hidden />}>
                  Brand verified
                </CrPill>
              ) : isBrandUnverified ? (
                <CrPill tone="danger" icon={<AlertTriangle size={12} aria-hidden />}>
                  Brand not verified
                </CrPill>
              ) : (
                <CrPill>{isDlcError ? 'Could not check' : 'Not known'}</CrPill>
              )}
            </div>
            <p>
              {isDlcLoading
                ? 'Asking the registration service.'
                : isBrandVerified
                  ? 'US texts can be sent once a campaign is approved.'
                  : isBrandUnverified
                    ? 'Unverified brand: US texts are refused.'
                    : 'Verification unknown.'}
            </p>
            <div className="crb-acts">
              <Link to={TEN_DLC_BRANDS_PATH} className="cr-btn sm">
                <ExternalLink size={14} aria-hidden />
                Register or check your brand
              </Link>
              <Link to={TEN_DLC_CAMPAIGNS_PATH} className="cr-btn sm">
                <ExternalLink size={14} aria-hidden />
                Register an SMS campaign
              </Link>
            </div>
          </div>
        </CrCard>
      </CrSection>

      <CrSection
        id="sms-help"
        icon={<Info />}
        title="HELP message"
        badges={<CrStatus kind={SERVER_RULES_LIVE ? 'active' : 'soon'} />}
        desc="Auto-reply when someone texts HELP."
      >
        <CrCard>
          <div className={helpError ? 'cr-fld has-error' : 'cr-fld'}>
            <div className="crb-sms-lh">
              <label className="cr-fld-l" htmlFor="sms-help-reply">
                HELP reply
              </label>
              <button
                type="button"
                className="cr-btn ghost sm"
                onClick={() => updateForm({ help_message: HELP_MESSAGE_TEMPLATE })}
              >
                <RotateCcw size={14} aria-hidden />
                Use the template
              </button>
            </div>
            <textarea
              id="sms-help-reply"
              className="cr-inp"
              rows={5}
              value={form.help_message}
              placeholder={HELP_MESSAGE_TEMPLATE}
              aria-invalid={!!helpError || undefined}
              aria-describedby="sms-help-stats sms-help-hint"
              onChange={(event) => updateForm({ help_message: event.target.value })}
            />
            {helpError ? (
              <div className="cr-fld-e" role="alert">
                {helpError}
              </div>
            ) : null}
          </div>
          <div className="crb-sms-stats" id="sms-help-stats" aria-live="polite">
            <span className="cr-mut">
              {helpCount.messages === 0
                ? 'Empty — nothing would be sent.'
                : `${helpCount.length} characters · ${helpCount.messages} ${
                    helpCount.messages === 1 ? 'segment' : 'segments'
                  } · ${helpCount.characterPerMessage} characters per segment (${helpCount.encoding})`}
            </span>
            {helpCount.messages > 1 ? (
              <span className="crb-sms-warn">
                <AlertTriangle size={13} aria-hidden />
                Over one segment. It will arrive as {helpCount.messages} texts and be billed as{' '}
                {helpCount.messages}.
              </span>
            ) : helpCount.messages === 1 ? (
              <span className="crb-sms-ok">
                <CheckCircle2 size={13} aria-hidden />
                Fits in one text.
              </span>
            ) : null}
          </div>
          {helpText && !/stop/i.test(helpText) ? (
            <CrBanner tone="warn" compact title="The HELP reply does not mention STOP">
              Carriers expect the reply to tell people how to opt out (for example “Reply STOP to
              opt out”).
            </CrBanner>
          ) : null}
          <p className="cr-fld-h" id="sms-help-hint">
            Text in {'{braces}'}, such as {'{Business name}'}, is for you to replace with your own
            details. Include how to opt out (“Reply STOP”).
          </p>
        </CrCard>
      </CrSection>

      <CrSection
        id="messaging-related"
        icon={<List />}
        title="Related areas"
        desc="These live elsewhere in the Admin Hub sidebar."
      >
        <div className="crb-related">
          {RELATED.filter(
            (r) => r.plan !== 'rates' || Boolean(features?.plan_features?.calling_rates?.IS_SHOW),
          ).map((r) => (
            <Link key={r.title} to={r.to} className="crb-rel">
              <span className="crb-rel-i" aria-hidden>
                {r.icon}
              </span>
              <span className="crb-rel-b">
                <b>{r.title}</b>
                <small>{r.desc}</small>
              </span>
              <ExternalLink size={13} aria-hidden />
            </Link>
          ))}
        </div>
      </CrSection>
      {dialog}
    </div>
  );
};

export default CompanyMessaging;
