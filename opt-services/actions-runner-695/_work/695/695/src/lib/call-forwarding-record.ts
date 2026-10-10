/* Writing a person's `call_forwarding` record back without deleting the parts
 * you did not edit.
 *
 * Four screens save this one record, and each of them rebuilds it from its own
 * fixed list of fields:
 *
 *   - My Phone (settings/phone) writes forward_calls, dnd (since 15 Sep 2026;
 *     before that it wrote `status` and no `dnd`), incoming_calls, busy_action,
 *     outgoing_calls — and no `status`.
 *   - The admin call-rules drawer writes forward_calls, dnd, incoming_calls,
 *     busy_action, outgoing_calls — and no `status`.
 *   - The avatar presence menu and the presence control write `status` only,
 *     through this same merge — and no `dnd`.
 *
 * The endpoint stores what it is given, so a key missing from the list is a key
 * deleted from the record. A person saving My Phone silently cleared their own
 * do-not-disturb; an admin saving that person's call rules silently cleared
 * their presence. Neither screen shows the field it is deleting, so nothing on
 * screen says it happened.
 *
 * `incoming_calls` has the same problem one level down: both screens rebuild it
 * from a fixed list too, and only My Phone lists `closed_hour_action`, so an
 * admin save dropped the person's after-hours rule and a My Phone save dropped
 * it whenever the person's hours were set to 24-hour.
 *
 * This is the same fix already applied to the company record in
 * `user-settings-template-form.ts`: keep the keys the form owns, and carry
 * everything else on the record through untouched.
 */

const parseMaybeJson = (value: any): Record<string, any> => {
  if (!value) return {};
  if (typeof value !== 'string') return value;
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
};

const isPlainObject = (value: any) =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/* `stored` is the record as it came back from the API — object or JSON string.
   `written` is exactly what the calling screen builds today, unchanged: every
   key it lists still wins, including one it deliberately writes as empty. Only
   keys it does not list are taken from the stored record. */
export const mergeCallForwarding = (
  stored: any,
  written: Record<string, any>,
): Record<string, any> => {
  const storedRecord = parseMaybeJson(stored);
  const merged: Record<string, any> = { ...storedRecord, ...written };

  const storedIncoming = storedRecord?.incoming_calls;
  if (isPlainObject(storedIncoming) && isPlainObject(written?.incoming_calls)) {
    merged.incoming_calls = { ...storedIncoming, ...written.incoming_calls };
  }

  return merged;
};

/* Whether a stored `dnd` value means Do Not Disturb is on. The same test the
   router applies (dialplan_service.py person_call_plan, rule 2):
   `dnd is True or (isinstance(dnd, dict) and dnd.get("enabled"))`. Both
   screens that write the key store a plain boolean; the block form is read
   here only so a record that somehow carries one shows the switch on rather
   than off. Anything else — "true", 1, "YES", null — is off, on screen and on
   the switch alike. */
export const dndIsOn = (dnd: unknown): boolean =>
  dnd === true || (isPlainObject(dnd) && (dnd as { enabled?: unknown }).enabled === true);

/* The person's outgoing caller ID (`users.caller_id`, which the switch dials
   out with) from the number chosen as Default Caller ID. Same shape the
   server's own My Phone save writes (CommonHelper.sanitizePhoneNumber): "+"
   and 10 to 14 digits. Anything else is null, and the caller then leaves the
   stored value alone. */
export const callerIdFromChoice = (raw: unknown): string | null => {
  if (raw === null || typeof raw === 'undefined') return null;
  const digits = String(raw).replace(/[^0-9]/g, '').replace(/^0+/, '');
  return /^\d{10,14}$/.test(digits) ? `+${digits}` : null;
};
