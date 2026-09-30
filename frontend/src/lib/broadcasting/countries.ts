import { getCountries, getCountryCallingCode } from 'libphonenumber-js';
import type { CountryCode } from 'libphonenumber-js';

/**
 * Countries for the composer's dial-code picker.
 *
 * Derived from libphonenumber-js and `Intl.DisplayNames` rather than carried as
 * a data file: the same library already validates and normalises what people
 * type into the To field, so deriving the list keeps the picker and the
 * validator from ever disagreeing about which countries exist.
 */

export interface DialCountry {
  /** ISO 3166-1 alpha-2, e.g. "IN". */
  code: CountryCode;
  name: string;
  /** Includes the leading "+". */
  dialCode: string;
  emoji: string;
}

/* Regional indicator symbols sit 0x1F1A5 above uppercase ASCII, so a two-letter
   ISO code maps straight onto its flag with no lookup table. */
const flagEmoji = (code: string) =>
  String.fromCodePoint(...[...code.toUpperCase()].map((c) => 0x1f1a5 + c.charCodeAt(0)));

const regionNames =
  typeof Intl !== 'undefined' && 'DisplayNames' in Intl
    ? new Intl.DisplayNames(['en'], { type: 'region' })
    : null;

export const DIAL_COUNTRIES: DialCountry[] = getCountries()
  .map((code) => ({
    code,
    name: regionNames?.of(code) ?? code,
    dialCode: `+${getCountryCallingCode(code)}`,
    emoji: flagEmoji(code),
  }))
  .sort((a, b) => a.name.localeCompare(b.name));

export const DEFAULT_COUNTRY: CountryCode = 'IN';

export const findCountry = (code: CountryCode) =>
  DIAL_COUNTRIES.find((country) => country.code === code);
