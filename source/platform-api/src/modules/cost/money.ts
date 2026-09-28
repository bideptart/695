// Money, in integer micros. Contract 3.7: never a float.
//
// A micro is a millionth of one unit of the currency, so 0.0050 USD is 5000
// micros. Every amount this lane writes is an integer here and a BIGINT in the
// database, and the conversion to and from a decimal string is exact.

export const MICROS_PER_UNIT = 1_000_000;

export class MoneyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MoneyError';
  }
}

/** The largest amount that stays exact as a JavaScript integer: about 9 billion units. */
export const MAX_MICROS = Number.MAX_SAFE_INTEGER;

/**
 * Parses a decimal amount into integer micros without ever making a float of
 * it. "0.0050" is 5000. More than six decimal places is refused rather than
 * quietly rounded, because a rate nobody meant is worse than an error.
 */
export function parseMicros(input: string | number): number {
  const text = typeof input === 'number' ? decimalFromNumber(input) : input.trim();
  if (text.length === 0) throw new MoneyError('an amount is required');
  const match = /^(-)?(\d*)(?:\.(\d*))?$/.exec(text);
  if (match === null) throw new MoneyError(`"${text}" is not a decimal amount`);
  const sign = match[1] === '-' ? -1 : 1;
  const whole = match[2] ?? '';
  const fraction = match[3] ?? '';
  if (whole.length === 0 && fraction.length === 0) {
    throw new MoneyError(`"${text}" is not a decimal amount`);
  }
  if (fraction.length > 6) {
    throw new MoneyError(
      `"${text}" has ${fraction.length} decimal places. Micros hold six, and rounding an amount nobody asked to round is how a rate goes wrong.`,
    );
  }
  const micros = Number(whole || '0') * MICROS_PER_UNIT + Number(fraction.padEnd(6, '0') || '0');
  if (!Number.isSafeInteger(micros)) throw new MoneyError(`"${text}" is too large to hold exactly`);
  return sign * micros;
}

/** A JavaScript number is a float, so it is turned into text before it is parsed. */
function decimalFromNumber(value: number): string {
  if (!Number.isFinite(value)) throw new MoneyError(`${String(value)} is not an amount`);
  // toFixed(6) is exact enough: the value is already the closest double to what
  // the caller meant, and six places is the whole of a micro.
  return value.toFixed(6).replace(/0+$/, '').replace(/\.$/, '');
}

/**
 * Micros back to a decimal string, trailing zeros trimmed but at least
 * `minPlaces` of them. It NEVER rounds: 122,710 micros prints as 0.12271, not
 * 0.1227, because a figure that quietly loses a digit is how two systems stop
 * agreeing. Use formatMicrosFixed when a fixed number of places is wanted.
 */
export function formatMicros(micros: number, minPlaces = 2): string {
  const negative = micros < 0;
  const abs = Math.abs(Math.trunc(micros));
  const whole = Math.trunc(abs / MICROS_PER_UNIT);
  const fraction = String(abs % MICROS_PER_UNIT).padStart(6, '0');
  let trimmed = fraction.replace(/0+$/, '');
  while (trimmed.length < minPlaces) trimmed += '0';
  const body = trimmed.length === 0 ? String(whole) : `${String(whole)}.${trimmed}`;
  return negative ? `-${body}` : body;
}

/**
 * Micros to a fixed number of decimal places, rounded half away from zero.
 * For DISPLAY and for the pack's "equal to four decimal places" comparison,
 * never for storing an amount.
 */
export function formatMicrosFixed(micros: number, places: number): string {
  const factor = 10 ** Math.max(0, Math.min(6, Math.trunc(places)));
  const scaled = (Math.abs(micros) * factor) / MICROS_PER_UNIT;
  const rounded = Math.round(scaled);
  const sign = micros < 0 ? '-' : '';
  if (factor === 1) return `${sign}${String(rounded)}`;
  const text = String(rounded).padStart(String(factor).length, '0');
  const cut = text.length - String(factor).length + 1;
  return `${sign}${text.slice(0, cut)}.${text.slice(cut)}`;
}

export type Rounding = 'up' | 'nearest';

export interface RoundingRule {
  first_block_sec: number;
  next_block_sec: number;
  round: Rounding;
}

export const DEFAULT_ROUNDING: RoundingRule = { first_block_sec: 60, next_block_sec: 60, round: 'up' };

/**
 * The seconds a call is billed for under a card version's rounding rule.
 * A 62-second call on 60/60/up is billed as 120: the rule the reference
 * platform publishes, and the one the owner still has to confirm (pack 6).
 */
export function billedSeconds(billsec: number, rule: RoundingRule): number {
  if (!Number.isFinite(billsec) || billsec <= 0) return 0;
  const first = Math.max(1, Math.trunc(rule.first_block_sec));
  const next = Math.max(1, Math.trunc(rule.next_block_sec));
  const seconds = Math.trunc(billsec);
  if (seconds <= first) return first;
  const extra = seconds - first;
  const blocks =
    rule.round === 'nearest' ? Math.round(extra / next) : Math.ceil(extra / next);
  return first + Math.max(rule.round === 'nearest' ? 0 : 1, blocks) * next;
}

/** What a call costs at a per-minute rate, rounded to the nearest micro. */
export function callCostMicros(ratePerMinuteMicros: number, billedSec: number): number {
  return Math.round((ratePerMinuteMicros * billedSec) / 60);
}

/** What N units (segments, pages, tokens) cost at a per-unit rate. */
export function unitCostMicros(ratePerUnitMicros: number, units: number, unitsPerPrice = 1): number {
  const per = unitsPerPrice <= 0 ? 1 : unitsPerPrice;
  return Math.round((ratePerUnitMicros * units) / per);
}

/** How many of `unit` one price covers: "1k_tokens" is a thousand of them. */
export function unitsPerPrice(unit: string): number {
  switch (unit) {
    case '1k_tokens':
    case '1k_chars':
      return 1000;
    case '1m_tokens':
      return 1_000_000;
    default:
      return 1;
  }
}
