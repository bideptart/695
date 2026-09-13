/**
 * Which screen the dialer shows.
 *
 * The rule used to be: any ringing session anywhere puts the whole dialer on
 * the ringing screen. On a first call that is right. On a **second** call it
 * is the "call waiting" fault the owner reported on 13 Sep - the agent is
 * mid-conversation, a second call arrives, and the live call's Hold, Mute and
 * Hang up vanish behind a full-screen Accept/Reject. There is no way to put
 * the person you are talking to on hold before taking the new one, and no way
 * to go on talking while you decide; the only prompt in the product is the
 * takeover itself, so ignoring it means staring at it.
 *
 * A second call now leaves the conversation alone. It appears in the work list
 * ("Waiting for you", always visible under the call area) with **Take the
 * call** beside it, and the ringtone still plays. That is how the reference
 * products behave: a waiting interaction is an item you can act on, not a
 * modal over the call you are already on.
 */

export type DialpadScreenState = 'idle' | 'ringing' | 'connected' | 'ended';

/** Statuses that mean this leg is up and the agent is on it. */
const CONNECTED_STATUSES = new Set(['accepted', 'confirmed', 'connected']);
const ENDED_STATUSES = new Set(['ended', 'failed']);

export type DialpadScreenInput = {
  /** The session the dialer is showing, or null when there is none. */
  activeSession: { id?: string; status?: string } | null | undefined;
  /** The inbound session that is ringing, if any. */
  ringingSession: { id?: string; status?: string } | null | undefined;
};

export const pickDialpadScreen = (input: DialpadScreenInput): DialpadScreenState => {
  const active = input.activeSession;
  if (!active) return 'idle';

  const activeStatus = String(active.status || '').toLowerCase();
  if (ENDED_STATUSES.has(activeStatus)) return 'ended';

  const ringing = input.ringingSession;
  if (ringing) {
    const isSameSession = String(ringing.id || '') === String(active.id || '');
    /* Only a second, different call defers: if the active session IS the one
       ringing, this is the first call and the ringing screen is correct. */
    if (isSameSession || !CONNECTED_STATUSES.has(activeStatus)) return 'ringing';
  }

  return 'connected';
};
