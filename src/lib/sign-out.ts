/* Telling the server that somebody has signed out.
 *
 * WHY THE BROWSER HAS TO SAY SO. A session here is a row on the server
 * (`device_securities`), and the token in localStorage is only proof of it.
 * Deleting the token signs this browser out and leaves the row - and so the
 * token - valid until something else ends it. Anyone holding a copy of that
 * token is still signed in. "Sign out" has to end the row.
 *
 * ORDER MATTERS. The call is authorised by the very token sign-out is about to
 * delete, and the API client reads that token when the request is actually
 * sent, which is a tick after it is asked for. So the server is told FIRST and
 * the local session is cleared afterwards, never the other way round.
 *
 * AND IT MUST NEVER TRAP ANYONE. A person who presses Sign out is leaving, and
 * a server that is slow, down or refusing must not keep them signed in at a
 * shared desk. So the wait is bounded: after `SIGN_OUT_WAIT_MS` the caller is
 * told to carry on, whatever the request is doing. Every outcome below means
 * "now clear the session"; they differ only in what happened to the row.
 *
 * WHAT THE SERVER WANTS (default-api `validators/AuthValidator.logoutValidation`,
 * behind `POST /api/logout`):
 *
 *   type               "single" | "all" | "except_himself"
 *   user_uuid          required
 *   device_securities  the session rows to end; at least one when type is "single"
 *
 * "single" with this browser's own session row is the only shape that means
 * "sign me out here": "all" would end the person's phone and every other tab
 * as well. The session row's uuid is what `/api/user/info` returns as
 * `device_token`. Without it there is nothing valid to send - see `signOutBody`.
 *
 * No React and no HTTP in here: the request is handed in, so the rule can be
 * tested with a fake one (tests/sign-out-test.cjs).
 */

/** How long sign-out waits for the server before carrying on regardless. */
export const SIGN_OUT_WAIT_MS = 4_000;

export interface SignOutBody {
  type: 'single';
  user_uuid: string;
  device_securities: string[];
}

const clean = (value: unknown): string => String(value ?? '').trim();

/**
 * The request that ends this browser's session and no other, or null.
 *
 * Null when either half is unknown - who is signed in, or which of their
 * sessions this is. That is not papered over with a broader request: guessing
 * "all" would sign the person out of devices they did not ask to leave, and an
 * empty list is rejected by the validator. The caller clears the local session
 * either way.
 */
export const signOutBody = (user: unknown): SignOutBody | null => {
  const source = (user ?? {}) as Record<string, any>;
  const userUuid = clean(source.uuid) || clean(source.user_info?.uuid);
  const sessionUuid = clean(source.device_token);
  if (!userUuid || !sessionUuid) return null;
  return { type: 'single', user_uuid: userUuid, device_securities: [sessionUuid] };
};

export type SignOutOutcome =
  | 'told' /* the server answered: the session row is gone */
  | 'refused' /* the server answered with an error, or could not be reached */
  | 'timed-out' /* no answer inside the wait; the request may still land */
  | 'no-session'; /* nothing to send: this browser does not know its session */

/**
 * Tell the server, and come back within `waitMs` whatever happens.
 *
 * Never throws and never rejects - a sign-out that can fail is a sign-out that
 * can leave somebody signed in. The outcome is returned for the caller that
 * wants to log it; none of them is a reason not to clear the session.
 */
export const tellServerSignedOut = async (
  user: unknown,
  send: (body: SignOutBody) => Promise<unknown>,
  waitMs: number = SIGN_OUT_WAIT_MS,
): Promise<SignOutOutcome> => {
  const body = signOutBody(user);
  if (!body) return 'no-session';

  let timer: ReturnType<typeof setTimeout> | undefined;
  const gaveUp = new Promise<SignOutOutcome>((resolve) => {
    timer = setTimeout(() => resolve('timed-out'), Math.max(0, waitMs));
  });

  /* Wrapped in a promise chain so a `send` that throws before returning a
     promise is a refusal like any other, not an exception in the caller. */
  const answered: Promise<SignOutOutcome> = Promise.resolve()
    .then(() => send(body))
    .then(
      () => 'told' as const,
      () => 'refused' as const,
    );

  try {
    return await Promise.race([answered, gaveUp]);
  } finally {
    if (timer) clearTimeout(timer);
  }
};

/* ---- "your devices": ending your OWN sessions from the Security page -------- */

export type OwnLogoutKind = 'single' | 'all' | 'except_himself';

export interface OwnLogoutBody {
  type: OwnLogoutKind;
  user_uuid: string;
  device_securities: string[];
}

/**
 * The request the Security page may send to `POST /api/logout`: one that names
 * the signed-in person and nobody else.
 *
 * The page lists devices, and an administrator's list can hold other people's
 * (the endpoint behind it scopes an administrator to their company). The
 * request used to take `user_uuid` from the ROW that was pressed, so a row
 * that was not the caller's sent somebody else's id to a route that is about
 * the caller's own sessions. The server ends only the caller's own sessions
 * whatever it is sent - and the portal does not ask it for anything else:
 *
 *   - `user_uuid` is always the signed-in person's. With nobody known, nothing
 *     is sent.
 *   - "single" needs the session row, and a row that says it is somebody
 *     else's is refused here rather than sent.
 *
 * Ending another person's sessions is an administrator's act and has its own
 * route (People > Sign out everywhere).
 */
export const ownLogoutBody = (
  kind: OwnLogoutKind,
  user: unknown,
  device?: unknown,
): OwnLogoutBody | null => {
  const source = (user ?? {}) as Record<string, any>;
  const userUuid = clean(source.uuid) || clean(source.user_info?.uuid);
  if (!userUuid) return null;

  if (kind === 'single') {
    const row = (device ?? {}) as Record<string, any>;
    const sessionUuid = clean(row.uuid);
    const holder = clean(row.user_uuid);
    if (!sessionUuid) return null;
    if (holder && holder !== userUuid) return null;
    return { type: 'single', user_uuid: userUuid, device_securities: [sessionUuid] };
  }
  if (kind !== 'all' && kind !== 'except_himself') return null;
  return { type: kind, user_uuid: userUuid, device_securities: [] };
};
