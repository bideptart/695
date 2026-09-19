/**
 * What an agent may do in the seconds after a call ends.
 *
 * A queue can ask for wrap-up five different ways, and until now all five
 * behaved identically: a countdown ran and the agent went back on duty whatever
 * they had or had not written. "Optional" and "cannot be skipped" are different
 * products to a supervisor, and a timer alone cannot tell them apart.
 *
 * The rules are here rather than in the call screen because the screen is on an
 * agent's live call path and shared with outbound campaigns. A mistake there
 * traps somebody in a wrap-up they cannot leave, or lets a queue that demands a
 * disposition go unanswered - both worth proving before they ship.
 *
 * The safe direction is always *towards letting the agent go*. A queue whose
 * rule cannot be read behaves exactly as it did before this existed.
 */

export const WRAPUP_MODES = {
  /** The agent may leave whenever they like. */
  OPTIONAL: 'OPTIONAL',
  /** They must label the call, and nothing hurries them. */
  MANDATORY: 'MANDATORY',
  /** They must label it, but the timer eventually moves them on. */
  MANDATORY_TIMEOUT: 'MANDATORY_TIMEOUT',
  /** As above, and the wrap-up is closed for them when time runs out. */
  MANDATORY_FORCED_TIMEOUT: 'MANDATORY_FORCED_TIMEOUT',
  /** No wrap-up at all unless the agent asks for one. */
  AGENT_REQUESTED: 'AGENT_REQUESTED',
} as const;

export type WrapupMode = (typeof WRAPUP_MODES)[keyof typeof WRAPUP_MODES];

/* What a plain countdown already did, which is what every queue got before the
   modes were honoured. An unreadable mode falls back to this, so nothing
   changes underneath anybody. */
export const WRAPUP_DEFAULT_MODE: WrapupMode = WRAPUP_MODES.MANDATORY_TIMEOUT;

const KNOWN = new Set<string>(Object.values(WRAPUP_MODES));

export const readWrapupMode = (raw: unknown): WrapupMode => {
  const text = String(raw ?? '')
    .trim()
    .toUpperCase();
  return (KNOWN.has(text) ? text : WRAPUP_DEFAULT_MODE) as WrapupMode;
};

/**
 * Whether a wrap-up that runs out of time with no label saved should stay
 * open until one is.
 *
 * Only MANDATORY does. That mode has no time limit at all - it exists so an
 * agent is never hurried - so there is nothing for a timer to end and holding
 * is the whole of it.
 *
 * MANDATORY_TIMEOUT used to hold too, and that was the product contradicting
 * its own label: the wizard, the company defaults screen and the review all
 * describe it as "required, then moves on when time runs out", while the
 * ended screen sat at 0:00 until a label was picked. It is also the default
 * mode of every campaign, so the default behaviour was the one nobody had
 * chosen. It now moves on, recording UNLABELLED_WRAPUP_OUTCOME (below) so the
 * call is not silently blank.
 *
 * A ticked label is saved for the agent first, whatever the rule - that
 * decision is the caller's.
 */
export const holdsForLabel = (raw: unknown): boolean =>
  readWrapupMode(raw) === WRAPUP_MODES.MANDATORY;

/**
 * May the agent end their own wrap-up early, before the timer runs out?
 *
 * Only OPTIONAL. That mode's own label is "the agent may skip it", so it is the
 * one rule that promises this in so many words; every other mode either holds
 * for a label or is a plain countdown the agent does not control.
 *
 * WHY THIS EXISTS (CC-11, 19 Sep 2026). The skip control was already on screen
 * and already inert: "Close wrap-up" called `endWrapup`, which cleared the
 * browser's own session and told nobody, so the picker on the switch kept the
 * person in wrap-up until the queue's timer expired anyway. The button hid a
 * panel and changed nothing. That is why "Optional" behaved exactly like the
 * plain timer.
 *
 * Deliberately narrow, and deliberately not the safe-direction default the rest
 * of this file uses. An unreadable mode returns false here: putting somebody
 * back in the queue is an action taken ON an agent, and the cost of getting it
 * wrong — a caller delivered to a person still writing their last note — is
 * worse than the cost of leaving a skip button working the way it always has.
 */
export const maySkipWrapup = (raw: unknown): boolean =>
  readWrapupMode(raw) === WRAPUP_MODES.OPTIONAL;

/**
 * What a call is labelled with when its wrap-up ran out and nobody chose.
 *
 * Not a new code: "No Disposition" is what campaign-api's own lead model
 * stores by default (CampaignNumberModel disposition.disposition) and what
 * its `dispositionKind` reads as NONE - so a lead labelled this way settles
 * exactly as an unlabelled one does ("answered but not labelled: try again").
 * Recording it changes no outcome; it only stops the call and the wrap-up
 * from disappearing without a trace.
 */
export const UNLABELLED_WRAPUP_OUTCOME = 'No Disposition';

/**
 * The outcome to record when the timer ends with nothing chosen, or null when
 * the screen should not record anything: OPTIONAL and AGENT_REQUESTED never
 * asked for a label, and MANDATORY does not end on a timer at all.
 */
export const systemOutcomeOnTimeout = (raw: unknown): string | null => {
  const mode = readWrapupMode(raw);
  return mode === WRAPUP_MODES.MANDATORY_TIMEOUT ||
    mode === WRAPUP_MODES.MANDATORY_FORCED_TIMEOUT
    ? UNLABELLED_WRAPUP_OUTCOME
    : null;
};

export type WrapupState = {
  mode: unknown;
  /** Seconds the queue allows. 0 or less means the queue sets no limit. */
  totalSeconds: number;
  /** Seconds already spent wrapping up. */
  elapsedSeconds: number;
  /** True once the agent has chosen a disposition. */
  hasDisposition: boolean;
  /** True when the agent asked for wrap-up themselves. */
  requested?: boolean;
};

export type WrapupVerdict = {
  /** Show a wrap-up at all. */
  active: boolean;
  /** The agent may end it now, by their own choice. */
  mayLeave: boolean;
  /** Run a visible countdown. */
  showCountdown: boolean;
  /** End it for them, without being asked. */
  autoClose: boolean;
  /** Why they cannot leave yet, for the line under the button. Empty when they can. */
  blockedReason: string;
};

const outOfTime = (state: WrapupState): boolean =>
  state.totalSeconds > 0 && state.elapsedSeconds >= state.totalSeconds;

/**
 * What the wrap-up screen should do right now.
 *
 * `autoClose` never implies `mayLeave` and vice versa: one is the product
 * ending the wrap-up, the other is the agent being allowed to. A screen that
 * conflated them would let an agent dismiss a mandatory wrap-up by waiting.
 */
export const wrapupVerdict = (state: WrapupState): WrapupVerdict => {
  const mode = readWrapupMode(state.mode);
  const needsLabel = 'Choose how the call went before you finish.';

  if (mode === WRAPUP_MODES.AGENT_REQUESTED && !state.requested) {
    return {
      active: false,
      mayLeave: true,
      showCountdown: false,
      autoClose: false,
      blockedReason: '',
    };
  }

  if (mode === WRAPUP_MODES.OPTIONAL) {
    return {
      active: true,
      mayLeave: true,
      showCountdown: state.totalSeconds > 0,
      autoClose: outOfTime(state),
      blockedReason: '',
    };
  }

  /* Mandatory in some form from here down. The agent may only end it once the
     call is labelled - that is the whole point of the setting. */
  const labelled = Boolean(state.hasDisposition);

  if (mode === WRAPUP_MODES.MANDATORY) {
    return {
      active: true,
      mayLeave: labelled,
      /* No countdown: this mode exists precisely so nobody is hurried, and a
         ticking clock says the opposite of what the supervisor chose. */
      showCountdown: false,
      autoClose: false,
      blockedReason: labelled ? '' : needsLabel,
    };
  }

  const expired = outOfTime(state);

  if (mode === WRAPUP_MODES.MANDATORY_FORCED_TIMEOUT) {
    return {
      active: true,
      mayLeave: labelled,
      showCountdown: true,
      /* Closed for them whether or not they labelled it. "Forced" is the
         difference between this and the mode above. */
      autoClose: expired,
      blockedReason: labelled ? '' : needsLabel,
    };
  }

  // MANDATORY_TIMEOUT, and anything unrecognised, which falls back to it.
  return {
    active: true,
    mayLeave: labelled || expired,
    showCountdown: true,
    autoClose: expired,
    blockedReason: labelled || expired ? '' : needsLabel,
  };
};
