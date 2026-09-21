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
  c12CheckExtension,
  c12SetExtension,
  c12SetPersonManager,
  c12SearchManagers,
  c12PeopleByManager,
  c12ExtensionPool,
  c12SaveOfficeRange,
  c12MakeDefaultOffice,
  c12ContactCentreLicences,
  c12CheckRoster,
  c12Rooms,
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

/* ---- Reading an answer out of the envelope -------------------------------- */

/**
 * The payload out of default-api's success envelope.
 *
 * BaseController.sendSuccess wraps everything as
 * `{ success, data: { message, result } }`, so the payload is TWO levels down,
 * not one. Reading `response.data.data` gets `{ message, result }` - an object
 * with none of the fields asked for, and every read of it comes back
 * `undefined` with no error anywhere. That is what this function exists to
 * stop happening again; tests/c12-api-test.cjs holds it to the real shape.
 *
 * The `?? envelope.data ?? envelope` tail is for the routes that answer
 * without the wrapper, so a screen never has to know which kind it called.
 */
export function c12Payload(response: any): any {
  const envelope = response?.data ?? response ?? {};
  return envelope?.data?.result ?? envelope?.result ?? envelope?.data ?? envelope;
}

/* ---- Reading a refusal ----------------------------------------------------- */

/** 409: the request was fine and the world is in the way. Retyping will not
    help - somebody has to give up an extension, or name a successor. */
export const isC12Conflict = (error: any): boolean =>
  Number(error?.response?.status ?? error?.status) === 409;

/** 422: the value itself is not allowed, and the fix is in the field. */
export const isC12Invalid = (error: any): boolean =>
  Number(error?.response?.status ?? error?.status) === 422;

/** The route is not on this server. A screen keeps its read-only label. */
export const isC12Absent = (error: any): boolean =>
  [404, 501].includes(Number(error?.response?.status ?? error?.status));

/** The refusal code the server sent: IN_USE, CYCLE, NO_SUCCESSOR and so on. */
export const c12RefusalCode = (error: any): string | null => {
  const data = error?.response?.data?.data ?? null;
  const code = data?.code ?? null;
  return code ? String(code) : null;
};

/** Who already holds the extension, when the server said so. */
export const c12RefusalHolder = (error: any): { kind: string; name: string; extension: string } | null => {
  const holder = error?.response?.data?.data?.holder ?? null;
  if (!holder) return null;
  return {
    kind: String(holder.kind ?? ''),
    name: String(holder.name ?? ''),
    extension: String(holder.extension ?? ''),
  };
};

/**
 * The sentence to put in front of the admin.
 *
 * The server's own message is preferred over anything written here, because
 * the server and the screens read the SAME decision modules and refuse in the
 * same words. A fallback that paraphrased would be a second wording of a rule
 * that has one.
 */
export function describeC12Error(error: any, fallback: string): string {
  const fromServer = error?.response?.data?.message ?? error?.response?.data?.data?.message;
  if (fromServer) return String(fromServer);
  const status = Number(error?.response?.status ?? error?.status);
  if (!status) return 'Could not reach the server. Nothing was changed. Check your connection and try again.';
  return `${fallback} (${status})`;
}

/* ---- The caller-ID name ---------------------------------------------------- */

/** The company name the SWITCH would use, as the server has it. */
export async function readCompanyCallerIdName(): Promise<{ name: string; source: string }> {
  const data = c12Payload(await c12GetCompanyCallerIdName());
  return { name: String(data?.name ?? ''), source: String(data?.source ?? 'none') };
}

export const writeCompanyCallerIdName = (name: string) => c12SaveCompanyCallerIdName({ name });

export const writeNumberCallerIdName = (uuid: string, name: string) =>
  c12SaveNumberCallerIdName(uuid, { name });

/* ---- Extensions ------------------------------------------------------------ */

export async function readNextFreeExtension(office?: string | null): Promise<string | null> {
  const data = c12Payload(await c12NextFreeExtension(office ?? undefined));
  const extension = data?.extension;
  return extension ? String(extension) : null;
}

export interface ExtensionVerdict {
  ok: boolean;
  code?: string;
  message?: string;
  holder?: { kind: string; name: string; extension: string } | null;
  /** True when a source could not be read, so the answer is a guess. */
  partial?: boolean;
}

/**
 * Is this extension free? ADVISORY - the server answers 200 with `ok: false`
 * while somebody is still typing. The refusal that decides anything is the one
 * on the save.
 */
export async function checkExtension(input: {
  extension: string;
  site_uuid?: string | null;
  ignore_uuid?: string | null;
}): Promise<ExtensionVerdict> {
  const data = c12Payload(await c12CheckExtension(input));
  return {
    ok: data?.ok === true,
    code: data?.code ? String(data.code) : undefined,
    message: data?.message ? String(data.message) : undefined,
    holder: data?.holder ?? null,
    partial: data?.partial === true,
  };
}

export const writePersonExtension = (
  user_uuid: string,
  extension: string,
  site_uuid?: string | null,
) => c12SetExtension(user_uuid, { extension, site_uuid: site_uuid ?? null });

export interface ExtensionPool {
  pool: { start: string; end: string } | null;
  offices: { site_uuid: string; name: string; prefix?: string | null; range_start?: string | null; range_end?: string | null }[];
}

export async function readExtensionPool(): Promise<ExtensionPool> {
  const data = c12Payload(await c12ExtensionPool());
  return {
    pool: data?.pool ?? null,
    offices: Array.isArray(data?.offices) ? data.offices : [],
  };
}

export const writeOfficeExtensionRange = (
  site_uuid: string,
  body: { name?: string; prefix?: string | null; range_start?: string | null; range_end?: string | null },
) => c12SaveOfficeRange(site_uuid, body);

/* ---- The manager line ------------------------------------------------------ */

export interface ManagerCandidate {
  uuid: string;
  name: string;
  email: string | null;
  status: string | null;
  is_current: boolean;
}

/**
 * Who this ONE person may report to, narrowed by what was typed.
 *
 * The server has already applied the same rules the save applies - same
 * company, not themselves, no loop, nobody suspended - so every name offered
 * is one the save will take. The picker filters nothing of its own: two
 * filters is two places for them to disagree.
 */
export async function searchManagers(
  person: string,
  q: string,
  limit = 20,
): Promise<{ candidates: ManagerCandidate[]; total: number; truncated: boolean }> {
  const data = c12Payload(await c12SearchManagers({ person, q, limit }));
  return {
    candidates: Array.isArray(data?.candidates) ? data.candidates : [],
    total: Number(data?.total ?? 0),
    truncated: data?.truncated === true,
  };
}

export const writePersonManager = (uuid: string, manager_uuid: string | null) =>
  c12SetPersonManager(uuid, { manager_uuid });

export interface ManagerGroupRow {
  manager_uuid: string | null;
  label: string;
  people: { uuid: string; name: string; status?: string | null }[];
}

export async function readPeopleByManager(): Promise<{
  groups: ManagerGroupRow[];
  unassigned_label: string;
  total: number;
}> {
  const data = c12Payload(await c12PeopleByManager());
  return {
    groups: Array.isArray(data?.groups) ? data.groups : [],
    unassigned_label: String(data?.unassigned_label ?? 'Unassigned'),
    total: Number(data?.total ?? 0),
  };
}

/* ---- Offices --------------------------------------------------------------- */

export const makeDefaultOffice = (site_uuid: string) => c12MakeDefaultOffice(site_uuid);

/* ---- Contact-centre licences and rooms ------------------------------------- */

export async function readContactCentreLicences(): Promise<{
  summary: string;
  used: number;
  licensed: number | null;
}> {
  const data = c12Payload(await c12ContactCentreLicences());
  return {
    summary: String(data?.summary ?? ''),
    used: Number(data?.used ?? 0),
    licensed: data?.licensed == null ? null : Number(data.licensed),
  };
}

export interface RosterVerdict {
  ok: boolean;
  message?: string;
  code?: string;
  used?: number;
  licensed?: number | null;
  link?: string;
  summary?: string;
}

/**
 * Would this roster be allowed? Asked while the picker is open so the refusal
 * arrives before somebody has arranged forty people and pressed Save.
 *
 * The SAVE is still gated on the server: this is a preview of that decision,
 * never a replacement for it.
 */
export async function checkRoster(queue_uuid: string | null, user_uuids: string[]): Promise<RosterVerdict> {
  try {
    const data = c12Payload(await c12CheckRoster({ queue_uuid, user_uuids }));
    return { ok: data?.ok !== false, ...data };
  } catch (error: any) {
    if (isC12Conflict(error) || isC12Invalid(error)) {
      /* The refusal's fields are at data.data; the sentence is at data.message
         with data.data.message behind it, the same two places describeC12Error
         reads. `message` is set AFTER the spread so the order cannot decide it. */
      const body = error?.response?.data ?? {};
      const payload = body?.data ?? {};
      return { ok: false, ...payload, message: String(body.message ?? payload.message ?? '') };
    }
    throw error;
  }
}

export interface RoomDeviceRow {
  uuid: string;
  label: string;
  sip_username: string;
  site_uuid: string | null;
  user_uuid: string | null;
}

export async function readRooms(office?: string | null): Promise<RoomDeviceRow[]> {
  const data = c12Payload(await c12Rooms(office ?? null));
  return Array.isArray(data?.rooms) ? data.rooms : [];
}
