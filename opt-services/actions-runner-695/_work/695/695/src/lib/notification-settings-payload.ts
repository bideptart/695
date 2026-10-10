/* The body of a Notifications save.
 *
 * This is the one of the five account screens that built its request out of form
 * state alone:
 *
 *     value: { ...formattedData, forgot_password: {…} }
 *
 * Every other screen lays its edits over the record it loaded. This one did not,
 * so whether anything else in the column survived depended on react-hook-form
 * handing back keys nobody registered — true today, undocumented, and not
 * something a person's alert settings should rest on. Laying the form over the
 * stored column makes it true by construction instead.
 *
 * -----------------------------------------------------------------------------
 * THE TWO SHAPES, MEASURED
 *
 * 104.194.8.181, `mycountrymobile_db`, 20 September 2026, 4,185 user rows:
 *
 *     notification_settings (the column wrapping itself)  4,175 rows
 *     voicemail / missed / sms / forgot_password (flat)       10 rows
 *
 * So all but ten records are still the old nested shape, `{ notification_settings:
 * { voicemail: … } }`, and the flat shape is the new one. The voicemail sender
 * reads `column[type]`, which on a nested record finds the wrapper instead of the
 * event — which is why no voicemail e-mail went out after 24 August.
 *
 * Saving therefore MIGRATES: it reads whichever shape is there and writes flat.
 * That is a deliberate change of shape, not an erasure, and the wrapper is the
 * only top-level key on those 4,175 rows — nothing rides alongside it to be lost.
 * Any key that DOES ride alongside is carried through, which is the point.
 *
 * -----------------------------------------------------------------------------
 * No React and no I/O. See tests/account-section-isolation-test.cjs.
 */

import { asObject } from '@/lib/account-section-isolation';

/**
 * Every person gets these, and they are not the person's to switch off: a
 * password reset that cannot reach somebody locks them out. Forced last, over
 * anything the form or the record says.
 */
export const FORCED_NOTIFICATIONS = {
  forgot_password: { email: true, socket: false, sms: true, push: false },
} as const;

/**
 * The inner object, whichever shape the column arrived in.
 *
 * A record that is nested gives up its wrapper; a record that is already flat is
 * returned as-is. A record carrying BOTH — which no row on 181 does, but which a
 * half-finished migration would produce — prefers the flat keys and keeps the
 * wrapper's contents underneath them, so a save cannot quietly promote stale
 * values over newer ones.
 */
export const readNotificationSettings = (column: unknown): Record<string, any> => {
  const outer = asObject(column);
  const nested = asObject(outer.notification_settings);
  if (Object.keys(nested).length === 0) return outer;

  const { notification_settings: _wrapper, ...flat } = outer;
  return { ...nested, ...flat };
};

/**
 * A delivery choice the form did not fill in is not a choice to clear it.
 *
 * The form blanks the phone number when SMS is switched off, which is correct
 * and deliberate, so an empty `phone` on an entry the form sent is kept. This
 * only guards entries the form did not send at all.
 */
const isEntry = (value: unknown): value is Record<string, any> =>
  !!value && typeof value === 'object' && !Array.isArray(value);

export interface NotificationPayloadInput {
  /** The `notification_settings` column as loaded. Object or JSON text. */
  storedColumn: unknown;
  /** The form's values, as the screen holds them. */
  form: unknown;
}

/**
 * The value for `POST /api/update-user-setting`, column `notification_settings`.
 *
 * Stored first, form over the top, forced entries last. Written flat.
 */
export const buildNotificationSettingsPayload = ({
  storedColumn,
  form,
}: NotificationPayloadInput): Record<string, any> => {
  const stored = readNotificationSettings(storedColumn);
  /* The form may be handed over already unwrapped or still wrapped, depending on
     which shape `reset` was given. Read it the same way the column is read, so
     one code path covers both. */
  const edited = readNotificationSettings(form);

  const merged: Record<string, any> = { ...stored };

  for (const [key, value] of Object.entries(edited)) {
    if (value === undefined) continue;
    /* An entry the form holds replaces the stored one outright rather than
       merging into it: a delivery channel switched OFF must not be restored
       from the stored record by a merge. */
    merged[key] = isEntry(value) ? { ...value } : value;
  }

  return { ...merged, ...FORCED_NOTIFICATIONS };
};
