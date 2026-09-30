/* The extension namespace of one company: pool, office prefix, person.
 *
 * WHAT THIS IS FOR
 *
 * An extension is the short number people dial inside a business. Today they are
 * typed in by hand when a person is added. Nothing checks that the number is
 * free, nothing stops two offices handing out the same one, and nothing stops
 * somebody being given 911.
 *
 * C12 makes it a namespace with three levels: the COMPANY owns a pool (a first
 * and last number), each OFFICE takes a prefix inside that pool, and a PERSON or
 * a ROOM phone gets one number out of their office's slice.
 *
 * WHAT SHARES THE NAMESPACE, AND WHY THE CHECK CANNOT BE PER-TABLE
 *
 * Four different records carry an extension and they live in four places:
 *   users.extension              a person          central MySQL, INTEGER
 *   sip_devices.sip_username     a room phone      central MySQL, "<ext>_p<n>"
 *   ring_groups.extension        a department      the company's own tenant DB
 *   queues.extension             a contact centre  MongoDB
 * They are one namespace and no single table can see all of it, so the caller
 * gathers the holders and this module decides. That is also why a refusal names
 * WHO holds the number: an admin told "already in use" with no name has to go
 * and look through four screens.
 *
 * VERIFIED ON 181 (live, read-only, 21 Sep 2026)
 *   - `users` has NO unique index on (company_uuid, extension). The Sequelize
 *     model declares one (src/models/User.ts:269) but the live table carries
 *     only PRIMARY, uuid and a non-unique company_uuid. So the database is not
 *     the backstop anybody assumed it was.
 *   - 0 duplicate (company_uuid, extension) pairs among LIVE people, and 1815
 *     over ALL rows. A unique index has no WHERE, and soft-deleted people keep
 *     the extensions live people now hold, so a plain index would have failed
 *     with ER_DUP_ENTRY. It is over a generated column that is NULL for a
 *     soft-deleted row and for a blank extension. The dry-run report in
 *     backend-patches/default-api/c12-service-half/ reports both counts and is
 *     what proves it again on the day of the migration.
 *
 * RESERVED CODES — where the list comes from, honestly
 *
 * The emergency numbers below are the ones the owner's brief names. The FEATURE
 * codes were read off the live switch, not invented: `*97` is the only star code
 * in /opt/fs-xml-api-1.2.5/dialplan_service.py on 181 (VOICEMAIL_CODE, line 41),
 * and /etc/freeswitch/dialplan carries no star-code extension at all. So the
 * feature-code list is one entry long and `FEATURE_CODES` is the single place to
 * grow it when the switch grows one.
 *
 * No React, no I/O. tests/extension-pool-test.cjs proves it.
 */

/** Emergency and service numbers a person may never be given. */
export const EMERGENCY_CODES = ['911', '112', '999', '988', '000', '0'];

/** Star codes the switch answers itself. Read off 181, see the header. */
export const FEATURE_CODES = ['*97'];

/** Extensions are 3 to 6 digits. `users.extension` is VARCHAR(6) live. */
export const MIN_EXTENSION_LENGTH = 3;
export const MAX_EXTENSION_LENGTH = 6;

export type HolderKind = 'person' | 'room' | 'department' | 'contact_centre';

export interface ExtensionHolder {
  kind: HolderKind;
  uuid: string;
  /** What to call this holder in a refusal: a person's name, a room's label. */
  name: string;
  extension: string;
  /** The office it belongs to, where the record has one. */
  site_uuid?: string | null;
}

/** The company's pool. An unset pool means "no pool yet", not "empty pool". */
export interface ExtensionPool {
  start: string;
  end: string;
}

/** One office's slice. A prefix alone derives a range; an explicit range wins. */
export interface OfficePrefix {
  site_uuid: string;
  name: string;
  prefix?: string | null;
  range_start?: string | null;
  range_end?: string | null;
}

export type RefusalCode =
  | 'SHAPE'
  | 'RESERVED'
  | 'OUTSIDE_POOL'
  | 'OUTSIDE_OFFICE_RANGE'
  | 'IN_USE';

export interface ExtensionCheck {
  ok: boolean;
  code?: RefusalCode;
  message?: string;
  /** Who holds it, when the refusal is IN_USE. */
  holder?: ExtensionHolder;
}

const HOLDER_WORD: Record<HolderKind, string> = {
  person: 'the person',
  room: 'the room phone',
  department: 'the department',
  contact_centre: 'the contact centre',
};

export const normaliseExtension = (value: unknown): string =>
  String(value ?? '').trim();

/** Digits only, and inside the length the column can hold. */
export const hasExtensionShape = (value: unknown): boolean => {
  const text = normaliseExtension(value);
  if (!/^[0-9]+$/.test(text)) return false;
  return text.length >= MIN_EXTENSION_LENGTH && text.length <= MAX_EXTENSION_LENGTH;
};

/**
 * Refused because the switch or the emergency services already answer it.
 *
 * An exact match is obvious. The prefix rule is the one that catches people out:
 * where 911 is dialled, 9110 can never be reached, because the switch matches
 * the emergency rule first and dials for help. So an extension that BEGINS with
 * an emergency code is refused too.
 */
export const isReservedExtension = (value: unknown): boolean => {
  const text = normaliseExtension(value);
  if (!text) return false;
  if (FEATURE_CODES.includes(text)) return true;
  return EMERGENCY_CODES.some((code) => text === code || text.startsWith(code));
};

/* ---- The pool and the office slices -------------------------------------- */

export const hasPool = (pool?: ExtensionPool | null): boolean =>
  !!pool && hasExtensionShape(pool.start) && hasExtensionShape(pool.end)
  && Number(pool.start) <= Number(pool.end);

export const isInPool = (value: unknown, pool?: ExtensionPool | null): boolean => {
  if (!hasPool(pool)) return true; // No pool set means the pool refuses nothing.
  const n = Number(normaliseExtension(value));
  return n >= Number(pool!.start) && n <= Number(pool!.end);
};

/**
 * The first and last number an office may hand out.
 *
 * An explicit range_start/range_end is used as given. Otherwise a prefix derives
 * one: prefix "20" over a 4-digit pool covers 2000–2099. The pool's own length
 * is what decides how many digits follow the prefix, so a company on 3-digit
 * extensions and a company on 5-digit extensions both work without a setting.
 */
export const officeRange = (
  office: OfficePrefix,
  pool?: ExtensionPool | null,
): { start: string; end: string } | null => {
  const start = normaliseExtension(office.range_start);
  const end = normaliseExtension(office.range_end);
  if (hasExtensionShape(start) && hasExtensionShape(end) && Number(start) <= Number(end)) {
    return { start, end };
  }
  const prefix = normaliseExtension(office.prefix);
  if (!prefix || !/^[0-9]+$/.test(prefix)) return null;
  const width = hasPool(pool) ? String(pool!.start).length : MIN_EXTENSION_LENGTH + 1;
  const tail = width - prefix.length;
  if (tail <= 0) return null;
  return { start: prefix + '0'.repeat(tail), end: prefix + '9'.repeat(tail) };
};

export interface PrefixOverlap {
  a: OfficePrefix;
  b: OfficePrefix;
  message: string;
}

/**
 * Two offices whose slices touch. Returned as pairs so the screen can name both
 * ends: "Mumbai 2000–2099 overlaps Delhi 2050–2149" is actionable, "overlap" is
 * not. An office with no prefix and no range is skipped, not treated as 0–0.
 */
export const findPrefixOverlaps = (
  offices: OfficePrefix[],
  pool?: ExtensionPool | null,
): PrefixOverlap[] => {
  const ranged = offices
    .map((office) => ({ office, range: officeRange(office, pool) }))
    .filter((entry) => entry.range) as { office: OfficePrefix; range: { start: string; end: string } }[];

  const out: PrefixOverlap[] = [];
  for (let i = 0; i < ranged.length; i += 1) {
    for (let j = i + 1; j < ranged.length; j += 1) {
      const a = ranged[i];
      const b = ranged[j];
      if (a.office.site_uuid === b.office.site_uuid) continue;
      if (Number(a.range.start) > Number(b.range.end)) continue;
      if (Number(b.range.start) > Number(a.range.end)) continue;
      out.push({
        a: a.office,
        b: b.office,
        message:
          `${a.office.name} (${a.range.start}–${a.range.end}) overlaps `
          + `${b.office.name} (${b.range.start}–${b.range.end}).`,
      });
    }
  }
  return out;
};

/* ---- The decision --------------------------------------------------------- */

export interface ExtensionCheckInput {
  extension: unknown;
  /** The office the extension is being handed out from, where there is one. */
  site_uuid?: string | null;
  pool?: ExtensionPool | null;
  offices?: OfficePrefix[];
  holders: ExtensionHolder[];
  /** The record being edited, so its own extension does not refuse itself. */
  ignore_uuid?: string | null;
}

export const findHolder = (
  extension: unknown,
  holders: ExtensionHolder[],
  ignoreUuid?: string | null,
): ExtensionHolder | undefined => {
  const wanted = normaliseExtension(extension);
  if (!wanted) return undefined;
  return holders.find(
    (holder) =>
      normaliseExtension(holder.extension) === wanted
      && (!ignoreUuid || holder.uuid !== ignoreUuid),
  );
};

/**
 * May this extension be given out? One answer, with the reason in words an
 * admin can act on.
 *
 * The order matters. Shape and reserved first, because they are true whatever
 * the company has configured. Then the pool, then the office slice, and only
 * then the search for a holder — so an admin who types 911 is told why, not
 * told it is free.
 */
export const checkExtension = (input: ExtensionCheckInput): ExtensionCheck => {
  const extension = normaliseExtension(input.extension);

  if (!hasExtensionShape(extension)) {
    return {
      ok: false,
      code: 'SHAPE',
      message:
        `An extension is ${MIN_EXTENSION_LENGTH} to ${MAX_EXTENSION_LENGTH} digits, `
        + 'numbers only.',
    };
  }

  if (isReservedExtension(extension)) {
    return {
      ok: false,
      code: 'RESERVED',
      message:
        `${extension} cannot be used. It clashes with an emergency or service `
        + 'number the phone system answers itself.',
    };
  }

  if (!isInPool(extension, input.pool)) {
    return {
      ok: false,
      code: 'OUTSIDE_POOL',
      message:
        `${extension} is outside this company's extension range `
        + `(${input.pool!.start}–${input.pool!.end}).`,
    };
  }

  const office = (input.offices || []).find((entry) => entry.site_uuid === input.site_uuid);
  if (office) {
    const range = officeRange(office, input.pool);
    if (range && (Number(extension) < Number(range.start) || Number(extension) > Number(range.end))) {
      return {
        ok: false,
        code: 'OUTSIDE_OFFICE_RANGE',
        message:
          `${extension} is outside ${office.name}'s range (${range.start}–${range.end}).`,
      };
    }
  }

  const holder = findHolder(extension, input.holders, input.ignore_uuid);
  if (holder) {
    return {
      ok: false,
      code: 'IN_USE',
      holder,
      message: `${extension} is already used by ${HOLDER_WORD[holder.kind]} ${holder.name}.`,
    };
  }

  return { ok: true };
};

/**
 * The next number this office can hand out, or null when its slice is full.
 *
 * Walks upwards from the office's first number. Reserved codes and numbers
 * already held are skipped, so the suggestion is one the save will accept — a
 * suggestion that is then refused is worse than no suggestion.
 */
export const nextFreeExtension = (input: {
  site_uuid?: string | null;
  pool?: ExtensionPool | null;
  offices?: OfficePrefix[];
  holders: ExtensionHolder[];
}): string | null => {
  const office = (input.offices || []).find((entry) => entry.site_uuid === input.site_uuid);
  const range = office ? officeRange(office, input.pool) : null;
  const from = range ? range.start : (hasPool(input.pool) ? input.pool!.start : null);
  const to = range ? range.end : (hasPool(input.pool) ? input.pool!.end : null);
  if (!from || !to) return null;

  const width = String(from).length;
  const taken = new Set(input.holders.map((holder) => normaliseExtension(holder.extension)));
  for (let n = Number(from); n <= Number(to); n += 1) {
    const candidate = String(n).padStart(width, '0');
    if (taken.has(candidate)) continue;
    if (isReservedExtension(candidate)) continue;
    return candidate;
  }
  return null;
};

/* ---- The dry-run collision report ---------------------------------------- */

export interface DuplicateGroup {
  extension: string;
  holders: ExtensionHolder[];
}

/**
 * Every extension held more than once, for the read-only report that runs
 * before the unique index is added. It never proposes a winner: deciding which
 * of two people keeps 2001 is a business decision, and a script that picks one
 * is a script that silently changes somebody's phone.
 */
export const duplicateExtensions = (holders: ExtensionHolder[]): DuplicateGroup[] => {
  const byExtension = new Map<string, ExtensionHolder[]>();
  holders.forEach((holder) => {
    const extension = normaliseExtension(holder.extension);
    if (!extension) return;
    const list = byExtension.get(extension) || [];
    list.push(holder);
    byExtension.set(extension, list);
  });
  return Array.from(byExtension.entries())
    .filter(([, list]) => list.length > 1)
    .map(([extension, list]) => ({ extension, holders: list }))
    .sort((a, b) => a.extension.localeCompare(b.extension));
};

/** Holders sitting on a reserved code today. Reported, never changed. */
export const reservedInUse = (holders: ExtensionHolder[]): ExtensionHolder[] =>
  holders.filter((holder) => isReservedExtension(holder.extension));
