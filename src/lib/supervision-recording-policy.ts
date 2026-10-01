/* CA-B6 — five company policy fields, resolved through the C5 default/lock
 * engine, each gated by an ENFORCEMENT status so a screen cannot present one
 * as a working control before something on the switch or the relay actually
 * reads it.
 * -----------------------------------------------------------------------------
 * WHY THE GATE, NOT JUST THE FIELD
 *
 * CA-Q10 was a setting that was stored, resolved and shown on screen while
 * nothing on the call path ever read it — a settings screen that lied to the
 * customer. Building five more fields the same way would be the same defect
 * five times over. So every field here carries `FIELD_ENFORCEMENT[key]`, and
 * a screen (or a test) asks it before treating the field as live:
 *
 *   status: 'none'   stored, resolved, but nothing acts on it yet
 *   status: 'live'    a named consumer reads it on the call path
 *
 * Flipping one field to 'live' is meant to be a ONE-LINE change, made by the
 * lane that ships that field's consumer — see supervisionFieldRenderMode and
 * supervisionFieldSaveGate below, both of which read the registry rather than
 * hard-coding a field's status.
 *
 * -----------------------------------------------------------------------------
 * THE FIVE FIELDS
 *
 *   barge_announce           'announce' | 'silent', default 'announce'
 *                             CA-Q17: monitor/whisper/barge/takeover are shipped
 *                             and silent today. A platform that permits SILENT
 *                             supervisor barge by default makes a legal choice
 *                             on its customers' behalf in two-party-consent
 *                             jurisdictions. The default here is the safe one;
 *                             a customer may choose 'silent' knowingly, once
 *                             the field is live and the choice is actually
 *                             honoured on a call.
 *   recording_direction       'both' | 'inbound' | 'outbound', default 'both'
 *   recording_pause_allowed   boolean, default true — REGISTRY-ONLY. Nothing
 *                             on this platform lets a person pause a recording
 *                             today, so nothing renders this even disabled.
 *   recording_on_conference   'continue' | 'restart' | 'stop', default 'continue'
 *   external_transfer_scope   'company' | 'office', default 'company' — chooses
 *                             whether the existing `transfers.allow_external`
 *                             company rule (dialplan_service.py:4206, read
 *                             through `company_calling_permissions`) is
 *                             evaluated company-wide, as it is today, or
 *                             resolved per office. See EXTERNAL_TRANSFER_SCOPE
 *                             SPEC below for the router change 'office' would
 *                             need — not built here.
 *
 * All five are declared in `src/lib/settings-features.ts` (SETTING_FEATURES)
 * and `src/lib/company-policy-fields.ts` (POLICY_FIELDS), so `resolveSetting`,
 * `sourceTag` and `describeLock` — the same "which level decided" machinery
 * every other governed field on this platform uses — work for them exactly as
 * they do for `recording` or `display_number`. What is NEW here is the
 * enforcement gate and the five fields' own shapes and defaults.
 *
 * -----------------------------------------------------------------------------
 * WHERE THE SWITCH WOULD READ THEM
 *
 * `effective_recording_policy()` on 181 (dialplan_service.py:3451) resolves the
 * company/office/user tiers of the "recording" section through the SAME
 * generic function every governed section uses,
 * `effective_policy_node(db_name, company_uuid, site_uuid, section, user_node)`
 * (dialplan_service.py:1988), keyed only by a SECTION NAME string. So the exact
 * key path a future reader would ask for is:
 *
 *   settings.barge_announce.value            (company tier: company_section(db_name, "barge_announce"))
 *   settings.recording_direction.value
 *   settings.recording_pause_allowed.value
 *   settings.recording_on_conference.value
 *   settings.external_transfer_scope.value
 *
 * exactly mirroring `settings.recording` today. No new mechanism has to be
 * invented on the switch to make these readable — only a caller, named in
 * FIELD_ENFORCEMENT[key].by, that asks `effective_policy_node(..., "<key>", ...)`
 * once it exists.
 *
 * PURE. No React, no network. See tests/supervision-recording-policy-test.cjs.
 */

import { resolveSetting, type ResolvedSetting } from '@/lib/settings-resolver';
import { legacyOverrideFor } from '@/lib/company-rule-flags';

export type EnforcementStatus = 'none' | 'live';

export interface FieldEnforcement {
  /** 'none': stored and resolved, nothing on a call acts on it. 'live': a named
      consumer reads it. */
  status: EnforcementStatus;
  /** Who honours it once `status` is 'live' — the exact words a screen shows. */
  by: string;
  /**
   * True only for a field whose underlying CAPABILITY does not exist at all —
   * not merely unread. Today only `recording_pause_allowed`: there is no pause
   * control on a live call to allow or refuse, so nothing renders this row even
   * disabled. Distinct from `status`, because a field can exist and simply not
   * be read yet (the other four) — that is shown, disabled, and explained.
   */
  hidden?: boolean;
}

export const SUPERVISION_FIELD_KEYS = [
  'barge_announce',
  'recording_direction',
  'recording_pause_allowed',
  'recording_on_conference',
  'external_transfer_scope',
] as const;

export type SupervisionFieldKey = (typeof SUPERVISION_FIELD_KEYS)[number];

/**
 * THE REGISTRY. All five ship 'none' — nothing here is honoured on a call yet.
 * Flipping one row's `status` to 'live' is the whole job of the lane that ships
 * its consumer; nothing else in this module, or in the screen that reads it,
 * needs to change.
 */
export const FIELD_ENFORCEMENT: Record<SupervisionFieldKey, FieldEnforcement> = {
  barge_announce: { status: 'none', by: 'esl-manager tone, Section 7' },
  recording_direction: { status: 'none', by: 'the switch recording policy' },
  recording_pause_allowed: {
    status: 'none',
    by: 'socket-api e32 relay read',
    hidden: true,
  },
  recording_on_conference: { status: 'none', by: 'the switch recording policy' },
  external_transfer_scope: { status: 'none', by: "the router's per-office resolution" },
};

export const isEnforced = (
  key: SupervisionFieldKey,
  enforcement: FieldEnforcement = FIELD_ENFORCEMENT[key],
): boolean => enforcement.status === 'live';

/** The exact sentence a disabled control shows. */
export const enforcementNote = (
  key: SupervisionFieldKey,
  enforcement: FieldEnforcement = FIELD_ENFORCEMENT[key],
): string => `Not yet enforced — will be honoured by ${enforcement.by} when it ships.`;

/**
 * What a screen should do with one field, decided entirely from the registry
 * so the component never hard-codes a field's status.
 *
 *   visible: false   render nothing, not even disabled (recording_pause_allowed)
 *   editable: false  render the control, disabled, with `note` beside it
 *   editable: true   render the control, enabled, wired to save
 */
export interface SupervisionFieldRenderMode {
  visible: boolean;
  editable: boolean;
  note: string;
}

export const supervisionFieldRenderMode = (
  key: SupervisionFieldKey,
  enforcement: FieldEnforcement = FIELD_ENFORCEMENT[key],
): SupervisionFieldRenderMode => {
  if (enforcement.hidden) return { visible: false, editable: false, note: '' };
  const editable = isEnforced(key, enforcement);
  return { visible: true, editable, note: editable ? '' : enforcementNote(key, enforcement) };
};

/**
 * THE SAVE GATE. A 'none' field refuses, shaped exactly like the 400 body a
 * server-side copy of this same check would send — `{code:'not-enforced',
 * field}` — so wiring a real server check later is a straight copy of this
 * function, not a redesign.
 *
 * THIS IS A CLIENT GATE. Nothing on 181 validates it today: a request built by
 * hand against the settings-save endpoint, rather than through this screen,
 * can still persist a value for a 'none' field. Closing that needs a
 * default-api change (the same shape as CompanyPolicyLock, which already
 * refuses a write against a LOCKED field) and is out of scope for a
 * 181-read-only lane — see the README "Follow-up hooks".
 */
export interface SupervisionFieldSaveRefusal {
  code: 'not-enforced';
  field: SupervisionFieldKey;
}

export const supervisionFieldSaveGate = (
  key: SupervisionFieldKey,
  enforcement: FieldEnforcement = FIELD_ENFORCEMENT[key],
): SupervisionFieldSaveRefusal | null =>
  isEnforced(key, enforcement) ? null : { code: 'not-enforced', field: key };

/** Every field this save touches, refused as one if any of them is not
 * enforced — never a partial save that persists the live fields and silently
 * drops the rest. */
export const supervisionSaveGateForFields = (
  keys: SupervisionFieldKey[],
): SupervisionFieldSaveRefusal | null => {
  for (const key of keys) {
    const refusal = supervisionFieldSaveGate(key);
    if (refusal) return refusal;
  }
  return null;
};

/* ---- Shapes and defaults -------------------------------------------------- */

export type BargeAnnounceMode = 'announce' | 'silent';
export type RecordingDirectionPolicy = 'both' | 'inbound' | 'outbound';
export type RecordingOnConferencePolicy = 'continue' | 'restart' | 'stop';
export type ExternalTransferScope = 'company' | 'office';

export interface SupervisionFieldValueTypes {
  barge_announce: BargeAnnounceMode;
  recording_direction: RecordingDirectionPolicy;
  recording_pause_allowed: boolean;
  recording_on_conference: RecordingOnConferencePolicy;
  external_transfer_scope: ExternalTransferScope;
}

/**
 * THE SHIPPED DEFAULT. Resolved server-side (once a consumer reads it) the
 * moment nothing else has set a value — `resolveSupervisionField` returns this
 * as `effectiveValue` today, ENFORCEMENT aside, so the safe default
 * (`barge_announce: 'announce'`) is already in force the instant Section 7's
 * tone reader ships, with no separate migration to "turn the default on".
 */
export const FIELD_DEFAULTS: SupervisionFieldValueTypes = {
  barge_announce: 'announce',
  recording_direction: 'both',
  recording_pause_allowed: true,
  recording_on_conference: 'continue',
  external_transfer_scope: 'company',
};

export const BARGE_ANNOUNCE_OPTIONS: { value: BargeAnnounceMode; label: string }[] = [
  { value: 'announce', label: 'Announce the supervisor to the call (recommended)' },
  { value: 'silent', label: 'Silent — no announcement' },
];

export const RECORDING_DIRECTION_OPTIONS: { value: RecordingDirectionPolicy; label: string }[] = [
  { value: 'both', label: 'Both directions' },
  { value: 'inbound', label: 'Inbound only' },
  { value: 'outbound', label: 'Outbound only' },
];

export const RECORDING_ON_CONFERENCE_OPTIONS: {
  value: RecordingOnConferencePolicy;
  label: string;
}[] = [
  { value: 'continue', label: 'Continue recording' },
  { value: 'restart', label: 'Restart the recording' },
  { value: 'stop', label: 'Stop the recording' },
];

export const EXTERNAL_TRANSFER_SCOPE_OPTIONS: { value: ExternalTransferScope; label: string }[] = [
  { value: 'company', label: 'Company-wide (today’s behaviour)' },
  { value: 'office', label: 'Resolved per office' },
];

/* ---- Reading and writing the stored node ---------------------------------- */

const nodeAt = (settings: any, key: SupervisionFieldKey): any =>
  settings && typeof settings === 'object' ? settings[key] : undefined;

/** The raw stored value at `settings.<key>.value`, or undefined when nothing
 * has been saved for this field at this level. */
export const readSupervisionValue = <K extends SupervisionFieldKey>(
  settings: any,
  key: K,
): SupervisionFieldValueTypes[K] | undefined => {
  const node = nodeAt(settings, key);
  return node && typeof node === 'object' ? node.value : undefined;
};

/** Build the next `settings` object with one field's apply/lock/value set,
 * without disturbing any other key — the same "clone only the touched node"
 * rule `writeRuleFlags` follows in company-rule-flags.ts. */
export const writeSupervisionField = <K extends SupervisionFieldKey>(
  settings: any,
  key: K,
  { apply, locked, value }: { apply: boolean; locked: boolean; value: SupervisionFieldValueTypes[K] },
): any => {
  const current = nodeAt(settings, key);
  const node: any =
    current && typeof current === 'object' && !Array.isArray(current) ? { ...current } : {};
  node.apply = apply;
  node.locked = locked;
  node.override = legacyOverrideFor({ apply, locked });
  node.value = value;
  return { ...(settings && typeof settings === 'object' ? settings : {}), [key]: node };
};

/* ---- Resolving one field, with the shipped default applied ---------------- */

export interface SupervisionFieldResolution<K extends SupervisionFieldKey> {
  key: K;
  /** The raw resolver answer — source, lock, who locked it. `resolved.value`
   * is null when nothing has stored a value at any level; see `effectiveValue`
   * for the answer with the shipped default filled in. */
  resolved: ResolvedSetting;
  /** `resolved.value.value` when something has been stored, else
   * `FIELD_DEFAULTS[key]` — the value a consumer reading this field TODAY
   * would use, enforcement aside. */
  effectiveValue: SupervisionFieldValueTypes[K];
  enforcement: FieldEnforcement;
}

export const resolveSupervisionField = <K extends SupervisionFieldKey>(
  key: K,
  inputs: { company?: any; office?: any } = {},
): SupervisionFieldResolution<K> => {
  const resolved = resolveSetting({
    key,
    company: inputs.company ?? null,
    /* No office source is wired anywhere for these five fields yet — see the
       "No office level" note in settings-features.ts. Passed through anyway,
       rather than hard-coded null, so a future office reader needs no change
       here. */
    office: inputs.office ?? null,
    person: null,
  });
  const stored =
    resolved.value && typeof resolved.value === 'object' ? (resolved.value as any).value : undefined;
  const effectiveValue = (stored === undefined ? FIELD_DEFAULTS[key] : stored) as SupervisionFieldValueTypes[K];
  return { key, resolved, effectiveValue, enforcement: FIELD_ENFORCEMENT[key] };
};

/* ---- Fields a company/office screen actually shows ------------------------ */

export const SUPERVISION_VISIBLE_FIELD_KEYS: SupervisionFieldKey[] = SUPERVISION_FIELD_KEYS.filter(
  (key) => !FIELD_ENFORCEMENT[key].hidden,
);

/* ---- external_transfer_scope: the router change 'office' would need ------
 *
 * NOT BUILT. `external_transfer_allowed(db_name)` (dialplan_service.py:4206)
 * takes only `db_name` and reads `company_section(db_name,
 * "company_calling_permissions").transfers.allow_external` — company-wide,
 * with no site/office parameter at all. Its one live call site is
 * `build_user_dialplan` (dialplan_service.py:4629), which already has
 * `resolved_site`/`site_uuid` in scope for other reasons (see
 * `effective_recording_policy`'s own site resolution a few hundred lines
 * away). Making 'office' real would mean:
 *
 *   1. `external_transfer_allowed(db_name, site_uuid=None)` — read
 *      `effective_transfer_scope(db_name)` (this field, via
 *      `effective_policy_node(..., "external_transfer_scope", ...)`) first;
 *      when it resolves to 'office', read the existing `allow_external`
 *      flag from a NEW `site_policy_sections` section (none exists for
 *      `company_calling_permissions` today — that is itself server work, a
 *      migration-free row addition to `OFFICE_POLICY_SECTIONS`) instead of
 *      the company-wide one; when 'company' (the default), behaviour is
 *      byte-for-byte what runs today.
 *   2. The one call site passes `resolved_site` through.
 *   3. `dialled_call_external_transfer_allowed` is a sibling with the same
 *      shape (line 4262) and would need the identical change if office
 *      scoping is meant to cover a dialled-and-forwarded call too — left
 *      unresolved here deliberately; the brief covers `allow_external` only.
 *
 * Left as a spec rather than a dist patch: 181 is read-only for this lane,
 * `external_transfer_scope` ships enforcement 'none', and this is a change to
 * a fail-open security control on the live transfer path that deserves the
 * VoIP engineer's own review rather than a patch written without the ability
 * to exercise it against a real call.
 */
export const EXTERNAL_TRANSFER_SCOPE_ROUTER_SPEC =
  'external_transfer_allowed(db_name) at dialplan_service.py:4206, called once from ' +
  'build_user_dialplan at :4629, would need a site_uuid parameter and a new ' +
  '"company_calling_permissions" OFFICE_POLICY_SECTIONS row to honour ' +
  "external_transfer_scope='office' — not built, see the comment above this constant.";
