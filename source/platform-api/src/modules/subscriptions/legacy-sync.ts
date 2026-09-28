// Keeping the legacy row in step - one function, off by default.
//
// THE FACT THAT DECIDES THIS FILE: the running system does not know that
// `subscription` exists. Everything a customer actually gets today is decided
// by `companies.plan_uuid` and the `plans` row it names - entitlements, rate
// cards, allowances, the lot. So a subscription that disagrees with that
// column is a note in a book nobody reads.
//
// What would break if this never ran: a company migrated to plan version 2
// would keep being served version 1's plan row, because that is the row the
// API and the meter read. The subscription would say one thing and the
// customer would get another, and the first anybody would know is a billing
// dispute.
//
// Why it is off by default anyway: writing companies.plan_uuid changes what a
// live customer gets, immediately, with no deploy. That is not a switch a
// builder throws. It is turned on deliberately, per environment, with
// PA6_LEGACY_PLAN_SYNC=on, after the owner has agreed.
//
// It only ever writes `plan_uuid`. It never touches plan_start_date,
// plan_expiration_date, credits or plan_features, because those carry state
// this lane does not own.

import type { RowDataPacket } from 'mysql2/promise';
import { control, main } from '../../db/pool';
import { exec, one, rows } from '../../db/query';
import { envSwitchOn } from '../cost/request-helpers';

export const LEGACY_SYNC_FLAG = 'PA6_LEGACY_PLAN_SYNC';

export function legacySyncEnabled(): boolean {
  return envSwitchOn(LEGACY_SYNC_FLAG);
}

export interface LegacySyncResult {
  enabled: boolean;
  applied: boolean;
  note: string;
  from?: string | null;
  to?: string | null;
}

export interface LegacySyncInput {
  companyUuid: string;
  planUuid: string;
  status: string;
  /** Overrides the environment switch. The dry-run preview uses false on purpose. */
  force?: boolean;
}

/**
 * Points companies.plan_uuid at the plan behind a subscription's version.
 * Returns what it did, always, so a caller can print it rather than assume it.
 */
export async function syncLegacyPlanRow(input: LegacySyncInput): Promise<LegacySyncResult> {
  const enabled = input.force === true || legacySyncEnabled();
  const current = await one<RowDataPacket>(main(), 'SELECT plan_uuid FROM companies WHERE uuid = ?', [
    input.companyUuid,
  ]);
  const from = current === null ? null : ((current['plan_uuid'] as string | null) ?? null);

  if (!enabled) {
    return {
      enabled: false,
      applied: false,
      from,
      to: input.planUuid,
      note:
        from === input.planUuid
          ? `${LEGACY_SYNC_FLAG} is off. companies.plan_uuid already names this plan, so nothing would change anyway.`
          : `${LEGACY_SYNC_FLAG} is off, so companies.plan_uuid still says ${from ?? 'nothing'}. The running system reads that column, not this subscription, so the customer is still being served the old plan.`,
    };
  }

  if (from === input.planUuid) {
    return {
      enabled: true,
      applied: false,
      from,
      to: input.planUuid,
      note: 'companies.plan_uuid already names this plan. Nothing was written.',
    };
  }

  const result = await exec(main(), 'UPDATE companies SET plan_uuid = ? WHERE uuid = ?', [
    input.planUuid,
    input.companyUuid,
  ]);
  return {
    enabled: true,
    applied: result.affectedRows === 1,
    from,
    to: input.planUuid,
    note:
      result.affectedRows === 1
        ? `companies.plan_uuid moved from ${from ?? 'nothing'} to ${input.planUuid}. This changes what the customer is served, now.`
        : 'No company row matched, so nothing was written.',
  };
}

/** What the sync WOULD do, for every subscription, without doing any of it. */
export async function legacyDriftReport(limit = 500): Promise<{
  flag: string;
  enabled: boolean;
  subscriptions: number;
  in_step: number;
  out_of_step: number;
  rows: {
    company_uuid: string;
    subscription_plan_uuid: string;
    legacy_plan_uuid: string | null;
    in_step: boolean;
  }[];
  note: string;
}> {
  const subscriptions = await rows<RowDataPacket>(
    control(),
    `SELECT s.company_uuid, v.plan_uuid
       FROM subscription s JOIN plan_version v ON v.uuid = s.plan_version_uuid
      ORDER BY s.created_at DESC LIMIT ?`,
    [limit],
  );

  const out: { company_uuid: string; subscription_plan_uuid: string; legacy_plan_uuid: string | null; in_step: boolean }[] = [];
  for (const row of subscriptions) {
    const company = await one<RowDataPacket>(main(), 'SELECT plan_uuid FROM companies WHERE uuid = ?', [
      String(row['company_uuid']),
    ]);
    const legacy = company === null ? null : ((company['plan_uuid'] as string | null) ?? null);
    out.push({
      company_uuid: String(row['company_uuid']),
      subscription_plan_uuid: String(row['plan_uuid']),
      legacy_plan_uuid: legacy,
      in_step: legacy === String(row['plan_uuid']),
    });
  }

  const outOfStep = out.filter((r) => !r.in_step).length;
  return {
    flag: LEGACY_SYNC_FLAG,
    enabled: legacySyncEnabled(),
    subscriptions: out.length,
    in_step: out.length - outOfStep,
    out_of_step: outOfStep,
    rows: out,
    note:
      outOfStep === 0
        ? 'Every subscription agrees with companies.plan_uuid.'
        : `${String(outOfStep)} subscriptions disagree with companies.plan_uuid. The running system reads that column, so those customers are being served the plan the column names, not the one the subscription names.`,
  };
}
