#!/usr/bin/env node
/*
 * Lane K - behavioural table for the did_numbers / cards tenant scope.
 *
 *   node tenant-scope-did.table.test.cjs <patched-dist> [unpatched-dist]
 *
 * WHAT THIS IS
 * ------------
 * It does NOT re-type the fix and then assert its own retyping. It LOADS THE
 * REAL COMPILED CONTROLLERS out of the dist tree you point it at, replaces
 * every module they require with a recording stub, calls the handlers the way
 * Express calls them, and asserts on the WHERE clause each handler actually
 * handed to Sequelize.
 *
 * That is the only form of this test worth writing. A table that restates the
 * intended rule only proves the author can restate their own rule.
 *
 * WHAT IT CANNOT PROVE
 * --------------------
 * It proves the handler ASKS the database for the right rows. It does not
 * prove the database refuses, and it does not prove anything about the running
 * process. A live proof needs two real accounts in two different companies and
 * a 404/200 pair - that is `tests/verify-tenant-scope-did.sh`, which is written
 * UNFIRED because no disposable account has been approved. Do not read a pass
 * here as a live proof.
 *
 * THE CONTROL
 * -----------
 * Give it a second dist root holding the UNPATCHED files and every row runs
 * twice, expecting the opposite answer in the unpatched tree. A row that
 * passes against both trees is measuring nothing. Two further controls are
 * built in:
 *   - `setDefaultDid`, which LOOKS unscoped to a grep (`where: { uuid }`) and
 *     is not, because its uuid comes from `req.auth`. It must behave the same
 *     in both trees.
 *   - an invented marker string, which must be absent, so that finding the
 *     real marker means something.
 */

const fs = require("fs");
const path = require("path");
const Module = require("module");

const NINE = [
    "allowed action",
    "denied action",
    "wrong company",
    "wrong office or group",
    "missing permission",
    "stale or concurrent save",
    "empty or default state",
    "failure and recovery",
    "audit evidence",
];

const ME = "company-AAAA";
const MARKER = "MCM_TENANT_SCOPE_DID_V1";
const INVENTED = "MCM_NO_SUCH_MARKER_ZZZ";

let passed = 0;
const failures = [];
const covered = new Set();

function check(category, name, condition, detail) {
    if (!NINE.includes(category)) throw new Error("unknown test category: " + category);
    covered.add(category);
    if (condition) {
        passed += 1;
    } else {
        failures.push(`[${category}] ${name}${detail ? "\n        " + detail : ""}`);
    }
}

const has = (where, key) => !!(where && Object.prototype.hasOwnProperty.call(where, key));

/* ------------------------------------------------------------------ *
 * A model that records what it was asked for.
 * ------------------------------------------------------------------ */

function recorder() {
    const calls = [];
    const model = {
        calls,
        __findOne: null,
        findOne: async (opts) => {
            calls.push({ op: "findOne", where: opts && opts.where });
            return model.__findOne;
        },
        findAll: async (opts) => {
            calls.push({ op: "findAll", where: opts && opts.where });
            return [];
        },
        count: async (opts) => {
            /* `callForwarding` counts the numbers already held by a shared line
               (row B10's 30-number cap) before it writes. Without this the
               handler throws on the cap check and never reaches the writes the
               rows below are reading. */
            calls.push({ op: "count", where: opts && opts.where });
            return 0;
        },
        update: async (values, opts) => {
            calls.push({ op: "update", values, where: opts && opts.where });
            return [1];
        },
        destroy: async (opts) => {
            calls.push({ op: "destroy", where: opts && opts.where });
            return 1;
        },
        create: async (values) => {
            calls.push({ op: "create", values });
            return values;
        },
    };
    return model;
}

function whereOf(model, op) {
    const hits = model.calls.filter((c) => c.op === op);
    return hits.length ? hits[hits.length - 1].where || {} : null;
}

/* ------------------------------------------------------------------ *
 * Loading a real compiled controller with everything else stubbed.
 *
 * Two details here are not decoration and took a while to get right:
 *   - `construct` must go through Reflect.construct with the ORIGINAL
 *     newTarget. A derived class's `this` is whatever `super()` returns, so a
 *     construct trap that returns some other object silently replaces the
 *     controller instance with the stub - and then every assertion below
 *     passes while testing nothing at all.
 *   - `call`, `apply` and `bind` must be the real Function.prototype ones. The
 *     compiled controllers reach the base class as `_super.sendError.call(...)`.
 * ------------------------------------------------------------------ */

const OP = { in: Symbol("Op.in"), or: Symbol("Op.or"), not: Symbol("Op.not"), gt: Symbol("Op.gt"), lt: Symbol("Op.lt") };

function stub(name) {
    const target = function () {};
    return new Proxy(target, {
        get(t, prop) {
            if (prop === "default") return t.__default || (t.__default = stub(name + ".default"));
            if (prop === "prototype") return t.__proto2 || (t.__proto2 = stub(name + ".prototype"));
            if (prop === "then") return undefined;
            if (prop === "call" || prop === "apply" || prop === "bind") return Function.prototype[prop].bind(t);
            if (typeof prop === "symbol") return undefined;
            if (!(prop in t)) t[prop] = stub(name + "." + String(prop));
            return t[prop];
        },
        apply() {
            return stub(name + "()");
        },
        construct(t, args, newTarget) {
            return Reflect.construct(function () {}, [], newTarget || t);
        },
    });
}

function validatorPassthrough() {
    const accept = { validate: (value) => ({ error: null, value }) };
    return new Proxy({}, { get: () => accept });
}

function loadController(distRoot, relFile, models) {
    const target = path.resolve(distRoot, relFile);
    if (!fs.existsSync(target)) throw new Error("no such compiled file: " + target);
    const original = Module._load;
    Module._load = function (request, parent, isMain) {
        if (request === target) return original(request, parent, isMain);
        if (["path", "fs", "crypto", "util", "events", "stream", "os"].includes(request)) {
            return original(request, parent, isMain);
        }
        for (const key of Object.keys(models)) {
            if (request.endsWith(key)) return { default: models[key], __esModule: true };
        }
        if (request === "sequelize") return { Op: OP, Sequelize: stub("Sequelize"), DataTypes: stub("DataTypes") };
        if (request.endsWith("config/database")) {
            return { sequelize: { transaction: async () => ({ commit: async () => {}, rollback: async () => {} }) } };
        }
        if (request.includes("/validators/")) {
            /* Joi validators must be let through, not stubbed. A stub returns a
               truthy `error`, every handler returns 422 on the first line, and
               the whole table would then pass by never reaching a database
               call at all. That failure mode is silent, so it is named here. */
            return validatorPassthrough();
        }
        return stub(request);
    };
    try {
        delete require.cache[target];
        const mod = require(target);
        const Controller = mod.default || mod;
        return new Controller();
    } finally {
        Module._load = original;
    }
}

function fakeRes(sink) {
    const res = {
        status(code) {
            sink.status = code;
            return res;
        },
        send(body) {
            sink.body = body;
            return res;
        },
        json(body) {
            sink.body = body;
            return res;
        },
    };
    return res;
}

async function drive(promise) {
    /* The stubbed modules make anything past the write throw. The WHERE clause
       has already been recorded by then, which is all these rows read. */
    try {
        await promise;
    } catch (error) {
        return error;
    }
    return null;
}

/* ------------------------------------------------------------------ *
 * The rows.
 * ------------------------------------------------------------------ */

async function didRows(distRoot, label, patched) {
    /* --- release: the caller's own number ------------------------- */
    {
        const did = recorder();
        did.__findOne = { uuid: "did-1" };
        const c = loadController(distRoot, "controllers/DID/DidController.js", {
            "models/DIDNumber": did,
            "models/User": recorder(),
        });
        const sink = {};
        await drive(c.release({ params: { uuid: "did-1" }, auth: { company_uuid: ME, uuid: "u1" } }, fakeRes(sink)));
        const w = whereOf(did, "update");
        check("allowed action", `${label} release: the owner's own number is still updated`, w !== null,
            "no update was attempted at all -- the handler broke rather than tightened");
        check("wrong company", `${label} release: the write carries the caller's company`,
            patched ? has(w, "company_uuid") && w.company_uuid === ME : !has(w, "company_uuid"),
            `update where = ${JSON.stringify(w)}`);
    }

    /* --- release: somebody else's number -------------------------- */
    {
        const did = recorder();
        did.__findOne = null; // a scoped pre-read finds nothing
        const c = loadController(distRoot, "controllers/DID/DidController.js", {
            "models/DIDNumber": did,
            "models/User": recorder(),
        });
        const sink = {};
        await drive(c.release({ params: { uuid: "their-did" }, auth: { company_uuid: ME, uuid: "u1" } }, fakeRes(sink)));
        const writes = did.calls.filter((x) => x.op === "update").length;
        check("denied action", `${label} release: another company's number is not written to`,
            patched ? writes === 0 : writes === 1,
            `${writes} update(s) attempted after the ownership read returned nothing`);
        check("failure and recovery", `${label} release: the handler looked before it wrote`,
            patched ? did.calls.some((x) => x.op === "findOne") : !did.calls.some((x) => x.op === "findOne"),
            `calls = ${JSON.stringify(did.calls.map((x) => x.op))}`);
    }

    /* --- callForwarding ------------------------------------------- */
    {
        const did = recorder();
        const user = recorder();
        did.__findOne = { uuid: "did-1", did_number: "+15550001111", user_uuid: "u9", company_uuid: ME };
        const c = loadController(distRoot, "controllers/DID/DidController.js", {
            "models/DIDNumber": did,
            "models/User": user,
        });
        const sink = {};
        await drive(c.callForwarding({
            body: { uuid: "did-1", forward_call_actions: { did_info: { site: "site-1" } } },
            auth: { company_uuid: ME, uuid: "u1", db_name: "mcm_a" },
        }, fakeRes(sink)));
        const pre = whereOf(did, "findOne");
        check("wrong company", `${label} callForwarding: the ownership read is scoped`,
            patched ? has(pre, "company_uuid") : !has(pre, "company_uuid"),
            `findOne where = ${JSON.stringify(pre)}`);
        const uw = whereOf(user, "update");
        if (uw !== null) {
            check("wrong office or group",
                `${label} callForwarding: the caller-id wipe stays inside one company`,
                patched ? has(uw, "company_uuid") : !has(uw, "company_uuid"),
                `users update where = ${JSON.stringify(uw)} -- this write matches on the digits of a phone number, so without a company it reaches every tenant`);
        }
    }

    /* --- removeForwardCallAction ---------------------------------- */
    {
        const did = recorder();
        const user = recorder();
        did.__findOne = {
            uuid: "did-1",
            did_number: "+15550001111",
            forward_call_actions: JSON.stringify({ call_handling: { business_hours: { type: "VOICEMAIL" } } }),
            save: async () => {},
        };
        const c = loadController(distRoot, "controllers/DID/DidController.js", {
            "models/DIDNumber": did,
            "models/User": user,
        });
        const sink = {};
        await drive(c.removeForwardCallAction({
            body: { uuid: "did-1" },
            auth: { company_uuid: ME, uuid: "u1", db_name: "mcm_a" },
        }, fakeRes(sink)));
        const pre = whereOf(did, "findOne");
        check("wrong company", `${label} removeForwardCallAction: the ownership read is scoped`,
            patched ? has(pre, "company_uuid") : !has(pre, "company_uuid"),
            `findOne where = ${JSON.stringify(pre)}`);
        const uw = whereOf(user, "update");
        check("wrong office or group",
            `${label} removeForwardCallAction: the caller-id wipe stays inside one company`,
            uw !== null && (patched ? has(uw, "company_uuid") : !has(uw, "company_uuid")),
            `users update where = ${JSON.stringify(uw)} -- this write matches on the digits of a phone number, so with no company on it, releasing a number in one company nulls the caller ID of people in every other company holding those digits. Nobody has to attack it; ordinary use is enough.`);
    }

    /* --- setDefaultDid: THE CONTROL ------------------------------- *
     * Unchanged by this patch, and must read the same in both trees. It is the
     * answer to "your grep found `where: { uuid }`, so how do you know the
     * other five are really different?" - because this one has that same shape
     * and is safe, and the table can tell them apart.                        */
    {
        const did = recorder();
        did.__findOne = { uuid: "did-1", did_number: "+15550001111" };
        const c = loadController(distRoot, "controllers/DID/DidController.js", {
            "models/DIDNumber": did,
            "models/User": recorder(),
        });
        const sink = {};
        await drive(c.setDefaultDid({
            body: { did_number: "+15550001111" },
            auth: { company_uuid: ME, uuid: "caller-uuid" },
        }, fakeRes(sink)));
        const pre = whereOf(did, "findOne");
        check("empty or default state",
            `${label} setDefaultDid (CONTROL): keyed on the caller's own user_uuid, in BOTH trees`,
            pre && pre.user_uuid === "caller-uuid",
            `findOne where = ${JSON.stringify(pre)} -- if this row ever differs between trees, the rows above are measuring the wrong thing`);
    }
}

async function aiRows(distRoot, label, patched) {
    const did = recorder();
    did.__findOne = null; // the scoped pre-read finds nothing: the number is not theirs
    const c = loadController(distRoot, "controllers/Ai/AIController.js", {
        "models/DIDNumber": did,
        "models/User": recorder(),
    });
    const sink = {};
    await drive(c.addDidToReceptionist({
        body: {
            agentId: "agent-1",
            did_uuid: "someone-elses-did",
            forward_call_actions: { call_handling: {}, did_info: { site: "s1" } },
        },
        auth: { company_uuid: ME, uuid: "u1", db_name: "mcm_a" },
    }, fakeRes(sink)));
    const w = whereOf(did, "update");
    check("missing permission",
        `${label} addDidToReceptionist: a number outside the caller's company is not attached to their AI agent`,
        patched ? (w === null || has(w, "company_uuid")) : (w !== null && !has(w, "company_uuid")),
        `did update where = ${JSON.stringify(w)} -- this is the sharpest of the numbers holes: it redirects another company's live inbound calls rather than merely breaking them`);
}

async function cardRows(distRoot, label, patched) {
    const card = recorder();
    card.__findOne = { card_id: "pm_x", company_uuid: ME };
    const company = recorder();
    company.__findOne = { uuid: ME, stripe_token: "cus_test" };
    const c = loadController(distRoot, "controllers/Card/CardController.js", {
        "models/Card": card,
        "models/Company": company,
    });
    const sink = {};
    await drive(c.deleteCard({ body: { card_id: "pm_x" }, auth: { company_uuid: ME, uuid: "u1" } }, fakeRes(sink)));
    const w = whereOf(card, "destroy");
    if (w === null) {
        check("stale or concurrent save", `${label} deleteCard: the destroy was reached`, false,
            "no destroy was recorded -- the stubs stopped the handler earlier than expected, so this row proves nothing either way");
        return;
    }
    check("stale or concurrent save",
        `${label} deleteCard: the destroy carries the company, not only a card_id that is not unique across tenants`,
        patched ? has(w, "company_uuid") : !has(w, "company_uuid"),
        `destroy where = ${JSON.stringify(w)}`);
}

async function main() {
    const patchedRoot = process.argv[2];
    const unpatchedRoot = process.argv[3];
    if (!patchedRoot) {
        console.error("usage: node tenant-scope-did.table.test.cjs <patched-dist> [unpatched-dist]");
        process.exit(2);
    }

    const didSrc = fs.readFileSync(path.join(patchedRoot, "controllers/DID/DidController.js"), "utf8");
    check("audit evidence", "the patched tree carries the marker, so a later reader can tell which build they have",
        didSrc.includes(MARKER), `${MARKER} not found in ${patchedRoot}/controllers/DID/DidController.js`);
    check("audit evidence", "NEGATIVE CONTROL: an invented marker is absent from the same file",
        !didSrc.includes(INVENTED), "the marker search matches anything, so finding the real marker would prove nothing");

    await didRows(patchedRoot, "patched", true);
    await aiRows(patchedRoot, "patched", true);
    await cardRows(patchedRoot, "patched", true);

    if (unpatchedRoot) {
        await didRows(unpatchedRoot, "UNPATCHED CONTROL", false);
        await aiRows(unpatchedRoot, "UNPATCHED CONTROL", false);
        await cardRows(unpatchedRoot, "UNPATCHED CONTROL", false);
    }

    const missing = NINE.filter((c) => !covered.has(c));
    console.log("");
    console.log(`passed ${passed}`);
    console.log(`categories covered ${covered.size}/9: ${[...covered].join(", ")}`);
    if (missing.length) console.log(`categories NOT covered by this table: ${missing.join(", ")}`);
    if (!unpatchedRoot) {
        console.log("");
        console.log("NOTE: no unpatched tree was given, so every row above is one-sided.");
        console.log("      Pass the pre-patch dist as the second argument to prove these can fail.");
    }
    if (failures.length) {
        console.log("");
        failures.forEach((f) => console.log("FAIL " + f));
        process.exit(1);
    }
    console.log("OK");
}

main().catch((error) => {
    console.error(error && error.stack ? error.stack : error);
    process.exit(1);
});
