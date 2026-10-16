/* The moment a session ends, and what must be gone from the page by then.
 *
 * A session ends under somebody in three ways: the server answers 401 (the API
 * clients in services/api), the idle timeout fires (hooks/use-idle-timeout.ts),
 * or the server says this device was signed out from elsewhere
 * (components/custom/header). Each of them marks the window, removes the token
 * and raises one event - `unauthorized-session`.
 *
 * WHAT USED TO HAPPEN. The header answered that event by opening a dialog over
 * whatever screen was showing, on a half-transparent backdrop. The screen
 * stayed mounted underneath until "Okay" was pressed: on the Inbox that is fax
 * numbers, names and links to documents, readable through the dimming and
 * sitting in the page for anyone who walked up to the desk - which, for a
 * session that ended because nobody was there, is exactly who was meant to be
 * kept out.
 *
 * WHAT HAPPENS NOW. The signed-in screens are taken out of the page in the
 * same turn the event is raised (auth/auth-provider.tsx renders the notice
 * INSTEAD of them), what the portal held in memory for the person is dropped,
 * and what it had stored for them in the browser is forgotten. Only then is
 * the notice shown, on an empty page.
 *
 * This file is the part with no React in it: the names, and the order of the
 * clean-up (tests/session-end-test.cjs).
 */

import { forgetSignedInPersonHere, forgetsPersonWhenSessionIsLost } from './sign-out-storage';

export const SESSION_ENDED_EVENT = 'unauthorized-session';

/* The three keys this file has to name. They are `SESSION_NAME`,
   `PAYMENT_REQUIRED_FLAG_KEY` and `PLAN_PENDING_FLAG_KEY` of lib/utils.ts,
   written out here because that file drags the whole interface in with it and
   this one is read by the API clients. tests/session-end-test.cjs fails if
   the two ever disagree. */
export const SESSION_TOKEN_KEY = 'ucaas-public-token';
const PAYMENT_REQUIRED_KEY = 'ucaas-payment-required';
const PLAN_PENDING_KEY = 'ucaas-plan-pending';

const storage = (): Storage | null => {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
};

const removeToken = (): void => {
  try {
    storage()?.removeItem(SESSION_TOKEN_KEY);
  } catch {
    /* Storage that cannot be written holds no token to remove. */
  }
};

/* ONE RULE FOR HOW A SESSION LEAVES THIS BROWSER.
 *
 * There were several. A 401 removed the token and left everything else until
 * "Okay" was pressed, where a second rule (`clearSessionKeepingDevice`) wiped
 * storage and with it the remembered-device secret; the idle timeout and a
 * sign-out from another device did the same as the 401; Sign out had its own
 * list; leaving the renewal page removed four keys. Each of them is now one of
 * the three functions below, and all three forget through the same keep list
 * (lib/sign-out-storage.ts).
 *
 *   signOutHere      somebody left on purpose
 *   endSessionHere   the session was ended under them: a 401, the idle
 *                    timeout, a sign-out from another device
 *   dropSessionHere  the session could not be read any more
 *
 * THE ORDER IS THE SAME IN ALL THREE: the token goes first - so that anything
 * running late finds no session to write for - then what was stored for the
 * person. The second and third forget only when there WAS a session, and keep
 * the storage while a sign-up payment or a plan renewal is in progress:
 *
 *   - a 401 can be answered to a browser that is not signed in at all (a
 *     sign-up form's draft, a wrong step in a flow). There is no person to
 *     forget then, and emptying storage would throw away the sign-up the
 *     visitor is half way through;
 *   - during a sign-up payment or a renewal the person carries on from the
 *     step they were on. The token goes either way.
 */

const hasToken = (): boolean => {
  try {
    return Boolean(storage()?.getItem(SESSION_TOKEN_KEY));
  } catch {
    return false;
  }
};

/** Whether a sign-up payment or a plan renewal is in progress in this browser. */
const flowInProgress = (): { paymentRequired: boolean; planPending: boolean } => {
  try {
    const local = storage();
    return {
      paymentRequired: local?.getItem(PAYMENT_REQUIRED_KEY) === 'true',
      planPending: local?.getItem(PLAN_PENDING_KEY) === 'true',
    };
  } catch {
    return { paymentRequired: false, planPending: false };
  }
};

/** Forget the person unless a sign-up payment or a renewal is in progress. */
export const forgetPersonAtSessionEnd = (): boolean => {
  if (storageIsSomebodyElses()) return false;
  if (!forgetsPersonWhenSessionIsLost(flowInProgress())) return false;
  forgetSignedInPersonHere();
  return true;
};

/* Whether what was stored goes with a session that was not left on purpose:
   there was one, and no sign-up payment or renewal is in progress. Read
   BEFORE the token is removed. */
const forgetsWithLostSession = (): boolean => hasToken() && forgetsPersonWhenSessionIsLost(flowInProgress());

/** Somebody pressed Sign out, or left the renewal page: the token, and everything stored for them. */
export const signOutHere = (): void => {
  if (storageIsSomebodyElses()) return;
  removeToken();
  forgetSignedInPersonHere();
};

/** The session could not be read any more. No notice: there is nothing on screen to explain. */
export const dropSessionHere = (): void => {
  if (storageIsSomebodyElses()) return;
  const forget = forgetsWithLostSession();
  removeToken();
  if (forget) forgetSignedInPersonHere();
};

/**
 * The session was ended under the person. In this order, in one turn: the
 * window is marked (the API clients send nothing more), the token is removed,
 * what was stored for the person is forgotten, and the event is raised - which
 * takes the signed-in screens off the page and stops the softphone.
 *
 * Never throws. The event is raised every time: several requests can be
 * refused at once, and everything that answers it does so harmlessly twice -
 * whereas a window whose mark was left by an earlier ending (a sign-in that
 * did not reload the page) must still be told about this one.
 */
export const endSessionHere = (): void => {
  if (typeof window === 'undefined') return;
  const mark = window as unknown as { isSessionTerminated?: boolean };
  /* A tab that was cut off because another tab signed in as somebody else
     (see `endSessionForThisTab`) has nothing of its own left in storage: what
     is there is the other person's, and is not this tab's to remove. */
  const forget = !storageIsSomebodyElses() && forgetsWithLostSession();
  mark.isSessionTerminated = true;
  if (!storageIsSomebodyElses()) removeToken();
  if (forget) forgetSignedInPersonHere();
  try {
    window.dispatchEvent(new CustomEvent(SESSION_ENDED_EVENT));
  } catch {
    /* Nobody to tell. */
  }
};

/** Whether this window's session has been ended (the mark the API clients leave). */
export const sessionHasEnded = (): boolean =>
  typeof window !== 'undefined' && (window as unknown as { isSessionTerminated?: boolean }).isSessionTerminated === true;

/* Whether the notice is on screen. Said by the notice itself when it mounts,
   and asked by the code that would otherwise reload the page when it can no
   longer read who is signed in (context/user-context.tsx). */
let noticeUp = false;
export const markSessionEndNoticeUp = (): void => {
  noticeUp = true;
};
export const sessionEndNoticeIsUp = (): boolean => noticeUp;

/* ---- a call in progress when the session ends --------------------------------
 *
 * A session can end in the middle of a call for reasons the person on the call
 * did not cause: the token expires, the same account signs in elsewhere and
 * this device is put out, an idle rule fires, another tab signs out. Ending
 * the customer's live call for that is worse than anything it protects. So
 * the softphone is not simply stopped when a session ends:
 *
 *   no call in progress   it is STOPPED, as before: unregistered, connection
 *                         closed.
 *   a call in progress    it is UNREGISTERED: nothing new rings and nothing
 *                         can be dialled, but the call carries on. It is
 *                         stopped when that call ends - and with two calls,
 *                         when the last of them does.
 *
 * "In progress" is a call that has been answered, or one this person is
 * making. A call that is only ringing in cannot be answered any more - the
 * screens it would be answered on are gone - so it is refused.
 *
 * Everything else about the ending is unchanged and does not wait: the token
 * is removed, what was stored is forgotten and the signed-in screens come off
 * the page at once. What stays is the call, and on the notice a strip with who
 * it is with (as far as the softphone already holds that for the call), a
 * timer, Mute and Hang up.
 *
 * This is the one rule; the softphone asks it when the session ends and again
 * each time its calls change (context/dialpad-context.tsx).
 */
export interface SoftphoneCall {
  id: string;
  /** Not ended and not failed. */
  live: boolean;
  /** Somebody picked it up. */
  answered: boolean;
  /** This person is making it. */
  outgoing: boolean;
}

export interface SoftphonePlan {
  /** What to do with the softphone itself, now. */
  action: 'stop' | 'unregister';
  /** The calls that carry on. */
  keep: string[];
  /** The calls that are only ringing in, to be refused. */
  refuse: string[];
}

export const softphoneWhenSessionEnds = (calls: SoftphoneCall[] | null | undefined): SoftphonePlan => {
  const live = (calls || []).filter((call) => call && call.live);
  const keep = live.filter((call) => call.answered || call.outgoing).map((call) => call.id);
  const refuse = live.filter((call) => !call.answered && !call.outgoing).map((call) => call.id);
  return { action: keep.length > 0 ? 'unregister' : 'stop', keep, refuse };
};

/** Carry a plan out. Each step runs whatever the one before it did. */
export const carryOutSoftphonePlan = (
  plan: SoftphonePlan,
  softphone: { refuse: (id: string) => void; unregister: () => void; stop: () => void },
): void => {
  for (const id of plan.refuse) {
    try {
      softphone.refuse(id);
    } catch {
      /* A call that cannot be refused is still not kept. */
    }
  }
  try {
    if (plan.action === 'stop') softphone.stop();
    else softphone.unregister();
  } catch {
    /* Nothing more can be done from here. */
  }
};

/* What is going on in this tab that a session ending must not cut short: the
   softphone's calls in progress, and a meeting the person has joined. Said by
   the two providers that know; asked by the code that would otherwise reload
   the tab. */
const liveHere = { calls: 0, meeting: false };
const idleWaiters = new Set<() => void>();

export const somethingIsLiveHere = (): boolean => liveHere.calls > 0 || liveHere.meeting;

const tellIdleWaiters = (): void => {
  if (somethingIsLiveHere() || idleWaiters.size === 0) return;
  const waiting = [...idleWaiters];
  idleWaiters.clear();
  for (const done of waiting) {
    try {
      done();
    } catch {
      /* One waiter failing does not keep the others waiting. */
    }
  }
};

export const reportLiveCalls = (count: number): void => {
  liveHere.calls = Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  tellIdleWaiters();
};

export const reportMeetingJoined = (joined: boolean): void => {
  liveHere.meeting = joined === true;
  tellIdleWaiters();
};

/** Run `done` once nothing is live here - at once if nothing is. */
export const whenNothingIsLiveHere = (done: () => void): void => {
  if (!somethingIsLiveHere()) {
    done();
    return;
  }
  idleWaiters.add(done);
};

/* A tab that may no longer use the token in storage. Another tab signed in as
   somebody else while this one had a call or a meeting in progress: the call
   is not ended for that, so the tab is not reloaded yet - and until it is, it
   must not send a single request under the other person's token. The API
   clients ask this before every request. Only a reload lifts it. */
let cutOff = false;
export const tabIsCutOff = (): boolean => cutOff;
/* Hoisted: the three functions near the top of this file ask it. */
function storageIsSomebodyElses(): boolean {
  return cutOff;
}

/**
 * The session has ended for THIS TAB because of what another tab did, while
 * something live is going on here. Storage is not touched - it is the other
 * tab's now - but the window is marked, this tab is cut off from the API, and
 * the session-ended event is raised: the signed-in screens come off the page,
 * the notice is shown, and the softphone winds down by the rule above.
 */
export const endSessionForThisTab = (): void => {
  if (typeof window === 'undefined') return;
  cutOff = true;
  (window as unknown as { isSessionTerminated?: boolean }).isSessionTerminated = true;
  try {
    window.dispatchEvent(new CustomEvent(SESSION_ENDED_EVENT));
  } catch {
    /* Nobody to tell. */
  }
};

/** Whether this tab is past its session: marked, and with no token it may use. */
export const sessionIsOverHere = (): boolean => sessionHasEnded() && (cutOff || !hasToken());

/* The words on the notice while a call carries on, and before signing out
   during one. */
export const CALL_CONTINUES_NOTICE = {
  heading: 'Your call is still connected',
  text: 'You have been signed out, but the call has not been ended. You can sign in again when it is over.',
  mute: 'Mute',
  unmute: 'Unmute',
  hangUp: 'Hang up',
} as const;

export const SIGN_OUT_DURING_CALL = {
  title: 'You are on a call',
  text: 'You are on a call. Signing out will end it.',
  confirm: 'End the call and sign out',
  cancel: 'Stay signed in',
} as const;

/**
 * Whether Sign out asks first. It ends whatever is in progress - the page is
 * reloaded - so with a call that is not over, or a meeting the person is in,
 * it says so and waits for a yes. With neither, it signs out as it always has.
 */
export const signOutAsksFirst = (inProgress: { calls: number; meeting: boolean }): boolean =>
  (Number(inProgress?.calls) || 0) > 0 || inProgress?.meeting === true;

/** The call's clock: m:ss, or h:mm:ss past the hour. Never negative. */
export const callClock = (startedAt: number | null | undefined, now: number): string => {
  const seconds = Math.max(0, Math.floor((now - (Number(startedAt) || now)) / 1000));
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const two = (value: number) => String(value).padStart(2, '0');
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
};

/** Who a call is with, from what the softphone holds for it and nothing else. */
export const callParty = (call: { remoteName?: unknown; remoteNumber?: unknown } | null | undefined): string => {
  const name = typeof call?.remoteName === 'string' ? call.remoteName.trim() : '';
  const number = typeof call?.remoteNumber === 'string' ? call.remoteNumber.trim() : '';
  const named = name && name.toLowerCase() !== 'unknown' && name !== number ? name : '';
  if (named && number) return `${named} (${number})`;
  return named || number || 'Unknown caller';
};

/* ---- the other tabs -----------------------------------------------------------
 *
 * Storage is shared between the tabs of one browser, and the session token is
 * in it. Signing out in one tab removed the token from under the others, which
 * went on showing the person's screens; signing in as somebody else in one tab
 * left the others sending the new person's token while showing the first
 * person's state - their name in the header, their lists in memory.
 *
 * A tab is told when another tab changes storage (the `storage` event; a tab
 * is never told about its own writes). This says what it does with that: a
 * tab that HOLDS a session reloads when the token it was using is no longer
 * the one in storage - removed, or replaced. After the reload it shows whoever
 * storage now says is signed in, or the sign-in page.
 *
 * A tab that holds no session is left alone, whatever happens to the token:
 * when one appears, and when one is removed. Nobody's state is on it to be
 * mixed with anybody else's, and reloading it would throw away what is on it -
 * a sign-in half typed, a sign-up half filled in, a meeting somebody joined as
 * a guest. So the decision is made on the token THIS TAB is using and on
 * nothing else: what the storage held before says what some tab had, not what
 * this one had.
 */
export interface StorageChange {
  /** null when another tab emptied storage whole. */
  key: string | null;
  oldValue: string | null;
  newValue: string | null;
}

export const tabMustReloadFor = (change: StorageChange, tokenInUse: string | null | undefined): boolean => {
  const inUse = typeof tokenInUse === 'string' ? tokenInUse : '';
  /* Emptied whole: the token went with it, if this tab had one. */
  if (change.key === null) return inUse.length > 0;
  if (change.key !== SESSION_TOKEN_KEY) return false;
  if (!inUse) return false;
  return (change.newValue || '') !== inUse;
};

export interface SessionEndCleanup {
  /** Close whatever messages are on screen: they can quote a name or a number. */
  dismissMessages: () => void;
  /** Stop the requests still in flight. */
  cancelRequests: () => void | Promise<unknown>;
  /** Drop everything the portal holds in memory for the person. */
  clearCache: () => void;
  /** Forget what the portal stored for them in this browser. */
  forgetStorage: () => void;
}

/**
 * Run the clean-up. Every step runs whatever the one before it did: a toast
 * library that throws must not leave the query cache full, and a cache that
 * throws must not leave the storage. Returns the names of the steps that
 * failed, for the test and for nothing else.
 */
export const cleanUpEndedSession = (cleanup: SessionEndCleanup): string[] => {
  const failed: string[] = [];
  const steps: [string, () => unknown][] = [
    ['dismissMessages', cleanup.dismissMessages],
    ['cancelRequests', cleanup.cancelRequests],
    ['clearCache', cleanup.clearCache],
    ['forgetStorage', cleanup.forgetStorage],
  ];
  for (const [name, step] of steps) {
    try {
      const outcome = step();
      /* A promise that rejects later is not this turn's problem, and must not
         become an unhandled rejection on a page that is being cleared. */
      if (outcome && typeof (outcome as Promise<unknown>).then === 'function') {
        (outcome as Promise<unknown>).then(undefined, () => undefined);
      }
    } catch {
      failed.push(name);
    }
  }
  return failed;
};

export const SESSION_ENDED_NOTICE = {
  title: 'Session Terminated',
  text: 'Your session has been terminated or has expired. Please click Okay to log in again.',
  button: 'Okay',
} as const;
