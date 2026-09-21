#!/usr/bin/env node
/* C7 -- removing a person must not destroy a number's routing record.
 *
 * WHAT THIS IS, AND WHAT IT IS NOT
 * --------------------------------
 * This is NOT a string assertion over the source. It lifts the REAL
 * `delete` method out of the real `src/controllers/UserController.ts`,
 * compiles it, and RUNS it against an in-memory did_numbers / users fixture
 * behind stub models that apply `where` clauses for real. So the thing under
 * test is the statement the server actually ships. Put
 * `forward_call_actions: null` back into the ownership update and this file
 * fails.
 *
 * It is also NOT a live proof. It does not touch 104.194.8.181 and it deletes
 * nobody. The destructive live test, and its control, are written out in the
 * README beside this file -- they are to be run ONLY in a disposable company
 * named in advance, and they are deliberately not fired here.
 *
 * THE CONTROL THAT MAKES THE PASSES MEAN SOMETHING
 * ------------------------------------------------
 * The last section runs the PRE-FIX method -- read from git at the commit this
 * branch is based on, or from the twin shipped beside this file -- through the
 * exact same harness, and REQUIRES the data loss to happen: the number's
 * forward_call_actions AND settings must both come back null. If the harness
 * cannot reproduce the loss it cannot prove the fix, and every pass above it
 * is vacuous.
 *
 *   node backend-patches/default-api/c7-delete-keeps-routing/tests/c7-delete-keeps-routing-test.cjs
 *
 * Exit 0 = all cases pass. Exit 1 = a case failed. Exit 2 = the harness could
 * not run (source not found, method not found, no typescript) -- which is a
 * failure, not a pass.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const HERE = __dirname;
const SHIPPED = path.resolve(HERE, "..");
/* The canonical backend source if this is run from a default-api checkout;
   otherwise the twin shipped inside this patch directory, which is written
   from that same commit. */
const REPO = process.env.DEFAULT_API_REPO || "";
const REPO_CONTROLLER = REPO ? path.join(REPO, "src/controllers/UserController.ts") : "";
const TWIN_CONTROLLER = path.join(SHIPPED, "src/controllers/UserController.ts");
const BASE_REF = process.env.C7_BASE_REF || "97553ab";
const BEFORE_TWIN = path.join(SHIPPED, "expected/UserController.delete.before.ts");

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

/* ---------------------------------------------------------------- extraction */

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

/* ------------------------------------------------------------------- fixture */

const COMPANY = "cmp-aaaaaaaa";
const OTHER_COMPANY = "cmp-bbbbbbbb";

/* Everything below business_hours is the NUMBER's, not the person's: opening
   hours, holidays, welcome greeting, hold music, voicemail and recording. */
const routingOwnedByDana = () => ({
    call_handling: {
        business_hours: { type: "EXTENSION", value: "1000", label: "Dana Okafor", name: "Dana Okafor" },
        closed_hours: { type: "VOICEMAIL", value: "1000", label: "Dana Okafor" },
        welcome_greeting: { enabled: true, media_uuid: "media-hello" },
        hold_music: { enabled: true, media_uuid: "media-hold" },
    },
    condition: {
        operational_hours: {
            enabled: true,
            weekly: [{ day: "mon", from: "09:00", to: "17:00" }],
            closed_hour_action: { type: "EXTENSION", value: "1000", label: "Dana Okafor" },
            holidays: [{ name: "New Year", from: "2027-01-01", to: "2027-01-01", value: "" }],
        },
    },
    recording: { inbound: true, outbound: false },
});

const routingToAQueue = () => ({
    call_handling: {
        business_hours: { type: "QUEUE", value: "queue-support", label: "Support" },
        welcome_greeting: { enabled: true, media_uuid: "media-support" },
    },
    condition: {
        operational_hours: {
            enabled: true,
            closed_hour_action: { type: "EXTENSION", value: "1000", label: "Dana Okafor" },
            holidays: [],
        },
    },
});

const numberSettings = () => ({
    caller_id_display: "name_and_number",
    recording_retention_days: 90,
    voicemail_to_email: true,
});

function freshWorld() {
    return {
        users: [
            {
                uuid: "u-dana", company_uuid: COMPANY, extension: "1000", role: "MANAGER",
                first_name: "Dana", last_name: "Okafor", deleted_at: null, call_forwarding: null,
            },
            {
                uuid: "u-remy", company_uuid: COMPANY, extension: "1001", role: "AGENT",
                first_name: "Remy", last_name: "Blake", deleted_at: null,
                call_forwarding: {
                    forward_calls: { enabled: true, value: "1000", name: "Dana Okafor", value_label: "1000" },
                    incoming_calls: {
                        device_options: [{ type: "EXTENSION", value: "1000", name: "Dana Okafor" }],
                        failure_action: { type: "EXTENSION", value: "1000", name: "Dana Okafor" },
                        closed_hour_action: { type: "EXTENSION", value: "1000", name: "Dana Okafor" },
                    },
                },
            },
            {
                uuid: "u-other", company_uuid: OTHER_COMPANY, extension: "1000", role: "AGENT",
                first_name: "Other", last_name: "Company", deleted_at: null,
                call_forwarding: { forward_calls: { enabled: true, value: "1000", name: "Their Dana" } },
            },
        ],
        did_numbers: [
            /* Dana's own number -- the one the blanket update used to wipe. */
            {
                uuid: "did-dana", company_uuid: COMPANY, did_number: "13055649243",
                user_uuid: "u-dana", type: "F", owner_type: "person", owner_uuid: "u-dana",
                forward_call_actions: JSON.stringify(routingOwnedByDana()),
                settings: JSON.stringify(numberSettings()),
            },
            /* A number Dana holds that routes to a queue, not to Dana. */
            {
                uuid: "did-queue", company_uuid: COMPANY, did_number: "13055649244",
                user_uuid: "u-dana", type: "F", owner_type: "person", owner_uuid: "u-dana",
                forward_call_actions: JSON.stringify(routingToAQueue()),
                settings: JSON.stringify(numberSettings()),
            },
            /* A colleague's number that merely forwards to Dana. */
            {
                uuid: "did-shared", company_uuid: COMPANY, did_number: "13055649245",
                user_uuid: null, type: "F", owner_type: "none", owner_uuid: null,
                forward_call_actions: JSON.stringify(routingOwnedByDana()),
                settings: JSON.stringify(numberSettings()),
            },
            /* Another company's number, same extension. Must never be touched. */
            {
                uuid: "did-foreign", company_uuid: OTHER_COMPANY, did_number: "13055649246",
                user_uuid: "u-other", type: "F", owner_type: "person", owner_uuid: "u-other",
                forward_call_actions: JSON.stringify(routingOwnedByDana()),
                settings: JSON.stringify(numberSettings()),
            },
        ],
    };
}

const matches = (row, where) =>
    Object.keys(where || {}).every((key) => {
        const want = where[key];
        if (want && typeof want === "object" && want.__notIn) return !want.__notIn.includes(row[key]);
        return row[key] === want;
    });

/* -------------------------------------------------------------------- harness */

function makeHarness(methodText, world) {
    const wrapper = `
class __Base {
    sendError(res, message, data = null, statusCode = 422) {
        return res.__send(statusCode, { success: false, message });
    }
    sendSuccess(res, message, data) { return res.__send(200, { success: true, message, data }); }
}
const sendSuccess = (res, message, data) => res.__send(200, { success: true, message, data });
const getString = (v) => String(v == null ? "" : v);
const User = {
    findOne: async (o) => { const hit = __fx.world.users.find((r) => __fx.matches(r, o.where)); return hit ? Object.assign({}, hit) : null; },
    destroy: async (o) => { for (const row of __fx.world.users) if (__fx.matches(row, o.where)) row.deleted_at = "2026-09-21T00:00:00Z"; },
};
const DeviceSecurity = { destroy: async () => 0 };
const CompanyLicense = { update: async () => [0] };
const DIDNumber = {
    update: async (values, options) => {
        for (const row of __fx.world.did_numbers) {
            if (!__fx.matches(row, options.where)) continue;
            Object.assign(row, values);
            /* The model's own hook, as models/DIDNumber.ts applies it on a
               bulk update: it can only see the update's own values. */
            if (options.hooks !== false) {
                const owner = __fx.ownerForUpdate(values);
                if (owner) Object.assign(row, owner);
            }
            __fx.writes.push({ uuid: row.uuid, values: Object.keys(values) });
        }
        return [1];
    },
};
const CommonHelper = { cleanupDeletedUserReferences: async () => {} };
const SocketApiService = { callSocketApi: async () => ({}) };
class TenantApiError extends Error {}
const TenantApiService = { callTenantApi: async () => ({ data: {} }) };
const sequelize = {
    transaction: async () => ({ commit: async () => { __fx.committed = true; }, rollback: async () => { __fx.rolledBack = true; } }),
    query: async (sql, options) => __fx.query(sql, options),
    where: () => ({}), literal: () => ({}), fn: () => ({}), col: () => ({}),
};
const Op = { or: Symbol("or"), notIn: Symbol("notIn") };
const QueryTypes = { SELECT: "SELECT", UPDATE: "UPDATE" };
const USER = { DELETE: "User deleted successfully" };
const stripExtensionFromNumberRouting = __fx.strip.stripExtensionFromNumberRouting;
const stripExtensionFromPersonForwarding = __fx.strip.stripExtensionFromPersonForwarding;
const ownerFromRouting = __fx.ownerFromRouting;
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
        world, matches, writes: [], committed: false, rolledBack: false,
        strip: loadRemovalRouting(),
        ownerFromRouting: loadNumberOwner().ownerFromRouting,
        ownerForUpdate: loadNumberOwner().ownerForUpdate,
        query: (sql, options) => runQuery(world, sql, options),
    };
    const fn = new Function("module", "exports", "require", "__fx", js);
    fn(mod, mod.exports, require, fx);
    return { ctrl: new mod.exports.Ctrl(), fx };
}

/* The real helpers, compiled from the real .ts, not re-implemented here. */
function compileTs(file, extra) {
    const source = fs.readFileSync(file, "utf8");
    const js = ts.transpileModule(source, {
        compilerOptions: { target: ts.ScriptTarget.ES2019, module: ts.ModuleKind.CommonJS },
        fileName: path.basename(file),
    }).outputText;
    const mod = { exports: {} };
    new Function("module", "exports", "require", js)(mod, mod.exports, require);
    return mod.exports;
}
let _strip = null, _owner = null;
function loadRemovalRouting() {
    if (!_strip) _strip = compileTs(pick("src/helpers/removalRouting.ts"));
    return _strip;
}
function loadNumberOwner() {
    if (!_owner) _owner = compileTs(pick("src/lib/numberOwner.ts"));
    return _owner;
}
function pick(relative) {
    const fromRepo = REPO ? path.join(REPO, relative) : "";
    if (fromRepo && fs.existsSync(fromRepo)) return fromRepo;
    return path.join(SHIPPED, relative);
}

/* The two raw SELECTs and the one raw UPDATE the method issues, answered from
   the fixture. Anything else is a harness failure, not a pass. */
function runQuery(world, sql, options) {
    const text = String(sql).replace(/\s+/g, " ").trim();
    const r = (options && options.replacements) || {};
    if (/^SELECT uuid, did_number, forward_call_actions FROM did_numbers/i.test(text)) {
        const needle = String(r.needle || "").replace(/%/g, "");
        return world.did_numbers
            .filter((row) => row.company_uuid === r.company_uuid && row.forward_call_actions
                && String(row.forward_call_actions).includes(needle))
            .map((row) => ({ uuid: row.uuid, did_number: row.did_number, forward_call_actions: row.forward_call_actions }));
    }
    if (/^SELECT uuid, forward_call_actions FROM did_numbers/i.test(text)) {
        return world.did_numbers
            .filter((row) => row.company_uuid === r.company_uuid && row.user_uuid === r.uuid)
            .map((row) => ({ uuid: row.uuid, forward_call_actions: row.forward_call_actions }));
    }
    if (/^SELECT uuid, first_name, last_name, extension, call_forwarding FROM users/i.test(text)
        || /^SELECT uuid, call_forwarding FROM users/i.test(text)) {
        const needle = String(r.needle || r.extension || "").replace(/%/g, "");
        return world.users
            .filter((row) => row.company_uuid === r.company_uuid && row.uuid !== r.exclude_uuid
                && !row.deleted_at && JSON.stringify(row.call_forwarding || {}).includes(needle))
            .map((row) => Object.assign({}, row));
    }
    if (/^UPDATE users SET call_forwarding/i.test(text)) {
        const row = world.users.find((u) => u.uuid === r.uuid && u.company_uuid === r.company_uuid);
        if (row) row.call_forwarding = JSON.parse(r.call_forwarding);
        return [1];
    }
    throw new Error("HARNESS: unexpected query -> " + text.slice(0, 120));
}

async function runDelete(methodText, world) {
    const { ctrl, fx } = makeHarness(methodText, world);
    let captured = null;
    const res = {
        __send: (status, body) => { captured = { status, body }; return body; },
        status: () => ({ json: (body) => { captured = { status: 500, body }; return body; } }),
    };
    const req = {
        params: { uuid: "u-dana" },
        body: {},
        auth: {
            uuid: "u-admin", company_uuid: COMPANY, db_name: "mcm_alpha",
            first_name: "Ada", last_name: "Lovelace", extension: "1999",
        },
    };
    try {
        await ctrl.delete(req, res);
    } catch (error) {
        return { result: { status: "THREW", body: { message: String(error && error.message) } }, fx };
    }
    return { result: captured || { status: "NO_RESPONSE", body: {} }, fx };
}

const numberByUuid = (world, uuid) => world.did_numbers.find((row) => row.uuid === uuid);
const parse = (raw) => {
    if (raw == null) return null;
    if (typeof raw === "object") return raw;
    try { return JSON.parse(raw); } catch (e) { return null; }
};

/* --------------------------------------------------------------------- cases */

let pass = 0, fail = 0;
function check(name, cond, detail) {
    if (cond) { pass++; console.log("  ok   " + name); }
    else { fail++; console.log("  FAIL " + name + (detail ? "  -> " + detail : "")); }
}

(async () => {
    const controller = REPO_CONTROLLER && fs.existsSync(REPO_CONTROLLER) ? REPO_CONTROLLER : TWIN_CONTROLLER;
    if (!fs.existsSync(controller)) {
        console.error("HARNESS: no controller at " + controller);
        process.exit(2);
    }
    const fixedText = extractMethod(fs.readFileSync(controller, "utf8"), "delete");
    if (!fixedText) { console.error("HARNESS: delete not found in " + controller); process.exit(2); }

    console.log("C7 -- removing a person keeps the number's routing record");
    console.log("source : " + controller);
    console.log("");

    const world = freshWorld();
    const { result, fx } = await runDelete(fixedText, world);
    check("0  the delete completed", result.status === 200, JSON.stringify(result));
    check("0  and the transaction committed", fx.committed === true);

    console.log("");
    console.log("THE NUMBER THE PERSON HELD -- ownership goes, routing stays");
    const dana = numberByUuid(world, "did-dana");
    check("1  user_uuid is cleared", dana.user_uuid === null, String(dana.user_uuid));
    check("1  type becomes P", dana.type === "P", String(dana.type));
    check("2  forward_call_actions is NOT null", dana.forward_call_actions !== null && dana.forward_call_actions !== undefined,
        "this is the defect: " + String(dana.forward_call_actions));
    check("2  settings is NOT null", dana.settings !== null && dana.settings !== undefined,
        "this is the defect: " + String(dana.settings));

    const danaRouting = parse(dana.forward_call_actions) || {};
    const danaSettings = parse(dana.settings) || {};
    check("3  opening hours survive",
        danaRouting.condition && danaRouting.condition.operational_hours
        && Array.isArray(danaRouting.condition.operational_hours.weekly)
        && danaRouting.condition.operational_hours.weekly.length === 1);
    check("3  holidays survive",
        danaRouting.condition.operational_hours.holidays.length === 1
        && danaRouting.condition.operational_hours.holidays[0].name === "New Year");
    check("3  welcome greeting survives",
        danaRouting.call_handling.welcome_greeting
        && danaRouting.call_handling.welcome_greeting.media_uuid === "media-hello");
    check("3  hold music survives",
        danaRouting.call_handling.hold_music
        && danaRouting.call_handling.hold_music.media_uuid === "media-hold");
    check("3  recording rules survive", danaRouting.recording && danaRouting.recording.inbound === true);
    check("3  settings survive (retention, caller-id display, voicemail-to-email)",
        danaSettings.recording_retention_days === 90
        && danaSettings.caller_id_display === "name_and_number"
        && danaSettings.voicemail_to_email === true);

    console.log("");
    console.log("THE ONE SLOT THAT NAMED THE REMOVED PERSON -- emptied, not repointed");
    const bh = danaRouting.call_handling.business_hours;
    check("4  business hours destination is emptied", bh.type === "" && bh.value === "",
        JSON.stringify(bh));
    check("4  and is not repointed at the person doing the removing",
        JSON.stringify(danaRouting).indexOf("1999") < 0);
    check("4  closed-hours destination is emptied",
        danaRouting.condition.operational_hours.closed_hour_action.value === "");
    check("4  the VOICEMAIL closed_hours slot that named them is removed",
        !danaRouting.call_handling.closed_hours);

    console.log("");
    console.log("OWNER COLUMNS -- re-derived from the routing that was kept");
    check("5  a number left with no destination becomes owner_type none",
        dana.owner_type === "none" && dana.owner_uuid === null,
        dana.owner_type + " / " + dana.owner_uuid);
    const queueNumber = numberByUuid(world, "did-queue");
    check("5  a number that routes to a queue becomes owner_type queue",
        queueNumber.owner_type === "queue" && queueNumber.owner_uuid === "queue-support",
        queueNumber.owner_type + " / " + queueNumber.owner_uuid);
    check("5  and that number keeps its routing too",
        parse(queueNumber.forward_call_actions).call_handling.business_hours.value === "queue-support");
    check("5  and its user_uuid is cleared", queueNumber.user_uuid === null);

    console.log("");
    console.log("A COLLEAGUE'S NUMBER THAT MERELY FORWARDED TO THEM");
    const shared = numberByUuid(world, "did-shared");
    check("6  it keeps its routing record", shared.forward_call_actions !== null);
    check("6  its destination slot is emptied",
        parse(shared.forward_call_actions).call_handling.business_hours.value === "");
    check("6  it keeps its greeting", parse(shared.forward_call_actions).call_handling.welcome_greeting.media_uuid === "media-hello");

    console.log("");
    console.log("A COLLEAGUE'S PERSONAL FORWARDING");
    const remy = world.users.find((u) => u.uuid === "u-remy");
    const cf = remy.call_forwarding;
    check("7  forward-all is switched off and emptied",
        cf.forward_calls.enabled === false && cf.forward_calls.value === "");
    check("7  the removed person is out of the ring list",
        cf.incoming_calls.device_options.length === 0);
    check("7  no-answer falls back to the colleague's OWN voicemail",
        cf.incoming_calls.failure_action.type === "VOICEMAIL"
        && cf.incoming_calls.failure_action.value === "1001",
        JSON.stringify(cf.incoming_calls.failure_action));
    check("7  closed hours falls back to the colleague's OWN voicemail",
        cf.incoming_calls.closed_hour_action.value === "1001");
    check("7  and nothing is repointed at the person doing the removing",
        JSON.stringify(cf).indexOf("1999") < 0);

    console.log("");
    console.log("TENANT SCOPE -- another company's number with the same extension");
    const foreign = numberByUuid(world, "did-foreign");
    check("8  it is untouched", foreign.user_uuid === "u-other" && foreign.type === "F");
    check("8  and keeps its routing",
        parse(foreign.forward_call_actions).call_handling.business_hours.value === "1000");
    const otherPerson = world.users.find((u) => u.uuid === "u-other");
    check("8  and the other company's person keeps their forwarding",
        otherPerson.call_forwarding.forward_calls.value === "1000");

    console.log("");
    console.log("D3 -- THE ORDERING, PINNED");
    /* The audit's mutation M2 moved the protective block back after the
       ownership update and all 36 cases still passed, because once the nulling
       is gone the ordering is belt-and-braces rather than load-bearing. It is
       still what the fix says it does, so it is asserted here directly on the
       text of the method rather than left to be inferred. */
    const protectiveAt = fixedText.indexOf("stripExtensionFromNumberRouting");
    /* `user_uuid: null` alone is not the anchor: CompanyLicense clears one too,
       earlier. The DIDNumber ownership update is the one that also sets type. */
    const ownershipAt = fixedText.indexOf('type: "P"');
    const heldAt = fixedText.indexOf("heldNumbers");
    check("10 the protective strip appears before the ownership update",
        protectiveAt > 0 && ownershipAt > 0 && protectiveAt < ownershipAt,
        `strip at ${protectiveAt}, ownership at ${ownershipAt}`);
    check("10 and the numbers to un-own are read after the strip, so it reads mended routing",
        heldAt > protectiveAt, `held at ${heldAt}, strip at ${protectiveAt}`);
    check("10 both are inside the one transaction",
        fixedText.indexOf("sequelize.transaction()") < protectiveAt
        && fixedText.indexOf("transaction.commit()") > ownershipAt);
    check("10 the ownership update names neither forward_call_actions nor settings",
        !/user_uuid: null,\s*\n\s*type: "P",\s*\n\s*forward_call_actions/.test(fixedText));

    /* And the end state, for completeness. Be honest about what this one does
       and does not prove: it passes with the ordering reversed too, because
       the model's own hook re-derives the owner when the strip writes routing.
       That is exactly why the audit called the ordering belt-and-braces. The
       four assertions above are what pin it; this one pins the result. */
    const order = freshWorld();
    order.did_numbers = [{
        uuid: "did-closed", company_uuid: COMPANY, did_number: "13055649247",
        user_uuid: "u-dana", type: "F", owner_type: "person", owner_uuid: "u-dana",
        forward_call_actions: JSON.stringify({
            call_handling: { business_hours: { type: "EXTENSION", value: "1000", label: "Dana Okafor" } },
            condition: { operational_hours: { enabled: true, holidays: [] } },
        }),
        settings: JSON.stringify(numberSettings()),
    }];
    order.users = order.users.filter((u) => u.uuid === "u-dana");
    await runDelete(fixedText, order);
    const closed = numberByUuid(order, "did-closed");
    check("10 the owner column is derived from routing the strip had already mended",
        closed.owner_type === "none" && closed.owner_uuid === null,
        closed.owner_type + " / " + closed.owner_uuid
        + " -- reading the rows before the strip gives owner_type person");
    check("10 and the record itself is intact",
        closed.forward_call_actions !== null && closed.settings !== null);

    console.log("");
    console.log("D1 -- THE DIST BLOCK'S FALLBACK WHEN THE DERIVATION IS MISSING");
    /* The compiled block reaches models/DIDNumber.js for the derivation. A
       backup without it is sitting beside the live file on 181, and restoring
       it under an applied C7 would make every removal throw. The block carries
       the same rule inline; this drives BOTH branches. */
    const distBlock = fs.readFileSync(
        path.join(SHIPPED, "expected/UserController.delete-block.after.js"), "utf8");
    const pickOwnerOf = (block) => {
        const at = block.indexOf("const __mcmOwnerOf");
        if (at < 0) return null;
        const end = block.indexOf("\n                for (const number of heldNumbers)", at);
        return end < 0 ? null : block.slice(at, end);
    };
    const ownerOfText = pickOwnerOf(distBlock);
    check("11 the dist block defines __mcmOwnerOf", !!ownerOfText, "not found");
    if (ownerOfText) {
        const build = (model) =>
            new Function("DIDNumber_1", `${ownerOfText}\n return __mcmOwnerOf;`)(model);
        const present = build({ __mcmOwnerFromRouting: () => ({ owner_type: "from-model", owner_uuid: "x" }) });
        check("11 the model's derivation is used when it is there",
            present(null, null).owner_type === "from-model");
        const missing = build({});
        check("11 and a missing derivation does not throw",
            (() => { try { missing(null, null); return true; } catch (e) { return false; } })());
        const cases = [
            [routingToAQueue(), "queue", "queue-support"],
            [{ call_handling: { business_hours: { type: "IVR", value: "menu-1" } } }, "menu", "menu-1"],
            [{ call_handling: { business_hours: { type: "EXTENSION", value: "1000" } } }, "person", "1000"],
            [{ call_handling: { business_hours: { type: "", value: "" } } }, "none", null],
            [null, "none", null],
            ["not json at all", "none", null],
        ];
        for (const [routing, type, id] of cases) {
            const got = missing(typeof routing === "string" ? routing : JSON.stringify(routing), null);
            check(`11 fallback: ${type} from ${JSON.stringify(type)} routing`,
                got.owner_type === type && got.owner_uuid === id,
                JSON.stringify(got));
        }
        /* And it agrees with the source derivation, so the two cannot drift
           apart unnoticed. The room shape is the live model's own and has no
           source twin yet, so it is excluded and said so. */
        const fromSource = loadNumberOwner().ownerFromRouting;
        for (const [routing] of cases.slice(0, 4)) {
            const a = missing(JSON.stringify(routing), null);
            const b = fromSource(JSON.stringify(routing), null);
            check("11 fallback agrees with lib/numberOwner for " + String(a.owner_type),
                a.owner_type === b.owner_type && a.owner_uuid === b.owner_uuid,
                JSON.stringify([a, b]));
        }
    }

    console.log("");
    console.log("NON-VACUOUS CONTROL -- the same harness must SEE the data loss");
    let beforeText = null;
    let beforeFrom = "";
    if (REPO) {
        try {
            const before = execFileSync("git", ["show", BASE_REF + ":src/controllers/UserController.ts"],
                { cwd: REPO, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
            beforeText = extractMethod(before, "delete");
            beforeFrom = "git " + BASE_REF;
        } catch (e) { /* fall through to the shipped twin */ }
    }
    if (!beforeText && fs.existsSync(BEFORE_TWIN)) {
        beforeText = extractMethod(fs.readFileSync(BEFORE_TWIN, "utf8"), "delete");
        beforeFrom = BEFORE_TWIN;
    }
    if (!beforeText) {
        console.log("  FAIL 9  could not read the pre-fix method from git " + BASE_REF + " or " + BEFORE_TWIN);
        fail++;
    } else {
        console.log("  (pre-fix method read from " + beforeFrom + ")");
        check("9  the pre-fix method differs from the fixed one", beforeText !== fixedText);
        const old = freshWorld();
        const oldRun = await runDelete(beforeText, old);
        check("9  PRE-FIX: the delete completed", oldRun.result.status === 200, JSON.stringify(oldRun.result));
        const oldDana = numberByUuid(old, "did-dana");
        check("9  PRE-FIX: forward_call_actions was DESTROYED", oldDana.forward_call_actions === null,
            "got " + String(oldDana.forward_call_actions) + " -- if this is not null the harness cannot see the"
            + " defect and cases 1-8 prove nothing");
        check("9  PRE-FIX: settings was DESTROYED", oldDana.settings === null,
            "got " + String(oldDana.settings));
        const oldRemy = old.users.find((u) => u.uuid === "u-remy");
        check("9  PRE-FIX: the colleague's forwarding was repointed at the person doing the removing",
            JSON.stringify(oldRemy.call_forwarding).indexOf("1999") >= 0,
            "the harness did not reproduce the inheritance, so it cannot prove that half either");
    }

    console.log("");
    console.log("passed " + pass + ", failed " + fail);
    process.exit(fail === 0 ? 0 : 1);
})().catch((e) => { console.error("HARNESS ERROR: " + (e && e.stack)); process.exit(2); });
