import { useEffect, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'react-toastify';
import { Button } from '@/components/ui/button';
import { SESSION_NAME } from '@/lib/utils';
import { useDialpad } from '@/hooks/use-dialpad';
import type { DialpadSession } from '@/context/dialpad-context';
import {
  CALL_CONTINUES_NOTICE,
  SESSION_ENDED_EVENT,
  SESSION_ENDED_NOTICE,
  callClock,
  callParty,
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
/* The calls that are being seen out: answered, or being made by this person,
   and not over. */
const callsInProgress = (sessions: Record<string, DialpadSession>): DialpadSession[] =>
  Object.values(sessions || {}).filter(
    (call) =>
      !['ended', 'failed'].includes(String(call?.status || '').toLowerCase()) &&
      (call.hasAnswered || call.direction === 'outgoing'),
  );

/* The call that is still connected, on the notice.
 *
 * A session can end mid-call for reasons the person did not cause, and the
 * call is not ended for it (lib/session-end.ts). Everything else on the page
 * is gone; this strip is what is left of the phone: who the call is with -
 * only what the softphone already holds for that call, nothing is looked up -
 * how long it has run, Mute and Hang up. No hold, no transfer, no keypad, no
 * new call.
 */
const CallStrip = ({ call }: { call: DialpadSession }) => {
  const { endCall, muteCall, unmuteCall } = useDialpad();
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  return (
    <div
      className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-gray-200 bg-gray-50 px-3 py-2.5"
      data-testid="session-ended-call"
    >
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-gray-900" data-testid="session-ended-call-party">
          {callParty(call)}
        </p>
        <p className="text-xs tabular-nums text-gray-600" data-testid="session-ended-call-clock">
          {callClock(call.connectedAt ?? call.startedAt, now)}
        </p>
      </div>
      <Button
        type="button"
        variant="outline"
        size="sm"
        aria-pressed={call.isMuted}
        onClick={() => (call.isMuted ? unmuteCall(call.id) : muteCall(call.id))}
      >
        {call.isMuted ? CALL_CONTINUES_NOTICE.unmute : CALL_CONTINUES_NOTICE.mute}
      </Button>
      <Button type="button" variant="destructive" size="sm" onClick={() => endCall(call.id)}>
        {CALL_CONTINUES_NOTICE.hangUp}
      </Button>
    </div>
  );
};

const SessionEndedNotice = () => {
  const queryClient = useQueryClient();
  const { sessions } = useDialpad();
  const calls = callsInProgress(sessions);
  const onACall = calls.length > 0;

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
        {onACall ? (
          <div className="mb-3 flex flex-col gap-2" data-testid="session-ended-calls">
            <p className="text-sm font-semibold text-gray-900">{CALL_CONTINUES_NOTICE.heading}</p>
            <p className="text-sm text-gray-700">{CALL_CONTINUES_NOTICE.text}</p>
            {calls.map((call) => (
              <CallStrip key={call.id} call={call} />
            ))}
          </div>
        ) : null}
        <div className="flex justify-end">
          {/* Not while a call is connected: leaving the page ends it. Hang up
              is on the strip above; once the call is over this is offered as
              it always is. */}
          <Button
            type="button"
            variant="primary"
            autoFocus={!onACall}
            disabled={onACall}
            title={onACall ? 'Available when the call has ended' : undefined}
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
