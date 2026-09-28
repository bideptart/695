// The dunning ladder (pack E4, section 1.4).
//
// remind -> warn -> restrict outbound -> suspend. Each step is recorded, each is
// reversible, and a human can pause the whole thing with a reason.
//
// MODE. Default is 'shadow'. Shadow records exactly what enforce WOULD have
// done and changes no company. 'off' does nothing at all. Only 'enforce'
// touches a customer, and turning it on is a deliberate act.
//
// EMERGENCY CALLS. This ladder only ever writes companies.service_status
// through the company-state service built by lane PA-1. Contract 3.6 puts the
// emergency test FIRST inside the switch's rates decision, before service_status
// is consulted at all. So no dunning step can block an emergency call: it is not
// a policy choice here, it is that this code has no way to reach that decision.

import { randomUUID } from 'node:crypto';
import { ApiError } from '../../core/errors';
import { control, main } from '../../db/pool';
import { exec, one, rows, type Executor, type Row } from '../../db/query';
import { findCompany, placeHold, releaseHold, type ServiceStatus } from '../company/service';
import { toMicros } from '../invoices/money';
import { PLATFORM_SCOPE } from '../invoices/numbering';
import { currentNotifier } from './notifier';

export type DunningMode = 'off' | 'shadow' | 'enforce';
export type StepAction = 'remind' | 'warn' | 'restrict' | 'suspend';

export interface PolicyRow extends Row {
  uuid: string;
  scope: 'platform' | 'organisation' | 'company';
  organisation_uuid: string | null;
  company_uuid: string | null;
  name: string;
  mode: DunningMode;
  grace_days: number;
}

export interface StepRow extends Row {
  uuid: string;
  policy_uuid: string;
  step_no: number;
  action: StepAction;
  day_offset: number;
  channel: string;
  template_key: string;
}

export interface StateRow extends Row {
  uuid: string;
  company_uuid: string;
  invoice_uuid: string;
  policy_uuid: string;
  current_step: number;
  status: 'active' | 'paused' | 'resolved' | 'cancelled';
  paused_until: Date | null;
  pause_reason: string | null;
  last_action_at: Date | null;
}

/** The ladder the platform starts with. Day offsets are an owner decision. */
export const DEFAULT_STEPS: { step_no: number; action: StepAction; day_offset: number; template_key: string }[] = [
  { step_no: 1, action: 'remind', day_offset: 3, template_key: 'dunning.remind' },
  { step_no: 2, action: 'warn', day_offset: 7, template_key: 'dunning.warn' },
  { step_no: 3, action: 'restrict', day_offset: 14, template_key: 'dunning.restrict' },
  { step_no: 4, action: 'suspend', day_offset: 21, template_key: 'dunning.suspend' },
];

export const PLATFORM_POLICY_NAME = 'Platform default';

/** Creates the platform-wide default the first time anything asks for a policy. */
export async function ensurePlatformPolicy(ex: Executor = control()): Promise<PolicyRow> {
  const existing = await one<PolicyRow>(
    ex,
    `SELECT * FROM dunning_policy WHERE scope = 'platform'`,
  );
  if (existing !== null) return existing;

  const uuid = randomUUID();
  await exec(
    ex,
    `INSERT INTO dunning_policy (uuid, scope, organisation_uuid, company_uuid, name, mode)
     VALUES (?, 'platform', NULL, NULL, ?, 'shadow')
     ON DUPLICATE KEY UPDATE name = name`,
    [uuid, PLATFORM_POLICY_NAME],
  );
  const created = await one<PolicyRow>(ex, `SELECT * FROM dunning_policy WHERE scope = 'platform'`);
  if (created === null) throw new Error('The platform dunning policy could not be created.');
  await replaceSteps(created.uuid, DEFAULT_STEPS, ex);
  return created;
}

export async function replaceSteps(
  policyUuid: string,
  steps: readonly { step_no: number; action: StepAction; day_offset: number; template_key: string; channel?: string }[],
  ex: Executor = control(),
): Promise<void> {
  await exec(ex, 'DELETE FROM dunning_policy_step WHERE policy_uuid = ?', [policyUuid]);
  for (const step of steps) {
    await exec(
      ex,
      `INSERT INTO dunning_policy_step (uuid, policy_uuid, step_no, action, day_offset, channel, template_key)
       VALUES (?,?,?,?,?,?,?)`,
      [
        randomUUID(),
        policyUuid,
        step.step_no,
        step.action,
        step.day_offset,
        step.channel ?? 'email',
        step.template_key,
      ],
    );
  }
}

/** Company override, then organisation, then the platform default. */
export async function resolvePolicy(
  companyUuid: string,
  organisationUuid: string | null,
  ex: Executor = control(),
): Promise<{ policy: PolicyRow; steps: StepRow[] }> {
  const byCompany = await one<PolicyRow>(
    ex,
    `SELECT * FROM dunning_policy WHERE scope = 'company' AND company_uuid = ?`,
    [companyUuid],
  );
  const byOrg =
    byCompany === null && organisationUuid !== null
      ? await one<PolicyRow>(
          ex,
          `SELECT * FROM dunning_policy WHERE scope = 'organisation' AND organisation_uuid = ?`,
          [organisationUuid],
        )
      : null;

  const policy = byCompany ?? byOrg ?? (await ensurePlatformPolicy(ex));
  const steps = await rows<StepRow>(
    ex,
    'SELECT * FROM dunning_policy_step WHERE policy_uuid = ? ORDER BY step_no',
    [policy.uuid],
  );
  return { policy, steps: steps.length > 0 ? steps : await fallbackSteps(policy.uuid, ex) };
}

async function fallbackSteps(policyUuid: string, ex: Executor): Promise<StepRow[]> {
  await replaceSteps(policyUuid, DEFAULT_STEPS, ex);
  return rows<StepRow>(
    ex,
    'SELECT * FROM dunning_policy_step WHERE policy_uuid = ? ORDER BY step_no',
    [policyUuid],
  );
}

// ---------------------------------------------------------------- the tick

export interface TickResult {
  examined: number;
  opened: number;
  advanced: number;
  resolved: number;
  skipped_paused: number;
  actions: {
    company_uuid: string;
    invoice_uuid: string;
    step_no: number;
    action: StepAction;
    mode: DunningMode;
    applied: boolean;
    would_have: string | null;
  }[];
}

interface OverdueRow extends Row {
  uuid: string;
  company_uuid: string;
  organisation_uuid: string;
  invoice_number: string | null;
  due_at: Date;
  amount_due_micros: number | string;
  currency: string;
  status: string;
}

/**
 * One pass of the ladder. Takes `now`, so a test can walk a fake clock through
 * three weeks in three calls. Advancing is idempotent: a step already recorded
 * for a state cannot be recorded again (UNIQUE on state, step, action).
 */
export async function tick(now: Date, options: { limit?: number } = {}): Promise<TickResult> {
  const limit = Math.min(1000, options.limit ?? 500);
  const result: TickResult = {
    examined: 0,
    opened: 0,
    advanced: 0,
    resolved: 0,
    skipped_paused: 0,
    actions: [],
  };

  const overdue = await rows<OverdueRow>(
    control(),
    `SELECT uuid, company_uuid, organisation_uuid, invoice_number, due_at,
            amount_due_micros, currency, status
       FROM invoice
      WHERE status IN ('issued','partially_paid')
        AND due_at IS NOT NULL
        AND due_at < ?
        AND amount_due_micros > 0
      ORDER BY due_at
      LIMIT ?`,
    [now, limit],
  );

  for (const invoice of overdue) {
    result.examined += 1;
    const { policy, steps } = await resolvePolicy(invoice.company_uuid, invoice.organisation_uuid);
    if (policy.mode === 'off') continue;

    let state = await one<StateRow>(
      control(),
      'SELECT * FROM dunning_state WHERE company_uuid = ? AND invoice_uuid = ?',
      [invoice.company_uuid, invoice.uuid],
    );

    if (state === null) {
      const stateUuid = randomUUID();
      await exec(
        control(),
        `INSERT INTO dunning_state (uuid, company_uuid, invoice_uuid, policy_uuid, current_step, status)
         VALUES (?,?,?,?,0,'active')
         ON DUPLICATE KEY UPDATE policy_uuid = VALUES(policy_uuid)`,
        [stateUuid, invoice.company_uuid, invoice.uuid, policy.uuid],
      );
      state = await one<StateRow>(
        control(),
        'SELECT * FROM dunning_state WHERE company_uuid = ? AND invoice_uuid = ?',
        [invoice.company_uuid, invoice.uuid],
      );
      if (state === null) continue;
      result.opened += 1;
    }

    if (state.status !== 'active') continue;
    if (state.paused_until !== null && state.paused_until >= new Date(now.toDateString())) {
      result.skipped_paused += 1;
      continue;
    }

    const daysOverdue = Math.floor((now.getTime() - invoice.due_at.getTime()) / 86_400_000);
    const next = steps.find(
      (s) => s.step_no > Number(state.current_step) && s.day_offset <= daysOverdue - Number(policy.grace_days),
    );
    if (next === undefined) continue;

    const taken = await takeStep({
      state,
      policy,
      step: next,
      invoice,
      now,
      actor: null,
    });
    if (taken !== null) {
      result.advanced += 1;
      result.actions.push(taken);
    }
  }

  return result;
}

interface TakeStepInput {
  state: StateRow;
  policy: PolicyRow;
  step: StepRow;
  invoice: OverdueRow;
  now: Date;
  actor: string | null;
}

async function takeStep(input: TakeStepInput): Promise<TickResult['actions'][number] | null> {
  const { state, policy, step, invoice, now } = input;
  const enforce = policy.mode === 'enforce';
  const company = await findCompany(invoice.company_uuid);
  const from = company?.service_status ?? 'ACTIVE';
  const to: ServiceStatus | null =
    step.action === 'restrict' ? 'RESTRICTED' : step.action === 'suspend' ? 'SUSPENDED' : null;

  const wouldHave =
    to === null
      ? `send a ${step.action} on the ${step.channel} channel`
      : `set service_status from ${from} to ${to}`;

  const eventUuid = randomUUID();
  try {
    await exec(
      control(),
      `INSERT INTO dunning_event
         (uuid, state_uuid, company_uuid, invoice_uuid, step_no, action, mode, applied,
          would_have, company_status_from, company_status_to, reason, actor, occurred_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        eventUuid,
        state.uuid,
        invoice.company_uuid,
        invoice.uuid,
        step.step_no,
        step.action,
        policy.mode,
        enforce ? 1 : 0,
        enforce ? null : wouldHave,
        to === null ? null : from,
        to,
        `Invoice ${invoice.invoice_number ?? invoice.uuid} is overdue.`,
        input.actor,
        now,
      ],
    );
  } catch {
    // UNIQUE (state, step, action): this step has already been taken.
    return null;
  }

  if (enforce && to !== null) {
    // The ladder holds its own reason. It never writes the column directly, so
    // a fraud restriction standing at the same time is not overwritten.
    await placeHold({
      companyUuid: invoice.company_uuid,
      source: 'dunning',
      status: to,
      reason: `dunning step ${step.step_no}: invoice ${invoice.invoice_number ?? invoice.uuid} overdue`,
      refType: 'invoice',
      refId: invoice.uuid,
      actor: input.actor,
    });
  }

  await currentNotifier().send({
    channel: step.channel,
    templateKey: step.template_key,
    companyUuid: invoice.company_uuid,
    subject: `Invoice ${invoice.invoice_number ?? invoice.uuid} is overdue`,
    body:
      `Step ${step.step_no} (${step.action}) of the dunning ladder. ` +
      `${toMicros(invoice.amount_due_micros)} micros of ${invoice.currency} outstanding.`,
    refType: 'invoice',
    refUuid: invoice.uuid,
    suppressedReason: enforce ? null : `${policy.mode} mode: nothing was sent and nothing was changed`,
  });

  await exec(
    control(),
    'UPDATE dunning_state SET current_step = ?, last_action_at = ? WHERE uuid = ?',
    [step.step_no, now, state.uuid],
  );

  return {
    company_uuid: invoice.company_uuid,
    invoice_uuid: invoice.uuid,
    step_no: step.step_no,
    action: step.action,
    mode: policy.mode,
    applied: enforce,
    would_have: enforce ? null : wouldHave,
  };
}

// ------------------------------------------------------------ reversal

export interface ReversalResult {
  reversed: boolean;
  states: number;
  service_status_restored: boolean;
  from: string | null;
  /** Non-empty when the ladder's hold was lifted and somebody else's still stands. */
  still_held_by: string[];
}

/**
 * A payment arrived. Closes the ladder for that invoice and lifts the hold this
 * ladder placed. It does NOT set the customer ACTIVE: the service state is
 * re-evaluated from whatever holds are left, so a fraud restriction or a manual
 * suspension placed by somebody else survives the payment.
 */
export async function reverseForPayment(
  invoiceUuid: string,
  reason: string,
  now: Date = new Date(),
): Promise<ReversalResult> {
  const states = await rows<StateRow>(
    control(),
    `SELECT * FROM dunning_state WHERE invoice_uuid = ? AND status IN ('active','paused')`,
    [invoiceUuid],
  );
  if (states.length === 0) {
    return { reversed: false, states: 0, service_status_restored: false, from: null, still_held_by: [] };
  }

  let restored = false;
  let from: string | null = null;
  let stillHeldBy: string[] = [];

  for (const state of states) {
    const applied = await one<Row & { company_status_to: string | null }>(
      control(),
      `SELECT company_status_to FROM dunning_event
        WHERE state_uuid = ? AND applied = 1 AND company_status_to IS NOT NULL
        ORDER BY id DESC LIMIT 1`,
      [state.uuid],
    );

    if (applied !== null) {
      // Lift THIS ladder's hold and re-evaluate. If the fraud engine is also
      // holding this company, the company stays held and `restored` is false:
      // paying an invoice is not evidence that the fraud was a false alarm.
      const lifted = await releaseHold({
        companyUuid: state.company_uuid,
        source: 'dunning',
        reason: 'payment received',
      });
      if (lifted.released) {
        restored = lifted.status === 'ACTIVE';
        from = applied.company_status_to;
        if (!restored) {
          stillHeldBy = lifted.holds.map((h) => h.source);
        }
      }
    }

    await exec(
      control(),
      `INSERT INTO dunning_event
         (uuid, state_uuid, company_uuid, invoice_uuid, step_no, action, mode, applied,
          company_status_from, company_status_to, reason, occurred_at)
       VALUES (?,?,?,?,?, 'reverse', 'enforce', ?, ?, 'ACTIVE', ?, ?)
       ON DUPLICATE KEY UPDATE reason = VALUES(reason)`,
      [
        randomUUID(),
        state.uuid,
        state.company_uuid,
        invoiceUuid,
        state.current_step,
        restored ? 1 : 0,
        from,
        reason.slice(0, 500),
        now,
      ],
    );

    await exec(
      control(),
      `UPDATE dunning_state SET status = 'resolved', closed_at = ?, closed_reason = ? WHERE uuid = ?`,
      [now, reason.slice(0, 255), state.uuid],
    );
  }

  return {
    reversed: true,
    states: states.length,
    service_status_restored: restored,
    from,
    still_held_by: stillHeldBy,
  };
}

// ------------------------------------------------------------- human override

export interface OverrideInput {
  stateUuid: string;
  action: 'pause' | 'resume' | 'cancel';
  reason: string;
  pausedUntil?: string | null;
  actorUuid: string;
  now?: Date;
}

export async function overrideState(input: OverrideInput): Promise<StateRow> {
  const now = input.now ?? new Date();
  const state = await one<StateRow>(control(), 'SELECT * FROM dunning_state WHERE uuid = ?', [
    input.stateUuid,
  ]);
  if (state === null) throw ApiError.notFound('DUNNING_STATE_NOT_FOUND', 'No such dunning state.');

  if (input.action === 'pause') {
    if (input.pausedUntil == null) {
      throw ApiError.badRequest('PAUSE_UNTIL_REQUIRED', 'A pause needs a date to pause until.');
    }
    await exec(
      control(),
      `UPDATE dunning_state SET status = 'paused', paused_until = ?, pause_reason = ? WHERE uuid = ?`,
      [input.pausedUntil, input.reason.slice(0, 500), input.stateUuid],
    );
  } else if (input.action === 'resume') {
    await exec(
      control(),
      `UPDATE dunning_state SET status = 'active', paused_until = NULL, pause_reason = ? WHERE uuid = ?`,
      [input.reason.slice(0, 500), input.stateUuid],
    );
  } else {
    await exec(
      control(),
      `UPDATE dunning_state SET status = 'cancelled', closed_at = ?, closed_reason = ? WHERE uuid = ?`,
      [now, input.reason.slice(0, 255), input.stateUuid],
    );
  }

  await exec(
    control(),
    `INSERT INTO dunning_event
       (uuid, state_uuid, company_uuid, invoice_uuid, step_no, action, mode, applied, reason, actor, occurred_at)
     VALUES (?,?,?,?,?, 'override', 'enforce', 1, ?, ?, ?)
     ON DUPLICATE KEY UPDATE reason = VALUES(reason), occurred_at = VALUES(occurred_at)`,
    [
      randomUUID(),
      state.uuid,
      state.company_uuid,
      state.invoice_uuid,
      state.current_step,
      `${input.action}: ${input.reason}`.slice(0, 500),
      input.actorUuid,
      now,
    ],
  );

  const updated = await one<StateRow>(control(), 'SELECT * FROM dunning_state WHERE uuid = ?', [
    input.stateUuid,
  ]);
  if (updated === null) throw new Error('The dunning state vanished after it was updated.');
  return updated;
}

/** The organisation a company belongs to, for policy resolution. */
export async function organisationOf(companyUuid: string): Promise<string> {
  const found = await one<Row & { website_uuid: string | null }>(
    main(),
    'SELECT website_uuid FROM companies WHERE uuid = ?',
    [companyUuid],
  );
  return found?.website_uuid ?? PLATFORM_SCOPE;
}
