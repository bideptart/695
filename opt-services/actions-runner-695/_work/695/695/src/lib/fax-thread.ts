/* The words and request bodies of a fax conversation, kept apart from the
   screen that shows them (src/pages/inbox/fax-content.tsx) so each rule can be
   tested without a browser (tests/fax-thread-test.cjs).

   Everything here follows docs/FAX-V2-CONTRACT.md: section 2 for what a fax
   ended up costing, 3 for unread counts, 4 for filters, 5 for "Send again".
   Field names are the contract's and are not to be renamed on this side. */

const digitsOf = (value: unknown) => String(value ?? '').replace(/\D/g, '');

/* A count the server sent, or null when it sent nothing usable. Null and 0 are
   different answers - "not told" and "none" - and are kept apart. */
const countOf = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : null;
};

const positive = (value: number | null): number | null => (value !== null && value > 0 ? value : null);

const pagesWord = (pages: number) => `${pages} page${pages === 1 ? '' : 's'}`;

const isFailed = (fax: any) => String(fax?.status ?? '').toLowerCase() === 'failed';
const isOutbound = (fax: any) => fax?.direction === 'outbound';

/* ---- filters (section 4) ------------------------------------------------- */

export type FaxFilter = 'all' | 'sent' | 'received' | 'failed';

export const FAX_FILTERS: { value: FaxFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'sent', label: 'Sent' },
  { value: 'received', label: 'Received' },
  { value: 'failed', label: 'Failed' },
];

/**
 * The body of `POST /api/fax/list` for one conversation.
 *
 * Reading page 1 of a conversation is what marks it read on the server. A
 * filtered view shows only part of it - somebody looking at "Failed" has not
 * seen the fax that just arrived - so every filtered request carries
 * `peek: true`, which reads without clearing the count.
 *
 * Always page 1: the conversation has no paging of its own yet, and when it
 * gets one a change of filter starts again from here.
 */
export const faxListBody = (faxMessageId: string, filter: FaxFilter = 'all') => {
  const filters: Record<string, string> = { faxMessageId };
  if (filter === 'sent') filters.direction = 'outbound';
  if (filter === 'received') filters.direction = 'inbound';
  if (filter === 'failed') filters.status = 'failed';

  return {
    search: '',
    page: 1,
    limit: 25,
    filters,
    ...(filter === 'all' ? {} : { peek: true }),
  };
};

export const emptyFaxFilterText = (filter: FaxFilter) => {
  if (filter === 'sent') return 'No sent faxes in this conversation.';
  if (filter === 'received') return 'No received faxes in this conversation.';
  if (filter === 'failed') return 'No failed faxes in this conversation.';
  return 'This fax conversation does not have any history yet.';
};

/* ---- what a fax ended up costing (section 2) ----------------------------- */

/**
 * The pages line of a fax.
 *
 * `pageCount` is what was asked for - the browser's count of the PDF, and what
 * was charged up front. `carrierPageCount` is what the carrier says went down
 * the line, and `settledPages` is what the bill was settled on. When what went
 * is not what was asked for, both numbers are shown: a bill for three pages
 * beside a five-page document is a question unless the screen answers it.
 *
 * A failed fax is described by its document alone. It was given back in full,
 * and "2 pages sent of 5" above "Failed" reads as if part of it arrived.
 */
export const faxPagesText = (fax: any): string => {
  const asked = positive(countOf(fax?.pageCount));
  const settled = positive(countOf(fax?.settledPages));
  const sent = positive(countOf(fax?.carrierPageCount)) ?? settled;

  if (isOutbound(fax) && !isFailed(fax) && asked !== null && sent !== null && sent !== asked) {
    return sent < asked
      ? `${pagesWord(sent)} sent of ${asked}`
      : `${pagesWord(sent)} sent, ${asked} expected`;
  }

  const pages = (isFailed(fax) ? null : settled) ?? asked ?? sent;
  return pages !== null ? pagesWord(pages) : 'PDF document';
};

/**
 * What the fax cost, as the bubble prints it, or null to print nothing.
 *
 * `settledCost` is what the customer ended up paying once the carrier's count
 * was in, so it wins over `faxCost`, which is only what was taken at the
 * moment of sending. A sent fax settled at nothing was refunded, and says so
 * in words - "$0" beside "Failed" leaves the reader to work out why.
 */
export const faxCostText = (fax: any): string | null => {
  const raw = fax?.settledCost;
  const settled = raw === null || raw === undefined || raw === '' ? NaN : Number(raw);
  if (Number.isFinite(settled) && settled >= 0) {
    /* The server rounds to four places; this only drops trailing zeros. */
    if (settled > 0) return `$${Number(settled.toFixed(4))}`;
    return isOutbound(fax) ? 'Not charged' : null;
  }
  if (fax?.faxCost === null || fax?.faxCost === undefined) return null;
  return `$${fax.faxCost}`;
};

/* ---- how a fax stands, in words --------------------------------------------- */

/* The statuses the fax service gives a fax that is not finished: still on its
   way out, or still arriving. The filter calls all of these "pending"
   (section 4). */
const IN_FLIGHT = ['queued', 'processing', 'sending', 'receiving', 'pending'];

const statusOf = (value: unknown): string => String(value ?? '').trim().toLowerCase();

/**
 * True while a fax is still on its way. Only the statuses above count: one
 * this page has not met is not taken to be "under way", or a conversation
 * holding it would be asked for every five seconds for as long as it was open.
 */
export const faxIsInFlight = (fax: any): boolean => IN_FLIGHT.includes(statusOf(fax?.status));

/** Is any fax in this list still on its way? Then the list is worth asking for again. */
export const anyFaxInFlight = (faxes: unknown): boolean =>
  Array.isArray(faxes) && faxes.some((fax) => faxIsInFlight(fax));

/**
 * A fax's status as a word for a person: on its bubble, and as the preview on
 * its conversation's row. The row used to print the stored status as it came -
 * the bare lowercase word "failed" - and the bubble a capitalised copy of it.
 *
 * `direction` decides how a fax that is still under way is described; a
 * status this page has not met is printed as words rather than hidden.
 */
export const faxStatusWord = (status: unknown, direction?: unknown): string => {
  const known = statusOf(status);
  if (known === 'delivered') return 'Delivered';
  if (known === 'received') return 'Received';
  if (known === 'failed') return 'Failed';
  if (known === 'receiving') return 'Receiving\u2026';
  if (!known || IN_FLIGHT.includes(known)) return direction === 'inbound' ? 'Receiving\u2026' : 'Sending\u2026';
  const words = known.replace(/[._-]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
};

/* ---- why a fax failed -------------------------------------------------------- */

/* What happened, and what to do about it, for each reason the carrier gives.
   `advice` starts a sentence of its own; when the fax's own figures say that
   nothing was charged it is joined on after that ("Nothing was charged - try
   Send again."). `retry` is whether sending it again is worth doing as it
   stands. */
interface FailureWords {
  what: string;
  advice: string;
  retry: boolean;
}

const TRY_AGAIN = 'Try Send again.';
const FAILURES: { codes: string[]; words: FailureWords }[] = [
  {
    codes: ['fax_signaling_error'],
    words: { what: 'The other fax machine answered, but the two could not complete the connection. This is usually temporary.', advice: TRY_AGAIN, retry: true },
  },
  {
    codes: ['fax_initial_communication_timeout', 'receiver_incompatible_destination'],
    words: { what: 'The number answered, but it is not a fax machine.', advice: 'Check the number: Send again will not help unless a fax machine answers it.', retry: false },
  },
  { codes: ['user_busy'], words: { what: 'The other fax line was busy.', advice: 'Try Send again in a few minutes.', retry: true } },
  {
    codes: ['receiver_no_answer', 'receiver_no_response'],
    words: { what: 'Nobody answered at the other end.', advice: 'Check that their fax machine is switched on, then try Send again.', retry: true },
  },
  {
    codes: ['receiver_call_dropped', 'sender_call_dropped', 'receiver_communication_error'],
    words: { what: 'The call was cut off before the fax had gone through.', advice: TRY_AGAIN, retry: true },
  },
  {
    codes: ['receiver_decline'],
    words: { what: 'The other end refused the call.', advice: 'Check the number with the person you are faxing, then try Send again.', retry: true },
  },
  {
    codes: ['receiver_unallocated_number', 'destination_invalid', 'receiver_invalid_number_format'],
    words: { what: 'This number does not exist.', advice: 'Check it: Send again will not help.', retry: false },
  },
  {
    codes: ['destination_not_in_countries_whitelist', 'destination_not_in_service_plan'],
    words: { what: 'Faxes to this destination are not allowed on this account.', advice: 'Contact your administrator.', retry: false },
  },
  {
    codes: ['connection_channel_limit_exceeded', 'user_channel_limit_exceeded', 'outbound_profile_channel_limit_exceeded'],
    words: { what: 'Too many faxes were going out at once.', advice: 'Try Send again in a minute.', retry: true },
  },
  {
    codes: ['service_unavailable', 'destination_unreachable'],
    words: { what: 'The other end could not be reached just now.', advice: 'Try Send again in a few minutes.', retry: true },
  },
  {
    codes: ['account_disabled', 'no_outbound_profile', 'outbound_profile_daily_spend_limit_exceeded'],
    words: { what: 'This fax could not be sent because of a problem on our side.', advice: 'Contact support and quote the code below.', retry: false },
  },
];

const UNKNOWN_FAILURE: FailureWords = {
  what: 'The fax could not be sent.',
  advice: 'Try Send again; if it keeps failing, contact support and quote the code below.',
  retry: true,
};
const NO_REASON_FAILURE: FailureWords = {
  what: 'The fax could not be sent, and the carrier gave no reason.',
  advice: 'Try Send again; if it keeps failing, contact support.',
  retry: true,
};

/* A code as the carrier writes it: lower case, words joined by underscores. */
const codeOf = (value: unknown): string => String(value ?? '').trim().toLowerCase().replace(/[\s.-]+/g, '_');

/**
 * Did this fax end up costing nothing, by its own figures? Only a settled
 * cost of exactly 0 on a fax we sent says so - the same test that makes the
 * bubble print "Not charged". With no settled figure nothing is claimed.
 */
export const faxWasNotCharged = (fax: any): boolean => {
  const raw = fax?.settledCost;
  if (raw === null || raw === undefined || raw === '') return false;
  return isOutbound(fax) && Number(raw) === 0;
};

export interface FaxFailure {
  /** What happened and what to do, as one plain sentence or two. */
  sentence: string;
  /** Whether sending the same fax again is worth doing. */
  retry: boolean;
  /** The carrier's own code(s), for the small print: support needs them. Null when it gave none. */
  smallPrint: string | null;
}

/**
 * Why a fax failed, for the person who sent it.
 *
 * The bubble used to print "Reason: Fax Signaling Error" - the carrier's code
 * with its underscores taken out - which says nothing about what happened or
 * what to do. This turns the code into a sentence that does, and keeps the
 * code itself for the small print, where whoever is asked for help can read
 * it. `failureDetail`, the carrier's internal reason, goes in the small print
 * too when the server sends one, and nowhere else.
 *
 * "Nothing was charged" is said only when the fax's own figures say so.
 *
 * Null for a fax that did not fail. A fax we did not send that failed to
 * arrive is not ours to send again, and says so.
 */
export const faxFailure = (fax: any): FaxFailure | null => {
  if (!isFailed(fax)) return null;

  const code = codeOf(fax?.failureReason);
  const detail = String(fax?.failureDetail ?? '').trim();
  const smallPrint = code || detail ? `Carrier code: ${[code, detail].filter(Boolean).join(' \u00b7 ')}` : null;

  if (!isOutbound(fax)) {
    return {
      sentence: 'This fax did not arrive in full. Ask the sender to send it again.',
      retry: false,
      smallPrint,
    };
  }

  const words = !code ? NO_REASON_FAILURE : FAILURES.find((entry) => entry.codes.includes(code))?.words ?? UNKNOWN_FAILURE;
  const advice = faxWasNotCharged(fax)
    ? `Nothing was charged - ${words.advice.charAt(0).toLowerCase()}${words.advice.slice(1)}`
    : words.advice;

  return { sentence: `${words.what} ${advice}`, retry: words.retry, smallPrint };
};

/* ---- the document's name ------------------------------------------------------ */

/* The last part of an address, as a file name: no query, no folders. */
const nameFromAddress = (address: unknown): string => {
  const path = String(address ?? '').split(/[?#]/)[0];
  const last = path.slice(path.lastIndexOf('/') + 1);
  try {
    return decodeURIComponent(last).trim();
  } catch {
    return last.trim();
  }
};

/**
 * What a fax's document is called on its bubble.
 *
 * The server keeps a cleaned copy of the name the document had when it was
 * attached and sends it back as `fileName`; that is the name the person knows
 * it by. A fax recorded before that carries only the name it was stored under,
 * which is shown instead of nothing. It is a name and is printed as text.
 */
export const faxDocumentName = (fax: any): string =>
  String(fax?.fileName ?? '').trim() ||
  nameFromAddress(fax?.storedMediaUrl) ||
  nameFromAddress(fax?.mediaUrl) ||
  'Fax document.pdf';

/* ---- send again (section 5) ---------------------------------------------- */

const resendDocument = (fax: any) => String(fax?.storedMediaUrl || fax?.mediaUrl || '').trim();

/* Only a fax we sent, that failed, and whose document we still hold. The
   stored copy is preferred because it is ours; the original link is the
   fallback for a fax recorded before copies were kept. */
export const canSendFaxAgain = (fax: any): boolean =>
  isOutbound(fax) && isFailed(fax) && Boolean(fax?.from && fax?.to && resendDocument(fax));

const resendPages = (fax: any) => positive(countOf(fax?.pageCount)) ?? 1;

/** How many pages sending this fax again asks for. */
export const sendAgainPages = (fax: any): number => resendPages(fax);

/* Asked before anything is sent: this sends, and may charge, again.
 *
 * With nothing known about the line's page allowance the question is the
 * contract's: the pages will be charged. But a line may include pages each
 * month (docs/FAX-LICENCE-MODEL.md), and then "will be charged" can be untrue -
 * a fax wholly inside the allowance costs nothing. So when the screen knows
 * where the line stands it hands in the sentence that says so (`forecast`,
 * from lib/fax-billing.ts, the same one the composer shows), and the question
 * says that instead of promising a charge.
 */
export const sendAgainQuestion = (fax: any, forecast?: string | null) => {
  const pages = resendPages(fax);
  const said = String(forecast ?? '').trim();
  if (said) return `Send this fax to ${fax?.to} again? It has ${pagesWord(pages)}. ${said}`;
  return `Send this fax to ${fax?.to} again? ${pagesWord(pages)} will be charged.`;
};

/**
 * The body of `POST /api/fax/send` for sending a failed fax again: the fax's
 * own from, to, document, page count and file name, and a key of its own - it
 * is a new fax, and the old one's key would get the failed fax back.
 */
export const sendAgainBody = (fax: any, idempotencyKey: string) => ({
  from: String(fax?.from ?? ''),
  to: String(fax?.to ?? ''),
  mediaUrl: resendDocument(fax),
  pageCount: resendPages(fax),
  fileName: fax?.fileName || undefined,
  idempotency_key: idempotencyKey,
});

/* ---- unread (section 3) -------------------------------------------------- */

export const faxUnreadOf = (conversation: any): number =>
  countOf(conversation?.metaData?.unread) ?? 0;

/* `unreadTotal` is the sum over the whole fax line, which can be more than the
   rows on this page add up to. A server that does not send it yet is read as
   the sum of what it did send, so the tab never shows less than the rows do. */
export const faxUnreadTotalOf = (result: any, rows: any[] = []): number =>
  countOf(result?.unreadTotal) ?? rows.reduce((sum, row) => sum + faxUnreadOf(row), 0);

/** The unread counts as last seen, so the next answer can be compared to them. */
export interface FaxUnreadSeen {
  line: string;
  total: number;
  byConversation: Record<string, number>;
}

export const seeFaxUnread = (line: string, rows: any[], total: number): FaxUnreadSeen => ({
  line: digitsOf(line),
  total,
  byConversation: rows.reduce((seen: Record<string, number>, row) => {
    const id = String(row?.faxMessageId ?? '');
    if (id) seen[id] = faxUnreadOf(row);
    return seen;
  }, {}),
});

/**
 * Has a fax arrived since the counts were last seen - and from whom?
 *
 * Null when there is nothing to announce: the first answer after opening the
 * page (those faxes were already waiting), an answer for a different fax line
 * (its total is a different number, not a new fax), and a total that fell or
 * stayed put. `from` is the conversation whose count rose, the most recent one
 * when several did; empty when the rise is in a conversation this page of the
 * list does not hold. `conversation` is that conversation's id, which is what
 * its faxes are asked for by - so that the fax itself can be named.
 */
export const newFaxSince = (
  before: FaxUnreadSeen | null,
  after: FaxUnreadSeen,
  rows: any[],
): { from: string; conversation: string } | null => {
  if (!before || before.line !== after.line) return null;
  if (after.total <= before.total) return null;

  const risen = rows
    .filter((row) => {
      const id = String(row?.faxMessageId ?? '');
      return Boolean(id) && (after.byConversation[id] ?? 0) > (before.byConversation[id] ?? 0);
    })
    .sort(
      (first, second) =>
        new Date(second?.metaData?.timestamp || 0).getTime() -
        new Date(first?.metaData?.timestamp || 0).getTime(),
    );

  const newest = risen[0];
  if (!newest) return { from: '', conversation: '' };
  const from = digitsOf(newest?.from) === after.line ? newest?.to : newest?.from;
  return { from: String(from ?? ''), conversation: String(newest?.faxMessageId ?? '') };
};

export const newFaxText = (from: string) => (from ? `New fax from ${from}` : 'New fax received');
