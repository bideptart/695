/* POLICY_FIELDS lives in its own file so nothing has to import company-policy
   to read it. company-policy imports company-rule-flags, and company-rule-flags
   needs this map; when both imported each other, a build that put them in one
   chunk ran the rule-flags code before this map existed -
   "Cannot access 'k' before initialization" - and every page that loads it
   (Contacts, among others) fell to the error screen. company-policy re-exports
   both names, so existing imports are unchanged. */
/* The settings a company rule can be set on, and where the flag sits in the
   stored record. Keys are the names callers use; paths are what the company page
   writes. Anything absent from this map is not governed and stays editable. */
export const POLICY_FIELDS = {
  voicemail: 'voicemail_pin.override',
  recording: 'recording.override',
  transcription: 'transcription.override',
  ai_call_monitoring: 'ai_call_monitoring.override',
  display_number: 'display_number.override',
  business_hours: 'operational_hours.override',
  regional: 'operational_hours.regional.override',
  role: 'role.override',
} as const;

export type PolicyField = keyof typeof POLICY_FIELDS;
