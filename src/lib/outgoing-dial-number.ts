/**
 * The number as the switch needs to receive it: full E.164, country code and
 * all.
 *
 * The switch does no national-to-international conversion. `format_outbound_number`
 * in the call router (`opt/fs-xml-api-1.2.5/dialplan_service.py`) strips the
 * leading "+" and prepends the carrier's `add_prefix` — nothing else. So
 * whatever the browser puts in the INVITE is taken to be a fully qualified
 * number, and the dialler is the only place that can make it one.
 *
 * What used to happen here was a bare `"+" + digits`, with no notion of which
 * country the person is in. That is correct only for somebody who already types
 * their country code. For the two countries whose users habitually dial ten
 * digits it produced a different country entirely:
 *
 *     US  4155551234  ->  +4155551234   which is Switzerland, and invalid
 *     IN  9876543210  ->  +9876543210   which is Iran, and invalid
 *
 * and the failure was not only "unallocated number" at the carrier. The router's
 * toll-fraud guard (`international_refusal`) works out the destination country
 * from the same digits, so a US rep ringing a local number was judged to be
 * calling Switzerland and could be refused for calling a country that is not on
 * the company's allowed list — an error message pointing at the wrong thing.
 *
 * The rule below is the one every desk phone uses: read the number the way
 * somebody standing in the account's own country would read it, and fall back
 * to reading it as international if that fails.
 */

import { parsePhoneNumberFromString, type CountryCode } from 'libphonenumber-js/max';

/**
 * Four digits or fewer is an extension, never a phone number.
 *
 * This matches `INTERNAL_MAX_DIGITS` in the call router and the default
 * `maxLength` of `isExtensionDialTarget`, and it is what keeps internal calls
 * and short emergency codes out of the rewriting below.
 */
export const INTERNAL_MAX_DIGITS = 4;

/** libphonenumber throws on some malformed input rather than returning null. */
const safeParse = (value: string, country?: CountryCode) => {
  try {
    return parsePhoneNumberFromString(value, country) ?? null;
  } catch {
    return null;
  }
};

/**
 * Convert what somebody typed into the number to put in the INVITE.
 *
 * `homeCountry` is the account's own country (`user.countryInfo.alpha2code`).
 * When it is not known the national reading is skipped, which leaves the
 * long-standing behaviour in place rather than guessing at a country.
 *
 * Left exactly as given: SIP URIs, feature codes, anything that is not all
 * digits, and anything short enough to be an extension.
 *
 * A ten-digit string is genuinely ambiguous — in an Indian account
 * `4155551234` is a valid Indian number, and it is read as one. That is how a
 * phone in India behaves too; reaching the US number means dialling +1, as it
 * always has.
 */
export const toE164DialTarget = (target: string, homeCountry?: CountryCode | null): string => {
  const value = String(target ?? '')
    .replace(/\s+/g, '')
    .trim();
  if (!value) return value;

  /* Only ever rewrite a bare run of digits. This is deliberately the same set
     the old "+" prepend acted on, so every other kind of dial target — sip:,
     *97, a number already carrying its "+" — behaves exactly as before. */
  if (!/^\d+$/.test(value)) return value;
  if (value.length <= INTERNAL_MAX_DIGITS) return value;

  /* 1. The way people actually dial: a national number in their own country.
        libphonenumber handles the trunk prefix, so India's 09876543210 and
        9876543210 both come out as +919876543210. */
  if (homeCountry) {
    const national = safeParse(value, homeCountry);
    if (national?.isValid()) return national.number;
  }

  /* 2. A full international number typed without its "+" — 919876543210, or a
        US number dialled from an Indian account. */
  const international = safeParse(`+${value}`);
  if (international?.isValid()) return international.number;

  /* 3. Nothing recognised it. Keep the old behaviour rather than refusing the
        call: numbering plans this library does not know are still dialable, and
        a working call must not become a blocked one on our account. */
  return `+${value}`;
};
