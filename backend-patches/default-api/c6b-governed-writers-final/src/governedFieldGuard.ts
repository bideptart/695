/* C6b — what a PERSON writing their OWN governed value owes, and what an
 * admin/system side effect owes when the person's value is locked.
 *
 * Installed at `dist/services/governedFieldGuard.js`. A new file, so nothing
 * existing can break on it until a patcher points a call site at it.
 *
 * -----------------------------------------------------------------------------
 * WHY THIS EXISTS BESIDE `governedWriteGuard`
 *
 * C6's guard answers the ADMIN question: the write is allowed, so record it.
 * The five writers C6 left `unaudited` are not all admin writers. Three of them
 * are a PERSON changing their own displayed number from their own session
 * (`POST /api/user/update-caller-id`, `POST /api/did/set-default-did`, and the
 * sign-up number purchase). A person is exactly who a lock is against, so the
 * answer there is a refusal, not an audit entry.
 *
 * -----------------------------------------------------------------------------
 * NO SECOND OPINION ABOUT WHAT A LOCK IS
 *
 * This file does NOT re-derive the lock rules. It asks the two services the
 * deployed `CompanyPolicyLock` middleware already asks — `CompanyPolicyService
 * .lockedViolations` and `SitePolicyService.lockedViolations` — and it asks them
 * the same question the middleware asks: "would this save change a locked rule?"
 *
 * It asks by PROBING. The middleware compares a stored settings blob with an
 * incoming one and names the locked features that moved. So to learn whether
 * `display_number` is locked for this person, this file hands those functions
 * the stored blob and the stored blob with `display_number` replaced by a
 * sentinel, and reads the answer. Two different sentinels are tried because one
 * of them could happen to read as the stored value through a material reader.
 *
 * The consequence is the property worth having: THIS GUARD REFUSES EXACTLY WHEN
 * THE DEPLOYED LOCK MIDDLEWARE WOULD REFUSE. If a lock is one the middleware
 * cannot see, this file cannot see it either, and the two are wrong together
 * rather than disagreeing on the same screen.
 *
 * It also copies the middleware's three other decisions rather than inventing
 * them: an ADMIN caller is not subject to the lock (CompanyPolicyLock.js:63-64
 * on 181), `role` is never enforced (`.filter(field => field !== "role")`, twice
 * in the same file), and the enforce/report split comes from COMPANY_POLICY_LOCK
 * (default `report`) and OFFICE_POLICY_LOCK (default `enforce`).
 *
 * -----------------------------------------------------------------------------
 * FAIL OPEN, AND SAY SO. A policy read that throws must not take the caller-id
 * screen down — that is the fail-open the middleware already has, at its own
 * catch. It is reported and the decision carries `known: false` so a caller that
 * wants to audit an unknown lock can.
 *
 * Requires NOTHING. Every model, service and reader is handed in by the patched
 * call site, which is what makes all of this testable without a database.
 */

/** The audit action names this file writes. Listed so a test can pin them. */
export const GOVERNED_FIELD_ACTIONS = {
  buyVirtual: 'number.signup_purchase.locked_caller_id',
  bulkRole: 'people.bulk_role.settings_template',
} as const;

export type GovernedFieldAction = keyof typeof GOVERNED_FIELD_ACTIONS;

/** The refusal the deployed middleware sends, copied so the two agree. */
export const LOCKED_MESSAGE =
  'Your company or office has locked these settings. Ask an admin to change them.';

export const lockedResponse = (fields: string[]) => ({
  success: false,
  message: LOCKED_MESSAGE,
  locked_fields: fields,
});

export interface PersonRow {
  uuid?: string | null;
  company_uuid?: string | null;
  site_uuid?: string | null;
  caller_id?: string | null;
  settings?: unknown;
  call_forwarding?: unknown;
}

export interface AuthLike {
  uuid?: string | null;
  company_uuid?: string | null;
  db_name?: string | null;
  role?: string | null;
}

export interface FieldGuardDeps {
  /** `CompanyPolicyService.lockedViolations(auth, stored, incoming)`. */
  companyLockedViolations: (auth: unknown, stored: unknown, incoming: unknown) => Promise<string[]>;
  /** `SitePolicyService.lockedViolations(companyUuid, siteUuid, stored, incoming)`. */
  siteLockedViolations: (
    companyUuid: unknown,
    siteUuid: unknown,
    stored: unknown,
    incoming: unknown,
  ) => Promise<string[]>;
  /** The DIDNumber model, for the ownership question. `findOne` only. */
  DIDNumber?: { findOne: (options: unknown) => Promise<{ did_number?: string | null; user_uuid?: string | null } | null> };
  /** Sequelize's `Op`, for the `in` the ownership question builds. */
  Op?: { in: symbol | string };
  /** `AuditLogService.record`. Its own header promises it never throws. */
  record?: (actor: unknown, event: unknown) => Promise<unknown>;
  /** `process.env`, so a test can drive the enforce/report modes. */
  env?: Record<string, string | undefined>;
  /** Where a swallowed failure is reported. Defaults to console.error. */
  warn?: (message: string, detail?: unknown) => void;
}

const text = (value: unknown): string =>
  String(value === null || value === undefined ? '' : value).trim();

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

const warnWith = (deps: FieldGuardDeps, message: string, detail?: unknown): void => {
  const sink = deps && typeof deps.warn === 'function' ? deps.warn : console.error;
  sink(message, detail);
};

/** `CompanyPolicyLock.js:37` on 181, copied rather than reinvented. */
export const isAdminRole = (role: unknown): boolean =>
  text(role).toUpperCase() === 'ADMIN';

/** `CompanyPolicyLock.js:38-48` on 181. */
export const parseSettings = (value: unknown): Record<string, unknown> | null => {
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return isPlainObject(parsed) ? parsed : null;
    } catch (error) {
      return null;
    }
  }
  return isPlainObject(value) ? value : null;
};

/**
 * A phone number compared the way a phone number is the same phone number.
 *
 * Lifted from C5's `materialLeaf`: the digits with a leading `+` if there is
 * one, nothing else. `sanitizeNumber` on 181 strips punctuation before writing,
 * so two spellings of one number must not read as a change and refuse a save
 * that alters nothing.
 */
export const materialNumber = (value: unknown): string =>
  value === undefined || value === null ? '' : String(value).trim().replace(/[^\d+]/g, '');

/** The `call_forwarding` blob with the default caller id set, the rest kept. */
export const withDefaultCallerId = (
  callForwarding: unknown,
  next: string | null,
): Record<string, unknown> => {
  const blob: Record<string, unknown> = isPlainObject(callForwarding) ? { ...callForwarding } : {};
  const outgoing: Record<string, unknown> = isPlainObject(blob.outgoing_calls)
    ? { ...(blob.outgoing_calls as Record<string, unknown>) }
    : {};
  outgoing.default_caller_id = next;
  blob.outgoing_calls = outgoing;
  return blob;
};

/** What `call_forwarding.outgoing_calls.default_caller_id` currently holds. */
export const storedDefaultCallerId = (callForwarding: unknown): string => {
  const blob = parseSettings(callForwarding);
  const outgoing = blob && isPlainObject(blob.outgoing_calls) ? (blob.outgoing_calls as Record<string, unknown>) : null;
  return outgoing ? text(outgoing.default_caller_id) : '';
};

/* ---- The lock question -------------------------------------------------- */

/**
 * The enforce/report split, read exactly as `CompanyPolicyLock.js:86-87` reads
 * it. The defaults are the live ones: the company tier REPORTS and the office
 * tier ENFORCES.
 */
export const lockModes = (deps: FieldGuardDeps): { company: string; office: string } => {
  const env = (deps && deps.env) || process.env;
  return {
    company: text(env.COMPANY_POLICY_LOCK || 'report').toLowerCase(),
    office: text(env.OFFICE_POLICY_LOCK || 'enforce').toLowerCase(),
  };
};

/* Two sentinels, because a single one could happen to read as the stored value
   through a material reader and a lock would then look like no lock. They are
   deliberately of different SHAPES - a string and an object - so no reader can
   collapse both. */
const PROBES: unknown[] = ['__mcm_lock_probe__', { __mcm_lock_probe__: true, value: '__mcm_lock_probe__' }];

export interface LockDecision {
  /** Whether a company or office rule locks this feature for this person. */
  locked: boolean;
  /** Whether that answer is known. False means a policy read threw. */
  known: boolean;
  /** Whether the answer would be ENFORCED, given the two modes. */
  enforced: boolean;
  /** Which tiers reported the lock, for the log line and the audit entry. */
  tiers: string[];
}

const UNLOCKED: LockDecision = { locked: false, known: true, enforced: false, tiers: [] };

/**
 * Is `feature` locked for this person, as the deployed middleware would answer?
 *
 * `settingsPath` is the feature's home in the person's `settings` column, from
 * the C5 feature table — `display_number` for the number people show. The probe
 * replaces exactly that key and asks the two policy services what moved.
 *
 * NEVER THROWS. A failure is reported and comes back `known: false`, which the
 * callers treat as "do not refuse, but do not call it unlocked either".
 */
export const lockDecisionFor = async (
  args: {
    feature: string;
    settingsPath: string;
    auth: AuthLike | null | undefined;
    storedSettings: unknown;
    siteUuid?: unknown;
  },
  deps: FieldGuardDeps,
): Promise<LockDecision> => {
  /* The middleware lets an ADMIN through before it reads anything. An admin is
     the person who sets the lock; refusing them would make the lock unsettable. */
  if (isAdminRole(args.auth && args.auth.role)) return UNLOCKED;
  /* `role` is filtered out of BOTH lists in the live middleware, so the platform
     already answers that a role change is never refused by a lock. Answering
     differently here would refuse saves the settings screen allows. */
  if (args.feature === 'role') return UNLOCKED;

  const stored = parseSettings(args.storedSettings) || {};
  const modes = lockModes(deps);
  const companyUuid = text(args.auth && args.auth.company_uuid);

  const tiers: string[] = [];
  try {
    for (const probe of PROBES) {
      const incoming = { ...stored, [args.settingsPath]: probe };
      const [company, office] = await Promise.all([
        deps.companyLockedViolations(args.auth, stored, incoming),
        deps.siteLockedViolations(companyUuid, text(args.siteUuid), stored, incoming),
      ]);
      if (Array.isArray(company) && company.indexOf(args.feature) !== -1 && tiers.indexOf('company') === -1) {
        tiers.push('company');
      }
      if (Array.isArray(office) && office.indexOf(args.feature) !== -1 && tiers.indexOf('office') === -1) {
        tiers.push('office');
      }
    }
  } catch (error) {
    warnWith(deps, `governedFieldGuard: could not read the ${args.feature} lock; the write was not refused.`, error);
    return { locked: false, known: false, enforced: false, tiers: [] };
  }

  const enforced =
    (tiers.indexOf('company') !== -1 && modes.company === 'enforce') ||
    (tiers.indexOf('office') !== -1 && modes.office === 'enforce');

  return { locked: tiers.length > 0, known: true, enforced, tiers };
};

/* ---- The displayed number ----------------------------------------------- */

export interface DisplayNumberVerdict {
  /** The caller must stop and send `response`. */
  refuse: boolean;
  /** The 403 body, when `refuse`. */
  response: ReturnType<typeof lockedResponse> | null;
  /** Whether the value really moves. A save of the same number is never refused. */
  changes: boolean;
  lock: LockDecision;
}

/**
 * May this person set their displayed number to `next`?
 *
 * BOTH homes are consulted for "does it change": `users.caller_id` and
 * `call_forwarding.outgoing_calls.default_caller_id` are two homes of one rule
 * and the live writers keep only the first up to date, so a save that moves
 * only the second is still a change to `display_number`.
 *
 * A save that changes nothing is never refused, whatever the lock says. That is
 * what keeps a locked person's own settings page saveable.
 */
export const decideDisplayNumberWrite = async (
  args: { auth: AuthLike | null | undefined; person: PersonRow; next: unknown },
  deps: FieldGuardDeps,
): Promise<DisplayNumberVerdict> => {
  const next = materialNumber(args.next);
  const changes =
    materialNumber(args.person && args.person.caller_id) !== next ||
    materialNumber(storedDefaultCallerId(args.person && args.person.call_forwarding)) !== next;

  const lock = await lockDecisionFor(
    {
      feature: 'display_number',
      settingsPath: 'display_number',
      auth: args.auth,
      storedSettings: args.person && args.person.settings,
      siteUuid: args.person && args.person.site_uuid,
    },
    deps,
  );

  if (!changes || !lock.enforced) return { refuse: false, response: null, changes, lock };
  return { refuse: true, response: lockedResponse(['display_number']), changes, lock };
};

/* ---- Does the number belong to this person? ----------------------------- */

/** The spellings of one number that could be sitting in a DID row. */
export const numberCandidates = (number: unknown): string[] => {
  const raw = text(number);
  const digits = raw.replace(/\D/g, '');
  return Array.from(new Set([raw, digits ? `+${digits}` : '', digits].filter(Boolean)));
};

export interface OwnershipVerdict {
  ok: boolean;
  /** Why not, in one line, for the caller's error message. */
  reason: string;
  /** Whether the question could be asked at all. */
  known: boolean;
}

/**
 * Is `number` a number this person is allowed to present?
 *
 * The live `POST /api/user/update-caller-id` asks nothing at all: it sanitises
 * whatever arrives in the body and writes it into both homes. A signed-in person
 * could therefore present ANY number, including one belonging to another
 * company, on every outbound call. `setDefaultDid` on the same platform already
 * asks the right question (`DIDNumber where did_number and user_uuid = me`), so
 * this is that endpoint's own rule applied to the one that lacks it.
 *
 * The rule, deliberately no wider than `setDefaultDid`'s:
 *   - the number must be one of the company's DID rows, and
 *   - if that row is assigned to somebody, it must be assigned to this person.
 *
 * A save that does not move the stored value is always allowed, so a person
 * whose number predates the DID table is not locked out of their own screen by
 * a check that did not exist when their number was set.
 *
 * FAILS CLOSED on an unreadable DID table for a CHANGING value, and says so:
 * presenting an unverified number is the harm this check exists to stop.
 */
export const numberBelongsToPerson = async (
  args: { person: PersonRow; companyUuid: unknown; next: unknown; changes: boolean },
  deps: FieldGuardDeps,
): Promise<OwnershipVerdict> => {
  if (!args.changes) return { ok: true, reason: '', known: true };

  const next = text(args.next);
  if (!next) return { ok: true, reason: '', known: true };

  const companyUuid = text(args.companyUuid) || text(args.person && args.person.company_uuid);
  if (!companyUuid) {
    return { ok: false, reason: 'This number could not be checked against your account.', known: false };
  }
  if (!deps.DIDNumber || !deps.Op) {
    return { ok: false, reason: 'This number could not be checked against your account.', known: false };
  }

  let row: { did_number?: string | null; user_uuid?: string | null } | null = null;
  try {
    row = await deps.DIDNumber.findOne({
      where: {
        company_uuid: companyUuid,
        did_number: { [deps.Op.in as string]: numberCandidates(next) },
      },
      attributes: ['did_number', 'user_uuid'],
      raw: true,
    });
  } catch (error) {
    warnWith(deps, 'governedFieldGuard: could not check who this number belongs to; the change was refused.', error);
    return { ok: false, reason: 'This number could not be checked against your account.', known: false };
  }

  if (!row) {
    return { ok: false, reason: 'That number is not one of your account’s numbers.', known: true };
  }
  const holder = text(row.user_uuid);
  const me = text(args.person && args.person.uuid);
  if (holder && me && holder !== me) {
    return { ok: false, reason: 'That number belongs to somebody else in your account.', known: true };
  }
  return { ok: true, reason: '', known: true };
};

/* ---- Leaving a governed sub-path alone ---------------------------------- */

/**
 * Put the stored values of `paths` back into a rebuilt blob.
 *
 * `POST /api/user/update-status` reads a person's whole `call_forwarding`
 * column, sets `status`, and writes the whole column back. Nothing in that
 * sequence intends to move a governed value, and on a quiet system nothing
 * does. But the read and the write are not one statement and there is no
 * transaction, so a number release landing between them is silently undone and
 * the person goes on presenting a number the company no longer holds.
 *
 * This makes the writer's claim — "it only touches `call_forwarding.status`" —
 * true by construction rather than by timing, which is what lets its row in the
 * feature table say `not-governed` with a `confinedTo` somebody can check.
 */
export const preserveGovernedPaths = (
  fresh: unknown,
  rebuilt: unknown,
  paths: string[],
): Record<string, unknown> => {
  const source = parseSettings(fresh);
  const out: Record<string, unknown> = isPlainObject(rebuilt) ? { ...rebuilt } : {};
  if (!source) return out;

  paths.forEach((path) => {
    const keys = String(path).split('.');
    if (keys.some((key) => key === '__proto__' || key === 'prototype' || key === 'constructor')) return;
    let from: unknown = source;
    for (const key of keys) {
      from = isPlainObject(from) ? from[key] : undefined;
    }
    if (from === undefined) return;
    let target: Record<string, unknown> = out;
    for (let index = 0; index < keys.length - 1; index += 1) {
      const key = keys[index];
      target[key] = isPlainObject(target[key]) ? { ...(target[key] as Record<string, unknown>) } : {};
      target = target[key] as Record<string, unknown>;
    }
    target[keys[keys.length - 1]] = from;
  });
  return out;
};

/* ---- A role's starter settings, applied to an existing person ----------- */

export interface StarterOutcome {
  /** The settings blob to write, or null when nothing would change. */
  settings: Record<string, unknown> | null;
  applied: string[];
  skippedLocked: string[];
  skippedChosen: string[];
}

/**
 * The SERVER half of the rule `src/lib/role-templates.ts` already applies on the
 * website, mirrored key for key.
 *
 * THE ORDER MATTERS AND IT IS THE WHOLE POINT. The lock is asked FIRST, before
 * "does this person hold a value". Under a valueless lock the person holds
 * nothing, which is exactly the state the fill branch treats as safe — so asking
 * about the value first is what lets a role change write a person-level value
 * for a rule the company locked. That was R-9 on the website; this is the same
 * defect's server side, kept in step by `tests/governed-field-guard.test.cjs`,
 * which runs both implementations over the same cases and compares them.
 *
 * A key the person holds — INCLUDING one they set to `false` — is an answer and
 * is never replaced. A key stored as `null` is not an answer.
 */
export const applyStarterSettings = (args: {
  storedSettings: unknown;
  starter: unknown;
  isLocked?: (key: string) => boolean;
}): StarterOutcome => {
  const current = parseSettings(args.storedSettings) || {};
  const starter = parseSettings(args.starter);
  if (!starter) return { settings: null, applied: [], skippedLocked: [], skippedChosen: [] };

  const applied: string[] = [];
  const skippedLocked: string[] = [];
  const skippedChosen: string[] = [];

  Object.keys(starter).forEach((key) => {
    if (args.isLocked && args.isLocked(key)) {
      skippedLocked.push(key);
      return;
    }
    const held = current[key];
    if (held === undefined || held === null) applied.push(key);
    else skippedChosen.push(key);
  });

  if (applied.length === 0) return { settings: null, applied, skippedLocked, skippedChosen };

  const settings: Record<string, unknown> = { ...current };
  applied.forEach((key) => {
    settings[key] = starter[key];
  });
  return { settings, applied, skippedLocked, skippedChosen };
};

/* ---- Audit --------------------------------------------------------------- */

/**
 * Record what a run did. NEVER THROWS and never refuses: it is called beside the
 * write, never instead of it.
 */
export const recordGovernedField = async (
  note: {
    action: GovernedFieldAction;
    companyUuid: unknown;
    auth?: AuthLike | null;
    entityUuid?: unknown;
    summary: string;
    changes: Record<string, unknown>;
  },
  deps: FieldGuardDeps,
): Promise<boolean> => {
  try {
    const companyUuid = text(note.companyUuid) || text(note.auth && note.auth.company_uuid);
    if (!companyUuid || typeof deps.record !== 'function') return false;
    await deps.record(
      {
        company_uuid: companyUuid,
        actor_uuid: text(note.auth && note.auth.uuid) || 'system:governed-field',
        actor_role: (note.auth && note.auth.role) || 'SYSTEM',
        acting_for_uuid: null,
        client_ip: null,
      },
      {
        action: GOVERNED_FIELD_ACTIONS[note.action],
        entity_type: 'user',
        entity_uuid: note.entityUuid === undefined ? null : note.entityUuid,
        summary: note.summary,
        changes: note.changes,
      },
    );
    return true;
  } catch (error) {
    warnWith(deps, 'governedFieldGuard: could not record a governed field change; the write went ahead.', error);
    return false;
  }
};
