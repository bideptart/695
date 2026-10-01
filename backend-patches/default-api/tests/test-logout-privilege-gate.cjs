#!/usr/bin/env node
/*
 * Q-2 logout privilege gate - allowed AND denied, against the REAL compiled method.
 *
 * WHAT THIS IS
 * ============
 * This does not assert on strings in a file. It lifts the actual `logout(req, res)`
 * method out of a real dist/controllers/AuthController.js - by brace-matching the
 * bytes, not by reimplementing them - drops it into a class with the same shape the
 * compiled controller has, and calls it. The `__awaiter` helper is lifted verbatim
 * from the same file too, so the async machinery under test is the shipped one.
 *
 * WHY IT TAKES TWO FILES
 * ======================
 * A gate test that only ever sees the patched file can pass vacuously: if the
 * harness's stubs happened to make every request fail, every "denied" case would
 * pass and every "allowed" case would be the only thing catching it. So the same
 * harness also runs the PRE-FIX method and REQUIRES THE ATTACK TO SUCCEED there.
 * If the pre-fix attack does not succeed, the harness is lying and the run fails.
 *
 * USAGE
 *   node test-logout-privilege-gate.js <pre-fix AuthController.js> <patched AuthController.js>
 *
 * Exit 0 only when every case passes. Nothing here touches a network, a database,
 * a real account or a live host.
 */

"use strict";

const fs = require("fs");
const path = require("path");

/* ------------------------------------------------------------------ *
 * Lifting real code out of the compiled file
 * ------------------------------------------------------------------ */

/* Brace-match from `openIndex` (which must point at a `{`), skipping string
   literals and comments so a `{` inside either does not confuse the count.
   The logout method contains no regex literals; if one is ever added here,
   this matcher must learn about them. */
function matchBraces(src, openIndex) {
    if (src[openIndex] !== "{") throw new Error("matchBraces: index " + openIndex + " is not '{'");
    let depth = 0;
    let i = openIndex;
    const NORMAL = 0, LINE = 1, BLOCK = 2, SQ = 3, DQ = 4, TICK = 5;
    let state = NORMAL;
    for (; i < src.length; i++) {
        const c = src[i], d = src[i + 1];
        if (state === NORMAL) {
            if (c === "/" && d === "/") { state = LINE; i++; continue; }
            if (c === "/" && d === "*") { state = BLOCK; i++; continue; }
            if (c === "'") { state = SQ; continue; }
            if (c === '"') { state = DQ; continue; }
            if (c === "`") { state = TICK; continue; }
            if (c === "{") { depth++; continue; }
            if (c === "}") { depth--; if (depth === 0) return i; continue; }
            continue;
        }
        if (state === LINE) { if (c === "\n") state = NORMAL; continue; }
        if (state === BLOCK) { if (c === "*" && d === "/") { state = NORMAL; i++; } continue; }
        if (c === "\\") { i++; continue; }
        if (state === SQ && c === "'") state = NORMAL;
        else if (state === DQ && c === '"') state = NORMAL;
        else if (state === TICK && c === "`") state = NORMAL;
    }
    throw new Error("matchBraces: unbalanced braces from index " + openIndex);
}

/** The verbatim `logout(req, res) { ... }` method text. */
function liftLogoutMethod(src, label) {
    const sig = "\n    logout(req, res) {";
    const at = src.indexOf(sig);
    if (at < 0) throw new Error(label + ": could not find the logout method signature");
    if (src.indexOf(sig, at + 1) >= 0) throw new Error(label + ": more than one logout method - refusing to guess");
    const open = at + sig.length - 1;          // the '{' of the signature
    const close = matchBraces(src, open);
    return src.slice(at + 1, close + 1);
}

/** The verbatim `var __awaiter = ...;` helper. */
function liftAwaiter(src, label) {
    const at = src.indexOf("var __awaiter = ");
    if (at < 0) throw new Error(label + ": no __awaiter helper in this file");
    const open = src.indexOf("{", at);
    const close = matchBraces(src, open);
    const semi = src.indexOf(";", close);
    return src.slice(at, semi + 1);
}

/* ------------------------------------------------------------------ *
 * The fixture world
 * ------------------------------------------------------------------ */

const COMPANY_A = "comp-aaaaaaaa";
const COMPANY_B = "comp-bbbbbbbb";

/* uuid -> what the users table holds, and what the role resolver would say. */
const PEOPLE = {
    "u-agent-a":  { company_uuid: COMPANY_A, systemRole: "AGENT",  authRole: "AGENT" },
    "u-other-a":  { company_uuid: COMPANY_A, systemRole: "AGENT",  authRole: "AGENT" },
    "u-admin-a":  { company_uuid: COMPANY_A, systemRole: "ADMIN",  authRole: "ADMIN" },
    "u-admin-b":  { company_uuid: COMPANY_B, systemRole: "ADMIN",  authRole: "ADMIN" },
    "u-other-b":  { company_uuid: COMPANY_B, systemRole: "AGENT",  authRole: "AGENT" },
    "u-global":   { company_uuid: COMPANY_A, systemRole: null,     authRole: "GLOBAL" },
    /* An account owner whose users.company_uuid is blank - AuthMiddleware itself
       guards against this with `user.company_uuid || user.company.uuid`, so the
       gate must fall back to req.auth.company_uuid rather than refuse. */
    "u-admin-nc": { company_uuid: "",        systemRole: "ADMIN",  authRole: "ADMIN" },
    /* A custom role that resolves to nothing. Must be refused, not allowed. */
    "u-murky":    { company_uuid: COMPANY_A, systemRole: null,     authRole: "Custom Sub-Admin" },
};

/* uuid -> live session rows in devices_securities */
function sessionsFor(uuid) {
    return [
        { uuid: uuid + "-sess-1", user_uuid: uuid, token: "enc:tok-" + uuid },
        { uuid: uuid + "-sess-2", user_uuid: uuid, token: "enc:other-" + uuid },
    ];
}

function authFor(uuid, overrides) {
    const p = PEOPLE[uuid] || {};
    return Object.assign({
        uuid: uuid,
        role: p.authRole,
        company_uuid: p.company_uuid,
        token: "tok-" + uuid,
    }, overrides || {});
}

/* ------------------------------------------------------------------ *
 * Building a callable controller from real bytes
 * ------------------------------------------------------------------ */

function buildController(filePath, label, opts) {
    const src = fs.readFileSync(filePath, "utf8");
    const body = `
${liftAwaiter(src, label)}
class Base {
    sendError(res, message, data, statusCode) {
        return res.__record(statusCode || 400, { message: (message && message.message) || message });
    }
}
class AuthController extends Base {
${liftLogoutMethod(src, label)}
    static logOutUser(payload) { return __hooks.logOutUser(payload); }
}
return AuthController;
`;

    const Op = { in: Symbol("in"), notIn: Symbol("notIn") };

    const hooks = { calls: [], logOutUser: null };
    hooks.logOutUser = function (payload) {
        hooks.calls.push(payload);
        return Promise.resolve({ success: 1, message: "Logged out successfully" });
    };

    const User_1 = {
        default: {
            findAll(query) {
                const clause = (query && query.where && query.where.uuid) || {};
                const wanted = clause[Op.in] || [];
                return Promise.resolve(
                    wanted
                        .filter((u) => Object.prototype.hasOwnProperty.call(PEOPLE, u))
                        .map((u) => ({ uuid: u, company_uuid: PEOPLE[u].company_uuid }))
                );
            },
            findOne(query) {
                const u = query && query.where && query.where.uuid;
                if (!Object.prototype.hasOwnProperty.call(PEOPLE, u)) return Promise.resolve(null);
                return Promise.resolve({ uuid: u, company_uuid: PEOPLE[u].company_uuid });
            },
        },
    };

    const DeviceSecurityModel_1 = {
        default: {
            findAll(query) {
                const uuid = query && query.where && query.where.user_uuid;
                const excluded = (query.where.token && query.where.token[Op.notIn]) || [];
                return Promise.resolve(sessionsFor(uuid).filter((r) => excluded.indexOf(r.token) < 0));
            },
        },
    };

    const CommonHelper_1 = { default: { encrypt: (t) => Promise.resolve("enc:" + t) } };
    const responseHelper_1 = { sendSuccess: (res, message) => res.__record(200, { message: message }) };

    const fakeRequire = function (id) {
        if (id === "../services/RoleResolverService") {
            if (opts && opts.resolverThrows) throw new Error("resolver unavailable (simulated)");
            return {
                default: {
                    resolveCaller(auth) {
                        if (opts && opts.resolverRejects) return Promise.reject(new Error("database unreachable (simulated)"));
                        const p = PEOPLE[auth && auth.uuid];
                        return Promise.resolve({ uuid: auth && auth.uuid, systemRole: p ? p.systemRole : null });
                    },
                },
            };
        }
        throw new Error(label + ": unexpected require(" + JSON.stringify(id) + ") from the lifted method");
    };

    /* eslint-disable no-new-func */
    const factory = new Function(
        "require", "CommonHelper_1", "DeviceSecurityModel_1", "sequelize_1",
        "responseHelper_1", "User_1", "__hooks",
        body
    );
    const Controller = factory(
        fakeRequire, CommonHelper_1, DeviceSecurityModel_1, { Op: Op },
        responseHelper_1, User_1, hooks
    );
    return { Controller: Controller, hooks: hooks };
}

function makeRes() {
    const res = { status: null, body: null };
    res.__record = function (status, body) { res.status = status; res.body = body; return res; };
    return res;
}

async function callLogout(built, auth, body) {
    const controller = new built.Controller();
    const res = makeRes();
    const req = { body: body, auth: auth, headers: { authorization: "Bearer " + ((auth && auth.token) || "") } };
    built.hooks.calls.length = 0;
    await controller.logout(req, res);
    return { status: res.status, message: (res.body && res.body.message) || "", calls: built.hooks.calls.slice() };
}

/* ------------------------------------------------------------------ *
 * Cases
 * ------------------------------------------------------------------ */

let failures = 0;
let ran = 0;

function report(name, ok, detail) {
    ran++;
    if (!ok) failures++;
    console.log((ok ? "  PASS  " : "  FAIL  ") + name + (detail ? "   [" + detail + "]" : ""));
}

async function allowed(built, name, caller, body, opts) {
    const r = await callLogout(built, authFor(caller, opts && opts.authOverrides), body);
    const ok = r.status === 200 && r.calls.length === 1;
    report(name, ok, "status=" + r.status + " logOutUser_calls=" + r.calls.length +
        (r.message ? " msg=" + JSON.stringify(r.message) : ""));
    return r;
}

async function denied(built, name, caller, body, expectFragment, opts) {
    const r = await callLogout(built, authFor(caller, opts && opts.authOverrides), body);
    const ok = r.status === 403 &&
        r.calls.length === 0 &&
        String(r.message).indexOf(expectFragment) >= 0;
    report(name, ok, "status=" + r.status + " logOutUser_calls=" + r.calls.length +
        " msg=" + JSON.stringify(r.message));
    return r;
}

/* An "allowed" case on the PRE-FIX file, where succeeding is the failure mode
   we are proving the harness can observe. */
async function attackSucceeds(built, name, caller, body) {
    const r = await callLogout(built, authFor(caller), body);
    const ok = r.status === 200 && r.calls.length === 1 && r.calls[0].user_uuid === body.user_uuid;
    report(name, ok, "status=" + r.status + " destroyed_for=" +
        JSON.stringify(r.calls.length ? r.calls[0].user_uuid : null));
    return r;
}

async function main() {
    const preFile = process.argv[2];
    const postFile = process.argv[3];
    if (!preFile || !postFile) {
        console.error("usage: node test-logout-privilege-gate.js <pre-fix AuthController.js> <patched AuthController.js>");
        process.exit(2);
    }
    for (const f of [preFile, postFile]) {
        if (!fs.existsSync(f)) { console.error("no such file: " + f); process.exit(2); }
    }

    const preSrc = fs.readFileSync(preFile, "utf8");
    const postSrc = fs.readFileSync(postFile, "utf8");
    const MARKER = "MCM_LOGOUT_PRIVILEGE_GATE_V1";
    console.log("pre-fix file : " + path.resolve(preFile) + "   marker " + MARKER + " = " + (preSrc.split(MARKER).length - 1));
    console.log("patched file : " + path.resolve(postFile) + "   marker " + MARKER + " = " + (postSrc.split(MARKER).length - 1));
    if (preSrc.indexOf(MARKER) >= 0) { console.error("ABORT: the pre-fix file already carries the marker - the two files are the wrong way round"); process.exit(2); }
    if (postSrc.indexOf(MARKER) < 0) { console.error("ABORT: the patched file does not carry the marker"); process.exit(2); }
    console.log("");

    /* ---- 1. The pre-fix method, through the identical harness. ---- */
    console.log("PRE-FIX METHOD - the attack MUST succeed here, or this harness proves nothing");
    const pre = buildController(preFile, "pre-fix");
    await attackSucceeds(pre, "pre-fix: an AGENT ends a colleague's sessions",
        "u-agent-a", { type: "all", user_uuid: "u-other-a" });
    await attackSucceeds(pre, "pre-fix: a company ADMIN reaches into ANOTHER company",
        "u-admin-a", { type: "all", user_uuid: "u-other-b" });
    await allowed(pre, "pre-fix control: a person ends their own other sessions",
        "u-agent-a", { type: "except_himself", user_uuid: "u-agent-a" });
    console.log("");

    /* ---- 2. The patched method. ---- */
    console.log("PATCHED METHOD - allowed cases");
    const post = buildController(postFile, "patched");
    await allowed(post, "ALLOW  a person ends their OWN other sessions (the Security screen flow)",
        "u-agent-a", { type: "except_himself", user_uuid: "u-agent-a" });
    await allowed(post, "ALLOW  a person ends ALL of their own sessions",
        "u-agent-a", { type: "all", user_uuid: "u-agent-a" });
    await allowed(post, "ALLOW  a company ADMIN ends a colleague's sessions, same company",
        "u-admin-a", { type: "all", user_uuid: "u-other-a" });
    await allowed(post, "ALLOW  a platform GLOBAL reaches across companies",
        "u-global", { type: "all", user_uuid: "u-other-b" });
    await allowed(post, "ALLOW  an ADMIN whose users.company_uuid is blank, via req.auth fallback",
        "u-admin-nc", { type: "all", user_uuid: "u-other-a" },
        { authOverrides: { company_uuid: COMPANY_A } });

    console.log("");
    console.log("PATCHED METHOD - denied cases");
    await denied(post, "DENY   an AGENT ends a colleague's sessions",
        "u-agent-a", { type: "all", user_uuid: "u-other-a" },
        "You can only sign out your own sessions.");
    await denied(post, "DENY   a company ADMIN reaches into ANOTHER company",
        "u-admin-a", { type: "all", user_uuid: "u-other-b" },
        "You can only sign out people in your own company.");
    await denied(post, "DENY   an unresolvable custom role is not treated as ADMIN",
        "u-murky", { type: "all", user_uuid: "u-other-a" },
        "You can only sign out your own sessions.");
    await denied(post, "DENY   an ADMIN naming a uuid that does not exist",
        "u-admin-a", { type: "all", user_uuid: "u-does-not-exist" },
        "You can only sign out people in your own company.");
    await denied(post, "DENY   a caller whose own uuid cannot be read",
        "u-agent-a", { type: "all", user_uuid: "u-other-a" },
        "We could not tell who you are",
        { authOverrides: { uuid: "" } });

    console.log("");
    console.log("PATCHED METHOD - the role resolver is unavailable (must fail CLOSED)");
    const postThrow = buildController(postFile, "patched/resolver-missing", { resolverThrows: true });
    await denied(postThrow, "DENY   require() of the resolver throws",
        "u-admin-a", { type: "all", user_uuid: "u-other-a" },
        "Your role could not be checked");
    const postReject = buildController(postFile, "patched/resolver-down", { resolverRejects: true });
    await denied(postReject, "DENY   resolveCaller rejects (database unreachable)",
        "u-admin-a", { type: "all", user_uuid: "u-other-a" },
        "Your role could not be checked");
    /* ...and the self path must still work while the resolver is down, because
       it never reaches the resolver at all. */
    await allowed(postReject, "ALLOW  own sessions still work while the resolver is down",
        "u-agent-a", { type: "except_himself", user_uuid: "u-agent-a" });

    console.log("");
    console.log(ran + " cases, " + (ran - failures) + " passed, " + failures + " failed");
    process.exit(failures ? 1 : 0);
}

main().catch((e) => { console.error("HARNESS ERROR: " + (e && e.stack || e)); process.exit(3); });
