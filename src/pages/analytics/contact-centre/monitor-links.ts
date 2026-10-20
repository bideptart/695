/*
 * Where a person's name on Monitoring leads: their page under Analytics ›
 * People. That page (and src/pages/analytics/people/links.ts, which exports
 * the same helper) is built separately; this copy has the same signature and
 * builds the same address, so the two can be swapped without touching the
 * callers: /analytics/people/:userUuid, with an optional ?tab=.
 */
export const personPath = (userUuid: string, tab?: string) =>
  `/analytics/people/${encodeURIComponent(userUuid)}${tab ? `?tab=${encodeURIComponent(tab)}` : ''}`;
