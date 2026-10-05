/* Why a list did not load, as one of four things a screen can say.
 *
 *   refused       403. The administrator may not do this. Not an error and
 *                 nothing to retry: "Try again" on a refusal is a lie.
 *   needs-update  the route is not on this server. The back office and the
 *                 admin API are installed in separate steps
 *                 (docs/BACK-OFFICE-PLANS.md), so a screen can be ahead of the
 *                 server it talks to. Said once and plainly, not as an error.
 *   session       401. The server did not accept the sign-in.
 *   failed        anything else: the server answered with an error, or did
 *                 not answer. This one can be tried again.
 *
 * A 404 is only "needs the update" when it is the server saying the ROUTE does
 * not exist. A route that exists and answers 404 for a company it cannot find
 * sends this API's own `{ success: false, message }`, and that is a failure
 * with the server's sentence, not a missing route. Express's own "Cannot POST
 * /api/..." page and the helper's "Route not found" are the missing route.
 *
 * No React and no I/O (tests/backoffice-kit-test.cjs).
 */

import { deniedCopy } from "./access";

export type FailureKind = "refused" | "needs-update" | "session" | "failed";

export interface Failure {
  kind: FailureKind;
  status: number | null;
  /** The server's own sentence, when it sent one worth repeating. */
  message: string | null;
  /** The permission key the server named in a refusal, when it named one. */
  permission: string | null;
}

const text = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
};

const ROUTE_MISSING = /route not found|cannot (get|post|put|delete|patch) |not implemented/i;

const serverMessage = (data: unknown): string | null => {
  if (!data || typeof data !== "object") return null;
  const body = data as Record<string, unknown>;
  const inner = body.data && typeof body.data === "object" ? (body.data as Record<string, unknown>) : null;
  return text(inner?.message) ?? text(body.message);
};

/** Reads what axios (or anything shaped like its error) threw. */
export const readFailure = (error: unknown): Failure => {
  const response = (error as { response?: { status?: unknown; data?: unknown } } | null | undefined)?.response;
  const status = typeof response?.status === "number" ? response.status : null;
  const data = response?.data;
  const message = serverMessage(data);

  if (status === 403) {
    const body = data && typeof data === "object" ? (data as Record<string, unknown>) : {};
    const permission = text(body.permission) ?? text(body.required_permission) ?? null;
    return { kind: "refused", status, message, permission };
  }
  if (status === 401) return { kind: "session", status, message, permission: null };

  if (status === 404 || status === 405 || status === 501) {
    /* A page of HTML or nothing at all is the web server's own answer, not
       this API's: the route is not there. So is the API's "Route not found".
       Anything else with a sentence in it is a real answer from a route that
       exists, and is repeated as a failure. */
    const notFromTheApi = typeof data === "string" || data === null || data === undefined || data === "";
    const saysRouteMissing = message !== null && ROUTE_MISSING.test(message);
    const saysNothing = typeof data === "object" && data !== null && message === null;
    if (notFromTheApi || saysRouteMissing || saysNothing) {
      return { kind: "needs-update", status, message: null, permission: null };
    }
  }

  return { kind: "failed", status, message, permission: null };
};

export const NEEDS_UPDATE_TITLE = "This needs the server update";

export interface FailureWords {
  title: string;
  body: string;
  /** Whether asking again could change the answer. */
  canRetry: boolean;
}

/**
 * What to print for a failure. `what` names the thing in the middle of a
 * sentence ("fax lines", "what this company holds"); `permission` is the key
 * the screen asks under, used for the refusal's wording when the server named
 * none.
 */
export const failureWords = (failure: Failure, what: string, permission?: string | null): FailureWords => {
  switch (failure.kind) {
    case "refused":
      return {
        title: "No access",
        body: deniedCopy(failure.permission ?? permission ?? null, failure.permission ? null : failure.message),
        canRetry: false,
      };
    case "needs-update":
      return {
        title: NEEDS_UPDATE_TITLE,
        body: `The admin API on this server does not have the part that answers with ${what} yet. It arrives with the server update; nothing is wrong with the data.`,
        canRetry: false,
      };
    case "session":
      return {
        title: "Not signed in for this",
        body: "The server did not accept this sign-in for the request. Sign out and in again; nothing was changed.",
        canRetry: true,
      };
    default:
      return {
        title: `Could not load ${what}`,
        body: failure.message ?? (failure.status === null ? "The server could not be reached." : `The server answered with an error (${failure.status}).`),
        canRetry: true,
      };
  }
};
