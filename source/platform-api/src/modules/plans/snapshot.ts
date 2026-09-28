// Snapshot importer: each existing plan becomes version 1 of itself.
//
// Eighteen plans exist and editing one re-prices every customer on it. This
// freezes what each plan says today into an immutable version, so from here on
// a change is a new version and nobody is re-priced by accident.
//
// It reads `plans` and writes nothing to it. Dry run is the default.

import { ApiError } from '../../core/errors';
import { control } from '../../db/pool';
import { one } from '../../db/query';
import { MoneyError, parseMicros } from '../cost/money';
import { versionInForce } from '../ratecards/service';
import {
  createPlanVersion,
  findPlan,
  listPlans,
  publishPlanVersion,
  type BindingInput,
  type BindingService,
  type EntitlementInput,
  type PlanRow,
  type PlanVersionRow,
} from './service';

/** plans.cost is a JSON term table. The monthly term is what a version records as its price. */
export interface PriceTerm {
  type: string;
  original_price: number;
  discount: number;
  discount_price: number;
  discount_enabled: boolean;
}

export function parseTerms(value: unknown): PriceTerm[] {
  let raw: unknown = value;
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(raw)) return [];
  const out: PriceTerm[] = [];
  for (const entry of raw as Record<string, unknown>[]) {
    const type = typeof entry['type'] === 'string' ? entry['type'] : null;
    if (type === null) continue;
    out.push({
      type,
      original_price: Number(entry['original_price'] ?? 0),
      discount: Number(entry['discount'] ?? 0),
      discount_price: Number(entry['discount_price'] ?? 0),
      discount_enabled: entry['discount_enabled'] === true,
    });
  }
  return out;
}

/** What a customer on the monthly term actually pays, after any discount that is switched on. */
export function monthlyPriceMicros(terms: readonly PriceTerm[]): number {
  const monthly = terms.find((t) => t.type === 'MONTHLY');
  if (monthly === undefined) return 0;
  const price = monthly.discount_enabled ? monthly.discount_price : monthly.original_price;
  try {
    return parseMicros(price);
  } catch (err) {
    if (err instanceof MoneyError) return 0;
    throw err;
  }
}

interface AllowanceColumn {
  column: keyof PlanRow;
  code: string;
  unit: string | null;
}

const ALLOWANCES: AllowanceColumn[] = [
  { column: 'free_calls', code: 'free_calls', unit: 'minute' },
  { column: 'free_sms', code: 'free_sms', unit: 'message' },
  { column: 'intl_pool_minutes', code: 'intl_pool_minutes', unit: 'minute' },
  { column: 'licenses', code: 'licenses', unit: 'seat' },
  { column: 'did_count', code: 'did_count', unit: 'number' },
  { column: 'tollfree_did_count', code: 'tollfree_did_count', unit: 'number' },
  { column: 'free_outbound_mms', code: 'free_outbound_mms', unit: 'message' },
  { column: 'free_outbound_fax', code: 'free_outbound_fax', unit: 'page' },
  { column: 'ai_message_free_reply', code: 'ai_message_free_reply', unit: 'message' },
  { column: 'ai_call_free_minutes', code: 'ai_call_free_minutes', unit: 'minute' },
];

const BINDING_COLUMNS: { column: keyof PlanRow; service: BindingService }[] = [
  { column: 'outbound_ratecard_uuid', service: 'CALL_OUT' },
  { column: 'inbound_ratecard_uuid', service: 'CALL_IN' },
  { column: 'sms_rate_card_uuid', service: 'SMS' },
  { column: 'mms_rate_card_uuid', service: 'MMS' },
  { column: 'fax_rate_card_uuid', service: 'FAX' },
];

export function entitlementsFromPlan(plan: PlanRow): EntitlementInput[] {
  const out: EntitlementInput[] = [];
  for (const allowance of ALLOWANCES) {
    const raw = plan[allowance.column];
    if (raw === null || raw === undefined) continue;
    const value = Number(raw);
    if (!Number.isFinite(value)) continue;
    out.push({ code: allowance.code, kind: 'allowance', value_numeric: value, unit: allowance.unit });
  }
  out.push({
    code: 'number_of_agents',
    kind: 'limit',
    value_numeric: Number(plan.number_of_agents ?? 0),
    unit: 'seat',
  });
  if (plan.credits !== null && plan.credits !== undefined) {
    try {
      out.push({
        code: 'starting_credits',
        kind: 'allowance',
        value_numeric: parseMicros(String(plan.credits)),
        unit: 'micros',
      });
    } catch {
      // a credits value we cannot read is left out rather than guessed
    }
  }

  let features: unknown = plan.features;
  if (typeof features === 'string') {
    try {
      features = JSON.parse(features);
    } catch {
      features = null;
    }
  }
  if (features !== null && typeof features === 'object' && !Array.isArray(features)) {
    for (const [key, value] of Object.entries(features as Record<string, unknown>)) {
      out.push({
        code: `feature:${key}`.slice(0, 64),
        kind: 'feature',
        value_text: typeof value === 'string' ? value.slice(0, 190) : JSON.stringify(value).slice(0, 190),
      });
    }
  }
  return out;
}

export async function bindingsFromPlan(plan: PlanRow, at: Date): Promise<BindingInput[]> {
  const out: BindingInput[] = [];
  for (const binding of BINDING_COLUMNS) {
    const cardUuid = plan[binding.column] as string | null;
    if (cardUuid === null || cardUuid === undefined || String(cardUuid).length === 0) continue;
    const version = await versionInForce(String(cardUuid), at);
    out.push({
      service: binding.service,
      card_uuid: String(cardUuid),
      rate_card_version_uuid: version?.uuid ?? null,
    });
  }
  return out;
}

export interface PlanSnapshotRow {
  plan_uuid: string;
  plan_name: string | null;
  already_snapshotted: boolean;
  version_uuid: string | null;
  version_no: number | null;
  status: string | null;
  price_micros: number;
  entitlements: number;
  rate_bindings: number;
  bindings_without_a_version: number;
  note: string;
}

export interface PlanSnapshotReport {
  dry_run: boolean;
  plans_read: number;
  plans_snapshotted: number;
  plans_already_done: number;
  plans_skipped: number;
  rows: PlanSnapshotRow[];
  note: string;
}

export async function snapshotPlans(input: {
  apply?: boolean;
  planUuid?: string | null;
  effectiveFrom?: Date | null;
  actorUuid?: string | null;
  limit?: number;
}): Promise<PlanSnapshotReport> {
  const apply = input.apply === true;
  const at = input.effectiveFrom ?? new Date();
  const plans = input.planUuid
    ? await (async (): Promise<PlanRow[]> => {
        const plan = await findPlan(input.planUuid as string);
        if (plan === null) throw ApiError.notFound('PLAN_NOT_FOUND', 'No such plan.');
        return [plan];
      })()
    : await listPlans(input.limit ?? 200);

  const report: PlanSnapshotReport = {
    dry_run: !apply,
    plans_read: plans.length,
    plans_snapshotted: 0,
    plans_already_done: 0,
    plans_skipped: 0,
    rows: [],
    note: '',
  };

  for (const plan of plans) {
    const existing = await one<PlanVersionRow>(
      control(),
      `SELECT * FROM plan_version WHERE plan_uuid = ? AND source = 'snapshot' ORDER BY version_no ASC LIMIT 1`,
      [plan.uuid],
    );
    const terms = parseTerms(plan.cost);
    const priceMicros = monthlyPriceMicros(terms);
    const entitlements = entitlementsFromPlan(plan);
    const bindings = await bindingsFromPlan(plan, at);
    const unbound = bindings.filter((b) => b.rate_card_version_uuid === null).length;

    if (existing !== null) {
      report.plans_already_done += 1;
      report.rows.push({
        plan_uuid: plan.uuid,
        plan_name: plan.plan_name,
        already_snapshotted: true,
        version_uuid: existing.uuid,
        version_no: existing.version_no,
        status: existing.status,
        price_micros: existing.price_micros,
        entitlements: 0,
        rate_bindings: 0,
        bindings_without_a_version: 0,
        note: `Already version ${String(existing.version_no)}. Nothing was written.`,
      });
      continue;
    }

    if (!apply) {
      report.plans_snapshotted += 1;
      report.rows.push({
        plan_uuid: plan.uuid,
        plan_name: plan.plan_name,
        already_snapshotted: false,
        version_uuid: null,
        version_no: 1,
        status: 'would be published',
        price_micros: priceMicros,
        entitlements: entitlements.length,
        rate_bindings: bindings.length,
        bindings_without_a_version: unbound,
        note:
          unbound > 0
            ? `${String(unbound)} of its rate cards have no published version yet, so those bindings would name the card and not a version.`
            : 'Every rate card it names has a published version to bind to.',
      });
      continue;
    }

    const version = await createPlanVersion({
      planUuid: plan.uuid,
      name: plan.plan_name,
      effectiveFrom: at,
      priceMicros,
      priceTerms: terms,
      currency: 'USD',
      billingModel: plan.billing_model,
      minSeats: plan.min_seats,
      poolSize: plan.pool_size,
      trialDays: plan.trial_period,
      note: 'Snapshot of the plan row as it stood when versioning began',
      source: 'snapshot',
      createdBy: input.actorUuid ?? null,
      entitlements,
      bindings,
    });
    const published = await publishPlanVersion({
      versionUuid: version.uuid,
      effectiveFrom: at,
      publishedBy: input.actorUuid ?? 'snapshot',
      approvedBy: null,
    });
    report.plans_snapshotted += 1;
    report.rows.push({
      plan_uuid: plan.uuid,
      plan_name: plan.plan_name,
      already_snapshotted: false,
      version_uuid: published.uuid,
      version_no: published.version_no,
      status: published.status,
      price_micros: published.price_micros,
      entitlements: entitlements.length,
      rate_bindings: bindings.length,
      bindings_without_a_version: unbound,
      note: `Published as version ${String(published.version_no)} and now immutable.`,
    });
  }

  report.note = apply
    ? `${String(report.plans_snapshotted)} plans snapshotted, ${String(report.plans_already_done)} already had one. Running this again changes nothing. No row in \`plans\` was written.`
    : `Dry run. ${String(report.plans_snapshotted)} plans would become version 1, ${String(report.plans_already_done)} already have one. Nothing was written.`;
  return report;
}
