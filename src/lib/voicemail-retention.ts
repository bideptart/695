/* How long a voicemail is kept — the company value that is live today, and the
 * four-level cascade C10 adds over it.
 *
 * -----------------------------------------------------------------------------
 * WHAT WAS HERE BEFORE, AND IS UNCHANGED
 *
 * `readVoicemailRetention` reads exactly one place, `settings.company_policies
 * .data_retention.voicemails`, because that is exactly what the nightly sweep
 * reads: `retentionRuleFrom` and `readCompanyPolicies` in
 * `/var/www/prod/default-api/dist/services/RetentionSweepService.js:90` and
 * `:116` on 181 (read 21 September 2026, md5 a5a6899d99ba40c902a0b7999b9c4db6).
 * That function and its three companions below are untouched: they are what the
 * running system does, and a screen that stopped agreeing with them would be
 * lying about a deletion.
 *
 * §9.4 of the specification is the defect: "a company-wide value with no office,
 * department or person level beneath it. Today a company cannot say 'the contact
 * centre keeps messages for a year, everyone else for thirty days.'"
 *
 * -----------------------------------------------------------------------------
 * THE FOURTH LEVEL, AND WHY IT IS NOT A SECOND RESOLVER
 *
 * Retention is the only voicemail setting with FOUR levels: company -> office ->
 * department or contact centre -> person. The one resolver
 * (`settings-resolver.ts`) has three, because the two implementations running on
 * 181 have three, and growing it to four would put this browser out of step with
 * the switch on every other setting as well.
 *
 * So `resolveVoicemailRetention` calls that resolver for the three levels it
 * owns and INTERPOSES the group level between office and person, under the same
 * two rules the resolver itself uses: nearest wins, and a parent lock outranks
 * everything below it. That interposition is ~20 lines, it is right here beside
 * the cascade it belongs to, and it is what `tests/voicemail-retention-cascade-
 * test.cjs` drives directly.
 *
 * -----------------------------------------------------------------------------
 * A LEGAL HOLD BEATS EVERY LEVEL, INCLUDING A LOCK. A hold is not a retention
 * value; it is a refusal to delete. It can sit on the company (the live
 * `retention_policies` table, `legal_hold = 1`, read at
 * RetentionSweepService.js:136) or, as C10 adds, on one mailbox. Held, the
 * resolved answer is `indefinite` with a reason, whatever any level said.
 *
 * PURE. No React, no network, no clock of its own. */

import { resolveSetting, type LockAuthor } from '@/lib/settings-resolver';
import { readRuleFlags } from '@/lib/company-rule-flags';
import { VOICEMAIL_RETENTION_KEY } from '@/lib/voicemail-cascade';

export type VoicemailRetentionPolicy =
  | { mode: 'indefinite'; days: null }
  | { mode: 'days'; days: number }
  | { mode: 'immediate'; days: null };

const DEFAULT_POLICY: VoicemailRetentionPolicy = { mode: 'indefinite', days: null };
const MAX_DAYS = 3650;

const objectFrom = (value: unknown): Record<string, any> => {
  if (!value) return {};
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }
  return typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, any>)
    : {};
};

/** Read the same company policy that the server's nightly retention sweep enforces. */
export const readVoicemailRetention = (settings: unknown): VoicemailRetentionPolicy => {
  const root = objectFrom(settings);
  const policies = objectFrom(root.company_policies);
  const retention = objectFrom(policies.data_retention);
  const voicemail = objectFrom(retention.voicemails);

  if (voicemail.mode === 'immediate') return { mode: 'immediate', days: null };
  if (voicemail.mode !== 'days') return DEFAULT_POLICY;

  const days = Number(voicemail.days);
  if (!Number.isFinite(days) || days < 1) return DEFAULT_POLICY;
  return { mode: 'days', days: Math.min(MAX_DAYS, Math.floor(days)) };
};

export const voicemailRetentionSummary = (policy: VoicemailRetentionPolicy): string => {
  if (policy.mode === 'days') {
    return `Voicemail audio and transcripts are kept for ${policy.days} ${policy.days === 1 ? 'day' : 'days'}. The call remains in history after they are permanently deleted.`;
  }
  if (policy.mode === 'immediate') {
    return 'Voicemail audio and transcripts are permanently deleted during the next nightly cleanup. The call remains in history.';
  }
  return 'Voicemail audio and transcripts are kept until someone deletes them or an administrator sets a retention period.';
};

export const voicemailDeletionDate = (
  policy: VoicemailRetentionPolicy,
  startedAt: unknown,
): Date | null => {
  if (policy.mode !== 'days') return null;
  const started = new Date(String(startedAt ?? ''));
  if (Number.isNaN(started.getTime())) return null;
  return new Date(started.getTime() + policy.days * 86_400_000);
};

const formatDate = (date: Date, timeZone?: string): string => {
  const options: Intl.DateTimeFormatOptions = {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...(timeZone ? { timeZone } : {}),
  };
  try {
    return new Intl.DateTimeFormat(undefined, options).format(date);
  } catch {
    delete options.timeZone;
    return new Intl.DateTimeFormat(undefined, options).format(date);
  }
};

export const voicemailDeletionLabel = (
  policy: VoicemailRetentionPolicy,
  startedAt: unknown,
  timeZone?: string,
  now = new Date(),
): string => {
  if (policy.mode === 'indefinite') return 'Kept until deleted';
  if (policy.mode === 'immediate') return 'Deletes during next nightly cleanup';

  const date = voicemailDeletionDate(policy, startedAt);
  if (!date) return `Deletes after ${policy.days} ${policy.days === 1 ? 'day' : 'days'}`;
  if (date.getTime() <= now.getTime()) return 'Scheduled for deletion';
  return `Deletes ${formatDate(date, timeZone)}`;
};

/* ========================================================================= */
/* C10 — the four-level cascade, and the legal hold that beats it            */
/* ========================================================================= */

/** Company, office, department/contact centre, person — most general first. */
export const RETENTION_LEVELS = ['company', 'office', 'group', 'person'] as const;
export type RetentionLevel = (typeof RETENTION_LEVELS)[number];

/** Which level supplied the answer. `default` means no level set one. */
export type RetentionSource = RetentionLevel | 'default';

/* A department and a contact centre are different things (§5) and hold
   retention the same way, so one level covers both and the noun says which. */
export type RetentionGroupKind = 'department' | 'contact_centre';

export interface LegalHold {
  /** Where the hold sits. A company hold covers every mailbox under it. */
  scope: 'company' | 'mailbox';
  /** The mailbox a `mailbox` hold is on, by extension. */
  mailbox?: string | null;
  /** Why, in the words the purge log will print. */
  reason?: string | null;
  /** Who placed it and when, when the store records it. */
  placedBy?: LockAuthor | null;
}

export interface ResolvedRetention {
  /** The rule in force, after any hold. */
  value: VoicemailRetentionPolicy;
  /** Which level supplied it. A hold is not a source — see `heldBy`. */
  source: RetentionSource;
  /** The group kind, when `source` is `group`. */
  groupKind: RetentionGroupKind | null;
  /** True when a parent level stops the levels below changing it. */
  locked: boolean;
  lockedAt: 'company' | 'office' | null;
  lockedBy: LockAuthor | null;
  editable: boolean;
  /** The hold in force, or null. A hold forces `value` to `indefinite`. */
  heldBy: LegalHold | null;
  /** What the rule would have been had the hold not been there. */
  ruleWithoutHold: VoicemailRetentionPolicy;
}

/** One stored retention node, in the shape any level writes it. */
export const readRetentionNode = (raw: unknown): VoicemailRetentionPolicy | null => {
  const node = objectFrom(raw);
  if (node.mode === 'immediate') return { mode: 'immediate', days: null };
  if (node.mode === 'indefinite') return DEFAULT_POLICY;
  if (node.mode !== 'days') return null;
  const days = Number(node.days);
  if (!Number.isFinite(days) || days < 1) return null;
  return { mode: 'days', days: Math.min(MAX_DAYS, Math.floor(days)) };
};

export const writeRetentionNode = (policy: VoicemailRetentionPolicy): Record<string, any> =>
  policy.mode === 'days' ? { mode: 'days', days: policy.days } : { mode: policy.mode, days: null };

/* The resolver reads flags and value off ONE node, so each level is normalised
   into that shape from wherever it really stores the rule. */
const retentionNode = (
  policy: VoicemailRetentionPolicy | null,
  flags: { apply: boolean; locked: boolean },
): Record<string, any> =>
  policy
    ? { [VOICEMAIL_RETENTION_KEY]: { apply: flags.apply, locked: flags.locked, value: policy } }
    : {};

/** The company's blob. The live `company_policies` path is what the sweep reads. */
export const normaliseCompanyRetention = (settings: unknown): Record<string, any> => {
  const root = objectFrom(settings);
  const block = objectFrom(root.voicemail_pin);
  /* C10's own node wins when an admin has saved one; otherwise the value the
     nightly sweep is running on today, so nothing changes under anyone. Read
     through `readRetentionNode` rather than `readVoicemailRetention`, which
     answers `indefinite` for a company that has said nothing — a real answer
     there, and here it would make every company look like it had set a rule. */
  const policy =
    readRetentionNode(block.retention) ??
    readRetentionNode(objectFrom(objectFrom(root.company_policies).data_retention).voicemails);
  const flags = readRuleFlags(root, 'voicemail');
  /* Retention is always applied — it is a compliance rule, not a starting
     point. Whether it is LOCKED against the levels below is the admin's choice. */
  return retentionNode(policy, { apply: true, locked: flags.locked });
};

/** One office's `voicemail_pin` policy row settings. */
export const normaliseOfficeRetention = (sectionSettings: unknown): Record<string, any> => {
  const block = objectFrom(sectionSettings);
  return retentionNode(readRetentionNode(block.retention), {
    apply: true,
    locked: block.locked === true,
  });
};

/** A person's own settings blob. */
export const normalisePersonRetention = (settings: unknown): Record<string, any> => {
  const policy = readRetentionNode(objectFrom(objectFrom(settings).voicemail_pin).retention);
  return policy ? { [VOICEMAIL_RETENTION_KEY]: { value: policy } } : {};
};

/** A department's or contact centre's record. Two shapes, both seen in tenant data. */
export const readGroupRetention = (group: unknown): VoicemailRetentionPolicy | null => {
  const record = objectFrom(group);
  const settings = objectFrom(record.settings);
  return (
    readRetentionNode(objectFrom(settings.voicemail).retention) ??
    readRetentionNode(objectFrom(record.voicemail).retention)
  );
};

export interface ResolveRetentionInput {
  /** The company record's settings blob. */
  company?: unknown;
  /** The office's `voicemail_pin` policy row settings. */
  officeSection?: unknown;
  /** The department or contact centre this mailbox belongs to, if any. */
  group?: unknown;
  groupKind?: RetentionGroupKind | null;
  /** The person's own settings blob, when the mailbox is a person's. */
  person?: unknown;
  /** Every hold that could cover this mailbox. A company hold wins. */
  holds?: LegalHold[];
  /** The mailbox's extension, for matching a `mailbox` hold. */
  mailbox?: string | null;
  companyLockAuthor?: LockAuthor | null;
  officeLockAuthor?: LockAuthor | null;
}

const HELD: VoicemailRetentionPolicy = { mode: 'indefinite', days: null };

/** The hold that covers this mailbox, or null. A company hold covers everything. */
export const holdFor = (
  holds: LegalHold[] | undefined,
  mailbox?: string | null,
): LegalHold | null => {
  const all = Array.isArray(holds) ? holds : [];
  const company = all.find((hold) => hold && hold.scope === 'company');
  if (company) return company;
  const ext = String(mailbox ?? '').trim();
  if (!ext) return null;
  return (
    all.find((hold) => hold && hold.scope === 'mailbox' && String(hold.mailbox ?? '').trim() === ext) ??
    null
  );
};

/**
 * Company → office → department/contact centre → person, most specific winning,
 * with a parent lock outranking everything below it and a legal hold outranking
 * the lot.
 *
 * The three levels the one resolver owns go through it. The group level is
 * interposed here, under the same two rules — see the file header.
 */
export const resolveVoicemailRetention = (input: ResolveRetentionInput): ResolvedRetention => {
  const base = resolveSetting({
    key: VOICEMAIL_RETENTION_KEY,
    company: normaliseCompanyRetention(input.company),
    office: normaliseOfficeRetention(input.officeSection),
    person: normalisePersonRetention(input.person),
    companyLockAuthor: input.companyLockAuthor ?? null,
    officeLockAuthor: input.officeLockAuthor ?? null,
  });

  const fromResolver =
    base.value && typeof base.value === 'object'
      ? ((base.value as any).value as VoicemailRetentionPolicy | null)
      : null;

  let rule: VoicemailRetentionPolicy = fromResolver ?? DEFAULT_POLICY;
  let source: RetentionSource = base.source as RetentionSource;
  let groupKind: RetentionGroupKind | null = null;

  /* The interposition. A group may override an office or a company, and may not
     override a parent LOCK or the person's own value — exactly the ladder the
     resolver runs, one rung longer. */
  const groupRule = readGroupRetention(input.group);
  if (groupRule && !base.locked && base.source !== 'person') {
    rule = groupRule;
    source = 'group';
    groupKind = input.groupKind ?? 'department';
  }

  const held = holdFor(input.holds, input.mailbox);

  return {
    value: held ? HELD : rule,
    source,
    groupKind,
    locked: base.locked,
    lockedAt: base.lockedAt,
    lockedBy: base.lockedBy,
    editable: !base.locked && !held,
    heldBy: held,
    ruleWithoutHold: rule,
  };
};

/** Where this answer came from, in one short tag beside the control. */
export const retentionSourceTag = (
  resolved: Pick<ResolvedRetention, 'source' | 'groupKind' | 'heldBy'>,
  names?: { office?: string | null; group?: string | null },
): string => {
  if (resolved.heldBy) return 'Held — nothing is deleted';
  if (resolved.source === 'company') return 'From company default';
  if (resolved.source === 'office') {
    const name = String(names?.office ?? '').trim();
    return name ? `From ${name}` : 'From your office';
  }
  if (resolved.source === 'group') {
    const name = String(names?.group ?? '').trim();
    if (name) return `From ${name}`;
    return resolved.groupKind === 'contact_centre'
      ? 'From this contact centre'
      : 'From this department';
  }
  if (resolved.source === 'person') return 'Set by you';
  return 'Not set';
};

/* ---- Which clock, and where it does and does not matter ----------------- */

/**
 * The timezone a retention date is SHOWN in, in the order C13 settled on:
 * the object's own, then its office's, then the company's, then the server's.
 *
 * WHAT THIS DOES NOT CHANGE, AND WHY. Retention is counted in elapsed time,
 * not in calendar days: the running sweep compares `start_stamp` against
 * `now - days * 86400 * 1000` (`RetentionSweepService.js:110` on 181), and so
 * does `shouldPurge` in the C10 package. A day is 86,400,000 milliseconds in
 * every timezone, so `resolveVoicemailRetention` and `pinHasExpired` are
 * already timezone-independent and are deliberately left that way — moving
 * either to a local-midnight boundary would put the browser out of step with
 * the job that actually deletes the file.
 *
 * Where the clock DOES matter is the sentence a person reads. "Deletes
 * 23 October" is a date, and a date is a fact about somebody's calendar; this
 * is what `voicemailDeletionLabel`'s `timeZone` argument should be given.
 */
export const retentionTimezone = (input: {
  /** The mailbox owner's own timezone, when it has one. */
  object?: string | null;
  /** `sites.timezone` for the office it belongs to. */
  office?: string | null;
  /** The company default. */
  company?: string | null;
}): { timezone: string; source: 'object' | 'office' | 'company' | 'server' } => {
  const own = String(input.object ?? '').trim();
  if (own) return { timezone: own, source: 'object' };
  const office = String(input.office ?? '').trim();
  if (office) return { timezone: office, source: 'office' };
  const company = String(input.company ?? '').trim();
  if (company) return { timezone: company, source: 'company' };
  return { timezone: '', source: 'server' };
};

/** What the purge job prints when it skips a message, in plain words. */
export const describeRetentionSkip = (resolved: ResolvedRetention): string => {
  if (resolved.heldBy) {
    const where =
      resolved.heldBy.scope === 'company' ? 'the whole company' : `mailbox ${resolved.heldBy.mailbox}`;
    const why = String(resolved.heldBy.reason ?? '').trim();
    return `legal hold on ${where}${why ? ` (${why})` : ''}`;
  }
  if (resolved.value.mode === 'indefinite') return 'kept until somebody deletes it';
  return '';
};

/* ---- The legal hold, and whether it can hold anything yet ---------------- */

/**
 * AUDIT D-3. `retention_policies` — the table the LIVE nightly sweep's
 * `legalHoldFor` has always read — exists in NO schema on 181, and neither does
 * C10's new per-mailbox `voicemail_legal_holds`. `information_schema.tables`
 * returns 0 rows for both `%retention%` and `%hold%`, against a control of 4
 * rows for `%voicemail%`. So the company legal hold this screen has always
 * offered has never held anything, and the sweep could not tell "no hold" from
 * "nobody could look".
 *
 * The sweep now treats a missing hold table as UNKNOWN and holds. The screen
 * must not go on saying a hold stops a deletion until the table is there.
 */
export const LEGAL_HOLD_CAPABILITY = 'voicemail_legal_hold';

/** Said wherever a legal hold is mentioned while the storage is absent. */
export const LEGAL_HOLD_PENDING_LABEL = 'Legal hold is not switched on yet';

export const LEGAL_HOLD_PENDING_NOTE =
  'A legal hold cannot be placed yet: the table that would record one has not been '
  + 'installed. Until it is, the nightly cleanup does not delete any voicemail at all '
  + 'for this company - it holds everything, because it cannot check for a hold. This '
  + 'becomes real once the release that adds that table is installed.';

/** What the retention card says once a hold really can be placed. */
export const LEGAL_HOLD_LIVE_NOTE = 'Nothing is removed while a legal hold is set.';

/**
 * Absent means FALSE, the same rule `readListenCapability` and
 * `readRoutingOptionsCapability` use: a server that has never heard of this
 * flag is a server whose hold table is not there.
 */
export const readLegalHoldCapability = (catalog: unknown): boolean => {
  if (Array.isArray(catalog)) {
    return catalog.some((name) => String(name ?? '').trim() === LEGAL_HOLD_CAPABILITY);
  }
  if (catalog && typeof catalog === 'object') {
    const list = (catalog as any).capabilities;
    if (Array.isArray(list)) {
      return list.some((name) => String(name ?? '').trim() === LEGAL_HOLD_CAPABILITY);
    }
    return (catalog as any)[LEGAL_HOLD_CAPABILITY] === true;
  }
  return false;
};

/** The one sentence the Data retention card shows about holds. */
export const legalHoldNote = (capable: boolean): string =>
  (capable ? LEGAL_HOLD_LIVE_NOTE : LEGAL_HOLD_PENDING_NOTE);
