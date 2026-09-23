/* "Who does this apply to?" — the three-way chooser, on top of the resolver.
 *
 * -----------------------------------------------------------------------------
 * WHY THIS EXISTS
 *
 * §5 of the handover pack describes this feature and says of it: "We already do
 * this and the owner has confirmed it is correct. Do not change it." The
 * independent audit checked, and that sentence is true of neither the running
 * product nor `main`:
 *
 *   - the live company-rules chunk on unified.mycountrymobile.com offers one
 *     switch per rule and the sentence "Saving here does not rewrite phones that
 *     are already set up". Searching it for "only those who never chose" and
 *     "only new people" returns 0, against a control that finds the form's other
 *     strings (auditor, 21 Sep 2026, md5-matched against 215's served dist);
 *   - `src/lib/company-apply-push.ts` exists in exactly one commit, `a5d8440d`,
 *     on two lane branches, is absent from `origin/main`, and lane H's own
 *     report calls it "new, UNWIRED — imported by no screen".
 *
 * So the chooser is built here, for the first time, on top of the resolver.
 *
 * -----------------------------------------------------------------------------
 * PRIOR ART, AND WHAT WAS CHANGED
 *
 * `company-apply-push.ts` is lane H's, brought onto this branch UNCHANGED (same
 * blob as `a5d8440d`, so a merge with lane H is a no-op). Its planning logic is
 * sound and is reused whole: the full-record echo, the blank-is-not-a-rule
 * safety that stops a push erasing 4,165 people's after-hours destination, the
 * holiday merge, the recording-opt-out record and the per-person undo.
 *
 * What this module changes, and why:
 *
 *   1. TWO ANSWERS BECOME THREE. Lane H has `keep` and `overwrite`. The owner's
 *      question has three answers, and the third — "only new people" — is not a
 *      narrower version of either. It is the opposite operation: it PINS
 *      everybody where they are so the new default reaches nobody who already
 *      exists.
 *   2. `never_chose` WRITES NOTHING. Lane H's `keep` writes the company value
 *      onto people who never chose. That is redundant — the cascade already
 *      gives them the company value at read time — and it is harmful, because
 *      once the value is on their record they have "chosen" it and the NEXT
 *      change to the company default will not reach them. So the default answer
 *      is a preview with no write at all.
 *   3. `everyone` WRITES ONLY TO PEOPLE WHO CHOSE. Same reason: materialising
 *      the value onto somebody who never chose quietly opts them out of every
 *      future change. Lane H's plan already marks each change
 *      `overridesOwnChoice`, so this is a filter over its output rather than a
 *      second planner.
 *   4. FEATURES THE PUSH MAY NOT TOUCH are excluded from the table rather than
 *      by name: anything the feature table says the company may not set
 *      (international dialling), anything it says is not lockable, and anything
 *      locked at a level this push is not running at.
 *
 * -----------------------------------------------------------------------------
 * PURE. No React, no network. See tests/company-apply-scope-test.cjs.
 */

import {
  planApplyPush,
  pushableFields,
  personHasOwnValue,
  FIELD_LABELS,
  type ApplyPushField,
  type ApplyPushPlan,
  type PersonApplyPlan,
} from '@/lib/company-apply-push';
import { featureFor, levelMaySet } from '@/lib/settings-features';
import { resolveSetting } from '@/lib/settings-resolver';

/** The three answers, in the order the dialog shows them. */
export const APPLY_SCOPES = ['everyone', 'never_chose', 'new_people'] as const;
export type ApplyScope = (typeof APPLY_SCOPES)[number];

/** The middle one. Preselected, and the one that writes nothing. */
export const APPLY_SCOPE_DEFAULT: ApplyScope = 'never_chose';

/** Which level is making the change. Both ask the same question. */
export type ApplyLevel = 'company' | 'office';

export interface ApplyScopeChoice {
  scope: ApplyScope;
  /** The words on the radio button. */
  label: string;
  /** The sentence under it. */
  detail: string;
}

export const APPLY_SCOPE_CHOICES: ApplyScopeChoice[] = [
  {
    scope: 'everyone',
    label: 'Everyone',
    detail:
      'People who chose their own setting are moved onto this one. Their old setting is kept, so they can be put back.',
  },
  {
    scope: 'never_chose',
    label: 'Only people who never chose for themselves',
    detail:
      'Anyone who has not set this on their own phone follows it, now and whenever you change it again. Nobody’s own choice is touched.',
  },
  {
    scope: 'new_people',
    label: 'Only new people',
    detail:
      'Everybody who is here today keeps exactly what they have now. Only people added from now on get this.',
  },
];

/* ---- Which rules a push may touch at all -------------------------------- */

/**
 * The rules this level may push, with the ones it must not touch removed.
 *
 * Asked of the feature table rather than listed here. International dialling is
 * the case the specification names: the switch reads it off the PERSON, the
 * company's choice is a seed for new people only, and no lock flag for it exists
 * anywhere. A push that "applied it to everyone" would be inventing a power the
 * platform does not have.
 */
export const scopableFields = (
  companySettings: unknown,
  level: ApplyLevel = 'company',
): ApplyPushField[] =>
  pushableFields(companySettings).filter((field) => {
    const feature = featureFor(field);
    /* A rule with no table row is not governed, so nothing may push it. */
    if (!feature) return false;
    if (!feature.lockable) return false;
    return levelMaySet(field, level);
  });

/* ---- The live count ----------------------------------------------------- */

export interface ScopeCounts {
  /** People with no setting of their own for any rule being changed. */
  neverChose: number;
  /** People who have set at least one of them for themselves. */
  chose: number;
  /** People a lock at another level puts out of reach. */
  lockedElsewhere: number;
  /**
   * RE-AUDIT R-8. People a write would not actually reach, by reason. They are
   * NOT in `neverChose` or `chose`, because counting somebody who cannot sign
   * in as "they will follow this" is what made the admin type an inflated
   * number. On 181 on 21 Sep 2026 this was 11 of 150 live users: 139 ACTIVE,
   * 9 INACTIVE, 1 SUSPENDED, 1 PENDING.
   */
  excluded: { invited: number; suspended: number; inactive: number; other: number };
  /** Everybody the count was taken over, including the excluded. */
  total: number;
}

export interface CountInput {
  companySettings: unknown;
  people: any[];
  fields: ApplyPushField[];
  /** This person's office policy blob, when there is one. Keyed by uuid. */
  officeSettingsByPerson?: Record<string, any>;
  level?: ApplyLevel;
}

const settingsOf = (person: any): any => {
  const stored = person?.user_info || person || {};
  return person?.settings ?? stored?.settings ?? null;
};

const uuidOf = (person: any): string => {
  const stored = person?.user_info || person || {};
  return String(person?.uuid ?? stored?.uuid ?? '');
};

/**
 * RE-AUDIT R-8. Whether a write would actually reach this person.
 *
 * `/api/user/list` builds `const where = { company_uuid }` and no status clause
 * (`UserController.js:518` on 181), so the list the dialog is handed carries
 * suspended, inactive and never-accepted people. Soft-deleted rows are already
 * excluded, because the model is `paranoid`.
 *
 * Returns `null` when the person will be written, or the reason they will not.
 * The reason is kept rather than a boolean so the screen can say "3 invited
 * people will follow this when they join" instead of silently dropping them —
 * an admin who is not told why a number moved goes looking for a bug.
 *
 * The server re-counts the same way and refuses a mismatch with 409, so this
 * being wrong shows up as a refusal rather than as the wrong people changed.
 */
export type ExclusionReason = 'invited' | 'suspended' | 'inactive' | 'other';

export const exclusionFor = (person: any): ExclusionReason | null => {
  const stored = person?.user_info || person || {};
  const status = String(person?.status ?? stored?.status ?? 'ACTIVE').trim().toUpperCase();
  if (status === 'ACTIVE' || status === '') return null;
  if (status === 'PENDING' || status === 'INVITED') return 'invited';
  if (status === 'SUSPENDED') return 'suspended';
  if (status === 'INACTIVE') return 'inactive';
  return 'other';
};

/**
 * Whether a lock somewhere OTHER than the level running this push holds a
 * person's rule still.
 *
 * An office that has locked call recording has said its people may not change
 * it; a company push that moved them anyway would be overruling a rule the
 * company itself delegated. Read through the C5 resolver so there is one answer
 * to "who owns this", not a second opinion built here.
 */
const lockedAtAnotherLevel = (
  field: ApplyPushField,
  companySettings: unknown,
  officeSettings: unknown,
  personSettings: unknown,
  level: ApplyLevel,
): boolean => {
  const resolved = resolveSetting({
    key: field,
    company: companySettings,
    office: officeSettings,
    person: personSettings,
  });
  return resolved.lockedAt !== null && resolved.lockedAt !== level;
};

/**
 * The numbers the dialog shows, over the people it was handed.
 *
 * "37 people never chose — they will follow this. 12 people set their own —
 * unchanged." Both halves are counted the way the live resolver counts, so the
 * preview cannot say one thing and the save do another.
 */
export const countByScope = ({
  companySettings,
  people,
  fields,
  officeSettingsByPerson = {},
  level = 'company',
}: CountInput): ScopeCounts => {
  const rows = Array.isArray(people) ? people : [];
  let neverChose = 0;
  let chose = 0;
  let lockedElsewhere = 0;
  const excluded = { invited: 0, suspended: 0, inactive: 0, other: 0 };

  rows.forEach((person) => {
    /* R-8, and it is asked FIRST. Somebody a write cannot reach is not somebody
       the rule "applies to", whatever their settings say. */
    const reason = exclusionFor(person);
    if (reason) {
      excluded[reason] += 1;
      return;
    }
    const settings = settingsOf(person);
    const office = officeSettingsByPerson[uuidOf(person)] ?? null;

    const reachable = fields.filter(
      (field) => !lockedAtAnotherLevel(field, companySettings, office, settings, level),
    );
    if (reachable.length === 0) {
      lockedElsewhere += 1;
      return;
    }
    if (reachable.some((field) => personHasOwnValue(settings, field))) chose += 1;
    else neverChose += 1;
  });

  return { neverChose, chose, lockedElsewhere, excluded, total: rows.length };
};

/** The live-count sentence, in the owner's own words. */
export const describeCounts = (counts: ScopeCounts): string => {
  const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;
  const parts = [
    `${people(counts.neverChose)} never chose — they will follow this.`,
    `${people(counts.chose)} set their own — unchanged.`,
  ];
  if (counts.lockedElsewhere > 0) {
    parts.push(
      `${people(counts.lockedElsewhere)} are governed by their office and are not affected.`,
    );
  }
  /* R-8. Named separately, in the order that matters to an admin: the invited
     ones WILL get it eventually, which is a different fact from the other two. */
  /* A hand-built counts object from an older caller has no `excluded`, and a
     sentence generator is the wrong place to throw. */
  const { invited, suspended, inactive, other } =
    counts.excluded ?? { invited: 0, suspended: 0, inactive: 0, other: 0 };
  if (invited > 0) {
    parts.push(
      `${people(invited)} ${invited === 1 ? 'has' : 'have'} been invited and ${invited === 1 ? 'has' : 'have'} not joined yet — they will follow this when they join.`,
    );
  }
  const dormant = suspended + inactive + other;
  if (dormant > 0) {
    parts.push(`${people(dormant)} cannot sign in at the moment and are not counted.`);
  }
  return parts.join(' ');
};

/* ---- The plan ----------------------------------------------------------- */

export interface ScopePlan {
  scope: ApplyScope;
  level: ApplyLevel;
  fields: ApplyPushField[];
  counts: ScopeCounts;
  /** The people a run would write to. Empty for `never_chose`. */
  writes: PersonApplyPlan[];
  /** Everybody whose saved call-recording opt-out this would overwrite. */
  recordingOverrides: Array<{ uuid: string; name: string }>;
  /** True when running this would write nothing at all. */
  nothingToWrite: boolean;
  /** One sentence for the button, and one for the preview. */
  summary: string;
}

export interface PlanScopeInput extends CountInput {
  scope: ApplyScope;
  /**
   * The company settings as they were BEFORE this save, for `new_people`.
   *
   * "Only new people" is the one answer that needs the old value: pinning
   * somebody where they are means writing what they have NOW onto their record,
   * and what they have now is the old default. Without it, `new_people` can
   * only be offered as "nothing is written", which is not the same promise.
   */
  previousCompanySettings?: unknown;
}

/* Lane H's planner, asked only about the people this scope may write to. */
const writesFor = (plan: ApplyPushPlan, keep: (person: PersonApplyPlan) => boolean) =>
  plan.people.filter((person) => person.outcome === 'changed' && keep(person));

export const planApplyScope = ({
  scope,
  companySettings,
  people,
  fields,
  officeSettingsByPerson = {},
  level = 'company',
  previousCompanySettings,
}: PlanScopeInput): ScopePlan => {
  const rows = Array.isArray(people) ? people : [];
  const counts = countByScope({ companySettings, people: rows, fields, officeSettingsByPerson, level });

  /* Anybody an office lock puts out of reach is removed before planning, not
     filtered out of the result: a plan that built a payload for them and then
     dropped it is one refactor away from sending it.

     RE-AUDIT R-8. The same is now true of anybody a write would not reach — a
     suspended, inactive or never-accepted person. They were being counted AND
     planned, so the number the admin typed to confirm included people the
     change could not affect. Removed here for the same reason: the plan must
     not hold a payload it does not mean to send. */
  const reachable = rows.filter((person) =>
    exclusionFor(person) === null &&
    fields.some(
      (field) =>
        !lockedAtAnotherLevel(
          field,
          companySettings,
          officeSettingsByPerson[uuidOf(person)] ?? null,
          settingsOf(person),
          level,
        ),
    ),
  );

  if (scope === 'never_chose') {
    /* NOTHING IS WRITTEN. The cascade already gives the company value to
       everybody with none of their own, and writing it onto their record would
       turn them into people who have chosen — so the next change to this default
       would not reach them. */
    return {
      scope,
      level,
      fields,
      counts,
      writes: [],
      recordingOverrides: [],
      nothingToWrite: true,
      summary: describeCounts(counts),
    };
  }

  if (scope === 'new_people') {
    /* PIN EVERYBODY WHERE THEY ARE, using the value that is in force for them
       TODAY — which, for somebody who never chose, is the OLD company default.
       After this, the new default reaches only people created later.

       With no previous settings to pin to there is nothing honest to write, so
       the plan says so rather than writing the NEW value and calling it a pin. */
    if (previousCompanySettings === undefined) {
      return {
        scope,
        level,
        fields,
        counts,
        writes: [],
        recordingOverrides: [],
        nothingToWrite: true,
        summary:
          'Nobody here can be kept on their current setting, because the setting they have now was not recorded before this change. Choose one of the other two.',
      };
    }
    const pin = planApplyPush({
      companySettings: previousCompanySettings,
      people: reachable,
      fields,
      ownChoiceRule: 'keep',
    });
    const writes = writesFor(pin, () => true);
    return {
      scope,
      level,
      fields,
      counts,
      writes,
      recordingOverrides: pin.recordingOverrides,
      nothingToWrite: writes.length === 0,
      summary: `${counts.neverChose + counts.chose} people keep exactly what they have now. Only people added from now on get the new setting.`,
    };
  }

  /* EVERYONE. Lane H's overwrite, narrowed to the people who actually have a
     choice of their own to overrule. Writing the value onto somebody who never
     chose would opt them out of every future change for no benefit. */
  const push = planApplyPush({
    companySettings,
    people: reachable,
    fields,
    ownChoiceRule: 'overwrite',
  });
  const writes = writesFor(push, (person) =>
    person.changes.some((change) => change.overridesOwnChoice),
  );
  const writeUuids = new Set(writes.map((person) => person.uuid));

  return {
    scope,
    level,
    fields,
    counts,
    writes,
    recordingOverrides: push.recordingOverrides.filter((row) => writeUuids.has(row.uuid)),
    nothingToWrite: writes.length === 0,
    summary: `${counts.chose} ${counts.chose === 1 ? 'person' : 'people'} chose their own setting and will be moved onto this one. ${counts.neverChose} already follow it.`,
  };
};

/* ---- The confirmation that "everyone" needs ----------------------------- */

/**
 * What the admin must type to run "Everyone", or null when nothing is needed.
 *
 * The count, as a number. Typing a number they have just been shown is a weak
 * check on its own — the point is that it cannot be done without reading the
 * number, which is the sentence that says how many people's own choices are
 * about to be overruled.
 */
export const confirmationRequired = (plan: ScopePlan): string | null =>
  plan.scope === 'everyone' && plan.writes.length > 0 ? String(plan.writes.length) : null;

export const confirmationAccepted = (plan: ScopePlan, typed: string): boolean => {
  const required = confirmationRequired(plan);
  if (required === null) return true;
  return String(typed ?? '').trim() === required;
};

/* ---- The request, and what to do when the server cannot run it ---------- */

/**
 * RE-AUDIT R-5 and R-4. The body NAMES a rule. It never carries one, and it
 * never carries a list of people.
 *
 * The old body sent `fields[]` and `people[{uuid, settings}]`, and the server
 * wrote the settings it was handed to the people it was named. The re-auditor
 * pushed `{value:"none", sneaked:"yes"}` onto a colleague's record while the
 * company's own record said `{value:"all"}`, and an office admin from site A
 * changed somebody in site B. Both halves came from the browser, so both halves
 * are gone: the server re-reads the stored rule for the value and builds the
 * target set from the caller's own admin scope. A body carrying any key not on
 * this interface is refused with 422 rather than ignored, so a stale browser
 * fails loudly instead of appearing to work.
 */
export interface ApplyScopeRequest {
  scope: ApplyScope;
  level: ApplyLevel;
  /** Present only for an office run, and refused on a company run. */
  office_uuid?: string;
  /** ONE rule per request. The server governs one feature at a time. */
  feature: ApplyPushField;
  dry_run: boolean;
  /** Stable across retries, so a half-finished run can be repeated safely. */
  run_id: string;
  /**
   * R-8. The number the admin was shown and typed. The server re-counts for
   * itself and refuses with 409 if its own answer differs, so a run can never
   * do something other than what was approved.
   */
  expected: { changed: number };
}

/**
 * The bodies for `POST /api/company/apply-scope` — ONE PER RULE.
 *
 * `run_id` is what makes a retry safe: the endpoint records it and a second run
 * with the same id changes nothing. It is built from what the plan contains
 * rather than from a clock, so the same plan always produces the same id and a
 * retry of a timed-out request is recognised as the same run. Each rule gets
 * its own suffix so one rule's undo does not put the others back too.
 */
export const buildApplyScopeRequests = (
  plan: ScopePlan,
  runId: string,
  officeUuid?: string,
): ApplyScopeRequest[] =>
  plan.fields.map((feature) => {
    const body: ApplyScopeRequest = {
      scope: plan.scope,
      level: plan.level,
      feature,
      dry_run: false,
      run_id: plan.fields.length > 1 ? `${runId}:${feature}` : runId,
      /* Counted per rule, because the server counts per rule. The plan's own
         `writes` are per person across every rule in the run. */
      expected: {
        changed: plan.writes.filter((person) => person.changes.some((change) => change.field === feature)).length,
      },
    };
    if (plan.level === 'office' && officeUuid) body.office_uuid = officeUuid;
    return body;
  });

/** The single-rule form, for a plan that governs one. */
export const buildApplyScopeRequest = (
  plan: ScopePlan,
  runId: string,
  officeUuid?: string,
): ApplyScopeRequest => buildApplyScopeRequests(plan, runId, officeUuid)[0];

/** R-6. The body for `POST /api/company/apply-scope/undo`. */
export interface ApplyScopeUndoRequest {
  run_id: string;
  dry_run?: boolean;
}

export const buildApplyScopeUndoRequest = (
  runId: string,
  dryRun = false,
): ApplyScopeUndoRequest => (dryRun ? { run_id: runId, dry_run: true } : { run_id: runId });

/** A run id that is the same for the same plan and different for a different one. */
export const runIdFor = (plan: ScopePlan): string => {
  const seed = `${plan.level}:${plan.scope}:${plan.fields.join(',')}:${plan.writes
    .map((person) => `${person.uuid}=${JSON.stringify(person.changes.map((c) => c.to))}`)
    .join('|')}`;
  /* A small, stable, dependency-free digest. Not a security hash and not used as
     one — it only has to be the same twice and different for different plans. */
  let hash = 5381;
  for (let index = 0; index < seed.length; index += 1) {
    hash = ((hash * 33) ^ seed.charCodeAt(index)) >>> 0;
  }
  return `apply-${plan.level}-${plan.scope}-${hash.toString(36)}`;
};

/**
 * What the dialog may offer, given whether the server can run a scope at all.
 *
 * FEATURE DETECTION, not optimism. Until `POST /api/company/apply-scope` is
 * deployed, the only answer this product can actually deliver is the middle one
 * — which is what the resolver already does — so that is the only one offered,
 * and the dialog says why rather than showing two buttons that would lie.
 */
export const availableScopes = (endpointPresent: boolean): ApplyScope[] =>
  endpointPresent ? [...APPLY_SCOPES] : ['never_chose'];

export const unavailableNote = (endpointPresent: boolean): string | null =>
  endpointPresent
    ? null
    : 'This change becomes the default for everyone who has not set this on their own phone. People who chose their own setting keep it. Moving those people, or keeping everybody exactly as they are, needs an update to the phone system that is not installed yet.';

/** Plain English for one rule, for the list of what is changing. */
export const fieldLabel = (field: ApplyPushField): string => FIELD_LABELS[field] ?? field;
