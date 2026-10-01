/**
 * What the floating dialer does when the user is NOT on /phone.
 *
 * The rule the owner settled on 22 Sep 2026: the phone stays in the page. Away
 * from /phone there is no second calling window - only a live call earns a
 * floating bar, and it is the micro bar, not a second copy of the dialer.
 *
 * That rule lived as two effects inside dialpad-global-overlay.tsx and never
 * reached the branch the site is actually built from, so the fault came back:
 * the panel followed people around the app with no call in it. It is a pure
 * function here so it can be tested, and so the next person can read the rule
 * without reading the component.
 *
 * Three things it deliberately does NOT do:
 *
 *   - It does not hide a dialer the user opened on purpose. The header's phone
 *     button exists to START a call, and a dialer that vanished the moment it
 *     opened because no call was up yet would be useless.
 *   - It does not touch a campaign dialer. An agent working a campaign is
 *     mid-shift on a full-page workspace; shrinking that to a call bar because
 *     they clicked another menu would throw away the lead they were reading.
 *   - It does not answer for the incoming-call alert. A call ringing IN is that
 *     alert's job (see incoming-alert-visibility.ts); this is about a call the
 *     agent is already on.
 */

/** Statuses that mean this leg is over. Anything else is still in play. */
const FINISHED_STATUSES = new Set([
  'ended',
  'failed',
  'missed',
  'reject',
  'rejected',
  'terminated',
]);

export type OverlaySession = {
  status?: string;
  direction?: string;
  hasAnswered?: boolean;
};

/**
 * Is the agent on a call right now?
 *
 * Dialling out counts from the moment it is placed - the agent is committed to
 * that call and needs the hang-up button while it rings. A call ringing IN does
 * not count until it is answered, because until then the incoming alert owns
 * the screen and two answer panels for one call is the bug that alert exists to
 * avoid.
 */
export const hasLiveCall = (sessions: Record<string, OverlaySession> | null | undefined): boolean =>
  Object.values(sessions || {}).some((session) => {
    if (FINISHED_STATUSES.has(String(session?.status || '').toLowerCase())) return false;
    return session?.direction === 'outgoing' || Boolean(session?.hasAnswered);
  });

export type OverlayDecisionInput = {
  /** The user is on /phone right now. */
  isDialpadRoute: boolean;
  /** The user was on /phone on the previous render. */
  wasDialpadRoute: boolean;
  /** A call is up, by hasLiveCall above. */
  hasLiveCall: boolean;
  /** A call was up on the previous render. */
  hadLiveCall: boolean;
  /** This is a campaign dialer, which owns the whole page and is left alone. */
  isCampaignDialer: boolean;
};

export type OverlayDecision = {
  /** Set the panel open or closed; null means leave it as the user had it. */
  open: boolean | null;
  /** Force this size; null means leave the size alone. */
  size: 'micro' | null;
  /** Why, for the log line and for the next reader. */
  reason:
    | 'campaign-dialer-untouched'
    | 'left-phone-with-a-call'
    | 'left-phone-with-no-call'
    | 'call-ended-away-from-phone'
    | 'no-change';
};

const NO_CHANGE: OverlayDecision = { open: null, size: null, reason: 'no-change' };

/**
 * The whole rule, in one place.
 *
 * Only two moments change anything: leaving /phone, and a call ending while
 * away from it. Every other render leaves the panel exactly as the user left
 * it, which is what keeps a hand-opened dialer open.
 */
export const decideOverlay = (input: OverlayDecisionInput): OverlayDecision => {
  if (input.isCampaignDialer) return { open: null, size: null, reason: 'campaign-dialer-untouched' };

  const leftPhone = input.wasDialpadRoute && !input.isDialpadRoute;
  if (leftPhone) {
    return input.hasLiveCall
      ? { open: true, size: 'micro', reason: 'left-phone-with-a-call' }
      : { open: false, size: null, reason: 'left-phone-with-no-call' };
  }

  const callJustEnded = input.hadLiveCall && !input.hasLiveCall;
  if (callJustEnded && !input.isDialpadRoute) {
    return { open: false, size: null, reason: 'call-ended-away-from-phone' };
  }

  return NO_CHANGE;
};
