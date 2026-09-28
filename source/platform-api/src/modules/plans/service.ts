// Plan versions, entitlements and rate bindings (pack B2, W3.2).

import { createHash, randomUUID } from 'node:crypto';
import type { PoolConnection, RowDataPacket } from 'mysql2/promise';
import { ApiError } from '../../core/errors';
import { control, main } from '../../db/pool';
import { exec, one, rows, scalar, transaction } from '../../db/query';
import { formatMicros } from '../cost/money';
import { findVersion as findRateCardVersion } from '../ratecards/service';

export type PlanVersionStatus = 'draft' | 'published' | 'retired';
export type BindingService = 'CALL_OUT' | 'CALL_IN' | 'SMS' | 'MMS' | 'FAX' | 'DID';
export type EntitlementKind = 'allowance' | 'feature' | 'limit';

export const BINDING_SERVICES: readonly BindingService[] = ['CALL_OUT', 'CALL_IN', 'SMS', 'MMS', 'FAX', 'DID'];

export interface PlanRow extends RowDataPacket {
  id: number;
  uuid: string;
  plan_name: string | null;
  status: string;
  billing_model: 'PER_SEAT' | 'POOL' | 'QUOTE';
  min_seats: number;
  pool_size: number | null;
  tier: string | null;
  product_line: string;
  custom_plan: string;
  is_trial: number;
  trial_period: number | null;
  cost: unknown;
  credits: string | null;
  free_calls: number | null;
  free_sms: number | null;
  intl_pool_minutes: number | null;
  licenses: number | null;
  number_of_agents: number;
  did_count: number;
  tollfree_did_count: number;
  free_outbound_mms: number | null;
  free_outbound_fax: number | null;
  ai_message_free_reply: number | null;
  ai_call_free_minutes: number | null;
  features: unknown;
  inbound_ratecard_uuid: string | null;
  outbound_ratecard_uuid: string | null;
  sms_rate_card_uuid: string | null;
  mms_rate_card_uuid: string | null;
  fax_rate_card_uuid: string | null;
  deleted_at: Date | null;
}

export interface PlanVersionRow extends RowDataPacket {
  id: number;
  uuid: string;
  plan_uuid: string;
  version_no: number;
  status: PlanVersionStatus;
  name: string | null;
  effective_from: Date | null;
  price_micros: number;
  price_terms: string | null;
  currency: string;
  billing_model: 'PER_SEAT' | 'POOL' | 'QUOTE';
  min_seats: number;
  pool_size: number | null;
  trial_days: number | null;
  is_private: number;
  private_company_uuid: string | null;
  base_version_uuid: string | null;
  checksum: string | null;
  note: string | null;
  source: string;
  created_by: string | null;
  created_at: Date;
  published_by: string | null;
  approved_by: string | null;
  published_at: Date | null;
  retired_at: Date | null;
}

export interface EntitlementRow extends RowDataPacket {
  uuid: string;
  plan_version_uuid: string;
  code: string;
  kind: EntitlementKind;
  value_numeric: number | null;
  value_text: string | null;
  unit: string | null;
}

export interface BindingRow extends RowDataPacket {
  uuid: string;
  plan_version_uuid: string;
  service: BindingService;
  rate_card_version_uuid: string | null;
  card_uuid: string | null;
}

const PLAN_COLUMNS = `id, uuid, plan_name, status, billing_model, min_seats, pool_size, tier, product_line,
  custom_plan, is_trial, trial_period, cost, credits, free_calls, free_sms, intl_pool_minutes, licenses,
  number_of_agents, did_count, tollfree_did_count, free_outbound_mms, free_outbound_fax,
  ai_message_free_reply, ai_call_free_minutes, features, inbound_ratecard_uuid, outbound_ratecard_uuid,
  sms_rate_card_uuid, mms_rate_card_uuid, fax_rate_card_uuid, deleted_at`;

export async function findPlan(uuid: string): Promise<PlanRow | null> {
  return one<PlanRow>(main(), `SELECT ${PLAN_COLUMNS} FROM plans WHERE uuid = ?`, [uuid]);
}

export async function listPlans(limit: number): Promise<PlanRow[]> {
  return rows<PlanRow>(main(), `SELECT ${PLAN_COLUMNS} FROM plans ORDER BY id ASC LIMIT ?`, [limit]);
}

export async function findPlanVersion(uuid: string): Promise<PlanVersionRow | null> {
  return one<PlanVersionRow>(control(), 'SELECT * FROM plan_version WHERE uuid = ?', [uuid]);
}

export async function listPlanVersions(planUuid: string): Promise<PlanVersionRow[]> {
  return rows<PlanVersionRow>(
    control(),
    'SELECT * FROM plan_version WHERE plan_uuid = ? ORDER BY version_no DESC',
    [planUuid],
  );
}

export async function entitlementsOf(versionUuid: string): Promise<EntitlementRow[]> {
  return rows<EntitlementRow>(
    control(),
    'SELECT * FROM plan_entitlement WHERE plan_version_uuid = ? ORDER BY kind ASC, code ASC',
    [versionUuid],
  );
}

export async function bindingsOf(versionUuid: string): Promise<BindingRow[]> {
  return rows<BindingRow>(
    control(),
    'SELECT * FROM plan_rate_binding WHERE plan_version_uuid = ? ORDER BY service ASC',
    [versionUuid],
  );
}

export interface EntitlementInput {
  code: string;
  kind: EntitlementKind;
  value_numeric?: number | null;
  value_text?: string | null;
  unit?: string | null;
}

export interface BindingInput {
  service: BindingService;
  rate_card_version_uuid?: string | null;
  card_uuid?: string | null;
}

export interface CreatePlanVersionInput {
  planUuid: string;
  copyFromVersionUuid?: string | null;
  name?: string | null;
  effectiveFrom?: Date | null;
  priceMicros?: number;
  priceTerms?: unknown;
  currency?: string;
  billingModel?: 'PER_SEAT' | 'POOL' | 'QUOTE';
  minSeats?: number;
  poolSize?: number | null;
  trialDays?: number | null;
  isPrivate?: boolean;
  privateCompanyUuid?: string | null;
  note?: string | null;
  source?: string;
  createdBy: string | null;
  entitlements?: readonly EntitlementInput[];
  bindings?: readonly BindingInput[];
}

export async function requirePlanDraft(uuid: string): Promise<PlanVersionRow> {
  const version = await findPlanVersion(uuid);
  if (version === null) throw ApiError.notFound('PLAN_VERSION_NOT_FOUND', 'No such plan version.');
  if (version.status !== 'draft') {
    throw ApiError.conflict(
      'PLAN_VERSION_IMMUTABLE',
      `Version ${String(version.version_no)} is ${version.status}. A published plan version never changes, because customers are on it. Make a new draft.`,
    );
  }
  return version;
}

export async function createPlanVersion(input: CreatePlanVersionInput): Promise<PlanVersionRow> {
  const plan = await findPlan(input.planUuid);
  if (plan === null) throw ApiError.notFound('PLAN_NOT_FOUND', 'No such plan.');

  const openDraft = await one<PlanVersionRow>(
    control(),
    `SELECT * FROM plan_version WHERE plan_uuid = ? AND status = 'draft' AND is_private = ? LIMIT 1`,
    [input.planUuid, input.isPrivate === true ? 1 : 0],
  );
  if (openDraft !== null && input.isPrivate !== true) {
    throw ApiError.conflict(
      'PLAN_DRAFT_ALREADY_OPEN',
      `Version ${String(openDraft.version_no)} of this plan is already a draft. Publish or discard it first.`,
    );
  }

  let base: PlanVersionRow | null = null;
  if (input.copyFromVersionUuid) {
    base = await findPlanVersion(input.copyFromVersionUuid);
    if (base === null) throw ApiError.notFound('PLAN_VERSION_NOT_FOUND', 'No such plan version to copy.');
  }

  const nextNo =
    (await scalar<number>(
      control(),
      'SELECT COALESCE(MAX(version_no), 0) + 1 AS n FROM plan_version WHERE plan_uuid = ?',
      [input.planUuid],
    )) ?? 1;

  const uuid = randomUUID();
  const priceTerms =
    input.priceTerms === undefined ? (base?.price_terms ?? null) : canonicalJson(input.priceTerms);

  await exec(
    control(),
    `INSERT INTO plan_version
       (uuid, plan_uuid, version_no, status, name, effective_from, price_micros, price_terms, currency,
        billing_model, min_seats, pool_size, trial_days, is_private, private_company_uuid,
        base_version_uuid, note, source, created_by)
     VALUES (?,?,?, 'draft', ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      uuid,
      input.planUuid,
      Number(nextNo),
      input.name ?? base?.name ?? plan.plan_name,
      input.effectiveFrom ?? null,
      input.priceMicros ?? base?.price_micros ?? 0,
      priceTerms,
      input.currency ?? base?.currency ?? 'USD',
      input.billingModel ?? base?.billing_model ?? plan.billing_model,
      input.minSeats ?? base?.min_seats ?? plan.min_seats,
      input.poolSize ?? base?.pool_size ?? plan.pool_size,
      input.trialDays ?? base?.trial_days ?? plan.trial_period,
      input.isPrivate === true ? 1 : 0,
      input.privateCompanyUuid ?? null,
      base?.uuid ?? null,
      input.note ?? null,
      input.source ?? 'manual',
      input.createdBy,
    ],
  );

  if (base !== null) {
    await exec(
      control(),
      `INSERT INTO plan_entitlement (uuid, plan_version_uuid, code, kind, value_numeric, value_text, unit)
       SELECT UUID(), ?, code, kind, value_numeric, value_text, unit
         FROM plan_entitlement WHERE plan_version_uuid = ?`,
      [uuid, base.uuid],
    );
    await exec(
      control(),
      `INSERT INTO plan_rate_binding (uuid, plan_version_uuid, service, rate_card_version_uuid, card_uuid)
       SELECT UUID(), ?, service, rate_card_version_uuid, card_uuid
         FROM plan_rate_binding WHERE plan_version_uuid = ?`,
      [uuid, base.uuid],
    );
  }

  if (input.entitlements !== undefined) await setEntitlements(uuid, input.entitlements);
  if (input.bindings !== undefined) await setBindings(uuid, input.bindings);

  const created = await findPlanVersion(uuid);
  if (created === null) throw new Error('plan_version row vanished immediately after insert');
  return created;
}

export async function setEntitlements(
  versionUuid: string,
  entitlements: readonly EntitlementInput[],
): Promise<number> {
  await requirePlanDraft(versionUuid);
  return transaction(control(), async (conn: PoolConnection) => {
    await exec(conn, 'DELETE FROM plan_entitlement WHERE plan_version_uuid = ?', [versionUuid]);
    for (const e of entitlements) {
      await exec(
        conn,
        `INSERT INTO plan_entitlement (uuid, plan_version_uuid, code, kind, value_numeric, value_text, unit)
         VALUES (?,?,?,?,?,?,?)`,
        [
          randomUUID(),
          versionUuid,
          e.code,
          e.kind,
          e.value_numeric ?? null,
          e.value_text ?? null,
          e.unit ?? null,
        ],
      );
    }
    return entitlements.length;
  });
}

export async function setBindings(versionUuid: string, bindings: readonly BindingInput[]): Promise<number> {
  await requirePlanDraft(versionUuid);
  for (const b of bindings) {
    if (b.rate_card_version_uuid) {
      const cardVersion = await findRateCardVersion(b.rate_card_version_uuid);
      if (cardVersion === null) {
        throw ApiError.badRequest(
          'RATE_CARD_VERSION_NOT_FOUND',
          `The ${b.service} binding names rate card version ${b.rate_card_version_uuid}, which does not exist.`,
        );
      }
      if (cardVersion.status === 'draft') {
        throw ApiError.badRequest(
          'RATE_CARD_VERSION_IS_DRAFT',
          `The ${b.service} binding names a draft rate card version. A plan binds to a published version, or the price it promises can still move.`,
        );
      }
    }
  }
  return transaction(control(), async (conn: PoolConnection) => {
    await exec(conn, 'DELETE FROM plan_rate_binding WHERE plan_version_uuid = ?', [versionUuid]);
    for (const b of bindings) {
      await exec(
        conn,
        `INSERT INTO plan_rate_binding (uuid, plan_version_uuid, service, rate_card_version_uuid, card_uuid)
         VALUES (?,?,?,?,?)`,
        [randomUUID(), versionUuid, b.service, b.rate_card_version_uuid ?? null, b.card_uuid ?? null],
      );
    }
    return bindings.length;
  });
}

export function canonicalJson(value: unknown): string {
  const walk = (input: unknown): unknown => {
    if (Array.isArray(input)) return input.map(walk);
    if (input !== null && typeof input === 'object') {
      const record = input as Record<string, unknown>;
      const out: Record<string, unknown> = {};
      for (const key of Object.keys(record).sort()) out[key] = walk(record[key]);
      return out;
    }
    return input;
  };
  return JSON.stringify(walk(value));
}

export async function planVersionChecksum(versionUuid: string): Promise<string> {
  const version = await findPlanVersion(versionUuid);
  if (version === null) throw ApiError.notFound('PLAN_VERSION_NOT_FOUND', 'No such plan version.');
  const entitlements = await entitlementsOf(versionUuid);
  const bindings = await bindingsOf(versionUuid);
  return createHash('sha256')
    .update(
      canonicalJson({
        plan_uuid: version.plan_uuid,
        version_no: version.version_no,
        price_micros: version.price_micros,
        price_terms: version.price_terms,
        currency: version.currency,
        billing_model: version.billing_model,
        min_seats: version.min_seats,
        pool_size: version.pool_size,
        entitlements: entitlements.map((e) => ({
          code: e.code,
          kind: e.kind,
          value_numeric: e.value_numeric,
          value_text: e.value_text,
          unit: e.unit,
        })),
        bindings: bindings.map((b) => ({
          service: b.service,
          rate_card_version_uuid: b.rate_card_version_uuid,
        })),
      }),
    )
    .digest('hex');
}

export interface PublishPlanInput {
  versionUuid: string;
  effectiveFrom?: Date | null;
  publishedBy: string;
  approvedBy: string | null;
}

export async function publishPlanVersion(input: PublishPlanInput): Promise<PlanVersionRow> {
  const version = await requirePlanDraft(input.versionUuid);
  const effectiveFrom = input.effectiveFrom ?? version.effective_from ?? new Date();
  const checksum = await planVersionChecksum(version.uuid);

  await exec(
    control(),
    `UPDATE plan_version
        SET status = 'published', effective_from = ?, checksum = ?, published_by = ?, approved_by = ?,
            published_at = NOW(3)
      WHERE uuid = ? AND status = 'draft'`,
    [effectiveFrom, checksum, input.publishedBy, input.approvedBy, version.uuid],
  );
  const published = await findPlanVersion(version.uuid);
  if (published === null || published.status !== 'published') {
    throw ApiError.conflict('PUBLISH_FAILED', 'That plan version was no longer a draft when we went to publish it.');
  }
  return published;
}

export async function retirePlanVersion(uuid: string): Promise<PlanVersionRow> {
  const version = await findPlanVersion(uuid);
  if (version === null) throw ApiError.notFound('PLAN_VERSION_NOT_FOUND', 'No such plan version.');
  if (version.status !== 'published') {
    throw ApiError.conflict('NOT_PUBLISHED', 'Only a published plan version can be retired.');
  }
  const stillOn = Number(
    (await scalar<number>(
      control(),
      'SELECT COUNT(*) AS n FROM subscription WHERE plan_version_uuid = ? AND status IN (?, ?)',
      [uuid, 'active', 'trialing'],
    )) ?? 0,
  );
  await exec(
    control(),
    `UPDATE plan_version SET status = 'retired', retired_at = NOW(3) WHERE uuid = ? AND status = 'published'`,
    [uuid],
  );
  const after = await findPlanVersion(uuid);
  if (after === null) throw new Error('plan_version row vanished while retiring it');
  if (stillOn > 0) {
    // Retiring stops new sign-ups. It deliberately does not move anybody.
    await exec(control(), 'UPDATE plan_version SET note = ? WHERE uuid = ? AND status = ?', [
      `${after.note ?? ''} Retired with ${String(stillOn)} live subscriptions still on it.`.trim().slice(0, 255),
      uuid,
      'retired',
    ]);
  }
  return after;
}

export async function discardPlanDraft(uuid: string): Promise<void> {
  await requirePlanDraft(uuid);
  await transaction(control(), async (conn: PoolConnection) => {
    await exec(conn, 'DELETE FROM plan_entitlement WHERE plan_version_uuid = ?', [uuid]);
    await exec(conn, 'DELETE FROM plan_rate_binding WHERE plan_version_uuid = ?', [uuid]);
    await exec(conn, `DELETE FROM plan_version WHERE uuid = ? AND status = 'draft'`, [uuid]);
  });
}

export async function planVersionInForce(planUuid: string, at: Date): Promise<PlanVersionRow | null> {
  return one<PlanVersionRow>(
    control(),
    `SELECT * FROM plan_version
      WHERE plan_uuid = ? AND is_private = 0 AND status IN ('published','retired')
        AND effective_from IS NOT NULL AND effective_from <= ?
      ORDER BY effective_from DESC, version_no DESC LIMIT 1`,
    [planUuid, at],
  );
}

export interface PlanVersionView {
  uuid: string;
  plan_uuid: string;
  version_no: number;
  status: PlanVersionStatus;
  name: string | null;
  effective_from: Date | null;
  price_micros: number;
  price: string;
  price_terms: unknown;
  currency: string;
  billing_model: string;
  min_seats: number;
  pool_size: number | null;
  trial_days: number | null;
  is_private: boolean;
  private_company_uuid: string | null;
  base_version_uuid: string | null;
  checksum: string | null;
  note: string | null;
  source: string;
  created_by: string | null;
  created_at: Date;
  published_by: string | null;
  approved_by: string | null;
  published_at: Date | null;
  retired_at: Date | null;
  immutable: boolean;
  entitlements?: unknown[];
  rate_bindings?: unknown[];
  subscriptions?: number;
}

export function planVersionView(version: PlanVersionRow): PlanVersionView {
  let terms: unknown = null;
  if (version.price_terms !== null) {
    try {
      terms = JSON.parse(version.price_terms);
    } catch {
      terms = null;
    }
  }
  return {
    uuid: version.uuid,
    plan_uuid: version.plan_uuid,
    version_no: version.version_no,
    status: version.status,
    name: version.name,
    effective_from: version.effective_from,
    price_micros: version.price_micros,
    price: formatMicros(version.price_micros),
    price_terms: terms,
    currency: version.currency,
    billing_model: version.billing_model,
    min_seats: version.min_seats,
    pool_size: version.pool_size,
    trial_days: version.trial_days,
    is_private: version.is_private === 1,
    private_company_uuid: version.private_company_uuid,
    base_version_uuid: version.base_version_uuid,
    checksum: version.checksum,
    note: version.note,
    source: version.source,
    created_by: version.created_by,
    created_at: version.created_at,
    published_by: version.published_by,
    approved_by: version.approved_by,
    published_at: version.published_at,
    retired_at: version.retired_at,
    immutable: version.status !== 'draft',
  };
}

export async function planVersionDetail(version: PlanVersionRow): Promise<PlanVersionView> {
  const view = planVersionView(version);
  view.entitlements = (await entitlementsOf(version.uuid)).map((e) => ({
    code: e.code,
    kind: e.kind,
    value_numeric: e.value_numeric,
    value_text: e.value_text,
    unit: e.unit,
  }));
  view.rate_bindings = (await bindingsOf(version.uuid)).map((b) => ({
    service: b.service,
    rate_card_version_uuid: b.rate_card_version_uuid,
    card_uuid: b.card_uuid,
    bound_to_a_version: b.rate_card_version_uuid !== null,
  }));
  view.subscriptions = Number(
    (await scalar<number>(control(), 'SELECT COUNT(*) AS n FROM subscription WHERE plan_version_uuid = ?', [
      version.uuid,
    ])) ?? 0,
  );
  return view;
}
