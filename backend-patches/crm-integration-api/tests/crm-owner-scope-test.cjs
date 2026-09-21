#!/usr/bin/env node
/* S-2 -- behavioural tenant-isolation test for CRMRepository.settings().
 *
 * WHAT THIS IS, AND WHAT IT IS NOT
 * --------------------------------
 * This is NOT a string assertion over the source. It lifts the REAL `settings`
 * method out of the real `src/repositories/CRMRepository.ts`, compiles it, and
 * RUNS it against a two-company fixture behind a stub CRMModel that implements
 * Mongo filter matching for real -- every key in the filter must equal the
 * document's value, which is exactly what makes companyId and createdById do
 * any work. Remove either key from the repository and this file fails.
 *
 * It is also NOT a live proof. It does not touch 104.194.8.181 and it writes to
 * no database. Proving it against the real MongoDB would mean creating and then
 * overwriting a CRM integration in a real tenant, which is a production write
 * and was not authorised for this correction.
 *
 * THE CONTROL THAT MAKES THE PASSES MEAN SOMETHING
 * ------------------------------------------------
 * Case 9 runs the PRE-FIX method -- read from git, at the commit this branch is
 * based on -- through the identical harness, and REQUIRES the cross-tenant
 * write to SUCCEED and leave company B's integration overwritten. If the
 * harness cannot reproduce the overwrite, it cannot prove the fix, and every
 * pass above it is vacuous.
 *
 *   node tests/crm-owner-scope-test.cjs
 *
 * Exit 0 = all cases pass. Exit 1 = a case failed. Exit 2 = harness could not
 * run -- which is a failure, not a pass.
 */
"use strict";

const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");

const REPO = process.env.CRM_API_REPO || path.resolve(__dirname, "..");
const BASE_REF = process.env.S2_BASE_REF || "76ddf9c5c52f57faeee62be6c44b306bcdf82320";

/* Audit defect D-5. This used to point at src/repositories/CRMRepository.ts,
   which is the PRE-FIX twin shipped as the patcher's input. So a bare run drove
   the unfixed code, exited 1, and printed "PWNED-BY-ALPHA" -- a shipped test
   whose default failure reads like a live breach.

   The default now drives the FIXED file, extracted from
   s2-crm-owner-scope.bundle and shipped beside it. The pre-fix twin stays
   exactly where it was and is now case 9's input by name: the control must
   still show the attack succeeding, or cases 1-8 prove nothing.

   CRM_API_REPO still overrides both, for a run against a real checkout. */
const FIXED_DEFAULT = path.join(__dirname, "../src/repositories/CRMRepository.fixed.ts");
const PREFIX_DEFAULT = path.join(__dirname, "../src/repositories/CRMRepository.ts");
const REPOSITORY = process.env.CRM_API_REPO
    ? path.join(REPO, "src/repositories/CRMRepository.ts")
    : FIXED_DEFAULT;

/* TypeScript is needed to compile the lifted method. This repository has no
   node_modules on 215 at all, so try its own, then the ambient one, then the
   sibling default-api checkout that does have it, then $TS_PATH. If none is
   found this exits 2 -- NOT 0. A harness that cannot run has not passed. */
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
    const sigAt = source.indexOf("public static async " + name + "(");
    if (sigAt < 0) return null;
    const open = source.indexOf("{", source.indexOf(")", sigAt));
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

const A = { companyUuid: "cmp-alpha", siteUuid: "site-a1", userUuid: "usr-alice", domain: "alpha" };
const A2 = { companyUuid: "cmp-alpha", siteUuid: "site-a2", userUuid: "usr-alice", domain: "alpha" };
const A_COLLEAGUE = { companyUuid: "cmp-alpha", siteUuid: "site-a1", userUuid: "usr-anne", domain: "alpha" };
const B = { companyUuid: "cmp-beta", siteUuid: "site-b1", userUuid: "usr-bob", domain: "beta" };

const ID_A = "aaaaaaaaaaaaaaaaaaaaaaaa";
const ID_B = "bbbbbbbbbbbbbbbbbbbbbbbb";

function freshDocs() {
    return [
        { _id: ID_A, type: "HUBSPOT", companyId: A.companyUuid, siteId: A.siteUuid,
          createdById: A.userUuid, settings: { apiKey: "alpha-secret" } },
        { _id: ID_B, type: "HUBSPOT", companyId: B.companyUuid, siteId: B.siteUuid,
          createdById: B.userUuid, settings: { apiKey: "beta-secret" } },
    ];
}

/* Real Mongo-ish filter matching. ObjectId values are compared by string, which
   is what mongoose does; everything else by strict equality. */
function matches(doc, filter) {
    return Object.keys(filter).every((k) => {
        const want = filter[k], got = doc[k];
        if (want && typeof want === "object" && want.__oid) return String(got) === want.__oid;
        return got === want;
    });
}

function makeHarness(methodText, docs, staleCheck) {
    const wrapper = `
class HttpException extends Error {
    constructor(status, message) { super(message); this.status = status; }
}
const mongoose = { Types: { ObjectId: function (id) { return { __oid: String(id), toString: () => String(id) }; } } };
const CRMModel = {
    findOne: async (filter) => {
        /* staleCheck models the gap between the two queries: the existence
           check passes, and by the time the update runs the row is no longer
           the caller's. It is how case 10 proves the UPDATE filter carries the
           scope on its own rather than leaning on the check above it. */
        if (__fx.staleCheck) return __fx.staleCheck(filter);
        const hit = __fx.docs.find((d) => __fx.matches(d, filter));
        return hit ? JSON.parse(JSON.stringify(hit)) : null;
    },
    findOneAndUpdate: async (filter, update, opts) => {
        const hit = __fx.docs.find((d) => __fx.matches(d, filter));
        if (!hit) return null;
        Object.assign(hit, (update && update.$set) || {});
        return JSON.parse(JSON.stringify(hit));
    },
    create: async (doc) => {
        const made = Object.assign({ _id: "new-" + (__fx.docs.length + 1) }, doc);
        __fx.docs.push(made);
        return JSON.parse(JSON.stringify(made));
    },
};
class __Repo {
${methodText}
}
module.exports = { Repo: __Repo, HttpException };
`;
    const js = ts.transpileModule(wrapper, {
        compilerOptions: { target: ts.ScriptTarget.ES2019, module: ts.ModuleKind.CommonJS },
        fileName: "harness.ts",
    }).outputText;
    const mod = { exports: {} };
    new Function("module", "exports", "require", "__fx", js)(
        mod, mod.exports, require, { docs, matches, staleCheck });
    return mod.exports.Repo;
}

async function write(Repo, user, id, type, settings) {
    try {
        const r = await Repo.settings({ id, type, settings }, user);
        return { ok: true, result: r };
    } catch (err) {
        return { ok: false, status: err && err.status, message: err && err.message };
    }
}

/* --------------------------------------------------------------------- cases */

let pass = 0, fail = 0;
function check(name, cond, detail) {
    if (cond) { pass++; console.log("  ok   " + name); }
    else { fail++; console.log("  FAIL " + name + (detail ? "  -> " + detail : "")); }
}
const apiKeyOf = (docs, id) => (docs.find((d) => d._id === id) || {}).settings?.apiKey;

(async () => {
    if (!fs.existsSync(REPOSITORY)) {
        console.error("HARNESS: no repository file at " + REPOSITORY); process.exit(2);
    }
    const fixedText = extractMethod(fs.readFileSync(REPOSITORY, "utf8"), "settings");
    if (!fixedText) { console.error("HARNESS: settings() not found"); process.exit(2); }

    console.log("S-2 tenant isolation -- CRMRepository.settings() write path");
    console.log("source : " + REPOSITORY);
    console.log("");

    console.log("ALLOWED -- the caller's own integration");
    {
        const docs = freshDocs();
        const Repo = makeHarness(fixedText, docs);
        const r = await write(Repo, A, ID_A, "HUBSPOT", { apiKey: "alpha-rotated" });
        check("1  owner updates own integration", r.ok === true, JSON.stringify(r));
        check("1  and the value really changed", apiKeyOf(docs, ID_A) === "alpha-rotated",
            "got " + apiKeyOf(docs, ID_A));
        check("1  without touching the other company's row", apiKeyOf(docs, ID_B) === "beta-secret");
    }

    console.log("");
    console.log("DENIED -- WRONG COMPANY (the defect the audit named: this one crosses tenants)");
    {
        const docs = freshDocs();
        const Repo = makeHarness(fixedText, docs);
        const r = await write(Repo, A, ID_B, "HUBSPOT", { apiKey: "PWNED-BY-ALPHA" });
        check("2  company A writing company B's integration is refused", r.ok === false, JSON.stringify(r));
        check("2  with 404, not a distinguishable 403", r.status === 404, "got " + r.status);
        check("2  and B's integration is UNCHANGED", apiKeyOf(docs, ID_B) === "beta-secret",
            "B now holds: " + apiKeyOf(docs, ID_B));
    }
    {
        const docs = freshDocs();
        const Repo = makeHarness(fixedText, docs);
        const r = await write(Repo, B, ID_A, "HUBSPOT", { apiKey: "PWNED-BY-BETA" });
        check("3  refused in the other direction too", r.ok === false, JSON.stringify(r));
        check("3  and A's integration is UNCHANGED", apiKeyOf(docs, ID_A) === "alpha-secret");
    }

    console.log("");
    console.log("DENIED -- same company, WRONG PERSON");
    {
        const docs = freshDocs();
        const Repo = makeHarness(fixedText, docs);
        const r = await write(Repo, A_COLLEAGUE, ID_A, "HUBSPOT", { apiKey: "anne-was-here" });
        check("4  a colleague in the same company cannot write it", r.ok === false, JSON.stringify(r));
        check("4  and the value is unchanged", apiKeyOf(docs, ID_A) === "alpha-secret");
    }

    console.log("");
    console.log("BOUNDARY, stated rather than assumed -- the scope is company + creator, NOT site");
    {
        const docs = freshDocs();
        const Repo = makeHarness(fixedText, docs);
        const r = await write(Repo, A2, ID_A, "HUBSPOT", { apiKey: "alpha-from-site-2" });
        check("5  same person, different site, still succeeds (siteId is not in the filter)",
            r.ok === true, JSON.stringify(r));
    }

    console.log("");
    console.log("NO ORACLE -- 'not yours' and 'not there' are one answer");
    {
        const docs = freshDocs();
        const Repo = makeHarness(fixedText, docs);
        const notYours = await write(Repo, A, ID_B, "HUBSPOT", { apiKey: "x" });
        const notThere = await write(Repo, A, "cccccccccccccccccccccccc", "HUBSPOT", { apiKey: "x" });
        check("6  identical status", notYours.status === notThere.status,
            notYours.status + " vs " + notThere.status);
        check("6  identical message", notYours.message === notThere.message,
            notYours.message + " vs " + notThere.message);
    }

    console.log("");
    console.log("WRONG TYPE -- the id alone is not enough");
    {
        const docs = freshDocs();
        const Repo = makeHarness(fixedText, docs);
        const r = await write(Repo, A, ID_A, "ZOHO", { apiKey: "wrong-type" });
        check("7  own id under the wrong type is refused", r.ok === false, JSON.stringify(r));
    }

    console.log("");
    console.log("EMPTY / DEFAULT -- no id means create, scoped to the caller");
    {
        const docs = freshDocs();
        const Repo = makeHarness(fixedText, docs);
        const r = await write(Repo, A, undefined, "ZOHO", { apiKey: "brand-new" });
        check("8  a create with no id succeeds", r.ok === true, JSON.stringify(r));
        const made = docs[docs.length - 1];
        check("8  and is stamped with the caller's company", made.companyId === A.companyUuid);
        check("8  and the caller's user id", made.createdById === A.userUuid);
    }

    console.log("");
    console.log("STALE / CONCURRENT -- why the scope is on BOTH queries, not just the check");
    {
        /* The existence check and the update are two separate round trips with
           nothing holding them together. Here the check is made to pass while
           the stored row belongs to company B. If only the findOne carried the
           scope, the update would go through and overwrite B. */
        const docs = freshDocs();
        const Repo = makeHarness(fixedText, docs, () => ({
            _id: ID_B, type: "HUBSPOT", companyId: A.companyUuid,
            createdById: A.userUuid, settings: { apiKey: "looked-fine" },
        }));
        const r = await write(Repo, A, ID_B, "HUBSPOT", { apiKey: "PWNED-VIA-RACE" });
        check("10 a passing check does not carry the write through",
            apiKeyOf(docs, ID_B) === "beta-secret",
            "B holds: " + apiKeyOf(docs, ID_B));
        check("10 and the caller is told nothing was written",
            r.ok === true && r.result === null, JSON.stringify(r));
    }

    console.log("");
    console.log("NON-VACUOUS CONTROL -- the same harness must SEE the old overwrite");
    let beforeText = null;
    /* With CRM_API_REPO set we are in a real checkout, so read the pre-fix
       method from git at the base commit. Without it we are in the frontend
       repo, where that commit does not exist and `git show` fails -- which is
       why this used to be an exit-2 harness failure. The pre-fix twin shipped
       beside the patch is the same bytes, and is read from disk instead. */
    try {
        if (process.env.CRM_API_REPO) {
            const before = execFileSync("git", ["show", BASE_REF + ":src/repositories/CRMRepository.ts"],
                { cwd: REPO, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
            beforeText = extractMethod(before, "settings");
            console.log("control: " + BASE_REF.slice(0, 8) + ":src/repositories/CRMRepository.ts (from git)");
        } else {
            beforeText = extractMethod(fs.readFileSync(PREFIX_DEFAULT, "utf8"), "settings");
            console.log("control: " + PREFIX_DEFAULT + " (the pre-fix twin on disk)");
        }
    } catch (e) {
        console.log("  FAIL 9  could not read the pre-fix method: " + e.message);
        fail++;
    }
    if (beforeText) {
        check("9  the pre-fix method differs from the fixed one", beforeText !== fixedText);
        const docs = freshDocs();
        const Old = makeHarness(beforeText, docs);
        const r = await write(Old, A, ID_B, "HUBSPOT", { apiKey: "PWNED-BY-ALPHA" });
        check("9  PRE-FIX: company A's write into company B SUCCEEDED", r.ok === true,
            JSON.stringify(r) + " -- if this is not a success the harness cannot see the bug and cases 1-8 prove nothing");
        check("9  PRE-FIX: and B's integration was overwritten",
            apiKeyOf(docs, ID_B) === "PWNED-BY-ALPHA",
            "B holds: " + apiKeyOf(docs, ID_B) + " -- the harness did not reproduce the overwrite");
        const docs2 = freshDocs();
        const Old2 = makeHarness(beforeText, docs2);
        const own = await write(Old2, A, ID_A, "HUBSPOT", { apiKey: "alpha-rotated" });
        check("9  PRE-FIX: own-company write also worked (the fix did not just break the feature)",
            own.ok === true, JSON.stringify(own));
    }

    console.log("");
    console.log("passed " + pass + ", failed " + fail);
    process.exit(fail === 0 ? 0 : 1);
})().catch((e) => { console.error("HARNESS ERROR: " + (e && e.stack)); process.exit(2); });
