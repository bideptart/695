import { dndIsOn, mergeCallForwarding } from './call-forwarding-record';
import { saveConfirmed } from './save-confirmed';

/* This used to carry its own read-write-read logic. It now sits on
 * `save-confirmed`, which is the same logic with the DND-shaped parts taken
 * out, so the next screen that must not lie about a save can have it too.
 * Behaviour is unchanged, including both sentences a person can be shown. */

/** Change only the saved DND setting; never submit the form's unsaved edits. */
export async function saveConfirmedDnd(
  enabled: boolean,
  read: () => Promise<any>,
  write: (payload: any) => Promise<any>,
): Promise<boolean> {
  return saveConfirmed<any, boolean>({
    what: { subject: 'Do Not Disturb', record: 'call handling' },
    read: async () => (await read())?.data?.data?.result,
    write,
    build: (current) => ({
      key: 'call_forwarding',
      value: mergeCallForwarding(current.call_forwarding, { dnd: enabled }),
    }),
    observe: (record) => dndIsOn(mergeCallForwarding(record.call_forwarding, {}).dnd),
    expected: enabled,
  });
}
