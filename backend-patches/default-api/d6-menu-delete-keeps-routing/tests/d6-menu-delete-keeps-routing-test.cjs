#!/usr/bin/env node
/* D6 -- deleting a MENU or a DEPARTMENT must not destroy a number's routing.
 *
 * The same defect as C7, on two other triggers. Deleting an IVR menu set
 * `did_numbers.forward_call_actions = NULL` on every number in the company
 * whose business-hours slot named that menu; deleting a department did the
 * same with a raw UPDATE. That column is the NUMBER's whole routing record --
 * on the four live rows exposed to this today it carries five top-level keys:
 * media (welcome greeting, hold music), did_info, condition (opening hours,
 * holidays, closed-hours action), geo_routes and call_handling. All of it went
 * to clear one string.
 *
 * WHAT THIS IS. It lifts the REAL `ivrDelete` and `remove` methods out of the
 * real controllers, compiles them, and RUNS them against an in-memory fixture.
 * Put the nulling statement back and this file fails.
 *
 * It is NOT a live proof. It does not touch 104.194.8.181 and deletes nothing.
 *
 * THE CONTROL. The last section runs the PRE-FIX methods -- read from git at
 * the commit before the fix, or from the twins in expected/ -- through the same
 * harness and REQUIRES the loss to happen. If the harness cannot reproduce it,
 * it cannot prove the fix.
 *
 *   node backend-patches/default-api/d6-menu-delete-keeps-routing/tests/d6-menu-delete-keeps-routing-test.cjs
 *
 * Exit 0 = pass. 1 = a case failed. 2 = the harness could not run.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const SHIPPED = path.resolve(__dirname, "..");
const REPO = process.env.DEFAULT_API_REPO || "";
const BASE_REF = process.env.D6_BASE_REF || "0d3c4a8";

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

/* The real helper, compiled from the real .ts, not re-implemented. Its own
   relative imports are answered from the modules already built here. */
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
const routingSlots = compileTs(pick("src/helpers/routingSlots.ts"));
const removalRouting = compileTs(pick("src/helpers/removalRouting.ts"), {
    "./routingSlots": routingSlots,
});

/* ------------------------------------------------------------------- fixture */

const COMPANY = "cmp-aaaaaaaa";
const OTHER_COMPANY = "cmp-bbbbbbbb";
const MENU = "ivr-reception";
const DEPARTMENT = "dep-support";

/* The shape the four live numbers exposed to this actually have on 181:
   five top-level keys, all of which the old statement destroyed. */
const routingTo = (type, value) => ({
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
    call_handling: { business_hours: { type, value, label: "Reception", name: "Reception" } },
});

const routingClosedHoursTo = (type, value) => {
    const actions = routingTo("QUEUE", "queue-1");
    actions.condition.operational_hours.closed_hour_action = { type, value, label: "Reception" };
    return actions;
};

const freshWorld = () => ({
    /* Every stubbed store push a word here, so the ORDER of the two phases can
       be asserted rather than assumed. */
    __order: [],
    did_numbers: [
        { uuid: "n1", company_uuid: COMPANY, deleted_at: null, forward_call_actions: JSON.stringify(routingTo("IVR", MENU)), settings: null },
        { uuid: "n2", company_uuid: COMPANY, deleted_at: null, forward_call_actions: JSON.stringify(routingClosedHoursTo("IVR", MENU)), settings: null },
        { uuid: "n3", company_uuid: COMPANY, deleted_at: null, forward_call_actions: JSON.stringify(routingTo("DEPARTMENT", DEPARTMENT)), settings: null },
        { uuid: "n4", company_uuid: COMPANY, deleted_at: null, forward_call_actions: JSON.stringify(routingTo("IVR", "ivr-sales")), settings: null },
        { uuid: "n5", company_uuid: COMPANY, deleted_at: null, forward_call_actions: JSON.stringify(routingTo("QUEUE", "queue-9")), settings: null },
        { uuid: "n6", company_uuid: OTHER_COMPANY, deleted_at: null, forward_call_actions: JSON.stringify(routingTo("IVR", MENU)), settings: null },
        { uuid: "n7", company_uuid: COMPANY, deleted_at: "2026-01-01", forward_call_actions: JSON.stringify(routingTo("IVR", MENU)), settings: null },
    ],
});

const rowsFor = (world, r) =>
    world.did_numbers.filter((row) =>
        row.company_uuid === r.company_uuid
        && !row.deleted_at
        && row.forward_call_actions
        && String(row.forward_call_actions).includes(String(r.needle || "").replace(/%/g, "")));

function runQuery(world, sql, options) {
    const text = String(sql).replace(/\s+/g, " ").trim();
    const r = (options && options.replacements) || {};
    if (/^SELECT uuid, forward_call_actions FROM did_numbers/i.test(text)) {
        return rowsFor(world, r).map((row) => ({ uuid: row.uuid, forward_call_actions: row.forward_call_actions }));
    }
    /* Note the bound parameter in this pattern: without it this also matches
       the PRE-FIX `SET forward_call_actions = NULL` below, silently swallows
       it, and the control stops being a control. */
    if (/^UPDATE did_numbers SET forward_call_actions = :forward_call_actions/i.test(text)) {
        const row = world.did_numbers.find((d) => d.uuid === r.uuid && d.company_uuid === r.company_uuid);
        if (row) row.forward_call_actions = r.forward_call_actions;
        return [1];
    }
    /* The PRE-FIX department statement, as it was written. */
    if (/^UPDATE did_numbers SET forward_call_actions = NULL/i.test(text)) {
        for (const row of world.did_numbers) {
            if (row.company_uuid !== r.companyUuid || row.deleted_at || !row.forward_call_actions) continue;
            const actions = JSON.parse(row.forward_call_actions);
            if (actions?.call_handling?.business_hours?.value === r.departmentUuid) row.forward_call_actions = null;
        }
        return [1];
    }
    throw new Error("HARNESS: unexpected query -> " + text.slice(0, 140));
}

function makeHarness(methodText, world, kind) {
    const wrapper = `
class __Base {}
const Company = { findOne: async () => ({ db_name: "mcm_alpha" }) };
const executeTenant = async () => ({});
class TenantApiError extends Error {}
const TenantApiService = { callTenantApi: async () => { __fx.order.push("delete"); return { data: { success: true } }; } };
class MediaApiError extends Error {}
const MediaApiService = { callMediaApi: async () => ({ data: {} }) };
const DidController = {};
const User = {}, Role = {}, RoleFeature = {}, CustomRole = {}, Site = {};
const SmsController = {};
const DIDNumber = {
    update: async (values, options) => {
        __fx.order.push("cleanup");
        const where = (options && options.where) || {};
        for (const row of __fx.world.did_numbers) {
            /* The PRE-FIX ivrDelete hands a where full of sequelize literals;
               the harness answers it the way MySQL would for this fixture. */
            if (where.__preFixMenu !== undefined) {
                if (row.company_uuid !== where.company_uuid || !row.forward_call_actions) continue;
                const actions = JSON.parse(row.forward_call_actions);
                if (actions && actions.call_handling && actions.call_handling.business_hours
                    && actions.call_handling.business_hours.value === where.__preFixMenu) {
                    Object.assign(row, values);
                }
                continue;
            }
            if (where.uuid && row.uuid !== where.uuid) continue;
            if (where.company_uuid && row.company_uuid !== where.company_uuid) continue;
            if (!where.uuid && !where.company_uuid) continue;
            Object.assign(row, values);
        }
        return [1];
    },
};
const sequelize = {
    query: async (sql, options) => { __fx.order.push("cleanup"); return __fx.query(sql, options); },
    /* The pre-fix statement builds its WHERE from these. The harness records
       the menu uuid the literals are comparing against, so the old behaviour
       can be reproduced faithfully rather than approximated. */
    where: (literal, value) => ({ __literal: true, value }),
    literal: (text) => ({ __text: text }),
    fn: () => ({}), col: () => ({}),
};
const Op = { ne: "ne", not: "not", or: "or", in: "in" };
const QueryTypes = { SELECT: "SELECT", UPDATE: "UPDATE" };
const stripTargetFromNumberRouting = __fx.strip.stripTargetFromNumberRouting
    || __fx.strip.stripExtensionFromNumberRouting;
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
    const fx = { world, strip: removalRouting, order: world.__order, query: (sql, o) => runQuery(world, sql, o) };
    new Function("module", "exports", "require", "__fx", js)(mod, mod.exports, require, fx);
    return new mod.exports.Ctrl();
}

/* The pre-fix ivrDelete builds its WHERE out of sequelize literals, which the
   harness cannot evaluate. Rather than guess, the Op.or branch is rewritten
   into a marker the stub DIDNumber.update understands, so the OLD behaviour is
   reproduced exactly: null every number in the company whose business-hours
   value equals the menu. Nothing else about the method is touched. */
const teachPreFixWhere = (text) =>
    text.replace(/where:\s*\{\s*\n\s*company_uuid,/,
        "where: {\n  __preFixMenu: deletedIvrUuid,\n  company_uuid,");

async function callIvrDelete(ctrl, world) {
    let out = null;
    const res = { status: () => ({ json: (body) => { out = body; return body; } }) };
    await ctrl.ivrDelete({ auth: { company_uuid: COMPANY, uuid: "u-admin" }, body: { uuid: MENU } }, res);
    return out;
}

async function callDepartmentRemove(ctrl) {
    let out = null;
    const res = { status: () => ({ json: (body) => { out = body; return body; } }) };
    await ctrl.remove({ auth: { company_uuid: COMPANY, db_name: "mcm_alpha" }, params: { uuid: DEPARTMENT } }, res);
    return out;
}

const byUuid = (world, uuid) => world.did_numbers.find((r) => r.uuid === uuid);
const parse = (raw) => { try { return raw == null ? null : JSON.parse(raw); } catch (e) { return null; } };

/* --------------------------------------------------------------------- cases */

let pass = 0, fail = 0;
const check = (name, cond, detail) => {
    if (cond) { pass++; console.log("  ok   " + name); }
    else { fail++; console.log("  FAIL " + name + (detail ? "  -> " + detail : "")); }
};

(async () => {
    const tenant = pick("src/controllers/Tenant/TenantController.ts");
    const dept = pick("src/controllers/Tenant/TenantDepartmentController.ts");
    const ivrText = extractMethod(fs.readFileSync(tenant, "utf8"), "ivrDelete");
    const removeText = extractMethod(fs.readFileSync(dept, "utf8"), "remove");
    if (!ivrText || !removeText) {
        console.error("HARNESS: could not extract ivrDelete / remove");
        process.exit(2);
    }

    console.log("D6 -- deleting a menu or a department keeps the number's routing");
    console.log("menu       : " + tenant);
    console.log("department : " + dept);
    console.log("");

    console.log("DELETING A MENU");
    const world = freshWorld();
    await callIvrDelete(makeHarness(ivrText, world, "ivr"), world);

    const n1 = byUuid(world, "n1");
    check("1  the routing record is NOT null", n1.forward_call_actions !== null,
        "this is the defect: " + String(n1.forward_call_actions));
    const r1 = parse(n1.forward_call_actions) || {};
    check("1  the slot that named the menu is emptied",
        r1.call_handling.business_hours.type === "" && r1.call_handling.business_hours.value === "",
        JSON.stringify(r1.call_handling.business_hours));
    check("2  the welcome greeting survives", r1.media.welcome_greeting.media_uuid === "media-hello");
    check("2  the hold music survives", r1.media.hold_music.media_uuid === "media-hold");
    check("2  opening hours survive", r1.condition.operational_hours.weekly.length === 1);
    check("2  the holiday survives", r1.condition.operational_hours.holidays[0].name === "New Year");
    check("2  geographic routing survives", Array.isArray(r1.geo_routes) && r1.geo_routes.length === 1);
    check("2  did_info survives", r1.did_info.label === "Main line");

    const n2 = byUuid(world, "n2");
    const r2 = parse(n2.forward_call_actions) || {};
    check("3  a CLOSED-HOURS slot naming the menu is emptied too",
        r2.condition.operational_hours.closed_hour_action.value === "",
        "the old statement never looked at this slot");
    check("3  and that number keeps its daytime queue",
        r2.call_handling.business_hours.value === "queue-1");

    console.log("");
    console.log("WHAT MUST NOT BE TOUCHED");
    check("4  a number on a different menu is untouched",
        parse(byUuid(world, "n4").forward_call_actions).call_handling.business_hours.value === "ivr-sales");
    check("4  a number on a queue is untouched",
        parse(byUuid(world, "n5").forward_call_actions).call_handling.business_hours.value === "queue-9");
    check("4  a number on a department is untouched",
        parse(byUuid(world, "n3").forward_call_actions).call_handling.business_hours.value === DEPARTMENT);
    check("5  another company's number with the same menu uuid is untouched",
        parse(byUuid(world, "n6").forward_call_actions).call_handling.business_hours.value === MENU);
    check("4b THE ORDER: the clean-up ran BEFORE the menu was deleted",
        world.__order.indexOf("cleanup") >= 0
        && world.__order.indexOf("cleanup") < world.__order.indexOf("delete"),
        "order was [" + world.__order.join(", ") + "] -- a clean-up that runs after the "
        + "delete leaves the menu gone and the numbers pointing at a dead uuid if it fails");
    check("5  a soft-deleted row is left alone",
        parse(byUuid(world, "n7").forward_call_actions).call_handling.business_hours.value === MENU,
        "the old statement rewrote soft-deleted rows too");

    console.log("");
    console.log("DELETING A DEPARTMENT");
    const dworld = freshWorld();
    await callDepartmentRemove(makeHarness(removeText, dworld, "dept"));
    const d3 = byUuid(dworld, "n3");
    check("6  the routing record is NOT null", d3.forward_call_actions !== null,
        "this is the defect: " + String(d3.forward_call_actions));
    const dr3 = parse(d3.forward_call_actions) || {};
    check("6  the slot that named the department is emptied",
        dr3.call_handling.business_hours.value === "");
    check("6  greeting, hours and geographic routing survive",
        dr3.media.welcome_greeting.media_uuid === "media-hello"
        && dr3.condition.operational_hours.weekly.length === 1
        && dr3.geo_routes.length === 1);
    check("6b THE ORDER: the clean-up ran BEFORE the department was deleted",
        dworld.__order.indexOf("cleanup") >= 0
        && dworld.__order.indexOf("cleanup") < dworld.__order.indexOf("delete"),
        "order was [" + dworld.__order.join(", ") + "]");
    check("7  the menu numbers are untouched by a department delete",
        parse(byUuid(dworld, "n1").forward_call_actions).call_handling.business_hours.value === MENU);

    console.log("");
    console.log("NON-VACUOUS CONTROL -- the same harness must SEE the loss");
    let beforeTenant = null, beforeDept = null, from = "";
    if (REPO) {
        try {
            beforeTenant = extractMethod(execFileSync("git",
                ["show", BASE_REF + ":src/controllers/Tenant/TenantController.ts"],
                { cwd: REPO, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }), "ivrDelete");
            beforeDept = extractMethod(execFileSync("git",
                ["show", BASE_REF + ":src/controllers/Tenant/TenantDepartmentController.ts"],
                { cwd: REPO, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }), "remove");
            from = "git " + BASE_REF;
        } catch (e) { /* fall through to the shipped twins */ }
    }
    if (!beforeTenant) {
        beforeTenant = extractMethod(
            fs.readFileSync(path.join(SHIPPED, "expected/TenantController.before.ts"), "utf8"), "ivrDelete");
        beforeDept = extractMethod(
            fs.readFileSync(path.join(SHIPPED, "expected/TenantDepartmentController.before.ts"), "utf8"), "remove");
        from = "the twins in expected/";
    }
    console.log("  (pre-fix methods read from " + from + ")");
    check("8  the pre-fix menu delete differs from the fixed one", beforeTenant !== ivrText);
    check("8  the pre-fix department delete differs from the fixed one", beforeDept !== removeText);

    const oldWorld = freshWorld();
    await callIvrDelete(makeHarness(teachPreFixWhere(beforeTenant), oldWorld, "ivr"), oldWorld);
    check("8  PRE-FIX: the menu number's WHOLE routing record was DESTROYED",
        byUuid(oldWorld, "n1").forward_call_actions === null,
        "got " + String(byUuid(oldWorld, "n1").forward_call_actions)
        + " -- if this is not null the harness cannot see the defect and cases 1-7 prove nothing");
    check("8  PRE-FIX: and the closed-hours number was left broken instead",
        byUuid(oldWorld, "n2").forward_call_actions !== null
        && parse(byUuid(oldWorld, "n2").forward_call_actions)
            .condition.operational_hours.closed_hour_action.value === MENU,
        "the old statement never looked at the closed-hours slot, so it stayed pointed at a dead menu");

    const oldDept = freshWorld();
    await callDepartmentRemove(makeHarness(beforeDept, oldDept, "dept"));
    check("8  PRE-FIX: the department number's WHOLE routing record was DESTROYED",
        byUuid(oldDept, "n3").forward_call_actions === null,
        "got " + String(byUuid(oldDept, "n3").forward_call_actions));
    check("9  CONTROL FOR THE ORDER: pre-fix, the delete ran FIRST",
        oldWorld.__order.indexOf("delete") === 0 && oldDept.__order.indexOf("delete") === 0,
        "menu [" + oldWorld.__order.join(", ") + "] department [" + oldDept.__order.join(", ")
        + "] -- if the old code did not delete first, cases 4b and 6b prove nothing");

    console.log("");
    console.log("passed " + pass + ", failed " + fail);
    process.exit(fail === 0 ? 0 : 1);
})().catch((e) => { console.error("HARNESS ERROR: " + (e && e.stack)); process.exit(2); });
