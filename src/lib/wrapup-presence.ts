/**
 * Whether the wrap-up panel is allowed to disappear on its own.
 *
 * A campaign call that ends with no wrap-up *time* configured used to clear its
 * own session the instant it ended and ask the campaign for the next contact.
 * On a campaign whose wrap-up seconds are zero or unset - which is every
 * campaign saved before the timer existed - the agent therefore got no wrap-up
 * at all: the panel appeared and vanished in the same frame, the outcome chips
 * were never pressable and there was nowhere to type. That is a wrap-up "not
 * being proper" in the most literal way.
 *
 * A zero timer is not the same statement as "this call needs no wrap-up".
 * In the reference products an *optional* after-call-work period has no
 * countdown at all and the agent still labels the call and ends the wrap-up
 * themselves; only a queue that asks for nothing moves straight on.
 *
 * So the panel now stands whenever the agent has something to do with it, and
 * the old straight-through behaviour is kept exactly for the case it was
 * written for: a call with no clock, no outcome to choose, no rule demanding a
 * label and nothing typed.
 */

export type WrapupAdvanceInput = {
  /** The campaign or queue configured a wrap-up countdown. */
  hasWrapupTimer: boolean;
  /** How many outcome codes this call may be given. */
  outcomeCount: number;
  /** True when the rule keeps the wrap-up open until a label is saved. */
  holdsForLabel: boolean;
  /** True when the agent has typed something that is not yet saved. */
  hasUnsavedNote: boolean;
};

/**
 * True when the screen may clear the ended session and fetch the next contact
 * without showing the agent anything.
 */
export const mayAdvanceWithoutWrapup = (input: WrapupAdvanceInput): boolean => {
  if (input.hasWrapupTimer) return false;
  if (input.holdsForLabel) return false;
  if (Number(input.outcomeCount) > 0) return false;
  if (input.hasUnsavedNote) return false;
  return true;
};

/**
 * The line under the panel when there is no countdown, so the absence of a
 * clock reads as a decision rather than as something broken. Empty when a
 * countdown is running - the ring says it already.
 */
export const wrapupClockNote = (hasWrapupTimer: boolean, mayLeave: boolean): string => {
  if (hasWrapupTimer) return '';
  return mayLeave
    ? 'No time limit on this wrap-up — finish when you are ready.'
    : 'No time limit on this wrap-up.';
};
