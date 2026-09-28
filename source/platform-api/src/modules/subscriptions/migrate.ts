// Moving customers between plan versions (pack W3.2, permission plan.migrate).
//
// Publishing v2 moves nobody. This is the only thing that does, it shows
// exactly who it would touch and what it would do to their bill before it
// does anything, and when it would RAISE a price it needs a second person.

import { randomUUID } from 'node:crypto';
import type { RowDataPacket } from 'mysql2/promise';
import { ApiError } from '../../core/errors';
import { control } from '../../db/pool';
import { rows } from '../../db/query';
import { formatMicros } from '../cost/money';
import { findPlanVersion, type PlanVersionRow } from '../plans/service';
import { findSubscription, setSubscription, type SubscriptionRow } from './service';
import { legacySyncEnabled } from './legacy-sync';

export interface MigrationTargetRow {
  company_uuid: string;
  subscription_uuid: string;
  from_plan_version_uuid: string;
  from_version_no: number | null;
  from_price_micros: number | null;
  to_price_micros: number;
  price_change_micros: number;
  price_change: string;
  seats: number;
  monthly_bill_change_micros: number;
  monthly_bill_change: string;
  raises_price: boolean;
  blocked_reason: string | null;
}

export interface MigrationPreview {
  to_plan_version_uuid: string;
  to_version_no: number;
  to_plan_uuid: string;
  to_price_micros: number;
  companies_affected: number;
  companies_blocked: number;
  raises_price_for: number;
  lowers_price_for: number;
  unchanged_price_for: number;
  total_monthly_bill_change_micros: number;
  total_monthly_bill_change: string;
  requires_two_person: boolean;
  legacy_sync_enabled: boolean;
  rows: MigrationTargetRow[];
  note: string;
}

export interface MigrationSelection {
  toPlanVersionUuid: string;
  companyUuids?: readonly string[] | null;
  fromPlanVersionUuid?: string | null;
  limit?: number;
}

async function selectSubscriptions(selection: MigrationSelection): Promise<SubscriptionRow[]> {
  if (selection.companyUuids && selection.companyUuids.length > 0) {
    const marks = selection.companyUuids.map(() => '?').join(',');
    return rows<SubscriptionRow>(
      control(),
      `SELECT * FROM subscription WHERE company_uuid IN (${marks}) ORDER BY company_uuid ASC`,
      [...selection.companyUuids],
    );
  }
  if (selection.fromPlanVersionUuid) {
    return rows<SubscriptionRow>(
      control(),
      'SELECT * FROM subscription WHERE plan_version_uuid = ? ORDER BY company_uuid ASC LIMIT ?',
      [selection.fromPlanVersionUuid, selection.limit ?? 500],
    );
  }
  throw ApiError.badRequest(
    'NO_SELECTION',
    'Name either the companies to move or the plan version to move everybody off. Moving every customer on the platform is not something this will do by omission.',
  );
}

export async function previewMigration(selection: MigrationSelection): Promise<MigrationPreview> {
  const target = await findPlanVersion(selection.toPlanVersionUuid);
  if (target === null) throw ApiError.notFound('PLAN_VERSION_NOT_FOUND', 'No such plan version.');
  if (target.status !== 'published') {
    throw ApiError.badRequest(
      'PLAN_VERSION_NOT_PUBLISHED',
      `That version is ${target.status}. Customers are only ever moved onto a published version.`,
    );
  }

  const subscriptions = await selectSubscriptions(selection);
  const out: MigrationTargetRow[] = [];
  const versionCache = new Map<string, PlanVersionRow | null>();

  for (const subscription of subscriptions) {
    if (!versionCache.has(subscription.plan_version_uuid)) {
      versionCache.set(subscription.plan_version_uuid, await findPlanVersion(subscription.plan_version_uuid));
    }
    const from = versionCache.get(subscription.plan_version_uuid) ?? null;
    const fromPrice = from?.price_micros ?? null;
    const change = target.price_micros - (fromPrice ?? 0);
    const seats = Math.max(1, subscription.seats);
    const billChange = target.billing_model === 'PER_SEAT' ? change * seats : change;

    let blocked: string | null = null;
    if (subscription.plan_version_uuid === target.uuid) blocked = 'already on this version';
    else if (target.is_private === 1 && target.private_company_uuid !== subscription.company_uuid) {
      blocked = 'that version is a quote for a different customer';
    } else if (subscription.status === 'cancelled') blocked = 'this subscription is cancelled';

    out.push({
      company_uuid: subscription.company_uuid,
      subscription_uuid: subscription.uuid,
      from_plan_version_uuid: subscription.plan_version_uuid,
      from_version_no: from?.version_no ?? null,
      from_price_micros: fromPrice,
      to_price_micros: target.price_micros,
      price_change_micros: change,
      price_change: formatMicros(change),
      seats,
      monthly_bill_change_micros: billChange,
      monthly_bill_change: formatMicros(billChange),
      raises_price: blocked === null && change > 0,
      blocked_reason: blocked,
    });
  }

  const movable = out.filter((r) => r.blocked_reason === null);
  const raises = movable.filter((r) => r.raises_price).length;
  const lowers = movable.filter((r) => r.price_change_micros < 0).length;
  const totalChange = movable.reduce((sum, r) => sum + r.monthly_bill_change_micros, 0);

  return {
    to_plan_version_uuid: target.uuid,
    to_version_no: target.version_no,
    to_plan_uuid: target.plan_uuid,
    to_price_micros: target.price_micros,
    companies_affected: movable.length,
    companies_blocked: out.length - movable.length,
    raises_price_for: raises,
    lowers_price_for: lowers,
    unchanged_price_for: movable.length - raises - lowers,
    total_monthly_bill_change_micros: totalChange,
    total_monthly_bill_change: formatMicros(totalChange),
    requires_two_person: raises > 0,
    legacy_sync_enabled: legacySyncEnabled(),
    rows: out,
    note:
      raises > 0
        ? `This would raise the price for ${String(raises)} customers, so it needs a second administrator to agree before it will run.`
        : movable.length === 0
          ? 'Nothing here would move. Check the selection.'
          : 'No customer pays more after this, so one person can run it.',
  };
}

export interface ApplyMigrationInput extends MigrationSelection {
  changedBy: string;
  approvedBy?: string | null;
  approvalUuid?: string | null;
  reason: string;
  effectiveAt?: Date | null;
}

export interface MigrationResult {
  batch_uuid: string;
  preview: MigrationPreview;
  moved: number;
  skipped: number;
  changes: { company_uuid: string; change_uuid: string; from: string | null; to: string }[];
  legacy_sync: { enabled: boolean; applied: number; note: string };
  note: string;
}

export async function applyMigration(input: ApplyMigrationInput): Promise<MigrationResult> {
  const preview = await previewMigration(input);
  const batchUuid = randomUUID();
  const changes: { company_uuid: string; change_uuid: string; from: string | null; to: string }[] = [];
  let legacyApplied = 0;

  for (const row of preview.rows) {
    if (row.blocked_reason !== null) continue;
    const existing = await findSubscription(row.company_uuid);
    if (existing === null) continue;
    const result = await setSubscription({
      companyUuid: row.company_uuid,
      planVersionUuid: preview.to_plan_version_uuid,
      seats: existing.seats,
      status: existing.status,
      changedBy: input.changedBy,
      approvedBy: input.approvedBy ?? null,
      approvalUuid: input.approvalUuid ?? null,
      reason: input.reason,
      batchUuid,
      source: 'migration',
      effectiveAt: input.effectiveAt ?? null,
    });
    if (result.legacy_sync.applied) legacyApplied += 1;
    changes.push({
      company_uuid: row.company_uuid,
      change_uuid: result.change_uuid,
      from: result.from_plan_version_uuid,
      to: result.to_plan_version_uuid,
    });
  }

  return {
    batch_uuid: batchUuid,
    preview,
    moved: changes.length,
    skipped: preview.companies_blocked,
    changes,
    legacy_sync: {
      enabled: legacySyncEnabled(),
      applied: legacyApplied,
      note: legacySyncEnabled()
        ? `companies.plan_uuid was moved for ${String(legacyApplied)} customers, which is what the running system reads.`
        : 'companies.plan_uuid was NOT changed, because the legacy sync flag is off. Until it is on, or somebody changes that column another way, these customers are still being served their old plan.',
    },
    note: `${String(changes.length)} subscriptions moved to version ${String(preview.to_version_no)}. Every one of them wrote a change log row naming who did it and who approved it.`,
  };
}

export async function migrationBatch(batchUuid: string): Promise<RowDataPacket[]> {
  return rows<RowDataPacket>(
    control(),
    'SELECT * FROM subscription_change WHERE batch_uuid = ? ORDER BY id ASC',
    [batchUuid],
  );
}
