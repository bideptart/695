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
