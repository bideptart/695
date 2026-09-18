import { dndIsOn, mergeCallForwarding } from './call-forwarding-record';

/** Change only the saved DND setting; never submit the form's unsaved edits. */
export async function saveConfirmedDnd(
  enabled: boolean,
  read: () => Promise<any>,
  write: (payload: any) => Promise<any>,
): Promise<boolean> {
  const current = (await read())?.data?.data?.result;
  if (!current) throw new Error('Unable to read current call handling.');
  await write({
    key: 'call_forwarding',
    value: mergeCallForwarding(current.call_forwarding, { dnd: enabled }),
  });
  const confirmed = (await read())?.data?.data?.result;
  if (!confirmed || dndIsOn(mergeCallForwarding(confirmed.call_forwarding, {}).dnd) !== enabled) {
    throw new Error('Do Not Disturb could not be confirmed. Please try again.');
  }
  return enabled;
}
