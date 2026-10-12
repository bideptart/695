import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Mail } from 'lucide-react';

import { handleAlert } from '@/lib/utils';
import {
  COMPANY_DEFAULTS_QUERY_KEY,
  fetchCompanyDefaults,
  saveCompanyDefaults,
} from '@/lib/company-defaults';
import { companySaveGate } from '@/lib/company-settings-save';
import {
  CrBanner,
  CrCard,
  CrField,
  CrIndent,
  CrRow,
  CrSection,
  CrSkeleton,
  CrStatus,
  CrToggle,
  sameValue,
  useSaveUnit,
  type UnitChange,
} from './rules-kit';

/**
 * Company voicemail
 * -----------------------------------------------------------------------------
 * Setting voicemail rules once for the whole organisation is standard in
 * established business phone systems. Here there was no such screen: the
 * company record already
 * carried `settings.voicemail_pin`, other code already read it, but the only
 * editor for it was the per-person dialog. The company-level card that would
 * have written it sits commented out in
 * src/pages/admin-settings/templates/user-settings/add-edit-user-settings/settings/index.tsx
 * (lines 124-157), so the value was displayed and copied around but could never
 * be set at company level. This page is the missing editor.
 *
 * Storage follows the rest of Company info: the reserved user_template row
 * called "Company Default", whose `settings` column is a free-form JSON blob.
 * The EXISTING key is reused — no new namespace — because other code already
 * reads it:
 *
 *   settings.voicemail_pin = {
 *     value:             string,          // the PIN
 *     users:             ISELECTVALUE[],  // shared-voicemail recipients
 *     voicemail_to_text: 'YES' | 'NO',
 *     override:          boolean,
 *   }
 *
 * `users` is not edited here (picking named people as everyone's shared
 * mailbox is a per-person choice, not a company rule) but it is spread through
 * untouched on save, as is the rest of the settings blob.
 *
 * ---------------------------------------------------------------------------
 * WHAT ACTUALLY TAKES EFFECT (grepped when this file was written)
 * ---------------------------------------------------------------------------
 * `override` — REAL. Read by src/lib/company-policy.ts:32
 *   (POLICY_FIELDS.voicemail = 'voicemail_pin.override'), compared at
 *   src/lib/company-policy.ts:74, and consumed by
 *   src/components/common-settings/index.tsx:48 (useCompanyPolicy) through
 *   canEditField, which disables the Voicemail Settings button on a person's
 *   own settings page. It is also read at
 *   src/pages/admin-settings/people/update-forwarding/index.tsx:787,
 *   where a true flag copies this whole voicemail_pin block onto a user when an
 *   admin applies this record as their template.
 *
 * `voicemail_to_text` — REAL since 10 Sep 2026. default-api's
 *   /api/internal/voicemail-process (called by the switch's uploader after
 *   every stored message) reads this company copy and the person's own
 *   (settings.voicemail_pin.voicemail_to_text, written by the per-person
 *   editor src/components/common-settings/voicemail-dialog/index.tsx). The
 *   rule, same as every other company rule: locked (`override`) -> the
 *   company value for everyone; otherwise the person's own value when they
 *   have set one, else this one; nothing set anywhere -> on. The template-copy
 *   path above still seeds new people from it.
 *
 * `value` (the PIN) — STORED, AND NO LONGER EDITED HERE. The control was taken
 *   off this screen because nothing on the switch ever asks for a PIN: grepped
 *   again on 1 Sep 2026 across `save-voicemail.lua`, `read-voicemail.lua` and
 *   `functions.lua`, with no hit. The key itself is left alone — the save
 *   spreads the stored block through untouched rather than writing `value` from
 *   a form that no longer holds it, so an existing PIN is preserved rather than
 *   blanked. Put the control back only alongside a mailbox that asks for one. No screen in this product asks for a voicemail
 *   PIN at any point; the key is only carried between form and record
 *   (src/pages/settings/general/index.tsx:177,
 *   src/components/common-settings/voicemail-dialog/index.tsx:62). Nothing
 *   checks it when a mailbox is opened.
 *
 * Keep those notes honest. If the backend starts acting on a key, change that
 * card's `status` and rewrite its note — a stale reassurance here is worse than
 * no page. "Coming soon" means we have not built it; "In this app only" means
 * the browser does the work and nothing behind it checks again.
 */

const VOICEMAIL_KEY = 'voicemail_pin';

/* WHAT WOULD MAKE THE EMAIL ACTUALLY SEND, checked on the switch 1 Sep 2026.
 * Everything except one hop already exists:
 *
 *   - `notification-api` is running on this box and answers
 *     `POST 127.0.0.1:3002/api/v1/send-email` with `{email, subject, body}`.
 *     It is bound to loopback only, which is right - the switch is a local
 *     caller, and nothing off-box should be able to send mail through it.
 *   - Its SMTP is configured and points at Gmail (`smtp.gmail.com:587`) with a
 *     dedicated sender, `notifications@mycountrymobile.com`.
 *   - `voicemail_save()` in the FreeSWITCH `functions.lua` already holds every
 *     fact the mail needs by the time the caller hangs up: `accountcode`,
 *     `vm_msgfile`, the duration, and the caller's number.
 *
 * The missing hop is that `voicemail_save()` records to disk and stops. It
 * tells nothing that a message arrived. Until that call is added, this card
 * records the choice and no mail is sent, which is what its note says.
 * The patch lives in `backend-patches/fs-xml-api/`.
 */

/* A key of its own rather than another field inside `voicemail_pin`. That block
   is copied wholesale onto a person when an admin sets them up, and an address
   is the one thing on this page that must NOT be copied that way - forty people
   provisioned from one record would all mail their voicemail to the same
   inbox. */
const NOTIFY_KEY = 'voicemail_notify';

/* Deliberately narrow. `person` is the address already on the mailbox owner's
   own record, so it is right for every person without an admin typing anything;
   `address` is one fixed inbox, for a shared line - reception, sales, support -
   where there is no single owner to send to. */
type NotifyTarget = 'person' | 'address';

/* Not a full RFC 5322 check, which no regex does correctly. This rejects the
   mistakes people actually make - a missing @, a missing dot, a stray space -
   and leaves the rest to the mail server, which is the only thing that can
   really answer. */
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface VoicemailForm {
  voicemail_to_text: boolean;
  override: boolean;
  /* Email a copy of each new message. */
  notify_enabled: boolean;
  notify_target: NotifyTarget;
  notify_address: string;
  /* Whether the recording travels with the mail or only a link back into the
     app. Off by default: a voicemail can carry card numbers, health details or
     a home address, and once it is an attachment it is in an inbox nobody here
     controls, forwardable, and outside any retention rule this product sets. */
  notify_attach_audio: boolean;
  notify_override: boolean;
}

const DEFAULT_FORM: VoicemailForm = {
  /* Both flags start off. `override` off is the safer of its two readings, and
     the personal lock behaves the way it did before this page existed. */
  voicemail_to_text: false,
  override: false,
  notify_enabled: false,
  notify_target: 'person',
  notify_address: '',
  notify_attach_audio: false,
  notify_override: false,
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

const buildFormFromSettings = (settings: Record<string, any>): VoicemailForm => {
  const voicemail = settings?.[VOICEMAIL_KEY] || {};
  const notify = settings?.[NOTIFY_KEY] || {};

  return {
    /* Stored as the strings 'YES'/'NO', never as a boolean. Anything else — an
       older record, a missing key — reads as off rather than as on. */
    voicemail_to_text: voicemail?.voicemail_to_text === 'YES',
    override: voicemail?.override === true,
    notify_enabled: notify?.enabled === true,
    /* Anything that is not the one other value we write reads as `person`. A
       record with a target we do not recognise must not silently become a fixed
       address somebody cannot see. */
    notify_target: notify?.send_to === 'address' ? 'address' : 'person',
    notify_address: typeof notify?.address === 'string' ? notify.address : '',
    notify_attach_audio: notify?.attach_audio === true,
    notify_override: notify?.override === true,
  };
};

/* An address is only required when one is actually going to be used. Validating
   a field the admin cannot see - because the target is `person`, or the whole
   card is off - would block a save for a reason nothing on screen explains. */
const validateForm = (form: VoicemailForm): Record<string, string> => {
  const errors: Record<string, string> = {};

  if (form.notify_enabled && form.notify_target === 'address') {
    const address = form.notify_address.trim();
    if (!address) {
      errors.notify_address = 'Enter the address the messages should go to';
    } else if (!EMAIL_SHAPE.test(address)) {
      errors.notify_address = 'That does not look like an email address';
    }
  }

  return errors;
};

/**
 * The honesty badge. A row is only ever marked 'active' or 'In this app only'
 * for a key something in this product genuinely reads today.
 *
 * Rendered on Phone rules and on Ringing & voicemail (owner's prototype,
 * 12 Oct 2026: "the same voicemail settings as on Phone rules — changing them
 * here changes them there"). Only one of the two is ever on screen, so the
 * save unit's id is the same on both. Saved by the header's Save settings.
 */
const CompanyVoicemail = ({
  sectionId = 'voicemail',
  desc = 'Company-wide voicemail behaviour.',
  children,
}: {
  sectionId?: string;
  desc?: ReactNode;
  /** More blocks for the same section (Phone rules adds the read-only rules table). */
  children?: ReactNode;
}) => {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<VoicemailForm>(DEFAULT_FORM);

  const {
    data: companyDefaultTemplate = null,
    isLoading,
    isError,
  } = useQuery({
    queryKey: COMPANY_DEFAULTS_QUERY_KEY,
    queryFn: fetchCompanyDefaults,
  });

  const savedSettings = useMemo(
    () => toSettingsObject(companyDefaultTemplate?.settings),
    [companyDefaultTemplate],
  );

  const savedForm = useMemo(() => buildFormFromSettings(savedSettings), [savedSettings]);

  useEffect(() => {
    setForm(savedForm);
  }, [savedForm]);

  const { mutateAsync: saveVoicemail, isPending: isSaving } = useMutation({
    mutationFn: saveCompanyDefaults,
    onSuccess: (response: any) => {
      handleAlert({
        text: response?.data?.message || 'Company voicemail settings saved',
        type: 'success',
      });
      /* The whole company record is invalidated, not just this card. The
         personal-settings lock (useCompanyPolicy) and the other company cards
         read the same row, so a save here must make them re-read — otherwise
         the next card merges onto a stale blob and drops what was just
         written. */
      queryClient.invalidateQueries({ queryKey: COMPANY_DEFAULTS_QUERY_KEY });
      queryClient.invalidateQueries({ queryKey: ['userTemplateList'] });
    },
  });

  const updateForm = (patch: Partial<VoicemailForm>) => setForm((prev) => ({ ...prev, ...patch }));

  /* Saving is refused while the company record is still loading or - the one
     that loses data - failed to load. With the read failed the form holds this
     screen's built-in defaults rather than the company's saved values, and
     `only` does not help: it protects every OTHER section and writes the
     defaults straight over this one. */
  const blockedReason = companySaveGate({ loading: isLoading, loadFailed: isError, saving: false })
    .reason;

  const errors = validateForm(form);
  const dirty = !sameValue(form, savedForm);

  const save = async (): Promise<boolean> => {
    if (blockedReason) {
      handleAlert({ text: blockedReason, type: 'error' });
      return false;
    }
    if (Object.keys(validateForm(form)).length) return false;

    /* Merge at both levels, never replace. The outer spread keeps the other
       company cards' keys; the inner spread keeps `users` and anything else
       already inside voicemail_pin, so the stored shape is unchanged and only
       the fields on this page move. */
    const nextSettings = {
      ...savedSettings,
      [VOICEMAIL_KEY]: {
        /* `value` holds the company PIN. It is deliberately NOT written here:
           the PIN control has been removed from this screen, and writing the
           field from a form that no longer edits it would blank whatever an
           admin had already saved. The spread carries it through untouched. */
        ...(savedSettings?.[VOICEMAIL_KEY] || {}),
        voicemail_to_text: form.voicemail_to_text ? 'YES' : 'NO',
        override: form.override,
      },
      [NOTIFY_KEY]: {
        ...(savedSettings?.[NOTIFY_KEY] || {}),
        enabled: form.notify_enabled,
        send_to: form.notify_target,
        /* Trimmed, and only kept when it is the target in use. Leaving a stale
           address behind on a record set back to `person` is how somebody's
           messages start going to a leaver's inbox the day it is switched
           over again. */
        address: form.notify_target === 'address' ? form.notify_address.trim() : '',
        attach_audio: form.notify_attach_audio,
        override: form.notify_override,
      },
    };

    try {
      await saveVoicemail({
        uuid: companyDefaultTemplate?.uuid,
        settings: nextSettings,
        greetings: toGreetingsObject(companyDefaultTemplate?.greetings),
        only: [VOICEMAIL_KEY, NOTIFY_KEY],
      });
      return true;
    } catch {
      return false;
    }
  };

  const onOff = (v: boolean) => (v ? 'On' : 'Off');
  const ROWS: [keyof VoicemailForm, string][] = [
    ['override', 'People may change their own voicemail settings'],
    ['notify_enabled', 'Email a copy of new voicemail'],
    ['notify_attach_audio', 'Attach the recording to the email'],
    ['notify_override', 'People may change the email copy'],
    ['voicemail_to_text', 'Voicemail to text'],
  ];

  useSaveUnit({
    id: 'voicemail',
    label: 'Voicemail',
    anchor: sectionId,
    dirty,
    saving: isSaving,
    blockedReason,
    invalid: errors.notify_address ? `Voicemail email: ${errors.notify_address}.` : null,
    save,
    discard: () => setForm(savedForm),
    changes: () => {
      const out: UnitChange[] = [];
      ROWS.forEach(([key, label]) => {
        if (form[key] !== savedForm[key]) {
          out.push({ label, from: onOff(!!savedForm[key]), to: onOff(!!form[key]), anchor: sectionId });
        }
      });
      if (form.notify_target !== savedForm.notify_target || form.notify_address !== savedForm.notify_address) {
        const say = (f: VoicemailForm) =>
          f.notify_target === 'person' ? 'The mailbox owner' : f.notify_address || 'One fixed inbox';
        out.push({ label: 'Voicemail email goes to', from: say(savedForm), to: say(form), anchor: sectionId });
      }
      return out;
    },
  });

  const toggleRow = (
    key: 'override' | 'notify_enabled' | 'notify_attach_audio' | 'notify_override' | 'voicemail_to_text',
    title: string,
    desc: string,
    badges?: ReactNode,
  ) => {
    const titleId = `cra-${sectionId}-${key}`;
    return (
      <CrRow
        title={title}
        titleId={titleId}
        desc={desc}
        badges={badges}
        control={
          <CrToggle
            labelledby={titleId}
            checked={!!form[key]}
            onChange={(v) => updateForm({ [key]: v } as Partial<VoicemailForm>)}
          />
        }
      />
    );
  };

  return (
    <CrSection id={sectionId} icon={<Mail />} title="Voicemail" desc={desc}>
      {isLoading ? (
        <CrSkeleton lines={4} />
      ) : (
        <CrCard>
          {isError ? (
            <CrBanner tone="danger" title="We could not load the saved settings">
              Showing defaults, not saved values. Saving is off. Reload the page.
            </CrBanner>
          ) : null}
          {!companyDefaultTemplate && !isError ? (
            <CrBanner tone="neutral" compact title="No company voicemail saved yet" />
          ) : null}

          {toggleRow(
            'override',
            'Who may change voicemail settings',
            'Off: only an admin can change voicemail settings. On: people may change their own.',
            <CrStatus kind="app" />,
          )}

          {/* Before "Voicemail to text" on purpose: getting the message is the
              first thing an admin wants; having it written out is a refinement
              of a message they are already receiving. */}
          {toggleRow(
            'notify_enabled',
            'Email a copy of new voicemail',
            'Sends one email per new message, as it arrives. Saved only: no email is sent yet.',
          )}
          {form.notify_enabled ? (
            <CrIndent>
              <CrRow
                title="Send it to the person whose mailbox it is"
                titleId={`cra-${sectionId}-target`}
                desc="Off sends everything to one fixed inbox."
                control={
                  <CrToggle
                    labelledby={`cra-${sectionId}-target`}
                    checked={form.notify_target === 'person'}
                    onChange={(v) => updateForm({ notify_target: v ? 'person' : 'address' })}
                  />
                }
              />
              {form.notify_target === 'address' ? (
                <CrField
                  label="Send every message to"
                  htmlFor={`cra-${sectionId}-addr`}
                  required
                  hint="Use a shared inbox, not a person’s."
                  error={errors.notify_address}
                >
                  <input
                    id={`cra-${sectionId}-addr`}
                    className="cr-inp"
                    type="email"
                    inputMode="email"
                    autoComplete="off"
                    placeholder="reception@yourcompany.com"
                    value={form.notify_address}
                    aria-invalid={errors.notify_address ? true : undefined}
                    onChange={(event) => updateForm({ notify_address: event.target.value })}
                  />
                </CrField>
              ) : null}
              {toggleRow(
                'notify_attach_audio',
                'Attach the recording to the email',
                'On sends the audio outside this system. Leave off if unsure.',
              )}
              {toggleRow(
                'notify_override',
                'Let people change this for themselves',
                'Off means only an admin can change it.',
              )}
            </CrIndent>
          ) : null}

          {toggleRow(
            'voicemail_to_text',
            'Voicemail to text',
            'Transcribes messages as well as keeping the audio. Company-wide.',
            <CrStatus kind="active" />,
          )}
        </CrCard>
      )}
      {children}
    </CrSection>
  );
};

export default CompanyVoicemail;
