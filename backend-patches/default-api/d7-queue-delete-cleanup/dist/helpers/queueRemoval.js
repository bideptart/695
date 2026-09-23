"use strict";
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
Object.defineProperty(exports, "__esModule", { value: true });
exports.isSafeSchemaName = exports.countCleanup = exports.emptyCleanupReport = void 0;
exports.stripTargetFromMenu = stripTargetFromMenu;
exports.stripTargetFromDepartmentRouting = stripTargetFromDepartmentRouting;
exports.stripTargetFromQueueSettings = stripTargetFromQueueSettings;
/* From routingSlots, not from removalRouting: the queue clean-up ships as NEW
   dist files and must not make a dist patch rewrite a file the person delete
   and the menu delete already run. */
const routingSlots_1 = require("./routingSlots");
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
function stripTargetFromMenu(columns, target) {
    const wanted = String(target !== null && target !== void 0 ? target : "").trim();
    const options = Array.isArray(columns === null || columns === void 0 ? void 0 : columns.ivr_option)
        ? columns.ivr_option
        : (() => {
            const parsed = typeof (columns === null || columns === void 0 ? void 0 : columns.ivr_option) === "string"
                ? (() => { try {
                    return JSON.parse(columns.ivr_option);
                }
                catch (_a) {
                    return null;
                } })()
                : null;
            return Array.isArray(parsed) ? parsed : null;
        })();
    const generic = (0, routingSlots_1.parseJsonObject)(columns === null || columns === void 0 ? void 0 : columns.generic_keys);
    const settings = (0, routingSlots_1.parseJsonObject)(columns === null || columns === void 0 ? void 0 : columns.settings);
    const cleared = [];
    const changedColumns = [];
    const result = {
        ivr_option: options,
        generic_keys: generic,
        settings,
        changedColumns,
        changed: false,
        cleared,
    };
    if (!wanted)
        return result;
    if (Array.isArray(options)) {
        const before = cleared.length;
        options.forEach((row, index) => {
            if (!(0, routingSlots_1.isObject)(row) || !(0, routingSlots_1.slotNames)(row.value, wanted))
                return;
            row.value = "";
            row.type = "";
            if ("label" in row)
                row.label = "";
            if ("skill" in row)
                row.skill = "";
            if ("skill_label" in row)
                row.skill_label = "";
            cleared.push(`ivr_option[${index}]`);
        });
        if (cleared.length !== before)
            changedColumns.push("ivr_option");
    }
    if ((0, routingSlots_1.isObject)(generic)) {
        const before = cleared.length;
        for (const field of ["timeout_action", "failure_action"]) {
            const slot = generic[field];
            if ((0, routingSlots_1.isObject)(slot) && (0, routingSlots_1.slotNames)(slot.value, wanted)) {
                (0, routingSlots_1.emptyDestinationSlot)(slot);
                /* This shape carries `status` (HANGUP / …) instead of a type
                   label; it is what the menu does when there is no
                   destination, so it is left exactly as the admin set it. */
                cleared.push(`generic_keys.${field}`);
            }
        }
        if (cleared.length !== before)
            changedColumns.push("generic_keys");
    }
    if ((0, routingSlots_1.isObject)(settings)) {
        const before = cleared.length;
        const hours = settings.operational_hours;
        if ((0, routingSlots_1.isObject)(hours)) {
            if ((0, routingSlots_1.isObject)(hours.closed_hour_action) && (0, routingSlots_1.slotNames)(hours.closed_hour_action.value, wanted)) {
                (0, routingSlots_1.emptyDestinationSlot)(hours.closed_hour_action);
                cleared.push("settings.operational_hours.closed_hour_action");
            }
            if (Array.isArray(hours.holidays)) {
                hours.holidays.forEach((holiday, index) => {
                    if (!(0, routingSlots_1.isObject)(holiday) || !(0, routingSlots_1.slotNames)(holiday.value, wanted))
                        return;
                    (0, routingSlots_1.emptyHoliday)(holiday);
                    cleared.push(`settings.operational_hours.holidays[${index}]`);
                });
            }
            (0, routingSlots_1.stripRoutingOptions)(hours, wanted, "settings.operational_hours.", cleared);
        }
        (0, routingSlots_1.stripRoutingOptions)(settings, wanted, "settings.", cleared);
        if (cleared.length !== before)
            changedColumns.push("settings");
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
function stripTargetFromDepartmentRouting(raw, target) {
    const wanted = String(target !== null && target !== void 0 ? target : "").trim();
    const actions = (0, routingSlots_1.parseJsonObject)(raw);
    const cleared = [];
    if (!actions || !wanted)
        return { value: actions, changed: false, cleared };
    const handling = actions.call_handling;
    if ((0, routingSlots_1.isObject)(handling)) {
        for (const field of ["failover", "business_hours", "closed_hours"]) {
            const slot = handling[field];
            if ((0, routingSlots_1.isObject)(slot) && (0, routingSlots_1.slotNames)(slot.value, wanted)) {
                (0, routingSlots_1.emptyDestinationSlot)(slot);
                cleared.push(`call_handling.${field}`);
            }
        }
    }
    const hours = actions.operational_hours;
    if ((0, routingSlots_1.isObject)(hours)) {
        if ((0, routingSlots_1.isObject)(hours.closed_hour_action) && (0, routingSlots_1.slotNames)(hours.closed_hour_action.value, wanted)) {
            (0, routingSlots_1.emptyDestinationSlot)(hours.closed_hour_action);
            cleared.push("operational_hours.closed_hour_action");
        }
        if (Array.isArray(hours.holidays)) {
            hours.holidays.forEach((holiday, index) => {
                if (!(0, routingSlots_1.isObject)(holiday) || !(0, routingSlots_1.slotNames)(holiday.value, wanted))
                    return;
                (0, routingSlots_1.emptyHoliday)(holiday);
                cleared.push(`operational_hours.holidays[${index}]`);
            });
        }
        (0, routingSlots_1.stripRoutingOptions)(hours, wanted, "operational_hours.", cleared);
    }
    (0, routingSlots_1.stripRoutingOptions)(actions, wanted, "", cleared);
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
function stripTargetFromQueueSettings(raw, target) {
    var _a, _b;
    const wanted = String(target !== null && target !== void 0 ? target : "").trim();
    const settings = (0, routingSlots_1.parseJsonObject)(raw);
    const cleared = [];
    if (!settings || !wanted)
        return { value: settings, changed: false, cleared };
    const hours = settings.operational_hours;
    if ((0, routingSlots_1.isObject)(hours)) {
        for (const field of ["closed_hour_action", "holidays_action"]) {
            const slot = hours[field];
            if ((0, routingSlots_1.isObject)(slot) && (0, routingSlots_1.slotNames)(slot.value, wanted)) {
                (0, routingSlots_1.emptyDestinationSlot)(slot);
                cleared.push(`operational_hours.${field}`);
            }
        }
        if (Array.isArray(hours.holidays)) {
            hours.holidays.forEach((holiday, index) => {
                if (!(0, routingSlots_1.isObject)(holiday) || !(0, routingSlots_1.slotNames)(holiday.value, wanted))
                    return;
                (0, routingSlots_1.emptyHoliday)(holiday);
                cleared.push(`operational_hours.holidays[${index}]`);
            });
        }
        (0, routingSlots_1.stripRoutingOptions)(hours, wanted, "operational_hours.", cleared);
    }
    const after = (_b = (_a = settings === null || settings === void 0 ? void 0 : settings.ring_strategy) === null || _a === void 0 ? void 0 : _a.max_wait_time) === null || _b === void 0 ? void 0 : _b.after_max_wait_time;
    if ((0, routingSlots_1.isObject)(after) && (0, routingSlots_1.slotNames)(after.value, wanted)) {
        (0, routingSlots_1.emptyDestinationSlot)(after);
        cleared.push("ring_strategy.max_wait_time.after_max_wait_time");
    }
    (0, routingSlots_1.stripRoutingOptions)(settings, wanted, "", cleared);
    return { value: settings, changed: cleared.length > 0, cleared };
}
const emptyCleanupReport = () => ({
    numbers: [],
    menus: [],
    departments: [],
    queues: [],
});
exports.emptyCleanupReport = emptyCleanupReport;
const countCleanup = (report) => report.numbers.length + report.menus.length + report.departments.length + report.queues.length;
exports.countCleanup = countCleanup;
/* A tenant database name goes into SQL as an IDENTIFIER, and an identifier
   cannot be a bound parameter. It comes from the signed-in company's row, not
   from the request body, but it is checked anyway: one bad character here
   would be an injection, and the check costs nothing. */
const isSafeSchemaName = (name) => typeof name === "string" && /^[A-Za-z0-9_]{1,64}$/.test(name);
exports.isSafeSchemaName = isSafeSchemaName;
