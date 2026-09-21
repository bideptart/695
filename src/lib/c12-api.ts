/* Is the C12 service half on the server this screen is talking to?
 *
 * WHY A SCREEN ASKS AT ALL
 *
 * The API and this app are deployed separately, and the API is deployed as
 * hand-patched compiled output. So a build of this app will meet servers that
 * have the C12 routes and servers that do not, and it cannot tell which from
 * its own version number.
 *
 * A screen that guesses gets one of two failures. Guess present, and a control
 * looks live and the save dies in a 404 an admin cannot act on. Guess absent,
 * and a feature that shipped stays greyed out under a label saying it is
 * coming. So it asks once per page load, and the answer decides whether the
 * control saves for real or keeps today's honest read-only label.
 *
 * THE PROBE IS A READ. The company caller-ID name GET changes nothing, needs
 * the same sign-in as the rest of the page, and its 404 is the answer. A probe
 * that had to write would be a probe nobody could safely run.
 *
 * A NETWORK FAILURE READS AS ABSENT, ON PURPOSE. A screen that understates
 * itself is a screen somebody reloads. The other way round is a control that
 * lies.
 */

import {
  c12GetCompanyCallerIdName,
  c12SaveCompanyCallerIdName,
  c12SaveNumberCallerIdName,
  c12NextFreeExtension,
  c12SetPersonManager,
} from '@/services/api';

export interface C12Availability {
  /** True only when the server answered the probe. */
  present: boolean;
  reason: 'present' | 'not_deployed' | 'unreachable';
}

/** The label a control wears until the service is there. Kept in one place so
    the screens cannot each write a softer version of it. */
export const NOT_YET_LABEL = 'Available after the next release';

export const C12_AVAILABILITY_QUERY_KEY = ['c12Availability'];

/* Remembered for the life of the page: routes do not appear while somebody is
   looking at a screen, and a probe per control would be a probe per render. */
let cached: C12Availability | null = null;

/**
 * Ask the server once whether the C12 routes are there.
 *
 * A 404 or a 501 is a clear "not deployed". A 401 or 403 is NOT: the caller is
 * signed in and the route plainly exists, this role just may not read the
 * setting - so it counts as present, and what the admin then sees is the
 * ordinary permission refusal, which is the truthful thing to show them.
 */
export async function probeC12(): Promise<C12Availability> {
  if (cached) return cached;
  try {
    await c12GetCompanyCallerIdName();
    cached = { present: true, reason: 'present' };
  } catch (error: any) {
    const status = Number(error?.response?.status ?? error?.status);
    if (status === 404 || status === 501) {
      cached = { present: false, reason: 'not_deployed' };
    } else if (status === 401 || status === 403) {
      cached = { present: true, reason: 'present' };
    } else {
      cached = { present: false, reason: 'unreachable' };
    }
  }
  return cached;
}

/** For tests, and for a page that genuinely wants to ask again. */
export const resetC12Probe = (): void => {
  cached = null;
};

/** The company name the SWITCH would use, as the server has it. */
export async function readCompanyCallerIdName(): Promise<{ name: string; source: string }> {
  const response: any = await c12GetCompanyCallerIdName();
  const data = response?.data?.data ?? response?.data ?? {};
  return { name: String(data.name ?? ''), source: String(data.source ?? 'none') };
}

export const writeCompanyCallerIdName = (name: string) => c12SaveCompanyCallerIdName({ name });

export const writeNumberCallerIdName = (uuid: string, name: string) =>
  c12SaveNumberCallerIdName(uuid, { name });

export async function readNextFreeExtension(office?: string | null): Promise<string | null> {
  const response: any = await c12NextFreeExtension(office ?? undefined);
  return response?.data?.data?.extension ?? null;
}

export const writePersonManager = (uuid: string, manager_uuid: string | null) =>
  c12SetPersonManager(uuid, { manager_uuid });
