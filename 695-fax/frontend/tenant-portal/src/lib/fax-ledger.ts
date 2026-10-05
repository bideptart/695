/* A company's fax history: the request, the reading of the answer, the words
 * on the screen, and the file.
 *
 * docs/FAX-ROUND-3.md, section C. `POST /api/fax/ledger` answers with one row
 * per fax - when, which line, whose, which way, to or from whom, how it ended,
 * its pages and what it cost. Somebody who may buy numbers is sent the whole
 * company's; anybody else is sent their own lines. It is metadata only: there
 * is no file name, no document address and no preview in it, and nothing here
 * asks for one.
 *
 * NO FIGURE IS WORKED OUT HERE. Pages, rate and cost are printed as the server
 * sent them. A figure it did not send is `null` and is said in words - it is
 * never shown as 0, which on a bill reads as "nothing was charged".
 *
 * The file is built in the browser from the rows the server sent. A cell that
 * begins with `=`, `+`, `-` or `@` is something a spreadsheet will try to run,
 * so every such cell is written as text (`csvSafeCell` in lib/csv-download.ts)
 * - except one that is only a phone number or only a signed figure, which
 * cannot call anything and is written as it is.
 *
 * No React and no I/O (tests/fax-ledger-test.cjs).
 */

import { faxAnswerOf } from './fax-licence';
import { CSV_BOM, csvFileName, csvSafeCell, csvValue, type CsvCell } from './csv-download';

/* ---- the request ----------------------------------------------------------- */

export type LedgerDirection = 'all' | 'outbound' | 'inbound';
export type LedgerStatus = 'all' | 'delivered' | 'received' | 'failed' | 'pending';

export const LEDGER_DIRECTIONS: { value: LedgerDirection; label: string }[] = [
  { value: 'all', label: 'Sent and received' },
  { value: 'outbound', label: 'Sent' },
  { value: 'inbound', label: 'Received' },
];

/* The same four the conversation filter knows (docs/FAX-V2-CONTRACT.md,
   section 4). `pending` is every status that is not final. */
export const LEDGER_STATUSES: { value: LedgerStatus; label: string }[] = [
  { value: 'all', label: 'Any status' },
  { value: 'delivered', label: 'Delivered' },
  { value: 'received', label: 'Received' },
  { value: 'failed', label: 'Failed' },
  { value: 'pending', label: 'In progress' },
];

export interface LedgerFilters {
  /** `YYYY-MM-DD`, UTC, inclusive. */
  from: string;
  to: string;
  /** A fax line's number, or '' for every line the person may see. */
  line: string;
  direction: LedgerDirection;
  status: LedgerStatus;
}

/* How many rows a page of the table holds, and how many are asked for at a
   time when the whole range is fetched for the file. Neither is a limit on
   anybody's account: the second is the most the endpoint answers with. */
export const LEDGER_PAGE_SIZE = 25;
export const LEDGER_EXPORT_PAGE_SIZE = 200;

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const isDay = (value: unknown): value is string => {
  if (typeof value !== 'string' || !DAY.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

const pad = (value: number) => String(value).padStart(2, '0');

/** The first and last day of the month `now` falls in, in UTC - the server's own default. */
export const currentMonthRange = (now: Date = new Date()): { from: string; to: string } => {
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth();
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return { from: `${year}-${pad(month + 1)}-01`, to: `${year}-${pad(month + 1)}-${pad(last)}` };
};

export const defaultLedgerFilters = (now: Date = new Date()): LedgerFilters => ({
  ...currentMonthRange(now),
  line: '',
  direction: 'all',
  status: 'all',
});

/** Why this range cannot be asked for, or null when it can. */
export const ledgerRangeProblem = (filters: Pick<LedgerFilters, 'from' | 'to'>): string | null => {
  if (!isDay(filters.from) || !isDay(filters.to)) return 'Choose a first and a last day.';
  if (filters.from > filters.to) return 'The first day is after the last day.';
  return null;
};

/**
 * The body of `POST /api/fax/ledger`.
 *
 * A filter left on "all" is left out, which is how the server is told "every
 * one". The page size is this screen's own and is always sent, so the table
 * and the server agree on what a page is.
 */
export const ledgerBody = (filters: LedgerFilters, page = 1, limit: number = LEDGER_PAGE_SIZE) => ({
  from: filters.from,
  to: filters.to,
  ...(filters.line ? { line: filters.line } : {}),
  ...(filters.direction !== 'all' ? { direction: filters.direction } : {}),
  ...(filters.status !== 'all' ? { status: filters.status } : {}),
  page: Math.max(1, Math.floor(page) || 1),
  limit,
});

/* ---- the answer ------------------------------------------------------------- */

export interface LedgerRow {
  faxId: string;
  createdAt: string | null;
  finishedAt: string | null;
  didNumber: string;
  userUuid: string | null;
  userName: string | null;
  direction: string;
  remoteNumber: string;
  status: string;
  failureReason: string | null;
  /* Counts and money, each null when the server sent none. */
  pages: number | null;
  settledPages: number | null;
  allowancePages: number | null;
  chargedPages: number | null;
  rate: number | null;
  cost: number | null;
  /* The server's own value: a yes/no, or an amount given back. */
  refunded: boolean | number | null;
}

export interface Ledger {
  from: string | null;
  to: string | null;
  total: number | null;
  page: number;
  limit: number | null;
  /* Whose history the server sent, when it says: the whole company's or the
     person's own lines. The contract does not have this field; it is read if
     it is there, and otherwise the page goes by the person's own permission. */
  scope: 'company' | 'own' | null;
  rows: LedgerRow[];
}

const text = (value: unknown): string | null => {
  const trimmed = String(value ?? '').trim();
  return trimmed ? trimmed : null;
};

/* A figure the server sent, or null. '' and undefined are "not sent"; so is
   anything that is not a number. A real 0 stays 0. */
const figure = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const refundedOf = (value: unknown): boolean | number | null => {
  if (value === true || value === false) return value;
  return figure(value);
};

const scopeOf = (value: unknown): 'company' | 'own' | null => {
  const said = String(value ?? '').trim().toLowerCase();
  if (said === 'company' || said === 'all') return 'company';
  if (said === 'own' || said === 'self' || said === 'mine') return 'own';
  return null;
};

/** The ledger answer, or null when there is none to read. */
export const readLedger = (response: unknown): Ledger | null => {
  const raw = faxAnswerOf(response, ['rows', 'total']);
  if (!raw || !Array.isArray(raw.rows)) return null;

  return {
    from: text(raw.from),
    to: text(raw.to),
    total: figure(raw.total),
    page: Math.max(1, Math.floor(figure(raw.page) ?? 1)),
    limit: figure(raw.limit),
    scope: scopeOf(raw.scope),
    rows: (raw.rows as any[]).map((row) => ({
      faxId: String(row?.fax_id ?? '').trim(),
      createdAt: text(row?.created_at),
      finishedAt: text(row?.finished_at),
      didNumber: String(row?.did_number ?? '').trim(),
      userUuid: text(row?.user_uuid),
      userName: text(row?.user_name),
      direction: String(row?.direction ?? '').trim().toLowerCase(),
      remoteNumber: String(row?.remote_number ?? '').trim(),
      status: String(row?.status ?? '').trim().toLowerCase(),
      failureReason: text(row?.failure_reason),
      pages: figure(row?.pages),
      settledPages: figure(row?.settled_pages),
      allowancePages: figure(row?.allowance_pages),
      chargedPages: figure(row?.charged_pages),
      rate: figure(row?.rate),
      cost: figure(row?.cost),
      refunded: refundedOf(row?.refunded),
    })),
  };
};

/** How many pages the table has, from the server's total. Null: it sent none. */
export const ledgerPageCount = (ledger: Ledger | null | undefined, pageSize: number = LEDGER_PAGE_SIZE): number | null => {
  if (!ledger || ledger.total === null) return null;
  return Math.max(1, Math.ceil(ledger.total / pageSize));
};

/* ---- the words --------------------------------------------------------------- */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/* "2 Oct 2026, 14:05" in UTC. The range is asked for in UTC days and a line's
   pages are counted by UTC month, so the times are printed in the same clock:
   in local time a fax sent late on the last evening of September would sit in
   October's list with a September date on it. */
export const ledgerTime = (value: string | null): string | null => {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return `${parsed.getUTCDate()} ${MONTHS[parsed.getUTCMonth()]} ${parsed.getUTCFullYear()}, ${pad(parsed.getUTCHours())}:${pad(parsed.getUTCMinutes())}`;
};

/** "1 Oct 2026" for a `YYYY-MM-DD`. */
export const ledgerDay = (value: string | null): string | null => {
  if (!isDay(value)) return null;
  const [year, month, day] = value.split('-').map(Number);
  return `${day} ${MONTHS[month - 1]} ${year}`;
};

/* Money as the server sent it: its own digits, never rounded here. Whole
   dollars and tenths are given their cents so "$1" and "$0.5" read as money;
   anything finer is printed in full, because a page costs well under a cent
   and rounding it would print a charge that was not the charge. */
export const ledgerMoney = (value: number | null): string | null => {
  if (value === null || !Number.isFinite(value)) return null;
  const negative = value < 0;
  const magnitude = Math.abs(value);
  let digits = String(magnitude);
  /* Very small numbers come out of String() as 5e-7. */
  if (/e/i.test(digits)) digits = magnitude.toFixed(10).replace(/0+$/, '').replace(/\.$/, '');
  const decimals = digits.includes('.') ? digits.split('.')[1].length : 0;
  if (decimals < 2) digits = magnitude.toFixed(2);
  return `${negative ? '-' : ''}$${digits}`;
};

const DIRECTION_WORDS: Record<string, string> = { outbound: 'Sent', inbound: 'Received' };
const STATUS_WORDS: Record<string, string> = {
  delivered: 'Delivered',
  received: 'Received',
  failed: 'Failed',
  queued: 'In progress',
  processing: 'In progress',
  sending: 'In progress',
  receiving: 'In progress',
  pending: 'In progress',
};

const sentenceCase = (value: string) => (value ? value.charAt(0).toUpperCase() + value.slice(1) : value);

/* What a cell says when the server sent nothing for it. Each is words: "not
   recorded" is a different statement from 0, and a reader of a bill needs to
   be able to tell them apart. */
export const NOT_SENT = {
  time: 'Not recorded',
  finished: 'Not finished',
  person: 'Nobody',
  pages: 'Not reported',
  settled: 'Not settled',
  allowance: 'Not recorded',
  charged: 'Not recorded',
  rate: 'Not set',
  cost: 'Not set',
  refunded: 'Not recorded',
  number: 'Not recorded',
} as const;

export type LedgerTone = 'ok' | 'bad' | 'wait' | 'plain';

export interface LedgerView {
  key: string;
  created: string;
  finished: string;
  line: string;
  person: string;
  direction: string;
  /** "To" for a fax sent, "From" for one received. */
  remoteLabel: string;
  remote: string;
  status: string;
  tone: LedgerTone;
  /** Why it failed, when the server said. */
  failure: string | null;
  pages: string;
  settledPages: string;
  allowancePages: string;
  chargedPages: string;
  rate: string;
  cost: string;
  refunded: string;
}

const countWords = (value: number | null, missing: string): string =>
  value === null ? missing : value.toLocaleString('en-US');

const refundedWords = (value: boolean | number | null): string => {
  if (value === null) return NOT_SENT.refunded;
  if (value === true) return 'Yes';
  if (value === false) return 'No';
  return ledgerMoney(value) ?? NOT_SENT.refunded;
};

/** One row of the table, in words. */
export const ledgerView = (row: LedgerRow, index = 0): LedgerView => {
  const status = STATUS_WORDS[row.status] ?? (row.status ? sentenceCase(row.status) : 'Not recorded');
  const tone: LedgerTone =
    row.status === 'failed'
      ? 'bad'
      : row.status === 'delivered' || row.status === 'received'
        ? 'ok'
        : STATUS_WORDS[row.status]
          ? 'wait'
          : 'plain';

  return {
    key: row.faxId || `row-${index}`,
    created: ledgerTime(row.createdAt) ?? NOT_SENT.time,
    finished: ledgerTime(row.finishedAt) ?? NOT_SENT.finished,
    line: row.didNumber || NOT_SENT.number,
    person: row.userName ?? NOT_SENT.person,
    direction: DIRECTION_WORDS[row.direction] ?? (row.direction ? sentenceCase(row.direction) : 'Not recorded'),
    remoteLabel: row.direction === 'inbound' ? 'From' : 'To',
    remote: row.remoteNumber || NOT_SENT.number,
    status,
    tone,
    failure: row.failureReason,
    pages: countWords(row.pages, NOT_SENT.pages),
    settledPages: countWords(row.settledPages, NOT_SENT.settled),
    allowancePages: countWords(row.allowancePages, NOT_SENT.allowance),
    chargedPages: countWords(row.chargedPages, NOT_SENT.charged),
    rate: ledgerMoney(row.rate) ?? NOT_SENT.rate,
    cost: ledgerMoney(row.cost) ?? NOT_SENT.cost,
    refunded: refundedWords(row.refunded),
  };
};

/** "Faxes 26 to 50 of 61", or what can be said without a total. */
export const ledgerCountText = (ledger: Ledger | null | undefined, pageSize: number = LEDGER_PAGE_SIZE): string => {
  if (!ledger) return '';
  const shown = ledger.rows.length;
  if (ledger.total === null) return `${shown.toLocaleString('en-US')} ${shown === 1 ? 'fax' : 'faxes'} on this page`;
  if (ledger.total === 0 || shown === 0) return 'No faxes';
  const first = (ledger.page - 1) * pageSize + 1;
  const last = first + shown - 1;
  return `${ledger.total === 1 ? 'Fax' : 'Faxes'} ${first.toLocaleString('en-US')} to ${last.toLocaleString('en-US')} of ${ledger.total.toLocaleString('en-US')}`;
};

/* Whose history this is. The server decides: somebody who may buy numbers is
   sent the whole company's, anybody else their own lines - the same rule as
   the usage above it. The page says which, so that a short list is not read
   as "the company sent nothing". */
export const seesWholeLedger = (ledger: Ledger | null | undefined, mayBuyNumbers: boolean): boolean =>
  ledger?.scope ? ledger.scope === 'company' : mayBuyNumbers;

export const ledgerScopeText = (seesWholeCompany: boolean): string =>
  seesWholeCompany
    ? 'Every fax line on this account.'
    : 'Your own fax lines only. Somebody who may buy numbers for the company sees every line.';

/* ---- the file ---------------------------------------------------------------- */

export const LEDGER_CSV_HEAD: string[] = [
  'fax_id',
  'created_at',
  'finished_at',
  'did_number',
  'user_name',
  'user_uuid',
  'direction',
  'remote_number',
  'status',
  'failure_reason',
  'pages',
  'settled_pages',
  'allowance_pages',
  'charged_pages',
  'rate',
  'cost',
  'refunded',
];

/* One row of the file: the server's own values under the server's own names,
   so the file can be checked against the API. A figure that was not sent is an
   empty cell - in a spreadsheet an empty cell is what "nothing here" looks
   like, and a word in a number column would stop the column adding up. */
const ledgerCsvRow = (row: LedgerRow): CsvCell[] => [
  row.faxId,
  row.createdAt,
  row.finishedAt,
  row.didNumber,
  row.userName,
  row.userUuid,
  row.direction,
  row.remoteNumber,
  row.status,
  row.failureReason,
  row.pages,
  row.settledPages,
  row.allowancePages,
  row.chargedPages,
  row.rate,
  row.cost,
  row.refunded === true ? 'yes' : row.refunded === false ? 'no' : row.refunded,
];

/** The file's text: a byte-order mark, the head, a line per fax. */
export const ledgerCsv = (rows: LedgerRow[]): string =>
  CSV_BOM +
  [LEDGER_CSV_HEAD, ...rows.map(ledgerCsvRow)]
    .map((cells) => cells.map((cell) => csvValue(csvSafeCell(cell))).join(','))
    .join('\r\n') +
  '\r\n';

export const ledgerCsvFileName = (filters: Pick<LedgerFilters, 'from' | 'to'>): string =>
  csvFileName(`fax-history_${filters.from}_${filters.to}`);

/* ---- every page of the range, for the file -------------------------------------- */

/* The most pages of 200 the file will ask for. It is there so a server that
   answers with the wrong total cannot keep a browser asking for ever; the file
   says when it stopped short. */
export const LEDGER_EXPORT_MAX_PAGES = 250;

export interface LedgerExport {
  rows: LedgerRow[];
  /** True when the range holds more than was fetched. */
  truncated: boolean;
}

/**
 * Every row of the chosen range and filters, a page of 200 at a time.
 *
 * `fetchPage` asks the server; it is handed in so this can be proved without
 * one. Stops when a page comes back short or empty, when the server's total
 * has been reached, or at the page limit above. A row seen twice - a fax that
 * arrived between two pages moves every later row down by one - is kept once.
 */
export const collectLedger = async (
  filters: LedgerFilters,
  fetchPage: (body: ReturnType<typeof ledgerBody>) => Promise<unknown>,
  maxPages: number = LEDGER_EXPORT_MAX_PAGES,
): Promise<LedgerExport> => {
  const rows: LedgerRow[] = [];
  const seen = new Set<string>();
  let fetched = 0;

  for (let page = 1; page <= maxPages; page += 1) {
    const ledger = readLedger(await fetchPage(ledgerBody(filters, page, LEDGER_EXPORT_PAGE_SIZE)));
    if (!ledger) throw new Error('The fax history could not be read.');

    for (const row of ledger.rows) {
      if (row.faxId && seen.has(row.faxId)) continue;
      if (row.faxId) seen.add(row.faxId);
      rows.push(row);
    }
    fetched += ledger.rows.length;

    const done =
      ledger.rows.length < LEDGER_EXPORT_PAGE_SIZE || (ledger.total !== null && fetched >= ledger.total);
    if (done) return { rows, truncated: false };
  }

  return { rows, truncated: true };
};
