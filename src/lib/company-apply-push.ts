/* "Apply to everyone" — the write-time push. ⚠️ BUILT, TESTED, AND DELIBERATELY
 * NOT WIRED TO ANYTHING. Read the next paragraph before using it.
 *
 * -----------------------------------------------------------------------------
 * THIS IS NOT THE PLATFORM'S BEHAVIOUR, AND MUST NOT BECOME IT BY ACCIDENT
 *
 * Owner decision D-1 (PROGRAM-BOARD.md, 20 Sep 2026) said that ticking `apply`
 * must reach EVERYONE, including people who had already chosen for themselves.
 * This module was built for that. **Later the same day D-1 was REVERSED**, and
 * the board's "THE REFERENCE MODEL GOVERNS" section supersedes it:
 *
 *   R-1  The cascade is Company -> Office -> User, MOST SPECIFIC WINS. The
 *        reference product's own example: "A company policy restricting
 *        international calls applies to all offices unless you create an
 *        office-level exception, which then applies to all users in that office
 *        unless you create individual exceptions."
 *   R-2  Locking is READ-ONLY, not a value overwrite. "User Settings Policies"
 *        make a setting read-only so a person cannot create an exception at all
 *        — "making unselected settings read-only to prevent unauthorized
 *        changes." An admin who wants everyone recorded LOCKS the setting; they
 *        do not overwrite each person's saved choice.
 *
 * So "apply reaches only people who never chose" is the CORRECT, reference-
 * matching behaviour, both deployed implementations were right to end the
 * unlocked branch with `else if (userHasValue)`, and lane B was right to pin it
 * in three tests. The real work is the read-only lock, and it is in
 * `src/lib/settings-lock.ts`, not here.
 *
 * THIS FILE IS KEPT, UNWIRED, ON PURPOSE. No screen imports it. The reasoning is
 * on the board and a genuine migration — moving a company onto a new value on
 * purpose, once, with a preview and an undo — is a real job that someone will
 * want this for. Deleting a tested safe bulk-write planner so that the next
 * person writes an untested unsafe one is not caution.
 *
 * `OwnChoiceRule` defaults to `'keep'`, which is the platform's behaviour, so
 * even a caller that wires this up carelessly does not change what happens.
 * Reaching the overwrite needs somebody to type `ownChoiceRule: 'overwrite'`,
 * which is exactly as deliberate as it should be.
 *
 * Everything else here is decision-neutral and is what the lock work reuses in
 * spirit: the dry run that names who is affected before anything happens, the
 * safe full-record echo for bulk writes, and reversibility.
 *
 * -----------------------------------------------------------------------------
 * WHY IT IS A WRITE-TIME PUSH AT ALL, WHICHEVER WAY THAT SWITCH GOES
 *
 * The fork the board recorded is still settled, and it is not the same question:
 *
 *   read-time  — the company value wins on every read unless locked. The person's
 *                own control still saves and is then ignored, so `apply` becomes
 *                indistinguishable from `locked` and the personal setting becomes
 *                an inert control that lies. REJECTED.
 *   write-time — applying writes the company value onto a person's record once.
 *                `apply` and `locked` stay meaningfully different, and the
 *                personal control stays truthful. BUILT.
 *
 * So this module is the planner for a bulk write. It is pure: no React, no
 * network, no query client. Give it the company's settings and the people, get
 * back a dry run, a payload per person, an undo payload per person, and the audit
 * record for the one section where overwriting somebody has legal weight.
 *
 * -----------------------------------------------------------------------------
 * THE THREE THINGS THAT SHIP WITH IT
 *
 * 1. `/api/user/update` REPLACES the whole user record. A bulk push that omits a
 *    key erases it for everyone at once. `src/lib/person-profile-fields.ts` is the
 *    worked example of the safe full-record echo and this follows it exactly: the
 *    payload is the person's own record handed back with only the governed nodes
 *    changed. Nothing is ever assembled from assumptions about what a record holds.
 *
 * 2. Recording is legally different. Overwriting somebody's saved opt-out is
 *    recorded by name — see `recordingOverrides` and `buildApplyPushAudit`.
 *
 * 3. It is reversible, two ways, and both are built rather than chosen between:
 *    every plan carries a dry run that names exactly who would change and from
 *    what, and every changed person carries an `undo` payload that puts their
 *    previous governed nodes back.
 *
 * -----------------------------------------------------------------------------
 * THE RULE THAT STOPS THIS BEING AN OUTAGE: A BLANK IS NOT A RULE
 *
 * This was not a theory. Read from 181 (`reliablesite`, the runtime) on 20 Sep
 * 2026, across `mycountrymobile_db.users`, 4,166 people carrying settings:
 *
 *   - 4,165 of them have their OWN `operational_hours.closed_hour_action.value`
 *     — their own extension, where their own after-hours calls go. There are
 *     2,260 distinct values.
 *   - Every company that has `operational_hours.apply` on stores a
 *     `closed_hour_action` of `{ type: "", value: "", enabled: false }`. It is
 *     blank, because the company page has no field for it.
 *
 * A push that copied the company's whole `operational_hours` node onto each
 * person would therefore replace 39 people's working, enabled, personal
 * after-hours destination with an empty disabled one — today, on the eight
 * companies that already have the flag on. Everybody's evening calls would stop
 * arriving, and the screens would all look correct. The same shape erases
 * voicemail PINs: every company's `voicemail_pin.value` is `""`.
 *
 * So: the push copies the leaves the company actually FILLED IN. A company leaf
 * that is blank — `""`, null, undefined, or an empty list — is an unanswered
 * question, not an instruction, and it does not travel. An explicit `false` or
 * `0` is a real answer and DOES travel; that distinction is the whole point.
 *
 * Personal holidays are merged rather than replaced for the same reason, and for
 * a second one: a company holiday list and a person's own days off are two
 * different lists that happen to share a key.
 *
 * -----------------------------------------------------------------------------
 * WHAT THIS DOES NOT COVER: GREETINGS
 *
 * "Give this greeting to everyone" copies the greeting to nobody, and this push
 * does not fix it. `greetings` is not one of the seven fields `apply` governs.
 * Read from the RUNNING helper on 181,
 * `/var/www/prod/default-api/dist/helpers/companyRuleFlags.js`:
 * `greetings` appears 0 times, against a control of `recording` 4 times in the
 * same file, and `APPLY_FIELDS` lists exactly seven names, none of them greetings.
 * The greetings section is not absent from the data — 24 of 82 tenants store one,
 * with its own per-greeting `override` flags — it is simply never read by the
 * apply path.
 *
 * That is a real defect and it stays a separate one. A greeting is a media file
 * with its own upload, its own per-slot flags (`welcome_greeting`, `voicemail`,
 * `on_hold_music`, `ring_tone`) and its own storage; wiring it in here would mean
 * inventing a policy field, a material comparison and a media-copy step inside a
 * change whose job is to make an existing flag honest. See the handover doc.
 */

import {
  RULE_NODE_PATHS,
  readPath,
  readRuleFlags,
  ruleNodePath,
  type PolicyField,
} from '@/lib/company-rule-flags';

/**
 * The seven rules `apply` governs, in the order the push writes them.
 *
 * Verbatim from `APPLY_FIELDS` in the running
 * `/var/www/prod/default-api/dist/helpers/companyRuleFlags.js` on 181, and from
 * its source twin in `backend-patches/company-settings/default-api/src/helpers/`.
 * The order is load-bearing and is preserved: `regional` sits INSIDE
 * `operational_hours`, so `business_hours` must land after it and carry the
 * regional block with it, exactly as the people screen does it.
 *
 * `role` is deliberately absent, as it is in APPLY_FIELDS. A person's role comes
 * from `role_uuid` and the update path reads `settings.role.label` back into the
 * `users.role` column, so pushing the company's placeholder role node would
 * silently change what people are allowed to do. `role` is still honoured as a
 * LOCK; it is never a push.
 */
export const APPLY_PUSH_FIELDS = [
  'regional',
  'display_number',
  'business_hours',
  'voicemail',
  'recording',
  'transcription',
  'ai_call_monitoring',
] as const;

export type ApplyPushField = (typeof APPLY_PUSH_FIELDS)[number];

/* =============================================================================
 * THE ONE DECISION POINT. See the header.
 *
 * When a company applies a rule and a person has ALREADY answered that rule for
 * themselves, whose value wins?
 *
 *   'keep'      — the person's. The company value reaches only people who never
 *                 chose. This is what both deployed implementations do today
 *                 (`else if (userHasValue)` in
 *                 `/var/www/prod/default-api/dist/services/settingsHierarchy.js:49`
 *                 on 181, and its source twin), it is what the reference
 *                 product's Company → Office → User cascade does, and it is what
 *                 lane B pinned in three tests. An admin who needs everyone on
 *                 the same value uses `locked`, which is a different mechanism.
 *
 *   'overwrite' — the company's. Applying writes the value onto everybody's
 *                 record once, including people who had chosen otherwise. This
 *                 is what owner decision D-1 asked for BEFORE IT WAS REVERSED.
 *                 It is not the platform's behaviour and no screen selects it.
 *
 * THE DEFAULT IS 'keep', DELIBERATELY. It is the behaviour that is live and the
 * one the reference model requires, so a caller that does not pass an opinion
 * changes nothing. Nothing anywhere else in this module branches on this; the
 * whole of the difference is `personKeepsOwnValue` below.
 * ========================================================================== */
export type OwnChoiceRule = 'keep' | 'overwrite';

export const OWN_CHOICE_RULE_DEFAULT: OwnChoiceRule = 'keep';

/** One line of plain English per setting, for the screen that offers the choice. */
export const OWN_CHOICE_RULE_LABELS: Record<OwnChoiceRule, string> = {
  keep: 'People who have already chosen for themselves keep their own setting.',
  overwrite: 'Everyone gets the company setting, including people who had chosen otherwise.',
};

/**
 * Does this person have an answer of their own for this rule?
 *
 * Mirrors `userHasValue = userValue !== undefined` in the live resolver on 181,
 * deliberately and exactly: a node that is PRESENT at the rule's path is an
 * answer, even when its leaves are empty, because that is what the running code
 * counts. Reading it more cleverly here than the server reads it would make the
 * dry run disagree with the platform, which is worse than either answer.
 */
export const personHasOwnValue = (personSettings: unknown, field: ApplyPushField): boolean =>
  readPath(asObject(personSettings), fieldPath(field)) !== undefined;

/**
 * THE decision, in one function. Everything else is plumbing around it.
 */
export const personKeepsOwnValue = (
  personSettings: unknown,
  field: ApplyPushField,
  rule: OwnChoiceRule = OWN_CHOICE_RULE_DEFAULT,
): boolean => rule === 'keep' && personHasOwnValue(personSettings, field);

/**
 * Rules whose company node is `{ enabled, ...flags }` but whose value on a person
 * is the bare boolean. The people screen writes
 * `settings.transcription = company.transcription.enabled || false`; a person's
 * record has never held the object shape, and writing one would show the person's
 * own screen a control it cannot read.
 */
const BARE_BOOLEAN_FIELDS: readonly ApplyPushField[] = ['transcription', 'ai_call_monitoring'];

/** The flag keys that govern a rule. They describe the company's intent and are
    never copied onto a person — a person has no `apply` of their own. */
const RULE_FLAG_KEYS = ['apply', 'locked', 'override'];

/** Plain-English names, for the dry run an admin reads before anything is written. */
export const FIELD_LABELS: Record<ApplyPushField, string> = {
  regional: 'Time zone and country',
  display_number: 'Which number people see',
  business_hours: 'Opening hours and holidays',
  voicemail: 'Voicemail',
  recording: 'Call recording',
  transcription: 'Call transcription',
  ai_call_monitoring: 'AI call monitoring',
};

/* ------------------------------------------------------------------ reading */

/** Stored JSON columns come back as objects on some endpoints, strings on others. */
export const asObject = (value: unknown): Record<string, any> => {
  if (!value) return {};
  if (typeof value === 'object' && !Array.isArray(value)) return value as Record<string, any>;
  if (typeof value !== 'string') return {};
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, any>)
      : {};
  } catch {
    return {};
  }
};

const isPlainObject = (value: unknown): value is Record<string, any> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/**
 * Keys a screen keeps for its own display, which are never an answer.
 *
 * The same convention as `materialValueForRule` in `companyRuleFlags`: labels,
 * names, `is_checked`, `personal` and `users` are what the form binds to, not
 * what the phone does. A block whose only filled-in key is `type_label` has not
 * been answered — that label is shipped as a default in the stored record.
 */
const DECORATIVE_KEYS = ['label', 'name', 'is_checked', 'personal', 'users'];

const isDecorative = (key: string): boolean =>
  DECORATIVE_KEYS.includes(key) || key.endsWith('_label');

/**
 * A `{ label, value }` pair — what a select control binds to — read as one leaf.
 *
 * `{ label: 'Yes', value: true }` is a single answer, not an object with a
 * decorative label and a boolean inside it. Treating it as an object would make
 * the boolean invisible to the rule below and a real company choice would stop
 * travelling.
 */
const isLeafPair = (value: unknown): value is Record<string, any> =>
  isPlainObject(value) &&
  Object.prototype.hasOwnProperty.call(value, 'value') &&
  Object.keys(value).every((key) => key === 'value' || isDecorative(key));

/**
 * Whether a company LEAF carries an answer.
 *
 * This is the single most important predicate in the file — see the header. A
 * blank is an unanswered question and does not travel. `false` and `0` ARE
 * answers at leaf level and do travel: an admin switching something off is a
 * decision.
 */
const isAnswered = (value: unknown): boolean => {
  if (value === undefined || value === null) return false;
  if (typeof value === 'string') return value.trim() !== '';
  if (Array.isArray(value)) return value.length > 0;
  if (isLeafPair(value)) return isAnswered(value.value);
  if (isPlainObject(value)) return isMateriallyAnswered(value);
  return true;
};

/**
 * Whether a company BLOCK has been filled in at all.
 *
 * Deliberately stricter than `isAnswered`, and this difference is what stops the
 * outage described in the header. Inside a block, a lone boolean is NOT enough
 * to call the block answered: `{ type: "", value: "", enabled: false }` is what
 * the company page stores for a field it has no control for, and that is a
 * default, not an instruction. Reading its `enabled: false` as an answer is
 * exactly how a push would switch off 4,165 people's after-hours routing.
 *
 * So a block counts as answered only when some non-decorative key holds real
 * content — text, a number, a non-empty list, a filled-in select, or another
 * block that is itself answered. Once the block IS answered, every leaf in it
 * travels, booleans included.
 *
 * The conservative direction is deliberate. The cost of being wrong this way is
 * that a company that has genuinely chosen "everything off, nothing else set"
 * fails to push it, and somebody has to set one more field. The cost of being
 * wrong the other way is a silent, company-wide outage that every screen reports
 * as healthy.
 */
const isMateriallyAnswered = (node: Record<string, any>): boolean =>
  Object.keys(node).some((key) => {
    if (isDecorative(key) || RULE_FLAG_KEYS.includes(key)) return false;
    const value = node[key];
    if (typeof value === 'boolean') return false;
    return isAnswered(value);
  });

/** Clones only the nodes along the path; everything off it stays shared. */
const setPath = (source: any, path: string, value: any): any => {
  const [head, ...rest] = path.split('.');
  const base: any = isPlainObject(source) ? { ...source } : {};
  base[head] = rest.length ? setPath(source?.[head], rest.join('.'), value) : value;
  return base;
};

const canonical = (value: unknown): string => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (isPlainObject(value)) {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
      .join(',')}}`;
  }
  return JSON.stringify(value === undefined ? null : value);
};

/** Key order is not a change: the browser and the server build objects in
    whatever order they happened to build them. */
const sameValue = (a: unknown, b: unknown): boolean => canonical(a) === canonical(b);

/* ---------------------------------------------------- merging one rule node */

/** A holiday's identity, for merging two lists without duplicating a day. */
const holidayKey = (entry: any): string =>
  `${String(entry?.from ?? '')}|${String(entry?.to ?? '')}|${String(entry?.title ?? '')}`;

/**
 * The company's holidays added to the person's own, without losing either.
 *
 * A company holiday list and a person's own days off are two different lists that
 * share a key. Replacing one with the other loses real data — six people on 181
 * carry personal holidays today — so they are merged, the person's kept first so
 * a day both lists name keeps the person's own wording and destination.
 */
const mergeHolidays = (companyList: unknown, personList: unknown): any[] => {
  const mine = Array.isArray(personList) ? personList : [];
  const theirs = Array.isArray(companyList) ? companyList : [];
  const seen = new Set(mine.filter(isPlainObject).map(holidayKey));
  const added = theirs.filter((entry) => {
    if (!isPlainObject(entry)) return false;
    const key = holidayKey(entry);
    if (key === '||' || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return [...mine, ...added];
};

/**
 * One governed node, merged company-over-person, leaf by leaf.
 *
 * Walks the COMPANY node. A leaf the company answered replaces the person's; a
 * leaf the company left blank leaves the person's exactly as it was; a key the
 * person has and the company does not is untouched. Rule flags never travel.
 *
 * Nothing is mutated. The result is a new object, or the person's own node back
 * again when nothing was answered.
 */
const mergeNode = (companyNode: unknown, personNode: unknown, path: string): any => {
  if (!isPlainObject(companyNode)) {
    return isAnswered(companyNode) ? companyNode : personNode;
  }

  const base: Record<string, any> = isPlainObject(personNode) ? { ...personNode } : {};

  Object.keys(companyNode).forEach((key) => {
    if (RULE_FLAG_KEYS.includes(key)) return;
    const theirs = (companyNode as Record<string, any>)[key];
    const mine = base[key];

    if (path === 'operational_hours' && key === 'holidays') {
      const merged = mergeHolidays(theirs, mine);
      if (merged.length > 0 || Array.isArray(mine)) base[key] = merged;
      return;
    }

    /* A `{ label, value }` pair is one answer, so it is copied or skipped whole
       rather than walked into. */
    if (isPlainObject(theirs) && !isLeafPair(theirs)) {
      /* THE RULE. A block the company has not filled in is skipped ENTIRELY —
         not walked into — so its default `enabled: false` cannot switch off
         something the person has set. */
      if (!isMateriallyAnswered(theirs)) return;
      const merged = mergeNode(theirs, mine, `${path}.${key}`);
      if (merged !== undefined) base[key] = merged;
      return;
    }

    if (!isAnswered(theirs)) return;
    base[key] = theirs;
  });

  return base;
};

/* ----------------------------------------------------------- what a rule is */

/** The node path in the settings blob that a rule owns. */
export const fieldPath = (field: ApplyPushField): string => ruleNodePath(field as PolicyField);

/**
 * Which rules this company is currently pushing.
 *
 * A rule qualifies only when `apply` is on AND the company node carries at least
 * one answered leaf. `locked` alone never qualifies: locked-without-apply means
 * "freeze whatever they have", which is the opposite of a push, and treating it
 * as one is exactly the read-time collapse the owner rejected.
 */
export const pushableFields = (companySettings: unknown): ApplyPushField[] => {
  const settings = asObject(companySettings);
  return APPLY_PUSH_FIELDS.filter((field) => {
    if (!readRuleFlags(settings, field as PolicyField).apply) return false;
    const node = readPath(settings, fieldPath(field));

    /* `transcription` and `ai_call_monitoring` ARE a boolean — the whole rule is
       one switch, so its `enabled` is the answer, not a lone boolean inside an
       otherwise-empty block. Checked through the same reader that will produce
       the value, so the two can never disagree about whether there is one. */
    if (BARE_BOOLEAN_FIELDS.includes(field)) {
      if (typeof node === 'boolean') return true;
      return isPlainObject(node) && typeof node.enabled === 'boolean';
    }

    return isAnswered(stripFlags(node));
  });
};

/** A company node with the rule flags taken off, recursively, so a copied
    `operational_hours` does not carry `regional.apply` down onto a person. */
const stripFlags = (value: any): any => {
  if (Array.isArray(value)) return value.map(stripFlags);
  if (!isPlainObject(value)) return value;
  const out: Record<string, any> = {};
  Object.keys(value).forEach((key) => {
    if (RULE_FLAG_KEYS.includes(key)) return;
    out[key] = stripFlags(value[key]);
  });
  return out;
};

/**
 * The value a person receives for one rule, given what they have now.
 *
 * `undefined` when the company has nothing to say, so a caller can tell "nothing
 * to copy" from "copy something falsy".
 */
export const valueForPerson = (
  companySettings: unknown,
  personSettings: unknown,
  field: ApplyPushField,
): any => {
  const path = fieldPath(field);
  const companyNode = readPath(asObject(companySettings), path);
  if (companyNode === undefined) return undefined;

  const personNode = readPath(asObject(personSettings), path);

  if (BARE_BOOLEAN_FIELDS.includes(field)) {
    /* The company stores `{ enabled, ...flags }`; the person stores the bare
       boolean. A company node with no `enabled` at all has not answered. */
    if (typeof companyNode === 'boolean') return companyNode;
    if (!isPlainObject(companyNode) || typeof companyNode.enabled !== 'boolean') return undefined;
    return companyNode.enabled;
  }

  const merged = mergeNode(stripFlags(companyNode), personNode, path);
  return merged === undefined ? undefined : merged;
};

/* ------------------------------------------------------------------- output */

/** One rule changing on one person, in words an admin can read before it happens. */
export interface ApplyChange {
  field: ApplyPushField;
  label: string;
  from: any;
  to: any;
  /** True when this person had a value of their own that the push overrides.
      These are the people the old behaviour deliberately skipped. */
  overridesOwnChoice: boolean;
}

/** Something the push deliberately did NOT take from the person. */
export interface PreservedNote {
  field: ApplyPushField;
  message: string;
}

export interface PersonApplyPlan {
  uuid: string;
  name: string;
  /** 'changed' — a payload is ready. 'unchanged' — already exactly as asked, and
      NOT written. 'skipped' — no governed rule could reach this person at all. */
  outcome: 'changed' | 'unchanged' | 'skipped';
  changes: ApplyChange[];
  unchanged: ApplyPushField[];
  preserved: PreservedNote[];
  /** Rules this person would have received under `'overwrite'` but did not,
      because they had already chosen and the rule is `'keep'`. Empty under
      `'overwrite'`. This is what makes the dry run answer the owner's open
      question without writing anything. */
  heldBack: ApplyChange[];
  /** This person's saved call-recording opt-out is being overwritten. Legally
      different from every other field on this list. */
  recordingOptOutOverridden: boolean;
  /** The whole record, ready to POST to /api/user/update. Null unless changed. */
  payload: Record<string, any> | null;
  /** The whole record as it was, ready to POST to put this person back. */
  undo: Record<string, any> | null;
}

export interface ApplyPushPlan {
  fields: ApplyPushField[];
  people: PersonApplyPlan[];
  tally: { changed: number; unchanged: number; skipped: number };
  /** Everyone whose saved recording opt-out this push overwrites. */
  recordingOverrides: Array<{ uuid: string; name: string }>;
  /** True when the company has `apply` on somewhere but nothing would change. */
  nothingToDo: boolean;
  /** Which way the undecided rule was set for this plan. Carried so a report can
      never be read without knowing which question it answers. */
  ownChoiceRule: OwnChoiceRule;
  /** How many MORE people would change if the rule were `'overwrite'`. Zero when
      it already is. This number is the evidence for the owner's open question,
      and it costs nothing to produce because the plan is a dry run either way. */
  heldBackPeople: number;
}

/* -------------------------------------------------------- the payload echo */

const hasKeys = (value: Record<string, any>) => Object.keys(value).length > 0;

/**
 * The safe full-record write.
 *
 * `/api/user/update` replaces the record, so every value that is not being
 * changed is read off the person and written straight back. Anything that cannot
 * be resolved is LEFT OUT rather than sent empty — a blank reads as "clear this",
 * not as "we did not know it". Five of this module's assertions exist only to
 * prove a push does not delete somebody else's data.
 *
 * Deliberately a copy of the shape in `person-profile-fields.ts` rather than a
 * shared helper with it. Refactoring live save paths that already work is a
 * separate change with its own risk, and bundling it into a new feature is how a
 * small feature takes down voicemail.
 */
const buildPayload = (person: any, settings: Record<string, any>): Record<string, any> => {
  const stored = person?.user_info || person || {};
  const forwarding = asObject(person?.call_forwarding ?? stored?.call_forwarding);
  const greetings = asObject(person?.greetings ?? stored?.greetings);

  const roleId = stored?.custom_role_uuid || stored?.role_uuid;
  const roleField = stored?.custom_role_uuid ? 'custom_role_uuid' : 'role_uuid';
  const siteUuid = stored?.site_uuid || stored?.site?.uuid || '';
  const uuid = person?.uuid ?? stored?.uuid;

  return {
    first_name: stored?.first_name,
    last_name: stored?.last_name,
    job_title: stored?.job_title,
    ...(stored?.profile ? { profile: stored.profile } : {}),
    ...(stored?.caller_id ? { caller_id: stored.caller_id } : {}),
    ...(siteUuid ? { site_uuid: siteUuid } : {}),
    ...(roleId ? { [roleField]: roleId } : {}),
    ...(hasKeys(forwarding) ? { call_forwarding: forwarding } : {}),
    ...(hasKeys(greetings) ? { greetings } : {}),
    settings,
    uuid,
    userID: uuid,
  };
};

const personName = (person: any): string => {
  const stored = person?.user_info || person || {};
  const name = `${stored?.first_name ?? ''} ${stored?.last_name ?? ''}`.trim();
  return name || String(person?.uuid ?? stored?.uuid ?? '');
};

/** Is this person's automatic recording switched off right now? */
export const readRecordingOptOut = (settings: unknown): boolean =>
  asObject(asObject(settings).recording).automatic?.enabled !== true;

const recordingWouldBeOn = (value: unknown): boolean =>
  asObject(value).automatic?.enabled === true;

/* ------------------------------------------------------------------ planning */

export interface PlanApplyPushInput {
  /** The company's settings blob, carrying the apply/locked flags. */
  companySettings: unknown;
  /** The people to push to, as the server handed them back. Only read. */
  people: any[];
  /** Narrow the push to these rules. Defaults to every rule the company applies. */
  fields?: ApplyPushField[];
  /**
   * Whose value wins when a person has already chosen. THE UNDECIDED RULE — see
   * the header and `OwnChoiceRule`. Defaults to `'keep'`, which is what the
   * platform does today, so omitting it changes nothing.
   */
  ownChoiceRule?: OwnChoiceRule;
}

/**
 * Work out what the push would do, for everybody, and build both directions.
 *
 * Nothing here writes, sends or mutates. This IS the dry run: a caller that shows
 * the result and stops has a dry run, and a caller that then posts every
 * `payload` has the push. They are the same computation, so the report an admin
 * approves cannot drift from what is then written.
 */
export const planApplyPush = ({
  companySettings,
  people,
  fields,
  ownChoiceRule = OWN_CHOICE_RULE_DEFAULT,
}: PlanApplyPushInput): ApplyPushPlan => {
  const company = asObject(companySettings);
  const available = pushableFields(company);
  const chosen = fields ? available.filter((field) => fields.includes(field)) : available;

  const plans: PersonApplyPlan[] = (Array.isArray(people) ? people : []).map((person) => {
    const stored = person?.user_info || person || {};
    const settings = asObject(person?.settings ?? stored?.settings);

    const changes: ApplyChange[] = [];
    const unchanged: ApplyPushField[] = [];
    const preserved: PreservedNote[] = [];
    const heldBack: ApplyChange[] = [];
    let next: Record<string, any> = settings;

    chosen.forEach((field) => {
      const path = fieldPath(field);
      const before = readPath(settings, path);
      const after = valueForPerson(company, settings, field);

      if (after === undefined) return;

      if (sameValue(before, after)) {
        unchanged.push(field);
        return;
      }

      const change: ApplyChange = {
        field,
        label: FIELD_LABELS[field],
        from: before === undefined ? null : before,
        to: after,
        overridesOwnChoice: before !== undefined,
      };

      /* THE decision point, and the only place in this module that branches on
         it. Held-back rules are still fully computed, so the dry run can say
         exactly what the other answer would have done without writing it. */
      if (personKeepsOwnValue(settings, field, ownChoiceRule)) {
        heldBack.push(change);
        return;
      }

      notePreserved(field, path, company, before, preserved);

      next = setPath(next, path, after);
      changes.push(change);
    });

    const recordingOptOutOverridden = changes.some(
      (change) =>
        change.field === 'recording' &&
        readRecordingOptOut(settings) &&
        recordingWouldBeOn(change.to),
    );

    if (changes.length === 0) {
      return {
        uuid: String(person?.uuid ?? stored?.uuid ?? ''),
        name: personName(person),
        outcome: unchanged.length > 0 || heldBack.length > 0 ? 'unchanged' : 'skipped',
        changes,
        unchanged,
        preserved,
        heldBack,
        recordingOptOutOverridden: false,
        payload: null,
        undo: null,
      };
    }

    return {
      uuid: String(person?.uuid ?? stored?.uuid ?? ''),
      name: personName(person),
      outcome: 'changed',
      changes,
      unchanged,
      preserved,
      heldBack,
      recordingOptOutOverridden,
      payload: buildPayload(person, next),
      /* The undo is built from the record as it arrived, through the same echo,
         so putting somebody back is the identical kind of write that changed
         them. A rollback that used a different payload shape would be a second
         untested write path, fired in the worst moment to discover that. */
      undo: buildPayload(person, settings),
    };
  });

  const tally = {
    changed: plans.filter((plan) => plan.outcome === 'changed').length,
    unchanged: plans.filter((plan) => plan.outcome === 'unchanged').length,
    skipped: plans.filter((plan) => plan.outcome === 'skipped').length,
  };

  return {
    fields: chosen,
    people: plans,
    tally,
    recordingOverrides: plans
      .filter((plan) => plan.recordingOptOutOverridden)
      .map((plan) => ({ uuid: plan.uuid, name: plan.name })),
    nothingToDo: tally.changed === 0,
    ownChoiceRule,
    heldBackPeople: plans.filter((plan) => plan.heldBack.length > 0).length,
  };
};

/**
 * The leaves this push deliberately left with the person, named so the dry run
 * can show them. These are not omissions; they are the rule in the header doing
 * its job, and an admin should be able to see it did.
 */
const notePreserved = (
  field: ApplyPushField,
  path: string,
  company: Record<string, any>,
  before: unknown,
  into: PreservedNote[],
): void => {
  if (field === 'business_hours') {
    const companyNode = asObject(readPath(company, path));
    const mine = asObject(before);
    const theirAction = asObject(companyNode.closed_hour_action);
    const myAction = asObject(mine.closed_hour_action);
    if (isAnswered(myAction.value) && !isAnswered(theirAction.value)) {
      into.push({
        field,
        message: `Kept their own after-hours destination (${String(myAction.value)}). The company has not set one.`,
      });
    }
    if (Array.isArray(mine.holidays) && mine.holidays.length > 0) {
      into.push({
        field,
        message: `Kept their own ${mine.holidays.length} saved holiday ${
          mine.holidays.length === 1 ? 'day' : 'days'
        }, and added the company's.`,
      });
    }
  }

  if (field === 'voicemail') {
    const companyNode = asObject(readPath(company, path));
    const mine = asObject(before);
    if (isAnswered(mine.value) && !isAnswered(companyNode.value)) {
      into.push({
        field,
        message: 'Kept their own voicemail PIN. The company has not set one.',
      });
    }
  }
};

/* --------------------------------------------------------------- the record */

/**
 * The audit record for a push.
 *
 * Written whether or not recording moved — a bulk change to everyone's phone
 * settings is worth a row on its own — but `recording_overrides` is the part with
 * legal weight, and it names people rather than counting them. "18 opt-outs were
 * overwritten" cannot answer "was mine one of them?" six months later.
 */
export interface ApplyPushAudit {
  action: 'company.apply_push';
  actor_uuid: string;
  actor_name: string;
  company_uuid: string;
  at: string;
  fields: ApplyPushField[];
  /** Which way the undecided rule was set when this ran. Recorded because a row
      that does not say cannot be read back once the default moves. */
  own_choice_rule: OwnChoiceRule;
  people_changed: number;
  people_unchanged: number;
  /** Everyone whose saved call-recording opt-out this push overwrote, by name. */
  recording_overrides: Array<{ uuid: string; name: string }>;
  /** Enough to put every changed person back. */
  undo: Array<{ uuid: string; payload: Record<string, any> }>;
}

export interface ApplyPushAuditInput {
  plan: ApplyPushPlan;
  actorUuid: string;
  actorName: string;
  companyUuid: string;
  at?: Date;
}

export const buildApplyPushAudit = ({
  plan,
  actorUuid,
  actorName,
  companyUuid,
  at = new Date(),
}: ApplyPushAuditInput): ApplyPushAudit => ({
  action: 'company.apply_push',
  actor_uuid: String(actorUuid ?? ''),
  actor_name: String(actorName ?? ''),
  company_uuid: String(companyUuid ?? ''),
  at: at.toISOString(),
  fields: plan.fields,
  own_choice_rule: plan.ownChoiceRule,
  people_changed: plan.tally.changed,
  people_unchanged: plan.tally.unchanged,
  recording_overrides: plan.recordingOverrides,
  undo: plan.people
    .filter((person) => person.undo !== null)
    .map((person) => ({ uuid: person.uuid, payload: person.undo as Record<string, any> })),
});

/* ----------------------------------------------------------------- wording */

const people = (count: number) => `${count} ${count === 1 ? 'person' : 'people'}`;

/**
 * The sentence an admin reads BEFORE the push runs.
 *
 * It leads with the recording overrides when there are any, because that is the
 * one a person may later be entitled to ask about, and a warning that arrives
 * after the count has already reassured somebody is a warning nobody reads.
 */
export const describePlan = (plan: ApplyPushPlan): string => {
  if (plan.fields.length === 0) {
    return 'No company rule is set to apply to everyone, so there is nothing to send.';
  }
  if (plan.nothingToDo) {
    if (plan.heldBackPeople > 0) {
      /* The honest version of "nothing will be changed" when the reason is the
         undecided rule and not an empty company record. An admin told only the
         first half would reasonably conclude the button is broken. */
      return `Nothing will be changed. ${people(
        plan.heldBackPeople,
      )} have already chosen these settings for themselves and keep their own. To put everyone on the company setting, lock it instead.`;
    }
    return `Everyone already has the company settings for ${plan.fields
      .map((field) => FIELD_LABELS[field].toLowerCase())
      .join(', ')}. Nothing will be changed.`;
  }

  const parts: string[] = [];
  if (plan.recordingOverrides.length > 0) {
    parts.push(
      `${people(plan.recordingOverrides.length)} turned call recording OFF for themselves and this will turn it back on for them. That is recorded against your name.`,
    );
  }
  parts.push(`${people(plan.tally.changed)} will be changed.`);
  if (plan.tally.unchanged > 0) {
    parts.push(`${people(plan.tally.unchanged)} already match and will not be touched.`);
  }
  if (plan.tally.skipped > 0) {
    parts.push(`${people(plan.tally.skipped)} have nothing to change.`);
  }
  if (plan.heldBackPeople > 0) {
    parts.push(
      `${people(plan.heldBackPeople)} have chosen their own and keep it.`,
    );
  }
  return parts.join(' ');
};

/** How a finished run went. `failed` is counted by the caller, from the posts. */
export const describeRun = (tally: {
  changed: number;
  unchanged: number;
  skipped: number;
  failed: number;
}): string => {
  const parts: string[] = [];
  if (tally.changed > 0) parts.push(`Updated ${people(tally.changed)}.`);
  if (tally.unchanged > 0) parts.push(`${people(tally.unchanged)} already matched.`);
  if (tally.skipped > 0) parts.push(`${people(tally.skipped)} had nothing to change.`);
  if (tally.failed > 0) {
    parts.push(
      `${people(tally.failed)} did not save. They are unchanged — the others went through, so this can be run again safely.`,
    );
  }
  if (parts.length === 0) return 'Nothing to do — nobody was selected.';
  return parts.join(' ');
};

/** Exported for the screen: the node paths, so a caller can show what is governed. */
export { RULE_NODE_PATHS };
