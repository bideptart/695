// The provisioning state machine (pack A4, W3.3).
//
// What is wrong today: TenantDatabaseService.createDatabase() creates the
// database, loops the tenant migrations, then the seeders, and re-throws on the
// first failure. There is no state machine, no rollback, no retry, and no
// record of which step failed. A half-built database is left behind and nobody
// can say which step it stopped at.
//
// This is the replacement shape: an ordered list of steps, each idempotent,
// each recorded with its status, attempts, timings and error, resumable from
// the failed step and compensatable in reverse.
//
// IMPORTANT. The live sign-up path is NOT changed and NOT replaced. The pack
// forbids deploying a rewritten sign-up. The handlers that touch MySQL DDL are
// implemented against the test container only and SHIP DISABLED: an executor
// of 'disabled' runs no handler at all and says so.

import { randomUUID } from 'node:crypto';
import type { RowDataPacket } from 'mysql2/promise';
import { control } from '../../db/pool';
import { exec, one, rows } from '../../db/query';
import { canonicalJson, parseJson } from '../rollups/pa8-common';

export type ExecutorMode = 'disabled' | 'test' | 'live';

export type StepStatus = 'pending' | 'running' | 'complete' | 'failed' | 'skipped' | 'compensated';

export interface StepContext {
  jobUuid: string;
  companyUuid: string | null;
  companyName: string;
  request: Record<string, unknown>;
  /** What earlier steps produced, keyed by step. */
  produced: Record<string, unknown>;
  mode: ExecutorMode;
}

export interface StepHandler {
  key: string;
  title: string;
  /** Runs the step. Must be safe to run twice. */
  run: (ctx: StepContext) => Promise<Record<string, unknown>>;
  /** Undoes the step, for a rollback. Must be safe to run when the step never ran. */
  compensate?: (ctx: StepContext) => Promise<Record<string, unknown>>;
  /** True when this step performs DDL, so it never runs in 'disabled' mode. */
  touchesSchema: boolean;
}

/** The ordered steps a sign-up has to complete, named exactly as the pack names them. */
export const STEP_ORDER: readonly string[] = Object.freeze([
  'company_row',
  'database_create',
  'tenant_migrations',
  'seeders',
  'default_site',
  'first_user',
  'licence',
  'number',
  'plan',
  'wallet',
]);

const handlers = new Map<string, StepHandler>();

export function registerStep(handler: StepHandler): void {
  handlers.set(handler.key, handler);
}

export function registeredSteps(): StepHandler[] {
  return STEP_ORDER.map((key) => handlers.get(key)).filter((h): h is StepHandler => h !== undefined);
}

export function clearSteps(): void {
  handlers.clear();
}

export interface JobView {
  uuid: string;
  company_uuid: string | null;
  company_name: string;
  request: Record<string, unknown>;
  status: string;
  current_step: string | null;
  attempt: number;
  executor: ExecutorMode;
  error: string | null;
  steps: {
    seq: number;
    step_key: string;
    status: StepStatus;
    attempt: number;
    duration_ms: number | null;
    error: string | null;
    detail: Record<string, unknown>;
  }[];
}

export async function createJob(input: {
  companyName: string;
  request: Record<string, unknown>;
  createdBy: string | null;
  mode: ExecutorMode;
}): Promise<string> {
  const uuid = randomUUID();
  await exec(
    control(),
    `INSERT INTO provisioning_job (uuid, company_name, request, status, executor, created_by)
     VALUES (?,?,?, 'pending', ?, ?)`,
    [uuid, input.companyName, canonicalJson(input.request), input.mode, input.createdBy],
  );
  let seq = 0;
  for (const key of STEP_ORDER) {
    seq += 1;
    await exec(
      control(),
      `INSERT INTO provisioning_step (job_uuid, seq, step_key, status) VALUES (?,?,?, 'pending')`,
      [uuid, seq, key],
    );
  }
  return uuid;
}

export async function readJob(uuid: string): Promise<JobView | null> {
  const job = await one<RowDataPacket>(control(), 'SELECT * FROM provisioning_job WHERE uuid = ?', [uuid]);
  if (job === null) return null;
  const steps = await rows<RowDataPacket>(
    control(),
    'SELECT * FROM provisioning_step WHERE job_uuid = ? ORDER BY seq ASC',
    [uuid],
  );
  return {
    uuid,
    company_uuid: (job['company_uuid'] as string | null) ?? null,
    company_name: String(job['company_name']),
    request: parseJson<Record<string, unknown>>((job['request'] as string | null) ?? null, {}),
    status: String(job['status']),
    current_step: (job['current_step'] as string | null) ?? null,
    attempt: Number(job['attempt']),
    executor: String(job['executor']) as ExecutorMode,
    error: (job['error'] as string | null) ?? null,
    steps: steps.map((s) => ({
      seq: Number(s['seq']),
      step_key: String(s['step_key']),
      status: String(s['status']) as StepStatus,
      attempt: Number(s['attempt']),
      duration_ms: s['duration_ms'] === null ? null : Number(s['duration_ms']),
      error: (s['error'] as string | null) ?? null,
      detail: parseJson<Record<string, unknown>>(s['detail'] as string | null, {}),
    })),
  };
}

export interface RunResult {
  job: JobView;
  ran: string[];
  stoppedAt: string | null;
  disabled: boolean;
  note: string;
}

/**
 * Runs the job from the first step that is not complete. A step that already
 * completed is not run again, which is what makes a retry safe.
 */
export async function runJob(jobUuid: string): Promise<RunResult> {
  const job = await readJob(jobUuid);
  if (job === null) throw new Error(`no provisioning job ${jobUuid}`);

  if (job.executor === 'disabled') {
    await exec(control(), `UPDATE provisioning_job SET status = 'disabled' WHERE uuid = ?`, [jobUuid]);
    const view = await readJob(jobUuid);
    return {
      job: view as JobView,
      ran: [],
      stoppedAt: null,
      disabled: true,
      note:
        'This executor is disabled, which is how it ships. The live sign-up in default-api is untouched and remains the only path that provisions a customer.',
    };
  }

  await exec(
    control(),
    `UPDATE provisioning_job SET status = 'running', attempt = attempt + 1,
       started_at = COALESCE(started_at, NOW(3)) WHERE uuid = ?`,
    [jobUuid],
  );

  const ctx: StepContext = {
    jobUuid,
    companyUuid: job.company_uuid,
    companyName: job.company_name,
    request: job.request,
    produced: {},
    mode: job.executor,
  };
  for (const step of job.steps) {
    if (step.status === 'complete') ctx.produced[step.step_key] = step.detail;
  }

  const ran: string[] = [];
  let stoppedAt: string | null = null;

  for (const step of job.steps) {
    if (step.status === 'complete') continue;
    const handler = handlers.get(step.step_key);
    if (handler === undefined) {
      await exec(
        control(),
        `UPDATE provisioning_step SET status = 'skipped', error = ? WHERE job_uuid = ? AND seq = ?`,
        ['no handler registered for this step', jobUuid, step.seq],
      );
      continue;
    }

    const startedAt = Date.now();
    await exec(
      control(),
      `UPDATE provisioning_step SET status = 'running', attempt = attempt + 1, started_at = NOW(3)
        WHERE job_uuid = ? AND seq = ?`,
      [jobUuid, step.seq],
    );
    await exec(control(), 'UPDATE provisioning_job SET current_step = ? WHERE uuid = ?', [
      step.step_key,
      jobUuid,
    ]);

    try {
      const detail = await handler.run(ctx);
      ctx.produced[step.step_key] = detail;
      if (step.step_key === 'company_row' && typeof detail['company_uuid'] === 'string') {
        ctx.companyUuid = detail['company_uuid'];
        await exec(control(), 'UPDATE provisioning_job SET company_uuid = ? WHERE uuid = ?', [
          detail['company_uuid'],
          jobUuid,
        ]);
      }
      await exec(
        control(),
        `UPDATE provisioning_step SET status = 'complete', finished_at = NOW(3), duration_ms = ?,
           detail = ?, error = NULL WHERE job_uuid = ? AND seq = ?`,
        [Date.now() - startedAt, canonicalJson(detail), jobUuid, step.seq],
      );
      ran.push(step.step_key);
    } catch (err) {
      const message = (err instanceof Error ? err.message : String(err)).slice(0, 500);
      await exec(
        control(),
        `UPDATE provisioning_step SET status = 'failed', finished_at = NOW(3), duration_ms = ?,
           error = ? WHERE job_uuid = ? AND seq = ?`,
        [Date.now() - startedAt, message, jobUuid, step.seq],
      );
      await exec(
        control(),
        `UPDATE provisioning_job SET status = 'failed', error = ?, finished_at = NOW(3) WHERE uuid = ?`,
        [message, jobUuid],
      );
      stoppedAt = step.step_key;
      break;
    }
  }

  if (stoppedAt === null) {
    await exec(
      control(),
      `UPDATE provisioning_job SET status = 'complete', finished_at = NOW(3), error = NULL,
         current_step = NULL WHERE uuid = ?`,
      [jobUuid],
    );
  }

  return {
    job: (await readJob(jobUuid)) as JobView,
    ran,
    stoppedAt,
    disabled: false,
    note:
      stoppedAt === null
        ? 'Every step completed.'
        : `Stopped at "${stoppedAt}". The completed steps are recorded and a retry resumes from here.`,
  };
}

export interface RollbackResult {
  job: JobView;
  compensated: string[];
  skipped: string[];
  note: string;
}

/** Undoes completed steps in reverse. A step with no compensator is reported, not hidden. */
export async function rollbackJob(jobUuid: string): Promise<RollbackResult> {
  const job = await readJob(jobUuid);
  if (job === null) throw new Error(`no provisioning job ${jobUuid}`);
  if (job.executor === 'disabled') {
    return {
      job,
      compensated: [],
      skipped: [],
      note: 'This executor is disabled, so there is nothing to undo.',
    };
  }

  const ctx: StepContext = {
    jobUuid,
    companyUuid: job.company_uuid,
    companyName: job.company_name,
    request: job.request,
    produced: Object.fromEntries(job.steps.map((s) => [s.step_key, s.detail])),
    mode: job.executor,
  };

  const compensated: string[] = [];
  const skipped: string[] = [];

  for (const step of [...job.steps].reverse()) {
    if (step.status !== 'complete') continue;
    const handler = handlers.get(step.step_key);
    if (handler?.compensate === undefined) {
      skipped.push(step.step_key);
      continue;
    }
    await handler.compensate(ctx);
    await exec(
      control(),
      `UPDATE provisioning_step SET status = 'compensated', compensated_at = NOW(3)
        WHERE job_uuid = ? AND seq = ?`,
      [jobUuid, step.seq],
    );
    compensated.push(step.step_key);
  }

  await exec(control(), `UPDATE provisioning_job SET status = 'rolled_back' WHERE uuid = ?`, [jobUuid]);

  return {
    job: (await readJob(jobUuid)) as JobView,
    compensated,
    skipped,
    note:
      skipped.length === 0
        ? 'Every completed step was undone.'
        : `Undone what could be undone. These steps have no compensator and were left alone: ${skipped.join(', ')}.`,
  };
}
