/* Numbers that have been paid for but have not arrived yet.
 *
 * NOTHING WRITES THESE ANY MORE (1 Oct 2026). The only purchase that ever
 * made one was the old fax purchase described below, and it is retired: a fax
 * line is now added with a fax licence, the number is ordered when the line
 * is added, and the dialog does not say "done" before the line exists
 * (docs/FAX-LICENCE-MODEL.md, pages/directory/add-fax-line-dialog.tsx). The
 * file stays so that whatever is sitting in a browser's storage under this key
 * is dealt with safely - read only for the person it was written for, removed
 * otherwise, and never acted on without a question (see "Whose note it is"
 * below) - and so that a purchase which needs a note again has a store that
 * knows whose it is.
 *
 * WHY THIS EXISTED. `POST /api/fax/buy-did-numbers` only AUTHORIZES a card. The
 * number is ordered afterwards by the Stripe webhook, and the `did_numbers` row
 * is created only when that succeeds. So between "payment authorized" and "the
 * number exists" there is a gap in which the server has no record the customer
 * can see, and the old checkout filled that gap with the word "successful".
 * A customer bought a fax number, was told it worked, and never got one.
 *
 * A toast is not an answer to that: it is gone on the next render and gone on
 * refresh, which is exactly when somebody goes looking for their number. The
 * inventory is where they look, so the pending purchase belongs in the
 * inventory - the way Stripe, Twilio and Dialpad all handle an asynchronous
 * resource: the row exists from the moment you pay, carrying a status, and the
 * status is what changes.
 *
 * This is the browser's half of that. It is per-browser and it says so - buy on
 * a laptop and a phone will not show the pending row - because the server does
 * not yet create a record at authorization time. When it does, these rows come
 * from the server instead and this file goes away. That is the right end state
 * and it is written up in backend-patches/fax-hardening.
 */

const STORAGE_KEY = 'mcm.pendingNumberPurchases.v1';

/* Long enough to cover a slow carrier order, short enough that nobody stares at
   a spinner all afternoon. The webhook normally lands in seconds. */
export const PROVISIONING_TIMEOUT_MS = 10 * 60 * 1000;

/* WHOSE NOTE IT IS, AND FOR HOW LONG (2 Oct 2026).
 *
 * A note used to be a number and a time, with nothing saying who wrote it, and
 * it never expired. The Numbers page read whatever was there and, for a fax
 * number carrying `assignTo`, called the server to hand the line to whoever
 * the note named - without asking. Local storage is not somewhere the server
 * vouches for: a note left by the previous person at a shared desk, by another
 * company's sign-in on the same browser, or written there by anything that can
 * write to this site's storage, silently moved who receives a line's faxes.
 *
 * So a note now says who it is for - the person and their company - and when
 * it stops counting, and three rules follow:
 *
 *   1. A note that is not for exactly the signed-in person, in exactly their
 *      company, is not read. It is deleted on sight, so it cannot wait for the
 *      person it names.
 *   2. A note lives for a day at most, counted from when the purchase started;
 *      a later `expiresAt` written into it does not lengthen that, and a start
 *      time in the future is not believed.
 *   3. Nothing is ever handed to anybody because a note says so. An arrived
 *      line whose note names somebody becomes an OFFER (`handOverOffers`),
 *      which carries the person's id and never the name in the note; the page
 *      looks the name up on the server's own list and asks, naming the number
 *      and the person, before it calls anything.
 *
 * Notes written before this carry no owner, so rule 1 removes them. Nothing
 * has written one since 1 Oct 2026, so every one of them is also past rule 2.
 */
export const PENDING_RECORD_TTL_MS = 24 * 60 * 60 * 1000;

/* A clock a little ahead of ours is a clock; a start time next week is not. */
const CLOCK_SKEW_MS = 5 * 60 * 1000;

export type PendingStatus = 'provisioning' | 'unconfirmed';

/** The person a note is for. Both halves are needed: a person's id alone would
    follow them into another company. */
export interface PendingOwner {
  userUuid: string;
  companyUuid: string;
}

export interface PendingPurchase {
  didNumber: string;
  startedAt: number;
  isFax?: boolean;
  /* Who this line was bought FOR, when it was bought from their row rather
     than from the numbers page.

     A fax number cannot be assigned at purchase: the purchase only authorizes a
     card, and the number does not exist until the webhook provisions it. So the
     intention is written down here and OFFERED when the number turns up. Kept
     on the pending record rather than in a variable so it survives the reload
     that happens while somebody waits - which is most of them.

     Only `uuid` is ever acted on. `name` is what the writer believed at the
     time and is not shown to anybody: the page asks the server who that is. */
  assignTo?: { uuid: string; name: string } | null;
  /** Who the note was written for. A note without one is not read. */
  owner?: PendingOwner | null;
  /** When it stops counting; never later than a day after `startedAt`. */
  expiresAt?: number;
}

export interface PendingPurchaseView extends PendingPurchase {
  status: PendingStatus;
  elapsedMs: number;
}

const digitsOf = (value: unknown): string => String(value ?? '').replace(/\D/g, '');
const clean = (value: unknown): string => String(value ?? '').trim();

/**
 * The owner a note is checked against, from the signed-in user as
 * `/api/user/info` describes them. Null until both ids are known - and while
 * it is null nothing is read and nothing is deleted, because "not loaded yet"
 * is not "somebody else".
 */
export const pendingOwnerOf = (user: unknown): PendingOwner | null => {
  const source = (user ?? {}) as Record<string, any>;
  const userUuid = clean(source.uuid) || clean(source.user_info?.uuid);
  const companyUuid = clean(source.company_uuid) || clean(source.company_info?.uuid);
  return userUuid && companyUuid ? { userUuid, companyUuid } : null;
};

/* Every read and write is guarded. Storage throws outright in some privacy
   modes, and a checkout that explodes because it could not write a progress
   note would be a worse bug than the one this fixes. */
/* What is under the key: the list, or `null` when what is there is not a list
   of notes at all - text that is not JSON, or JSON that is not an array. That
   is told apart from "nothing there" so that it can be removed rather than
   stepped over every time the page looks. */
const readStored = (): unknown[] | null => {
  let raw: string | null = null;
  try {
    raw = window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return [];
  }
  if (raw === null || raw === '') return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

const writeRaw = (rows: PendingPurchase[]): void => {
  try {
    if (rows.length) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(rows));
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* Nothing to do: the purchase still happened, we just cannot leave a note. */
  }
};

/* What a number in a note may look like: text, and nothing in it but what a
   phone number is written with. The number is printed on the page ("quote
   +1614… to support"), so a note may not smuggle a sentence in there, and a
   value that is not text at all - an object, an array - is not a number. */
const NUMBER_SHAPE = /^[+\d][\d\s().-]{2,31}$/;

/** Rules 1 and 2 above, for one stored value. */
export const isLivePendingFor = (record: unknown, owner: PendingOwner | null, now: number = Date.now()): boolean => {
  if (!owner || !record || typeof record !== 'object' || Array.isArray(record)) return false;
  const row = record as PendingPurchase;
  if (typeof row.didNumber !== 'string' || !NUMBER_SHAPE.test(row.didNumber.trim()) || !digitsOf(row.didNumber)) return false;
  if (clean(row.owner?.userUuid) !== owner.userUuid || clean(row.owner?.companyUuid) !== owner.companyUuid) return false;
  const startedAt = Number(row.startedAt);
  if (!Number.isFinite(startedAt) || startedAt <= 0 || startedAt > now + CLOCK_SKEW_MS) return false;
  const ceiling = startedAt + PENDING_RECORD_TTL_MS;
  const stated = Number(row.expiresAt);
  const expiresAt = Number.isFinite(stated) && stated > 0 ? Math.min(stated, ceiling) : ceiling;
  return now < expiresAt;
};

/* The signed-in person's live notes - and, as it reads, the removal of every
   other one. With no owner (nobody loaded yet) it reads nothing and removes
   nothing. */
const readRaw = (owner: PendingOwner | null, now: number = Date.now()): PendingPurchase[] => {
  if (!owner) return [];
  const stored = readStored();
  if (stored === null) {
    /* Not a list of notes: removed, not left for the next look. */
    writeRaw([]);
    return [];
  }
  const mine = stored.filter((record) => isLivePendingFor(record, owner, now)) as PendingPurchase[];
  if (mine.length !== stored.length) writeRaw(mine);
  return mine;
};

/* MERGES, deliberately. An earlier version replaced, and that cost the whole
   feature: the checkout writes a record for every fax purchase, and the dialog
   that knows WHO the line is for writes its own a moment earlier. Replacing
   meant the second write erased `assignTo` microseconds after the first set it,
   so the number always arrived unassigned - the exact bug buying-from-a-person
   exists to prevent.

   Merging makes the outcome independent of which write lands last, which is the
   property that was actually missing. A field the new record does not carry is
   kept from the old one; the earliest `startedAt` wins, because it is the one
   the customer has been waiting since.

   The owner is not optional and is not taken from the record: whoever is
   signed in when the note is written is who it is for. With nobody to write it
   for, nothing is written. */
export const rememberPendingPurchase = (
  purchase: PendingPurchase,
  owner: PendingOwner | null,
  now: number = Date.now(),
): void => {
  const wanted = digitsOf(purchase.didNumber);
  if (!wanted || !owner) return;
  /* What would not be read back is not written. */
  if (typeof purchase.didNumber !== 'string' || !NUMBER_SHAPE.test(purchase.didNumber.trim())) return;

  const rows = readRaw(owner, now);
  const existing = rows.find((p) => digitsOf(p.didNumber) === wanted);
  const startedAt = Math.min(Number(existing?.startedAt) || purchase.startedAt, purchase.startedAt);
  const merged: PendingPurchase = {
    ...existing,
    ...purchase,
    startedAt,
    assignTo: purchase.assignTo ?? existing?.assignTo ?? null,
    isFax: purchase.isFax ?? existing?.isFax,
    owner: { userUuid: owner.userUuid, companyUuid: owner.companyUuid },
    expiresAt: startedAt + PENDING_RECORD_TTL_MS,
  };

  writeRaw([...rows.filter((p) => digitsOf(p.didNumber) !== wanted), merged]);
};

/** The record for one number, so a caller can act on an intention it did not
    itself write - the checkout needs the assignee the dialog recorded. */
export const getPendingPurchase = (
  didNumber: string,
  owner: PendingOwner | null,
  now: number = Date.now(),
): PendingPurchase | null => {
  const wanted = digitsOf(didNumber);
  if (!wanted) return null;
  return readRaw(owner, now).find((p) => digitsOf(p.didNumber) === wanted) ?? null;
};

export const forgetPendingPurchase = (
  didNumber: string,
  owner: PendingOwner | null,
  now: number = Date.now(),
): void => {
  const wanted = digitsOf(didNumber);
  if (!owner) return;
  writeRaw(readRaw(owner, now).filter((p) => digitsOf(p.didNumber) !== wanted));
};

const numberOfRow = (row: any): string => digitsOf(row?.did_number ?? row?.number ?? row?.phone_number ?? row);

const presentIn = (liveNumbers: unknown[]): Set<string> =>
  new Set((liveNumbers || []).map(numberOfRow).filter(Boolean));

/* What to show, given what the server currently lists.
 *
 * A pending row whose number now appears in the inventory is finished and is
 * dropped - the real row has taken over, and showing both would double-count a
 * number the customer is paying for.
 *
 * Past the timeout the status becomes `unconfirmed`, never `failed`. The
 * browser cannot see the webhook, so it does not know that the order failed -
 * only that it has not finished. Saying "failed" about a slow order is the same
 * lie as saying "successful" about a broken one, in the other direction. */
export const viewPendingPurchases = (
  liveNumbers: unknown[],
  owner: PendingOwner | null,
  now: number = Date.now(),
  timeoutMs: number = PROVISIONING_TIMEOUT_MS,
): PendingPurchaseView[] => {
  const present = presentIn(liveNumbers);

  return readRaw(owner, now)
    .filter((p) => !present.has(digitsOf(p.didNumber)))
    .map((p) => {
      const elapsedMs = Math.max(0, now - Number(p.startedAt || 0));
      return {
        ...p,
        elapsedMs,
        status: elapsedMs > timeoutMs ? ('unconfirmed' as const) : ('provisioning' as const),
      };
    });
};

/** An arrived line that its note says was bought for somebody else. */
export interface HandOverOffer {
  /** The number as the NOTE wrote it. Used to find the note again, and for nothing shown. */
  didNumber: string;
  /** The number as the SERVER lists it. This is the one that is shown. */
  lineNumber: string;
  /** The id of the person the note names. The page asks the server who this is. */
  assignToUuid: string;
  /** The row the server lists for the number, as it sent it. */
  line: any;
}

/* The lines that have arrived and that a note says were bought for somebody
 * who does not hold them.
 *
 * An OFFER, and nothing more: it is what the page may ask about. It does not
 * carry the name written in the note - a note can say anything - and nothing
 * in this file calls the server. The number the page shows is the server's
 * own (`lineNumber`, the row's `did_number`), not the note's spelling of it:
 * the two match digit for digit or there would be no offer, but only one of
 * them was written by something the server vouches for. A line that already
 * belongs to the person named is not an offer; there is nothing left to do
 * for it.
 */
export const handOverOffers = (
  liveNumbers: unknown[],
  owner: PendingOwner | null,
  now: number = Date.now(),
): HandOverOffer[] => {
  const live = new Map<string, any>();
  for (const row of liveNumbers || []) {
    const key = numberOfRow(row);
    if (key && !live.has(key)) live.set(key, row);
  }
  const offers: HandOverOffer[] = [];
  for (const record of readRaw(owner, now)) {
    const assignToUuid = clean(record.assignTo?.uuid);
    const line = live.get(digitsOf(record.didNumber));
    if (!assignToUuid || !line) continue;
    if (clean(line?.user_uuid) === assignToUuid) continue;
    const lineNumber = clean(line?.did_number ?? line?.number ?? line?.phone_number);
    if (!lineNumber) continue;
    offers.push({ didNumber: record.didNumber, lineNumber, assignToUuid, line });
  }
  return offers;
};

/* The question the page asks before a line is handed over. It names the
   number and the person - the name the SERVER has for that id, which is what
   the caller passes in - and says what will change, including for whoever
   holds the line now. */
export const handOverQuestion = (didNumber: string, personName: string, currentHolder?: string | null) => ({
  title: `Give ${didNumber} to ${personName}?`,
  text:
    `A note in this browser says fax line ${didNumber} was ordered for ${personName}. ` +
    `If you go ahead, faxes sent to ${didNumber} will arrive in ${personName}'s Inbox from now on` +
    (currentHolder ? `, and ${currentHolder} will stop receiving them.` : '.') +
    ' Nothing changes unless you confirm.',
  confirm: `Give the line to ${personName}`,
});

/* How long ago, in the largest unit that reads naturally.
 *
 * The strip can sit there for days - nothing removes an unconfirmed row except
 * the number arriving or somebody dismissing it - and "ordered 4,320 minutes
 * ago" makes the reader do the division. Never below one minute: "0 minutes
 * ago" reads as a fault.
 */
export const agoWords = (elapsedMs: number): string => {
  const minutes = Math.max(1, Math.round(Math.max(0, Number(elapsedMs) || 0) / 60000));
  if (minutes < 120) return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'} ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} hours ago`;
  return `${Math.round(hours / 24)} days ago`;
};

export interface PendingNotice {
  /** The short status beside the number. */
  badge: string;
  /** The sentence under it. */
  text: string;
}

/* What the strip says about one pending purchase.
 *
 * WHAT THE BROWSER KNOWS, AND NOTHING MORE. It knows the checkout was told the
 * payment was authorized, how long ago that was, and that the number is not in
 * the inventory yet. It cannot see the payment webhook, the carrier, or the
 * card statement.
 *
 * The stalled wording used to end "If the order did not complete, the
 * authorization is cancelled and your card is not charged." That is what
 * SHOULD happen, stated as what DID happen - and on 1 Oct 2026 it was false:
 * the card had been charged, the number existed at the carrier, and only our
 * own record of it was missing. A customer reading that sentence would have
 * concluded nothing was owed to them and bought the number a second time.
 *
 * So the stalled notice asserts nothing about the card in either direction. It
 * says the four things that are true and useful whichever way the order went:
 * it could not be confirmed, the card may have been charged, do not buy the
 * number again, and tell support which number it was.
 *
 * It also no longer opens "Paid for", for the same reason: whether it was paid
 * for is exactly the thing in doubt.
 */
export const pendingPurchaseNotice = (
  row: Pick<PendingPurchaseView, 'didNumber' | 'status' | 'elapsedMs' | 'isFax'>,
): PendingNotice => {
  const kind = row.isFax ? 'Fax · ' : '';

  if (row.status === 'unconfirmed') {
    return {
      badge: `${kind}Not confirmed`,
      text:
        `We could not confirm this order. It was placed ${agoWords(row.elapsedMs)} and the number ` +
        `is still not in your inventory. Your card may have been charged. Do not buy this number ` +
        `again - contact support and quote ${row.didNumber}, and they will find the order.`,
    };
  }

  /* While it is still in time. "Authorized" is what the checkout was told; the
     rest is what normally follows, and is worded as an expectation rather than
     as something seen. */
  return {
    badge: `${kind}Setting up`,
    text:
      'Payment authorized. This number is being set up - it should appear in the list below on ' +
      'its own, usually within a minute.',
  };
};

/* Drop any pending row the inventory has caught up with. Called when the list
   refreshes, so the strip empties itself without anyone pressing anything.

   A row that is still an offer - arrived, and bought for somebody who does not
   hold it - is kept: it is waiting for an answer, and it goes when it is
   answered, dismissed or a day old. */
export const reconcilePendingPurchases = (
  liveNumbers: unknown[],
  owner: PendingOwner | null,
  now: number = Date.now(),
): void => {
  const present = presentIn(liveNumbers);
  if (!present.size || !owner) return;

  const offered = new Set(handOverOffers(liveNumbers, owner, now).map((offer) => digitsOf(offer.didNumber)));
  const rows = readRaw(owner, now);
  const remaining = rows.filter((p) => !present.has(digitsOf(p.didNumber)) || offered.has(digitsOf(p.didNumber)));
  if (remaining.length !== rows.length) writeRaw(remaining);
};
