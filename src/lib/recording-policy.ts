/**
 * Will THIS call be recorded?
 *
 * -----------------------------------------------------------------------------
 * WHY THIS FILE EXISTS
 *
 * The call screen used to answer that question with `session.isRecording`, which
 * is a flag living in the browser. It starts `false` (dialpad-context.tsx) and
 * is only ever set by the manual Record button. So for AUTOMATIC recording it
 * read "Off" on every call, forever, no matter what the switch actually did.
 *
 * On 20 Sep 2026 the owner reported recording "still off". On that same call the
 * switch had resolved `mode: "all"` and FreeSWITCH had already assigned a
 * recording file. The screen was wrong, not the platform.
 *
 * The older screen (dialpad-connected-screen.tsx) looked like a working control
 * and was not: it derived recording from `user.settings.recording.automatic`
 * ALONE and never read the company rule — the exact mistake the switch itself
 * made until the policy-gate fix went out that morning. A company rule that is
 * applied and locked overrides the person, and the browser could not see it.
 *
 * -----------------------------------------------------------------------------
 * THIS IS A MIRROR, NOT A NEW IDEA
 *
 * Every function below reproduces one from the live dialplan generator,
 * `/opt/fs-xml-api-1.2.5/dialplan_service.py` on 181, named in each doc comment.
 * The switch is the authority. If the two ever disagree, the switch is right and
 * this file is the bug.
 *
 * A mirror is second best. The right answer is an endpoint that returns the
 * resolved policy, so the browser asks instead of recomputing — board row P1-11.
 * No such endpoint exists today, and until one does, a mirror that is tested
 * against the switch's real shapes beats a flag that is simply always wrong.
 *
 * UNCERTAINTY MEANS "OFF", deliberately, and this is the one place the safe
 * direction is not the obvious one: recording a call that should not have been
 * recorded is a legal problem in most countries this platform sells into, while
 * missing one recording is an inconvenience. `company_recording_policy()` says
 * so in those words. So anything unreadable resolves to off — and the badge
 * therefore under-claims rather than promising a recording that is not happening.
 */

/** The four states the switch recognises. Anything else is "off". */
export type RecordingMode = 'off' | 'all' | 'incoming' | 'outgoing';

/** Mirrors DEFAULT_RECORDING_MODE, dialplan_service.py:1671. */
const DEFAULT_RECORDING_MODE: RecordingMode = 'off';

const VALID_MODES: RecordingMode[] = ['all', 'incoming', 'outgoing'];

/** A stored node arrives parsed or as encoded text depending on the caller. */
export const asObject = (value: unknown): Record<string, any> => {
  if (!value) return {};
  if (typeof value === 'object') return value as Record<string, any>;
  try {
    const parsed = JSON.parse(String(value));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
};

/**
 * Mirrors `_rule_flags`, dialplan_service.py:398.
 *
 * `override` is the legacy single flag, and it does NOT mean what its name
 * suggests: `override: true` means the lower scope may override (apply on,
 * lock off), and `override: false` means it may not (apply off, lock ON).
 * Getting this backwards silently inverts every company rule, so it is mirrored
 * exactly rather than rewritten more readably.
 */
export const ruleFlags = (node: unknown): { apply: boolean; locked: boolean } => {
  const obj = asObject(node);
  const apply = obj.apply;
  const locked = obj.locked;
  const legacy = obj.override;

  let fallbackApply = false;
  let fallbackLocked = false;
  if (legacy === true) {
    fallbackApply = true;
    fallbackLocked = false;
  } else if (legacy === false) {
    fallbackApply = false;
    fallbackLocked = true;
  }

  return {
    apply: typeof apply === 'boolean' ? apply : fallbackApply,
    locked: typeof locked === 'boolean' ? locked : fallbackLocked,
  };
};

export interface ResolvedPolicy {
  /** The winning node, or null when nothing applies. */
  value: Record<string, any> | null;
  source: 'none' | 'company' | 'office' | 'user';
  lockedBy: 'company' | 'office' | null;
}

/**
 * Mirrors `resolve_policy_node`, dialplan_service.py:1958.
 *
 * A lock WITHOUT apply preserves the stored lower-scope value but makes it
 * read-only. Company locks outrank the office; otherwise user > office >
 * company. `null` and `undefined` both count as absent.
 */
export const resolvePolicyNode = (
  companyNode: unknown,
  officeNode: unknown,
  userNode: unknown,
): ResolvedPolicy => {
  const company = companyNode ?? null;
  const office = officeNode ?? null;
  const user = userNode ?? null;

  const { apply: companyApply, locked: companyLocked } = ruleFlags(company);
  const { apply: officeApply, locked: officeLocked } = ruleFlags(office);

  let value: Record<string, any> | null = null;
  let source: ResolvedPolicy['source'] = 'none';
  let lockedBy: ResolvedPolicy['lockedBy'] = null;

  if (companyApply && company !== null) {
    value = asObject(company);
    source = 'company';
  }

  if (companyLocked) {
    lockedBy = 'company';
    if (source === 'none' && user !== null) {
      value = asObject(user);
      source = 'user';
    }
  } else {
    if (officeApply && office !== null) {
      value = asObject(office);
      source = 'office';
    }
    if (officeLocked) {
      lockedBy = 'office';
      if (source === 'none' && user !== null) {
        value = asObject(user);
        source = 'user';
      }
    } else if (user !== null) {
      value = asObject(user);
      source = 'user';
    }
  }

  return { value, source, lockedBy };
};

/**
 * Mirrors `_recording_mode`, dialplan_service.py:3337.
 *
 * Note it reads `enabled is not True` — an absent or non-boolean `enabled` is
 * off, not on.
 */
export const recordingMode = (node: unknown): RecordingMode => {
  const automatic = asObject(asObject(node).automatic);
  if (automatic.enabled !== true) return 'off';
  const value = String(automatic.value ?? '').trim().toLowerCase();
  return (VALID_MODES as string[]).includes(value)
    ? (value as RecordingMode)
    : DEFAULT_RECORDING_MODE;
};

/** Mirrors `should_record`, dialplan_service.py:3505. */
export const shouldRecord = (
  mode: RecordingMode,
  direction: 'inbound' | 'outbound',
): boolean => {
  if (mode === 'all') return true;
  if (mode === 'incoming') return direction === 'inbound';
  if (mode === 'outgoing') return direction === 'outbound';
  return false;
};

export interface EffectiveRecordingInput {
  /** `settings.recording` from the company rule (Company › Recording). */
  companyRecording?: unknown;
  /** `settings.recording` from the office policy. Null for every tenant today. */
  officeRecording?: unknown;
  /** `settings.recording` from the person's own record. */
  userRecording?: unknown;
}

/**
 * Mirrors `effective_recording_policy`, dialplan_service.py:3345, INCLUDING the
 * narrowed gate deployed on 181 at 06:10 UTC on 20 Sep 2026.
 *
 * That gate is the subtle part. When the person has saved NOTHING and there is
 * no office row, the answer is the company's own mode directly — NOT a trip
 * through the resolver. It has to work that way: a company node carrying no
 * apply/locked/override boolean resolves as apply=false, so the resolver would
 * return nothing and report "off" for a company that has recording switched on.
 * Tenant mcm_1787814329776 is exactly that shape.
 */
export const effectiveRecordingMode = ({
  companyRecording,
  officeRecording,
  userRecording,
}: EffectiveRecordingInput): RecordingMode => {
  const user = userRecording ?? null;
  const office = officeRecording ?? null;

  if (user === null && office === null) {
    return recordingMode(companyRecording);
  }

  const { value } = resolvePolicyNode(companyRecording ?? null, office, user);
  return value === null ? 'off' : recordingMode(value);
};

export interface WillRecordInput extends EffectiveRecordingInput {
  /** Which way this call is going. */
  direction: 'inbound' | 'outbound';
  /** True once the person has pressed the manual Record button on this call. */
  manuallyRecording?: boolean;
}

export interface WillRecordResult {
  /** What the badge should show. */
  recording: boolean;
  mode: RecordingMode;
  /** True when a company or office rule decided this, so the person cannot change it. */
  locked: boolean;
  /** Why, in words a person can read. */
  reason: string;
}

export interface RecordingControlInput {
  policy: WillRecordResult;
  sessionRecording?: boolean;
  sessionLocked?: boolean;
  pending?: 'start' | 'stop' | null;
}

export interface RecordingControlState {
  recording: boolean;
  locked: boolean;
  buttonLabel: string;
  statusLabel: 'On' | 'Off';
  title: string;
}

/**
 * Present recording from the resolved policy first, then live switch state.
 *
 * The status endpoint is useful confirmation, but it is not allowed to erase
 * an automatic company rule that the same call's dialplan is already applying.
 * A temporary status failure also must not strand an otherwise permitted
 * manual Record button; the actual start/stop request still reports failures.
 */
export const recordingControlState = ({
  policy,
  sessionRecording = false,
  sessionLocked = false,
  pending = null,
}: RecordingControlInput): RecordingControlState => {
  const recording = Boolean(policy.recording || sessionRecording);
  const locked = Boolean(sessionLocked || (policy.recording && policy.locked));
  const buttonLabel = pending === 'start'
    ? 'Starting…'
    : pending === 'stop'
      ? 'Stopping…'
      : recording
        ? locked
          ? 'Recording'
          : 'Stop recording'
        : 'Record';

  return {
    recording,
    locked,
    buttonLabel,
    statusLabel: recording ? 'On' : 'Off',
    title: locked && recording ? policy.reason : recording ? policy.reason : 'Record this call',
  };
};

/**
 * The whole question, answered once, for the call screen.
 *
 * Manual recording is OR-ed in rather than replacing the automatic answer: a
 * person can start an on-demand recording on a call that is not being recorded
 * automatically, and the badge must show that too.
 */
export const willThisCallRecord = ({
  companyRecording,
  officeRecording,
  userRecording,
  direction,
  manuallyRecording = false,
}: WillRecordInput): WillRecordResult => {
  const mode = effectiveRecordingMode({ companyRecording, officeRecording, userRecording });
  const automatic = shouldRecord(mode, direction);

  const { lockedBy } = resolvePolicyNode(
    companyRecording ?? null,
    officeRecording ?? null,
    userRecording ?? null,
  );

  let reason: string;
  if (manuallyRecording && !automatic) {
    reason = 'You started recording this call.';
  } else if (automatic && lockedBy) {
    reason = `Automatic recording is on, set by your ${lockedBy} and locked.`;
  } else if (automatic) {
    reason = 'Automatic recording is on for this call.';
  } else if (lockedBy) {
    reason = `Recording is off, set by your ${lockedBy} and locked.`;
  } else {
    reason = 'Recording is off for this call.';
  }

  return {
    recording: automatic || manuallyRecording,
    mode,
    locked: lockedBy !== null,
    reason,
  };
};

/* ── what a campaign's Call Recording switch can and cannot decide ────────── */

export type CampaignRecordingKind = 'preview' | 'server_dialled' | 'inbound';

export interface CampaignRecordingByPolicy {
  /** The company rule records these calls whatever the campaign switch says. */
  forced: boolean;
  /** The company rule is on but each person's own setting may change it
      (Preview calls, placed from the agent's own phone, rule unlocked). */
  mayRecord: boolean;
  /** Short words for the switch, '' when the company says nothing. */
  label: string;
  /** One sentence saying why and where it is changed. */
  detail: string;
}

const NOT_BY_POLICY: CampaignRecordingByPolicy = { forced: false, mayRecord: false, label: '', detail: '' };

/**
 * Whether the company's own recording rule records a campaign's calls, so the
 * campaign wizard can say so instead of showing a switch that looks off.
 *
 * Owner, 3 Nov 2026: campaign "QA Preview" was saved with Call Recording off
 * and the lead call recorded anyway. fs-xml-api logged, for that call (ext
 * 1000, 10:58:29 UTC): `recording policy resolved ... source: company,
 * locked_by: company, mode: all` - Company settings › Recording is on for all
 * calls, applied and locked. That is a real company policy and the switch
 * obeyed it; the wizard simply never said so.
 *
 * Mirrors the three paths in dialplan_service.py:
 *  - Preview: the agent's phone places the call, so the outbound path reads
 *    effective_recording_policy() (company -> office -> person, locks
 *    honoured). A company rule that is applied AND locked always records; an
 *    unlocked one records people who have not saved their own choice.
 *  - Progressive / Predictive: the answered call goes through
 *    campaign_connect, which takes the campaign switch first and otherwise
 *    company_recording_policy() - the company's on/off, locks not consulted.
 *  - Inbound: the number's route reads effective_recording_policy() with no
 *    person, which is the company's own on/off.
 */
export const campaignRecordingByPolicy = (
  companyRecording: unknown,
  kind: CampaignRecordingKind,
): CampaignRecordingByPolicy => {
  const mode = recordingMode(companyRecording);
  const direction = kind === 'inbound' ? 'inbound' : 'outbound';
  if (!shouldRecord(mode, direction)) return NOT_BY_POLICY;

  const { apply, locked } = ruleFlags(companyRecording);
  const which =
    mode === 'all' ? 'all calls' : mode === 'incoming' ? 'incoming calls' : 'outgoing calls';
  if ((apply && locked) || kind !== 'preview') {
    return {
      forced: true,
      mayRecord: false,
      label: "Recorded by your company's policy",
      detail: `Your company records ${which} (Company settings › Recording${apply && locked ? ', locked' : ''}), so this campaign's calls are recorded whatever this switch says. Change it there.`,
    };
  }
  return {
    forced: false,
    mayRecord: true,
    label: "Your company's policy may record these calls",
    detail: `Your company records ${which} (Company settings › Recording) for anyone who has not chosen otherwise in their own settings, so some agents' calls may be recorded even with this switch off.`,
  };
};
