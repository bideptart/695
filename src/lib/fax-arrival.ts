/* Knowing a fax has arrived, and saying so once.
 *
 * docs/FAX-ROUND-3.md, section B. Until now a new fax was found by asking the
 * conversation list again every 30 seconds while the Fax tab was showing. The
 * server now also tells the person the line belongs to the moment the fax is
 * received, over the socket, and the page refreshes at once.
 *
 * That makes up to three routes by which one fax can reach this page, and
 * "New fax from <number>" must be said for it once:
 *
 *   push     the socket event `fax_received`:
 *            { type, did_number, from, fax_id, pages } - `from` and `pages`
 *            may be null;
 *   refresh  the conversation list, whose unread count went up - the 30-second
 *            refresh that was there before, and the one a push sets off. The
 *            list does not say which fax it was, so the conversation's newest
 *            received fax is asked for and its id is used;
 *   bell     the same notification read back from the notification list -
 *            consulted only for an event that arrived with nothing in it.
 *
 * WHAT MAKES ONE FAX ONE ANNOUNCEMENT IS ITS ID. The push carries `fax_id`,
 * and the refresh finds the same id on the fax itself, so whichever sees the
 * fax first speaks and the other is recognised whenever it turns up. Where a
 * route has no id to give - the conversation's faxes could not be read, or
 * the event was empty - the sender and a short window stand in for it.
 *
 * The rule is `createFaxAnnouncer` below. Nothing in this file touches the
 * socket, the query cache or the screen (tests/fax-arrival-test.cjs).
 */

import { newFaxText } from './fax-thread';

/** The socket event, which is the notification's own `type`. */
export const FAX_RECEIVED_EVENT = 'fax_received';

const digitsOf = (value: unknown): string => String(value ?? '').replace(/\D/g, '');
const words = (value: unknown): string => String(value ?? '').trim();

/* A sender as it is printed in the announcement: the characters a phone
   number is written with, and no more of them than a number has. What arrives
   over the socket is the far end's number as the carrier reported it; whatever
   else might be in that field is not put on the screen. */
const SENDER_MAX = 24;
export const senderText = (value: unknown): string =>
  (/^[\d+()\-. ]+/.exec(words(value))?.[0] ?? '').trim().slice(0, SENDER_MAX);

const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/* ---- the socket event ----------------------------------------------------- */

export interface FaxPush {
  /** The fax's id, or '' when the event did not carry one. */
  faxId: string;
  /** The fax line it arrived on. */
  line: string;
  /** Who sent it. '' when the event did not say. */
  from: string;
  pages: number | null;
}

const FAX_FIELDS = ['fax_id', 'faxId', 'did_number', 'didNumber', 'from', 'pages'];

/**
 * What a `fax_received` event says.
 *
 * The contract's payload is `{ type: "fax_received", did_number, from, fax_id,
 * pages }`. The socket service that delivers it emits the notification's
 * `payload` field under the notification's type, so depending on how the
 * sender filled the notification in, the fields arrive at the top, one level
 * down, or not at all - and an event with nothing in it still means a fax
 * arrived. So: the first level that carries any of the fields is read, and an
 * empty event is answered with empty fields rather than with null.
 *
 * Null only for something that names a different type: that is another
 * notification, not a fax.
 */
export const readFaxPush = (payload: unknown): FaxPush | null => {
  const p = payload as any;
  const candidates = [p, p?.payload, p?.data, p?.details, p?.payload?.data];
  const found = candidates.find(
    (candidate) => isObject(candidate) && FAX_FIELDS.some((field) => field in candidate),
  ) as Record<string, unknown> | undefined;

  const type = words(found?.type ?? (isObject(p) ? p.type : ''));
  if (type && type !== FAX_RECEIVED_EVENT) return null;

  const pages = Number(found?.pages);
  return {
    faxId: words(found?.fax_id ?? found?.faxId),
    line: words(found?.did_number ?? found?.didNumber),
    from: words(found?.from),
    pages: found?.pages !== null && found?.pages !== undefined && found?.pages !== '' && Number.isFinite(pages) && pages >= 0
      ? Math.floor(pages)
      : null,
  };
};

/* ---- the notification list ------------------------------------------------ */

export interface FaxNotice {
  id: string;
  from: string;
  line: string;
  /** Milliseconds, or null when the row carries no readable time. */
  at: number | null;
}

/* The notification record keeps `from` for every type. A notification raised
   by the platform itself carries "INTERNAL" there, which is not a sender. */
const senderOf = (value: unknown): string => {
  const sender = words(value);
  return sender.toUpperCase() === 'INTERNAL' ? '' : sender;
};

/** The unread fax notifications in the bell's list, newest first. */
export const faxNoticesIn = (notifications: unknown): FaxNotice[] => {
  const rows = Array.isArray(notifications) ? (notifications as any[]) : [];
  return rows
    .filter((row) => row?.type === FAX_RECEIVED_EVENT && Boolean(row?.unread) && words(row?._id ?? row?.id))
    .map((row) => {
      const at = new Date(row?.time ?? row?.createdAt ?? '').getTime();
      return {
        id: words(row?._id ?? row?.id),
        from: senderOf(row?.from),
        line: words(row?.didNumber ?? row?.did_number),
        at: Number.isFinite(at) ? at : null,
      };
    })
    .sort((first, second) => (second.at ?? 0) - (first.at ?? 0));
};

/* How old a fax notification may be and still be the one an event with no
   sender was about. The event and its notification are written together, so
   this only has to cover two clocks that disagree a little. */
export const FAX_NOTICE_FRESH_MS = 2 * 60_000;

/**
 * The notification an event with no sender in it was about, or null.
 *
 * `known` is the ids of the fax notifications that were already in the list
 * before the event - none of those is the new one. When the list had never
 * been read (`known` is null) there is nothing to compare with, so only a
 * notification written in the last two minutes is taken: an older unread one
 * is a fax that arrived before, and announcing its sender would name the wrong
 * number.
 */
export const noticeForPush = (
  notices: FaxNotice[],
  known: ReadonlySet<string> | null,
  now: number,
): FaxNotice | null => {
  const fresh = (notice: FaxNotice) => notice.at !== null && Math.abs(now - notice.at) <= FAX_NOTICE_FRESH_MS;
  return notices.find((notice) => (known ? !known.has(notice.id) : fresh(notice))) ?? null;
};

/* ---- saying it once -------------------------------------------------------- */

/** The id of the newest fax among a conversation's received faxes, or ''. */
export const newestFaxIdOf = (rows: unknown): string => {
  const list = Array.isArray(rows) ? (rows as any[]) : [];
  let newest = '';
  let newestAt = -Infinity;
  for (const row of list) {
    if (row?.direction && row.direction !== 'inbound') continue;
    const id = words(row?.faxId ?? row?.fax_id);
    if (!id) continue;
    const at = new Date(row?.createdAt ?? row?.created_at ?? '').getTime();
    const when = Number.isFinite(at) ? at : -Infinity;
    if (!newest || when > newestAt) {
      newest = id;
      newestAt = when;
    }
  }
  return newest;
};

export type FaxArrivalSource = 'push' | 'bell' | 'refresh';

export interface FaxArrivalReport {
  source: FaxArrivalSource;
  /** Who the fax is from; '' when this route does not know. */
  from?: string | null;
  /** The fax's own id, when this route knows it. The same id from any route is the same fax. */
  faxId?: string | null;
  /** The notification's id, for a report read from the bell. */
  noticeId?: string | null;
}

/* For reports that carry no fax id: how long after one route announced a fax
   another route's report of a fax from the same sender is taken to be the same
   fax. A push sets off its own refresh within a second or two; a refresh that
   got there first is followed by its push within seconds. A minute covers both
   with room to spare. Where both reports carry an id the window is not
   consulted at all - the ids answer the question. */
export const FAX_SAME_ARRIVAL_MS = 60_000;

/* Ids are remembered so that a fax seen again - the same event delivered
   twice, the refresh after its push, the same notification read back on every
   refresh of the bell - is one fax. Bounded: the page can stay open for days. */
const REMEMBERED_IDS = 500;

export interface FaxAnnouncer {
  /** The sentence to show, or null when this fax has already been announced. */
  report: (report: FaxArrivalReport, now: number) => string | null;
}

/**
 * Decides whether a report of a new fax is news.
 *
 *   1. A fax id that has been reported before, by any route, is never news.
 *   2. Failing that, a report is the same fax as one announced in the last
 *      minute by ANOTHER route when the senders agree - unless both carry a
 *      fax id, in which case the ids have already said they differ. A report
 *      that does not know the sender agrees with any, and a fax announced
 *      without a sender is agreed with by any report.
 *   3. Everything else is a new fax, and is announced.
 *
 * A route is never silenced by its own earlier report without an id to say
 * so: two pushes from one sender are two faxes, and so are two rises in the
 * unread count.
 */
export const createFaxAnnouncer = (sameArrivalMs: number = FAX_SAME_ARRIVAL_MS): FaxAnnouncer => {
  const seenIds: string[] = [];
  const remember = (key: string) => {
    seenIds.push(key);
    if (seenIds.length > REMEMBERED_IDS) seenIds.shift();
  };
  let recent: { sender: string; at: number; sources: Set<FaxArrivalSource>; faxId: string }[] = [];

  return {
    report: (report, now) => {
      recent = recent.filter((entry) => now - entry.at < sameArrivalMs);

      const noticeId = words(report.noticeId);
      if (noticeId) {
        if (seenIds.includes(`notice:${noticeId}`)) return null;
        remember(`notice:${noticeId}`);
      }

      const faxId = words(report.faxId);
      if (faxId) {
        if (seenIds.includes(`fax:${faxId}`)) return null;
        remember(`fax:${faxId}`);
      }

      const sender = digitsOf(report.from);
      const seen = recent.find(
        (entry) =>
          !entry.sources.has(report.source) &&
          (entry.sender === sender || !entry.sender || !sender) &&
          !(entry.faxId && faxId),
      );
      if (seen) {
        seen.sources.add(report.source);
        /* What this route knows and the first did not is kept, so later
           reports are matched against it and not against "anybody". */
        if (!seen.sender) seen.sender = sender;
        if (!seen.faxId) seen.faxId = faxId;
        return null;
      }

      recent.push({ sender, at: now, sources: new Set([report.source]), faxId });
      return newFaxText(senderText(report.from));
    },
  };
};
