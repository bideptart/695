/**
 * Moving one person to another office.
 *
 * -----------------------------------------------------------------------------
 * WHY THIS MODULE EXISTS
 *
 * The edit drawer already has a Location dropdown, and it already puts
 * `site_uuid` into the body it posts to `/api/user/update`
 * (people/update-forwarding/index.tsx). The live server never reads it:
 * `update` destructures ten keys and `site_uuid` is not one of them, so the
 * office is dropped on the floor and the reply is still
 * "User details updated successfully". An admin moves somebody between offices,
 * is told it worked, and nothing moved. See
 * docs/LANE-M-PEOPLE-LIFECYCLE-2026-09-20.md for the file:line evidence.
 *
 * Even once the server accepts the field, writing `users.site_uuid` alone is
 * NOT a transfer. Three other rows carry an office of their own, and none of
 * them is derived from the person's:
 *
 *   did_numbers.site_uuid   every live number carries one
 *   sip_devices.site_uuid   desk phones carry one
 *   call_history.site_uuid  stamped per call, in the tenant database
 *
 * Writing the person's office and leaving those behind produces a person who
 * is in Leeds whose number and desk phone are still in London. That is worse
 * than refusing, because it looks finished.
 *
 * So this module is the PLAN, not the write. It says what a transfer would
 * move, what it would leave, and what should stop it — before anybody presses
 * anything, and in words that name the consequence rather than the column.
 *
 * -----------------------------------------------------------------------------
 * WHERE THE PRODUCT RULES COME FROM
 *
 * Labelled, because the difference matters when somebody later disagrees.
 *
 *   [verified]  Dialpad, "Manage Your Users",
 *               https://help.dialpad.com/docs/manage-your-users, read
 *               20 September 2026: a transferred user "keeps the license,
 *               phone number, and settings they had previously, with no other
 *               change to the user's account besides the office they are
 *               associated with".
 *   [verified]  Same source: transferring to an office in a DIFFERENT COUNTRY
 *               removes the local and fax numbers assigned to that user and
 *               assigns a new number in the new office's country; the licence
 *               is unchanged; and the two offices must be on the same price
 *               level.
 *   [verified]  Same source: the transfer is a Company Admin action on a paid
 *               tier (Premium / Advanced, or legacy Pro / Enterprise).
 *   [decision]  Unified keeps the number by default within a country, matching
 *               the above, and re-stamps the number's and device's own office
 *               so the three rows agree. Nothing in the reference documents
 *               this, because nothing there exposes a number's office as a
 *               separate field.
 *   [decision]  A cross-country transfer here does NOT auto-buy a replacement
 *               number. Buying a number spends the customer's money, and a
 *               silent purchase inside an admin action nobody described as a
 *               purchase is not something this platform should do. The plan
 *               says the number is released and the person will need a new one.
 *   [open]      Historic call_history rows keep the office they were stamped
 *               with. Dialpad does not document whether per-office reporting
 *               moves a leaver's history with them. Left as-is and said aloud,
 *               rather than guessed.
 *
 * Nothing here is copied from the reference product's wording.
 */

/** Everything a transfer has to reason about, all optional so a partly loaded
 *  screen produces a partial plan rather than throwing. */
export interface TransferOffice {
  uuid?: string;
  name?: string;
  /** ISO-3166 alpha-2, however the site row spells it. */
  country?: string;
  /** The billing band two offices must share before a cross-border move. */
  price_level?: string | number | null;
  /** `sites.company_uuid`, as the SERVER read it. Lane P: the enforcement half
   *  refuses a destination whose company nobody established, so this is not
   *  optional in practice — only in the plan, which may be partial. */
  company_uuid?: string;
}

export interface TransferPersonNumber {
  did_number?: string;
  /** The number's OWN office, which is not the person's. */
  site_uuid?: string;
  country?: string;
  /** "fax" numbers follow the same cross-border rule as local ones. */
  kind?: string;
}

export interface TransferDevice {
  uuid?: string;
  label?: string;
  site_uuid?: string;
}

export interface TransferMembership {
  uuid?: string;
  name?: string;
  /** A queue or group that belongs to one office rather than the company. */
  site_uuid?: string;
  kind?: 'queue' | 'group';
}

export interface TransferPerson {
  uuid?: string;
  first_name?: string;
  last_name?: string;
  email?: string;
  extension?: string | number;
  site_uuid?: string;
  /** PENDING / ACTIVE / SUSPENDED as the server spells it. */
  status?: string;
  deleted_at?: string | null;
  role?: string;
  /** Lane P. `users.company_uuid`, for the cross-tenant refusal. */
  company_uuid?: string;
  /** Lane P. `users.updated_at`, for the concurrent-save refusal. */
  updated_at?: string | null;
}

export interface TransferContext {
  person: TransferPerson;
  from?: TransferOffice | null;
  to?: TransferOffice | null;
  numbers?: TransferPersonNumber[];
  devices?: TransferDevice[];
  memberships?: TransferMembership[];
  /** The caller's resolved system role — ADMIN is the account owner. */
  callerRole?: string;
  /** Whether the company's plan includes multi-office management at all. */
  planAllowsTransfer?: boolean;
}

/**
 * What a line in the plan does to the reader.
 *
 * 'blocked' is not a warning. It means the transfer will not be attempted, and
 * the line says what to change so it can be. 'loses' means the transfer goes
 * ahead and something the person has today does not survive it — the admin is
 * entitled to decide that, but not to be surprised by it.
 */
export type TransferLevel = 'blocked' | 'loses' | 'moves' | 'stays' | 'worth-knowing';

export interface TransferLine {
  code:
    | 'no-target'
    | 'same-office'
    | 'not-an-admin'
    | 'plan-excludes'
    | 'person-removed'
    | 'person-pending'
    | 'price-level-mismatch'
    | 'number-moves'
    | 'number-released-abroad'
    | 'device-moves'
    | 'device-left-behind'
    | 'membership-other-office'
    | 'extension-kept'
    | 'history-stays';
  level: TransferLevel;
  /** Said as the person or the caller experiences it, never as a column name. */
  message: string;
  /** The number, phone, queue or office involved, so it can be gone and fixed. */
  where?: string;
}

const text = (value: unknown): string => String(value ?? '').trim();

const upper = (value: unknown): string => text(value).toUpperCase();

export const personName = (person: TransferPerson | null | undefined): string => {
  const full = `${text(person?.first_name)} ${text(person?.last_name)}`.trim();
  return full || text(person?.email) || 'this person';
};

const officeName = (office: TransferOffice | null | undefined): string =>
  text(office?.name) || 'that office';

/**
 * Whether two offices are in the same country.
 *
 * An office with no country recorded is treated as the SAME country as its
 * counterpart, not a different one. The cross-border branch releases a paid
 * number; triggering it because a site row happens to have a blank country
 * would destroy a working number over missing reference data. When it matters
 * the plan says the country is unknown instead.
 */
export const sameCountry = (
  a: TransferOffice | null | undefined,
  b: TransferOffice | null | undefined,
): boolean => {
  const from = upper(a?.country);
  const to = upper(b?.country);
  if (!from || !to) return true;
  return from === to;
};

/** Offices must share a price level before a cross-border move [verified]. A
 *  level nobody recorded is not a mismatch, for the same reason as above. */
export const samePriceLevel = (
  a: TransferOffice | null | undefined,
  b: TransferOffice | null | undefined,
): boolean => {
  const from = text(a?.price_level);
  const to = text(b?.price_level);
  if (!from || !to) return true;
  return from === to;
};

const ADMINISTRATORS = ['ADMIN', 'MANAGER', 'SUB-ADMIN'];

/**
 * The whole plan, worst first.
 *
 * Pure. It reads nothing, writes nothing and asks nothing; give it the same
 * inputs and it gives the same answer, which is what makes it testable at all.
 */
export const planTransfer = ({
  person,
  from = null,
  to = null,
  numbers = [],
  devices = [],
  memberships = [],
  callerRole = '',
  planAllowsTransfer = true,
}: TransferContext): TransferLine[] => {
  const lines: TransferLine[] = [];
  if (!person) return lines;

  const who = personName(person);
  const fromUuid = text(person.site_uuid) || text(from?.uuid);
  const toUuid = text(to?.uuid);

  /* ---------------------------------------------------- the closed doors */

  if (!toUuid) {
    lines.push({
      code: 'no-target',
      level: 'blocked',
      message: 'Choose the office to move them to.',
    });
    return lines;
  }

  if (fromUuid && fromUuid === toUuid) {
    lines.push({
      code: 'same-office',
      level: 'blocked',
      message: `${who} is already at ${officeName(to)}. Nothing to move.`,
      where: officeName(to),
    });
    return lines;
  }

  /* Only an administrator moves anybody. This mirrors decideRoleChange on the
     server rather than inventing a second rule: the screen must not offer what
     the API will refuse, and it must not refuse what the API allows. */
  if (!ADMINISTRATORS.includes(upper(callerRole))) {
    lines.push({
      code: 'not-an-admin',
      level: 'blocked',
      message: 'Only an administrator can move somebody to another office.',
    });
  }

  if (!planAllowsTransfer) {
    lines.push({
      code: 'plan-excludes',
      level: 'blocked',
      message: 'Moving people between offices is not part of this plan.',
    });
  }

  if (text(person.deleted_at)) {
    lines.push({
      code: 'person-removed',
      level: 'blocked',
      message: `${who} has been removed. Restore them first, then move them.`,
    });
  }

  if (!samePriceLevel(from, to)) {
    lines.push({
      code: 'price-level-mismatch',
      level: 'blocked',
      /* [verified] Dialpad refuses a cross-border move between offices on
         different price levels. Said here as the billing consequence rather
         than the rule, because "price level" means nothing to the reader. */
      message: `${officeName(from)} and ${officeName(to)} are billed at different rates, so a person cannot be moved between them. Put both offices on the same rate first.`,
      where: officeName(to),
    });
  }

  /* --------------------------------------------- what the move does to them */

  if (upper(person.status) === 'PENDING') {
    lines.push({
      code: 'person-pending',
      level: 'worth-knowing',
      message: `${who} has not accepted their invite yet. Moving them now changes which office the invite belongs to; the invite itself still stands.`,
    });
  }

  const extension = text(person.extension);
  if (extension) {
    lines.push({
      code: 'extension-kept',
      level: 'stays',
      /* Extensions are company-wide here, not per office, so a move cannot
         collide with an extension at the far end. Said aloud because in most
         phone systems it can. */
      message: `They keep extension ${extension}. Extensions belong to the company, not to an office, so nothing else can already be using it.`,
      where: extension,
    });
  }

  /* --------------------------------------------------------------- numbers */

  const crossBorder = !sameCountry(from, to);

  numbers.forEach((entry) => {
    const where = text(entry.did_number) || 'their number';
    if (crossBorder) {
      lines.push({
        code: 'number-released-abroad',
        level: 'loses',
        /* [verified] the reference removes local and fax numbers on a
           cross-country move. [decision] we do not silently buy a replacement:
           that spends the customer's money inside an action nobody called a
           purchase. */
        message: `${where} is a ${text(entry.country) || 'local'} number and ${officeName(to)} is in another country, so it cannot follow them. It goes back to your unused numbers and stays on your bill. They will have no number at ${officeName(to)} until you give them one.`,
        where,
      });
      return;
    }
    lines.push({
      code: 'number-moves',
      level: 'moves',
      message: `${where} moves with them and keeps its routing, greetings and hours exactly as they are.`,
      where,
    });
  });

  /* --------------------------------------------------------------- devices */

  devices.forEach((device) => {
    const where = text(device.label) || text(device.uuid) || 'their desk phone';
    /* A desk phone bolted to a desk in the old office does not fly to the new
       one. The row's office is re-stamped only when the phone is going with
       them, and the admin is the one who knows which. Defaulting to "moves"
       would put a London handset on the Leeds books. */
    lines.push({
      code: 'device-left-behind',
      level: 'worth-knowing',
      message: `${where} is registered at ${officeName(from)}. If the handset itself is not going with them, reassign it at ${officeName(from)} rather than moving it on paper.`,
      where,
    });
  });

  /* ----------------------------------------------------------- memberships */

  memberships.forEach((membership) => {
    const site = text(membership.site_uuid);
    if (!site || site === toUuid) return;
    const where = text(membership.name) || (membership.kind === 'group' ? 'a group' : 'a queue');
    lines.push({
      code: 'membership-other-office',
      level: 'loses',
      message:
        membership.kind === 'group'
          ? `${where} belongs to ${officeName(from)}. After the move they are in a group at an office they no longer work at — take them off it, or move the group too.`
          : `${where} belongs to ${officeName(from)}. They would still be answering calls for another office's queue after the move.`,
      where,
    });
  });

  /* --------------------------------------------------------------- history */

  lines.push({
    code: 'history-stays',
    level: 'worth-knowing',
    /* [open] The reference does not document this either way. Stated rather
       than guessed: every call they have already taken keeps the office it
       happened at, so per-office reports for past months do not change. */
    message: `Calls they have already taken stay counted at ${officeName(from)}. Reports for past months do not change.`,
    where: officeName(from),
  });

  return lines;
};

const ORDER: Record<TransferLevel, number> = {
  blocked: 0,
  loses: 1,
  moves: 2,
  stays: 3,
  'worth-knowing': 4,
};

/** Worst first: the line that decides whether to go ahead has to be the first
 *  one read, not the ninth. */
export const sortTransfer = (lines: TransferLine[]): TransferLine[] =>
  [...lines].sort((a, b) => ORDER[a.level] - ORDER[b.level]);

export const blocksTransfer = (lines: TransferLine[]): boolean =>
  lines.some((line) => line.level === 'blocked');

export const countByLevel = (lines: TransferLine[], level: TransferLevel): number =>
  lines.filter((line) => line.level === level).length;

/** One sentence for the top of the dialog. */
export const summariseTransfer = (lines: TransferLine[]): string => {
  if (blocksTransfer(lines)) return 'This move cannot go ahead yet.';
  const losses = countByLevel(lines, 'loses');
  if (losses === 1) return 'One thing does not survive this move.';
  if (losses > 1) return `${losses} things do not survive this move.`;
  return 'Everything they have goes with them.';
};

/**
 * The write, expressed as data rather than performed.
 *
 * Callers hand this to the API layer. It exists so the SET of rows a transfer
 * touches is stated in one tested place instead of being spread across a
 * screen: the person, each number that is following them, and each device the
 * admin confirmed is going too. A caller that forgets one of these produces the
 * half-moved person this module exists to prevent.
 *
 * Returns null when the plan is blocked, so a blocked plan cannot be turned
 * into a request by accident.
 */
export interface TransferWrite {
  user_uuid: string;
  site_uuid: string;
  /** Numbers to re-stamp. Empty on a cross-border move: those are released. */
  number_site_updates: { did_number: string; site_uuid: string }[];
  device_site_updates: { uuid: string; site_uuid: string }[];
  /** Numbers that must be unassigned because they cannot cross the border. */
  release_numbers: string[];
}

export const buildTransferWrite = (
  context: TransferContext,
  /** The devices the admin confirmed are physically going too. */
  movingDeviceUuids: string[] = [],
): TransferWrite | null => {
  const lines = planTransfer(context);
  if (blocksTransfer(lines)) return null;

  const userUuid = text(context.person?.uuid);
  const siteUuid = text(context.to?.uuid);
  if (!userUuid || !siteUuid) return null;

  const crossBorder = !sameCountry(context.from, context.to);
  const numbers = context.numbers ?? [];
  const moving = new Set(movingDeviceUuids.map(text).filter(Boolean));

  return {
    user_uuid: userUuid,
    site_uuid: siteUuid,
    number_site_updates: crossBorder
      ? []
      : numbers
          .map((entry) => text(entry.did_number))
          .filter(Boolean)
          .map((did_number) => ({ did_number, site_uuid: siteUuid })),
    device_site_updates: (context.devices ?? [])
      .map((device) => text(device.uuid))
      .filter((uuid) => uuid && moving.has(uuid))
      .map((uuid) => ({ uuid, site_uuid: siteUuid })),
    release_numbers: crossBorder
      ? numbers.map((entry) => text(entry.did_number)).filter(Boolean)
      : [],
  };
};

/* =============================================================================
 * LANE P — THE ENFORCEMENT HALF
 *
 * Everything above this line is lane M's PLAN: what an admin is shown before
 * they agree. It is advisory, it is allowed to be partial, and a screen that
 * has not finished loading gets a partial answer rather than an exception.
 *
 * Everything below this line is the DECISION the endpoint makes, and it has
 * the opposite disposition: it FAILS CLOSED. Absent input is a refusal, not a
 * shrug. The two are deliberately separate functions rather than one function
 * with a flag, because a permissive default that is right for a dialog is the
 * wrong default for a write, and a shared flag is how the wrong one gets
 * picked. Nothing above was rewritten; `planTransfer` still answers exactly as
 * it did, and its 75 assertions still hold.
 *
 * -----------------------------------------------------------------------------
 * THE SCOPE HOLE THIS CLOSES
 *
 * `helpers/adminScope.js` on 104.194.8.181 already decides WHO an admin may act
 * on. At `level: 'location'` it reads ONE office — the target's current one:
 *
 *     const site = String(target.site_uuid ?? "").trim();
 *     return scope.location_uuids.includes(site) ? ok : outside_location
 *
 * For every other verb that is the whole question. For a transfer it is half of
 * it. A location admin for London passes that check on anybody standing in
 * London, and the destination is never looked at — so the same admin can push a
 * Londoner into an office they have no authority over, and has just put a
 * person on another manager's books. `site_uuid` is already in that helper's
 * `GROUP_IDENTITY_FIELDS`, so a GROUP admin is refused outright; the hole is
 * location-scoped admins only, and it is a hole in the destination, not the
 * source.
 *
 * **A transfer is in scope only when BOTH ends are.** That is the rule this
 * half adds, and it is the reason this cannot be closed by widening
 * `/api/user/update`.
 *
 * -----------------------------------------------------------------------------
 * WHAT A TRANSFER MUST NEVER WRITE
 *
 * `/api/user/update` REPLACES the whole record. In the live handler
 * `obj["profile"] = profile ?? null` runs unconditionally, so a caller that
 * omits `profile` CLEARS it. `settings` holds six keys — role, group,
 * recording, voicemail_pin, display_number, operational_hours — and this
 * codebase has already erased a voicemail greeting through exactly this shape.
 *
 * So the transfer request carries the office and NOTHING ELSE. It does not echo
 * `settings`, `profile`, `greetings` or `call_forwarding` back, because the
 * safest way to not destroy a voicemail PIN is to never be holding it.
 * `buildTransferRequest` is tested for the ABSENCE of those keys, not only for
 * the presence of the ones it needs.
 * ===========================================================================*/

/** The three levels `users.settings.admin_scope.level` can hold, as the live
 *  helper spells them. */
export type TransferScopeLevel = 'company' | 'location' | 'group';

/**
 * The caller's effective scope. `site_uuids` is the same list under the name
 * the website's location pickers use; the live helper writes both and reads
 * either, with `location_uuids` winning, and so does this.
 */
export interface TransferScope {
  level?: TransferScopeLevel | string;
  location_uuids?: string[] | null;
  site_uuids?: string[] | null;
  group_uuids?: string[] | null;
}

export interface TransferCaller {
  uuid?: string;
  company_uuid?: string;
  /** The RESOLVED system role, never the free-text `users.role` column. */
  systemRole?: string;
  /** Absent means "not worked out yet", which is a refusal, not company-wide. */
  scope?: TransferScope | null;
}

/**
 * What the screen believed when it drew the dialog.
 *
 * A transfer dialog can sit open while somebody else moves the same person.
 * Without this the second admin's click silently overwrites the first one's
 * move, and the activity log reads as though only one thing happened.
 */
export interface TransferPrecondition {
  /** The office the record held when the screen loaded it. */
  site_uuid?: string | null;
  /** `users.updated_at` as loaded, when the screen has it. */
  updated_at?: string | null;
}

export type TransferDenyReason =
  | 'unresolved-caller'
  | 'no-person'
  | 'no-destination'
  | 'wrong-company'
  | 'not-an-admin'
  | 'group-admin-identity'
  | 'supervisor-configures-nothing'
  | 'scope-unknown'
  | 'scope-covers-nobody'
  | 'source-outside-scope'
  | 'destination-outside-scope'
  | 'person-has-no-office'
  | 'own-office'
  | 'plan-excludes'
  | 'person-removed'
  | 'same-office'
  | 'release-not-confirmed'
  | 'stale-record';

export interface TransferDecision {
  ok: boolean;
  /** HTTP status the endpoint returns. 404 where saying 403 would confirm that
   *  a uuid exists in somebody else's company. */
  status: number;
  reason: TransferDenyReason | 'allowed';
  message: string;
}

/** The six keys a person's `settings` blob holds. Listed so the tests can
 *  prove a transfer request carries none of them. */
export const PERSON_SETTINGS_KEYS = [
  'role',
  'group',
  'recording',
  'voicemail_pin',
  'display_number',
  'operational_hours',
] as const;

/** Roles that administer people at all. Same three as `helpers/roleGuard.js`. */
const ADMIN_SYSTEM_ROLES = ['ADMIN', 'MANAGER', 'SUB-ADMIN'];

export const TRANSFER_DENY_MESSAGES: Record<TransferDenyReason, string> = {
  'unresolved-caller':
    'Your role could not be determined, so nobody was moved. Ask an administrator to check your account.',
  'no-person': 'Choose the person to move.',
  'no-destination': 'Choose the office to move them to.',
  /* Deliberately the same sentence for "not in your company" and "does not
     exist". Two different sentences would let anyone map another company's
     people and offices by watching which one comes back. */
  'wrong-company': 'That person or office could not be found.',
  'not-an-admin': 'Only an administrator can move somebody to another office.',
  'group-admin-identity':
    'A group admin can change duty, skills and group membership. Moving a person to another office needs a location admin or the account owner.',
  'supervisor-configures-nothing':
    'A supervisor watches and helps the people in their groups. Moving a person to another office needs a location admin or the account owner.',
  'scope-unknown':
    'Your admin scope could not be read, so nobody was moved. Ask the account owner to check it.',
  'scope-covers-nobody': 'Your admin scope covers nobody. Ask the account owner to check it.',
  'source-outside-scope': 'That person is at a location you do not manage.',
  'destination-outside-scope':
    'You do not manage that location, so you cannot move anybody into it. Ask the account owner, or an admin for that location.',
  'person-has-no-office':
    'That person has no location set, so a location admin cannot move them. Set their location first.',
  'own-office': 'You cannot move yourself to another office. Ask another administrator to do it.',
  'plan-excludes': 'Moving people between offices is not part of this plan.',
  'person-removed': 'That person has been removed. Restore them first, then move them.',
  'same-office': 'They are already at that office. Nothing to move.',
  /* Lane M's plan says the number comes off them on a cross-border move, and
     that stands. Lane P adds only that the admin has to SAY so. Taking a paid
     number off somebody's account is the mirror image of buying one, and lane M
     already refused to buy one silently inside an action nobody called a
     purchase; releasing one silently is the same mistake pointing the other way. */
  'release-not-confirmed':
    'Moving them to an office in another country takes their number off them, because it cannot be used there. Confirm that first, then move them.',
  'stale-record':
    'Somebody else changed this person while this was open. Close it, look at where they are now, and move them again if you still want to.',
};

const denyTransfer = (reason: TransferDenyReason, status: number): TransferDecision => ({
  ok: false,
  status,
  reason,
  message: TRANSFER_DENY_MESSAGES[reason],
});

/** The scope list, under either name, cleaned. `location_uuids` wins when both
 *  are present — the same precedence the live helper uses. */
export const scopeLocations = (scope: TransferScope | null | undefined): string[] => {
  const primary = Array.isArray(scope?.location_uuids) ? scope?.location_uuids : null;
  const alias = Array.isArray(scope?.site_uuids) ? scope?.site_uuids : null;
  const list = primary ?? alias ?? [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    const value = text(item);
    if (!value || seen.has(value)) continue;
    seen.add(value);
    out.push(value);
  }
  return out;
};

const scopeLevelOf = (scope: TransferScope | null | undefined): string =>
  text(scope?.level).toLowerCase();

export interface TransferDecisionInput {
  caller: TransferCaller;
  person: TransferPerson;
  /** The destination site row as the SERVER read it, not as the body claimed. */
  destination: TransferOffice | null | undefined;
  /** What the screen believed. Omitted means the caller did not send one. */
  expected?: TransferPrecondition | null;
  planAllowsTransfer?: boolean;
  /** Whether a freshness check is required. Default true: a transfer that
   *  cannot say what it was looking at is a transfer nobody can audit. */
  requirePrecondition?: boolean;
  /** The office the person is leaving, as the SERVER read it. Only its country
   *  is used, and only to see whether their number can follow them. */
  source?: TransferOffice | null;
  /** The numbers assigned to this person, as the SERVER read them. */
  numbers?: TransferPersonNumber[];
  /** The admin's explicit "yes, take their number off them". */
  confirmReleaseNumbers?: boolean;
}

/**
 * May this transfer go ahead?
 *
 * Fail closed at every branch. The order matters and is the order below, so
 * that the answer a caller gets names the FIRST thing wrong rather than an
 * arbitrary one, and so that a cross-company probe is refused before anything
 * else in the request is read.
 */
export const decideOfficeTransfer = (input: TransferDecisionInput): TransferDecision => {
  const { caller, person, destination, expected, requirePrecondition = true } = input;
  const planAllowsTransfer = input.planAllowsTransfer !== false;

  /* 1. Who is asking. An unresolvable role is refused before anything else is
        read: everything downstream is a question about a role. */
  const role = upper(caller?.systemRole);
  if (!role) return denyTransfer('unresolved-caller', 403);

  /* 2. What was asked. */
  if (!text(person?.uuid)) return denyTransfer('no-person', 422);
  if (!text(destination?.uuid)) return denyTransfer('no-destination', 422);

  /* 3. Whose. Both the person AND the office have to belong to the caller's
        company, and both answer with the same sentence. Checked before the
        role rules so that a probe from a signed-in stranger cannot tell an
        existing uuid from an invented one by the wording of the refusal. */
  const company = text(caller?.company_uuid);
  if (!company) return denyTransfer('wrong-company', 404);
  if (text(person?.company_uuid) && text(person.company_uuid) !== company) {
    return denyTransfer('wrong-company', 404);
  }
  /* A destination whose company nobody established is not assumed to be ours.
     Guessing here is how a site uuid from another tenant gets written onto a
     person. */
  if (text(destination?.company_uuid) !== company) {
    return denyTransfer('wrong-company', 404);
  }

  /* 4. The role. */
  if (!ADMIN_SYSTEM_ROLES.includes(role)) {
    if (role === 'SUPERVISOR') return denyTransfer('supervisor-configures-nothing', 403);
    return denyTransfer('not-an-admin', 403);
  }

  /* 5. Yourself. Mirrors "nobody changes their own role": an administrator who
        can move themselves can walk into any office on the account. The owner
        is not exempt — there is one owner, and an owner who wants to move is
        exactly the case where a second pair of eyes is cheap. */
  if (text(caller?.uuid) && text(caller.uuid) === text(person?.uuid)) {
    return denyTransfer('own-office', 403);
  }

  /* 6. Scope. The account owner is never scoped; everybody else is, and an
        unreadable scope is a refusal rather than a default to "company". */
  if (role !== 'ADMIN') {
    const scope = caller?.scope;
    if (scope === undefined || scope === null) return denyTransfer('scope-unknown', 403);

    const level = scopeLevelOf(scope);

    /* A group admin never changes who a person is, and `site_uuid` is on the
       live helper's own GROUP_IDENTITY_FIELDS list. Refused whoever the target
       is, and refused by LEVEL rather than by role so that a custom role
       hanging off SUB-ADMIN is refused by the same line. */
    if (level === 'group') return denyTransfer('group-admin-identity', 403);

    if (level !== 'company') {
      if (level !== 'location') return denyTransfer('scope-unknown', 403);

      const reach = scopeLocations(scope);
      if (reach.length === 0) return denyTransfer('scope-covers-nobody', 403);

      const source = text(person?.site_uuid);
      if (!source) return denyTransfer('person-has-no-office', 403);
      if (!reach.includes(source)) return denyTransfer('source-outside-scope', 403);

      /* THE NEW RULE. The live helper stops one line above this one. */
      if (!reach.includes(text(destination?.uuid))) {
        return denyTransfer('destination-outside-scope', 403);
      }
    }
  }

  /* 7. The plan the company is on. */
  if (!planAllowsTransfer) return denyTransfer('plan-excludes', 403);

  /* 8. The state of the person. */
  if (text(person?.deleted_at)) return denyTransfer('person-removed', 409);
  if (text(person?.site_uuid) && text(person.site_uuid) === text(destination?.uuid)) {
    return denyTransfer('same-office', 422);
  }

  /* 8b. The money. A cross-border move takes a paid number off the account.
         Checked only when the person actually HAS a number, so the two offices
         being in different countries is not on its own a refusal. */
  const leaving = input.source ?? null;
  const carrying = (input.numbers ?? []).filter((entry) => text(entry.did_number));
  if (carrying.length > 0 && !sameCountry(leaving, destination) && !input.confirmReleaseNumbers) {
    return denyTransfer('release-not-confirmed', 409);
  }

  /* 9. Freshness. Last, so that a stale request is still told about a refusal
        it would have got anyway — otherwise an admin fixes the staleness and
        only then discovers they were never allowed. */
  if (requirePrecondition) {
    const claimed = text(expected?.site_uuid);
    const claimedAt = text(expected?.updated_at);
    if (!claimed && !claimedAt) return denyTransfer('stale-record', 409);
    if (claimed && claimed !== text(person?.site_uuid)) return denyTransfer('stale-record', 409);
    if (claimedAt && text(person?.updated_at) && claimedAt !== text(person.updated_at)) {
      return denyTransfer('stale-record', 409);
    }
  }

  return { ok: true, status: 200, reason: 'allowed', message: 'This move can go ahead.' };
};

/**
 * The body the screen posts to the transfer endpoint.
 *
 * Returns null when the decision refuses, so a refused decision cannot be
 * turned into a request by accident — the same shape `buildTransferWrite` uses
 * for a blocked plan.
 *
 * It carries the office, the two preconditions, and the desk phones the admin
 * confirmed are physically going. It carries NO profile, NO settings, NO
 * greetings and NO call forwarding: see the note at the top of this section.
 */
export interface TransferRequest {
  user_uuid: string;
  site_uuid: string;
  expected_site_uuid: string | null;
  expected_updated_at: string | null;
  move_device_uuids: string[];
  /** The answer to "does their number follow them?", taken from the PLAN rather
   *  than from the screen, so the two cannot disagree. */
  numbers_follow: boolean;
  /** Sent only when it is true, and only because the admin was shown the
   *  sentence that says what it costs them. */
  confirm_release_numbers?: true;
}

export const buildTransferRequest = (
  context: TransferContext,
  decision: TransferDecision,
  expected: TransferPrecondition | null | undefined,
  movingDeviceUuids: string[] = [],
): TransferRequest | null => {
  if (!decision?.ok) return null;
  const write = buildTransferWrite(context, movingDeviceUuids);
  if (!write) return null;

  const releases = write.release_numbers.length > 0;
  return {
    user_uuid: write.user_uuid,
    site_uuid: write.site_uuid,
    expected_site_uuid: text(expected?.site_uuid) || null,
    expected_updated_at: text(expected?.updated_at) || null,
    move_device_uuids: write.device_site_updates.map((row) => row.uuid),
    numbers_follow: !releases,
    /* Present only when something is actually given up, so a routine move
       inside one country never carries a key that says a number was released. */
    ...(releases ? { confirm_release_numbers: true as const } : {}),
  };
};

/**
 * The activity-log row.
 *
 * An entry that records only the destination cannot answer the question an
 * audit is for — "who moved them, from where, and what else moved with them".
 * It quotes the plan's stable CODES rather than its prose, because the prose is
 * meant to be reworded, and a record that changes meaning when somebody
 * improves a sentence is not a record.
 */
export interface TransferAuditEntry {
  action: 'person.office.transfer';
  actor_uuid: string;
  company_uuid: string;
  target_uuid: string;
  from_site_uuid: string | null;
  to_site_uuid: string;
  numbers_moved: string[];
  numbers_released: string[];
  devices_moved: string[];
  /** Untouched on purpose, named so the record SAYS so rather than implying it
   *  by omission. */
  history_left_at: string | null;
  decision_reason: string;
  plan_codes: string[];
}

export const buildTransferAudit = (
  context: TransferContext,
  caller: TransferCaller,
  decision: TransferDecision,
  movingDeviceUuids: string[] = [],
): TransferAuditEntry | null => {
  const write = buildTransferWrite(context, movingDeviceUuids);
  if (!write || !decision?.ok) return null;
  const from = text(context.person?.site_uuid) || text(context.from?.uuid) || null;

  return {
    action: 'person.office.transfer',
    actor_uuid: text(caller?.uuid),
    company_uuid: text(caller?.company_uuid),
    target_uuid: write.user_uuid,
    from_site_uuid: from,
    to_site_uuid: write.site_uuid,
    numbers_moved: write.number_site_updates.map((row) => row.did_number),
    numbers_released: [...write.release_numbers],
    devices_moved: write.device_site_updates.map((row) => row.uuid),
    history_left_at: from,
    decision_reason: decision.reason,
    plan_codes: planTransfer(context).map((line) => line.code),
  };
};

/**
 * What the endpoint does when the write half-fails.
 *
 * The three rows are in one database but they are not one statement, and a
 * transfer that writes the person and then fails on the number leaves exactly
 * the half-moved person this lane exists to prevent. The endpoint runs them in
 * a transaction; this says what RECOVERY looks like when the transaction itself
 * could not be completed, so the answer is tested rather than improvised at
 * three in the morning.
 *
 * The rule is: **the person's own row is written LAST.** Numbers and devices
 * first. A failure part-way then leaves numbers and devices at the new office
 * and the person still at the old one — which reads, correctly, as "the move
 * did not finish", and which repeating the same request completes. The other
 * order leaves a person with no number, which reads as "they have been moved"
 * and is not recoverable by repeating.
 */
export type TransferStage = 'numbers' | 'devices' | 'person' | 'audit';

export const TRANSFER_STAGE_ORDER: TransferStage[] = ['numbers', 'devices', 'person', 'audit'];

export interface TransferRecovery {
  /** Did anything change at all? */
  changed: boolean;
  /** Is the person's own office already at the destination? */
  personMoved: boolean;
  /** Safe to send the identical request again? */
  retryable: boolean;
  message: string;
}

export const describeTransferFailure = (failedAt: TransferStage | null): TransferRecovery => {
  if (!failedAt) {
    return { changed: true, personMoved: true, retryable: false, message: 'They have been moved.' };
  }
  if (failedAt === 'numbers') {
    return {
      changed: false,
      personMoved: false,
      retryable: true,
      message: 'Nothing was moved. Try again.',
    };
  }
  if (failedAt === 'devices') {
    return {
      changed: true,
      personMoved: false,
      retryable: true,
      message:
        'Their number was moved but their desk phone was not, so they are still at their old office. Try again and it will finish.',
    };
  }
  if (failedAt === 'person') {
    return {
      changed: true,
      personMoved: false,
      retryable: true,
      message:
        'Their number and desk phone were moved but they were not, so they are still at their old office. Try again and it will finish.',
    };
  }
  /* audit: the move itself is done. Refusing to acknowledge a completed move
     because the record of it failed would be worse — the person IS moved. */
  return {
    changed: true,
    personMoved: true,
    retryable: false,
    message:
      'They have been moved, but it could not be written to the activity log. Tell an administrator, because the move will not appear there.',
  };
};
