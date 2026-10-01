/**
 * What still sends calls to the thing you are about to delete.
 *
 * Four things can be deleted here — a person, a menu, a department and a
 * contact centre — and all four are destinations. Deleting any of them leaves
 * whatever pointed at it pointing at an id that no longer resolves, and the
 * caller hears "your call cannot be completed as dialed".
 *
 * `menu-numbers.ts` answered this for a menu only, and only from the numbers.
 * This is the same read widened twice: to any of the four kinds, and to the
 * three places a reference can live — a number's routing, a menu key, and
 * another queue's or department's fallback.
 *
 * Pure. A function of the lists the dialog was given, nothing else. It never
 * fetches, so it can never quietly turn "the list did not load" into "nothing
 * points at this" — the caller holds that distinction and says so on screen.
 */

import { FORWARD_TYPES } from '@/constants/forwarding-consts';

import { splitMenuTarget } from './menu-target';
import { parseActions } from './number-labels';

/** The four deletable things, named by the destination type the routing uses. */
export type DestinationKind = 'EXTENSION' | 'IVR' | 'QUEUE' | 'DEPARTMENT';

/** Where in a number's routing the reference sits. */
export type NumberSlot =
  | 'business_hours'
  | 'missed_call_action'
  | 'closed_hours'
  | 'holiday'
  | 'routing_options.open'
  | 'routing_options.closed';

export interface NumberPointingHere {
  uuid: string;
  did_number: string;
  label: string;
  slots: NumberSlot[];
}

export interface MenuOptionPointingHere {
  menuUuid: string;
  menuName: string;
  key: string;
}

export interface FallbackPointingHere {
  /** 'queue' or 'department' — what kind of thing holds the fallback. */
  ownerKind: 'queue' | 'department';
  ownerUuid: string;
  ownerName: string;
  /** The field that names the thing being deleted. */
  where: string;
}

export interface PointsHere {
  numbers: NumberPointingHere[];
  menuOptions: MenuOptionPointingHere[];
  fallbacks: FallbackPointingHere[];
}

export const EMPTY_POINTS_HERE: PointsHere = { numbers: [], menuOptions: [], fallbacks: [] };

const asText = (value: unknown): string => String(value ?? '').trim();

const isObject = (value: unknown): boolean =>
  !!value && typeof value === 'object' && !Array.isArray(value);

/* The owner column the server writes on every save, named the way that column
   names it rather than the way the routing blob does. Only these four exist;
   anything else is not one of the deletable things. */
const OWNER_COLUMN: Record<DestinationKind, string> = {
  EXTENSION: 'user',
  IVR: 'menu',
  QUEUE: 'queue',
  DEPARTMENT: 'department',
};

/** A `{ type, value }` destination slot that names this exact thing. */
const slotNames = (slot: unknown, kind: DestinationKind, id: string): boolean => {
  if (!isObject(slot)) return false;
  const found = slot as Record<string, unknown>;
  if (asText(found.type).toUpperCase() !== FORWARD_TYPES[kind]) return false;
  /* A menu key can carry a skill after the target, and so can a slot copied
     out of one. Split before comparing or the match silently fails. */
  return splitMenuTarget(found.value).target === id;
};

const hoursBlocks = (actions: any): any[] =>
  [actions?.condition?.operational_hours, actions?.operational_hours].filter(isObject);

/**
 * The open/closed references C13 added beside the old routing.
 *
 * Read defensively and on purpose: `routing_options` is not on every record,
 * not on every server, and its two halves have been written under more than
 * one name. A field that is absent is skipped, never guessed at — a warning
 * that invents a reference is worse than one that misses a shape nobody uses.
 */
const ROUTING_OPTION_HALVES: { key: 'open' | 'closed'; slot: NumberSlot }[] = [
  { key: 'open', slot: 'routing_options.open' },
  { key: 'closed', slot: 'routing_options.closed' },
];

/* Each half names a destination in two places, `menu` and `fallback`.
   `operators` holds bare extensions, so it only ever names a person. */
const ROUTING_OPTION_FIELDS = ['menu', 'fallback'];

const routingOptionSlots = (actions: any, kind: DestinationKind, id: string): NumberSlot[] => {
  const options = actions?.routing_options;
  if (!isObject(options)) return [];
  const found: NumberSlot[] = [];
  for (const { key, slot } of ROUTING_OPTION_HALVES) {
    const branch = (options as Record<string, unknown>)[key];
    if (!isObject(branch)) continue;
    const half = branch as Record<string, unknown>;
    const named =
      ROUTING_OPTION_FIELDS.some((field) => slotNames(half[field], kind, id)) ||
      (kind === 'EXTENSION' &&
        Array.isArray(half.operators) &&
        (half.operators as unknown[]).some((who) => splitMenuTarget(who).target === id));
    if (named) found.push(slot);
  }
  return found;
};

/** Which of one number's slots send calls to this thing. Empty when none do. */
export const numberSlotsPointingAt = (
  did: any,
  kind: DestinationKind,
  id: unknown,
): NumberSlot[] => {
  const wanted = asText(id);
  if (!wanted) return [];
  const slots: NumberSlot[] = [];
  const actions = parseActions(did?.forward_call_actions);

  const business = actions?.call_handling?.business_hours;
  /* The stored owner column is trusted for the daytime slot where the server
     sends it, because the model writes it from this same routing on every
     save and an older blob can lag it. The blob is still read for everything
     else: the column has one value and a number has six slots. */
  const ownedHere =
    asText(did?.owner_type) === OWNER_COLUMN[kind] && asText(did?.owner_uuid) === wanted;
  if (ownedHere || slotNames(business, kind, wanted)) slots.push('business_hours');

  if (slotNames((business as any)?.missed_call_action, kind, wanted)) {
    slots.push('missed_call_action');
  }

  const closed = actions?.call_handling?.closed_hours;
  let closedFound = slotNames(closed, kind, wanted);
  for (const block of hoursBlocks(actions)) {
    if (slotNames(block?.closed_hour_action, kind, wanted)) closedFound = true;
  }
  if (closedFound) slots.push('closed_hours');

  for (const block of hoursBlocks(actions)) {
    const holidays = block?.holidays;
    if (!Array.isArray(holidays)) continue;
    if (holidays.some((holiday: any) => slotNames(holiday, kind, wanted))) {
      slots.push('holiday');
      break;
    }
  }

  slots.push(...routingOptionSlots(actions, kind, wanted));
  return slots;
};

/** Every number that sends calls here, in the order the list supplied them. */
export const numbersPointingAt = (
  numbers: any[],
  kind: DestinationKind,
  id: unknown,
): NumberPointingHere[] => {
  if (!Array.isArray(numbers)) return [];
  const out: NumberPointingHere[] = [];
  for (const did of numbers) {
    const slots = numberSlotsPointingAt(did, kind, id);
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

/* A menu row arrives under two names and with two nestings, depending on which
   endpoint filled the list. Both are read, the same way removal-impact.ts
   reads them, so a menu key cannot be missed because of which screen asked. */
const menuKeys = (menu: any): { key: string; type: string; value: string }[] => {
  const rows = menu?.ivrActions ?? menu?.ivr_option ?? [];
  if (!Array.isArray(rows)) return [];
  return rows.map((row: any) => ({
    key: asText(row?.key?.value ?? row?.key),
    type: asText(row?.forwardType?.value ?? row?.type).toUpperCase(),
    value: splitMenuTarget(row?.forwardValue?.value ?? row?.value).target,
  }));
};

/** Every menu key that sends callers here. */
export const menuOptionsPointingAt = (
  menus: any[],
  kind: DestinationKind,
  id: unknown,
): MenuOptionPointingHere[] => {
  const wanted = asText(id);
  if (!wanted || !Array.isArray(menus)) return [];
  const out: MenuOptionPointingHere[] = [];
  for (const menu of menus) {
    for (const row of menuKeys(menu)) {
      if (row.type !== FORWARD_TYPES[kind] || row.value !== wanted) continue;
      out.push({
        menuUuid: asText(menu?.uuid),
        menuName: asText(menu?.name) || asText(menu?.uuid),
        key: row.key,
      });
    }
  }
  return out;
};

/* Where a queue or a department keeps the destination it falls back to. Read
   defensively for the same reason as routing_options: these records differ by
   service and by age, and an absent field is skipped rather than guessed. The
   English beside each one is what the dialog shows. */
const FALLBACK_FIELDS: { field: string; where: string }[] = [
  { field: 'overflow_action', where: 'overflow destination' },
  { field: 'overflow_destination', where: 'overflow destination' },
  { field: 'fallback_action', where: 'fallback destination' },
  { field: 'fallback_destination', where: 'fallback destination' },
  { field: 'timeout_action', where: 'no-answer destination' },
  { field: 'no_agent_action', where: 'nobody-available destination' },
  { field: 'exit_action', where: 'exit destination' },
  { field: 'closed_hour_action', where: 'closed-hours destination' },
  { field: 'after_hours_action', where: 'closed-hours destination' },
];

const fallbacksIn = (
  records: any[],
  ownerKind: 'queue' | 'department',
  kind: DestinationKind,
  id: string,
): FallbackPointingHere[] => {
  if (!Array.isArray(records)) return [];
  const out: FallbackPointingHere[] = [];
  for (const record of records) {
    const ownerUuid = asText(record?.uuid) || asText(record?._id);
    /* A thing never counts as pointing at itself: a queue's own record names
       its own id in several places by design. */
    if (ownerUuid === id) continue;
    for (const { field, where } of FALLBACK_FIELDS) {
      const value = record?.[field];
      if (value === undefined) continue;
      const candidates = [value, (value as any)?.destination, (value as any)?.action];
      if (!candidates.some((c) => slotNames(c, kind, id))) continue;
      out.push({
        ownerKind,
        ownerUuid,
        ownerName: asText(record?.name) || ownerUuid,
        where,
      });
      break;
    }
  }
  return out;
};

/** Every other queue or department whose fallback sends calls here. */
export const fallbacksPointingAt = (
  { queues, departments }: { queues?: any[]; departments?: any[] },
  kind: DestinationKind,
  id: unknown,
): FallbackPointingHere[] => {
  const wanted = asText(id);
  if (!wanted) return [];
  return [
    ...fallbacksIn(queues ?? [], 'queue', kind, wanted),
    ...fallbacksIn(departments ?? [], 'department', kind, wanted),
  ];
};

export interface PointsHereLists {
  numbers?: any[];
  menus?: any[];
  queues?: any[];
  departments?: any[];
}

/** Everything that still sends calls to this thing, from the lists supplied. */
export const whatPointsHere = (
  lists: PointsHereLists,
  kind: DestinationKind,
  id: unknown,
): PointsHere => ({
  numbers: numbersPointingAt(lists?.numbers ?? [], kind, id),
  menuOptions: menuOptionsPointingAt(lists?.menus ?? [], kind, id),
  fallbacks: fallbacksPointingAt(lists ?? {}, kind, id),
});

export const countPointsHere = (found: PointsHere): number =>
  (found?.numbers?.length ?? 0) +
  (found?.menuOptions?.length ?? 0) +
  (found?.fallbacks?.length ?? 0);

const plural = (count: number, one: string, many: string): string =>
  `${count} ${count === 1 ? one : many}`;

/**
 * The sentence a person reads before pressing delete.
 *
 * It says what will still be pointing here, and then what happens to those
 * things — because "3 numbers send calls here" on its own reads like a reason
 * to stop, and the honest answer is that nothing is lost, there is simply
 * nowhere for the call to go until somebody chooses again.
 */
export const pointsHereSentence = (found: PointsHere): string => {
  const parts: string[] = [];
  if (found?.numbers?.length) parts.push(plural(found.numbers.length, 'number', 'numbers'));
  if (found?.menuOptions?.length) {
    parts.push(plural(found.menuOptions.length, 'menu option', 'menu options'));
  }
  if (found?.fallbacks?.length) {
    parts.push(plural(found.fallbacks.length, 'fallback', 'fallbacks'));
  }
  if (!parts.length) return '';

  const listed =
    parts.length === 1
      ? parts[0]
      : `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}`;
  const total = countPointsHere(found);
  const they = total === 1 ? 'It will keep its settings' : 'They will keep their settings';
  const verb = parts.length === 1 && total === 1 ? 'sends' : 'send';

  return `${listed} ${verb} calls here. ${they} and have no destination until you choose one.`;
};

/** The one-line "nothing points at this" reassurance, kept in the same place. */
export const NOTHING_POINTS_HERE = 'Nothing sends calls here, so deleting it changes no routing.';

/** What to show when the lookup itself failed. Never "nothing points here". */
export const LOOKUP_FAILED =
  'We could not check what sends calls here. Deleting it may leave numbers or menu '
  + 'options with no destination, and this dialog cannot tell you which.';
