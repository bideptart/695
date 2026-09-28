// Money for PA-7. Integer micros only (contract 3.7): one unit of currency is
// 1,000,000 micros. Nothing here produces a float, and nothing here reads one
// back out except at the edge where an existing DECIMAL column is converted.

export const MICROS_PER_UNIT = 1_000_000;

/** How a fraction of a micro is resolved. Printed on every invoice. */
export const ROUNDING_NOTE =
  'Amounts are held in millionths of one currency unit. Each line is rounded half-up to the nearest micro, then the lines are added. Tax is rounded half-up per line.';

export class MoneyError extends Error {}

/** A DECIMAL column, or a string from mysql2, to micros. Rounds half-up. */
export function decimalToMicros(value: number | string | null | undefined): number {
  if (value === null || value === undefined || value === '') return 0;
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) throw new MoneyError(`"${String(value)}" is not a money value.`);
  return roundHalfUp(n * MICROS_PER_UNIT);
}

/** Micros back to a fixed-point string, for a screen or a report. Never a float. */
export function microsToDecimalString(micros: number, places = 2): string {
  const negative = micros < 0;
  const abs = Math.abs(Math.trunc(micros));
  const scale = 10 ** places;
  const scaled = roundHalfUp((abs * scale) / MICROS_PER_UNIT);
  const whole = Math.trunc(scaled / scale);
  const fraction = String(scaled % scale).padStart(places, '0');
  const body = places === 0 ? String(whole) : `${whole}.${fraction}`;
  return negative && scaled !== 0 ? `-${body}` : body;
}

/** Half-up away from zero, so -0.5 goes to -1 and 0.5 goes to 1. */
export function roundHalfUp(value: number): number {
  if (!Number.isFinite(value)) throw new MoneyError('Cannot round a value that is not finite.');
  return value < 0 ? -Math.round(-value) : Math.round(value);
}

/** Tax in basis points: 2000 bp is 20.00 per cent. */
export function taxMicros(amountMicros: number, rateBasisPoints: number): number {
  return roundHalfUp((amountMicros * rateBasisPoints) / 10_000);
}

export function percentToBasisPoints(percent: number | string | null | undefined): number {
  if (percent === null || percent === undefined || percent === '') return 0;
  const n = typeof percent === 'number' ? percent : Number(percent);
  if (!Number.isFinite(n) || n < 0) return 0;
  return roundHalfUp(n * 100);
}

export function basisPointsToPercentString(bp: number): string {
  return (bp / 100).toFixed(2);
}

export function sumMicros(values: readonly number[]): number {
  return values.reduce((total, v) => total + Math.trunc(v), 0);
}

/** A currency code we will actually write. Anything else is refused, not guessed. */
export function normaliseCurrency(code: string | null | undefined, fallback = 'USD'): string {
  const raw = (code ?? '').trim().toUpperCase();
  if (raw.length === 0) return fallback;
  if (!/^[A-Z]{3}$/.test(raw)) throw new MoneyError(`"${code}" is not a three-letter currency code.`);
  return raw;
}

/** mysql2 hands BIGINT back as number or string depending on its size. */
export function toMicros(value: unknown): number {
  if (value === null || value === undefined) return 0;
  if (typeof value === 'number') return Math.trunc(value);
  if (typeof value !== 'string' && typeof value !== 'bigint') {
    throw new MoneyError('That value is not an integer micro amount.');
  }
  const n = Number(value);
  if (!Number.isFinite(n)) throw new MoneyError(`"${value}" is not an integer micro amount.`);
  return Math.trunc(n);
}
