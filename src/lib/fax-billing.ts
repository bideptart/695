/* A fax line's monthly page allowance: how much of it is used, what is said
 * about it on Billing, and what the composer says before a fax is sent.
 *
 * docs/FAX-LICENCE-MODEL.md, "The allowance": each line includes a number of
 * pages a month. It is per line and per calendar month, and it is not pooled -
 * one busy line must not use up the others'. Pages beyond it are charged per
 * page from the company's balance.
 *
 * NO FIGURE IS TYPED IN THIS FILE. How many pages are included, how many a
 * line has used, how many were charged and what they cost all come from
 * `POST /api/fax/usage`; the most pages in one fax comes from
 * `POST /api/fax/licence`. This file used to work a charge out itself, from an
 * overage rate and a metering axis it was handed. The server counts and
 * charges now and reports both, so that arithmetic is gone - a second copy of
 * a sum the bill is made from is a second answer waiting to disagree. What is
 * left is the reading of the answer, the warning line, and the words.
 *
 * The one constant, the warning line, is not a price, an allowance or a limit:
 * it is when this screen starts to speak.
 *
 * No React and no I/O (tests/fax-billing-test.cjs).
 */

import { faxAnswerOf } from './fax-licence';

/* Warned at four fifths, not at the moment pages start to cost money. A meter
   that only speaks once it has started charging is a bill, not a warning. */
export const ALLOWANCE_WARN_AT = 0.8;

const count = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : null;
};

const amount = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
};

/* 0 included pages is "no allowance", the same as none sent. */
const allowanceOf = (value: unknown): number | null => {
  const parsed = count(value);
  return parsed !== null && parsed > 0 ? parsed : null;
};

const digitsOf = (value: unknown): string => String(value ?? '').replace(/\D/g, '');

const number = (value: number): string => value.toLocaleString('en-US');
const pagesWord = (pages: number): string => `${number(pages)} ${pages === 1 ? 'page' : 'pages'}`;

/* What a fax cost. The server rounds to four places and a page costs well
   under a cent, so two places would print most of these as $0.00 or $0.01.
   At least two are shown, and up to four where they carry something. */
export const faxMoney = (value: unknown): string | null => {
  const parsed = amount(value);
  if (parsed === null) return null;
  const four = parsed.toFixed(4).replace(/0{1,2}$/, '');
  return `$${four}`;
};

/* ---- the allowance ------------------------------------------------------- */

export interface AllowanceState {
  used: number;
  included: number;
  remaining: number;
  /** 0-1, how much of the allowance is used. */
  fraction: number;
  /** True from four fifths, so somebody hears before the invoice does. */
  shouldWarn: boolean;
  /** True when nothing is left: further pages are charged. */
  exhausted: boolean;
}

/**
 * Where a line stands against its allowance, or null when it has none.
 *
 * `remaining` is the server's when it sends one - it is the count the charge
 * is decided on - and otherwise what `included - used` leaves.
 */
export const allowanceState = (
  used: unknown,
  includedPages: unknown,
  remainingFromServer?: unknown,
): AllowanceState | null => {
  const included = allowanceOf(includedPages);
  if (included === null) return null;

  const spent = Math.min(count(used) ?? 0, included);
  const remaining = Math.min(count(remainingFromServer) ?? Math.max(0, included - spent), included);
  const fraction = spent / included;

  return {
    used: spent,
    included,
    remaining,
    fraction,
    shouldWarn: fraction >= ALLOWANCE_WARN_AT || remaining === 0,
    exhausted: remaining === 0,
  };
};

/* ---- POST /api/fax/usage -------------------------------------------------- */

export interface FaxUsageLine {
  didNumber: string;
  userUuid: string | null;
  userName: string | null;
  /** Allowance pages standing this period. */
  used: number | null;
  remaining: number | null;
  /** Outbound faxes not failed, and their pages. */
  faxes: number | null;
  pages: number | null;
  /** Pages paid for beyond the allowance, and what they cost. */
  chargedPages: number | null;
  cost: number | null;
}

export interface FaxUsage {
  /** `YYYY-MM`, in UTC. */
  period: string | null;
  /** Per line, per month. Null: no allowance - every page is charged. */
  includedPages: number | null;
  lines: FaxUsageLine[];
}

const text = (value: unknown): string | null => {
  const trimmed = String(value ?? '').trim();
  return trimmed ? trimmed : null;
};

/** The usage answer, or null when there is none to read. */
export const readFaxUsage = (response: unknown): FaxUsage | null => {
  const raw = faxAnswerOf(response, ['lines', 'included_pages', 'period']);
  if (!raw) return null;
  const lines = Array.isArray(raw.lines) ? (raw.lines as any[]) : [];

  return {
    period: text(raw.period),
    includedPages: allowanceOf(raw.included_pages),
    lines: lines
      .filter((line) => digitsOf(line?.did_number))
      .map((line) => ({
        didNumber: String(line.did_number).trim(),
        userUuid: text(line.user_uuid),
        userName: text(line.user_name),
        used: count(line.used),
        remaining: count(line.remaining),
        faxes: count(line.faxes),
        pages: count(line.pages),
        chargedPages: count(line.charged_pages),
        cost: amount(line.cost),
      })),
  };
};

/** The line for one fax number, compared by its digits. */
export const usageLineFor = (usage: FaxUsage | null | undefined, didNumber: unknown): FaxUsageLine | null => {
  const wanted = digitsOf(didNumber);
  if (!usage || !wanted) return null;
  return usage.lines.find((line) => digitsOf(line.didNumber) === wanted) ?? null;
};

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** "2026-10" as "October 2026"; anything else as "this month". */
export const periodLabel = (period: unknown): string => {
  const match = /^(\d{4})-(\d{2})$/.exec(String(period ?? ''));
  const month = match ? MONTHS[Number(match[2]) - 1] : undefined;
  return match && month ? `${month} ${match[1]}` : 'this month';
};

/* ---- the Billing section -------------------------------------------------- */

export const NO_ALLOWANCE_TEXT = 'No allowance set — every page is charged per page.';

export type UsageTone = 'ok' | 'warn' | 'full' | 'none';

export interface FaxUsageRow {
  didNumber: string;
  /** Whose line it is, or "Nobody". */
  person: string;
  assigned: boolean;
  /** "850 of 1,000 included pages used", or the no-allowance sentence. */
  usedText: string;
  /** 0-100 for the bar; null when there is no allowance to be a share of. */
  barPercent: number | null;
  tone: UsageTone;
  /** Said from four fifths; null below it. */
  warning: string | null;
  /** "12 faxes · 340 pages sent", when the server counted them. */
  sentText: string | null;
  /** "40 pages beyond the allowance · $0.28", when any were charged. */
  beyondText: string | null;
}

const sentTextOf = (line: FaxUsageLine): string | null => {
  if (line.faxes === null && line.pages === null) return null;
  const parts: string[] = [];
  if (line.faxes !== null) parts.push(`${number(line.faxes)} ${line.faxes === 1 ? 'fax' : 'faxes'}`);
  if (line.pages !== null) parts.push(`${pagesWord(line.pages)} sent`);
  return parts.join(' · ');
};

const beyondTextOf = (line: FaxUsageLine, hasAllowance: boolean): string | null => {
  if (line.chargedPages === null || line.chargedPages === 0) return null;
  /* A cost the server did not send is said to be missing. It is not left off,
     which would read as "charged nothing". */
  const cost = faxMoney(line.cost) ?? 'cost not available yet';
  return hasAllowance
    ? `${pagesWord(line.chargedPages)} beyond the allowance · ${cost}`
    : `${pagesWord(line.chargedPages)} charged · ${cost}`;
};

/** One row per fax line, in the order the server sent them. */
export const faxUsageRows = (usage: FaxUsage | null | undefined): FaxUsageRow[] => {
  if (!usage) return [];

  return usage.lines.map((line) => {
    const state = allowanceState(line.used, usage.includedPages, line.remaining);
    const base = {
      didNumber: line.didNumber,
      person: line.userName ?? 'Nobody',
      assigned: Boolean(line.userName || line.userUuid),
      sentText: sentTextOf(line),
      beyondText: beyondTextOf(line, state !== null),
    };

    if (!state) {
      return { ...base, usedText: NO_ALLOWANCE_TEXT, barPercent: null, tone: 'none' as const, warning: null };
    }

    const warning = state.exhausted
      ? 'All included pages are used. Further pages this month are charged per page.'
      : state.shouldWarn
        ? `${pagesWord(state.remaining)} left this month before pages are charged.`
        : null;

    return {
      ...base,
      usedText: `${number(state.used)} of ${number(state.included)} included pages used`,
      barPercent: Math.min(100, Math.round(state.fraction * 100)),
      tone: state.exhausted ? ('full' as const) : state.shouldWarn ? ('warn' as const) : ('ok' as const),
      warning,
    };
  });
};

/* ---- the composer --------------------------------------------------------- */

export interface ComposerAllowance {
  /** What the chosen line has left this month. Null when it is not known. */
  lineText: string | null;
  /** Whether this fax is inside the allowance. Null until a document's pages are known. */
  faxText: string | null;
  /** Set when the document is over the most one fax may carry: it is not sent. */
  refusal: string | null;
}

/**
 * What the composer says about the allowance for the line and document chosen.
 *
 * `usage` is null while the answer is on its way or when it could not be had;
 * then nothing is claimed about the allowance. `pages` is null when there is
 * no document or its pages could not be counted. `maxPagesPerFax` is null when
 * the server set no limit; then none is applied here - the server has the last
 * word either way.
 *
 * `pages` is every page of the fax. With a cover page (`withCover`) that is
 * the document's pages and one more, and the cover is a page like any other:
 * it comes out of the allowance, and it counts towards the most one fax may
 * carry. Only the refusal changes its words, because the PDF alone may be
 * within the limit and it is the cover that takes it over.
 */
export const composerAllowance = ({
  usage,
  didNumber,
  pages,
  maxPagesPerFax,
  withCover = false,
}: {
  usage: FaxUsage | null | undefined;
  didNumber: unknown;
  pages: number | null | undefined;
  maxPagesPerFax: number | null | undefined;
  withCover?: boolean;
}): ComposerAllowance => {
  const sending = typeof pages === 'number' && pages > 0 ? Math.floor(pages) : null;
  const limit = typeof maxPagesPerFax === 'number' && maxPagesPerFax > 0 ? Math.floor(maxPagesPerFax) : null;

  const refusal =
    sending !== null && limit !== null && sending > limit
      ? withCover
        ? `With its cover page this fax has ${pagesWord(sending)}. One fax can carry at most ${pagesWord(limit)}, so this one cannot be sent. Send it without the cover page, or split it and send it in parts.`
        : `This PDF has ${pagesWord(sending)}. One fax can carry at most ${pagesWord(limit)}, so this one cannot be sent. Split it and send it in parts.`
      : null;

  const line = usageLineFor(usage, didNumber);
  if (!usage || !line) return { lineText: null, faxText: null, refusal };

  const state = allowanceState(line.used, usage.includedPages, line.remaining);

  if (!state) {
    return {
      lineText: 'No page allowance is set for this line — every page is charged per page.',
      faxText: sending !== null && !refusal ? `All ${pagesWord(sending)} of this fax are charged per page.` : null,
      refusal,
    };
  }

  const lineText = state.exhausted
    ? `No included pages left this month on this line (${number(state.included)} a month) — pages are charged per page.`
    : `${number(state.remaining)} of ${number(state.included)} included pages left this month on this line.`;

  let faxText: string | null = null;
  if (sending !== null && !refusal) {
    const beyond = Math.max(0, sending - state.remaining);
    if (beyond === 0) faxText = 'This fax is inside the allowance — nothing extra to pay.';
    else if (beyond === sending) faxText = `All ${pagesWord(sending)} of this fax are beyond the allowance, charged per page.`;
    else faxText = `${number(beyond)} of its ${pagesWord(sending)} ${beyond === 1 ? 'is' : 'are'} beyond the allowance, charged per page.`;
  }

  return { lineText, faxText, refusal };
};

/* ---- after a send ---------------------------------------------------------- */

export interface FaxSendAllowance {
  includedPagesUsed: number | null;
  chargedPages: number | null;
  allowanceRemaining: number | null;
}

/* What `fax_details` says the send did to the allowance. These three are the
   truth: the composer's sentence beforehand was a forecast from the last usage
   answer, and another fax may have gone in between. */
export const sendAllowanceOf = (response: unknown): FaxSendAllowance | null => {
  const details = (response as any)?.data?.data?.fax_details ?? (response as any)?.data?.fax_details;
  if (!details || typeof details !== 'object') return null;
  const read: FaxSendAllowance = {
    includedPagesUsed: count(details.included_pages_used),
    chargedPages: count(details.charged_pages),
    allowanceRemaining: count(details.allowance_remaining),
  };
  return read.includedPagesUsed === null && read.chargedPages === null && read.allowanceRemaining === null
    ? null
    : read;
};

/** What to say once a fax has gone, or null to say the usual sentence. */
export const faxSentAllowanceText = (sent: FaxSendAllowance | null | undefined): string | null => {
  if (!sent) return null;
  const used = sent.includedPagesUsed ?? 0;
  const charged = sent.chargedPages ?? 0;
  if (used === 0 && charged === 0) return null;

  const parts: string[] = [];
  if (used > 0 && charged > 0) {
    parts.push(`${pagesWord(used)} came from the allowance and ${pagesWord(charged)} ${charged === 1 ? 'was' : 'were'} charged per page.`);
  } else if (used > 0) {
    parts.push(`${pagesWord(used)} came from the allowance — nothing was charged.`);
  } else {
    parts.push(`${pagesWord(charged)} ${charged === 1 ? 'was' : 'were'} charged per page.`);
  }
  if (sent.allowanceRemaining !== null) {
    parts.push(
      sent.allowanceRemaining === 0
        ? 'No included pages are left on this line this month.'
        : `${pagesWord(sent.allowanceRemaining)} left on this line this month.`,
    );
  }
  return `Fax sent. ${parts.join(' ')}`;
};

/**
 * The usage answer as it stands after a send, without asking again.
 *
 * The line's `remaining` becomes what the server just said it is, and the
 * pages it took and charged are added on. The usage is asked for again as
 * well; this only means the next thing shown is already right.
 */
export const usageAfterSend = (
  usage: FaxUsage | null | undefined,
  didNumber: unknown,
  sent: FaxSendAllowance | null | undefined,
): FaxUsage | null => {
  if (!usage) return null;
  if (!sent) return usage;
  const wanted = digitsOf(didNumber);

  return {
    ...usage,
    lines: usage.lines.map((line) => {
      if (digitsOf(line.didNumber) !== wanted) return line;
      return {
        ...line,
        used: sent.includedPagesUsed !== null ? (line.used ?? 0) + sent.includedPagesUsed : line.used,
        remaining: sent.allowanceRemaining !== null ? sent.allowanceRemaining : line.remaining,
        chargedPages: sent.chargedPages !== null ? (line.chargedPages ?? 0) + sent.chargedPages : line.chargedPages,
      };
    }),
  };
};
