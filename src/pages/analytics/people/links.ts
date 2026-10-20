/*
 * Addresses of the People area, in one place so every page that names a
 * person (Calls & presence, Agents, Workforce, Monitoring, a call's details)
 * links to the same report:
 *
 *   /analytics/people                      everyone in the viewer's scope
 *   /analytics/people/<userUuid>?tab=…     one person's own reports
 *
 * Tabs: today (the default, left out of the address), calls, performance,
 * queues, workforce, quality, messages, captain, meetings. The date range
 * rides in the same address as on every Analytics page (useAnalyticsRange).
 */

export const PEOPLE_PATH = '/analytics/people';

export const PERSON_TABS = ['today', 'calls', 'performance', 'queues', 'workforce', 'quality', 'messages', 'captain', 'meetings'] as const;
export type PersonTab = (typeof PERSON_TABS)[number];

/** One person's report page, optionally opened on a tab. */
export const personPath = (userUuid: string, tab?: string): string => {
  const base = `${PEOPLE_PATH}/${encodeURIComponent(userUuid)}`;
  return tab && tab !== 'today' && (PERSON_TABS as readonly string[]).includes(tab) ? `${base}?tab=${tab}` : base;
};
