/* What a phone number is called, and which line it belongs to.
 *
 * A number on its own tells an agent nothing. Three numbers ring the same
 * support line — one printed on invoices, one on the website, one on a
 * partner's contract — and when a transferred call arrives the agent sees only
 * digits. Established phone systems answer this with a *label*: a few words
 * written beside the number. Their numbers table reads PHONE NUMBER · LABEL ·
 * TYPE rather than a column of digits.
 *
 * The label nearly exists here already, and the way it half-exists is the whole
 * reason this module is needed.
 *
 *   The number row has a `did_name` column. It is returned in every list
 *   response, searched on, sorted on, and rendered under the number on two
 *   screens. It is written once, when the number is bought.
 *
 *   Nothing can change it afterwards. The handler that would
 *   (default-api `controllers/DID/DidController.js:230`) is written, correct
 *   and never bound to a route — `routers/didRoute.js:17` destructures
 *   seventeen controller methods and `update` is not one of them. There is no
 *   PATCH or PUT on a number anywhere in the API.
 *
 *   Meanwhile the Set Forwarding drawer shows a field called "Name" and sends
 *   it as `forward_call_actions.did_info.did_name`. The endpoint that receives
 *   it (`DidController.js:596-604`) writes the JSON blob and lifts `did_info.site`
 *   out into the `site_uuid` column — and ignores `did_name` entirely. So an
 *   admin can type a name, save, and watch the list carry on showing the old
 *   one. The field has never worked.
 *
 * So the label lives in the blob, and this module reads it back from there.
 * That is a real server-side write on a live endpoint, shared by everyone on
 * the account — not a per-device note — but it comes with limits that the
 * screens using it have to state rather than hide:
 *
 *   it is cleared by Remove forwarding and by Release, because both null the
 *   whole `forward_call_actions` column;
 *
 *   it does not reach the softphone or call history, which read the `did_name`
 *   column and the call record's own copy of it;
 *
 *   a number with no call handling at all cannot hold one — see `canEditLabel`.
 *
 * Labels are capped at 30 characters and reject angle brackets for one reason:
 * that is exactly what `did_numbers.did_name` is (`VARCHAR(30)`, rejected by
 * the server's HTML check). The day somebody binds that one route, every label
 * written here moves into the column unchanged. Writing longer ones now would
 * mean truncating them later.
 *
 * Grouping is here for a related gap. The product has no notion of "the numbers
 * on this line": a department is not stored holding a list of numbers — each
 * number stores where it forwards, and the line is whatever they all point at.
 * Reading that backwards is the only way to show a line's numbers together, and
 * it is a pure function of the number list.
 */

import { FORWARD_TYPES } from '@/constants/forwarding-consts';

/** `did_numbers.did_name` is VARCHAR(30). Matching it keeps labels portable. */
export const LABEL_MAX_LENGTH = 30;

/** `forward_call_actions` arrives as a JSON string, or already parsed, or absent. */
export const parseActions = (raw: unknown): any => {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  try {
    const parsed = JSON.parse(String(raw));
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
};

/**
 * A label as it will be stored.
 *
 * Whitespace is collapsed so "Main  desk" and "Main desk" are one label rather
 * than two that look identical in a table. Control characters go because the
 * label is rendered into a cell and read out in a handover.
 */
export const normaliseLabel = (raw: unknown): string =>
  String(raw ?? '')
    /* Deliberate: a label typed with a newline in it, or pasted out of a
       spreadsheet, must become one line rather than break the cell. */
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * Why a label cannot be saved, for the message under the input.
 *
 * An empty label is valid — it is how you clear one. Angle brackets are refused
 * here rather than at save time because the server refuses them too, and a
 * rejection you can see while typing beats one you get after pressing Save.
 */
export const checkLabel = (raw: unknown): { ok: boolean; reason?: string } => {
  const label = normaliseLabel(raw);
  if (label.length > LABEL_MAX_LENGTH) {
    return { ok: false, reason: `Keep it to ${LABEL_MAX_LENGTH} characters or fewer.` };
  }
  if (/[<>]/.test(label)) {
    return { ok: false, reason: 'Angle brackets are not allowed in a label.' };
  }
  return { ok: true };
};

/**
 * The label to show for a number.
 *
 * The blob wins over the column because the blob is the only one anybody can
 * change: a number bought as "Main DID" and since labelled "Accounting
 * voicemail" must read as the latter. The column is the fallback so numbers
 * nobody has renamed still show the name they were bought with.
 */
export const labelOf = (did: any): string => {
  const fromActions = parseActions(did?.forward_call_actions)?.did_info?.did_name;
  return normaliseLabel(fromActions) || normaliseLabel(did?.did_name);
};

/**
 * Local / Toll free / Fax — the three the reference table shows.
 *
 * Fax is not a value of `did_type`; it is a separate boolean on the row. Read
 * `did_type` alone and a fax line reads "Local", which is true of the number
 * and useless to the person reading the table.
 */
const DID_TYPE_NAMES: Record<string, string> = {
  L: 'Local',
  N: 'National',
  T: 'Toll free',
  M: 'Mobile',
};

/**
 * Whether this number is a fax line.
 *
 * A fax line is a different thing from the numbers around it in the list, and
 * every rule in this file that is about CALLS has to ask this first. It is
 * bought for one person - "the line is the licence" - it carries faxes to that
 * person's Inbox, and it takes no calls at all. So it has no call handling, and
 * that absence is how it is meant to be: a fax line with no routing is not a
 * number somebody forgot to set up.
 *
 * Read strictly rather than by truthiness. The column is a tinyint, and
 * depending on who serialises it a row arrives carrying true, 1 or "1" - or
 * "0", which is truthy and is not a fax line.
 */
export const isFaxLine = (did: any): boolean => {
  const flag = did?.is_fax_enabled;
  return flag === true || flag === 1 || flag === '1' || flag === 'true';
};

/**
 * A person's numbers without their fax lines.
 *
 * A fax line is a number of theirs, so the two places a person's numbers come
 * from - `POST /api/did/user-assigned` and `assigned_did` on a person record -
 * list it with the rest. Left in, somebody's fax line is offered as the number
 * they call or text from.
 *
 * Since the third round of fax work the server marks the row
 * (`is_fax_enabled`, docs/FAX-ROUND-3.md F1), and a row that carries the mark
 * is taken out on it. That is the only way to tell when an admin is looking at
 * SOMEBODY ELSE's numbers - their caller ID, the numbers that ring them. For
 * the signed-in person there is a second way, which also covers a server that
 * does not send the mark yet: their own fax lines, from the fax endpoint
 * (`faxLines`), compared by their digits.
 */
export const withoutFaxLines = <T,>(numbers: T[] | null | undefined, faxLines: any[] | null | undefined = []): T[] => {
  const digitsOf = (value: unknown): string => String(value ?? '').replace(/\D/g, '');
  const fax = new Set(
    (faxLines || [])
      .map((line: any) => digitsOf(line?.did_number ?? line?.number ?? line?.phone_number))
      .filter(Boolean),
  );
  return (numbers || []).filter(
    (row: any) => !isFaxLine(row) && !fax.has(digitsOf(row?.did_number ?? row?.number) || '-'),
  );
};

/**
 * Is there a number here that could be the company's main number?
 *
 * The main number is the caller ID the switch presents and the home country
 * for the calling rules, so only a number that makes calls can be it. A fax
 * line cannot. This is what the "No main number is set" prompt on Numbers
 * asks before telling somebody to pick one: a company whose only number is a
 * fax line has nothing to pick, and no row with a star to pick it with.
 */
export const anyNumberCouldBeMain = (numbers: unknown): boolean =>
  Array.isArray(numbers) && numbers.some((row) => Boolean(row) && !isFaxLine(row));

export const numberTypeOf = (did: any): string => {
  if (isFaxLine(did)) return 'Fax';
  const key = String(did?.did_type ?? '')
    .trim()
    .toUpperCase();
  return DID_TYPE_NAMES[key] ?? '--';
};

/**
 * What a number can do, as recorded on the row.
 *
 * Three answers, not two. The carrier tells us a number's capabilities when we
 * buy it and the platform does not currently store them, so `features` is empty
 * on every number on the account. Read as a boolean, that empty column becomes
 * the word "No" in a table — which is a claim, and a false one: we have not been
 * told the number cannot text, we have simply never recorded whether it can.
 *
 * "Unknown" is the honest third answer, and it is the one that tells a reader
 * something is missing rather than quietly asserting a capability is absent.
 */
export type Capability = 'yes' | 'no' | 'unknown';

/**
 * The feature list on a row, or null when nothing was recorded.
 *
 * Parsed defensively for the same reason `parseActions` is: the column is sent
 * as a JSON array by the list endpoint but arrives as a string from some
 * callers, and an empty array is a genuine "we asked and it has none" while an
 * absent column is "nobody ever asked".
 */
const featureList = (did: any): string[] | null => {
  const raw = did?.features;
  if (raw === null || raw === undefined || raw === '') return null;
  if (Array.isArray(raw)) return raw.map((f: unknown) => String(f));
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.map((f: unknown) => String(f)) : null;
    } catch {
      return null;
    }
  }
  return null;
};

/** Whether anything at all is known about what this number can do. */
export const hasRecordedCapability = (did: any): boolean => recordedFeatures(did) !== null;

/* What each recorded feature is called on screen. The four the carrier reports
   for a voice number keep the wording the number tables have always used. */
const FEATURE_NAMES: Record<string, string> = {
  sms_in: 'SMS-IN',
  sms_out: 'SMS-OUT',
  voice_in: 'VOICE-IN',
  voice_out: 'VOICE-OUT',
  fax: 'Fax',
};

/**
 * A feature's name for a reader.
 *
 * A key nobody has named yet is still shown, tidied into words, rather than
 * dropped. That is the whole lesson of this function - see `recordedFeatures`.
 */
export const featureName = (key: unknown): string => {
  const raw = String(key ?? '').trim();
  const known = FEATURE_NAMES[raw.toLowerCase()];
  if (known) return known;
  const words = raw.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : '';
};

export type RecordedFeature = { key: string; name: string };

/**
 * Every feature recorded for this number, named - or null when nothing is.
 *
 * The Features column used to keep only the features it had an icon for, and
 * print "None" when that left nothing. The icon table knows four voice and
 * text features. So the first fax line, whose row says `features: ["fax"]`,
 * was listed as having none: a recorded feature was thrown away for want of a
 * picture, and the screen then reported its absence as a fact about the number.
 *
 * So nothing recorded is ever dropped here. Whether a feature has an icon is
 * the table's business; whether the number has the feature is not.
 *
 * Three answers, as with `Capability`:
 *   null        nobody recorded anything             -> "Not recorded"
 *   []          recorded, and the number has none    -> "None"
 *   [ ... ]     what it has
 *
 * A fax line always has Fax, whatever its `features` column holds. Being a fax
 * line is itself the record - `is_fax_enabled` is what every fax rule on the
 * platform reads - so a line bought before the column was filled in must not
 * read "Not recorded" beside a badge that says FAX.
 */
export const recordedFeatures = (did: any): RecordedFeature[] | null => {
  const listed = featureList(did);
  const keys = (listed ?? []).map((key) => key.trim()).filter(Boolean);
  if (isFaxLine(did) && !keys.some((key) => key.toLowerCase() === 'fax')) keys.push('fax');
  if (listed === null && keys.length === 0) return null;

  const seen = new Set<string>();
  const features: RecordedFeature[] = [];
  for (const key of keys) {
    const id = key.toLowerCase();
    if (seen.has(id)) continue;
    seen.add(id);
    features.push({ key: id, name: featureName(key) });
  }
  return features;
};

/** Whether this number can carry text messages: yes, no, or nobody recorded it. */
export const smsCapability = (did: any): Capability => {
  const features = featureList(did);
  if (!features) return 'unknown';
  return features.some((f) => f === 'sms_in' || f === 'sms_out') ? 'yes' : 'no';
};

/** Whether this number can carry text messages. Treats unrecorded as not capable. */
export const isSmsCapable = (did: any): boolean => smsCapability(did) === 'yes';

/* Only these route a caller to a shared line. A number pointed at an extension
   belongs to a person, not to a line — and the reference is explicit that
   labels do not apply to direct calls to a user. */
const LINE_TYPES: string[] = [
  FORWARD_TYPES.DEPARTMENT,
  FORWARD_TYPES.QUEUE,
  FORWARD_TYPES.IVR,
  FORWARD_TYPES.AI,
];

/** How each shared-line type is named in front of a person. */
export const TYPE_WORDS: Record<string, string> = {
  DEPARTMENT: 'Department',
  QUEUE: 'Queue',
  IVR: 'Menu',
  AI: 'AI receptionist',
};

export type Line = {
  /** Stable identity for the line: its type and the id the number points at. */
  key: string;
  type: string;
  value: string;
  name: string;
};

/**
 * The shared line this number rings, or null.
 *
 * Read from business hours only. A number whose closed-hours branch points at a
 * queue does not belong to that queue — it belongs to whatever answers it
 * during the day, and grouping by the closed branch would file numbers under
 * lines nobody associates them with.
 */
/* The server's owner columns (audit row 1.11, 14 Sep 2026) in the routing
   vocabulary this module has always used. Absent on an older server. */
const OWNER_TO_ROUTE: Record<string, string> = {
  group: 'DEPARTMENT',
  queue: 'QUEUE',
  menu: 'IVR',
  ai: 'AI',
};

export const lineOf = (did: any): Line | null => {
  const hours = parseActions(did?.forward_call_actions)?.call_handling?.business_hours;
  /* The stored owner is preferred when the server sends it: it is written from
     the same routing by the model on every save, so the two agree, and it is
     what reports and the main-number logic can read without parsing a blob. The
     blob is still read for the name, and as the whole answer on older servers. */
  const ownerType = String(did?.owner_type || '').trim();
  const ownerRoute = OWNER_TO_ROUTE[ownerType];
  /* A stored owner that is not a line (a person, an outside number, a mailbox,
     nothing) settles it: the number is not on a shared line, whatever its
     closed-hours branch says. */
  if (ownerType && !ownerRoute) return null;
  const type = ownerRoute || String(hours?.type || '').trim();
  if (!LINE_TYPES.includes(type)) return null;

  const value = (ownerRoute ? String(did?.owner_uuid || '').trim() : '') || String(hours?.value || '').trim();
  if (!value) return null;

  return {
    key: `${type}:${value}`,
    type,
    value,
    name: normaliseLabel(hours?.name || hours?.label) || value,
  };
};

/** True when this number routes anywhere at all, to a line or to a person. */
export const isRouted = (did: any): boolean =>
  Boolean(parseActions(did?.forward_call_actions)?.call_handling?.business_hours?.type);

/**
 * Whether this number is one whose callers are going unanswered: it takes
 * calls, and nothing says where they go.
 *
 * This is the question behind the "Not routed" badge, and behind every count
 * of numbers that need attention. `isRouted` alone is not that question: it
 * answers "is there routing", and a fax line has none because it takes no
 * calls. Asked of the first fax line it produced a yellow NOT ROUTED badge
 * beside the blue FAX one, on a number that was working exactly as bought.
 *
 * Anything that warns about, counts or offers to fix unrouted numbers should
 * ask this, not `!isRouted`.
 */
export const needsCallHandling = (did: any): boolean => !isFaxLine(did) && !isRouted(did);

/**
 * Whether this number may be handed to a person, and if not, why not.
 *
 * A number has one owner. The switch proves it: an inbound call is resolved from
 * `forward_call_actions` alone and the assigned person is never consulted, so a
 * number that is given to somebody AND pointed at a queue rings the queue, and
 * the person is told they own a line whose calls they will never receive. Two
 * numbers on this platform are in exactly that state.
 *
 * The inline "Assign to extension" link in the numbers table already refused a
 * number that routes somewhere. The row action beside it did not, and that is
 * the door those two numbers came through.
 *
 * Toll-free is refused for a different reason: it is a company front door that
 * the caller pays nothing to use, and the established products do not offer it
 * as a destination for one person's desk.
 *
 * This is the screen's half of the rule. The server has to refuse it too — a
 * guard that only exists in the browser is a guard against honest mistakes, not
 * against a second client.
 */
export const canAssignToPerson = (did: any): LabelBlock => {
  /* A fax line is refused before anything else, and for a reason that has
     nothing to do with who should have it. The endpoint that puts a number on
     a person (`POST /api/did/assign-did/:uuid`) was written for a voice number
     being handed to somebody as their own line, and it does three other
     things in the same write: it stores call handling that rings the person's
     extension, it marks the number as one included with the plan, and it
     makes the number the person's outgoing caller ID if they have none. On a
     fax line each of those is wrong. The server refuses it for a fax line
     now; this is the screen's half of the same rule. Whose fax line it is
     changes through its own action, `POST /api/fax/reassign-line`
     (lib/number-row-actions.ts). */
  if (isFaxLine(did)) {
    return {
      ok: false,
      reason:
        'A fax line is not a call number, so it is not assigned as one. Use Assign fax line or Reassign fax line on its row.',
    };
  }

  const type = String(did?.did_type ?? '')
    .trim()
    .toUpperCase();
  if (type === 'T') {
    return {
      ok: false,
      reason:
        'A toll-free number is a company line. Point it at a menu, a queue or a group rather than one person.',
    };
  }

  const line = lineOf(did);
  if (line) {
    const word = TYPE_WORDS[line.type] || 'shared line';
    return {
      ok: false,
      reason: `This number already rings ${line.name} (${word}). A number goes to one place: remove its call handling first, or give the person a different number.`,
    };
  }

  return { ok: true };
};

export type LabelBlock = { ok: true } | { ok: false; reason: string };

/**
 * Whether this number's label can be changed, and if not, why not.
 *
 * A number with no call handling is refused, and this is the rule worth being
 * careful about. Its label would have to be written into a `forward_call_actions`
 * blob that does not exist yet — and three separate places read "this row has a
 * blob" as "this number is in use". Labelling an unused number would drop it out
 * of Unused numbers, take away its Set Forwarding action, and — the one that
 * costs money — make it unreleasable, because Release is blocked on exactly that
 * field. A label is not worth making a number unreturnable.
 *
 * The reason is handed back rather than the control being quietly hidden: "there
 * is no Edit label here" and "this number cannot have a label yet" look
 * identical on screen, and only one of them is something the reader can fix.
 */
export const canEditLabel = (did: any): LabelBlock => {
  if (!did?.uuid) return { ok: false, reason: 'This number has no record to save against.' };
  if (!parseActions(did?.forward_call_actions)) {
    return {
      ok: false,
      reason:
        'Point this number somewhere first. A number with no call handling has nowhere to keep a label.',
    };
  }
  return { ok: true };
};

export type LabelPatch = { uuid: string; forward_call_actions: Record<string, unknown> };

/**
 * The request that changes only the label.
 *
 * The stored routing object is spread back verbatim — nothing in it is read,
 * re-derived or defaulted. That matters because the endpoint replaces the whole
 * column with what it is sent: rebuilding the object through the forwarding
 * form instead would quietly drop every field the form does not know about.
 *
 * `site` is carried across because the receiving handler lifts `did_info.site`
 * into the `site_uuid` column, so a `did_info` block sent without it would move
 * the number out of its site as a side effect of renaming it. When there is no
 * site to carry, the key is left out entirely rather than sent empty.
 *
 * Returns null when the number cannot be labelled, so a caller that forgets
 * `canEditLabel` still cannot write a routing blob onto an unrouted number.
 */
export const buildLabelPatch = (did: any, rawLabel: unknown): LabelPatch | null => {
  if (!canEditLabel(did).ok) return null;
  if (!checkLabel(rawLabel).ok) return null;

  const actions = parseActions(did?.forward_call_actions);
  const site = actions?.did_info?.site || did?.site_uuid || '';

  return {
    uuid: String(did.uuid),
    forward_call_actions: {
      ...actions,
      did_info: {
        did_name: normaliseLabel(rawLabel),
        ...(site ? { site } : {}),
      },
    },
  };
};

export type LineGroup = {
  line: Line;
  numbers: any[];
};

/**
 * Numbers gathered under the line each one rings, busiest line first.
 *
 * Numbers within a group keep the order they arrived in, so the first is the
 * one an agent thinks of as the line's number. "Primary" is that position, not
 * a stored flag — the platform has no such flag — and this is the only place
 * that decides it.
 */
export const groupByLine = (dids: any[]): LineGroup[] => {
  const groups = new Map<string, LineGroup>();

  for (const did of Array.isArray(dids) ? dids : []) {
    const line = lineOf(did);
    if (!line) continue;
    const existing = groups.get(line.key);
    if (existing) existing.numbers.push(did);
    else groups.set(line.key, { line, numbers: [did] });
  }

  return [...groups.values()].sort(
    (a, b) => b.numbers.length - a.numbers.length || a.line.name.localeCompare(b.line.name),
  );
};

/** Everything `groupByLine` leaves out: numbers ringing a person, or nothing. */
export const numbersWithoutLine = (dids: any[]): any[] =>
  (Array.isArray(dids) ? dids : []).filter((did) => !lineOf(did));

/** Matches a group against the search box: the line's name, or any of its numbers. */
export const matchesLineSearch = (group: LineGroup, query: string): boolean => {
  const needle = normaliseLabel(query).toLowerCase();
  if (!needle) return true;
  if (group.line.name.toLowerCase().includes(needle)) return true;
  return group.numbers.some(
    (did) =>
      String(did?.did_number || '')
        .toLowerCase()
        .includes(needle) || labelOf(did).toLowerCase().includes(needle),
  );
};
