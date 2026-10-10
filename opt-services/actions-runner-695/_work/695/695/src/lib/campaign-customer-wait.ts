/**
 * How long an answered campaign customer may wait for a free agent.
 *
 * The server-side dialer places the call, the customer says hello, and only
 * then does the queue look for somebody to talk to them. Until 13 Sep 2026
 * that search lasted a hidden ten seconds (the switch router's fallback for
 * `cc_no_agent_timeout`) and the customer was dropped. The owner's decision
 * is that this is his call to make, up to two minutes.
 *
 * Two numbers are easy to confuse and this file keeps them apart:
 *
 *   compliance_abandon_seconds  the ACCOUNTING line. A customer who waited
 *                               longer than this and never reached an agent
 *                               counts as an abandoned call against the cap.
 *   customer_wait_seconds       the BEHAVIOUR. How long the customer is
 *                               actually kept on the line, hearing hold
 *                               music, before the campaign gives up.
 *
 * Raising the second without raising the first does not break a rule - it
 * just means more of the wait is counted. What it does cost is money: every
 * second of that wait is a connected call on the carrier's meter, on calls
 * that never produce a conversation. The screen says so in those words.
 */

/** Seconds. The switch refuses nothing, so this range is the product's own. */
export const CUSTOMER_WAIT_RANGE = { min: 2, max: 300, default: 120 } as const;

/**
 * Past this the wait is long enough that a person notices it as a wait
 * rather than a connection delay. A caution, never a block - the owner asked
 * for a setting he controls, not a setting that argues back.
 */
export const CUSTOMER_WAIT_CAUTION_SECONDS = 60;

const toNumber = (value: unknown): number | null => {
  if (value === '' || value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

/** The saved value as whole seconds inside the range, or the default. */
export const clampCustomerWait = (value: unknown): number => {
  const n = toNumber(value);
  if (n === null) return CUSTOMER_WAIT_RANGE.default;
  const whole = Math.round(n);
  if (whole < CUSTOMER_WAIT_RANGE.min) return CUSTOMER_WAIT_RANGE.min;
  if (whole > CUSTOMER_WAIT_RANGE.max) return CUSTOMER_WAIT_RANGE.max;
  return whole;
};

/**
 * What the campaign actually carries, for reading back and for sending on.
 * A campaign saved before this setting existed has nothing, and the switch
 * then falls back to what it always did - so `null` is a real answer and is
 * not turned into 120 behind the administrator's back.
 */
export const readCustomerWait = (value: unknown): number | null => {
  const n = toNumber(value);
  if (n === null) return null;
  const whole = Math.round(n);
  if (whole <= 0) return null;
  return clampCustomerWait(whole);
};

export interface CustomerWaitFacts {
  /** The wait as it will be saved. */
  waitSeconds: number;
  /** The campaign's own accounting line, `compliance_abandon_seconds`. */
  complianceSeconds: number;
  /** How much of the wait is counted against the abandon rate. */
  countedSeconds: number;
  /** True when any of the wait is counted at all. */
  counts: boolean;
  /** Carrier minutes burned per 100 answered calls that never reach an agent. */
  billableMinutesPerHundred: number;
  /** True once the wait is long enough to be worth a quiet word about. */
  caution: boolean;
}

/**
 * The arithmetic the screen does for the person instead of lecturing them.
 *
 * `billableMinutesPerHundred` is deliberately per hundred calls rather than
 * per call: a single 120-second hold sounds like nothing, four hours of paid
 * carrier time across a day's abandoned calls does not.
 */
export const customerWaitFacts = (
  waitValue: unknown,
  complianceValue: unknown,
): CustomerWaitFacts => {
  const waitSeconds = clampCustomerWait(waitValue);
  const complianceRaw = toNumber(complianceValue);
  const complianceSeconds =
    complianceRaw === null || complianceRaw < 0 ? 0 : Math.round(complianceRaw);
  const countedSeconds = Math.max(0, waitSeconds - complianceSeconds);
  return {
    waitSeconds,
    complianceSeconds,
    countedSeconds,
    counts: countedSeconds > 0,
    billableMinutesPerHundred: Math.round((waitSeconds * 100) / 60),
    caution: waitSeconds > CUSTOMER_WAIT_CAUTION_SECONDS,
  };
};

/** "2 minutes", "1 minute 30 seconds", "45 seconds". */
export const describeSeconds = (seconds: number): string => {
  const whole = Math.max(0, Math.round(seconds));
  if (whole < 60) return `${whole} second${whole === 1 ? '' : 's'}`;
  const minutes = Math.floor(whole / 60);
  const rest = whole % 60;
  const minutePart = `${minutes} minute${minutes === 1 ? '' : 's'}`;
  if (!rest) return minutePart;
  return `${minutePart} ${rest} second${rest === 1 ? '' : 's'}`;
};
