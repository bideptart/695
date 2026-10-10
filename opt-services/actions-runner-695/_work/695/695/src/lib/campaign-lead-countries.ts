/* Where a campaign's leads actually are, against the country it says it calls.
 *
 * The wizard asks twice for a country and neither question is about the leads:
 * the Hours step asks where the TEAM sits, the Calling rules step asks which
 * country is being CALLED. Both used to fall back to the United States, and
 * the dialer then held every lead to the US window in the lead's own local
 * time - which it cannot even work out for a +91 number, so it skipped them
 * all. On 13 Sep a campaign with three Indian leads sat still all day saying
 * the number was not a valid US number.
 *
 * This file reads the lead numbers the campaign is pointed at and says, in
 * words, when they are plainly somewhere else. It never changes anything: the
 * screen offers the other country as a one-click fix and the person decides.
 *
 * Deliberately pure - hand it a list of numbers, get a tally back.
 */

import parsePhoneNumberFromString from 'libphonenumber-js';
import { getCountryName } from '@/lib/company-default-country';

export type LeadCountryTally = {
  /** How many numbers were looked at. */
  sampled: number;
  /** How many of them could be read as a real international number. */
  readable: number;
  /** The commonest country among the readable ones, ISO alpha-2, or ''. */
  topIso2: string;
  /** How many numbers were in that country. */
  topCount: number;
  /** topCount / readable, 0 when nothing was readable. */
  topShare: number;
  /**
   * How many carried no country of their own - a bare national number, or
   * something that is not a phone number at all. These are the risky ones:
   * the dialer reads them using the campaign's chosen country as a hint, so
   * the label on the campaign really does decide which law applies to them.
   */
  withoutCountryCode: number;
};

const EMPTY: LeadCountryTally = {
  sampled: 0,
  readable: 0,
  topIso2: '',
  topCount: 0,
  topShare: 0,
  withoutCountryCode: 0,
};

/**
 * Count the countries in a list of lead numbers.
 *
 * Only numbers that carry their country - a leading + or a full international
 * string - are counted. A bare national number could belong to any country and
 * guessing one is exactly the mistake this file exists to catch.
 */
export const tallyLeadCountries = (numbers: unknown[]): LeadCountryTally => {
  const counts = new Map<string, number>();
  let sampled = 0;
  let readable = 0;

  for (const raw of numbers || []) {
    const digits = String(raw ?? '').trim();
    if (!digits) continue;
    sampled += 1;
    const parsed = parsePhoneNumberFromString(digits.startsWith('+') ? digits : `+${digits}`);
    const iso2 = parsed?.isValid() ? String(parsed.country || '') : '';
    if (!iso2) continue;
    readable += 1;
    counts.set(iso2, (counts.get(iso2) || 0) + 1);
  }

  const withoutCountryCode = Math.max(0, sampled - readable);
  if (!readable) return { ...EMPTY, sampled, withoutCountryCode };

  let topIso2 = '';
  let topCount = 0;
  for (const [iso2, count] of counts) {
    if (count > topCount) {
      topIso2 = iso2;
      topCount = count;
    }
  }

  return { sampled, readable, topIso2, topCount, topShare: topCount / readable, withoutCountryCode };
};

export type LeadCountryWarning = {
  /** The country to offer as the fix, ISO alpha-2. */
  suggestIso2: string;
  /** The same country in words, for the button. */
  suggestName: string;
  text: string;
};

/**
 * The sentence to show when the leads are one country and the campaign is set
 * to call another.
 *
 * Silent unless it is sure: at least five readable numbers, at least three in
 * four of them in the same country, and a calling country actually chosen to
 * disagree with. Anything less and a mixed international list would nag on
 * every step.
 */
export const leadCountryMismatch = (input: {
  tally: LeadCountryTally;
  /** The country the campaign says it is calling, ISO alpha-2. */
  callingIso2: string;
  /** Least readable numbers needed before this says anything. */
  minReadable?: number;
  /** Share of them that must agree, 0-1. */
  minShare?: number;
}): LeadCountryWarning | null => {
  const { tally, callingIso2 } = input;
  const minReadable = input.minReadable ?? 5;
  const minShare = input.minShare ?? 0.75;
  const calling = String(callingIso2 || '')
    .trim()
    .toUpperCase();
  if (!calling) return null;
  if (!tally?.topIso2) return null;
  if (tally.readable < minReadable) return null;
  if (tally.topShare < minShare) return null;
  if (tally.topIso2 === calling) return null;

  const leadCountry = getCountryName(tally.topIso2) || tally.topIso2;
  const callingCountry = getCountryName(calling) || calling;
  const share = Math.round(tally.topShare * 100);
  return {
    suggestIso2: tally.topIso2,
    suggestName: leadCountry,
    text: `${share}% of the lead numbers we looked at are ${leadCountry} numbers, but this campaign is set to call ${callingCountry}. The dialer holds every lead to the ${callingCountry} calling window in the lead's own local time, and it cannot work that out for a ${leadCountry} number - so those leads are skipped, not called.`,
  };
};

export type LeadNoCountryWarning = {
  /** How many leads carry no country of their own. */
  count: number;
  /** The country those leads will be read as, ISO alpha-2. */
  assumedIso2: string;
  text: string;
};

/**
 * The sentence to show when some leads carry no country code.
 *
 * This is the one case where the label on the campaign really does change the
 * law applied. Every other lead is judged by its own number: a +91 lead in a
 * campaign marked Saudi is called under India's rules, whatever the campaign
 * says. But a lead stored as bare digits has no country in it, so the dialer
 * reads it using the campaign's chosen country as a hint - and if those digits
 * happen to be valid there, it is treated as a local number and called under
 * that country's hours.
 *
 * So: say how many, say which country they will be taken to be, and let the
 * person fix the list rather than discovering it from a held lead later.
 * Silent when every lead carries its own country, which is the normal case.
 */
export const leadsWithoutCountryCode = (input: {
  tally: LeadCountryTally;
  /** The country the campaign says it is calling, ISO alpha-2. */
  callingIso2: string;
}): LeadNoCountryWarning | null => {
  const count = Number(input?.tally?.withoutCountryCode) || 0;
  if (count < 1) return null;
  const calling = String(input.callingIso2 || '')
    .trim()
    .toUpperCase();
  const one = count === 1;
  const subject = one ? '1 lead has' : `${count} leads have`;
  if (!calling) {
    return {
      count,
      assumedIso2: '',
      text: `${subject} no country code, so the dialer cannot tell which country ${one ? 'it is' : 'they are'} in. Pick the country this campaign calls, or store the numbers in full international form (+country code), or ${one ? 'it will be held' : 'they will be held'} rather than called.`,
    };
  }
  const callingCountry = getCountryName(calling) || calling;
  return {
    count,
    assumedIso2: calling,
    text: `${subject} no country code, so ${one ? 'it will be read as a' : 'they will be read as'} ${callingCountry} number${one ? '' : 's'} and called under ${callingCountry} hours. If ${one ? 'it is' : 'they are'} somewhere else, store ${one ? 'it' : 'them'} in full international form (+country code) - this is the only case where the campaign's country decides the rule instead of the number itself.`,
  };
};
