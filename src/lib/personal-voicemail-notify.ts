/* "Email me my voicemails" - the person's own copy of `voicemail_notify`.
 *
 * WHERE IT LIVES. `users.settings.voicemail_notify`, the person-level home
 * `settings-features.ts` (voicemail_to_email) and `voicemail-cascade.ts`
 * already name for it, in the same shape the company card writes
 * (company-voicemail.tsx): { enabled, send_to: 'person' | 'address', address,
 * attach_audio }, plus `content`, which says what the email carries.
 *
 * NEVER in `notification_settings`: the server flattens that column and keeps
 * only its four events x four channels, so anything else put there is dropped.
 *
 * WHAT IT DOES TODAY (5 Oct 2026): nothing reads the personal key. The voicemail
 * email that does go out is driven by `notification_settings.voicemail.email`
 * (the matrix's Voicemail -> Email switch), to the account email, with the
 * recording. The page says so beside the card.
 *
 * Pure. See tests/notification-prefs-test.cjs.
 */

export type VoicemailEmailContent = 'both' | 'text' | 'audio';

export interface VoicemailEmailForm {
  enabled: boolean;
  /** What the person typed; the account email unless they changed it. */
  address: string;
  content: VoicemailEmailContent;
}

export interface PersonalVoicemailNotify {
  enabled: boolean;
  send_to: 'person' | 'address';
  address: string;
  content: VoicemailEmailContent;
  attach_audio: boolean;
  [key: string]: unknown;
}

/* The same check the company card uses: the mistakes people make (no @, no
   dot, a space), leaving the rest to the mail server. */
export const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const isContent = (v: unknown): v is VoicemailEmailContent =>
  v === 'both' || v === 'text' || v === 'audio';

const asRecord = (value: unknown): Record<string, any> =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, any>) : {};

/**
 * The card's starting values.
 *
 * With nothing stored the switch starts where the live voicemail email is (the
 * matrix's Voicemail -> Email cell), so the card does not claim "off" for
 * somebody who is getting the emails today.
 */
export const readVoicemailEmailForm = (
  stored: unknown,
  accountEmail: string,
  liveEmailOn: boolean,
): VoicemailEmailForm => {
  const notify = asRecord(stored);
  const has = Object.keys(notify).length > 0;
  const own =
    notify.send_to === 'address' && typeof notify.address === 'string' ? notify.address.trim() : '';
  const content: VoicemailEmailContent = isContent(notify.content)
    ? notify.content
    : /* Older shape with only `attach_audio`: on means the recording travels. */
      notify.attach_audio === false
      ? 'text'
      : 'both';
  return {
    enabled: has ? notify.enabled === true : liveEmailOn === true,
    address: own || String(accountEmail || '').trim(),
    content,
  };
};

/** The problem with the address, or null. Only checked while the card is on. */
export const voicemailEmailProblem = (form: VoicemailEmailForm): string | null => {
  if (!form.enabled) return null;
  const address = String(form.address || '').trim();
  if (!address) return 'Enter the address voicemail emails should go to.';
  if (!EMAIL_SHAPE.test(address)) return 'That does not look like an email address.';
  return null;
};

/**
 * The value saved under `settings.voicemail_notify`.
 *
 * The account email (or an empty field) is stored as `send_to: 'person'` with
 * no address, exactly as the company card does, so a later change of account
 * email is followed rather than frozen.
 */
export const buildPersonalVoicemailNotify = (
  form: VoicemailEmailForm,
  accountEmail: string,
  stored?: unknown,
): PersonalVoicemailNotify => {
  const typed = String(form.address || '').trim();
  const account = String(accountEmail || '').trim();
  const isAccount = !typed || (!!account && typed.toLowerCase() === account.toLowerCase());
  const content = isContent(form.content) ? form.content : 'both';
  return {
    ...asRecord(stored),
    enabled: form.enabled === true,
    send_to: isAccount ? 'person' : 'address',
    address: isAccount ? '' : typed,
    content,
    attach_audio: content !== 'text',
  };
};
