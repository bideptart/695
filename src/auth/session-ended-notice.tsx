import { useEffect, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-toastify';
import { Button } from '@/components/ui/button';
import { SESSION_NAME } from '@/lib/utils';
import {
  SESSION_ENDED_EVENT,
  SESSION_ENDED_NOTICE,
  cleanUpEndedSession,
  forgetPersonAtSessionEnd,
  markSessionEndNoticeUp,
  sessionHasEnded,
} from '@/lib/session-end';

/* Whether any signed-in screen has been on the page since it loaded. Kept for
   the page, not for one guard: there is a guard a route tree, and going from
   one tree to another mounts a new one. */
let screensShown = false;
export const signedInScreensWereShown = (): boolean => screensShown;

/** The signed-in screens themselves; notes that they have been shown. */
export const SignedInScreens = ({ children }: Readonly<{ children: ReactNode }>) => {
  screensShown = true;
  return <>{children}</>;
};

const hasToken = (): boolean => {
  try {
    return Boolean(localStorage.getItem(SESSION_NAME));
  } catch {
    return false;
  }
};

/**
 * Whether the session has ended under the screens this guard is wrapped round.
 *
 * True from the turn the `unauthorized-session` event is raised. The state is
 * set with `flushSync`, so the signed-in screens are out of the page before
 * anything else runs - not a frame later. It is done from a microtask because
 * the event can be raised from inside a render's effects, where a synchronous
 * flush is not allowed; a microtask is still before the browser paints.
 */
export const useSessionEnded = (): boolean => {
  const [ended, setEnded] = useState<boolean>(() => sessionHasEnded() && !hasToken());

  useEffect(() => {
    let alive = true;
    const onEnded = () => {
      queueMicrotask(() => {
        if (!alive) return;
        try {
          flushSync(() => setEnded(true));
        } catch {
          setEnded(true);
        }
      });
    };
    window.addEventListener(SESSION_ENDED_EVENT, onEnded);
    return () => {
      alive = false;
      window.removeEventListener(SESSION_ENDED_EVENT, onEnded);
    };
  }, []);

  return ended;
};

/* What is shown INSTEAD of the signed-in screens once the session has ended
 * (lib/session-end.ts says why it is not a dialog over them).
 *
 * By the time this is on screen the screens are unmounted. On mount it drops
 * what was held for the person - the messages on screen, the requests in
 * flight, everything in the query cache, and what the portal had stored for
 * them in the browser. "Okay" only reloads: there is nothing left to clear,
 * and clearing storage again here would sign out a session this person may
 * have started in another tab in the meantime.
 */
const SessionEndedNotice = () => {
  const queryClient = useQueryClient();

  useEffect(() => {
    markSessionEndNoticeUp();
    cleanUpEndedSession({
      dismissMessages: () => toast.dismiss(),
      cancelRequests: () => queryClient.cancelQueries(),
      clearCache: () => queryClient.clear(),
      forgetStorage: () => {
        /* Already done by whatever ended the session (endSessionHere); said
           again here by the same rule, so that the notice cannot be up with
           the person's things still stored. Not if a session has been started
           since - in another tab - because storage is shared between tabs. */
        if (!hasToken()) forgetPersonAtSessionEnd();
      },
    });
  }, [queryClient]);

  return (
    <div
      className="flex min-h-screen w-full items-center justify-center bg-gray-50 p-4"
      data-testid="session-ended"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="session-ended-title"
      aria-describedby="session-ended-text"
    >
      <div className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
        <h1 id="session-ended-title" className="text-md font-semibold text-gray-900">
          {SESSION_ENDED_NOTICE.title}
        </h1>
        <p id="session-ended-text" className="py-3 text-md text-gray-700">
          {SESSION_ENDED_NOTICE.text}
        </p>
        <div className="flex justify-end">
          <Button
            type="button"
            variant="primary"
            autoFocus
            onClick={() => {
              window.location.assign('/');
            }}
          >
            {SESSION_ENDED_NOTICE.button}
          </Button>
        </div>
      </div>
    </div>
  );
};

export default SessionEndedNotice;
