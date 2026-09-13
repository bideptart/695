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
};

const EMPTY: LeadCountryTally = { sampled: 0, readable: 0, topIso2: '', topCount: 0, topShare: 0 };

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

  if (!readable) return { ...EMPTY, sampled };

  let topIso2 = '';
  let topCount = 0;
  for (const [iso2, count] of counts) {
    if (count > topCount) {
      topIso2 = iso2;
      topCount = count;
    }
  }

  return { sampled, readable, topIso2, topCount, topShare: topCount / readable };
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
