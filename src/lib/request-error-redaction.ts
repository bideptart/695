/* Taking the session token, and what was sent, out of a failed request before
 * anybody is handed it.
 *
 * WHY. An error from the API client carries the request it came from: the
 * `Authorization: Bearer …` header - the session token itself - and the body
 * that was posted, which on the sign-in screen is the e-mail and the password.
 * The portal has several hundred `console.log(err)` and `console.error(error)`
 * lines, most of them written long ago, and every one of them prints that whole
 * object. Whoever can read the console can read the session: a support
 * screenshot, a screen share, a browser extension that collects console output.
 *
 * Removing each of those lines one at a time would never be finished, and the
 * next one written would put it back. So the object is cleaned once, where
 * every failed request passes (the response interceptors in
 * services/api/axios.tsx and services/api/inbox-axios.tsx), and what a caller
 * logs after that has neither in it.
 *
 * WHAT IS KEPT. The status, the server's answer, the address and the method -
 * everything a caller reads to decide what to say. Nothing in the portal
 * re-sends a failed request from its own error, and a retry made by the query
 * layer builds a new request, which is given the token again when it is sent.
 *
 * No I/O and no dependency on the HTTP client (tests/request-error-redaction-test.cjs).
 */

export const REDACTED = '[removed]';

const SECRET_HEADERS = ['authorization', 'x-access-token', 'cookie'];

const stripHeaders = (headers: unknown): void => {
  if (!headers || typeof headers !== 'object') return;
  const bag = headers as Record<string, unknown> & { delete?: (name: string) => unknown };
  for (const name of Object.keys(bag)) {
    if (SECRET_HEADERS.includes(name.toLowerCase())) {
      /* The client's own header object matches names without regard to case
         and wants to be asked; a plain object is edited directly. */
      if (typeof bag.delete === 'function') bag.delete(name);
      if (name in bag) delete bag[name];
    }
  }
};

/**
 * Clean one failed request in place, and hand the same object back.
 *
 * Never throws: an error that cannot be cleaned is still the error the caller
 * has to hear about.
 */
export const redactRequestError = <T>(error: T): T => {
  try {
    const source = error as { config?: Record<string, unknown>; response?: { config?: Record<string, unknown> } } | null;
    const configs = [source?.config, source?.response?.config].filter(
      (config): config is Record<string, unknown> => Boolean(config) && typeof config === 'object',
    );
    for (const config of configs) {
      stripHeaders(config.headers);
      if (config.data !== undefined && config.data !== null && config.data !== REDACTED) config.data = REDACTED;
    }
  } catch {
    /* Left as it was. */
  }
  return error;
};

/**
 * The same cleaning for an answer that SUCCEEDED.
 *
 * A response carries the request it answered exactly as an error does
 * (`response.config`), and "print the response to see what came back" is the
 * most natural debugging line there is: five of them were printing the session
 * token on success paths on 2 Oct 2026. The answer itself - status, headers,
 * body - is untouched.
 */
export const redactRequestRecord = <T>(response: T): T => {
  try {
    const config = (response as { config?: Record<string, unknown> } | null)?.config;
    if (config && typeof config === 'object') {
      stripHeaders(config.headers);
      if (config.data !== undefined && config.data !== null && config.data !== REDACTED) config.data = REDACTED;
    }
  } catch {
    /* Left as it was. */
  }
  return response;
};

/**
 * What a console line may say about a failure: one sentence.
 *
 * The server's own message when the failure is an API answer, the error's
 * message otherwise - never the object. A console line that is handed the
 * whole error is handed the request inside it (tests/console-safety-test.cjs
 * fails the build on one).
 */
export const errorText = (error: unknown): string => {
  try {
    const source = error as { response?: { status?: unknown; data?: { message?: unknown; error?: { message?: unknown } } }; message?: unknown } | null;
    const fromServer = source?.response?.data?.message ?? source?.response?.data?.error?.message;
    const words = typeof fromServer === 'string' && fromServer.trim()
      ? fromServer.trim()
      : typeof source?.message === 'string' && source.message.trim()
        ? source.message.trim()
        : typeof error === 'string' && error.trim()
          ? error.trim()
          : 'unknown error';
    const status = source?.response?.status;
    return typeof status === 'number' ? `${words} (${status})` : words;
  } catch {
    return 'unknown error';
  }
};
