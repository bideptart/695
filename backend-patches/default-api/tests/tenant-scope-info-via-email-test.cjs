#!/usr/bin/env node
/* S-1 -- behavioural tenant-isolation test for POST /api/user/info/via/email.
 *
 * WHAT THIS IS, AND WHAT IT IS NOT
 * --------------------------------
 * This is NOT a string assertion over the source. It lifts the REAL
 * `infoViaEmail` method out of the real `src/controllers/UserController.ts`,
 * compiles it, and RUNS it against a two-company fixture behind stub models
 * that implement Sequelize's `findOne({ where })` matching for real. So the
 * thing under test is the actual query filter the server ships, not a
 * paraphrase of it. Delete the scoping from the controller and this file fails.
 *
 * It is also NOT a live proof. It does not touch 104.194.8.181 and it creates
 * no account. The live attack/control pair for this route is written out,
 * deliberately unfired, in tests/verify-people-access-holes.sh part 3 -- firing
 * it needs two disposable accounts in two different companies, which is a WRITE
 * to production and was not authorised for this correction.
 *
 * THE CONTROL THAT MAKES THE PASSES MEAN SOMETHING
 * ------------------------------------------------
 * Case 9 runs the PRE-FIX method -- read from git, at the commit this branch is
 * based on -- through the exact same harness, and REQUIRES the cross-tenant read
 * to succeed and hand over the other company's `db_name`. If the harness cannot
 * reproduce the bug, it cannot prove the fix, and every pass above it is
 * vacuous. A zero proves nothing until the same search finds a control of the
 * same shape.
 *
 *   node tests/tenant-scope-info-via-email-test.cjs
 *
 * Exit 0 = all cases pass. Exit 1 = a case failed. Exit 2 = harness could not
 * run (source not found, method not found) -- which is a failure, not a pass.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const REPO = process.env.DEFAULT_API_REPO || path.resolve(__dirname, "..");
const CONTROLLER = path.join(REPO, "src/controllers/UserController.ts");
const BASE_REF = process.env.S1_BASE_REF || "97553abacaa01ee334b987a049a3bc85f9d986ce";

/* TypeScript is needed to compile the lifted method. A fresh clone has no
   node_modules, so try the repo's own, then the ambient one, then the sibling
   checkout on 215 that does have it, then $TS_PATH. If none is found this
   exits 2 -- NOT 0. A harness that cannot run has not passed. */
const TS_CANDIDATES = [
    path.join(REPO, "node_modules/typescript"),
    "typescript",
    "/home/ucaas/UCAAS/mcm-repos/default-api/node_modules/typescript",
    process.env.TS_PATH,
].filter(Boolean);
let ts = null;
for (const c of TS_CANDIDATES) {
    try { ts = require(c); break; } catch (e) { /* try the next */ }
}
if (!ts) {
    console.error("HARNESS: cannot load typescript. Tried:\n  " + TS_CANDIDATES.join("\n  "));
    console.error("Set TS_PATH to a typescript install, or run from a checkout with node_modules.");
    process.exit(2);
}

/* ---------------------------------------------------------------- extraction */

function extractMethod(source, name) {
    const sigAt = source.indexOf("public async " + name + "(");
    if (sigAt < 0) return null;
    const open = source.indexOf("{", sigAt);
    if (open < 0) return null;
    // Brace-match, skipping string and comment bodies so a `{` inside either
    // cannot end the method early.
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

const COMPANY_A = {
    uuid: "cmp-aaaaaaaa", payment_status: "paid", db_name: "mcm_alpha_1111111111",
    plan_uuid: "plan-1", amount: 100, plan_duration: 1, plan_start_date: "2026-01-01",
    plan_expiration_date: "2027-01-01", plan_status: "active",
    address: "1 Alpha Street", total_licenses: 10,
};
const COMPANY_B = {
    uuid: "cmp-bbbbbbbb", payment_status: "overdue", db_name: "mcm_beta_2222222222",
    plan_uuid: "plan-2", amount: 900, plan_duration: 12, plan_start_date: "2026-02-02",
    plan_expiration_date: "2027-02-02", plan_status: "active",
    address: "2 Beta Road", total_licenses: 250,
};
const COMPANIES = [COMPANY_A, COMPANY_B];
const USERS = [
    { uuid: "u-alice", email: "alice@alpha.example", company_uuid: COMPANY_A.uuid },
    { uuid: "u-anne",  email: "anne@alpha.example",  company_uuid: COMPANY_A.uuid },
    { uuid: "u-bob",   email: "bob@beta.example",    company_uuid: COMPANY_B.uuid },
];
const PLANS = [
    { uuid: "plan-1", plan_name: "Alpha Plan", cost: [{ type: "Monthly", price: 10 }] },
    { uuid: "plan-2", plan_name: "Beta Plan",  cost: [{ type: "Yearly",  price: 900 }] },
];

/* Real `where` matching: every key in `where` must equal the row's value. This
   is the behaviour the fix depends on -- adding company_uuid to the where
   clause must actually exclude rows from other companies. */
function findOneWhere(rows, options) {
    const where = (options && options.where) || {};
    const keys = Object.keys(where);
    const hit = rows.find((r) => keys.every((k) => r[k] === where[k]));
    return hit ? Object.assign({}, hit) : null;
}

function makeHarness(methodText) {
    const wrapper = `
class __Base {
    sendError(res, message, data = null, statusCode = 422) {
        return res.__send(statusCode, { success: false, message, ...(data ? { data } : {}) });
    }
}
const sendSuccess = (res, message, data) => res.__send(200, { success: true, message, data });
const User = { findOne: async (o) => __fx.findOneWhere(__fx.USERS, o) };
const Company = { findOne: async (o) => __fx.findOneWhere(__fx.COMPANIES, o) };
const Plan = { findOne: async (o) => __fx.findOneWhere(__fx.PLANS, o) };
const RequestPlan = { findOne: async () => null };
const AuthController = { getPlanLabel: (n) => (Number(n) === 1 ? "Monthly" : "Yearly") };
const CommonHelper = { getPlanCost: async (c) => ({ price: c.price }) };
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
    const fn = new Function("module", "exports", "require", "__fx", js);
    fn(mod, mod.exports, require, { USERS, COMPANIES, PLANS, findOneWhere });
    return new mod.exports.Ctrl();
}

async function call(ctrl, callerCompanyUuid, email) {
    let captured = null;
    const res = { __send: (status, body) => { captured = { status, body }; return body; } };
    const req = { body: { email } };
    if (callerCompanyUuid !== undefined) {
        req.auth = { uuid: "u-caller", company_uuid: callerCompanyUuid };
    }
    try {
        await ctrl.infoViaEmail(req, res);
    } catch (err) {
        return { status: "THREW", body: { message: String(err && err.message) } };
    }
    return captured || { status: "NO_RESPONSE", body: {} };
}

const leaks = (r, needle) => JSON.stringify(r.body || {}).includes(needle);

/* --------------------------------------------------------------------- cases */

let pass = 0, fail = 0;
function check(name, cond, detail) {
    if (cond) { pass++; console.log("  ok   " + name); }
    else { fail++; console.log("  FAIL " + name + (detail ? "  -> " + detail : "")); }
}

(async () => {
    if (!fs.existsSync(CONTROLLER)) {
        console.error("HARNESS: no controller at " + CONTROLLER); process.exit(2);
    }
    const fixedText = extractMethod(fs.readFileSync(CONTROLLER, "utf8"), "infoViaEmail");
    if (!fixedText) { console.error("HARNESS: infoViaEmail not found in " + CONTROLLER); process.exit(2); }

    console.log("S-1 tenant isolation -- POST /api/user/info/via/email");
    console.log("source : " + CONTROLLER);
    console.log("");
    const ctrl = makeHarness(fixedText);

    console.log("ALLOWED -- the caller's own company");
    const own = await call(ctrl, COMPANY_A.uuid, "alice@alpha.example");
    check("1  own record returns 200", own.status === 200, "got " + own.status);
    check("1  and carries this company's db_name", leaks(own, COMPANY_A.db_name));

    const colleague = await call(ctrl, COMPANY_A.uuid, "anne@alpha.example");
    check("2  a colleague in the same company returns 200", colleague.status === 200, "got " + colleague.status);
    check("2  and carries this company's db_name", leaks(colleague, COMPANY_A.db_name));

    console.log("");
    console.log("DENIED -- WRONG COMPANY (the defect the audit named)");
    const cross = await call(ctrl, COMPANY_A.uuid, "bob@beta.example");
    check("3  A asking for B is refused 403", cross.status === 403, "got " + cross.status);
    check("3  and B's db_name does not appear", !leaks(cross, COMPANY_B.db_name));
    check("3  and no company_info is returned", !leaks(cross, "company_info"));

    const back = await call(ctrl, COMPANY_B.uuid, "alice@alpha.example");
    check("4  B asking for A is refused 403 (both directions)", back.status === 403, "got " + back.status);
    check("4  and A's db_name does not appear", !leaks(back, COMPANY_A.db_name));

    console.log("");
    console.log("EMPTY / DEFAULT, and no enumeration oracle");
    const unknown = await call(ctrl, COMPANY_A.uuid, "nobody@nowhere.example");
    check("5  an address with no account is refused 403", unknown.status === 403, "got " + unknown.status);
    check("5  identically to a real address in another company (no oracle)",
        JSON.stringify(unknown) === JSON.stringify(cross),
        "refusals differ: " + JSON.stringify(unknown) + " vs " + JSON.stringify(cross));

    const blank = await call(ctrl, COMPANY_A.uuid, "");
    check("6  an empty e-mail is refused, not answered", blank.status === 403, "got " + blank.status);

    console.log("");
    console.log("MISSING AUTH CONTEXT -- failure and recovery");
    const noauth = await call(ctrl, undefined, "bob@beta.example");
    check("7  no req.auth refuses 403 rather than falling back to open", noauth.status === 403, "got " + noauth.status);
    check("7  and leaks no db_name", !leaks(noauth, COMPANY_B.db_name) && !leaks(noauth, COMPANY_A.db_name));

    const emptyAuth = await call(ctrl, "", "bob@beta.example");
    check("8  an empty company_uuid refuses 403", emptyAuth.status === 403, "got " + emptyAuth.status);

    console.log("");
    console.log("NON-VACUOUS CONTROL -- the same harness must SEE the old bug");
    let beforeText = null;
    try {
        const before = execFileSync("git", ["show", BASE_REF + ":src/controllers/UserController.ts"],
            { cwd: REPO, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
        beforeText = extractMethod(before, "infoViaEmail");
    } catch (e) {
        console.log("  FAIL 9  could not read the pre-fix method at " + BASE_REF + ": " + e.message);
        fail++;
    }
    if (beforeText) {
        check("9  the pre-fix method differs from the fixed one", beforeText !== fixedText);
        const old = makeHarness(beforeText);
        const oldCross = await call(old, COMPANY_A.uuid, "bob@beta.example");
        check("9  PRE-FIX: A asking for B succeeded (200)", oldCross.status === 200,
            "got " + oldCross.status + " -- if this is not 200 the harness cannot see the bug and cases 1-8 prove nothing");
        check("9  PRE-FIX: and handed over B's db_name", leaks(oldCross, COMPANY_B.db_name),
            "the harness did not reproduce the leak, so it cannot prove the fix");
        const oldOwn = await call(old, COMPANY_A.uuid, "alice@alpha.example");
        check("9  PRE-FIX: own-company read also worked (fix did not just break it)", oldOwn.status === 200,
            "got " + oldOwn.status);
    }

    console.log("");
    console.log("passed " + pass + ", failed " + fail);
    process.exit(fail === 0 ? 0 : 1);
})().catch((e) => { console.error("HARNESS ERROR: " + (e && e.stack)); process.exit(2); });
