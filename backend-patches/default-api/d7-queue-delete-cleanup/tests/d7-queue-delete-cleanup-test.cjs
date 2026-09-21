#!/usr/bin/env node
/* D7 -- deleting a CONTACT CENTRE must empty the slots that named it.
 *
 * The opposite defect to C7 and D6. Those deletes destroyed too much; this
 * one cleaned up NOTHING. campaign-api's QueueRepository.delete is a
 * `findOneAndDelete` on the Mongo `queues` collection and stops there, so
 * every number, menu key and fallback that named the queue was left pointing
 * at an id that no longer resolves.
 *
 * Measured on 104.194.8.181, SELECT/find only, 21 Sep 2026:
 *   4 live numbers name a queue (control: 36 name an extension)
 *   6 of 40 menus have a key naming a queue (control: 19 name an extension),
 *   and 3 of those keys ALREADY point at a queue that has been deleted.
 *
 * WHAT THIS IS. It lifts the REAL `removeCallQueue` out of the real
 * controller and the REAL clean-up out of the real service, compiles them,
 * and RUNS them against an in-memory fixture shaped like the live rows.
 *
 * It is NOT a live proof. It does not touch 181 and deletes nothing.
 *
 * THE CONTROL. The last section runs the PRE-FIX `removeCallQueue` -- read
 * from git at the commit before the fix, or from the twin in expected/ --
 * through the same harness and REQUIRES the dangling reference to survive.
 * If the harness cannot reproduce the defect, it cannot prove the fix.
 *
 *   node backend-patches/default-api/d7-queue-delete-cleanup/tests/d7-queue-delete-cleanup-test.cjs
 *
 * Exit 0 = pass. 1 = a case failed. 2 = the harness could not run.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const SHIPPED = path.resolve(__dirname, "..");
const REPO = process.env.DEFAULT_API_REPO || "";
const BASE_REF = process.env.D7_BASE_REF || "8c7ef54";

const TS_CANDIDATES = [
    REPO ? path.join(REPO, "node_modules/typescript") : null,
    "typescript",
    "/home/ucaas/UCAAS/mcm-repos/default-api/node_modules/typescript",
    process.env.TS_PATH,
].filter(Boolean);
let ts = null;
for (const candidate of TS_CANDIDATES) {
    try { ts = require(candidate); break; } catch (e) { /* try the next */ }
}
if (!ts) {
    console.error("HARNESS: cannot load typescript. Tried:\n  " + TS_CANDIDATES.join("\n  "));
    process.exit(2);
}

const pick = (relative) => {
    const fromRepo = REPO ? path.join(REPO, relative) : "";
    return fromRepo && fs.existsSync(fromRepo) ? fromRepo : path.join(SHIPPED, relative);
};

function extractMethod(source, name) {
    const sigAt = source.indexOf("public async " + name + "(");
    if (sigAt < 0) return null;
    const open = source.indexOf("{", sigAt);
    if (open < 0) return null;
    let depth = 0, i = open;
    while (i < source.length) {
        const c = source[i], n = source[i + 1];
        if (c === "/" && n === "/") { i = source.indexOf("\n", i); if (i < 0) break; continue; }
        if (c === "/" && n === "*") { i = source.indexOf("*/", i) + 2; continue; }
        if (c === '"' || c === "'" || c === "`") {
            const q = c; i++;
            while (i < source.length && source[i] !== q) { if (source[i] === "\\") i++; i++; }
            i++; continue;
        }
        if (c === "{") depth++;
        else if (c === "}") { depth--; if (depth === 0) return source.slice(sigAt, i + 1); }
        i++;
    }
    return null;
}

/* The real modules, compiled from the real .ts, not re-implemented. The `@/`
   imports are answered from the modules already built here, so the service
   under test is the shipped one and not a copy of it. */
const built = {};
function compileTs(file, shim) {
    const js = ts.transpileModule(fs.readFileSync(file, "utf8"), {
        compilerOptions: { target: ts.ScriptTarget.ES2019, module: ts.ModuleKind.CommonJS },
        fileName: path.basename(file),
    }).outputText;
    const mod = { exports: {} };
    const need = (id) => (shim && Object.prototype.hasOwnProperty.call(shim, id) ? shim[id] : require(id));
    new Function("module", "exports", "require", js)(mod, mod.exports, need);
    return mod.exports;
}

const world = { order: [], writes: 0 };

built.routingSlots = compileTs(pick("src/helpers/routingSlots.ts"));
built.removalRouting = compileTs(pick("src/helpers/removalRouting.ts"), {
    "./routingSlots": built.routingSlots,
});
built.queueRemoval = compileTs(pick("src/helpers/queueRemoval.ts"), {
    "./routingSlots": built.routingSlots,
});

/* ------------------------------------------------------------------- fixture */

const COMPANY = "cmp-aaaaaaaa";
const OTHER_COMPANY = "cmp-bbbbbbbb";
const TENANT = "mcm_1789463620315";
/* Queues are 24-hex Mongo ObjectIds, not the 36-char uuids menus and
   departments use. One matcher for both would be wrong. */
const QUEUE = "6aad02447adc63677419db93";
const OTHER_QUEUE = "6aad07ec7adc6367741cf84f";
const SKILL = "6aacd59d7adc636774030659";

const numberRouting = (type, value) => ({
    media: { welcome_greeting: { media_uuid: "media-hello" }, hold_music: { media_uuid: "media-hold" } },
    did_info: { label: "Main line", bought_at: "2026-02-02" },
    condition: {
        operational_hours: {
            enabled: true,
            weekly: [{ day: "mon", from: "09:00", to: "17:00" }],
            closed_hour_action: { type: "", value: "" },
            holidays: [{ name: "New Year", from: "2027-01-01", to: "2027-01-01", value: "" }],
        },
    },
    geo_routes: [{ country: "US", value: "1000" }],
    call_handling: { business_hours: { type, value, label: "Support", name: "Support" } },
});

const closedHoursTo = (type, value) => {
    const actions = numberRouting("EXTENSION", "1001");
    actions.condition.operational_hours.closed_hour_action = { type, value, label: "Support" };
    return actions;
};

/* The C13 shape, verbatim from the switch package's README. Not deployed and
   absent from every live record; carried here so the defensive read is
   exercised rather than assumed. */
const withRoutingOptions = () => {
    const actions = numberRouting("EXTENSION", "1002");
    actions.routing_options = {
        open: {
            first_action: "MENU",
            menu: { type: "QUEUE", value: QUEUE, label: "Support" },
            operators: ["101", "102"],
            ring_strategy: "ring_all",
            fallback: { type: "VOICEMAIL", value: "900", label: "Mailbox" },
        },
        closed: {
            first_action: "MENU",
            menu: { type: "IVR", value: "ivr-night", label: "Night menu" },
            operators: [],
            fallback: { type: "QUEUE", value: QUEUE, label: "Support" },
        },
        holidays_follow: "closed",
    };
    return actions;
};

const freshWorld = () => ({
    order: [],
    writes: 0,
    did_numbers: [
        { uuid: "n1", company_uuid: COMPANY, deleted_at: null, forward_call_actions: JSON.stringify(numberRouting("QUEUE", QUEUE)) },
        { uuid: "n2", company_uuid: COMPANY, deleted_at: null, forward_call_actions: JSON.stringify(closedHoursTo("QUEUE", QUEUE)) },
        { uuid: "n3", company_uuid: COMPANY, deleted_at: null, forward_call_actions: JSON.stringify(numberRouting("QUEUE", OTHER_QUEUE)) },
        { uuid: "n4", company_uuid: COMPANY, deleted_at: null, forward_call_actions: JSON.stringify(numberRouting("EXTENSION", "1001")) },
        { uuid: "n5", company_uuid: OTHER_COMPANY, deleted_at: null, forward_call_actions: JSON.stringify(numberRouting("QUEUE", QUEUE)) },
        { uuid: "n6", company_uuid: COMPANY, deleted_at: "2026-01-01", forward_call_actions: JSON.stringify(numberRouting("QUEUE", QUEUE)) },
        { uuid: "n7", company_uuid: COMPANY, deleted_at: null, forward_call_actions: JSON.stringify(withRoutingOptions()) },
    ],
    ivrs: [
        {
            uuid: "ivr-1",
            /* Key 3 is the live tilde form: the queue and the skill it asks for. */
            ivr_option: JSON.stringify([
                { key: 1, type: "EXTENSION", value: "1001", label: "Reception" },
                { key: 3, type: "QUEUE", value: `${QUEUE}${"~"}${SKILL}`, label: "Support", skill: SKILL, skill_label: "Language - english" },
                { key: 4, type: "QUEUE", value: OTHER_QUEUE, label: "Sales" },
            ]),
            generic_keys: JSON.stringify({
                enabled: false,
                press_hash: "Return to Previous Menu",
                failure_action: { type: "QUEUE", label: "Support", value: QUEUE, status: "HANGUP" },
                timeout_action: { type: "", label: "", value: "", status: "HANGUP" },
                keyboard_shortcuts: "default",
            }),
            settings: JSON.stringify({ greeting: "media-welcome", operational_hours: { closed_hour_action: { type: "QUEUE", value: QUEUE, value_label: "Support" } } }),
        },
        {
            uuid: "ivr-2",
            ivr_option: JSON.stringify([{ key: 1, type: "QUEUE", value: OTHER_QUEUE, label: "Sales" }]),
            generic_keys: JSON.stringify({ press_hash: "Return to Previous Menu" }),
            settings: JSON.stringify({ greeting: "media-other" }),
        },
    ],
    ring_groups: [
        {
            uuid: "dep-1",
            forward_call_actions: JSON.stringify({
                call_handling: { failover: { type: "QUEUE", value: QUEUE, label: "Support", name: "Support" } },
                operational_hours: { weekly: [{ day: "mon" }], closed_hour_action: { type: "EXTENSION", value: "1001" } },
            }),
        },
        {
            uuid: "dep-2",
            forward_call_actions: JSON.stringify({
                call_handling: { failover: { type: "EXTENSION", value: "1009", label: "Ops" } },
            }),
        },
    ],
    queues: [
        {
            _id: OTHER_QUEUE, company_uuid: COMPANY,
            settings: {
                wrapup_time: 30,
                media: { no_agent_available: { enabled: true, value: "media-sorry" } },
                operational_hours: { weekly: [{ day: "mon" }], closed_hour_action: { type: "QUEUE", value: QUEUE, label: "Support" } },
                ring_strategy: { max_wait_time: { seconds: 120, after_max_wait_time: { type: "QUEUE", value: QUEUE, name: "Support" } } },
            },
        },
        /* The queue being deleted names ITSELF in a slot. It must be skipped,
           or the clean-up would write to a row it is about to remove. */
        { _id: QUEUE, company_uuid: COMPANY, settings: { operational_hours: { closed_hour_action: { type: "QUEUE", value: QUEUE } } } },
        { _id: "6aa926a964593f8484defe3a", company_uuid: OTHER_COMPANY, settings: { operational_hours: { closed_hour_action: { type: "QUEUE", value: QUEUE } } } },
    ],
});

/* ---------------------------------------------------------------- the stores */

const likeNeedle = (value) => String(value || "").replace(/%/g, "");

function makeSequelize(w) {
    return {
        query: async (sql, options) => {
            const text = String(sql).replace(/\s+/g, " ").trim();
            const r = (options && options.replacements) || {};
            if (/^SELECT uuid, forward_call_actions FROM did_numbers/i.test(text)) {
                w.order.push("read:numbers");
                return w.did_numbers.filter((row) =>
                    row.company_uuid === r.company_uuid && !row.deleted_at && row.forward_call_actions
                    && String(row.forward_call_actions).includes(likeNeedle(r.needle)))
                    .map((row) => ({ uuid: row.uuid, forward_call_actions: row.forward_call_actions }));
            }
            if (/^UPDATE did_numbers SET forward_call_actions = :forward_call_actions/i.test(text)) {
                w.order.push("write:numbers"); w.writes++;
                const row = w.did_numbers.find((d) => d.uuid === r.uuid && d.company_uuid === r.company_uuid && !d.deleted_at);
                if (row) row.forward_call_actions = r.forward_call_actions;
                return [1];
            }
            if (/^SELECT .*`ivrs` WHERE/i.test(text)) {
                w.order.push("read:menus");
                if (!text.includes("`" + TENANT + "`")) throw new Error("HARNESS: wrong tenant schema -> " + text.slice(0, 120));
                /* No deleted_at here: not one of the 83 tenant schemas on
                   104.194.8.181 has that column on `ivrs`, so naming it would
                   make the real query throw. The stub is shaped like the real
                   table, including its absence. */
                if (/deleted_at/i.test(text)) throw new Error("HARNESS: ivrs has no deleted_at column on 181");
                return w.ivrs.filter((row) => [row.ivr_option, row.generic_keys, row.settings]
                    .some((column) => String(column || "").includes(likeNeedle(r.needle))));
            }
            if (/^UPDATE `[^`]+`\.`ivrs` SET/i.test(text)) {
                w.order.push("write:menus"); w.writes++;
                if (/deleted_at/i.test(text)) throw new Error("HARNESS: ivrs has no deleted_at column on 181");
                const row = w.ivrs.find((d) => d.uuid === r.uuid);
                if (row) for (const column of ["ivr_option", "generic_keys", "settings"]) {
                    if (r[column] !== undefined) row[column] = r[column];
                }
                return [1];
            }
            if (/^SELECT .*`ring_groups` WHERE/i.test(text)) {
                w.order.push("read:departments");
                if (/deleted_at/i.test(text)) throw new Error("HARNESS: ring_groups has no deleted_at column on 181");
                return w.ring_groups.filter((row) => row.forward_call_actions
                    && String(row.forward_call_actions).includes(likeNeedle(r.needle)));
            }
            if (/^UPDATE `[^`]+`\.`ring_groups` SET/i.test(text)) {
                w.order.push("write:departments"); w.writes++;
                if (/deleted_at/i.test(text)) throw new Error("HARNESS: ring_groups has no deleted_at column on 181");
                const row = w.ring_groups.find((d) => d.uuid === r.uuid);
                if (row) row.forward_call_actions = r.forward_call_actions;
                return [1];
            }
            throw new Error("HARNESS: unexpected query -> " + text.slice(0, 160));
        },
    };
}

function makeQueueModel(w) {
    return {
        find: (filter) => ({
            select: () => ({
                lean: async () => {
                    w.order.push("read:queues");
                    const ne = filter && filter._id && filter._id.$ne;
                    return w.queues
                        .filter((q) => q.company_uuid === filter.company_uuid && q._id !== ne)
                        .map((q) => ({ _id: q._id, settings: JSON.parse(JSON.stringify(q.settings)) }));
                },
            }),
        }),
        updateOne: async (filter, update) => {
            w.order.push("write:queues"); w.writes++;
            const row = w.queues.find((q) => q._id === filter._id);
            if (row) row.settings = update.$set.settings;
            return { acknowledged: true };
        },
    };
}

/* --------------------------------------------------------------- the handler */

function buildCleanup(w) {
    return compileTs(pick("src/services/QueueReferenceCleanup.ts"), {
        "@/config/database": { sequelize: makeSequelize(w) },
        "@/models/QueueModel": { default: makeQueueModel(w) },
        "@/helpers/queueRemoval": built.queueRemoval,
        "@/helpers/removalRouting": built.removalRouting,
        sequelize: { QueryTypes: { SELECT: "SELECT", UPDATE: "UPDATE" } },
    });
}

function makeController(methodText, w, cleanup) {
    const wrapper = `
class __Base {}
class CampaignApiError extends Error {}
const CampaignApiService = { callCampaignApi: async () => { __fx.w.order.push("delete:queue"); __fx.w.deleted = true; return { data: { success: true } }; } };
class ResponseModel { constructor(body) { Object.assign(this, body); } }
const cleanUpQueueReferences = __fx.cleanup ? __fx.cleanup.cleanUpQueueReferences : async () => __fx.report();
const countCleanup = __fx.count;
class __Ctrl extends __Base {
${methodText}
}
module.exports = { Ctrl: __Ctrl };
`;
    const js = ts.transpileModule(wrapper, {
        compilerOptions: { target: ts.ScriptTarget.ES2019, module: ts.ModuleKind.CommonJS },
        fileName: "harness.ts",
    }).outputText;
    const mod = { exports: {} };
    const fx = {
        w, cleanup,
        count: built.queueRemoval.countCleanup,
        report: built.queueRemoval.emptyCleanupReport,
    };
    new Function("module", "exports", "require", "__fx", js)(mod, mod.exports, require, fx);
    return new mod.exports.Ctrl();
}

async function callRemove(ctrl) {
    let out = null;
    const res = { status: () => ({ json: (b) => { out = b; return b; }, send: (b) => { out = b; return b; } }) };
    await ctrl.removeCallQueue(
        { auth: { company_uuid: COMPANY, db_name: TENANT }, body: { uuid: QUEUE } },
        res,
    );
    return out;
}

const num = (w, uuid) => w.did_numbers.find((r) => r.uuid === uuid);
const parse = (raw) => { try { return raw == null ? null : (typeof raw === "string" ? JSON.parse(raw) : raw); } catch (e) { return null; } };

let pass = 0, fail = 0;
const check = (name, cond, detail) => {
    if (cond) { pass++; console.log("  ok   " + name); }
    else { fail++; console.log("  FAIL " + name + (detail ? "  -> " + detail : "")); }
};

/* --------------------------------------------------------------------- cases */

(async () => {
    const controller = pick("src/controllers/CallQueue/CallQueueControllerNew.ts");
    const methodText = extractMethod(fs.readFileSync(controller, "utf8"), "removeCallQueue");
    if (!methodText) { console.error("HARNESS: could not extract removeCallQueue"); process.exit(2); }

    console.log("D7 -- deleting a contact centre empties the slots that named it");
    console.log("controller : " + controller);
    console.log("");

    const w = freshWorld();
    await callRemove(makeController(methodText, w, buildCleanup(w)));

    console.log("NUMBERS");
    const n1 = parse(num(w, "n1").forward_call_actions);
    check("1  the slot that named the queue is emptied",
        n1.call_handling.business_hours.type === "" && n1.call_handling.business_hours.value === "",
        JSON.stringify(n1.call_handling.business_hours));
    check("1  the record is NOT null", num(w, "n1").forward_call_actions !== null);
    /* Read defensively on purpose: a mutant that throws the greeting away must
       be reported as a FAILING CASE, not as a harness crash. */
    check("2  the welcome greeting survives", n1?.media?.welcome_greeting?.media_uuid === "media-hello");
    check("2  the hold music survives", n1?.media?.hold_music?.media_uuid === "media-hold");
    check("2  opening hours survive", n1?.condition?.operational_hours?.weekly?.length === 1);
    check("2  the holiday survives", n1?.condition?.operational_hours?.holidays?.[0]?.name === "New Year");
    check("2  geographic routing survives", n1?.geo_routes?.length === 1);
    const n2 = parse(num(w, "n2").forward_call_actions);
    check("3  a CLOSED-HOURS slot naming the queue is emptied too",
        n2.condition.operational_hours.closed_hour_action.value === "");
    check("3  and that number keeps its daytime extension",
        n2.call_handling.business_hours.value === "1001");
    check("4  a number on a DIFFERENT queue is untouched",
        parse(num(w, "n3").forward_call_actions).call_handling.business_hours.value === OTHER_QUEUE);
    check("4  a number on a person is untouched",
        parse(num(w, "n4").forward_call_actions).call_handling.business_hours.value === "1001");
    check("5  another company's number with the same queue id is untouched",
        parse(num(w, "n5").forward_call_actions).call_handling.business_hours.value === QUEUE);
    check("5  a soft-deleted row is left alone",
        parse(num(w, "n6").forward_call_actions).call_handling.business_hours.value === QUEUE);

    console.log("");
    console.log("THE C13 routing_options PAIR (not deployed; read defensively)");
    const n7 = parse(num(w, "n7").forward_call_actions);
    check("6  routing_options.open.menu naming the queue is emptied",
        n7.routing_options.open.menu.value === "" && n7.routing_options.open.menu.type === "");
    check("6  routing_options.closed.fallback naming the queue is emptied",
        n7.routing_options.closed.fallback.value === "");
    check("6  the closed half's MENU, which names something else, survives",
        n7.routing_options.closed.menu.value === "ivr-night");
    check("6  the open half's operators survive", n7.routing_options.open.operators.length === 2);
    check("6  holidays_follow is untouched", n7.routing_options.holidays_follow === "closed");

    console.log("");
    console.log("MENU KEYS");
    const menu = w.ivrs.find((m) => m.uuid === "ivr-1");
    const options = parse(menu.ivr_option);
    check("7  the tilde form '<queue id>~<skill id>' IS matched and emptied",
        options[1].value === "" && options[1].type === "",
        "a whole-string compare misses this; 2 of the 6 live menu keys use it");
    check("7  its skill goes with it", options[1].skill === "");
    check("7  the key number itself survives, because the greeting says it out loud",
        options[1].key === 3);
    check("8  a key on a different queue is untouched", options[2].value === OTHER_QUEUE);
    check("8  a key on a person is untouched", options[0].value === "1001");
    const generic = parse(menu.generic_keys);
    check("9  generic_keys.failure_action naming the queue is emptied", generic.failure_action.value === "");
    check("9  and the rest of generic_keys survives",
        generic.press_hash === "Return to Previous Menu" && generic.keyboard_shortcuts === "default");
    const settings = parse(menu.settings);
    check("10 settings.operational_hours.closed_hour_action is emptied",
        settings.operational_hours.closed_hour_action.value === "");
    check("10 the menu's greeting survives", settings.greeting === "media-welcome");
    check("11 a menu that never named this queue is untouched",
        parse(w.ivrs.find((m) => m.uuid === "ivr-2").ivr_option)[0].value === OTHER_QUEUE);

    console.log("");
    console.log("DEPARTMENT AND OTHER QUEUE FALLBACKS");
    const dep = parse(w.ring_groups.find((d) => d.uuid === "dep-1").forward_call_actions);
    check("12 the department's failover naming the queue is emptied", dep.call_handling.failover.value === "");
    check("12 its hours survive", dep.operational_hours.weekly.length === 1);
    check("12 its closed-hours extension survives", dep.operational_hours.closed_hour_action.value === "1001");
    check("12 a department that never named it is untouched",
        parse(w.ring_groups.find((d) => d.uuid === "dep-2").forward_call_actions).call_handling.failover.value === "1009");
    const other = w.queues.find((q) => q._id === OTHER_QUEUE).settings;
    check("13 another queue's closed-hours slot is emptied", other.operational_hours.closed_hour_action.value === "");
    check("13 its timeout destination is emptied too",
        other.ring_strategy.max_wait_time.after_max_wait_time.value === "");
    check("13 its wrap-up time survives", other.wrapup_time === 30);
    check("13 its 'nobody available' GREETING survives -- a sound file is not a destination",
        other.media.no_agent_available.value === "media-sorry");
    check("14 another COMPANY's queue naming the same id is untouched",
        w.queues.find((q) => q.company_uuid === OTHER_COMPANY).settings.operational_hours.closed_hour_action.value === QUEUE);
    check("14 the queue being deleted is not written to itself",
        w.order.filter((o) => o === "write:queues").length === 1);

    console.log("");
    console.log("THE ORDER, AND WHAT IT BUYS");
    check("15 every READ happened before every WRITE",
        Math.max(...w.order.map((o, i) => (o.startsWith("read:") ? i : -1)))
        < Math.min(...w.order.map((o, i) => (o.startsWith("write:") ? i : Infinity))),
        "order was [" + w.order.join(", ") + "] -- a read that fails must abort before anything is written");
    check("15 the queue was deleted LAST",
        w.order.indexOf("delete:queue") === w.order.length - 1,
        "order was [" + w.order.join(", ") + "]");
    check("15 and it WAS deleted", w.deleted === true);

    console.log("");
    console.log("IDEMPOTENT -- running it again writes nothing");
    const before = JSON.stringify({ n: w.did_numbers, i: w.ivrs, r: w.ring_groups, q: w.queues });
    w.order = []; w.writes = 0;
    await callRemove(makeController(methodText, w, buildCleanup(w)));
    check("16 a second run wrote nothing", w.writes === 0, w.writes + " writes");
    check("16 and changed nothing",
        JSON.stringify({ n: w.did_numbers, i: w.ivrs, r: w.ring_groups, q: w.queues }) === before);

    console.log("");
    console.log("A FAILING READ ABORTS BEFORE ANYTHING IS WRITTEN");
    const wf = freshWorld();
    const cleanup = buildCleanup(wf);
    const snapshot = JSON.stringify({ n: wf.did_numbers, i: wf.ivrs, r: wf.ring_groups, q: wf.queues });
    /* The LAST read in the sequence fails, so the numbers and the menus have
       already been read and their writes are queued. If they were written as
       they were found rather than at the end, this case catches it. */
    let threw = false;
    try {
        await cleanup.cleanUpQueueReferences(
            { queueId: QUEUE, company_uuid: COMPANY, db_name: TENANT },
            {
                QueueModel: {
                    find: () => ({ select: () => ({ lean: async () => { throw new Error("mongo is down"); } }) }),
                    updateOne: async () => { throw new Error("must not be reached"); },
                },
            },
        );
    } catch (e) { threw = String(e && e.message).includes("mongo is down"); }
    check("17 the failing read propagated", threw);
    check("17 NOTHING was written by that run",
        JSON.stringify({ n: wf.did_numbers, i: wf.ivrs, r: wf.ring_groups, q: wf.queues }) === snapshot,
        "a read-all-then-write-all clean-up must leave the tree alone when a read fails");
    check("17 and the queue was NOT deleted", wf.deleted !== true);

    console.log("");
    console.log("A TENANT SCHEMA THAT IS NOT A PLAIN NAME IS NOT INTERPOLATED");
    const wi = freshWorld();
    let injected = null, injectionError = "";
    try {
        injected = await buildCleanup(wi).cleanUpQueueReferences(
            { queueId: QUEUE, company_uuid: COMPANY, db_name: "mcm_x`; DROP TABLE ivrs; --" },
        );
    } catch (e) {
        /* The stub store refuses a schema it does not recognise, so a name
           that reached the SQL at all shows up here rather than as a crash. */
        injectionError = String(e && e.message);
    }
    check("18 the menus and departments were skipped, not injected",
        injectionError === "" && injected !== null
        && injected.menus.length === 0 && injected.departments.length === 0
        && !wi.order.includes("read:menus"),
        injectionError || "order was [" + wi.order.join(", ") + "]");
    check("18 the numbers were still cleaned up", injected !== null && injected.numbers.length === 3,
        injected ? JSON.stringify(injected.numbers.map((r) => r.uuid)) : injectionError);

    console.log("");
    console.log("NON-VACUOUS CONTROL -- the same harness must SEE the dangling reference");
    let beforeText = null, from = "";
    if (REPO) {
        try {
            beforeText = extractMethod(execFileSync("git",
                ["show", BASE_REF + ":src/controllers/CallQueue/CallQueueControllerNew.ts"],
                { cwd: REPO, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }), "removeCallQueue");
            from = "git " + BASE_REF;
        } catch (e) { /* fall through to the shipped twin */ }
    }
    if (!beforeText) {
        beforeText = extractMethod(
            fs.readFileSync(path.join(SHIPPED, "expected/CallQueueControllerNew.before.ts"), "utf8"),
            "removeCallQueue");
        from = "the twin in expected/";
    }
    if (!beforeText) { console.error("HARNESS: no pre-fix method to compare against"); process.exit(2); }
    console.log("  (pre-fix method read from " + from + ")");
    check("19 the pre-fix method differs from the fixed one", beforeText !== methodText);

    const old = freshWorld();
    await callRemove(makeController(beforeText, old, null));
    check("19 PRE-FIX: the number was LEFT pointing at the deleted queue",
        parse(num(old, "n1").forward_call_actions).call_handling.business_hours.value === QUEUE,
        "if this is not still the queue id the harness cannot see the defect and "
        + "cases 1-18 prove nothing");
    check("19 PRE-FIX: the menu key was LEFT pointing at the deleted queue",
        String(parse(old.ivrs[0].ivr_option)[1].value).startsWith(QUEUE));
    check("19 PRE-FIX: the department's failover was LEFT pointing at it",
        parse(old.ring_groups[0].forward_call_actions).call_handling.failover.value === QUEUE);
    check("19 PRE-FIX: another queue's fallback was LEFT pointing at it",
        old.queues[0].settings.operational_hours.closed_hour_action.value === QUEUE);
    check("19 PRE-FIX: and the queue was deleted all the same", old.deleted === true,
        "which is exactly how 3 live menu keys on 104.194.8.181 came to name queues that are gone");

    console.log("");
    console.log("passed " + pass + ", failed " + fail);
    process.exit(fail === 0 ? 0 : 1);
})().catch((e) => { console.error("HARNESS ERROR: " + (e && e.stack)); process.exit(2); });
