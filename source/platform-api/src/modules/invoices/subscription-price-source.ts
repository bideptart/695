// The adapter slot lane PA-7 left open, filled with lane PA-6's tables.
//
// PA-7 built the invoice against an interface because PA-6's plan_version and
// subscription tables did not exist yet. They do now. A company that has a
// subscription row is priced from the frozen plan version it names; a company
// that has none is priced the way the running platform prices it today, from
// companies.plan_uuid and the plans.cost JSON. Both say which they were.
//
// The invoice builder is unchanged: it only ever asks the interface.

import type { RowDataPacket } from 'mysql2/promise';
import { control } from '../../db/pool';
import { one, type Executor } from '../../db/query';
import {
  LegacyPlanPriceSource,
  registerDefaultPriceSourceFactory,
  type PriceSource,
  type SubscriptionPrice,
} from './price-source';
import type { Period } from './period';

interface SubscriptionVersionRow extends RowDataPacket {
  subscription_uuid: string;
  status: string;
  seats: number;
  current_period_start: Date | null;
  current_period_end: Date | null;
  plan_version_uuid: string;
  plan_uuid: string;
  version_no: number;
  version_name: string | null;
  version_status: string;
  price_micros: number | string;
  currency: string;
  billing_model: string;
  effective_from: Date | null;
}

/**
 * A subscription whose status is 'cancelled' is not billed. 'trialing' is billed
 * at the version's price, because nothing on this platform records a trial
 * discount; that is an owner decision, recorded in the handover.
 */
const BILLABLE = new Set(['active', 'trialing', 'suspended']);

export class SubscriptionPriceSource implements PriceSource {
  readonly name = 'plan-versions';

  constructor(private readonly ex: Executor = control()) {}

  async subscriptionFor(companyUuid: string, period: Period): Promise<SubscriptionPrice | null> {
    const row = await one<SubscriptionVersionRow>(
      this.ex,
      `SELECT s.uuid AS subscription_uuid, s.status, s.seats,
              s.current_period_start, s.current_period_end,
              v.uuid AS plan_version_uuid, v.plan_uuid, v.version_no,
              v.name AS version_name, v.status AS version_status,
              v.price_micros, v.currency, v.billing_model, v.effective_from
         FROM subscription s
         JOIN plan_version v ON v.uuid = s.plan_version_uuid
        WHERE s.company_uuid = ?`,
      [companyUuid],
    );
    if (row === null) return null;
    if (!BILLABLE.has(row.status)) return null;

    const unitPriceMicros = Number(row.price_micros);
    // POOL and QUOTE plans are not per seat, so one line of one unit.
    const perSeat = row.billing_model === 'PER_SEAT';
    const quantity = perSeat ? Math.max(1, Number(row.seats)) : 1;
    const unit = perSeat ? 'licence' : 'plan';
    const label = row.version_name ?? `${row.plan_uuid} v${String(row.version_no)}`;

    return {
      description: `${label} (version ${String(row.version_no)}), ${String(quantity)} ${unit}${quantity === 1 ? '' : 's'}`,
      quantity,
      unit,
      unitPriceMicros,
      amountMicros: unitPriceMicros * quantity,
      currency: row.currency,
      sourceKind: 'plan_version',
      sourceRef: row.plan_version_uuid,
      sourceDetail: {
        subscription_uuid: row.subscription_uuid,
        subscription_status: row.status,
        plan_uuid: row.plan_uuid,
        plan_version_uuid: row.plan_version_uuid,
        plan_version_no: row.version_no,
        plan_version_status: row.version_status,
        plan_version_effective_from:
          row.effective_from === null ? null : new Date(row.effective_from).toISOString(),
        billing_model: row.billing_model,
        seats: Number(row.seats),
        period_start: period.start,
        period_end: period.end,
        read_from: 'mcm_control.subscription joined to the frozen plan_version it names',
      },
    };
  }
}

/**
 * Subscription first, legacy otherwise. This is the whole selection rule, in one
 * place, so a reader does not have to work out which of two price books an
 * invoice came from — the line says so in `sourceKind`.
 */
export class SelectingPriceSource implements PriceSource {
  readonly name = 'subscription-then-legacy';

  constructor(
    private readonly subscriptions: PriceSource,
    private readonly legacy: PriceSource,
  ) {}

  async subscriptionFor(companyUuid: string, period: Period): Promise<SubscriptionPrice | null> {
    const fromVersion = await this.subscriptions.subscriptionFor(companyUuid, period);
    if (fromVersion !== null) return fromVersion;
    return this.legacy.subscriptionFor(companyUuid, period);
  }
}

export function defaultPriceSource(mainEx?: Executor, controlEx?: Executor): PriceSource {
  return new SelectingPriceSource(
    new SubscriptionPriceSource(controlEx),
    new LegacyPlanPriceSource(mainEx),
  );
}

// Installed once, at module load, so every caller of priceSource() gets the
// subscription-first reader without having to know it exists.
registerDefaultPriceSourceFactory((ex) => defaultPriceSource(ex));
