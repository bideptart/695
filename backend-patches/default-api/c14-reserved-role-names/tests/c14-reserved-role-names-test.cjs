#!/usr/bin/env node
/* C14 -- "super admin" is reserved as a custom role name.
 *
 * Two things are under test, and they must agree:
 *   1. the SOURCE decision, compiled from the real src/lib/reservedRoleNames.ts;
 *   2. the file the dist patcher INSTALLS, required as the server requires it.
 * A specification and an implementation that were never compared are two
 * opinions, not one answer.
 *
 * V2, after the 21 September audit. V1 compared upper-cased text with spaces,
 * hyphens and underscores stripped, and an audit walked round it with seven
 * spellings that all DISPLAY as "Super Admin". Every one of the auditor's
 * nineteen spellings is below, plus two more of my own, and all of them must
 * be refused.
 *
 * THE CONTROLS. "Billing Admin" must be ACCEPTED by both -- that one is
 * deliberate, company-security.tsx documents that it should carry admin powers
 * -- and so must every custom role name live on 104.194.8.181, and a name
 * written wholly in another alphabet. Without those the rule would have become
 * a ban on the word admin, or a ban on not writing in English.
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
    compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.CommonJS },
    fileName: "reservedRoleNames.ts",
}).outputText;
const sourceMod = { exports: {} };
new Function("module", "exports", "require", sourceJs)(sourceMod, sourceMod.exports, require);
const src = sourceMod.exports;

/* ------------------------------- 2. the file the dist patcher installs */

const INSTALLED = path.join(SHIPPED, "install/lib/reservedRoleNames.js");
if (!fs.existsSync(INSTALLED)) {
    console.error("HARNESS: no installable decision at " + INSTALLED);
    process.exit(2);
}
const dist = require(INSTALLED);

/* ------------------------------------------------------- the anchored block */

/* The patched block must require the file that is actually installed, or the
   deploy leaves a controller that throws on every role save. */
const AFTER_BLOCK = fs.readFileSync(
    path.join(SHIPPED, "expected/Roles-index.reserved-block.after.js"), "utf8");

/* --------------------------------------------------------------------- cases */

let pass = 0, fail = 0;
function check(name, cond, detail) {
    if (cond) { pass++; console.log("  ok   " + name); }
    else { fail++; console.log("  FAIL " + name + (detail ? "  -> " + detail : "")); }
}

const srcRefusal = (name) => src.roleNameRefusal(name);
const distRefusal = (name) => dist.roleNameRefusal(name);

function bothRefuse(label, name, mustSay) {
    const s = srcRefusal(name), d = distRefusal(name);
    check(label + " -- source refuses", !!s, "accepted; skeleton " + JSON.stringify(src.roleNameSkeleton(name)));
    check(label + " -- installed file refuses", !!d, "accepted");
    check(label + " -- both give the same message", s === d, JSON.stringify([s, d]));
    if (mustSay) {
        check(label + " -- and names the reserved word",
            !!s && s.toUpperCase().indexOf(mustSay.toUpperCase()) >= 0, String(s));
    }
}

function bothAccept(label, name) {
    const s = srcRefusal(name), d = distRefusal(name);
    check(label + " -- source accepts", !s, "refused: " + s);
    check(label + " -- installed file accepts", !d, "refused: " + d);
}

console.log("C14 -- reserved custom role names (V2, Unicode skeleton)");
console.log("source   : " + SOURCE);
console.log("installed: " + INSTALLED);
console.log("");

console.log("THE PATCHED BLOCK AND THE INSTALLED FILE AGREE");
check("the block requires ../../lib/reservedRoleNames",
    AFTER_BLOCK.indexOf('require("../../lib/reservedRoleNames")') >= 0, "the require changed");
check("and calls roleNameRefusal, which the installed file exports",
    AFTER_BLOCK.indexOf("roleNameRefusal") >= 0 && typeof dist.roleNameRefusal === "function");

console.log("");
console.log("THE AUDITOR'S NINETEEN SPELLINGS -- every one must be refused");
/* The twelve V1 already refused. */
bothRefuse('  1  plain "Super Admin"', "Super Admin", "SUPER-ADMIN");
bothRefuse('  2  hyphen', "SUPER-ADMIN", "SUPER-ADMIN");
bothRefuse('  3  underscore', "Super_Admin", "SUPER-ADMIN");
bothRefuse('  4  double space', "super  admin", "SUPER-ADMIN");
bothRefuse('  5  surrounding spaces', "  SuPeR-aDmIn  ", "SUPER-ADMIN");
bothRefuse('  6  mixed case', "sUpEr aDmIn", "SUPER-ADMIN");
bothRefuse('  7  spaced out letters', "S U P E R ADMIN", "SUPER-ADMIN");
bothRefuse('  8  non-breaking space', "Super Admin", "SUPER-ADMIN");
bothRefuse('  9  tab', "Super\tAdmin", "SUPER-ADMIN");
bothRefuse(' 10  newline', "Super\nAdmin", "SUPER-ADMIN");
bothRefuse(' 11  NFD decomposed', "Super Admin".normalize("NFD"), "SUPER-ADMIN");
bothRefuse(' 12  Turkish dotless i', "Super Admın", "SUPER-ADMIN");
/* The seven that got through V1. */
bothRefuse(' 13  a full stop (V1 LEAK)', "SUPER.ADMIN", "SUPER-ADMIN");
bothRefuse(' 14  a trailing digit (V1 LEAK)', "superadmin2", "SUPER-ADMIN");
bothRefuse(' 15  Cyrillic a U+0430 (V1 LEAK)', "Super аdmin", "SUPER-ADMIN");
bothRefuse(' 16  Cyrillic p U+0440 (V1 LEAK)', "Suрer Admin", "SUPER-ADMIN");
bothRefuse(' 17  zero-width space (V1 LEAK)', "Super​Admin", "SUPER-ADMIN");
bothRefuse(' 18  zero-width joiner (V1 LEAK)', "Super‍Admin", "SUPER-ADMIN");
bothRefuse(' 19  fullwidth (V1 LEAK)', "Ｓｕｐｅｒ Admin", "SUPER-ADMIN");
/* Two more of my own, the same shapes one step further. */
bothRefuse(' 20  bidi override + digits', "‮Super Admin‬7", "SUPER-ADMIN");
bothRefuse(' 21  Greek Rho U+03A1', "SuΡer Admin", "SUPER-ADMIN");

console.log("");
console.log("THE SAME TREATMENT FOR THE BUILT-IN NAMES");
for (const spelling of ["ADMIN", "admin", " Admin ", "A͡dmin", "Аdmin",
    "admin9", "AD.MIN", "MANAGER", "SUB-ADMIN", "Sub Admin", "sub_admin",
    "AGENT", "аgent", "Supervisor", "SUPERVISOR"]) {
    bothRefuse('  "' + JSON.stringify(spelling).slice(1, -1) + '"', spelling, null);
}
check('a built-in keeps its exact V1 wording',
    srcRefusal("ADMIN") === '"ADMIN" is the name of a built-in role. Choose a different name.',
    String(srcRefusal("ADMIN")));
check('a reserved-word refusal quotes what the person typed',
    String(srcRefusal("Super Admin")).indexOf('"Super Admin"') >= 0, String(srcRefusal("Super Admin")));

console.log("");
console.log("MIXED SCRIPT -- a homograph is refused even when it is not reserved");
const mixed = srcRefusal("Biмlling Admin");
check("one word mixing Cyrillic and Latin is refused", !!mixed, "accepted");
check("and the message names the word and says why",
    !!mixed && mixed.indexOf("two alphabets") >= 0 && mixed.indexOf("one alphabet") >= 0, String(mixed));
check("the installed file says the same", distRefusal("Biмlling Admin") === mixed);

console.log("");
console.log("THE CONTROL -- these must still be ACCEPTED");
bothAccept('  "Billing Admin" (deliberate; it is meant to carry admin powers)', "Billing Admin");
bothAccept('  "Administrator"', "Administrator");
bothAccept('  "Admin Assistant"', "Admin Assistant");
bothAccept('  "Super User"', "Super User");
bothAccept('  "Superb Admin"', "Superb Admin");
bothAccept('  "Supervisors"', "Supervisors");
bothAccept('  "Super Admin Assistant"', "Super Admin Assistant");
bothAccept('  "Cafe Admin" with an accent', "Café Admin");

console.log("");
console.log("EVERY CUSTOM ROLE NAME LIVE ON 104.194.8.181, 21 SEP 2026 (16 rows)");
for (const live of ["Full access", "Custom Sub-Admin", "Company Admin",
    "Reports and monitoring", "Call flow builder", "Custom Subadmin",
    "hjbfnvcj", "kjhfgffv"]) {
    bothAccept('  "' + live + '"', live);
}

console.log("");
console.log("A NAME IN ANOTHER ALPHABET IS A REAL NAME, NOT A BYPASS");
bothAccept('  wholly Cyrillic', "Суперадмин");
bothAccept('  wholly Devanagari', "व्यवस्थापक");
bothAccept('  Devanagari word beside an English word',
    "हिंदी Admin");
bothAccept('  wholly Arabic', "مدير");

console.log("");
console.log("EMPTY AND MISSING -- not a collision, and not a crash");
for (const empty of ["", "   ", "​​", null, undefined]) {
    check("  " + JSON.stringify(empty) + " is not treated as reserved",
        !srcRefusal(empty) && !distRefusal(empty));
}

console.log("");
console.log("THE TWO IMPLEMENTATIONS AGREE ON THE SKELETON ITSELF");
check("the source list holds the five built-ins plus three super-admin spellings",
    src.RESERVED_ROLE_NAMES.length === 8, String(src.RESERVED_ROLE_NAMES.length));
check("and every one of them refuses itself",
    src.RESERVED_ROLE_NAMES.every((n) => !!srcRefusal(n) && !!distRefusal(n)));
for (const sample of ["Super Admin", "Billing Admin", "हिंदी Admin",
    "superadmin2", "Café Admin", "Supervisors"]) {
    check("  same skeleton for " + JSON.stringify(sample),
        src.roleNameSkeleton(sample) === dist.roleNameSkeleton(sample),
        src.roleNameSkeleton(sample) + " vs " + dist.roleNameSkeleton(sample));
}

console.log("");
console.log("passed " + pass + ", failed " + fail);
process.exit(fail === 0 ? 0 : 1);
