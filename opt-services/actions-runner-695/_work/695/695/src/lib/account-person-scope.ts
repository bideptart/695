/* One person's account settings can only ever be their own.
 *
 * -----------------------------------------------------------------------------
 * WHAT THE SERVER ALREADY DOES, READ RATHER THAN ASSUMED
 *
 * `POST /api/update-user-setting` on 104.194.8.181, from the running
 * `dist/controllers/AuthController.js` (`updateUserSetting`, read 21 Sep 2026):
 * every one of its three `User.update` calls is scoped
 * `{ where: { uuid: user?.uuid } }`, where `user` is `req.auth` — the token.
 * The body is destructured as `{ key, value }` and nothing else. There is no
 * person identifier in the body and none is read, so a body carrying somebody
 * else's uuid changes nothing but that person's own row.
 *
 * That zero needs a control of the same shape, in the same file, or it proves
 * nothing. `AuthController.logOutUser`, thirty lines further down the same
 * file, does the opposite: `const { type, user_uuid, device_securities } = body`
 * and then `whereCond = { user_uuid: normalizedUserUuid }`. So a handler in this
 * file that trusts the body looks like that, and `updateUserSetting` does not.
 * (That handler is item MA-4 and belongs to another lane.)
 *
 * -----------------------------------------------------------------------------
 * SO WHY IS THERE ANYTHING HERE AT ALL
 *
 * Because the screens must not come to depend on the server being right. The
 * account payload builders spread a record they were handed
 * (`{ ...storedSettings }`, `{ ...userInfoData?.user_info }`), and a record
 * that arrived from a list, a drawer or a cache belonging to somebody else
 * would carry that person's uuid straight into the body. Today the server
 * ignores it. A validator added next month that reads it would not, and the
 * screen would be the thing that put it there.
 *
 * So a save from an account screen carries no person identifier at all, and
 * this refuses one that does — naming the key, so the fault is found in the
 * builder rather than argued about.
 *
 * No React and no I/O. See tests/account-person-scope-test.cjs.
 */

/**
 * Keys that name a person, in any of the spellings this codebase uses.
 *
 * `uuid` is on the list even though Profile's own payload has always carried it
 * (`buildProfileUpdatePayload` ends `uuid: userInfoData?.uuid`) — that write
 * goes to `/api/user/update/:uuid?`, where the person is the PATH, not the
 * body. The check below takes the signed-in person's uuid so that their own is
 * allowed through and only somebody else's is refused.
 */
export const PERSON_KEYS = [
  'uuid',
  'user_uuid',
  'user_id',
  'userId',
  'userUuid',
  'person_uuid',
  'target_uuid',
  'extension_uuid',
] as const;

export const NOT_YOUR_RECORD_REASON = (key: string): string =>
  `This screen tried to save somebody else's settings (it sent "${key}" for a different person). Nothing was sent and nothing on either account was altered. Reload the page and try again.`;

export interface PersonScopeInput {
  /** The body about to be sent. */
  payload: unknown;
  /** The signed-in person's uuid, from the token-backed record. */
  myUuid: unknown;
}

export interface PersonScopeReport {
  ok: boolean;
  /** The offending key, when there is one. */
  key: string | null;
  reason: string | null;
}

const text = (value: unknown): string => String(value ?? '').trim();

/**
 * Is this body about the signed-in person, and nobody else?
 *
 * Only the top level is inspected. A person identifier nested inside a settings
 * column is stored data, not a routing instruction — `scim_external_id` lives
 * there legitimately — and treating it as one would refuse honest saves.
 *
 * An empty or unknown `myUuid` refuses any person key rather than allowing it.
 * "I do not know who you are" is not a reason to let a request name somebody.
 */
export const checkPersonScope = ({ payload, myUuid }: PersonScopeInput): PersonScopeReport => {
  const body =
    payload && typeof payload === 'object' && !Array.isArray(payload)
      ? (payload as Record<string, any>)
      : {};
  const mine = text(myUuid);

  for (const key of PERSON_KEYS) {
    if (!(key in body)) continue;
    const value = text(body[key]);
    if (value === '') continue;
    if (mine !== '' && value === mine) continue;
    return { ok: false, key, reason: NOT_YOUR_RECORD_REASON(key) };
  }

  return { ok: true, key: null, reason: null };
};

/**
 * The signed-in person's uuid, from the `/api/user/info` record.
 *
 * Both places are read because the API splits the row across the result's top
 * level and `user_info`, and a reader that knew only one of them would decide
 * "unknown" on a perfectly good record and then refuse every save.
 */
export const myUuidFrom = (record: unknown): string => {
  const top = record && typeof record === 'object' ? (record as Record<string, any>) : {};
  const inner = top.user_info && typeof top.user_info === 'object' ? top.user_info : {};
  return text(top.uuid || (inner as any).uuid);
};
