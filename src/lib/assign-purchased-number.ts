/* Handing a just-arrived number to the person it was bought for.
 *
 * WHY THIS IS NOT ONE CALL. A fax line bought from somebody's row is bought FOR
 * them, but it cannot be assigned at purchase: `buy-did-numbers` only
 * authorizes a card, and the number does not exist until the Stripe webhook
 * provisions it. So the intention is recorded and carried out on arrival.
 *
 * The catch is what the webhook does when it provisions. It creates the
 * `did_numbers` row with `user_uuid` set to the BUYER - the admin standing at
 * the checkout - because that is who the payment intent's metadata names. The
 * number therefore arrives already held.
 *
 * `POST /api/did/assign-did/:uuid` only assigns a number out of the spare pool:
 * its lookup requires `user_uuid` to be NULL or empty. Against a number that
 * arrived held by the buyer it matches nothing and answers 422 "DID number is
 * already assigned." - so the assignment silently never happened, and the fax
 * line stayed on whoever bought it. That is the exact bug buying-from-a-person
 * exists to prevent, reappearing one step later.
 *
 * The obvious repair - pass `type: 're-assign'` - is worse than the disease.
 * That flag sets `forceCallerId`, which overwrites the person's outbound caller
 * ID with the fax number. Somebody would buy Bob a fax line and Bob's calls
 * would start showing his fax number. So: release the number first, then assign
 * it from the pool, which leaves the caller ID alone unless the person has none.
 *
 * The right long-term fix is for the webhook to provision a fax DID unassigned,
 * since the only way to buy one is from a person's row and that purchase always
 * names an assignee. That is a backend change; this is the half the browser can
 * do, and it makes the feature work today.
 */

export type AssignOutcome = 'assigned' | 'already-theirs' | 'failed';

const digitsOf = (value: unknown): string => String(value ?? '').replace(/\D/g, '');

/* The server answers 422 with `{success:false, message}` (BaseController's
   `sendError`), but other routes nest it under `error.message`. Both are read,
   because reading the wrong one turns a known, recoverable refusal into an
   unknown one - and then the recovery below never runs. */
export const serverMessageOf = (error: any): string =>
  String(
    error?.response?.data?.message ??
      error?.response?.data?.error?.message ??
      error?.message ??
      '',
  );

/* Narrow on purpose. "Already assigned" is the one refusal releasing the number
   can fix; a cap refusal or an unknown user is not, and releasing somebody
   else's number to find that out would be destructive. */
export const isAlreadyAssignedRefusal = (error: any): boolean =>
  /already\s+assigned/i.test(serverMessageOf(error));

/** Who currently holds `didNumber`, according to a numbers-list row. */
export const holderUuidOf = (liveNumbers: any[] | null | undefined, didNumber: string): string => {
  const wanted = digitsOf(didNumber);
  if (!wanted) return '';

  const row = (liveNumbers || []).find(
    (candidate: any) =>
      digitsOf(candidate?.did_number ?? candidate?.number ?? candidate?.phone_number) === wanted,
  );

  return String(row?.user_uuid ?? row?.User?.uuid ?? '').trim();
};

/* Assign, and recover from the one refusal we know how to recover from.
 *
 * `liveNumbers` is optional and is only an optimisation: when the list already
 * shows the number on the intended person there is nothing to do, and skipping
 * saves a release/assign round trip that would otherwise re-derive their caller
 * ID for no reason. Without it the first assign simply answers "already
 * assigned" and the recovery below settles it.
 */
export const assignPurchasedNumber = async ({
  didNumber,
  personUuid,
  assign,
  unassign,
  liveNumbers = null,
}: {
  didNumber: string;
  personUuid: string;
  assign: (payload: { uuid: string; did_number: string }) => Promise<unknown>;
  unassign: (payload: { did_number: string }) => Promise<unknown>;
  liveNumbers?: any[] | null;
}): Promise<AssignOutcome> => {
  if (!digitsOf(didNumber) || !String(personUuid || '').trim()) return 'failed';

  if (liveNumbers && holderUuidOf(liveNumbers, didNumber) === personUuid) return 'already-theirs';

  try {
    await assign({ uuid: personUuid, did_number: didNumber });
    return 'assigned';
  } catch (error) {
    if (!isAlreadyAssignedRefusal(error)) return 'failed';
  }

  /* Held by the buyer, which is what provisioning always does. Release it into
     the spare pool and assign it properly. Exactly one retry: a second refusal
     means something we do not understand is holding the number, and the honest
     answer then is to say so rather than keep pulling at it. */
  try {
    await unassign({ did_number: didNumber });
    await assign({ uuid: personUuid, did_number: didNumber });
    return 'assigned';
  } catch {
    return 'failed';
  }
};
