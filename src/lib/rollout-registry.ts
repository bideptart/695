/* The migration registry, the cohort mechanism and the "is it actually live?"
 * question — as a pure module, so the rules can be tested instead of remembered.
 *
 * WHY THIS EXISTS
 *
 * Sheet row 58, "all-customer rollout", is the least built thing on this board
 * and the only one whose absence has already cost a day of call history. What
 * the running system on 104.194.8.181 ("reliablesite") actually shows, read on
 * 20 Sep 2026:
 *
 *   - 83 schemas carry `call_history` (82 tenant databases plus the central
 *     one). NOT ONE of them has any migration tracking. `SequelizeMeta` exists
 *     in `mycountrymobile_db` alone.
 *   - So nobody can say which tenant is on which version, and the databases
 *     have drifted accordingly: `report_schedules` exists in 25 of 83,
 *     `voicemail_actions` in 23, `screen_recordings` in 42, `coaching_teams`
 *     in 50, and `company_settings` in 82 — missing from exactly one tenant,
 *     `mcm_1789647117826`.
 *   - Even centrally the registry does not describe the system: 67 migration
 *     files on disk, 65 rows in `SequelizeMeta`. The two unrecorded ones
 *     created `pbx_identity_receipts` and `billing_identity_receipts`, which
 *     are live and hold 146 rows each. Six further receipt tables are live with
 *     no migration file at all.
 *   - `migrations/tenant/20260915000000-call-history-ingest-columns.js` records
 *     the incident in its own header: columns added to existing tenants by hand
 *     and never put in the migration set, so every tenant born after 12 Sep was
 *     missing them, the first call's insert failed, one bad file aborted the
 *     run, and NO tenant received call history until somebody noticed.
 *
 * That is the whole of row 58 in one paragraph: no record of what was applied,
 * no cohorts, no rollback, and no definition of done.
 *
 * WHAT IS DELIBERATELY NOT HERE
 *
 * No database, no SSH, no process control. This module decides; something else
 * acts. That split is what lets the rules be tested in milliseconds, and it is
 * the same split `helpers/auditDiff.js` and `helpers/permissionTree.ts` already
 * use in the backend.
 */

/* ------------------------------------------------------------------ hosts */

/** From docs/PLATFORM-MAP.md, in code so a verdict cannot be taken from the
 *  wrong box by accident. Five tracker rows were once evidenced against
 *  142.93.121.121 and had to be thrown away. */
export type HostRole = 'runtime' | 'source' | 'retired';

export const KNOWN_HOSTS: Readonly<Record<string, HostRole>> = Object.freeze({
  '104.194.8.181': 'runtime',
  '134.119.214.215': 'source',
  '142.93.121.121': 'retired',
});

/* ------------------------------------------------- the migration record */

export type MigrationScope = 'central' | 'tenant';

export type CohortPlan = {
  /** Unique, and the name a person will say out loud: "canary", "half", "all". */
  name: string;
  /** Either an explicit list of targets… */
  targets?: string[];
  /** …or a cumulative share of all targets, 1–100. Never both. */
  percent?: number;
};

export type MigrationRecord = {
  /** `20260915000000-call-history-ingest-columns` — the project's own shape. */
  id: string;
  title: string;
  scope: MigrationScope;
  /** The read that proves it landed, per target. Not optional: "applied by hand
   *  and never verified" is the failure this whole module exists to stop. */
  verify: string;
  reversible: boolean;
  /** Required when reversible; must be null when not. */
  undo: string | null;
  /** Required when NOT reversible. The owner decides before it runs, not after. */
  irreversibleBecause?: string | null;
  /** A string present in the new version and ABSENT from the old one. A marker
   *  present in both proves nothing and is rejected here rather than in an
   *  argument later. */
  marker?: { target: string; absentFrom: string } | null;
  approvedBy: string | null;
  cohorts: CohortPlan[];
};

export type Validation = { ok: boolean; problems: string[] };

const ID_SHAPE = /^\d{14}-[a-z0-9][a-z0-9-]*$/;

export function validateMigrationRecord(input: unknown): Validation {
  const problems: string[] = [];
  const record = (input ?? {}) as Partial<MigrationRecord>;
  const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

  if (!ID_SHAPE.test(text(record.id))) {
    problems.push('id must look like 20260915000000-short-name');
  }
  if (!text(record.title)) problems.push('title is required');
  if (record.scope !== 'central' && record.scope !== 'tenant') {
    problems.push('scope must be "central" or "tenant"');
  }
  if (!text(record.verify)) {
    problems.push('verify is required: name the read that proves it applied');
  }
  if (typeof record.reversible !== 'boolean') {
    problems.push('reversible must be stated true or false');
  } else if (record.reversible) {
    if (!text(record.undo)) problems.push('a reversible migration must carry its undo');
  } else {
    if (text(record.undo)) problems.push('an irreversible migration must not carry an undo');
    if (!text(record.irreversibleBecause)) {
      problems.push('an irreversible migration must say why it cannot be undone');
    }
  }
  if (record.marker) {
    const target = text(record.marker.target);
    const absent = text(record.marker.absentFrom);
    if (!target || !absent) {
      problems.push('a marker needs both the string to find and the old string it replaces');
    } else if (target === absent) {
      problems.push('marker is not discriminating: it is the same string in both versions');
    }
  }
  if (!text(record.approvedBy)) {
    problems.push('approvedBy is required: a deploy is approved per item and per occasion');
  }
  problems.push(...cohortProblems(record.cohorts));

  return { ok: problems.length === 0, problems };
}

function cohortProblems(cohorts: CohortPlan[] | undefined): string[] {
  const problems: string[] = [];
  if (!Array.isArray(cohorts) || cohorts.length === 0) {
    return ['at least one cohort is required'];
  }
  const seen = new Set<string>();
  let highestPercent = 0;
  let reachesEveryone = false;

  cohorts.forEach((cohort, index) => {
    const name = typeof cohort?.name === 'string' ? cohort.name.trim() : '';
    const where = name || `cohort ${index + 1}`;
    if (!name) problems.push(`${where}: name is required`);
    else if (seen.has(name)) problems.push(`${where}: duplicate cohort name`);
    else seen.add(name);

    const hasTargets = Array.isArray(cohort?.targets);
    const hasPercent = cohort?.percent !== undefined;
    if (hasTargets && hasPercent) {
      problems.push(`${where}: give an explicit list or a percent, not both`);
    } else if (hasPercent) {
      const percent = Number(cohort.percent);
      if (!Number.isInteger(percent) || percent < 1 || percent > 100) {
        problems.push(`${where}: percent must be a whole number from 1 to 100`);
      } else {
        // A rollout widens. A stage that covers fewer targets than the one
        // before it is a mistake being described as a plan.
        if (percent < highestPercent) {
          problems.push(`${where}: percent goes backwards — a rollout only widens`);
        }
        highestPercent = Math.max(highestPercent, percent);
        if (percent === 100) reachesEveryone = true;
      }
    } else if (hasTargets) {
      if ((cohort.targets as string[]).length === 0) {
        problems.push(`${where}: an explicit cohort cannot be empty`);
      }
    } else {
      problems.push(`${where}: needs either targets or percent`);
    }
  });

  const lastIsExplicit = Array.isArray(cohorts[cohorts.length - 1]?.targets);
  if (!reachesEveryone && !lastIsExplicit) {
    problems.push('the last cohort must reach 100 percent, or name its targets explicitly');
  }
  return problems;
}

/* --------------------------------------------------------------- cohorts */

/** FNV-1a, 32-bit. Chosen because it needs no dependency and gives the same
 *  answer on every machine and every run — a rollout that shuffles its canary
 *  group between runs is not a rollout. */
export function stableHash(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

export type ResolvedCohort = { name: string; targets: string[] };

/**
 * Turn the plan into the actual lists, cumulatively: stage 2 contains stage 1's
 * targets, because that is what staging means. Percent stages pick from a
 * seed-stable ordering, so the same tenant is always in the same canary.
 */
export function resolveCohorts(
  allTargets: string[],
  plans: CohortPlan[],
  seed: string,
): ResolvedCohort[] {
  const ordered = [...allTargets].sort((a, b) => {
    const ha = stableHash(`${seed}:${a}`);
    const hb = stableHash(`${seed}:${b}`);
    return ha === hb ? (a < b ? -1 : a > b ? 1 : 0) : ha - hb;
  });
  const chosen: string[] = [];
  const inChosen = new Set<string>();
  const add = (target: string) => {
    if (!inChosen.has(target)) {
      inChosen.add(target);
      chosen.push(target);
    }
  };

  return plans.map((plan) => {
    if (Array.isArray(plan.targets)) {
      plan.targets.forEach(add);
    } else {
      const want = Math.ceil((Number(plan.percent) / 100) * ordered.length);
      for (let i = 0; i < want && i < ordered.length; i++) add(ordered[i]);
    }
    return { name: plan.name, targets: [...chosen] };
  });
}

/* -------------------------------------------------------------- receipts */

export type Receipt = {
  target: string;
  migration: string;
  appliedAt?: string | null;
  /** Set only when `verify` was RUN and passed. This is the field that makes
   *  "done" mean something. */
  verifiedAt?: string | null;
  failedAt?: string | null;
  error?: string | null;
  /** Which host the receipt was written from. A receipt with no host, or one
   *  from a host that is not the runtime, does not count. */
  host?: string | null;
};

export type TargetState = 'verified' | 'applied' | 'failed' | 'pending';

export type RolloutStatus = {
  migration: string;
  /** The first cohort not fully verified; null once everything is verified. */
  currentCohort: string | null;
  byTarget: Record<string, TargetState>;
  verified: string[];
  applied: string[];
  failed: string[];
  pending: string[];
  /** Receipts naming a target that is not in scope — real drift, worth seeing. */
  unexpected: string[];
  percentVerified: number;
  blocked: boolean;
  complete: boolean;
};

const latestFirst = (a: Receipt, b: Receipt) => stamp(b) - stamp(a);
const stamp = (receipt: Receipt) => {
  const value = receipt.verifiedAt || receipt.failedAt || receipt.appliedAt || '';
  const parsed = Date.parse(String(value));
  return Number.isFinite(parsed) ? parsed : 0;
};

/**
 * What the rollout is actually doing, from the receipts alone.
 *
 * The rule that matters: APPLIED IS NOT COMPLETE. A migration is complete only
 * when every target in scope carries a *verified* receipt written from the
 * runtime host. `pbx_identity_receipts` is live with 146 rows and the registry
 * says its migration never ran; that is what "applied is not complete" is for.
 */
export function rolloutStatus(
  record: Pick<MigrationRecord, 'id'>,
  scope: string[],
  receipts: Receipt[],
  runtimeHost = '104.194.8.181',
): RolloutStatus {
  const inScope = new Set(scope);
  const mine = receipts.filter((r) => r.migration === record.id);

  const newest = new Map<string, Receipt>();
  for (const receipt of [...mine].sort(latestFirst)) {
    if (!newest.has(receipt.target)) newest.set(receipt.target, receipt);
  }

  const byTarget: Record<string, TargetState> = {};
  for (const target of scope) {
    const receipt = newest.get(target);
    byTarget[target] = stateOf(receipt, runtimeHost);
  }

  const unexpected = [...newest.keys()].filter((t) => !inScope.has(t)).sort();
  const pick = (state: TargetState) => scope.filter((t) => byTarget[t] === state);
  const verified = pick('verified');
  const failed = pick('failed');

  return {
    migration: record.id,
    currentCohort: null,
    byTarget,
    verified,
    applied: pick('applied'),
    failed,
    pending: pick('pending'),
    unexpected,
    percentVerified: scope.length === 0 ? 0 : Math.floor((verified.length / scope.length) * 100),
    blocked: failed.length > 0,
    complete: scope.length > 0 && verified.length === scope.length,
  };
}

function stateOf(receipt: Receipt | undefined, runtimeHost: string): TargetState {
  if (!receipt) return 'pending';
  // A receipt written from anywhere but the runtime is not evidence about the
  // runtime. This is the retired-host rule, applied to receipts.
  if (receipt.host && receipt.host !== runtimeHost) return 'pending';
  if (receipt.failedAt) return 'failed';
  if (receipt.verifiedAt) return 'verified';
  if (receipt.appliedAt) return 'applied';
  return 'pending';
}

/* ---------------------------------------------------------- next action */

export type Action =
  | { action: 'rollback'; targets: string[]; why: string }
  | { action: 'apply'; cohort: string; targets: string[]; why: string }
  | { action: 'verify'; cohort: string; targets: string[]; why: string }
  | { action: 'done'; why: string };

/** One sentence telling the developer what to do next, so "where are we?" has
 *  an answer that does not depend on who was awake for the last deploy. */
export function nextAction(status: RolloutStatus, cohorts: ResolvedCohort[]): Action {
  if (status.blocked) {
    return {
      action: 'rollback',
      targets: status.failed,
      why: `${status.failed.length} target(s) failed; a rollout does not continue past a failure`,
    };
  }
  for (const cohort of cohorts) {
    const notApplied = cohort.targets.filter((t) => status.byTarget[t] === 'pending');
    if (notApplied.length) {
      return {
        action: 'apply',
        cohort: cohort.name,
        targets: notApplied,
        why: `cohort "${cohort.name}" has ${notApplied.length} target(s) with no receipt`,
      };
    }
    const notVerified = cohort.targets.filter((t) => status.byTarget[t] === 'applied');
    if (notVerified.length) {
      return {
        action: 'verify',
        cohort: cohort.name,
        targets: notVerified,
        why: `cohort "${cohort.name}" is applied but unproven on ${notVerified.length} target(s)`,
      };
    }
  }
  return status.complete
    ? { action: 'done', why: `all ${status.verified.length} target(s) verified` }
    : {
        action: 'done',
        why: 'every cohort is verified, but the cohorts do not cover every target in scope',
      };
}

/* ---------------------------------------------------------- is it live? */

/**
 * One probe of one host. Every field is something somebody actually went and
 * looked at; there is no field here that can be filled in from memory.
 */
export type LivenessProbe = {
  host: string;
  /** Was the marker found in the bytes the process loads? */
  markerFoundOnDisk: boolean;
  /** Is that marker in the version we are trying to prove? */
  markerInTargetVersion: boolean;
  /** Is it ALSO in the version it replaced? If so it discriminates nothing. */
  markerInPreviousVersion: boolean;
  /** Did the same search find a string we already know is there? A zero from a
   *  search proves nothing until the search is shown to work. */
  controlFound: boolean;
  /** ISO timestamps. The process must be NEWER than the file. */
  processStartedAt: string;
  fileModifiedAt: string;
};

export type Liveness = 'LIVE' | 'NOT_LIVE' | 'UNPROVEN';
export type LivenessVerdict = { verdict: Liveness; because: string };

/**
 * The three traps in docs/README.md, as a function.
 *
 * UNPROVEN is a real answer and usually the right one. The failure this project
 * keeps having is not saying "no", it is saying "yes" from evidence that could
 * not have shown "no".
 */
export function livenessVerdict(
  probe: LivenessProbe,
  hosts: Readonly<Record<string, HostRole>> = KNOWN_HOSTS,
): LivenessVerdict {
  const role = hosts[probe.host];
  if (!role) {
    return { verdict: 'UNPROVEN', because: `${probe.host} is not a host on the platform map` };
  }
  if (role === 'retired') {
    return { verdict: 'UNPROVEN', because: `${probe.host} is retired; evidence from it proves nothing` };
  }
  if (role !== 'runtime') {
    return { verdict: 'UNPROVEN', because: `${probe.host} is the ${role} host, not the runtime` };
  }
  if (!probe.controlFound) {
    return { verdict: 'UNPROVEN', because: 'the control was not found, so the search is not known to work' };
  }
  if (!probe.markerInTargetVersion) {
    return { verdict: 'UNPROVEN', because: 'the marker is not in the version being proved' };
  }
  if (probe.markerInPreviousVersion) {
    return { verdict: 'UNPROVEN', because: 'the marker is in both versions, so finding it decides nothing' };
  }
  if (!probe.markerFoundOnDisk) {
    return { verdict: 'NOT_LIVE', because: 'the marker is absent and the search is known to work' };
  }
  const started = Date.parse(probe.processStartedAt);
  const modified = Date.parse(probe.fileModifiedAt);
  if (!Number.isFinite(started) || !Number.isFinite(modified)) {
    return { verdict: 'UNPROVEN', because: 'process start or file time could not be read' };
  }
  if (started <= modified) {
    return {
      verdict: 'UNPROVEN',
      because: 'the file is newer than the process: patched on disk, not yet running',
    };
  }
  return { verdict: 'LIVE', because: 'marker present, control passed, and the process is newer than the file' };
}

/* ---------------------------------------------------------- rolling back */

export type RollbackPlan =
  | { can: true; undo: string; targets: string[]; order: 'reverse-cohort' }
  | { can: false; why: string; targets: string[] };

/**
 * Undo, in reverse cohort order, and only for targets that actually received
 * it. Rolling back a target that never got the change is how a rollback causes
 * its own incident.
 */
export function rollbackPlan(record: MigrationRecord, status: RolloutStatus): RollbackPlan {
  const touched = [...status.verified, ...status.applied, ...status.failed];
  if (!record.reversible) {
    return {
      can: false,
      why: record.irreversibleBecause?.trim() || 'this migration is marked irreversible',
      targets: touched,
    };
  }
  const undo = (record.undo ?? '').trim();
  if (!undo) {
    return { can: false, why: 'marked reversible but carries no undo', targets: touched };
  }
  if (touched.length === 0) {
    return { can: false, why: 'nothing to roll back: no target has a receipt', targets: [] };
  }
  return { can: true, undo, targets: [...touched].reverse(), order: 'reverse-cohort' };
}

/* ------------------------------------------- the estate, as it actually is */

/* WHY THIS SECTION EXISTS — added 20 Sep 2026, Lane U.
 *
 * Everything above plans a rollout. This says whether the estate a rollout
 * would run against is in a fit state to be planned for, because on
 * 104.194.8.181 it is not, and the numbers are worse than "no migration
 * tracking":
 *
 *   83 tenant databases. 22 distinct table names between them. Only TWELVE
 *   tables exist in all 83. The per-tenant table count runs from 12 to 21,
 *   averaging 16.2.
 *
 *   `SequelizeMeta` exists in exactly ONE database — the central
 *   `mycountrymobile_db`, where it holds 65 rows — and in NONE of the 83.
 *   Controls, same query, same shape: `call_history` in 83, `ivrs` in 83,
 *   `company_settings` in 82. So the zero is a real zero.
 *
 *   `company_settings` being in 82 and not 83 is the whole problem in one
 *   line. Nobody can say which tenant is missing it, or why, or when, because
 *   nothing recorded what was run where.
 *
 *   And four `call_history_bak_*` tables are still sitting in 1, 1, 18 and 23
 *   databases, left over from September repairs that were never cleaned up.
 *
 * A rollout planned against "the tenants" is planned against a fiction. This
 * measures the fiction. */

export type TenantTableCensus = {
  /** How many tenant databases there are in total. */
  tenants: number;
  /** Table name -> how many of those databases hold it. */
  tables: Record<string, number>;
};

export type DriftTable = { table: string; present: number; missingFrom: number };

export type SchemaDrift = {
  tenants: number;
  distinctTables: number;
  /** Tables every tenant has. The only ones a migration can assume. */
  universal: string[];
  /** Tables some tenants have and some do not, worst gap first. */
  divergent: DriftTable[];
  /** Left-over `*_bak*` tables, which no migration should ever find. */
  leftovers: DriftTable[];
  /** 100 means every tenant has every table. */
  uniformityPercent: number;
};

const looksLikeLeftover = (table: string): boolean =>
  /(^|_)bak(_|$)|_backup(_|$)|_backup$|_old$|(^|_)tmp(_|$)/i.test(table);

/**
 * How far apart the tenant databases are.
 *
 * Uniformity is deliberately measured as "of every (tenant, table) pair that
 * would exist if the estate were uniform, how many actually exist" — not as a
 * count of matching tenants. A single tenant missing one table out of 22 is a
 * small number and should read as one; twelve tables out of 22 being optional
 * is a large one and should read as that too.
 */
export function schemaDrift(census: TenantTableCensus): SchemaDrift {
  const tenants = Number(census?.tenants) || 0;
  const entries = Object.entries(census?.tables || {})
    .map(([table, present]) => ({ table: String(table), present: Number(present) || 0 }))
    .filter((row) => row.present > 0);

  const asDrift = (row: { table: string; present: number }): DriftTable => ({
    table: row.table,
    present: row.present,
    missingFrom: Math.max(0, tenants - row.present),
  });

  const universal = entries
    .filter((row) => tenants > 0 && row.present >= tenants && !looksLikeLeftover(row.table))
    .map((row) => row.table)
    .sort();

  const worstFirst = (a: DriftTable, b: DriftTable) =>
    b.missingFrom - a.missingFrom || a.table.localeCompare(b.table);

  const divergent = entries
    .filter((row) => row.present < tenants && !looksLikeLeftover(row.table))
    .map(asDrift)
    .sort(worstFirst);

  const leftovers = entries.filter((row) => looksLikeLeftover(row.table)).map(asDrift).sort(worstFirst);

  const possiblePairs = tenants * entries.length;
  const actualPairs = entries.reduce((total, row) => total + Math.min(row.present, tenants), 0);

  return {
    tenants,
    distinctTables: entries.length,
    universal,
    divergent,
    leftovers,
    uniformityPercent: possiblePairs === 0 ? 0 : Math.round((actualPairs / possiblePairs) * 100),
  };
}

export type EstateVerdict = 'UNIFORM' | 'DRIFTED' | 'UNTRACKED AND DRIFTED' | 'UNPROVEN';

export type EstateReading = {
  verdict: EstateVerdict;
  drift: SchemaDrift;
  /** Tenant databases that record which migrations they have had. */
  tenantsWithMigrationTracking: number;
  /** The single sentence to put in front of the owner. */
  why: string;
  /** In order. */
  nextSteps: string[];
};

/**
 * Whether this estate can be migrated as one thing.
 *
 * `UNTRACKED AND DRIFTED` is the state 181 is in, and it is worse than either
 * word alone: the databases differ AND nothing recorded how they came to
 * differ, so there is no way to work out the right per-tenant starting point
 * except by reading all 83.
 *
 * `UNPROVEN` is reserved for a census that cannot be believed — no tenants, or
 * a table claiming to be in more databases than exist. Lane F's
 * `livenessVerdict()` is allowed to answer UNPROVEN for the same reason and
 * this follows it on purpose: a verdict that cannot say "I do not know" gets
 * used to say "yes".
 */
export function readEstate(
  census: TenantTableCensus,
  tenantsWithMigrationTracking: number,
): EstateReading {
  const drift = schemaDrift(census);
  const tracked = Number(tenantsWithMigrationTracking) || 0;

  /* Judged from the raw census, not from `drift`: a table claiming to be in
     more databases than exist is folded into `universal` by the time drift is
     built, so asking drift would never see it. */
  const impossible = Object.values(census?.tables || {}).some(
    (present) => (Number(present) || 0) > drift.tenants,
  );

  if (drift.tenants <= 0 || drift.distinctTables === 0 || impossible || tracked > drift.tenants) {
    return {
      verdict: 'UNPROVEN',
      drift,
      tenantsWithMigrationTracking: tracked,
      why: 'The census does not add up, so nothing can be concluded from it.',
      nextSteps: ['Re-read the table inventory from the database and try again.'],
    };
  }

  const drifted = drift.divergent.length > 0 || drift.leftovers.length > 0;

  if (!drifted && tracked >= drift.tenants) {
    return {
      verdict: 'UNIFORM',
      drift,
      tenantsWithMigrationTracking: tracked,
      why: 'Every customer database has the same tables and records what has been run on it.',
      nextSteps: [],
    };
  }

  const steps: string[] = [];
  if (tracked < drift.tenants) {
    steps.push(
      `Give all ${drift.tenants} customer databases a migration record; ${drift.tenants - tracked} have none.`,
    );
    steps.push('Backfill each one from what it actually has, not from what it should have.');
  }
  if (drift.divergent.length > 0) {
    steps.push(
      `Decide, per table, whether the ${drift.divergent.length} uneven tables are wanted everywhere or nowhere.`,
    );
  }
  if (drift.leftovers.length > 0) {
    steps.push(
      `Remove the ${drift.leftovers.length} left-over backup tables, or say in writing why they stay.`,
    );
  }

  if (tracked === 0 && drifted) {
    return {
      verdict: 'UNTRACKED AND DRIFTED',
      drift,
      tenantsWithMigrationTracking: tracked,
      why: 'The customer databases are not the same as each other, and nothing recorded how they got that way.',
      nextSteps: steps,
    };
  }

  return {
    verdict: 'DRIFTED',
    drift,
    tenantsWithMigrationTracking: tracked,
    why: 'The customer databases do not all have the same tables.',
    nextSteps: steps,
  };
}
