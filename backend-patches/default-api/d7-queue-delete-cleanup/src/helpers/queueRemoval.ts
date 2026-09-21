/* What happens to routing when a CONTACT CENTRE is deleted.
 *
 * C7 and D6 fixed the opposite defect: a delete that destroyed a number's
 * whole routing record to clear one slot. A queue delete does the other thing
 * -- it cleans up NOTHING. `QueueRepository.delete` in campaign-api is a
 * `findOneAndDelete` on the Mongo `queues` collection and nothing else, so
 * every slot that named the queue is left pointing at an id that no longer
 * resolves and the caller hears "your call cannot be completed as dialed".
 *
 * Measured on 104.194.8.181, SELECT/find only, 21 Sep 2026:
 *   did_numbers ................ 4 live rows name a queue (control: 36 name an
 *                                extension, same query shape)
 *   <tenant>.ivrs .............. 6 of 40 menus have a key naming a queue
 *                                (control: 19 name an extension); 3 of those
 *                                keys already point at a queue that is GONE
 *   <tenant>.ring_groups ....... 0 of 44 name a queue (control: 2 name an
 *                                extension)
 *   Mongo queues ............... 1 of 193 names another queue in its
 *                                closed-hours slot
 *
 * These are pure functions over the stored JSON shapes, the way
 * helpers/removalRouting.ts is, so they can be unit tested without a database
 * and so the same code can be re-run safely: emptying a slot that is already
 * empty reports `changed: false` and the caller writes nothing.
 *
 * Every one of them empties ONLY the slots that name the deleted thing. A
 * menu's greeting, a department's members, a queue's hours and wrap-up time
 * are never touched.
 */

import {
    StripResult,
    emptyDestinationSlot,
    parseJsonObject,
    stripRoutingOptions,
    targetOf,
} from "./removalRouting";

const isObject = (v: unknown): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);

const names = (slotValue: unknown, target: string): boolean =>
    targetOf(slotValue) !== "" && targetOf(slotValue) === target;

/** The three JSON columns of a tenant `ivrs` row that can name a destination. */
export interface MenuColumns {
    ivr_option?: unknown;
    generic_keys?: unknown;
    settings?: unknown;
}

export interface MenuStripResult {
    ivr_option: any[] | null;
    generic_keys: Record<string, any> | null;
    settings: Record<string, any> | null;
    /** Which of the three columns actually changed, so only those are written. */
    changedColumns: string[];
    changed: boolean;
    cleared: string[];
}

/**
 * Take one destination out of a menu.
 *
 * A keypress that pointed at the deleted thing is EMPTIED, not removed: the
 * key itself is part of what the greeting says out loud ("press 3 for sales"),
 * and deleting the row would silently renumber nothing but would make the
 * recorded greeting lie in a way an admin cannot see. An emptied key is a key
 * the editor shows as needing a destination.
 *
 * A key's value may be "<uuid>~<skill id>"; the skill goes with the
 * destination, because a skill without a queue to require it means nothing.
 */
export function stripTargetFromMenu(columns: MenuColumns, target: string): MenuStripResult {
    const wanted = String(target ?? "").trim();
    const options = Array.isArray(columns?.ivr_option)
        ? columns.ivr_option
        : (() => {
            const parsed = typeof columns?.ivr_option === "string"
                ? (() => { try { return JSON.parse(columns.ivr_option as string); } catch { return null; } })()
                : null;
            return Array.isArray(parsed) ? parsed : null;
        })();
    const generic = parseJsonObject(columns?.generic_keys);
    const settings = parseJsonObject(columns?.settings);

    const cleared: string[] = [];
    const changedColumns: string[] = [];
    const result: MenuStripResult = {
        ivr_option: options,
        generic_keys: generic,
        settings,
        changedColumns,
        changed: false,
        cleared,
    };
    if (!wanted) return result;

    if (Array.isArray(options)) {
        const before = cleared.length;
        options.forEach((row: any, index: number) => {
            if (!isObject(row) || !names(row.value, wanted)) return;
            row.value = "";
            row.type = "";
            if ("label" in row) row.label = "";
            if ("skill" in row) row.skill = "";
            if ("skill_label" in row) row.skill_label = "";
            cleared.push(`ivr_option[${index}]`);
        });
        if (cleared.length !== before) changedColumns.push("ivr_option");
    }

    if (isObject(generic)) {
        const before = cleared.length;
        for (const field of ["timeout_action", "failure_action"]) {
            const slot = generic[field];
            if (isObject(slot) && names(slot.value, wanted)) {
                emptyDestinationSlot(slot);
                /* This shape carries `status` (HANGUP / …) instead of a type
                   label; it is what the menu does when there is no
                   destination, so it is left exactly as the admin set it. */
                cleared.push(`generic_keys.${field}`);
            }
        }
        if (cleared.length !== before) changedColumns.push("generic_keys");
    }

    if (isObject(settings)) {
        const before = cleared.length;
        const hours = settings.operational_hours;
        if (isObject(hours)) {
            if (isObject(hours.closed_hour_action) && names(hours.closed_hour_action.value, wanted)) {
                emptyDestinationSlot(hours.closed_hour_action);
                cleared.push("settings.operational_hours.closed_hour_action");
            }
            if (Array.isArray(hours.holidays)) {
                hours.holidays.forEach((holiday: any, index: number) => {
                    if (!isObject(holiday) || !names(holiday.value, wanted)) return;
                    holiday.value = "";
                    if ("name" in holiday) holiday.name = "";
                    if ("value_label" in holiday) holiday.value_label = "";
                    cleared.push(`settings.operational_hours.holidays[${index}]`);
                });
            }
            stripRoutingOptions(hours, wanted, "settings.operational_hours.", cleared);
        }
        stripRoutingOptions(settings, wanted, "settings.", cleared);
        if (cleared.length !== before) changedColumns.push("settings");
    }

    result.changed = cleared.length > 0;
    return result;
}

/**
 * Take one destination out of a department's routing
 * (`<tenant>.ring_groups.forward_call_actions`).
 *
 * `failover` is the department's only fallback slot -- there is no separate
 * overflow field on a department, checked against the repository that writes
 * this column.
 */
export function stripTargetFromDepartmentRouting(
    raw: unknown,
    target: string,
): StripResult<Record<string, any> | null> {
    const wanted = String(target ?? "").trim();
    const actions = parseJsonObject(raw);
    const cleared: string[] = [];
    if (!actions || !wanted) return { value: actions, changed: false, cleared };

    const handling = actions.call_handling;
    if (isObject(handling)) {
        for (const field of ["failover", "business_hours", "closed_hours"]) {
            const slot = handling[field];
            if (isObject(slot) && names(slot.value, wanted)) {
                emptyDestinationSlot(slot);
                cleared.push(`call_handling.${field}`);
            }
        }
    }

    const hours = actions.operational_hours;
    if (isObject(hours)) {
        if (isObject(hours.closed_hour_action) && names(hours.closed_hour_action.value, wanted)) {
            emptyDestinationSlot(hours.closed_hour_action);
            cleared.push("operational_hours.closed_hour_action");
        }
        if (Array.isArray(hours.holidays)) {
            hours.holidays.forEach((holiday: any, index: number) => {
                if (!isObject(holiday) || !names(holiday.value, wanted)) return;
                holiday.value = "";
                if ("name" in holiday) holiday.name = "";
                if ("value_label" in holiday) holiday.value_label = "";
                cleared.push(`operational_hours.holidays[${index}]`);
            });
        }
        stripRoutingOptions(hours, wanted, "operational_hours.", cleared);
    }
    stripRoutingOptions(actions, wanted, "", cleared);

    return { value: actions, changed: cleared.length > 0, cleared };
}

/**
 * Take one destination out of ANOTHER contact centre's settings
 * (Mongo `queues.settings`).
 *
 * `after_max_wait_time` is the queue's timeout destination and is the nearest
 * thing a queue has to an overflow. `media.no_agent_available` and
 * `media.all_agent_busy` are sound files, not destinations, and are left
 * alone -- clearing them would silence a greeting to fix a route.
 */
export function stripTargetFromQueueSettings(
    raw: unknown,
    target: string,
): StripResult<Record<string, any> | null> {
    const wanted = String(target ?? "").trim();
    const settings = parseJsonObject(raw);
    const cleared: string[] = [];
    if (!settings || !wanted) return { value: settings, changed: false, cleared };

    const hours = settings.operational_hours;
    if (isObject(hours)) {
        for (const field of ["closed_hour_action", "holidays_action"]) {
            const slot = hours[field];
            if (isObject(slot) && names(slot.value, wanted)) {
                emptyDestinationSlot(slot);
                cleared.push(`operational_hours.${field}`);
            }
        }
        if (Array.isArray(hours.holidays)) {
            hours.holidays.forEach((holiday: any, index: number) => {
                if (!isObject(holiday) || !names(holiday.value, wanted)) return;
                holiday.value = "";
                if ("name" in holiday) holiday.name = "";
                if ("value_label" in holiday) holiday.value_label = "";
                cleared.push(`operational_hours.holidays[${index}]`);
            });
        }
        stripRoutingOptions(hours, wanted, "operational_hours.", cleared);
    }

    const after = settings?.ring_strategy?.max_wait_time?.after_max_wait_time;
    if (isObject(after) && names(after.value, wanted)) {
        emptyDestinationSlot(after);
        cleared.push("ring_strategy.max_wait_time.after_max_wait_time");
    }

    stripRoutingOptions(settings, wanted, "", cleared);

    return { value: settings, changed: cleared.length > 0, cleared };
}

/** One line per store, for the log and for the reply the screen can show. */
export interface QueueCleanupReport {
    numbers: { uuid: string; cleared: string[] }[];
    menus: { uuid: string; cleared: string[] }[];
    departments: { uuid: string; cleared: string[] }[];
    queues: { id: string; cleared: string[] }[];
}

export const emptyCleanupReport = (): QueueCleanupReport => ({
    numbers: [],
    menus: [],
    departments: [],
    queues: [],
});

export const countCleanup = (report: QueueCleanupReport): number =>
    report.numbers.length + report.menus.length + report.departments.length + report.queues.length;

/* A tenant database name goes into SQL as an IDENTIFIER, and an identifier
   cannot be a bound parameter. It comes from the signed-in company's row, not
   from the request body, but it is checked anyway: one bad character here
   would be an injection, and the check costs nothing. */
export const isSafeSchemaName = (name: unknown): boolean =>
    typeof name === "string" && /^[A-Za-z0-9_]{1,64}$/.test(name);
