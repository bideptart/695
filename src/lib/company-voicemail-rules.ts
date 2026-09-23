/* Every voicemail rule a company has, in one list.
 *
 * The rules were real but lived on four screens - Policies, Greetings, the PIN
 * rollout and a Voicemail page that was taken off the Company menu - so from
 * Phone rules it looked as though the company had no voicemail rules at all.
 * Established business phone systems keep them in one place. This does not move
 * them: two editors over one stored key is how one screen comes to overwrite
 * another. It reads what is saved and says where each one is changed.
 *
 * Pure, so the wording can be tested without a browser.
 */

export interface VoicemailRuleSummary {
  id: 'greeting' | 'max_length' | 'pin_minimum' | 'pin_rollout' | 'retention' | 'new_people_text';
  label: string;
  /* What is saved today, in words. */
  value: string;
  /* What acts on it, so nobody waits on the wrong system. */
  actedOnBy: string;
  editLabel: string;
  editPath: string;
}

const asObject = (raw: any): Record<string, any> => {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }
  return typeof raw === 'object' ? raw : {};
};

const wholeNumber = (raw: any): number | null => {
  const n = Number(raw);
  return raw !== null && raw !== '' && raw !== undefined && Number.isFinite(n) && n > 0
    ? Math.round(n)
    : null;
};

export const describeRetention = (stored: any): string => {
  const days = wholeNumber(stored?.days);
  if (stored?.mode === 'days' && days) return `Deleted after ${days} day${days === 1 ? '' : 's'}`;
  if (stored?.mode === 'immediate') return 'Not kept';
  return 'Kept until somebody deletes them';
};

/* Stored as { enabled, label, value } beside the rule flags. Only a greeting that
   is switched on AND names a recording is the company's own; flags alone are not. */
const hasOwnGreeting = (greetings: Record<string, any>): boolean => {
  const entry = greetings?.voicemail;
  return entry?.enabled === true && typeof entry?.value === 'string' && entry.value.trim() !== '';
};

export const summariseVoicemailRules = (companyDefaults: any): VoicemailRuleSummary[] => {
  const settings = asObject(companyDefaults?.settings);
  const greetings = asObject(companyDefaults?.greetings);
  const voicemail = settings?.company_policies?.voicemail || {};
  const retention = settings?.company_policies?.data_retention || {};

  const minutes = wholeNumber(voicemail?.max_message_minutes);
  const pin = wholeNumber(voicemail?.min_pin_length);

  return [
    {
      id: 'greeting',
      label: 'Voicemail greeting',
      value: hasOwnGreeting(greetings) ? 'Your own recording' : 'The standard greeting',
      actedOnBy: 'Played by the phone system before the tone.',
      editLabel: 'Open Greetings',
      editPath: '/admin-settings/company/greetings',
    },
    {
      id: 'max_length',
      label: 'Longest message a caller can leave',
      value: minutes
        ? `${minutes} minute${minutes === 1 ? '' : 's'}`
        : 'Not set — 5 minutes, the phone system’s own limit',
      actedOnBy: 'The phone system stops the recording at this length.',
      editLabel: 'Open Policies',
      editPath: '/admin-settings/company/policies',
    },
    {
      id: 'pin_minimum',
      label: 'Shortest voicemail PIN allowed',
      value: pin ? `${pin} digits` : 'Not set — 4 digits',
      actedOnBy: 'Checked when a person saves a new PIN.',
      editLabel: 'Open Policies',
      editPath: '/admin-settings/company/policies',
    },
    {
      id: 'pin_rollout',
      label: 'Who still has no PIN, or one that is too short',
      value: 'See the list',
      actedOnBy: 'A report; it changes nothing by itself.',
      editLabel: 'Open PIN rollout',
      editPath: '/admin-settings/company/voicemail-pin-rollout',
    },
    {
      id: 'retention',
      label: 'How long messages are kept',
      value: describeRetention(retention?.voicemails),
      actedOnBy: 'A nightly clean-up deletes what is past its date.',
      editLabel: 'Open Policies',
      editPath: '/admin-settings/company/policies',
    },
    {
      id: 'new_people_text',
      label: 'New people start with voicemail to text',
      value: voicemail?.transcription_default === true ? 'On' : 'Off',
      actedOnBy: 'Applied once, when a person is created.',
      editLabel: 'Open Policies',
      editPath: '/admin-settings/company/policies',
    },
  ];
};
