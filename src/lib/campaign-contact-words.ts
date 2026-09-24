/* The campaign's contacts, in words.
 *
 * A contact row is a `campaign_numbers` document: one phone number the
 * campaign was told to call, and everything that has happened to it. The
 * fields are not written for a reader - `requestStatus` is
 * ATTEMPT_LIMIT_EXHAUSTED, `systemDisposition` is NORMAL_CLEARING - so this
 * file turns them into the sentence a supervisor would say out loud.
 *
 * Two things it is careful about:
 *
 *   1. THE DO-NOT-CALL FLAG IS NOT A STATUS. `requestStatus` has no DNC
 *      value; a contact on the list carries `isDnc: true` and keeps whatever
 *      status it had. Reading the status alone hid it.
 *   2. A LEAD HAS NO TIME ZONE. Nothing on the record says where the person
 *      is. The zone below is worked out from the number's own country and
 *      labelled as such; it is never presented as something the platform was
 *      told.
 *
 * Pure: no React, no network. `leadLocalZone` is the one function that reads
 * a table, and that table is a static asset.
 */

import parsePhoneNumberFromString from 'libphonenumber-js';
import countriesData from '@/assets/json/countries.json';
import { COMMON_ZONE_BY_COUNTRY } from '@/lib/campaign-timezone';
import { outcomeGroupOf } from '@/lib/campaign-outcome-words';
import { REACH_WORDS, countsAsLeadOutcome, reachOf } from '@/lib/campaign-reach';

export type CampaignContactRow = {
  contactName?: string | null;
  contactNumber?: string | null;
  contactEmail?: string | null;
  requestStatus?: string | null;
  systemDisposition?: string | null;
  hangupCause?: string | null;
  isDnc?: boolean | null;
  isVoicemail?: boolean | null;
  totalCallAttempts?: number | string | null;
  disposition?: { disposition?: string | null } | null;
  didNumber?: string | null;
  callEndTime?: string | null;
  createdAt?: string | null;
  billSec?: number | string | null;
  duration?: number | string | null;
  campaignDetail?: Record<string, unknown> | null;
  sipcallDetail?: Array<{ sipcallId?: string | null; callId?: string | null }> | null;
  /* A lead the dialer is holding: why, and until when it is next due. */
  startExecutionDate?: string | Date | null;
  dialerHeldReason?: string | null;
};

export type ContactHold = { reason: string; until: Date | null };

/**
 * Is the dialer holding this contact back, and why?
 *
 * Two gates decide when a lead may be rung: the campaign's own hours and the
 * legal window of the contact's own number, and the second is stricter and
 * silent. A lead it refuses stays SCHEDULED with a future startExecutionDate
 * and the sentence in dialerHeldReason - which nothing showed, so "no leads
 * after joining" read as a broken dialer. A hold is only a hold while the due
 * time is still ahead; once it has passed the reason is history.
 */
export const contactHold = (row?: CampaignContactRow | null, now: Date = new Date()): ContactHold | null => {
  if (!row || row.isDnc) return null;
  const status = upper(row.requestStatus);
  if (status !== 'SCHEDULED' && status !== 'CALLBACK_SCHEDULED') return null;
  const reason = String(row.dialerHeldReason ?? '').trim();
  const due = row.startExecutionDate ? new Date(row.startExecutionDate) : null;
  const until = due && !Number.isNaN(due.getTime()) ? due : null;
  if (!reason && !(until && until.getTime() > now.getTime())) return null;
  if (until && until.getTime() <= now.getTime()) return null;
  return { reason: reason || (status === 'CALLBACK_SCHEDULED' ? 'Callback booked' : 'Due later'), until };
};

export type ContactStatusWords = {
  key: string;
  label: string;
  tone: 'pos' | 'neu' | 'warn' | 'crit' | 'acc';
};

const num = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

const upper = (value: unknown): string =>
  String(value ?? '')
    .trim()
    .toUpperCase();

/* ── where the contact stands ─────────────────────────────────────────── */

/**
 * Every value `requestStatus` can hold, said plainly.
 *
 * The enum lives in campaign-api's CampaignNumberModel. A value that is not
 * in it still gets a readable answer rather than a blank cell.
 */
const REQUEST_STATUS_WORDS: Record<string, ContactStatusWords> = {
  SCHEDULED: { key: 'SCHEDULED', label: 'Still to call', tone: 'neu' },
  IN_PROCESS: { key: 'IN_PROCESS', label: 'Being called', tone: 'acc' },
  COMPLETED: { key: 'COMPLETED', label: 'Finished', tone: 'pos' },
  ATTEMPT_LIMIT_EXHAUSTED: {
    key: 'ATTEMPT_LIMIT_EXHAUSTED',
    label: 'Attempts used up',
    tone: 'warn',
  },
  CALLBACK_SCHEDULED: { key: 'CALLBACK_SCHEDULED', label: 'Callback booked', tone: 'acc' },
  PAUSED: { key: 'PAUSED', label: 'Held', tone: 'neu' },
  CANCELLED: { key: 'CANCELLED', label: 'Cancelled', tone: 'neu' },
  INSUFFICIENT_CREDIT: { key: 'INSUFFICIENT_CREDIT', label: 'No credit to call', tone: 'crit' },
  ERROR: { key: 'ERROR', label: 'Could not be called', tone: 'crit' },
  NO_CONSENT: { key: 'NO_CONSENT', label: 'No consent on file', tone: 'warn' },
};

const UNKNOWN_STATUS: ContactStatusWords = { key: '', label: 'Unknown', tone: 'neu' };

const DNC_STATUS: ContactStatusWords = { key: 'DNC', label: 'Do not call', tone: 'crit' };

/**
 * Where this contact stands right now.
 *
 * The do-not-call flag wins over everything: it is the only state that stops
 * the dialer whatever the record's own status says.
 */
export const contactStatus = (row?: CampaignContactRow | null): ContactStatusWords => {
  if (row?.isDnc) return DNC_STATUS;
  const status = upper(row?.requestStatus);
  if (!status) return UNKNOWN_STATUS;
  return REQUEST_STATUS_WORDS[status] || { key: status, label: prettify(status), tone: 'neu' };
};

export const prettify = (value: unknown): string => {
  const text = String(value ?? '').trim();
  if (!text) return '';
  return text
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/^\w/, (character) => character.toUpperCase());
};

/* ── how the last call went ───────────────────────────────────────────── */

const RESULT_SENTENCE: Record<string, string> = {
  connected: 'Connected',
  no_answer: 'No answer',
  busy: 'Busy',
  machine: 'Answering machine',
  abandoned: 'Nobody was free to take it',
  skipped: 'On the do-not-call list',
  /* Only reached when campaign-reach cannot say more; see contactLastResult. */
  failed: 'The call did not get through',
};

/**
 * What happened the last time this contact was rung, in one short sentence.
 *
 * "No answer (attempts used up)" rather than "NO_USER_RESPONSE" beside a
 * separate ATTEMPT_LIMIT_EXHAUSTED - the two facts belong in one line,
 * because together they are the reason nobody will ring this person again.
 */
export const contactLastResult = (row?: CampaignContactRow | null): string => {
  if (row?.isDnc) return 'On the do-not-call list';
  const outcome = upper(row?.systemDisposition ?? row?.hangupCause);
  const attempts = num(row?.totalCallAttempts);
  if (!outcome) return attempts > 0 ? 'Dialled, nothing reported back' : 'Not called yet';

  const group = outcomeGroupOf(outcome);
  /* The server's "failed" bucket is two different things wearing one word:
     calls the phone network refused - which never rang this person and say
     nothing about them - and calls whose record does not explain itself.
     "Carrier refused the call" was right for the first and wrong for the
     second, and it is a lead's own row, so it has to be right. */
  const reach = reachOf({ status: outcome, billsec: row?.billSec, isVoicemail: row?.isVoicemail });
  let sentence =
    group === 'failed' ? REACH_WORDS[reach].label : RESULT_SENTENCE[group] || prettify(outcome);
  /* A machine that took a message is a different thing from one that did
     not, and the record knows which. */
  if (group === 'machine' && row?.isVoicemail) sentence = 'Answering machine, message left';
  if (group === 'connected' && upper(row?.requestStatus) === 'CALLBACK_SCHEDULED') {
    return 'Connected, callback booked';
  }
  if (group !== 'connected' && upper(row?.requestStatus) === 'ATTEMPT_LIMIT_EXHAUSTED') {
    /* The worst combination on this screen: every attempt this person had was
       spent on calls that never reached them, and the row said "attempts used
       up" as though they had refused three times. It is worth a whole
       sentence, because the fix is to give the lead its attempts back once
       the network is working, not to write the lead off. */
    if (!countsAsLeadOutcome(reach)) {
      return `${sentence} — all ${attempts || 0} attempt${attempts === 1 ? '' : 's'} used up without reaching them`;
    }
    return `${sentence} (attempts used up)`;
  }
  return sentence;
};

/** "2 / 3" while there is a cap to show, "2" when the campaign sets none. */
export const attemptsText = (used: unknown, maxPerRecord: unknown): string => {
  const tries = num(used);
  const max = num(maxPerRecord);
  return max > 0 ? `${tries} / ${max}` : String(tries);
};

/* ── the filter chips ─────────────────────────────────────────────────── */

/**
 * The counts come back with the lead page itself - campaign-api's
 * `callStatisticsList` returns a `states` block alongside the rows - so the
 * chips cost no extra request, and `serverKey` is the filter that endpoint
 * already understands. Nothing here counts rows in the browser.
 *
 * There is no served filter for "finished with this contact"
 * (requestStatus COMPLETED / ATTEMPT_LIMIT_EXHAUSTED). Rather than count a
 * page and pretend it is the whole list, those contacts are found by their
 * Status column; the handover carries the two filter keys to add.
 */
export type CampaignLeadStateCounts = {
  totalCall?: number;
  DialedCall?: number;
  PendingCall?: number;
  connected?: number;
  DialedButNotAnswered?: number;
  dnc?: number;
} | null;

export type ContactFilter = {
  id: string;
  label: string;
  /** The key campaign-api filters on; '' means every contact. */
  serverKey: string;
  hint: string;
};

export const CONTACT_FILTERS: ContactFilter[] = [
  { id: 'all', label: 'All', serverKey: '', hint: 'Every contact on this campaign' },
  {
    id: 'pending',
    label: 'Still to call',
    serverKey: 'PendingCall',
    hint: 'Waiting their turn; the dialer will ring them',
  },
  {
    id: 'contacted',
    label: 'Contacted',
    serverKey: 'connected',
    hint: 'Someone picked up and the call reached an agent',
  },
  {
    id: 'tried',
    /* The server's bucket is "dialled and not answered", which is not the same
       as "rung and not answered": a call the phone network refused is in here
       too, and that one never rang at all. The hint used to say "rung at least
       once", which was untrue for about half of them on the busiest tenant.
       Each row's own Last result column says which it was. */
    label: 'Tried, not reached',
    serverKey: 'DialedButNotAnswered',
    hint: 'We dialled and did not get them — including calls the phone network refused before they rang',
  },
  {
    id: 'dnc',
    label: 'Do not call',
    serverKey: 'dnc',
    hint: 'The dialer will never ring these',
  },
];

export const contactFilterCount = (
  filterId: string,
  states: CampaignLeadStateCounts,
): number | null => {
  if (!states) return null;
  switch (filterId) {
    case 'all':
      return num(states.totalCall);
    case 'pending':
      return num(states.PendingCall);
    case 'contacted':
      return num(states.connected);
    case 'tried':
      return num(states.DialedButNotAnswered);
    case 'dnc':
      return num(states.dnc);
    default:
      return null;
  }
};

/* ── where the contact is ─────────────────────────────────────────────── */

export type LeadZone = {
  /** ISO alpha-2 read off the number, or ''. */
  iso2: string;
  /** IANA name when the country has one obvious zone, or ''. */
  zone: string;
};

const SINGLE_ZONE_BY_COUNTRY = new Map<string, string>(
  (countriesData as Array<{ isoCode?: string; timezones?: Array<{ zoneName?: string }> }>)
    .filter((country) => (country?.timezones || []).length === 1)
    .map((country): [string, string] => [
      String(country?.isoCode || ''),
      String(country?.timezones?.[0]?.zoneName || ''),
    ])
    .filter((entry) => Boolean(entry[0]) && Boolean(entry[1])),
);

/**
 * The contact's own time zone, worked out from their number.
 *
 * Nothing on a lead records where the person is, and guessing a zone for a
 * country that spans five of them would be worse than saying nothing - so a
 * multi-zone country answers only when it has one zone most of its people
 * keep (the table campaign-timezone already maintains for the wizard).
 */
export const leadLocalZone = (phone: unknown): LeadZone => {
  const digits = String(phone ?? '').trim();
  if (!digits) return { iso2: '', zone: '' };
  const parsed = parsePhoneNumberFromString(digits.startsWith('+') ? digits : `+${digits}`);
  const iso2 = parsed?.isValid() ? String(parsed.country || '') : '';
  if (!iso2) return { iso2: '', zone: '' };
  return { iso2, zone: COMMON_ZONE_BY_COUNTRY[iso2] || SINGLE_ZONE_BY_COUNTRY.get(iso2) || '' };
};

/* ── export ───────────────────────────────────────────────────────────── */

export const CONTACT_CSV_HEAD = [
  'First name',
  'Last name',
  'Phone',
  'Email',
  'Time zone',
  'Status',
  'Attempts',
  'Last result',
  'Agent code',
  'Talk time (seconds)',
  'Last call',
];

/** "Ada Lovelace" -> ["Ada", "Lovelace"]; one word is a first name. */
export const splitContactName = (name: unknown): [string, string] => {
  const parts = String(name ?? '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (!parts.length) return ['', ''];
  if (parts.length === 1) return [parts[0], ''];
  return [parts[0], parts.slice(1).join(' ')];
};

export const contactCsvRow = (
  row: CampaignContactRow,
  maxPerRecord: unknown,
): Array<string | number> => {
  const [first, last] = splitContactName(row?.contactName);
  const zone = leadLocalZone(row?.contactNumber);
  return [
    first,
    last,
    String(row?.contactNumber || ''),
    String(row?.contactEmail || ''),
    zone.zone || zone.iso2,
    contactStatus(row).label,
    attemptsText(row?.totalCallAttempts, maxPerRecord),
    contactLastResult(row),
    String(row?.disposition?.disposition || ''),
    num(row?.billSec),
    String(row?.callEndTime || ''),
  ];
};
