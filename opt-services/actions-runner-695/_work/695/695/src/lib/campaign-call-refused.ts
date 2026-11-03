/* A campaign call the phone system itself refused, before anything rang.
 *
 * WHY THIS EXISTS (3 Nov 2026, owner's Preview test)
 *
 * Neel (ext 8706) pressed Call on "QA Answer" (+91 9004583988). The switch's
 * dialplan refused it in a quarter of a second - fs-xml-api logged
 * "outbound call refused ... this person is not allowed to call other
 * countries", FreeSWITCH hung up with CALL_REJECTED and the browser got
 * "603 Decline" - and the campaign screen said "No answer. Next contact in 8s"
 * with a "Retry now" button. Nothing had been dialled: the lead's phone never
 * rang, the campaign did not count an attempt, and retrying could only be
 * refused again. The agent was left thinking the line was broken.
 *
 * How the browser tells "refused here" from "the customer declined": a call
 * that reaches the carrier always gets early media from our own switch first
 * (the bridge pre-answers the agent's leg, 183) and usually a 180 from the far
 * end. A refusal by the dialplan ends with 603 / 403 (or Q.850 21) before
 * either. A customer who declines does so after their phone rang, so one of
 * the two progress flags is already set.
 *
 * Deliberately pure: no React, no network.
 */
import { parsePhoneNumberFromString } from 'libphonenumber-js';
import { countryName } from '@/lib/international-calling';

export interface RefusedCallFacts {
  direction?: string;
  status?: string;
  hasAnswered?: boolean;
  hasAlerting?: boolean;
  hadEarlyMedia?: boolean;
  sipStatusCode?: number;
  q850Cause?: number;
  q850Protocol?: string;
  cause?: string;
}

const REFUSAL_SIP_CODES = new Set([403, 603]);
const Q850_CALL_REJECTED = 21;

/** Did our own phone system refuse this outgoing call before anything rang? */
export const refusedBeforeRinging = (facts: RefusedCallFacts | null | undefined): boolean => {
  if (!facts) return false;
  if (String(facts.direction || '').toLowerCase() !== 'outgoing') return false;
  if (facts.hasAnswered) return false;
  if (!['failed', 'ended'].includes(String(facts.status || '').toLowerCase())) return false;
  /* Anything that rang, or brought early media, went past the dialplan. */
  if (facts.hasAlerting || facts.hadEarlyMedia) return false;
  if (REFUSAL_SIP_CODES.has(Number(facts.sipStatusCode))) return true;
  if (
    String(facts.q850Protocol || '').toUpperCase() === 'Q.850' &&
    Number(facts.q850Cause) === Q850_CALL_REJECTED
  ) {
    return true;
  }
  /* JsSIP's own word for a 603 when the status code was not kept. */
  return /rejected|forbidden/i.test(String(facts.cause || ''));
};

/** `X-CallerId: +16592427181` out of the call's own extra headers. */
export const callerIdFromHeaders = (headers: unknown): string => {
  if (!Array.isArray(headers)) return '';
  for (const header of headers) {
    const match = /^\s*X-CallerId\s*:\s*(.*)$/i.exec(String(header || ''));
    if (match) return match[1].trim();
  }
  return '';
};

const countryOf = (number: string): string => {
  const raw = String(number || '').trim();
  if (!raw) return '';
  const digits = raw.replace(/[^\d+]/g, '');
  const parsed = parsePhoneNumberFromString(digits.startsWith('+') ? digits : `+${digits}`);
  return parsed?.country || '';
};

export interface RefusedCallMessage {
  title: string;
  detail: string;
  /** True when the dialled number is in another country than the caller ID. */
  abroad: boolean;
}

/**
 * What to tell the agent. When the lead is in another country than the number
 * the call goes out on, the likely reason - the person's or the company's
 * "Calling other countries" rule - is named, with where an admin changes it.
 */
export const refusedCallMessage = ({
  dialled,
  callerId,
}: {
  dialled: unknown;
  callerId: unknown;
}): RefusedCallMessage => {
  const to = countryOf(String(dialled || ''));
  const from = countryOf(String(callerId || ''));
  const title = 'Your phone system refused this call before it rang.';
  if (to && from && to !== from) {
    return {
      title,
      abroad: true,
      detail:
        `${countryName(to) || to} is another country than the number you call from ` +
        `(${countryName(from) || from}), and calling other countries is turned off for you ` +
        'or for the company. Nothing was dialled and no attempt was counted. An admin can ' +
        'change it in People › Edit person › Settings & Permissions › Calling other countries ' +
        '(or Company rules › Calling).',
    };
  }
  return {
    title,
    abroad: false,
    detail:
      'The number is blocked or not allowed for you. Nothing was dialled and no attempt was ' +
      'counted. Ask an admin to check your calling permissions.',
  };
};
