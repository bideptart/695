// Where a subscription price comes from.
//
// Lane PA-6 is building plan_version and subscription tables in parallel. This
// lane must not depend on its code, so the price arrives through this interface
// and the only implementation today is the legacy one, which reads what the
// running platform actually uses: companies.plan_uuid, companies.licenses,
// companies.plan_duration and the plans.cost JSON array.
//
// The legacy reader mirrors default-api exactly: AuthController.getPlanLabel
// maps 1/3/6/12 months to MONTHLY/QUARTERLY/HALF-YEARLY/YEARLY, and
// CommonHelper.getPlanCost takes discount_price when discount_enabled is true,
// otherwise original_price. Both read read-only, 21 September 2026.

import type { Executor, Row } from '../../db/query';
import { one } from '../../db/query';
import { main } from '../../db/pool';
import { decimalToMicros } from './money';
import type { Period } from './period';

export interface SubscriptionPrice {
  description: string;
  quantity: number;
  unit: string;
  unitPriceMicros: number;
  amountMicros: number;
  currency: string;
  sourceKind: string;
  sourceRef: string;
  sourceDetail: Record<string, unknown>;
}

export interface PriceSource {
  readonly name: string;
  subscriptionFor(companyUuid: string, period: Period): Promise<SubscriptionPrice | null>;
}

const PLAN_LABELS: Record<number, string> = {
  1: 'MONTHLY',
  3: 'QUARTERLY',
  6: 'HALF-YEARLY',
  12: 'YEARLY',
};

export function planLabel(duration: number): string {
  return PLAN_LABELS[duration] ?? 'UNKNOWN';
}

interface PlanCostEntry {
  type?: string;
  original_price?: number | string;
  discount_price?: number | string;
  discount_enabled?: boolean;
}

interface CompanyPlanRow extends Row {
  plan_uuid: string | null;
  licenses: number | null;
  plan_duration: number | null;
  plan_status: string | null;
  plan_name: string | null;
  cost: unknown;
}

/** Resolves a plan cost entry the way default-api's getPlanCost does. */
export function priceFromCostEntry(entry: PlanCostEntry): number | null {
  const chosen = entry.discount_enabled === true ? entry.discount_price : entry.original_price;
  if (chosen === null || chosen === undefined || chosen === '') return null;
  const n = Number(chosen);
  return Number.isFinite(n) ? n : null;
}

function parseCost(raw: unknown): PlanCostEntry[] {
  if (Array.isArray(raw)) return raw as PlanCostEntry[];
  if (typeof raw === 'string') {
    try {
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as PlanCostEntry[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

export class LegacyPlanPriceSource implements PriceSource {
  readonly name = 'legacy-plans';

  constructor(
    private readonly ex: Executor = main(),
    private readonly currency = 'USD',
  ) {}

  async subscriptionFor(companyUuid: string, period: Period): Promise<SubscriptionPrice | null> {
    const row = await one<CompanyPlanRow>(
      this.ex,
      `SELECT c.plan_uuid, c.licenses, c.plan_duration, c.plan_status,
              p.plan_name, p.cost
         FROM companies c
         LEFT JOIN plans p ON p.uuid = c.plan_uuid
        WHERE c.uuid = ?`,
      [companyUuid],
    );
    if (row === null || row.plan_uuid === null || row.plan_name === null) return null;

    const duration = Number(row.plan_duration ?? 0);
    const label = planLabel(duration);
    const entry = parseCost(row.cost).find((c) => c.type === label);
    if (entry === undefined) return null;

    const unitPrice = priceFromCostEntry(entry);
    if (unitPrice === null) return null;

    const licenses = Math.max(1, Number(row.licenses ?? 1));
    const unitPriceMicros = decimalToMicros(unitPrice);

    return {
      description: `${row.plan_name} (${label.toLowerCase()}), ${licenses} licence${licenses === 1 ? '' : 's'}`,
      quantity: licenses,
      unit: 'licence',
      unitPriceMicros,
      amountMicros: unitPriceMicros * licenses,
      currency: this.currency,
      sourceKind: 'plan',
      sourceRef: row.plan_uuid,
      sourceDetail: {
        plan_uuid: row.plan_uuid,
        plan_name: row.plan_name,
        plan_label: label,
        plan_duration_months: duration,
        licenses,
        discount_enabled: entry.discount_enabled === true,
        period_start: period.start,
        period_end: period.end,
        read_from: 'companies + plans.cost, the tables the running platform uses',
      },
    };
  }
}

// The adapter slot, filled. Lane PA-6's plan_version and subscription tables
// landed, so the default is now subscription-first with the legacy reader
// behind it. `defaultPriceSource` lives in subscription-price-source.ts and is
// injected here at start-up, because this file has no business importing a
// module that imports it.
let registered: PriceSource | null = null;
let fallbackFactory: ((ex?: Executor) => PriceSource) | null = null;

export function registerPriceSource(source: PriceSource | null): void {
  registered = source;
}

/** Sets what `priceSource()` builds when nobody has registered one. */
export function registerDefaultPriceSourceFactory(factory: (ex?: Executor) => PriceSource): void {
  fallbackFactory = factory;
}

export function priceSource(ex?: Executor): PriceSource {
  if (registered !== null) return registered;
  if (fallbackFactory !== null) return fallbackFactory(ex);
  return new LegacyPlanPriceSource(ex);
}
