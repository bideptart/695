import { csvSafeCell, type CsvCell } from '@/lib/csv-download';
import {
  isFaxLine,
  labelOf,
  lineOf,
  numberTypeOf,
  parseActions,
  smsCapability,
} from '@/lib/number-labels';
import { isMainNumber, type MainNumberSettings } from '@/lib/main-number';

/**
 * The number inventory, as a file.
 *
 * Reconciling what we are billed for against what we own is the first thing a
 * finance or compliance reviewer asks for, and it is impossible from a paged
 * screen. There was no export anywhere in Numbers.
 *
 * The column list follows the established shape of a number-inventory export —
 * what the number is, what it is for, what state it is in, when it started and
 * what it costs — and adds the two things this platform knows that a plain
 * inventory does not: what the number actually routes to, and whether an
 * unanswered call on it reaches anything. Those are the two questions the
 * Coverage screen exists to answer, and they belong in the file an admin sends
 * to somebody else.
 *
 * Every column is filled from the list endpoint the screen has already loaded,
 * so this needs no new server work and cannot disagree with the table above it.
 * Two columns are deliberately honest about missing data rather than guessing:
 * `Texting` says "Not recorded" where the platform has never stored a number's
 * capabilities, and `State` reports what the row supports rather than inventing
 * a lifecycle the database does not yet hold.
 */

export const NUMBER_EXPORT_HEAD: CsvCell[] = [
  'Phone number',
  'Label',
  'Type',
  'State',
  'Belongs to',
  'Owner kind',
  'Routes to',
  'Catches unanswered calls',
  'Texting',
  'Main number',
  'Site',
  'Country',
  'State/Region',
  'City',
  'Bought on',
  'Renews on',
  'Monthly cost',
];

const OWNER_WORDS: Record<string, string> = {
  DEPARTMENT: 'Group',
  QUEUE: 'Queue',
  IVR: 'Menu',
  AI: 'AI receptionist',
};

/** A date as a plain yyyy-mm-dd, or blank. Spreadsheets sort this correctly. */
export const exportDate = (value: unknown): string => {
  if (!value) return '';
  const parsed = new Date(String(value));
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toISOString().slice(0, 10);
};

/**
 * What state this number is in.
 *
 * Derived, because the platform stores no lifecycle field — `in use` and
 * `unused` are computed from whether anyone holds the number and whether it
 * routes anywhere. Released numbers never appear here: they come from a
 * different table behind a different endpoint, and the archive has its own view.
 */
export const stateOf = (did: any): string => {
  const person = String(did?.user_uuid || '').trim();
  const routed = Boolean(parseActions(did?.forward_call_actions));
  if (!person && !routed) return 'Unused';
  return 'In use';
};

/** The person or shared line this number belongs to. */
export const ownerOf = (did: any): { name: string; kind: string } => {
  const person = did?.User || did?.user;
  if (person?.first_name) {
    return {
      name: `${person.first_name}${person.last_name ? ` ${person.last_name}` : ''}`.trim(),
      kind: 'Person',
    };
  }
  const line = lineOf(did);
  if (line) return { name: line.name, kind: OWNER_WORDS[line.type] || line.type };
  return { name: '', kind: 'Nobody' };
};

/** Where a caller actually ends up, in the vocabulary the screens use. */
export const routesTo = (did: any): string => {
  /* A fax line takes no calls, so none are dropped. The file said "Nowhere —
     calls are dropped" of the one number on the account that was working
     exactly as bought. What does happen to it is that its faxes reach whoever
     it is assigned to. */
  if (isFaxLine(did)) {
    const person = ownerOf(did);
    if (person.kind === 'Person') return `Fax — ${person.name}'s Inbox`;
    return String(did?.user_uuid || '').trim()
      ? "Fax — its owner's Inbox"
      : 'Fax — not assigned to anyone';
  }
  const hours = parseActions(did?.forward_call_actions)?.call_handling?.business_hours;
  const type = String(hours?.type || '').trim();
  if (!type) return 'Nowhere — calls are dropped';
  const name = String(hours?.name || hours?.label || '').trim();
  const value = String(hours?.value || '').trim();
  if (type === 'HANGUP') return 'Hangs up';
  if (type === 'VOICEMAIL') return name ? `Voicemail (${name})` : 'Voicemail';
  if (type === 'EXTENSION') return name ? `Extension ${value} — ${name}` : `Extension ${value}`;
  if (type === 'PHONE') return value ? `Outside number ${value}` : 'Outside number';
  const word = OWNER_WORDS[type] || type;
  return name ? `${word} — ${name}` : word;
};

/**
 * Whether a call that is not picked up reaches anything.
 *
 * A number that forwards somewhere is not the same as a number that lands the
 * call. A number ringing an extension with nothing behind it drops every
 * unanswered and rejected call, which is exactly the fault this column exists
 * to make visible in a file somebody can sort.
 */
export const catchesUnanswered = (did: any): string => {
  /* The column is about calls. Scoring a fax line "No" in it would put the
     line on somebody's list of numbers to fix. */
  if (isFaxLine(did)) return 'Not applicable — fax line';
  const hours = parseActions(did?.forward_call_actions)?.call_handling?.business_hours;
  const type = String(hours?.type || '').trim();
  if (!type) return 'No — no call handling';
  if (type === 'VOICEMAIL') return 'Yes';
  const missed = String(hours?.missed_call_action?.type || '').trim();
  if (missed && missed !== 'HANGUP') return 'Yes';
  /* A queue or a menu holds the caller rather than ending the call, so "no
     mailbox" there is a choice an admin may have made on purpose. Saying it
     plainly beats scoring it. */
  if (type === 'QUEUE' || type === 'IVR' || type === 'DEPARTMENT') return 'No mailbox set';
  return 'No';
};

const TEXTING_WORDS: Record<string, string> = {
  yes: 'Yes',
  no: 'No',
  unknown: 'Not recorded',
};

/** One row per number, in the order of NUMBER_EXPORT_HEAD.
 *
 * Every cell goes through `csvSafeCell`, the guard the fax history file has.
 * A label is typed by a customer, an owner's name by whoever added the person,
 * and a town comes from the carrier; any of them may begin with `=`, `+`, `-`
 * or `@`, which a spreadsheet runs as a formula - and this file is made to be
 * sent to somebody else. The number itself is a `+` and digits, which cannot
 * call anything, so the guard writes it as it is - as the fax history does. */
export const numberExportRow = (
  did: any,
  mainNumber?: Partial<MainNumberSettings> | null,
): CsvCell[] => {
  const owner = ownerOf(did);
  const cells: CsvCell[] = [
    did?.did_number ?? '',
    labelOf(did),
    numberTypeOf(did),
    stateOf(did),
    owner.name,
    owner.kind,
    routesTo(did),
    catchesUnanswered(did),
    TEXTING_WORDS[smsCapability(did)] ?? 'Not recorded',
    isMainNumber(mainNumber, did) ? 'Yes' : '',
    did?.Site?.name ?? did?.site_data?.name ?? '',
    did?.did_country ?? '',
    did?.did_state ?? '',
    did?.did_city ?? '',
    exportDate(did?.buy_date),
    exportDate(did?.renewal_date),
    did?.monthly_cost ?? '',
  ];
  return cells.map(csvSafeCell);
};

export const numberExportRows = (
  dids: any[],
  mainNumber?: Partial<MainNumberSettings> | null,
): CsvCell[][] =>
  (Array.isArray(dids) ? dids : []).map((did) => numberExportRow(did, mainNumber));

/** `numbers-2026-09-15.csv` — dated, because an undated inventory is unusable. */
export const numberExportFileName = (today: Date = new Date()): string =>
  `numbers-${today.toISOString().slice(0, 10)}.csv`;
