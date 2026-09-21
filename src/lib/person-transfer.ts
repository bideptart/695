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
