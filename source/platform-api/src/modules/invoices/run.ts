// The invoice run (pack L4 and F1). Builds DRAFTS for every company for a
// closed period, then finance reviews them and issues.
//
// Why it resumes cleanly: a run is keyed by its period, and it carries one
// step-state row per company. The invoice, its lines and the move of that row to
// 'built' are written in ONE transaction, so a kill either leaves the company
// untouched or leaves it finished. There is no third outcome. 'building' is a
// progress marker only and is reset to 'pending' on resume.
//
// It opens no per-tenant database connection. Every figure comes from the main
// database and from mcm_control (pack L1 is about tenantDb(); this does not use it).

import { randomUUID } from 'node:crypto';
import { ApiError } from '../../core/errors';
import { control, main } from '../../db/pool';
import { exec, one, rows, transaction, type Row } from '../../db/query';
import { periodIsClosed, type Period } from './period';
import { companyForInvoice, planDraft, writeDraft, type BuildOptions } from './service';
import { PLATFORM_SCOPE } from './numbering';

export type RunStatus = 'pending' | 'running' | 'complete' | 'failed';
export type StepState = 'pending' | 'building' | 'built' | 'skipped' | 'failed';

export interface RunRow extends Row {
  uuid: string;
  period_start: Date;
  period_end: Date;
  status: RunStatus;
  concurrency: number;
  company_total: number;
  company_built: number;
  company_skipped: number;
  company_failed: number;
  requested_by: string | null;
  started_at: Date | null;
  finished_at: Date | null;
  note: string | null;
}

export interface StepRow extends Row {
  run_uuid: string;
  company_uuid: string;
  state: StepState;
  invoice_uuid: string | null;
  attempt: number;
  skip_reason: string | null;
  error: string | null;
}

/** A seam for the kill tests. Production never sets one. */
export type FaultPoint = 'before-transaction' | 'before-commit' | 'after-commit';
export type FaultHook = (point: FaultPoint, companyUuid: string) => void | Promise<void>;

let faultHook: FaultHook | null = null;

export function setFaultHookForTests(hook: FaultHook | null): void {
  faultHook = hook;
}

async function fault(point: FaultPoint, companyUuid: string): Promise<void> {
  if (faultHook !== null) await faultHook(point, companyUuid);
}

export interface CreateRunInput {
  period: Period;
  requestedBy: string | null;
  concurrency?: number;
  now?: Date;
  /** Limits the run to these companies. Used by tests and by a targeted rerun. */
  companyUuids?: readonly string[];
}

export interface CreateRunResult {
  runUuid: string;
  created: boolean;
  companyTotal: number;
}

interface CompanyListRow extends Row {
  uuid: string;
}

/**
 * Creates the run for a period, or returns the one that already exists. This is
 * the idempotency anchor: one run per (period_start, period_end), enforced by a
 * UNIQUE key, so two people pressing the button make one run.
 */
export async function createOrResumeRun(input: CreateRunInput): Promise<CreateRunResult> {
  const now = input.now ?? new Date();
  if (!periodIsClosed(input.period, now)) {
    throw ApiError.badRequest(
      'PERIOD_NOT_CLOSED',
      `The period ${input.period.start} to ${input.period.end} has not finished. Drafts are only built for a closed period.`,
    );
  }

  const existing = await one<RunRow>(
    control(),
    'SELECT * FROM invoice_run WHERE period_start = ? AND period_end = ?',
    [input.period.start, input.period.end],
  );
  if (existing !== null) {
    return {
      runUuid: existing.uuid,
      created: false,
      companyTotal: Number(existing.company_total),
    };
  }

  const companies =
    input.companyUuids !== undefined
      ? input.companyUuids.map((uuid) => ({ uuid }) as CompanyListRow)
      : await rows<CompanyListRow>(
          main(),
          'SELECT uuid FROM companies WHERE deleted_at IS NULL AND uuid IS NOT NULL ORDER BY id',
        );

  const runUuid = randomUUID();
  await exec(
    control(),
    `INSERT INTO invoice_run (uuid, period_start, period_end, status, concurrency, company_total, requested_by)
     VALUES (?,?,?,'pending',?,?,?)`,
    [
      runUuid,
      input.period.start,
      input.period.end,
      Math.min(16, Math.max(1, input.concurrency ?? 4)),
      companies.length,
      input.requestedBy,
    ],
  );

  for (const company of companies) {
    await exec(
      control(),
      `INSERT INTO invoice_run_company (run_uuid, company_uuid, state) VALUES (?,?,'pending')
       ON DUPLICATE KEY UPDATE run_uuid = run_uuid`,
      [runUuid, company.uuid],
    );
  }

  return { runUuid, created: true, companyTotal: companies.length };
}

export interface RunSummary {
  runUuid: string;
  status: RunStatus;
  companyTotal: number;
  built: number;
  skipped: number;
  /** Customers who already had a non-void invoice for this period. Audit D-PA7-1. */
  alreadyInvoiced: number;
  failed: number;
  remaining: number;
}

export interface ExecuteOptions extends BuildOptions {
  now?: Date;
  /** Stops after this many companies. Used by the kill tests. */
  maxCompanies?: number;
}

/**
 * Runs, or resumes, the build. Safe to call again at any moment: companies
 * already 'built' are not touched, and 'building' rows are retried from scratch.
 */
export async function executeRun(runUuid: string, options: ExecuteOptions = {}): Promise<RunSummary> {
  const now = options.now ?? new Date();
  const pool = control();

  const run = await one<RunRow>(pool, 'SELECT * FROM invoice_run WHERE uuid = ?', [runUuid]);
  if (run === null) throw ApiError.notFound('RUN_NOT_FOUND', 'No such invoice run.');

  const period: Period = {
    start: toDateOnly(run.period_start),
    end: toDateOnly(run.period_end),
  };

  await exec(
    pool,
    `UPDATE invoice_run SET status = 'running', started_at = COALESCE(started_at, ?) WHERE uuid = ?`,
    [now, runUuid],
  );

  // A row left 'building' is a kill from a previous attempt. Its transaction
  // rolled back, so there is nothing to clean up beyond the marker itself.
  await exec(
    pool,
    `UPDATE invoice_run_company SET state = 'pending' WHERE run_uuid = ? AND state = 'building'`,
    [runUuid],
  );

  const todo = await rows<StepRow>(
    pool,
    `SELECT * FROM invoice_run_company
      WHERE run_uuid = ? AND state IN ('pending','failed')
      ORDER BY id`,
    [runUuid],
  );

  const queue = options.maxCompanies === undefined ? todo : todo.slice(0, options.maxCompanies);
  const workers = Math.min(Math.max(1, Number(run.concurrency)), 16);
  let cursor = 0;

  const worker = async (): Promise<void> => {
    for (;;) {
      const index = cursor;
      cursor += 1;
      const step = queue[index];
      if (step === undefined) return;
      await buildOneCompany(runUuid, step.company_uuid, period, options, run.requested_by, now);
    }
  };

  await Promise.all(Array.from({ length: workers }, () => worker()));

  return finaliseRun(runUuid, now);
}

async function buildOneCompany(
  runUuid: string,
  companyUuid: string,
  period: Period,
  options: ExecuteOptions,
  requestedBy: string | null,
  now: Date,
): Promise<void> {
  const pool = control();

  await exec(
    pool,
    `UPDATE invoice_run_company
        SET state = 'building', attempt = attempt + 1, started_at = ?, error = NULL
      WHERE run_uuid = ? AND company_uuid = ?`,
    [now, runUuid, companyUuid],
  );

  try {
    await fault('before-transaction', companyUuid);

    // A committed invoice from an earlier attempt whose state row never caught
    // up: the UNIQUE (run_uuid, company_uuid) makes it findable and final.
    const already = await one<Row & { uuid: string }>(
      pool,
      'SELECT uuid FROM invoice WHERE run_uuid = ? AND company_uuid = ?',
      [runUuid, companyUuid],
    );
    if (already !== null) {
      await markBuilt(runUuid, companyUuid, already.uuid, now);
      return;
    }

    // Audit D-PA7-1. The check above makes a run idempotent with ITSELF. It says
    // nothing about a SECOND run over the same period, or about an invoice
    // raised by hand, and a customer was billed twice for one month because of
    // it. Any non-void invoice covering this period, whoever made it, is the
    // answer for this period.
    const forPeriod = await one<Row & { uuid: string; invoice_number: string | null; status: string }>(
      pool,
      `SELECT uuid, invoice_number, status FROM invoice
        WHERE company_uuid = ? AND period_start = ? AND period_end = ? AND status <> 'void'
        LIMIT 1`,
      [companyUuid, period.start, period.end],
    );
    if (forPeriod !== null) {
      await markAlreadyInvoiced(runUuid, companyUuid, forPeriod, now);
      return;
    }

    const company = await companyForInvoice(companyUuid);
    if (company === null || company.deleted_at !== null) {
      await markSkipped(runUuid, companyUuid, 'the customer record is gone or deleted', now);
      return;
    }

    const organisationUuid = company.website_uuid ?? PLATFORM_SCOPE;
    const plan = await planDraft(companyUuid, organisationUuid, period, options);
    if (plan.lines.length === 0) {
      await markSkipped(runUuid, companyUuid, 'nothing billable in this period', now);
      return;
    }

    await transaction(pool, async (conn) => {
      const written = await writeDraft(conn, {
        companyUuid,
        organisationUuid,
        period,
        runUuid,
        createdBy: requestedBy,
        plan,
      });
      await exec(
        conn,
        `UPDATE invoice_run_company
            SET state = 'built', invoice_uuid = ?, finished_at = ?, error = NULL
          WHERE run_uuid = ? AND company_uuid = ?`,
        [written.invoiceUuid, now, runUuid, companyUuid],
      );
      // Throwing here rolls the whole thing back: no invoice, no state change.
      await fault('before-commit', companyUuid);
    });

    await fault('after-commit', companyUuid);
  } catch (err) {
    if (err instanceof RunKilled) throw err;

    // Two runs reaching the same customer at the same time both pass the check
    // above and one meets the UNIQUE key from migration 402. That is the
    // database doing its job, not a failure: whoever lost the race records that
    // the customer was already invoiced, and no second invoice exists.
    if ((err as { code?: string }).code === 'ER_DUP_ENTRY') {
      const winner = await one<Row & { uuid: string; invoice_number: string | null; status: string }>(
        pool,
        `SELECT uuid, invoice_number, status FROM invoice
          WHERE company_uuid = ? AND period_start = ? AND period_end = ? AND status <> 'void'
          LIMIT 1`,
        [companyUuid, period.start, period.end],
      );
      if (winner !== null) {
        await markAlreadyInvoiced(runUuid, companyUuid, winner, now);
        return;
      }
    }

    await exec(
      pool,
      `UPDATE invoice_run_company
          SET state = 'failed', finished_at = ?, error = ?
        WHERE run_uuid = ? AND company_uuid = ?`,
      [now, String(err instanceof Error ? err.message : err).slice(0, 500), runUuid, companyUuid],
    );
  }
}

/** Thrown by a fault hook to stand in for a process that was killed. */
export class RunKilled extends Error {}

async function markBuilt(
  runUuid: string,
  companyUuid: string,
  invoiceUuid: string,
  now: Date,
): Promise<void> {
  await exec(
    control(),
    `UPDATE invoice_run_company
        SET state = 'built', invoice_uuid = ?, finished_at = ?, error = NULL
      WHERE run_uuid = ? AND company_uuid = ?`,
    [invoiceUuid, now, runUuid, companyUuid],
  );
}

/**
 * Names the invoice that already covers this period, so a reader of the run is
 * told WHICH one rather than just that nothing happened.
 */
async function markAlreadyInvoiced(
  runUuid: string,
  companyUuid: string,
  invoice: { uuid: string; invoice_number: string | null; status: string },
  now: Date,
): Promise<void> {
  await exec(
    control(),
    `UPDATE invoice_run_company
        SET state = 'already_invoiced', invoice_uuid = ?, skip_reason = ?,
            finished_at = ?, error = NULL
      WHERE run_uuid = ? AND company_uuid = ?`,
    [
      invoice.uuid,
      `already invoiced for this period by ${invoice.invoice_number ?? 'a draft'} (${invoice.status})`.slice(0, 255),
      now,
      runUuid,
      companyUuid,
    ],
  );
}

async function markSkipped(
  runUuid: string,
  companyUuid: string,
  reason: string,
  now: Date,
): Promise<void> {
  await exec(
    control(),
    `UPDATE invoice_run_company
        SET state = 'skipped', skip_reason = ?, finished_at = ?, error = NULL
      WHERE run_uuid = ? AND company_uuid = ?`,
    [reason, now, runUuid, companyUuid],
  );
}

export async function finaliseRun(runUuid: string, now: Date): Promise<RunSummary> {
  const counts = await one<Row & {
    total: number;
    built: number;
    skipped: number;
    already_invoiced: number;
    failed: number;
    remaining: number;
  }>(
    control(),
    `SELECT COUNT(*) AS total,
            SUM(state = 'built') AS built,
            SUM(state = 'skipped') AS skipped,
            SUM(state = 'already_invoiced') AS already_invoiced,
            SUM(state = 'failed') AS failed,
            SUM(state IN ('pending','building')) AS remaining
       FROM invoice_run_company WHERE run_uuid = ?`,
    [runUuid],
  );

  const built = Number(counts?.built ?? 0);
  const skipped = Number(counts?.skipped ?? 0);
  const alreadyInvoiced = Number(counts?.already_invoiced ?? 0);
  const failed = Number(counts?.failed ?? 0);
  const remaining = Number(counts?.remaining ?? 0);
  const status: RunStatus = remaining > 0 ? 'running' : failed > 0 ? 'failed' : 'complete';

  await exec(
    control(),
    `UPDATE invoice_run
        SET status = ?, company_built = ?, company_skipped = ?, company_failed = ?,
            finished_at = CASE WHEN ? IN ('complete','failed') THEN ? ELSE NULL END
      WHERE uuid = ?`,
    [status, built, skipped, failed, status, now, runUuid],
  );

  return {
    runUuid,
    status,
    companyTotal: Number(counts?.total ?? 0),
    built,
    skipped,
    alreadyInvoiced,
    failed,
    remaining,
  };
}

/**
 * Counted from the per-company rows, which are the source of truth. The three
 * counters on `invoice_run` are a summary for the list view and do not carry
 * `already_invoiced`, so reading them here would make a customer who was
 * already invoiced look like one still waiting to be.
 */
export async function runSummary(runUuid: string): Promise<RunSummary | null> {
  const run = await one<RunRow>(control(), 'SELECT * FROM invoice_run WHERE uuid = ?', [runUuid]);
  if (run === null) return null;
  const counts = await one<Row & {
    total: number;
    built: number;
    skipped: number;
    already_invoiced: number;
    failed: number;
    remaining: number;
  }>(
    control(),
    `SELECT COUNT(*) AS total,
            SUM(state = 'built') AS built,
            SUM(state = 'skipped') AS skipped,
            SUM(state = 'already_invoiced') AS already_invoiced,
            SUM(state = 'failed') AS failed,
            SUM(state IN ('pending','building')) AS remaining
       FROM invoice_run_company WHERE run_uuid = ?`,
    [runUuid],
  );
  return {
    runUuid,
    status: run.status,
    companyTotal: Number(counts?.total ?? run.company_total),
    built: Number(counts?.built ?? 0),
    skipped: Number(counts?.skipped ?? 0),
    alreadyInvoiced: Number(counts?.already_invoiced ?? 0),
    failed: Number(counts?.failed ?? 0),
    remaining: Number(counts?.remaining ?? 0),
  };
}

function toDateOnly(value: Date | string): string {
  if (typeof value === 'string') return value.slice(0, 10);
  return value.toISOString().slice(0, 10);
}
