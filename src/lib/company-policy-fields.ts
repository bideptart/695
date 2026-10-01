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
  /* CA-B6, 24 Sep. Five new rows, same engine, same default/lock shape as the
     eight above. None is in the deployed server registry and none is acted on
     by anything yet - see ENFORCEMENT in company-supervision-policy.ts, which
     is the honesty gate a screen must ask before it lets one of these look
     like a working control. */
  barge_announce: 'barge_announce.override',
  recording_direction: 'recording_direction.override',
  recording_pause_allowed: 'recording_pause_allowed.override',
  recording_on_conference: 'recording_on_conference.override',
  external_transfer_scope: 'external_transfer_scope.override',
} as const;

export type PolicyField = keyof typeof POLICY_FIELDS;
