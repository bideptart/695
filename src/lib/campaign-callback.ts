/**
 * "Call Back Later" has to mean a time.
 *
 * On 11 Sep a tester labelled two leads "Call Back Later" with no date. The
 * label was saved, no callback was ever booked, and the dialer simply retried
 * the lead two minutes later by the campaign's ordinary retry rule - which is
 * exactly what the documented outcome rule says should happen, and exactly
 * what nobody expected. campaign-api settles a lead as CALLBACK_SCHEDULED
 * only when a date arrives with the label (CallNotesWithDisposition:
 * `callbackScheduledDate` -> `requestStatus`), so a label alone can never
 * produce one.
 *
 * The fix is on this side: a label that promises a later call cannot be saved
 * without the later time. The recognising is here, with tests, because it is
 * a guess about words a company typed into its own outcome list and a wrong
 * guess in either direction is expensive - too wide and every call needs a
 * date, too narrow and the promise is lost again.
 *
 * The pattern is deliberately NARROWER than campaign-api's
 * RETRY_DISPOSITION_PATTERN. That one asks "should this lead be tried again?"
 * and so includes Busy, No answer, Voicemail and Dropped - outcomes that ask
 * for a retry but make no appointment with anybody. This one asks "did the
 * agent promise to ring back?", which only the call-back family does.
 */

/* Kept as separate alternatives rather than one blob so each can be justified:
     call back / callback / call-back / ring back / call again / call later
     reschedule / re-schedule
     follow up / follow-up
   Word-boundary anchored, so "callback queue" matches and "fallback" does not. */
const CALLBACK_LABEL_PATTERN =
  /\b(?:call\s*-?\s*back|callback|ring\s*-?\s*back|call\s+again|call\s+later|re\s*-?\s*schedul\w*|follow\s*-?\s*up)\b/i;

const clean = (value: unknown): string => String(value ?? '').trim();

/** True when this outcome name promises the customer another call. */
export const isCallbackDisposition = (name: unknown): boolean => {
  const text = clean(name);
  if (!text) return false;
  return CALLBACK_LABEL_PATTERN.test(text);
};

export type CallbackRequirement = {
  /** True when this outcome may not be saved without a date and time. */
  required: boolean;
  /** True when the requirement is met (or there was none). */
  satisfied: boolean;
  /** What to show the agent; empty when there is nothing to say. */
  message: string;
};

export type CallbackRequirementInput = {
  /** The outcome the agent ticked, by name. */
  dispositionName?: unknown;
  /** The callback already booked on this call, as an ISO string or epoch ms. */
  callbackAt?: unknown;
  /** Now, for deciding whether a booked time is still in the future. */
  now?: Date;
};

const asTime = (value: unknown): number => {
  if (value === null || value === undefined || value === '') return NaN;
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'number') return value;
  return new Date(String(value)).getTime();
};

/**
 * Whether the wrap-up may close with this outcome, and what to say when it
 * may not. A booked time in the past does not count: it would be saved as a
 * callback that is already due, which is the plain retry this exists to stop.
 */
export const callbackRequirement = ({
  dispositionName,
  callbackAt,
  now = new Date(),
}: CallbackRequirementInput): CallbackRequirement => {
  if (!isCallbackDisposition(dispositionName)) {
    return { required: false, satisfied: true, message: '' };
  }
  const booked = asTime(callbackAt);
  if (Number.isFinite(booked) && booked > now.getTime()) {
    return { required: true, satisfied: true, message: '' };
  }
  return {
    required: true,
    satisfied: false,
    message: `"${clean(dispositionName)}" needs a date and time. Pick one under Schedule Callback, or the contact is only retried by the campaign's usual rule.`,
  };
};

export type CallbackOwner = 'ME' | 'ANYONE';

/** What each ownership choice actually does, said on the screen. */
export const CALLBACK_OWNER_CHOICES: ReadonlyArray<{
  value: CallbackOwner;
  label: string;
  help: string;
}> = [
  {
    value: 'ME',
    label: 'Call me back',
    help: 'You get the reminder at that time, and the contact becomes due then.',
  },
  {
    value: 'ANYONE',
    label: 'Anyone on the team',
    help: 'No personal reminder; the contact becomes due for whoever is free.',
  },
];

/**
 * Which zone the callback time should be READ in, and where that zone came
 * from. Never guessed: when nothing says, the browser's own zone is used and
 * labelled as such, so a screen can say "your own time" instead of quietly
 * writing somebody else's.
 */
export type CallbackZone = { zone: string; source: 'campaign' | 'user' | 'browser' | 'none' };

export const callbackZone = (input: {
  campaignZone?: unknown;
  userZone?: unknown;
  browserZone?: unknown;
}): CallbackZone => {
  const campaign = clean(input.campaignZone);
  if (campaign) return { zone: campaign, source: 'campaign' };
  const user = clean(input.userZone);
  if (user) return { zone: user, source: 'user' };
  const browser = clean(input.browserZone);
  if (browser) return { zone: browser, source: 'browser' };
  return { zone: '', source: 'none' };
};

/** The chosen instant written in a zone: "12 Sep 2026, 17:30". Empty when it cannot be. */
export const timeInZone = (when: Date | null | undefined, zone: string): string => {
  if (!when || Number.isNaN(when.getTime())) return '';
  const options: Intl.DateTimeFormatOptions = {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  };
  if (clean(zone)) options.timeZone = zone;
  try {
    const parts = new Intl.DateTimeFormat('en-US', options).formatToParts(when);
    const get = (type: string) => parts.find((p) => p.type === type)?.value || '';
    const day = get('day');
    if (!day) return '';
    return `${day} ${get('month')} ${get('year')}, ${get('hour')}:${get('minute')}`;
  } catch {
    return '';
  }
};
