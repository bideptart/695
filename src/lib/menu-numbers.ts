/**
 * The numbers that ring a menu, read from the numbers rather than the menu.
 *
 * A menu does not store its numbers. Each number stores where it forwards, and
 * a menu's pool is every number pointing at it — the same backwards read
 * `queue-numbers.ts` does for a queue, asked from the menu's side.
 *
 * It exists because deleting a menu touches those numbers, and until now the
 * confirmation said only "Are you sure, you want to delete this record?". An
 * admin could delete a menu without being told that three numbers answered
 * through it, and the first anybody knew was a caller hearing "your call
 * cannot be completed as dialed".
 *
 * BOTH slots are counted here, and that is deliberate — unlike the queue read
 * next door, which counts business hours only. A queue's pool is a reporting
 * grouping, so a closed-hours fallback would inflate it. This is a warning
 * before a destructive action, and a number whose CLOSED-hours branch answers
 * through the menu is just as broken after the delete as one whose daytime
 * branch does. The two are told apart in the result so the warning can say
 * which is which.
 *
 * Pure: a function of the number list and the menu's uuid, nothing else.
 */

import { parseActions } from './number-labels';

/** Where a number reaches this menu from. */
export type MenuSlot = 'business_hours' | 'closed_hours';

export interface NumberOnMenu {
  uuid: string;
  did_number: string;
  label: string;
  slots: MenuSlot[];
}

const IVR = 'IVR';

const asText = (value: unknown): string => String(value ?? '').trim();

/* The stored owner column is preferred where the server sends it: the model
   writes it from this same routing on every save. The blob is read as well,
   because it is the only place the closed-hours branch lives and because an
   older server sends no owner column at all. */
const businessHoursMenu = (did: any): string => {
  if (asText(did?.owner_type) === 'menu') {
    const owner = asText(did?.owner_uuid);
    if (owner) return owner;
  }
  const hours = parseActions(did?.forward_call_actions)?.call_handling?.business_hours;
  return asText(hours?.type) === IVR ? asText(hours?.value) : '';
};

const closedHoursMenu = (did: any): string => {
  const actions = parseActions(did?.forward_call_actions);
  const blocks = [actions?.condition?.operational_hours, actions?.operational_hours];
  for (const block of blocks) {
    const action = (block as any)?.closed_hour_action;
    if (asText(action?.type) === IVR && asText(action?.value)) return asText(action.value);
  }
  const closed = actions?.call_handling?.closed_hours;
  return asText(closed?.type) === IVR ? asText(closed?.value) : '';
};

/** Which of a number's slots answer through this menu. Empty when none do. */
export const menuSlotsOf = (did: any, menuUuid: string): MenuSlot[] => {
  const wanted = asText(menuUuid);
  if (!wanted) return [];
  const slots: MenuSlot[] = [];
  if (businessHoursMenu(did) === wanted) slots.push('business_hours');
  if (closedHoursMenu(did) === wanted) slots.push('closed_hours');
  return slots;
};

/** Every number that answers through this menu, newest list order preserved. */
export const numbersOnMenu = (numbers: any[], menuUuid: string): NumberOnMenu[] => {
  if (!Array.isArray(numbers)) return [];
  const out: NumberOnMenu[] = [];
  for (const did of numbers) {
    const slots = menuSlotsOf(did, menuUuid);
    if (!slots.length) continue;
    out.push({
      uuid: asText(did?.uuid),
      did_number: asText(did?.did_number) || asText(did?.uuid),
      label: asText(did?.did_name),
      slots,
    });
  }
  return out;
};

/** One line a person can read, or '' when nothing points at the menu. */
export const menuNumbersWarning = (rows: NumberOnMenu[]): string => {
  if (!rows.length) return '';
  const daytime = rows.filter((row) => row.slots.includes('business_hours')).length;
  const closed = rows.filter((row) => row.slots.includes('closed_hours')).length;
  const numbers = rows.length === 1 ? '1 number answers' : `${rows.length} numbers answer`;
  const where = daytime && closed
    ? ` (${daytime} during opening hours, ${closed} after hours)`
    : closed && !daytime
      ? ' after hours'
      : '';
  return `${numbers} through this menu${where}. Deleting it leaves `
    + `${rows.length === 1 ? 'that number' : 'those numbers'} with nowhere to send `
    + `${rows.length === 1 ? 'its' : 'their'} calls until you point `
    + `${rows.length === 1 ? 'it' : 'them'} somewhere else.`;
};
