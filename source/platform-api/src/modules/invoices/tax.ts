// Tax for PA-7.
//
// WHAT THE PLATFORM ACTUALLY DOES TODAY, measured read-only from the default-api
// source on 21 September 2026: CommonHelper.calculatePlanTax and
// CommonHelper.getCalculatedTaxDetail call Stripe Tax over the network, with a
// secret key held PER ORGANISATION in website_settings. That is a live call to a
// payment provider, and this lane is forbidden from making one.
//
// So the platform's tax LOGIC cannot be reused in this process. Its tax FIELDS
// can: every call it ever made was recorded on the billings row as
// tax_percentage, tax_amount, tax_calculation_id and tax_detail. The default
// calculator reads that recorded answer back.
//
// When there is no recorded answer, tax is NOT silently zero. The invoice is
// marked tax_mode = 'not_configured' and carries the note in NOT_CONFIGURED_NOTE,
// which the console is expected to print.

import type { Executor, Row } from '../../db/query';
import { one } from '../../db/query';
import { main } from '../../db/pool';
import { percentToBasisPoints, taxMicros } from './money';

export const NOT_CONFIGURED_NOTE =
  'Tax not configured: no tax rate has been recorded for this customer, so this invoice shows no tax. It is not a zero-rated invoice.';

export interface TaxInput {
  companyUuid: string;
  organisationUuid: string;
  currency: string;
  periodEnd: string;
}

export interface TaxLineInput {
  amountMicros: number;
  description: string;
}

export interface TaxResult {
  /** 'recorded_rate' | 'not_configured' | 'external' */
  mode: string;
  rateBasisPoints: number;
  configured: boolean;
  note: string | null;
  source: string;
  sourceRef: string | null;
}

export interface TaxCalculator {
  readonly name: string;
  rateFor(input: TaxInput): Promise<TaxResult>;
}

interface RecordedTaxRow extends Row {
  tax_percentage: string | number | null;
  tax_calculation_id: string | null;
  created_at: Date | null;
}

/**
 * Reads back the rate the platform itself last applied to this customer.
 * Read-only against mycountrymobile_db.billings. It never invents a rate.
 */
export class RecordedRateTaxCalculator implements TaxCalculator {
  readonly name = 'recorded-rate';

  constructor(private readonly ex: Executor = main()) {}

  async rateFor(input: TaxInput): Promise<TaxResult> {
    const found = await one<RecordedTaxRow>(
      this.ex,
      `SELECT tax_percentage, tax_calculation_id, created_at
         FROM billings
        WHERE company_uuid = ?
          AND tax_percentage IS NOT NULL
          AND tax_percentage > 0
        ORDER BY created_at DESC
        LIMIT 1`,
      [input.companyUuid],
    );

    if (found === null) return notConfigured('no billings row for this customer carries a tax rate');

    const bp = percentToBasisPoints(found.tax_percentage);
    if (bp <= 0) return notConfigured('the recorded tax rate is zero or unreadable');

    return {
      mode: 'recorded_rate',
      rateBasisPoints: bp,
      configured: true,
      note: `Tax at ${(bp / 100).toFixed(2)} per cent, the rate this platform last recorded for this customer.`,
      source: 'billings.tax_percentage',
      sourceRef: found.tax_calculation_id,
    };
  }
}

/** The honest default when nothing is configured. Never presented as zero-rated. */
export class ZeroRateTaxCalculator implements TaxCalculator {
  readonly name = 'zero-rate';

  async rateFor(): Promise<TaxResult> {
    return notConfigured('no tax calculator is configured');
  }
}

function notConfigured(why: string): TaxResult {
  return {
    mode: 'not_configured',
    rateBasisPoints: 0,
    configured: false,
    note: `${NOT_CONFIGURED_NOTE} (${why})`,
    source: 'none',
    sourceRef: null,
  };
}

// ADAPTER SLOT. A calculator that calls the live tax provider goes here. It must
// NOT be built in this lane: pack rule, no provider calls of any kind. When it
// is built, it returns mode 'external' and carries the provider's calculation id
// in sourceRef, exactly as the billings row does today.
let externalCalculator: TaxCalculator | null = null;

export function registerExternalTaxCalculator(calculator: TaxCalculator | null): void {
  externalCalculator = calculator;
}

export function taxCalculator(ex?: Executor): TaxCalculator {
  if (externalCalculator !== null) return externalCalculator;
  return new RecordedRateTaxCalculator(ex);
}

/** Tax per line, rounded half-up per line, then added. Stated in ROUNDING_NOTE. */
export function applyTax(
  lines: readonly TaxLineInput[],
  rateBasisPoints: number,
): { perLine: number[]; totalMicros: number } {
  const perLine = lines.map((l) => taxMicros(l.amountMicros, rateBasisPoints));
  return { perLine, totalMicros: perLine.reduce((a, b) => a + b, 0) };
}
