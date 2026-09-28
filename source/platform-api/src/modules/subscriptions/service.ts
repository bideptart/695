// Subscriptions: which company is on which plan VERSION, since when, on what
// terms, and who put them there (pack B2, W3.2).

import { randomUUID } from 'node:crypto';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { ApiError } from '../../core/errors';
import { control, main } from '../../db/pool';
import { exec, one, rows, scalar, transaction } from '../../db/query';
import { formatMicros } from '../cost/money';
import { findPlanVersion, planVersionInForce, type PlanVersionRow } from '../plans/service';
import { syncLegacyPlanRow, legacySyncEnabled } from './legacy-sync';

export type SubscriptionStatus = 'trialing' | 'active' | 'suspended' | 'cancelled';

export interface SubscriptionRow extends RowDataPacket {
  id: number;
  uuid: string;
  company_uuid: string;
  plan_version_uuid: string;
  status: SubscriptionStatus;
  started_at: Date | null;
  current_period_start: Date | null;
  current_period_end: Date | null;
  seats: number;
  source: string;
  created_by: string | null;
  created_at: Date;
  updated_at: Date;
}

export interface CompanyPlanRow extends RowDataPacket {
  uuid: string;
  name: string | null;
  plan_uuid: string | null;
  plan_status: string | null;
  plan_start_date: Date | null;
  plan_expiration_date: Date | null;
  deleted_at: Date | null;
}

export function addOneMonth(from: Date): Date {
  const out = new Date(from.getTime());
  out.setUTCMonth(out.getUTCMonth() + 1);
  return out;
}

export async function findSubscription(companyUuid: string): Promise<SubscriptionRow | null> {
  return one<SubscriptionRow>(control(), 'SELECT * FROM subscription WHERE company_uuid = ?', [companyUuid]);
}

export async function listSubscriptions(input: {
  planVersionUuid?: string | null;
  status?: SubscriptionStatus | null;
  limit: number;
}): Promise<SubscriptionRow[]> {
  const where: string[] = ['1 = 1'];
  const params: unknown[] = [];
  if (input.planVersionUuid) {
    where.push('plan_version_uuid = ?');
    params.push(input.planVersionUuid);
  }
  if (input.status) {
    where.push('status = ?');
    params.push(input.status);
  }
  params.push(input.limit);
  return rows<SubscriptionRow>(
    control(),
    `SELECT * FROM subscription WHERE ${where.join(' AND ')} ORDER BY created_at DESC LIMIT ?`,
    params,
  );
}

export async function findCompanyPlan(uuid: string): Promise<CompanyPlanRow | null> {
  return one<CompanyPlanRow>(
    main(),
    `SELECT uuid, name, plan_uuid, plan_status, plan_start_date, plan_expiration_date, deleted_at
       FROM companies WHERE uuid = ?`,
    [uuid],
  );
}

export interface SetSubscriptionInput {
  companyUuid: string;
  planVersionUuid: string;
  seats?: number;
  status?: SubscriptionStatus;
  startedAt?: Date | null;
  changedBy: string | null;
  approvedBy?: string | null;
  approvalUuid?: string | null;
  reason?: string | null;
  batchUuid?: string | null;
  source?: string;
  effectiveAt?: Date | null;
}

export interface SubscriptionChangeResult {
  subscription: SubscriptionRow;
  change_uuid: string;
  from_plan_version_uuid: string | null;
  to_plan_version_uuid: string;
  from_price_micros: number | null;
  to_price_micros: number;
  price_change_micros: number;
  legacy_sync: { enabled: boolean; applied: boolean; note: string };
}

/** Puts a company on a plan version and writes the change log row that says who did it. */
export async function setSubscription(input: SetSubscriptionInput): Promise<SubscriptionChangeResult> {
  const target = await findPlanVersion(input.planVersionUuid);
  if (target === null) throw ApiError.notFound('PLAN_VERSION_NOT_FOUND', 'No such plan version.');
  if (target.status === 'draft') {
    throw ApiError.badRequest(
      'PLAN_VERSION_IS_DRAFT',
      'A customer is never put on a draft. Publish the version first, so the terms they are on cannot change under them.',
    );
  }
  if (target.is_private === 1 && target.private_company_uuid !== input.companyUuid) {
    throw ApiError.badRequest(
      'PLAN_VERSION_IS_PRIVATE',
      'That plan version is a quote for a different customer.',
    );
  }
  const company = await findCompanyPlan(input.companyUuid);
  if (company === null) throw ApiError.notFound('COMPANY_NOT_FOUND', 'No such customer.');

  const existing = await findSubscription(input.companyUuid);
  const fromVersion = existing === null ? null : await findPlanVersion(existing.plan_version_uuid);
  const startedAt = input.startedAt ?? existing?.started_at ?? new Date();
  const periodStart = input.effectiveAt ?? new Date();
  const changeUuid = randomUUID();

  const subscriptionUuid = await transaction(control(), async (conn: PoolConnection) => {
    const uuid = existing?.uuid ?? randomUUID();
    if (existing === null) {
      await exec(
        conn,
        `INSERT INTO subscription
           (uuid, company_uuid, plan_version_uuid, status, started_at, current_period_start,
            current_period_end, seats, source, created_by)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [
          uuid,
          input.companyUuid,
          input.planVersionUuid,
          input.status ?? 'active',
          startedAt,
          periodStart,
          addOneMonth(periodStart),
          input.seats ?? Math.max(1, target.min_seats),
          input.source ?? 'manual',
          input.changedBy,
        ],
      );
    } else {
      await exec(
        conn,
        `UPDATE subscription
            SET plan_version_uuid = ?, status = ?, seats = ?, current_period_start = ?, current_period_end = ?
          WHERE uuid = ?`,
        [
          input.planVersionUuid,
          input.status ?? existing.status,
          input.seats ?? existing.seats,
          periodStart,
          addOneMonth(periodStart),
          uuid,
        ],
      );
    }

    await exec(
      conn,
      `INSERT INTO subscription_change
         (uuid, subscription_uuid, company_uuid, from_plan_version_uuid, to_plan_version_uuid,
          from_price_micros, to_price_micros, price_change_micros, changed_by, approved_by,
          approval_uuid, reason, effective_at, batch_uuid)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        changeUuid,
        uuid,
        input.companyUuid,
        fromVersion?.uuid ?? null,
        target.uuid,
        fromVersion?.price_micros ?? null,
        target.price_micros,
        target.price_micros - (fromVersion?.price_micros ?? 0),
        input.changedBy,
        input.approvedBy ?? null,
        input.approvalUuid ?? null,
        input.reason ?? null,
        periodStart,
        input.batchUuid ?? null,
      ],
    );
    return uuid;
  });

  const legacy = await syncLegacyPlanRow({
    companyUuid: input.companyUuid,
    planUuid: target.plan_uuid,
    status: input.status ?? existing?.status ?? 'active',
  });

  const after = await findSubscription(input.companyUuid);
  if (after === null) throw new Error('subscription row vanished immediately after writing it');
  void subscriptionUuid;

  return {
    subscription: after,
    change_uuid: changeUuid,
    from_plan_version_uuid: fromVersion?.uuid ?? null,
    to_plan_version_uuid: target.uuid,
    from_price_micros: fromVersion?.price_micros ?? null,
    to_price_micros: target.price_micros,
    price_change_micros: target.price_micros - (fromVersion?.price_micros ?? 0),
    legacy_sync: legacy,
  };
}

export interface SubscriptionView {
  uuid: string;
  company_uuid: string;
  company_name: string | null;
  plan_version_uuid: string;
  plan_uuid: string | null;
  plan_version_no: number | null;
  plan_version_status: string | null;
  price_micros: number | null;
  price: string | null;
  status: SubscriptionStatus;
  started_at: Date | null;
  current_period_start: Date | null;
  current_period_end: Date | null;
  seats: number;
  legacy_plan_uuid: string | null;
  legacy_in_step: boolean | null;
  legacy_note: string;
}

export async function subscriptionView(row: SubscriptionRow): Promise<SubscriptionView> {
  const version = await findPlanVersion(row.plan_version_uuid);
  const company = await findCompanyPlan(row.company_uuid);
  const inStep =
    version === null || company === null ? null : company.plan_uuid === version.plan_uuid;
  return {
    uuid: row.uuid,
    company_uuid: row.company_uuid,
    company_name: company?.name ?? null,
    plan_version_uuid: row.plan_version_uuid,
    plan_uuid: version?.plan_uuid ?? null,
    plan_version_no: version?.version_no ?? null,
    plan_version_status: version?.status ?? null,
    price_micros: version?.price_micros ?? null,
    price: version === null ? null : formatMicros(version.price_micros),
    status: row.status,
    started_at: row.started_at,
    current_period_start: row.current_period_start,
    current_period_end: row.current_period_end,
    seats: row.seats,
    legacy_plan_uuid: company?.plan_uuid ?? null,
    legacy_in_step: inStep,
    legacy_note:
      inStep === false
        ? 'companies.plan_uuid names a different plan from this subscription. The running system still reads that column, so it is the one that decides what the customer gets today.'
        : 'companies.plan_uuid agrees with this subscription.',
  };
}

export interface SnapshotSubscriptionRow {
  company_uuid: string;
  company_name: string | null;
  legacy_plan_uuid: string | null;
  plan_version_uuid: string | null;
  plan_version_no: number | null;
  created: boolean;
  skipped_reason: string | null;
}

export interface SubscriptionSnapshotReport {
  dry_run: boolean;
  companies_read: number;
  would_create: number;
  created: number;
  already_present: number;
  skipped: number;
  rows: SnapshotSubscriptionRow[];
  note: string;
}

/**
 * One subscription per live company, from companies.plan_uuid. Idempotent: a
 * company that already has one is left exactly as it is.
 */
export async function snapshotSubscriptions(input: {
  apply?: boolean;
  actorUuid?: string | null;
  limit?: number;
}): Promise<SubscriptionSnapshotReport> {
  const apply = input.apply === true;
  const at = new Date();
  const companies = await rows<CompanyPlanRow>(
    main(),
    `SELECT uuid, name, plan_uuid, plan_status, plan_start_date, plan_expiration_date, deleted_at
       FROM companies WHERE deleted_at IS NULL ORDER BY id ASC LIMIT ?`,
    [input.limit ?? 500],
  );

  const report: SubscriptionSnapshotReport = {
    dry_run: !apply,
    companies_read: companies.length,
    would_create: 0,
    created: 0,
    already_present: 0,
    skipped: 0,
    rows: [],
    note: '',
  };

  for (const company of companies) {
    const existing = await findSubscription(company.uuid);
    if (existing !== null) {
      report.already_present += 1;
      continue;
    }
    if (company.plan_uuid === null || company.plan_uuid.length === 0) {
      report.skipped += 1;
      report.rows.push({
        company_uuid: company.uuid,
        company_name: company.name,
        legacy_plan_uuid: null,
        plan_version_uuid: null,
        plan_version_no: null,
        created: false,
        skipped_reason: 'this company names no plan at all',
      });
      continue;
    }
    const version = await planVersionInForce(company.plan_uuid, at);
    if (version === null) {
      report.skipped += 1;
      report.rows.push({
        company_uuid: company.uuid,
        company_name: company.name,
        legacy_plan_uuid: company.plan_uuid,
        plan_version_uuid: null,
        plan_version_no: null,
        created: false,
        skipped_reason: 'that plan has no published version yet. Snapshot the plans first.',
      });
      continue;
    }

    report.would_create += 1;
    if (apply) {
      await setSubscription({
        companyUuid: company.uuid,
        planVersionUuid: version.uuid,
        status: company.plan_status === 'EXPIRED' ? 'suspended' : 'active',
        startedAt: company.plan_start_date,
        changedBy: input.actorUuid ?? null,
        reason: 'Snapshot of companies.plan_uuid when subscriptions began',
        source: 'snapshot',
      });
      report.created += 1;
    }
    report.rows.push({
      company_uuid: company.uuid,
      company_name: company.name,
      legacy_plan_uuid: company.plan_uuid,
      plan_version_uuid: version.uuid,
      plan_version_no: version.version_no,
      created: apply,
      skipped_reason: null,
    });
  }

  report.note = apply
    ? `${String(report.created)} subscriptions created, ${String(report.already_present)} already existed, ${String(report.skipped)} skipped. Nothing in \`companies\` was written unless the legacy sync flag is on.`
    : `Dry run. ${String(report.would_create)} subscriptions would be created, ${String(report.already_present)} already exist, ${String(report.skipped)} would be skipped. Nothing was written.`;
  return report;
}

export async function subscriptionChanges(input: {
  companyUuid?: string | null;
  batchUuid?: string | null;
  limit: number;
}): Promise<RowDataPacket[]> {
  const where: string[] = ['1 = 1'];
  const params: unknown[] = [];
  if (input.companyUuid) {
    where.push('company_uuid = ?');
    params.push(input.companyUuid);
  }
  if (input.batchUuid) {
    where.push('batch_uuid = ?');
    params.push(input.batchUuid);
  }
  params.push(input.limit);
  return rows<RowDataPacket>(
    control(),
    `SELECT * FROM subscription_change WHERE ${where.join(' AND ')} ORDER BY created_at DESC, id DESC LIMIT ?`,
    params,
  );
}

export async function countSubscriptionsOn(planVersionUuid: string): Promise<number> {
  return Number(
    (await scalar<number>(control(), 'SELECT COUNT(*) AS n FROM subscription WHERE plan_version_uuid = ?', [
      planVersionUuid,
    ])) ?? 0,
  );
}

export { legacySyncEnabled };
export type { PlanVersionRow };
