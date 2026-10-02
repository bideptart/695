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

export const SESSION_ENDED_EVENT = 'unauthorized-session';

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
