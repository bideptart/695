#!/usr/bin/env node
/* C14 -- "super admin" is reserved as a custom role name.
 *
 * Two things are under test, and they must agree:
 *   1. the SOURCE decision, compiled from the real src/lib/reservedRoleNames.ts;
 *   2. the DIST block the patcher installs, taken from expected/…after.js and
 *      run as JavaScript.
 * A specification and an implementation that were never compared are two
 * opinions, not one answer.
 *
 * THE CONTROL. "Billing Admin" must be ACCEPTED by both. That one is
 * deliberate -- company-security.tsx documents that it should carry admin
 * powers -- and it is the case that stops the refusal from being a blanket
 * "no name containing ADMIN". Every custom role name live on 104.194.8.181 on
 * 21 September 2026 is checked too, so the change cannot make an existing row
 * unrenameable.
 *
 *   node backend-patches/default-api/c14-reserved-role-names/tests/c14-reserved-role-names-test.cjs
 *
 * Exit 0 = all cases pass. Exit 1 = a case failed. Exit 2 = the harness could
 * not run -- which is a failure, not a pass.
 */
"use strict";

const fs = require("fs");
const path = require("path");

const HERE = __dirname;
const SHIPPED = path.resolve(HERE, "..");
const REPO = process.env.DEFAULT_API_REPO || "";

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

function pick(relative) {
    const fromRepo = REPO ? path.join(REPO, relative) : "";
    if (fromRepo && fs.existsSync(fromRepo)) return fromRepo;
    return path.join(SHIPPED, relative);
}

/* ------------------------------------------------- 1. the source decision */

const SOURCE = pick("src/lib/reservedRoleNames.ts");
if (!fs.existsSync(SOURCE)) {
    console.error("HARNESS: no reservedRoleNames.ts at " + SOURCE);
    process.exit(2);
}
const sourceJs = ts.transpileModule(fs.readFileSync(SOURCE, "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ES2019, module: ts.ModuleKind.CommonJS },
    fileName: "reservedRoleNames.ts",
}).outputText;
const sourceMod = { exports: {} };
new Function("module", "exports", "require", sourceJs)(sourceMod, sourceMod.exports, require);
const src = sourceMod.exports;

/* ---------------------------------------------- 2. the block the dist gets */

/* The patched block is a fragment of a class method, so it is wrapped in the
   shape the compiled controller gives it: a `_super.sendError`, a `name`, and
   a `res`. Nothing about the block itself is rewritten. */
const BLOCK = path.join(SHIPPED, "expected/Roles-index.reserved-block.after.js");
if (!fs.existsSync(BLOCK)) {
    console.error("HARNESS: no patched block at " + BLOCK);
    process.exit(2);
}
const blockText = fs.readFileSync(BLOCK, "utf8");
const distFn = new Function("name", `
    let __out = null;
    const res = {};
    const _super = { sendError: { call: (self, res, message, data, status) => { __out = { message, status }; return __out; } } };
    const __run = () => {
${blockText}
        return null;
    };
    const __r = __run();
    return __out;
`);

/* --------------------------------------------------------------------- cases */

let pass = 0, fail = 0;
function check(name, cond, detail) {
    if (cond) { pass++; console.log("  ok   " + name); }
    else { fail++; console.log("  FAIL " + name + (detail ? "  -> " + detail : "")); }
}

const refusedBySource = (name) => src.reservedRoleName(name) !== null;
const refusedByDist = (name) => distFn(name) !== null;
const distMessage = (name) => (distFn(name) || {}).message || "";
const sourceMessage = (name) => {
    const reserved = src.reservedRoleName(name);
    return reserved ? src.reservedRoleNameMessage(name, reserved) : "";
};

function bothRefuse(label, name, mustNameTheWord) {
    const s = refusedBySource(name), d = refusedByDist(name);
    check(label + " -- source refuses", s, "accepted");
    check(label + " -- dist refuses", d, "accepted");
    check(label + " -- both agree", s === d);
    if (mustNameTheWord) {
        check(label + " -- source message names the reserved word",
            sourceMessage(name).toUpperCase().indexOf(mustNameTheWord.toUpperCase()) >= 0,
            sourceMessage(name));
        check(label + " -- dist message names the reserved word",
            distMessage(name).toUpperCase().indexOf(mustNameTheWord.toUpperCase()) >= 0,
            distMessage(name));
    }
}

function bothAccept(label, name) {
    const s = refusedBySource(name), d = refusedByDist(name);
    check(label + " -- source accepts", !s, "refused: " + sourceMessage(name));
    check(label + " -- dist accepts", !d, "refused: " + distMessage(name));
}

console.log("C14 -- reserved custom role names");
console.log("source : " + SOURCE);
console.log("block  : " + BLOCK);
console.log("");

console.log('THE NEW WORD -- "super admin", in every spelling');
for (const spelling of ["Super Admin", "SUPER-ADMIN", "SUPERADMIN", "super admin",
    "Super_Admin", "super  admin", "  SuPeR-aDmIn  ", "SUPER_ADMIN", "super-admin"]) {
    bothRefuse('  "' + spelling + '"', spelling, "SUPER");
}
check('the refusal for "Super Admin" names the reserved word',
    distMessage("Super Admin").indexOf("SUPER-ADMIN") >= 0, distMessage("Super Admin"));
check('and quotes what the person typed',
    distMessage("Super Admin").indexOf('"Super Admin"') >= 0, distMessage("Super Admin"));

console.log("");
console.log("THE FOUR THAT WERE ALREADY RESERVED -- still refused");
for (const spelling of ["ADMIN", "admin", " Admin ", "MANAGER", "Manager",
    "SUB-ADMIN", "SUB_ADMIN", "sub-admin", "AGENT", "agent"]) {
    bothRefuse('  "' + spelling + '"', spelling, null);
}
check('the built-in refusal keeps its exact wording',
    distMessage("ADMIN") === '"ADMIN" is the name of a built-in role. Choose a different name.',
    distMessage("ADMIN"));

console.log("");
console.log("SUPERVISOR -- a built-in key on this base, so also refused");
bothRefuse('  "Supervisor"', "Supervisor", null);

console.log("");
console.log("THE CONTROL -- these must still be ACCEPTED");
bothAccept('  "Billing Admin" (deliberate; it is meant to carry admin powers)', "Billing Admin");
bothAccept('  "Administrator"', "Administrator");
bothAccept('  "Admin Assistant"', "Admin Assistant");
bothAccept('  "Super User"', "Super User");
bothAccept('  "Superb Admin"', "Superb Admin");
bothAccept('  "Supervisors"', "Supervisors");

console.log("");
console.log("EVERY CUSTOM ROLE NAME LIVE ON 104.194.8.181, 21 SEP 2026 (16 rows)");
for (const live of ["Full access", "Custom Sub-Admin", "Company Admin",
    "Reports and monitoring", "Call flow builder", "Custom Subadmin",
    "hjbfnvcj", "kjhfgffv"]) {
    bothAccept('  "' + live + '"', live);
}

console.log("");
console.log("EMPTY AND MISSING -- not a collision, and not a crash");
for (const empty of ["", "   ", null, undefined]) {
    check("  " + JSON.stringify(empty) + " is not treated as reserved",
        !refusedBySource(empty) && !refusedByDist(empty));
}

console.log("");
console.log("THE TWO LISTS AGREE");
check("the source list holds the five built-ins plus three super-admin spellings",
    src.RESERVED_ROLE_NAMES.length === 8, String(src.RESERVED_ROLE_NAMES.length));
check("and every one of them refuses itself",
    src.RESERVED_ROLE_NAMES.every((n) => refusedBySource(n) && refusedByDist(n)));

console.log("");
console.log("passed " + pass + ", failed " + fail);
process.exit(fail === 0 ? 0 : 1);
