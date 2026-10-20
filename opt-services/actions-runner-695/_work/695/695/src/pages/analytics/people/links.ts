/*
 * Addresses of the People area, in one place so every page that names a
 * person (Calls & presence, Agents, Workforce, Monitoring, a call's details)
 * links to the same report:
 *
 *   /analytics/people                      everyone in the viewer's scope
 *   /analytics/people/<userUuid>?tab=…     one person's own reports
 *
 * Tabs: today (the default, left out of the address), calls, voicemail
 * (voicemail and recordings), performance, queues, workforce, activity
 * (sign-ins and devices), quality (quality and coaching), messages (SMS, fax
 * and inbox conversations), campaigns, captain, meetings. Older addresses keep
 * working: every tab id used before is still a tab, and the words people may
 * have typed for the new ones (recordings, coaching, sign-ins, sms...) lead to
 * the tab that holds them. The date range rides in the same address as on
 * every Analytics page (useAnalyticsRange).
 */

export const PEOPLE_PATH = '/analytics/people';

export const PERSON_TABS = [
  'today',
  'calls',
  'voicemail',
  'performance',
  'queues',
  'workforce',
  'activity',
  'quality',
  'messages',
  'campaigns',
  'captain',
  'meetings',
] as const;
export type PersonTab = (typeof PERSON_TABS)[number];

/** Other names a tab answers to in an address. */
export const PERSON_TAB_ALIASES: Record<string, PersonTab> = {
  recordings: 'voicemail',
  voicemails: 'voicemail',
  coaching: 'quality',
  scorecard: 'quality',
  'sign-ins': 'activity',
  signins: 'activity',
  presence: 'activity',
  sessions: 'activity',
  sms: 'messages',
  fax: 'messages',
  inbox: 'messages',
  conversations: 'messages',
  campaign: 'campaigns',
  copilot: 'captain',
  schedule: 'workforce',
  'time-off': 'workforce',
};

export const personTabOf = (tab?: string | null): PersonTab | null => {
  if (!tab) return null;
  if ((PERSON_TABS as readonly string[]).includes(tab)) return tab as PersonTab;
  return PERSON_TAB_ALIASES[tab] || null;
};

/** One person's report page, optionally opened on a tab. */
export const personPath = (userUuid: string, tab?: string): string => {
  const base = `${PEOPLE_PATH}/${encodeURIComponent(userUuid)}`;
  const t = personTabOf(tab);
  return t && t !== 'today' ? `${base}?tab=${t}` : base;
};
