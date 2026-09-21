/* C6 — what an ADMIN or SYSTEM writer must do before it changes a governed value.
 *
 * Installed at `dist/services/governedWriteGuard.js`. A new file, so nothing
 * existing can break on it until a patcher points a call site at it.
 *
 * -----------------------------------------------------------------------------
 * WHY IT TAKES ITS DEPENDENCIES AS AN ARGUMENT
 *
 * Every writer this closes lives in a different file with a different set of
 * already-required modules, and three of them run with no request and no signed
 * -in administrator at all (number release, the nightly purge). A module that
 * required its own models could not be driven by a test without a database, and
 * the C5 audit's lesson is that an untested guard is a guard nobody has seen
 * work. So this file requires NOTHING. The patched call site passes `deps`.
 *
 * -----------------------------------------------------------------------------
 * THE THREE THINGS AN ADMIN WRITE OWES
 *
 *   1. It may proceed. Assigning, releasing, porting or removing is an admin
 *      act and the admin is the person who set the lock. Refusing would break
 *      number management for exactly the people using it. C5 settled this for
 *      number assignment and this file applies the same answer to the rest.
 *   2. It must not be SILENT. When `display_number` is locked and the value
 *      really changes, an audit entry is recorded first, naming the person and
 *      both values.
 *   3. When it CLEARS the value it must re-resolve the default, because
 *      `users.caller_id` and `call_forwarding.outgoing_calls.default_caller_id`
 *      are two homes of one rule and the live release paths write only the
 *      first. A person whose number is released is left presenting a number
 *      the company no longer holds.
 *
 * -----------------------------------------------------------------------------
 * PURE HALF AND LOADING HALF ARE SEPARATE, the same way C10's retention rules
 * split. `callerIdCandidates`, `nextCallerIdFrom` and `describeChange` take
 * plain values; only `releaseCallerId` and `noteGovernedOverwrite` await
 * anything.
 */

/** The audit action names this file writes. Listed so a test can pin them. */
export const GOVERNED_WRITE_ACTIONS = {
  release: 'number.release.locked_caller_id',
  unassign: 'number.unassign.locked_caller_id',
  create: 'number.create.locked_caller_id',
  import: 'number.import.locked_caller_id',
  purge: 'person.purge.locked_caller_id',
} as const;

export type GovernedWriteAction = keyof typeof GOVERNED_WRITE_ACTIONS;

/** A person's row, as much of it as this file reads. */
export interface PersonRow {
  uuid?: string | null;
  company_uuid?: string | null;
  caller_id?: string | null;
  call_forwarding?: unknown;
}

/** A number's row, as much of it as this file reads. */
export interface DidRow {
  did_number?: string | null;
  user_uuid?: string | null;
}

export interface GuardDeps {
  /** The Sequelize User model. `findAll` and `update` only. */
  User: {
    findAll: (options: unknown) => Promise<PersonRow[]>;
    update: (values: unknown, options: unknown) => Promise<unknown>;
  };
  /** The Sequelize DIDNumber model. `findOne` only. */
  DIDNumber: { findOne: (options: unknown) => Promise<DidRow | null> };
  /** The Company model, for the `db_name` a policy read needs. `findOne` only. */
  Company: { findOne: (options: unknown) => Promise<{ uuid?: string; db_name?: string } | null> };
  /** `CompanyPolicyService.readPolicy`. */
  readPolicy: (auth: unknown) => Promise<{ source?: string; settings?: unknown } | null>;
  /** `settingsResolver.lockedFieldsIn`. */
  lockedFieldsIn: (settings: unknown) => string[];
  /** `AuditLogService.record`. Its own header promises it never throws. */
  record: (actor: unknown, event: unknown) => Promise<unknown>;
  /** Sequelize's `Op`, for the `in` this file builds. */
  Op: { in: symbol | string; not?: symbol | string };
  /** Where a swallowed failure is reported. Defaults to console.error. */
  warn?: (message: string, detail?: unknown) => void;
}

const text = (value: unknown): string =>
  String(value === null || value === undefined ? '' : value).trim();

const warnWith = (deps: GuardDeps, message: string, detail?: unknown): void => {
  const sink = deps && typeof deps.warn === 'function' ? deps.warn : console.error;
  sink(message, detail);
};

/**
 * The spellings of one number that could be sitting in `users.caller_id`.
 *
 * Lifted from the live release path (`DidController.js:880-881` on 181) rather
 * than invented, so the patched code matches on exactly what the unpatched code
 * matched on. Two of the four live release sites use only the raw number, which
 * is why they miss rows — this is the wider of the two behaviours, not a new one.
 */
export const callerIdCandidates = (didNumber: unknown): string[] => {
  const raw = text(didNumber);
  const digits = raw.replace(/\D/g, '');
  return Array.from(new Set([raw, digits ? `+${digits}` : '', digits].filter(Boolean)));
};

/** The `call_forwarding` blob with the default caller id set, the rest kept. */
export const withDefaultCallerId = (callForwarding: unknown, next: string | null): Record<string, unknown> => {
  const blob: Record<string, unknown> =
    callForwarding && typeof callForwarding === 'object' && !Array.isArray(callForwarding)
      ? { ...(callForwarding as Record<string, unknown>) }
      : {};
  const outgoing =
    blob.outgoing_calls && typeof blob.outgoing_calls === 'object' && !Array.isArray(blob.outgoing_calls)
      ? { ...(blob.outgoing_calls as Record<string, unknown>) }
      : {};
  outgoing.default_caller_id = next;
  blob.outgoing_calls = outgoing;
  return blob;
};

/** What the person should show once `releasedNumber` has gone, given what is left. */
export const nextCallerIdFrom = (remaining: DidRow | null | undefined): string | null => {
  const number = text(remaining && remaining.did_number);
  return number ? number : null;
};

/** Whether the value really moves. Both homes are compared as text. */
export const changesCallerId = (before: unknown, after: unknown): boolean =>
  text(before) !== text(after);

/** The identity a writer with no signed-in administrator reads the policy as. */
export const systemActorFor = (companyUuid: string, dbName: string) => ({
  uuid: 'system:governed-write',
  company_uuid: companyUuid,
  db_name: dbName,
  role: 'ADMIN',
});

/**
 * Whether this company has locked the number a person shows.
 *
 * FAILS OPEN and says so. A policy read that throws must not stop a number
 * being released — that is the fail-open the rest of this codebase already has
 * — but it is reported, and the caller records the overwrite as "lock unknown"
 * rather than as "not locked".
 */
export const displayNumberLocked = async (
  auth: unknown,
  deps: GuardDeps,
): Promise<{ locked: boolean; known: boolean }> => {
  try {
    const policy = await deps.readPolicy(auth);
    if (!policy || !policy.source || policy.source === 'none') return { locked: false, known: true };
    return { locked: deps.lockedFieldsIn(policy.settings).indexOf('display_number') !== -1, known: true };
  } catch (error) {
    warnWith(deps, 'governedWriteGuard: could not read the company policy; the write went ahead.', error);
    return { locked: false, known: false };
  }
};

export interface OverwriteNote {
  action: GovernedWriteAction;
  person: PersonRow;
  before: unknown;
  after: unknown;
  /** The signed-in administrator, when there is one. */
  auth?: { uuid?: string | null; role?: string | null; company_uuid?: string | null; db_name?: string | null } | null;
  /** Extra sentence for the audit summary. */
  why?: string;
}

/**
 * Record that an admin action overwrote a locked governed value.
 *
 * NEVER THROWS and never refuses: it is called before the write, never instead
 * of it. Records nothing when the value does not really change, when nothing is
 * locked, or when there is no company to read a policy for.
 */
export const noteGovernedOverwrite = async (note: OverwriteNote, deps: GuardDeps): Promise<boolean> => {
  try {
    if (!changesCallerId(note.before, note.after)) return false;
    const companyUuid = text(note.auth?.company_uuid) || text(note.person?.company_uuid);
    if (!companyUuid) return false;

    let auth = note.auth && text(note.auth.db_name) ? note.auth : null;
    if (!auth) {
      const company = await deps.Company.findOne({
        where: { uuid: companyUuid },
        attributes: ['uuid', 'db_name'],
        raw: true,
      });
      const dbName = text(company && company.db_name);
      if (!dbName) return false;
      auth = systemActorFor(companyUuid, dbName);
    }

    const { locked, known } = await displayNumberLocked(auth, deps);
    if (!locked && known) return false;

    await deps.record(
      {
        company_uuid: companyUuid,
        actor_uuid: text(note.auth?.uuid) || 'system:governed-write',
        actor_role: note.auth?.role ?? 'SYSTEM',
        acting_for_uuid: null,
        client_ip: null,
      },
      {
        action: GOVERNED_WRITE_ACTIONS[note.action],
        entity_type: 'user',
        entity_uuid: note.person?.uuid ?? null,
        summary: known
          ? `This changed a Default Caller ID that the company has locked.${note.why ? ` ${note.why}` : ''}`
          : `This changed a Default Caller ID and the company policy could not be read.${note.why ? ` ${note.why}` : ''}`,
        changes: {
          caller_id: { from: text(note.before) || null, to: text(note.after) || null },
          lock: known ? 'locked' : 'unknown',
        },
      },
    );
    return true;
  } catch (error) {
    warnWith(deps, 'governedWriteGuard: could not record a locked caller-id change; the write went ahead.', error);
    return false;
  }
};

export interface ReleaseRequest {
  /** The number that has just gone. */
  didNumber: unknown;
  /** The company to scope the search to. Omitted means every tenant, which is
   *  what the live code does and what this guard narrows when it can. */
  companyUuid?: string | null;
  action: GovernedWriteAction;
  auth?: OverwriteNote['auth'];
  why?: string;
}

export interface ReleaseOutcome {
  /** One entry per person whose displayed number moved. */
  changed: { uuid: string; from: string | null; to: string | null; audited: boolean }[];
  /** True when the caller should skip its own blind clear. */
  handled: boolean;
}

/**
 * Clear (or re-point) the displayed number of everybody who was showing a
 * number that has just gone.
 *
 * This is what the four live release sites do, plus the three things they do
 * not: it scopes to a company when one is known, it re-resolves the person's
 * remaining number instead of always writing null, and it keeps
 * `call_forwarding.outgoing_calls.default_caller_id` in step with
 * `users.caller_id` — the two homes the C5 feature table declares.
 *
 * `handled: false` means nothing was reached and the caller's own write should
 * still run, so a failure here never silently skips the clear.
 */
export const releaseCallerId = async (request: ReleaseRequest, deps: GuardDeps): Promise<ReleaseOutcome> => {
  const outcome: ReleaseOutcome = { changed: [], handled: false };
  const candidates = callerIdCandidates(request.didNumber);
  if (!candidates.length) return outcome;

  const where: Record<string, unknown> = { caller_id: { [deps.Op.in as string]: candidates } };
  const companyUuid = text(request.companyUuid);
  if (companyUuid) where.company_uuid = companyUuid;

  let people: PersonRow[];
  try {
    people = await deps.User.findAll({ where, attributes: ['uuid', 'company_uuid', 'caller_id', 'call_forwarding'] });
  } catch (error) {
    warnWith(deps, 'governedWriteGuard: could not read the people showing this number.', error);
    return outcome;
  }

  outcome.handled = true;
  for (const person of people) {
    const uuid = text(person.uuid);
    if (!uuid) continue;
    let remaining: DidRow | null = null;
    try {
      remaining = await deps.DIDNumber.findOne({
        where: {
          user_uuid: uuid,
          did_number: { [(deps.Op.not ?? 'not') as string]: candidates },
          deleted_at: null,
        },
      });
    } catch (error) {
      /* A lookup that fails means the default is unknown, and an unknown
         default is cleared rather than guessed. The person then shows the
         company default, which is the same place a new person starts. */
      warnWith(deps, `governedWriteGuard: could not re-resolve a default number for ${uuid}.`, error);
    }
    const next = nextCallerIdFrom(remaining);
    const before = text(person.caller_id) || null;
    if (!changesCallerId(before, next)) continue;

    const audited = await noteGovernedOverwrite(
      { action: request.action, person, before, after: next, auth: request.auth, why: request.why },
      deps,
    );

    try {
      await deps.User.update(
        { caller_id: next, call_forwarding: withDefaultCallerId(person.call_forwarding, next) },
        { where: { uuid } },
      );
    } catch (error) {
      warnWith(deps, `governedWriteGuard: could not update the displayed number for ${uuid}.`, error);
      outcome.handled = false;
      continue;
    }
    outcome.changed.push({ uuid, from: before, to: next, audited });
  }
  return outcome;
};

/**
 * An admin write that sets a person's displayed number, by uuid.
 *
 * The three live sites that set a caller id from a number just bought, ported
 * or imported have only a uuid to hand, and all three write `caller_id` alone
 * — leaving `call_forwarding.outgoing_calls.default_caller_id`, the second home
 * of the same rule, pointing at whatever it pointed at before. This loads the
 * row, records the overwrite if a lock was in force, and writes BOTH homes.
 *
 * Returns `{ handled }`. `handled: false` means nothing was written and the
 * caller's own update should still run, so a failure here never silently skips
 * the assignment.
 */
export const applyCallerIdSet = async (
  args: { userUuid: unknown; next: unknown; action: GovernedWriteAction; auth?: OverwriteNote['auth']; why?: string },
  deps: GuardDeps,
): Promise<{ handled: boolean; audited: boolean; from: string | null; to: string | null }> => {
  const uuid = text(args.userUuid);
  const next = text(args.next) || null;
  if (!uuid) return { handled: false, audited: false, from: null, to: next };

  let person: PersonRow | null = null;
  try {
    const rows = await deps.User.findAll({
      where: { uuid },
      attributes: ['uuid', 'company_uuid', 'caller_id', 'call_forwarding'],
    });
    person = rows && rows.length ? rows[0] : null;
  } catch (error) {
    warnWith(deps, `governedWriteGuard: could not read ${uuid} before setting a displayed number.`, error);
    return { handled: false, audited: false, from: null, to: next };
  }
  if (!person) return { handled: false, audited: false, from: null, to: next };

  const before = text(person.caller_id) || null;
  const audited = await noteGovernedOverwrite(
    { action: args.action, person, before, after: next, auth: args.auth, why: args.why },
    deps,
  );

  try {
    await deps.User.update(
      { caller_id: next, call_forwarding: withDefaultCallerId(person.call_forwarding, next) },
      { where: { uuid } },
    );
  } catch (error) {
    warnWith(deps, `governedWriteGuard: could not set the displayed number for ${uuid}.`, error);
    return { handled: false, audited, from: before, to: next };
  }
  return { handled: true, audited, from: before, to: next };
};

/**
 * An admin write that SETS a governed value (a number bought, ported, imported
 * or assigned), rather than clearing it.
 *
 * Returns the `call_forwarding` the caller should write beside `caller_id`, so
 * the second home never falls behind the first. Records the overwrite when a
 * lock was in force. Never refuses.
 */
export const setCallerId = async (
  args: { person: PersonRow; next: unknown; action: GovernedWriteAction; auth?: OverwriteNote['auth']; why?: string },
  deps: GuardDeps,
): Promise<{ caller_id: string | null; call_forwarding: Record<string, unknown>; audited: boolean }> => {
  const next = text(args.next) || null;
  const audited = await noteGovernedOverwrite(
    { action: args.action, person: args.person, before: args.person?.caller_id ?? null, after: next, auth: args.auth, why: args.why },
    deps,
  );
  return { caller_id: next, call_forwarding: withDefaultCallerId(args.person?.call_forwarding, next), audited };
};

/* ==========================================================================
   ADDED BY C6b — ADDITIVELY. Nothing above this line changed.

   Everything above answers one feature: `display_number`. Its action table,
   its `displayNumberLocked` read and its `changes` payload are all caller-id
   shaped, which is exactly why R-2's finding was left open rather than forced
   through them.

   `person-delete-routing-clear` (`UserController.js:881`, and after C7 the
   same statement inside the re-ordered block) is a DIFFERENT feature:
   removing a person rewrites a colleague's
   `call_forwarding.incoming_calls.closed_hour_action` — the second declared
   home of `business_hours` — back to that colleague's own voicemail
   (`helpers/removalRouting.js:183-185` on 181).

   The write is right and is never refused. Removing somebody has to be able to
   re-point routing that named them, or a company is left ringing a person who
   is gone. What was wrong is the SILENCE when that rule is locked.

   IT TAKES THE LOCK ANSWER, IT DOES NOT READ IT. Everything above reads the
   policy through `deps.readPolicy` and `deps.lockedFieldsIn`, both of which
   only ever ask about `display_number`. Rather than widen those — which would
   change the behaviour of exports another lane has already delivered and
   tested — this asks its caller. The call site wires it to C6b's
   `governedFieldGuard.lockDecisionFor`, which asks the two services the
   deployed `CompanyPolicyLock` middleware asks and is already exercised. So
   there is still exactly one opinion in the platform about what a lock is.
   ========================================================================== */

/** The action name this addition writes. Separate from `GOVERNED_WRITE_ACTIONS`
    so that export's value is not changed by adding to it. */
export const GOVERNED_ROUTING_ACTIONS = {
  removeRewroteLocked: 'person.remove.locked_routing_rewritten',
} as const;

export interface RoutingRewriteDeps {
  /** Whether this company has locked `feature` for this person. C6b's
   *  `governedFieldGuard.lockDecisionFor` is what the call site passes. */
  isFeatureLocked: (feature: string) => Promise<{ locked: boolean; known: boolean }>;
  /** `AuditLogService.record`. It redacts `changes` through
   *  `helpers/auditRedaction.redactAuditValue` on the way in
   *  (AuditLogService.js:109 on 181), so the values handed over here go through
   *  exactly the same rules as every other audit row and this file does not
   *  redact anything a second time. */
  record: (actor: unknown, event: unknown) => Promise<unknown>;
  /** Where a swallowed failure is reported. Defaults to console.error. */
  warn?: (message: string, detail?: unknown) => void;
}

/** One sub-path of a blob, read safely. */
export const readRoutingSlot = (blob: unknown, path: string): unknown => {
  const keys = String(path).split('.');
  if (keys.some((key) => key === '__proto__' || key === 'prototype' || key === 'constructor')) return undefined;
  let at: unknown = blob;
  for (const key of keys) {
    if (!at || typeof at !== 'object' || Array.isArray(at)) return undefined;
    at = (at as Record<string, unknown>)[key];
  }
  return at;
};

export interface RoutingRewriteNote {
  /** The governed feature whose home moved, e.g. `business_hours`. */
  feature: string;
  /** The COLLEAGUE whose routing was rewritten — the subject of the entry. */
  person: PersonRow;
  /** The person being removed, whose extension was taken out. */
  removedUuid?: unknown;
  /** The sub-paths that really moved, as the routing helper reported them. */
  slots: string[];
  /** The colleague's blob before and after. Read per slot. */
  beforeBlob: unknown;
  afterBlob: unknown;
  /** The administrator doing the removal, when there is one. */
  auth?: OverwriteNote['auth'];
}

/**
 * Record that removing a person rewrote a governed routing rule the company
 * had LOCKED.
 *
 * NEVER THROWS and NEVER REFUSES: it is called beside the write, never instead
 * of it. Records nothing when no governed slot moved, when nothing is locked,
 * or when there is no company to ask about — and that last silence is the
 * control the suite pairs every locked case against.
 */
export const noteRoutingRewrite = async (
  note: RoutingRewriteNote,
  deps: RoutingRewriteDeps,
): Promise<boolean> => {
  const sink = deps && typeof deps.warn === 'function' ? deps.warn : console.error;
  try {
    const slots = Array.isArray(note.slots) ? note.slots.filter((slot) => text(slot)) : [];
    if (!slots.length) return false;
    const companyUuid = text(note.auth?.company_uuid) || text(note.person?.company_uuid);
    if (!companyUuid) return false;

    const { locked, known } = await deps.isFeatureLocked(note.feature);
    /* Not locked, and we know it: nothing to say. An unreadable policy is NOT
       the same answer and is recorded, marked `unknown`, because a rewrite that
       might have broken a lock is worth a line either way. */
    if (!locked && known) return false;

    const destination: Record<string, { from: unknown; to: unknown }> = {};
    slots.forEach((slot) => {
      destination[slot] = {
        from: readRoutingSlot(note.beforeBlob, slot),
        to: readRoutingSlot(note.afterBlob, slot),
      };
    });

    await deps.record(
      {
        company_uuid: companyUuid,
        actor_uuid: text(note.auth?.uuid) || 'system:governed-write',
        actor_role: note.auth?.role ?? 'SYSTEM',
        acting_for_uuid: null,
        client_ip: null,
      },
      {
        action: GOVERNED_ROUTING_ACTIONS.removeRewroteLocked,
        entity_type: 'user',
        /* WHOSE rule moved — the colleague, not the person being removed. */
        entity_uuid: note.person?.uuid ?? null,
        summary: known
          ? `Removing a colleague changed this person's ${note.feature} routing, which the company has locked.`
          : `Removing a colleague changed this person's ${note.feature} routing and the company policy could not be read.`,
        changes: {
          locked_rule: note.feature,
          slots,
          removed_person: text(note.removedUuid) || null,
          destination,
          lock: known ? 'locked' : 'unknown',
        },
      },
    );
    return true;
  } catch (error) {
    sink('governedWriteGuard: could not record a locked routing rewrite; the removal went ahead.', error);
    return false;
  }
};
