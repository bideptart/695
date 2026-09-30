/* Which "who may hear this mailbox" control an editor is allowed to show.
 *
 * The same shape, and the same rule, as `routing-capability.ts`: a working
 * control is never replaced by an inert one, and exactly one control is
 * actionable at a time.
 *
 * THE TWO CONTROLS, AND WHY THIS IS NEEDED
 *
 * The shared voicemail dialog already has a "Shared Voicemail" picker writing
 * `settings.voicemail_pin.users`, described on screen as people who "will
 * receive voicemail notification and will be able to check your voicemail
 * messages". That is the two rights run together — and it is LIVE storage that
 * other things read.
 *
 * C10 adds a second list, `settings.voicemail_pin.listeners`, which is the one
 * the route guard and the switch module read. Until the server advertises the
 * capability, that guard is not installed and that list governs nothing.
 *
 * So: two multi-selects of people in one dialog, one of which does something.
 * An admin cannot tell them apart by looking. This module is the rule that
 * stops that — while the capability is off the legacy picker stays visible and
 * authoritative exactly as it is today, and the listeners list is shown
 * READ-ONLY behind a label that says so. Absent means false: a server that has
 * never heard of this flag is a server that does not read the field.
 *
 * PURE. No React, no network. See tests/voicemail-grants-test.cjs.
 */

import { VOICEMAIL_GRANT_CAPABILITY } from '@/lib/voicemail-grants';

export { VOICEMAIL_GRANT_CAPABILITY };

/* Said on screen wherever the list is visible but inert. */
export const LISTEN_PENDING_LABEL = 'Available after the next release';

export const LISTEN_PENDING_NOTE =
  'Who may listen is not switched on yet. This is a preview: nothing here is saved, and who can hear this mailbox still follows the Shared Voicemail list above. It becomes editable once the release that reads it is installed.';

/* What the Shared Voicemail picker's own description should say once the
   listening half is real. Kept here so the two sentences change together. */
export const SHARED_PICKER_NOTE_WHEN_LIVE =
  'These people are told when a message arrives. Who may play it back is set below.';

export interface ListenControls {
  /** The existing "Shared Voicemail" picker. */
  sharedPickerVisible: boolean;
  /** True while that picker is the one that decides who can hear the mailbox. */
  sharedPickerAuthoritative: boolean;
  /** The C10 "Who may listen" list. */
  listenerListVisible: boolean;
  listenerListReadOnly: boolean;
  /** Whether a save may carry `voicemail_pin.listeners` at all. */
  writesListeners: boolean;
  note: string;
}

/**
 * The whole decision, in one place.
 *
 * Exactly one control is ever authoritative: with the capability off the
 * shared picker is it, and with it on the listeners list is it. The shared
 * picker never disappears — it still decides who is NOTIFIED, which is a real
 * job — it just stops being the answer to "who may hear this".
 */
export const listenControls = (capable: boolean): ListenControls =>
  capable
    ? {
        sharedPickerVisible: true,
        sharedPickerAuthoritative: false,
        listenerListVisible: true,
        listenerListReadOnly: false,
        writesListeners: true,
        note: SHARED_PICKER_NOTE_WHEN_LIVE,
      }
    : {
        sharedPickerVisible: true,
        sharedPickerAuthoritative: true,
        listenerListVisible: true,
        listenerListReadOnly: true,
        writesListeners: false,
        note: LISTEN_PENDING_NOTE,
      };

/** Exactly one control decides who may hear the mailbox, in every state. */
export const authoritativeListenControlCount = (controls: ListenControls): number =>
  (controls.sharedPickerAuthoritative ? 1 : 0) +
  (controls.listenerListVisible && !controls.listenerListReadOnly ? 1 : 0);

/**
 * Whether the server says it enforces the listening grant.
 *
 * Absent is false, deliberately and in both shapes a catalogue arrives in: a
 * server that has never heard of this flag is a server that does not read the
 * field, and treating silence as yes is how a screen starts promising a gate
 * that is not there.
 */
export const readListenCapability = (catalog: any): boolean => {
  if (Array.isArray(catalog)) {
    return catalog.some((name) => String(name ?? '').trim() === VOICEMAIL_GRANT_CAPABILITY);
  }
  if (catalog && typeof catalog === 'object') {
    const list = (catalog as any).capabilities;
    if (Array.isArray(list)) {
      return list.some((name) => String(name ?? '').trim() === VOICEMAIL_GRANT_CAPABILITY);
    }
    return (catalog as any)[VOICEMAIL_GRANT_CAPABILITY] === true;
  }
  return false;
};
