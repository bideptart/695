/* Stop the notification socket reconnecting forever with a dead session.
 *
 * The socket reconnects up to 99,999 times, every 1-5 s, with the token it was
 * created with. When the session ends while the tab makes no API calls of its
 * own (the server evicted it, or it was signed out elsewhere), no 401 ever
 * reaches the axios interceptor, so the sign-out flow never runs and the socket
 * keeps offering the dead token: 23,514 refused handshakes from this portal on
 * 28 Sep 2026, several thousand an hour from single tabs.
 *
 * On a failed connection:
 *   - no stored session, or the session already ended: stop reconnecting;
 *   - a different stored session (signed in again in another tab): reconnect
 *     with that one;
 *   - the same session, failing repeatedly: ask the API once whether it is
 *     still valid, through apiClient, so a 401 runs the normal sign-out flow
 *     (dialog, clean-up). A socket server that is merely down keeps retrying.
 *
 * Only for signed-in sessions. Guest meeting sockets have no session to lose.
 */
import type { Socket } from 'socket.io-client';

import { apiClient } from '@/services/api/axios';
import { SESSION_NAME } from '@/lib/utils';

const PROBE_AFTER_FAILURES = 3;
const PROBE_MIN_INTERVAL_MS = 60_000;

const storedSessionToken = (): string => {
  try {
    return localStorage.getItem(SESSION_NAME) || '';
  } catch {
    return '';
  }
};

const sessionEnded = (): boolean =>
  typeof window !== 'undefined' && (window as any).isSessionTerminated === true;

/** Attach to a signed-in user's socket. Returns a function that detaches it. */
export const guardSocketSession = (socket: Socket, sessionToken: string): (() => void) => {
  let currentToken = sessionToken;
  let failures = 0;
  let lastProbeAt = 0;
  let probing = false;

  const stop = () => {
    try {
      socket.io.reconnection(false);
      socket.disconnect();
    } catch {
      /* already closed */
    }
  };

  const useToken = (token: string) => {
    currentToken = token;
    socket.auth = { ...((socket.auth as Record<string, unknown>) || {}), token };
    const opts = socket.io.opts as { query?: Record<string, unknown> };
    opts.query = { ...(opts.query || {}), token };
  };

  const onConnectError = () => {
    const stored = storedSessionToken();
    if (!stored || sessionEnded()) {
      stop();
      return;
    }
    if (stored !== currentToken) {
      useToken(stored);
      failures = 0;
      return;
    }
    failures += 1;
    const now = Date.now();
    if (failures < PROBE_AFTER_FAILURES || probing || now - lastProbeAt < PROBE_MIN_INTERVAL_MS) {
      return;
    }
    probing = true;
    lastProbeAt = now;
    apiClient({ method: 'GET', url: '/api/user/info', hideToastOnError: true } as any)
      .then(() => {
        // The session is valid; the socket server is the problem. Keep retrying.
        failures = 0;
      })
      .catch(() => {
        // A 401 has already run the sign-out flow, which stops this socket via
        // the event below. Any other failure: keep retrying as before.
      })
      .finally(() => {
        probing = false;
      });
  };

  const onConnect = () => {
    failures = 0;
  };

  const onSessionEnded = () => stop();

  socket.on('connect_error', onConnectError);
  socket.on('connect', onConnect);
  window.addEventListener('unauthorized-session', onSessionEnded);

  return () => {
    socket.off('connect_error', onConnectError);
    socket.off('connect', onConnect);
    window.removeEventListener('unauthorized-session', onSessionEnded);
  };
};
