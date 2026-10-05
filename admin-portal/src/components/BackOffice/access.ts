/* What the signed-in administrator may see on the Numbers and company screens.
 *
 * HIDING A CONTROL IS A CONVENIENCE; THE SERVER'S GATE IS THE CONTROL. Nothing
 * here protects anything. It only stops the back office offering a screen the
 * server is going to refuse, and gives the refusal a sentence.
 *
 * The rules are the ones HANDOVER-PA9.md section 2 describes, and the keys
 * are named as that catalogue names them (`did.view`, `company.view`):
 *
 *   - a session that carries a `permissions` list is held to it;
 *   - a session that carries none - every session on 695 today, where the
 *     sign-in answers `{ auth: { role: "SA" | "AD", ... }, token }` - may see
 *     everything, exactly as before. Nothing is hidden on a guess.
 *
 * `fax.view` is new: the catalogue has no key for fax lines. It follows its
 * pattern - `d("fax.view", "view fax lines", "Numbers")` - and belongs in the
 * catalogue (and in the server's own gate) when that catalogue is brought
 * into this source tree; today only its test bundle is here.
 *
 * No React and no I/O (tests/backoffice-kit-test.cjs).
 */

export const ACCESS_ACTS: Record<string, string> = {
  "company.view": "view companies",
  "did.view": "view number inventory",
  "fax.view": "view fax lines",
};

export type AccessKey = keyof typeof ACCESS_ACTS | string;

export interface AccessState {
  /** "keys": held to `keys`. "all": the session carries no list, nothing is hidden. */
  mode: "keys" | "all";
  keys: string[];
}

const PERMISSION_PATHS = [
  ["permissions"],
  ["data", "permissions"],
  ["result", "permissions"],
  ["admin", "permissions"],
  ["auth", "permissions"],
  ["data", "result", "permissions"],
];

const at = (source: unknown, path: string[]): unknown =>
  path.reduce<unknown>(
    (current, key) => (current !== null && typeof current === "object" ? (current as Record<string, unknown>)[key] : undefined),
    source,
  );

/** The access state of a session as the sign-in answered it (redux `user.user`). */
export const readAccess = (session: unknown): AccessState => {
  for (const path of PERMISSION_PATHS) {
    const found = at(session, path);
    if (Array.isArray(found)) {
      return { mode: "keys", keys: found.filter((key): key is string => typeof key === "string") };
    }
  }
  return { mode: "all", keys: [] };
};

export const can = (state: AccessState | null | undefined, permission?: string | null): boolean => {
  if (!state || state.mode === "all" || !permission) return true;
  return state.keys.includes(permission);
};

export const actFor = (permission?: string | null): string | null =>
  permission && Object.prototype.hasOwnProperty.call(ACCESS_ACTS, permission) ? ACCESS_ACTS[permission] : null;

/** A refusal as a sentence: the server's own when it sent one, else the act. */
export const deniedCopy = (permission?: string | null, message?: string | null): string => {
  if (message) return message;
  const act = actFor(permission);
  return act ? `You do not have access to: ${act}.` : "You do not have access to this.";
};
