"use strict";
/* The primitives every "empty the slots that named this thing" job shares.
 *
 * They were inside helpers/removalRouting.ts, which is a file the LIVE dist
 * already carries and which the C7 and D6 patches depend on. The queue
 * clean-up needs the same primitives, and a dist patch that rewrote
 * removalRouting.js to get at them would change the person-delete path as a
 * side effect of fixing the queue-delete path. Moving them here instead means
 * the queue patch only ADDS files and touches nothing that already runs.
 *
 * removalRouting.ts re-exports all of these, so nothing that imports from it
 * has to change.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.isObject = exports.slotNames = exports.targetOf = exports.MENU_SKILL_SEPARATOR = void 0;
exports.parseJsonObject = parseJsonObject;
exports.emptyDestinationSlot = emptyDestinationSlot;
exports.emptyHoliday = emptyHoliday;
exports.stripRoutingOptions = stripRoutingOptions;
/* A destination can carry a skill after the target: "<uuid>~<skill id>". The
   switch splits on the FIRST separator and only the head is the destination
   (split_menu_skill in dialplan_service.py). Comparing the whole string would
   miss those rows -- 2 of the 6 live menu keys that name a queue use it. */
exports.MENU_SKILL_SEPARATOR = "~";
const targetOf = (slotValue) => {
    const text = String(slotValue !== null && slotValue !== void 0 ? slotValue : "").trim();
    const at = text.indexOf(exports.MENU_SKILL_SEPARATOR);
    return at < 0 ? text : text.slice(0, at).trim();
};
exports.targetOf = targetOf;
const slotNames = (slotValue, target) => (0, exports.targetOf)(slotValue) !== "" && (0, exports.targetOf)(slotValue) === target;
exports.slotNames = slotNames;
const isObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);
exports.isObject = isObject;
function parseJsonObject(raw) {
    if ((0, exports.isObject)(raw))
        return raw;
    if (typeof raw !== "string" || !raw.trim())
        return null;
    try {
        const parsed = JSON.parse(raw);
        return (0, exports.isObject)(parsed) ? parsed : null;
    }
    catch (_a) {
        return null;
    }
}
/** Empty a destination slot in place, keeping keys the screens expect. */
function emptyDestinationSlot(slot) {
    slot.type = "";
    slot.value = "";
    if ("label" in slot)
        slot.label = "";
    if ("name" in slot)
        slot.name = "";
    if ("extension" in slot)
        delete slot.extension;
    if ("value_label" in slot)
        slot.value_label = "";
    if ("type_label" in slot)
        slot.type_label = "";
    if ("personal" in slot)
        slot.personal = false;
}
/** A holiday's target, which is a bare value rather than a {type,value} slot. */
function emptyHoliday(holiday) {
    holiday.value = "";
    if ("name" in holiday)
        holiday.name = "";
    if ("value_label" in holiday)
        holiday.value_label = "";
}
/**
 * The C13 open/closed pair, emptied in place wherever it is carried.
 *
 * `routing_options` sits beside the old routing on a number, on a department
 * and on a contact centre, and each half can name a destination twice --
 * `menu` and `fallback`. It is read DEFENSIVELY on purpose: C13 is not
 * deployed, the field is absent from every live record today, and there is
 * deliberately no server-side schema for it. A half that is missing, empty or
 * the wrong type is skipped. Nothing is invented and nothing is created.
 */
function stripRoutingOptions(container, target, path, cleared) {
    const options = container === null || container === void 0 ? void 0 : container.routing_options;
    if (!(0, exports.isObject)(options))
        return;
    for (const half of ["open", "closed"]) {
        const branch = options[half];
        if (!(0, exports.isObject)(branch))
            continue;
        for (const field of ["menu", "fallback"]) {
            const slot = branch[field];
            if ((0, exports.isObject)(slot) && (0, exports.slotNames)(slot.value, target)) {
                emptyDestinationSlot(slot);
                cleared.push(`${path}routing_options.${half}.${field}`);
            }
        }
        /* operators[] holds bare extension strings, not {type,value} slots. */
        if (Array.isArray(branch.operators)) {
            const before = branch.operators.length;
            branch.operators = branch.operators.filter((who) => (0, exports.targetOf)(who) !== target);
            if (branch.operators.length !== before) {
                cleared.push(`${path}routing_options.${half}.operators`);
            }
        }
    }
}
