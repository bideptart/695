/* Did the fax number we said we bought actually arrive?
 *
 * THE BUG THIS EXISTS FOR. A customer bought a fax number, was told the
 * purchase succeeded, and no number ever appeared in Numbers. Nothing was
 * broken in the way that produces an error - the screen was simply asserting an
 * outcome it had never observed.
 *
 * `POST /api/fax/buy-did-numbers` does not buy anything. It AUTHORIZES a card
 * (Stripe manual capture) and returns `did_status: "processing"` with the
 * message "Payment authorized successfully. Fax DID purchase is being
 * processed." The number is ordered from Telnyx later, by the Stripe webhook
 * (PaymentController.handleManualCaptureDidPurchase). The checkout rendered
 * that "processing" answer as "Order Created Successfully" and closed.
 *
 * When that later step fails - the reservation expired, the number went while
 * the customer was typing their card, Telnyx refused - the backend rolls the
 * order back, cancels the authorization so nobody is charged, writes the reason
 * into the payment intent's METADATA, and tells the customer nothing. There is
 * an email on success and no email on failure. So the last thing the customer
 * ever hears is "successful".
 *
 * The honest fix is to stop guessing: watch the numbers list until the number
 * we were promised turns up, and say plainly what happened either way. A
 * purchase we cannot confirm is reported as unconfirmed, not as done.
 *
 * The real remedy is a failure notification from the server - the customer
 * should be told even with the tab closed. That is a backend change and it is
 * written up in backend-patches/fax-hardening. This is the half the browser can
 * do on its own, and it closes the "told it worked, got nothing" case.
 */

/** Digits only, so +1 (212) 555-0100 and 12125550100 compare equal. */
const digitsOf = (value: unknown): string => String(value ?? '').replace(/\D/g, '');

/* The list endpoint's shape varies by deployment, so every level it has been
   seen at is checked rather than assuming one. */
const rowsOf = (response: any): any[] => {
  const result =
    response?.data?.data?.result ?? response?.data?.result ?? response?.result ?? response;
  if (Array.isArray(result)) return result;
  if (Array.isArray(result?.rows)) return result.rows;
  if (Array.isArray(result?.data)) return result.data;
  return [];
};

export const listHasNumber = (response: any, didNumber: string): boolean => {
  const wanted = digitsOf(didNumber);
  if (!wanted) return false;

  return rowsOf(response).some((row: any) =>
    [row?.did_number, row?.number, row?.phone_number].some(
      (candidate) => digitsOf(candidate) === wanted,
    ),
  );
};

export type FaxProvisioningOutcome = 'arrived' | 'unconfirmed';

/* Polls until the number shows up or the deadline passes.
 *
 * Deliberately bounded and deliberately quiet about failure: a number that has
 * not arrived within the window is reported as UNCONFIRMED, never as failed.
 * We cannot see the webhook from here, and telling somebody their purchase
 * failed when it is merely slow would be the same sin in the other direction. */
export const watchFaxNumberArrival = async ({
  didNumber,
  fetchNumbers,
  intervalMs = 5000,
  timeoutMs = 90000,
  now = () => Date.now(),
  wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms)),
}: {
  didNumber: string;
  fetchNumbers: () => Promise<any>;
  intervalMs?: number;
  timeoutMs?: number;
  now?: () => number;
  wait?: (ms: number) => Promise<unknown>;
}): Promise<FaxProvisioningOutcome> => {
  if (!digitsOf(didNumber)) return 'unconfirmed';

  const deadline = now() + timeoutMs;

  for (;;) {
    try {
      if (listHasNumber(await fetchNumbers(), didNumber)) return 'arrived';
    } catch {
      /* A failed poll is not a failed purchase. Keep waiting - the answer that
         matters is whether the number turns up before the deadline. */
    }

    if (now() >= deadline) return 'unconfirmed';
    await wait(intervalMs);
  }
};
