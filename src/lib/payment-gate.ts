/* Whether somebody who is signed in is held at the payment step.
 *
 * An unfinished sign-up - an account made, its first payment not taken - is
 * held at `/get-started?step=payment` and let no further. The browser
 * remembers that with a flag in local storage (`ucaas-payment-required`),
 * written when a sign-in or the sign-up itself finds the account unpaid.
 *
 * NOTHING EVER TOOK THE FLAG AWAY EXCEPT THE PAYMENT. So after a sign-up
 * abandoned at the payment step - the tab closed, the person gone - the flag
 * stayed in the browser, and the NEXT person to sign in there, with an account
 * paid for years, was sent to the payment step of a sign-up that was not
 * theirs, with no way out of it.
 *
 * The flag is a note the browser left itself. The server knows whether the
 * company is paid, and says so in what it answers about the signed-in person
 * (`company_info.payment_verified`). So:
 *
 *   the server says PAID        the flag is stale: the person is let through
 *                               and the flag is removed
 *   the server says UNPAID      held, flag or no flag (as before)
 *   the server does not say     the flag stands: held
 *
 * Only an explicit "paid" from the server opens the gate. A missing answer, an
 * answer that has not loaded, or anything that is not exactly true or 1 leaves
 * an unpaid sign-up exactly where it was.
 *
 * No React and no storage here (tests/payment-gate-test.cjs).
 */

type Loose = Record<string, any> | null | undefined;

/** The server's own word that the company has paid: exactly `true` or `1`. */
export const serverSaysPaid = (user: Loose): boolean => {
  const verified = user?.company_info?.payment_verified;
  return verified === true || verified === 1;
};

/** The server's own word that it has not (the rule the guard has always applied). */
export const serverSaysUnpaid = (user: Loose): boolean => {
  const unverified =
    user?.company_info?.payment_verified === false ||
    user?.company_info?.payment_verified === 0 ||
    user?.payment_verified === false ||
    user?.payment_verified === 0;
  const status = user?.company_info?.payment_status;
  return unverified && (status === 0 || status === '0');
};

export interface PaymentGate {
  /** Send the person to the payment step. */
  finishPayment: boolean;
  /** The stored flag is contradicted by the server and should be removed. */
  staleFlag: boolean;
}

export const paymentGate = (state: { flag: boolean; user: Loose }): PaymentGate => {
  const paid = serverSaysPaid(state.user);
  const flag = state.flag === true;
  return {
    finishPayment: (flag && !paid) || serverSaysUnpaid(state.user),
    staleFlag: flag && paid,
  };
};
