import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js/max';
import { toE164DialTarget } from '@/lib/outgoing-dial-number';

export type HeardNumber = {
  /** What to dial or save: digits, with a leading + when the customer said one. */
  number: string;
  /** The number laid out for reading. */
  display: string;
  /** The customer's whole turn it was heard in. */
  quote: string;
};

type TurnLike = { speaker: string; text: string; isSummary?: boolean };

const digitsOf = (value: string) => value.replace(/\D/g, '');
const tailOf = (value: string) => digitsOf(value).slice(-10);

/* The checksum every payment card number passes. A phone number passes it by
   chance about one time in ten, so it is only applied to the long runs (13+
   digits) where a card number is possible; those are never offered as a phone. */
const passesCardChecksum = (digits: string) => {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i -= 1) {
    let n = digits.charCodeAt(i) - 48;
    if (double) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    double = !double;
  }
  return sum % 10 === 0;
};

/* Any run of 13-19 digits (spaces, dots and dashes between them) is shown as
   hidden: nothing on this screen should ever print a card number back. */
const hideLongNumbers = (text: string) =>
  text.replace(/\d(?:[\s.-]?\d){12,18}/g, '[number hidden]');

/* A run of 10-15 digits with the usual spaces, dots, dashes and brackets. */
const CANDIDATE = /\+?\(?\d[\d\s().-]{8,18}\d/g;

const show = (digits: string, plus: boolean) => {
  if (digits.length === 10) return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`;
  if (digits.length === 11 && digits.startsWith('1')) {
    return `+1 ${digits.slice(1, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`;
  }
  return plus ? `+${digits}` : digits;
};

/**
 * Phone numbers the customer says out loud during the call that the agent does
 * not already have: not the number they are calling from and not one already
 * saved on their contact. Only customer turns count, so an agent repeating a
 * number back never offers it twice. Numbers spoken as words ("four oh seven")
 * are not found - the transcript has to write them as digits.
 */
export const findHeardNumbers = (
  turns: TurnLike[],
  known: Array<string | null | undefined>,
): HeardNumber[] => {
  const knownTails = new Set(
    known.map((k) => tailOf(String(k || ''))).filter((t) => t.length >= 7),
  );
  const seen = new Set<string>();
  const found: HeardNumber[] = [];

  for (const turn of turns) {
    if (turn.speaker !== 'customer' || turn.isSummary) continue;
    const matches = String(turn.text || '').match(CANDIDATE) || [];
    for (const raw of matches) {
      const digits = digitsOf(raw);
      if (digits.length < 10 || digits.length > 15) continue;
      if (/^\d{4}-\d{1,2}-\d{1,2}/.test(raw.trim())) continue;
      if (digits.length >= 13 && passesCardChecksum(digits)) continue;
      const tail = digits.slice(-10);
      if (knownTails.has(tail) || seen.has(tail)) continue;
      seen.add(tail);
      const plus = raw.trim().startsWith('+');
      found.push({
        number: plus ? `+${digits}` : digits,
        display: show(digits, plus),
        quote: hideLongNumbers(String(turn.text || '').trim()),
      });
    }
  }
  return found;
};

/* The country a number belongs to, or null when it is not a real number. */
const countryOf = (value: string): CountryCode | null => {
  const compact = String(value || '').replace(/\s+/g, '');
  if (!compact) return null;
  try {
    const parsed = parsePhoneNumberFromString(compact.startsWith('+') ? compact : `+${compact}`);
    return parsed?.isValid() ? ((parsed.country as CountryCode | undefined) ?? null) : null;
  } catch {
    return null;
  }
};

/**
 * A number the customer said or the agent typed, in the form the platform stores and dials: full
 * international, with the "+". A bare ten-digit number is ambiguous between
 * countries (see lib/outgoing-dial-number.ts), so it is read the way the caller
 * would say it - in the country of the number they are calling from - and only
 * then in the account's own country.
 */
export const toSavableNumber = (
  heard: string,
  callerNumber: string,
  accountCountry?: CountryCode | null,
): string => {
  /* Spaces, dashes and brackets are for reading; keep only the digits and a
     leading plus so what is stored matches what the call router will see. */
  const raw = String(heard || '').trim();
  const cleaned = `${raw.startsWith('+') ? '+' : ''}${raw.replace(/\D/g, '')}`;
  return toE164DialTarget(cleaned, countryOf(callerNumber) ?? accountCountry ?? null);
};

/**
 * True only for a real phone number in full international form ("+" then the
 * country code). A short or made-up string such as "+5550111" is refused, so
 * nothing half-formed is ever written onto a customer's contact.
 */
export const isSavableNumber = (value: string): boolean => {
  const v = String(value || '').trim();
  if (!v.startsWith('+')) return false;
  try {
    return parsePhoneNumberFromString(v)?.isValid() === true;
  } catch {
    return false;
  }
};
