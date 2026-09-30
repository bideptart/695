import { useEffect, useRef, useState } from 'react';
import { SESSION_NAME } from '@/lib/utils';

/**
 * The agent console's live feed from captain-api.
 *
 * The console learned about a new customer message by asking for it: a
 * conversation list fetch plus a thread fetch every few seconds, per open tab,
 * forever, whether or not anything had happened. This holds a socket instead
 * and calls `onEvent` when something actually arrives.
 *
 * An event carries the message and the conversation it belongs to, so the
 * caller applies it to its own state directly. The socket is the transport,
 * not a hint that something changed — there is no poll behind it.
 *
 * The returned flag is what makes that safe. While the socket is down nothing
 * is being delivered, so the moment it comes back is the moment to reconcile:
 * callers watch the flag and re-fetch on a *re*connect, which is the only
 * catch-up this screen needs. That is the same shape the Rails app uses for
 * its own console — apply the payload, and sync once on reconnect.
 */

const PING_MS = 25_000;      // under any sane proxy idle timeout
const RETRY_MIN_MS = 1_000;
const RETRY_MAX_MS = 30_000;

export type CaptainLiveEvent = {
  type: string;
  conversation_id?: number;
  message?: Record<string, unknown>;
  conversation?: Record<string, unknown>;
};

export function useCaptainLive(onEvent: (event: CaptainLiveEvent) => void): boolean {
  // Whether the socket is authenticated and delivering. Callers use it to
  // decide how hard their fallback poll has to work.
  const [connected, setConnected] = useState(false);

  // Kept in a ref so a caller passing an inline arrow does not tear the socket
  // down and build a new one on every render.
  const handlerRef = useRef(onEvent);
  handlerRef.current = onEvent;

  useEffect(() => {
    if (typeof WebSocket === 'undefined') return;

    let socket: WebSocket | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let attempts = 0;
    let closed = false;     // set when the component unmounts, to stop reconnecting
    let everAuthed = false; // whether this hook has ever had a token accepted

    const clearPing = () => {
      if (pingTimer) { clearInterval(pingTimer); pingTimer = null; }
    };

    const connect = () => {
      if (closed) return;

      let token = '';
      try {
        token = localStorage.getItem(SESSION_NAME) || '';
      } catch {
        // Storage can throw in a locked-down browser. Without a token the
        // server would refuse us anyway, so stay on the caller's poll.
      }
      if (!token) return;

      const proto = window.location.protocol === 'https:' ? 'wss://' : 'ws://';
      try {
        socket = new WebSocket(`${proto}${window.location.host}/captain-api/api/captain/live`);
      } catch {
        socket = null;
        return;
      }

      socket.onopen = () => {
        // The token goes in a frame rather than the URL: nginx writes query
        // strings to its access log, and a session token does not belong in a
        // log file.
        try {
          socket?.send(JSON.stringify({ type: 'auth', token }));
        } catch {
          return;
        }
        clearPing();
        pingTimer = setInterval(() => {
          try {
            socket?.send(JSON.stringify({ type: 'ping' }));
          } catch {
            // The close handler will deal with it.
          }
        }, PING_MS);
      };

      socket.onmessage = (ev) => {
        let data: CaptainLiveEvent;
        try {
          data = JSON.parse(ev.data as string);
        } catch {
          return;
        }
        if (!data || data.type === 'pong') return;
        if (data.type === 'ready') {
          everAuthed = true;
          attempts = 0;   // a connection that authenticated resets the backoff
          setConnected(true);
          return;
        }
        try {
          handlerRef.current(data);
        } catch {
          // A throwing handler must not kill the socket.
        }
      };

      socket.onclose = () => {
        clearPing();
        socket = null;
        setConnected(false);
        if (closed) return;
        // Backoff, so a server that is down or a token that is no longer valid
        // is not hammered once a second by every open console.
        attempts += 1;
        const wait = Math.min(RETRY_MIN_MS * 2 ** (attempts - 1), RETRY_MAX_MS);
        retryTimer = setTimeout(connect, wait);
      };

      socket.onerror = () => {
        // onclose always follows; reconnecting is handled there.
      };
    };

    connect();

    // A tab that was asleep may have had its socket dropped without the close
    // event ever being delivered. Coming back into view is the moment to check.
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      if (socket && socket.readyState <= WebSocket.OPEN) return;

      if (!retryTimer) {
        // Nothing is going to reconnect on its own — including the case where
        // there was no token yet at mount, so connect() returned before ever
        // opening a socket. This is the only thing that revives that.
        if (everAuthed) attempts = 0;
        connect();
        return;
      }
      // A backoff is already running. Only a socket that has been accepted
      // before earns the right to jump it: an expired token is refused every
      // time, and otherwise an agent switching tabs would drop back to the
      // one-second floor on each switch and hammer an endpoint already
      // saying no.
      if (!everAuthed) return;
      attempts = 0;
      clearTimeout(retryTimer);
      retryTimer = null;
      connect();
    };
    document.addEventListener('visibilitychange', onVisible);

    return () => {
      closed = true;
      setConnected(false);
      clearPing();
      if (retryTimer) clearTimeout(retryTimer);
      document.removeEventListener('visibilitychange', onVisible);
      try {
        socket?.close();
      } catch {
        // Already gone.
      }
    };
  }, []);

  return connected;
}
