/**
 * Keeping the fields a save did not mean to touch.
 *
 * -----------------------------------------------------------------------------
 * THE PROBLEM THIS EXISTS FOR
 *
 * `/api/user/update` takes a whole user record. Almost every field in the live
 * handler is guarded — it is written only when the request carries it — but one
 * is not. On `104.194.8.181`, in the running
 * `/var/www/prod/default-api/dist/controllers/UserController.js`, the `update`
 * handler begins:
 *
 *     obj["profile"] = profile !== null && profile !== void 0 ? profile : null;
 *
 * No `if`. So every call that does not carry `profile` sets the column to NULL,
 * and the person loses their photo. Not the screen that edits photos — any
 * screen. Attaching a voicemail greeting. Applying a company holiday. A bulk
 * settings run. All of them write the whole record for an unrelated reason, and
 * all of them take the photo with them.
 *
 * This is the same class of defect that erased people's voicemail greetings
 * once already, on a different key. `src/lib/person-profile-fields.ts` and
 * `src/hooks/use-presence-control.ts` each solved it for themselves by
 * remembering to echo the field back. Remembering is what fails: there are
 * eight builders of this payload and three of them forgot.
 *
 * -----------------------------------------------------------------------------
 * WHAT THIS DOES INSTEAD
 *
 * One pure function, applied last, that reads the preserve-only fields off the
 * record the screen was hydrated from and puts them back if — and only if — the
 * payload did not mention them.
 *
 * Three rules, and the second and third are the ones that matter:
 *
 *   1. A key the payload does not carry is filled in from the record.
 *   2. A key the payload DOES carry is left exactly as it is. An empty string
 *      means "the person pressed Remove photo" and must reach the server as an
 *      empty string. Only the *absence* of the key is a mistake.
 *   3. A value that cannot be found on the record is LEFT OUT, not sent empty.
 *      There is nothing to preserve, and sending `''` would be this module
 *      inventing a clear-it instruction of its own.
 *
 * The real repair belongs on the server, where a missing key should mean "leave
 * it alone" for `profile` as it already does for `settings`, `greetings`,
 * `caller_id` and `call_forwarding`. That patch is written and is in the
 * handover. This module is what makes the browser safe in the meantime, and it
 * stays useful afterwards: it costs nothing once the server stops clearing, and
 * it is where the ninth payload builder gets this right for free.
 */

/**
 * The fields the live `/api/user/update` handler clears when the request does
 * not carry them.
 *
 * Exactly one today. It is a list so that the next one found is one entry and a
 * test, rather than another module. Adding a field here is a claim about the
 * SERVER's behaviour and needs evidence from the running handler on 181 — not a
 * guess that a field looks important.
 */
export const CLEARED_WHEN_OMITTED = ['profile'] as const;

export type PreservedField = (typeof CLEARED_WHEN_OMITTED)[number];

/**
 * The person record, in either shape this codebase hands around.
 *
 * Some queries return the row itself; some wrap it as `user_info`. Both are
 * read, the outer one first, so a shape difference cannot silently fail to find
 * a value that is right there.
 */
export const readRecordField = (person: any, field: string): unknown => {
  if (person == null || typeof person !== 'object') return undefined;
  const outer = (person as Record<string, unknown>)[field];
  if (outer !== undefined && outer !== null && outer !== '') return outer;

  const inner = (person as Record<string, any>)?.user_info;
  if (inner == null || typeof inner !== 'object') return outer;
  const nested = (inner as Record<string, unknown>)[field];
  if (nested !== undefined && nested !== null && nested !== '') return nested;

  return outer;
};

/**
 * The payload, with any preserve-only field the record has and the payload
 * omitted put back.
 *
 * Returns a new object. The payload passed in is never modified — these
 * builders are called in loops over many people, and a function that edited its
 * argument would carry one person's photo onto the next one's save.
 */
export const preserveUnrelatedFields = <T extends Record<string, any>>(
  person: any,
  payload: T,
): T & Partial<Record<PreservedField, unknown>> => {
  const next: Record<string, any> = { ...(payload ?? {}) };

  for (const field of CLEARED_WHEN_OMITTED) {
    /* Rule 2. `in`, not a truthiness test: the payload carrying `profile: ''`
       is a person pressing Remove photo, and it must survive untouched. */
    if (Object.prototype.hasOwnProperty.call(next, field)) continue;

    const stored = readRecordField(person, field);

    /* Rule 3. Nothing to preserve, so say nothing. The column is already empty;
       writing `''` here would be indistinguishable from an instruction. */
    if (stored === undefined || stored === null || stored === '') continue;

    next[field] = stored;
  }

  return next as T & Partial<Record<PreservedField, unknown>>;
};

/**
 * Which preserve-only fields a payload would lose, given the record behind it.
 *
 * Not used to build anything — it is what a test, or a future honesty label,
 * asks in order to say "this save would clear the photo" in words.
 */
export const fieldsThatWouldBeCleared = (person: any, payload: Record<string, any>): PreservedField[] =>
  CLEARED_WHEN_OMITTED.filter((field) => {
    if (Object.prototype.hasOwnProperty.call(payload ?? {}, field)) return false;
    const stored = readRecordField(person, field);
    return stored !== undefined && stored !== null && stored !== '';
  });
