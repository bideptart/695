/* Numbers that have been paid for but have not arrived yet.
 *
 * NOTHING WRITES THESE ANY MORE (1 Oct 2026). The only purchase that ever
 * made one was the old fax purchase described below, and it is retired: a fax
 * line is now added with a fax licence, the number is ordered when the line
 * is added, and the dialog does not say "done" before the line exists
 * (docs/FAX-LICENCE-MODEL.md, pages/directory/add-fax-line-dialog.tsx). The
 * file stays for the notes already sitting in people's browsers - somebody
 * whose old purchase stalled still has to be told what to do about it - and
 * can go when those have been dismissed or have caught up with the inventory.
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

export type PendingStatus = 'provisioning' | 'unconfirmed';

export interface PendingPurchase {
  didNumber: string;
  startedAt: number;
  isFax?: boolean;
  /* Who this line was bought FOR, when it was bought from their row rather
     than from the numbers page.

     A fax number cannot be assigned at purchase: the purchase only authorizes a
     card, and the number does not exist until the webhook provisions it. So the
     intention is written down here and acted on when the number turns up. Kept
     on the pending record rather than in a variable so it survives the reload
     that happens while somebody waits - which is most of them. */
  assignTo?: { uuid: string; name: string } | null;
}

export interface PendingPurchaseView extends PendingPurchase {
  status: PendingStatus;
  elapsedMs: number;
}

const digitsOf = (value: unknown): string => String(value ?? '').replace(/\D/g, '');

/* Every read and write is guarded. Storage throws outright in some privacy
   modes, and a checkout that explodes because it could not write a progress
   note would be a worse bug than the one this fixes. */
const readRaw = (): PendingPurchase[] => {
  try {
    const parsed = JSON.parse(window.localStorage.getItem(STORAGE_KEY) || '[]');
    return Array.isArray(parsed) ? parsed.filter((p) => p && digitsOf(p.didNumber)) : [];
  } catch {
    return [];
  }
};

const writeRaw = (rows: PendingPurchase[]): void => {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(rows));
  } catch {
    /* Nothing to do: the purchase still happened, we just cannot leave a note. */
  }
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
   the customer has been waiting since. */
export const rememberPendingPurchase = (purchase: PendingPurchase): void => {
  const wanted = digitsOf(purchase.didNumber);
  if (!wanted) return;

  const rows = readRaw();
  const existing = rows.find((p) => digitsOf(p.didNumber) === wanted);
  const merged: PendingPurchase = {
    ...existing,
    ...purchase,
    startedAt: Math.min(
      Number(existing?.startedAt) || purchase.startedAt,
      purchase.startedAt,
    ),
    assignTo: purchase.assignTo ?? existing?.assignTo ?? null,
    isFax: purchase.isFax ?? existing?.isFax,
  };

  writeRaw([...rows.filter((p) => digitsOf(p.didNumber) !== wanted), merged]);
};

/** The record for one number, so a caller can act on an intention it did not
    itself write - the checkout needs the assignee the dialog recorded. */
export const getPendingPurchase = (didNumber: string): PendingPurchase | null => {
  const wanted = digitsOf(didNumber);
  if (!wanted) return null;
  return readRaw().find((p) => digitsOf(p.didNumber) === wanted) ?? null;
};

export const forgetPendingPurchase = (didNumber: string): void => {
  const wanted = digitsOf(didNumber);
  writeRaw(readRaw().filter((p) => digitsOf(p.didNumber) !== wanted));
};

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
  now: number = Date.now(),
  timeoutMs: number = PROVISIONING_TIMEOUT_MS,
): PendingPurchaseView[] => {
  const present = new Set(
    (liveNumbers || [])
      .map((row: any) => digitsOf(row?.did_number ?? row?.number ?? row?.phone_number ?? row))
      .filter(Boolean),
  );

  return readRaw()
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
   refreshes, so the strip empties itself without anyone pressing anything. */
export const reconcilePendingPurchases = (liveNumbers: unknown[]): void => {
  const present = new Set(
    (liveNumbers || [])
      .map((row: any) => digitsOf(row?.did_number ?? row?.number ?? row?.phone_number ?? row))
      .filter(Boolean),
  );
  if (!present.size) return;

  const remaining = readRaw().filter((p) => !present.has(digitsOf(p.didNumber)));
  if (remaining.length !== readRaw().length) writeRaw(remaining);
};
