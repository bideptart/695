/**
 * SMS segmentation/encoding estimate for the composer's meter.
 *
 * Mirrors the GSM-03.38 single/multipart sizes with a UCS-2 fallback for
 * unicode. This is an estimate for the UI only — the gateway decides what a
 * message actually costs, and its answer can differ (national language shift
 * tables, provider-side transliteration). Ported from the reference app's
 * `smsSegments.js`.
 */

const GSM7_SINGLE = 160;
const GSM7_MULTIPART = 153;
const UCS2_SINGLE = 70;
const UCS2_MULTIPART = 67;

/** Parts beyond this are refused rather than silently billed. */
export const MAX_SMS_PARTS = 6;

export type SmsEncoding = 'GSM-7' | 'UCS-2';

export interface SmsMetrics {
  length: number;
  encoding: SmsEncoding;
  parts: number;
  /** Character budget to show as the meter's denominator at this part count. */
  denominator: number;
  maxLength: number;
  maxParts: number;
  atLimit: boolean;
  overLimit: boolean;
}

/* Plain ASCII stands in for the GSM-7 alphabet. The two differ at the edges —
   GSM-7 lacks some ASCII punctuation and adds accented characters — but the
   approximation only ever misjudges rare characters, and the gateway corrects
   it. */
const isGsm7 = (text: string) => [...text].every((ch) => ch.charCodeAt(0) <= 127);

const limitsFor = (gsm7: boolean) => ({
  encoding: (gsm7 ? 'GSM-7' : 'UCS-2') as SmsEncoding,
  single: gsm7 ? GSM7_SINGLE : UCS2_SINGLE,
  multipart: gsm7 ? GSM7_MULTIPART : UCS2_MULTIPART,
});

export const maxSmsLengthForText = (text = '') => limitsFor(isGsm7(text)).multipart * MAX_SMS_PARTS;

export const clampSmsText = (text = '') => {
  const max = maxSmsLengthForText(text);
  if (text.length <= max) return text;
  /* Slicing can drop the only non-ASCII character, flipping the message to
     GSM-7 and raising the ceiling — so re-measure the slice before trusting it. */
  let sliced = text.slice(0, max);
  const maxAfter = maxSmsLengthForText(sliced);
  if (sliced.length > maxAfter) sliced = sliced.slice(0, maxAfter);
  return sliced;
};

export const computeSmsMetrics = (text = ''): SmsMetrics => {
  const length = text.length;
  const { encoding, single, multipart } = limitsFor(isGsm7(text));
  const maxLength = multipart * MAX_SMS_PARTS;

  let parts = 0;
  if (length > 0) parts = length <= single ? 1 : Math.ceil(length / multipart);

  const cappedParts = Math.min(parts, MAX_SMS_PARTS);
  const denominator = cappedParts <= 1 ? single : multipart * Math.max(cappedParts, 1);

  return {
    length,
    encoding,
    parts,
    denominator,
    maxLength,
    maxParts: MAX_SMS_PARTS,
    atLimit: length > 0 && length >= maxLength,
    overLimit: parts > MAX_SMS_PARTS,
  };
};

/** Recipient count from the free-text "To" field, split on comma/semicolon/newline. */
export const countRecipients = (value = '') =>
  value
    .split(/[\n,;]+/)
    .map((token) => token.trim())
    .filter(Boolean).length;
