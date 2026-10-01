/* Taking an invite back.
 *
 * -----------------------------------------------------------------------------
 * WHAT EXISTS AND WHAT DOES NOT
 *
 * `/api/invite` is live on 104.194.8.181 and carries four endpoints — read from
 * the running `dist/routers/inviteRoute.js`, 21 Sep 2026: `inspect`, `accept`
 * (both public, behind the same per-IP limiter as `/login`), `resend` and
 * `pending` (both signed in, behind `RequireAdminRole`). There is no `revoke`.
 * Control of the same shape, same file: `resend` IS there, so a grep that finds
 * nothing for `revoke` is finding a real nothing.
 *
 * So the fifth endpoint is a patch package — `backend-patches/account-people-truth/`,
 * step `revoke` —
 * and it is NOT deployed.
 *
 * -----------------------------------------------------------------------------
 * WHY THE BUTTON SHIPS ANYWAY, AND WHY IT SAYS SO
 *
 * An administrator who invites the wrong person has exactly one thing they want
 * to do next, and today the product offers them nothing: the link stays valid
 * for three days and the row sits in Pending. Hiding the control does not make
 * that better, it just makes it invisible.
 *
 * What is NOT acceptable is a button that looks live and does nothing. So the
 * button is drawn, disabled, and carries the sentence below in its own tooltip
 * and beside it — "a control that does not work yet says so". `INVITE_REVOKE_LIVE`
 * is the single line that flips when the patch is deployed AND an auditor has
 * confirmed it against the live host. Nobody flips it on a builder's word.
 *
 * `revokeInvite` is written and exported now so that the flip is one constant
 * and not a second round of UI work. It is never called while the flag is off.
 */

import { apiClient } from '@/services/api/axios';

/**
 * Is `/api/invite/revoke` deployed and confirmed?
 *
 * FALSE. Change this to `true` only when both of these are true of the live
 * host, not of a branch:
 *
 *   1. `backend-patches/account-people-truth/` step `revoke` has been applied to
 *      /var/www/prod/default-api on 104.194.8.181 and default-api restarted.
 *   2. An auditor — not the builder — has POSTed to `/api/invite/revoke` with a
 *      nonsense uuid and had a 404 rather than the route-not-found shape, and
 *      then revoked a real unaccepted invite and watched the link stop working.
 *
 * A patch on disk is not a patch in the running process, and a builder saying
 * it works is CLAIMED, not CONFIRMED.
 */
export const INVITE_REVOKE_LIVE = false;

/** What the disabled button says for itself. Shown, not hidden in a tooltip alone. */
export const REVOKE_NOT_LIVE_NOTE =
  'Takes effect after the next release. Taking an invite back is built and not installed on the live system yet, so this button does nothing today. Resend still works: sending again makes a new link and stops the old one.';

/** Once it is live: the person, and an optional reason for the audit trail. */
export interface RevokeInviteInput {
  user_uuid: string;
  reason?: string;
}

/**
 * Cancel an unaccepted invite.
 *
 * Guarded by the flag rather than by the caller, so a screen added later cannot
 * fire a request at an endpoint that is not there and show the person a
 * confusing 404. The rejection is the same sentence the button carries.
 */
export const revokeInvite = async (input: RevokeInviteInput) => {
  if (!INVITE_REVOKE_LIVE) {
    throw new Error(REVOKE_NOT_LIVE_NOTE);
  }
  return apiClient({ method: 'POST', url: '/api/invite/revoke', data: input });
};
