"use strict";
/* MCM_SMART_LISTS_V1 - the REAL contact-api code (routes, ContactAuth,
 * Validator, ContactController, ContactRepository) from a patched COPY of the
 * bundle, and the same code from an UNPATCHED copy, both on a fake tenant
 * database (fake-db.cjs). Nothing listens on a public port, no Mongo, Redis or
 * NATS is reached, no .env is read.
 *
 *   MCM_APP_DIR=<patched copy>  MCM_ORIG_APP_DIR=<unpatched copy>  node --test bundle.test.cjs
 * (each copy: dist/src/harness.js made by harness.cjs, node_modules -> contact-api's)
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const http = require("node:http");
const { makeDb } = require("./fake-db.cjs");

const APP = process.env.MCM_APP_DIR;
const ORIG = process.env.MCM_ORIG_APP_DIR;
if (!APP || !ORIG) throw new Error("set MCM_APP_DIR and MCM_ORIG_APP_DIR");

const COMPANY = "company-a";
const USER = { companyUuid: COMPANY, userUuid: "user-1", connectionTenant: "tenant_test" };
const HEADERS = { "x-tenant-company_uuid": COMPANY, "x-user-uuid": "user-1", "x-db-name": "tenant_test" };
const MIN = 60 * 1000;

/* one app = one bundle copy + one fake database; `stubs` replace repository
   methods BEFORE the routes are built (so the kit wraps the stub) */
function boot(appDir, stubs = {}) {
    // a fresh evaluation of the bundle every time: its own module cache, its own classes
    const harness = require.resolve(path.join(appDir, "dist", "src", "harness.js"));
    delete require.cache[harness];
    // the bundle registers a few models on the global mongoose at import: forget them first
    const mg = require(path.join(appDir, "node_modules", "mongoose"));
    for (const n of mg.modelNames()) mg.deleteModel(n);
    const w = require(harness).__webpack_require__;
    const repo = w("./src/repositories/ContactRepository.ts").ContactRepository;
    const fake = makeDb(appDir);
    const originals = {};
    for (const k of ["getTenantDBFromUser", ...Object.keys(stubs)]) originals[k] = repo[k];
    repo.getTenantDBFromUser = async () => fake.db;
    for (const [k, fn] of Object.entries(stubs)) repo[k] = fn(fake);
    const { ApiRoute } = w("./src/routes/api.ts");
    const route = new ApiRoute();
    const express = require(path.join(appDir, "node_modules", "express"));
    const app = express();
    app.use(express.json());
    app.use("/", route.router);
    return { w, repo, fake, route, app };
}

function seed(fake) {
    const { contact, contact_group } = fake;
    const sys = contact_group.insert({ groupName: "DEFAULT", slug: "default", type: "CONTACT", companyId: COMPANY, generatedBy: "SYSTEM", groupMode: "SMART", isDefault: true, filterCriteria: {}, contactIds: [], leadIds: [], sortOrder: 1 });
    const hub = contact_group.insert({ groupName: "HUBSPOT", slug: "hubspot", type: "CONTACT", companyId: COMPANY, generatedBy: "SYSTEM", groupMode: "SMART", filterCriteria: { source: "HUBSPOT" }, contactIds: [], leadIds: [], sortOrder: 2 });
    const old = new Date("2026-01-01T00:00:00.000Z");
    const p = {};
    p.ann = contact.insert({ companyId: COMPANY, type: "LEAD", name: { first: "Ann", last: "Lee" }, contact: { phone: "+447700900123", email: "ann@acme.co.uk" }, address: { city: "London" }, tag: "VIP", is_vip: true, groupMeta: [hub._id], createdAt: old, updatedAt: old });
    p.bob = contact.insert({ companyId: COMPANY, type: "LEAD", name: { first: "Bob", last: "Stone" }, contact: { phone: "+14155550100" }, address: { city: "San Francisco" }, tag: "STANDARD", groupMeta: null, createdAt: old, updatedAt: old });
    p.cara = contact.insert({ companyId: COMPANY, type: "LEAD", name: { first: "Cara" }, contact: { phone: "+447700900456" }, address: { city: "Leeds" }, tag: "DNC", is_dnc: true, createdAt: old, updatedAt: old });
    p.dan = contact.insert({ companyId: COMPANY, type: "CONTACT", name: { first: "Dan", last: "Lee" }, contact: { phone: "+447700900789" }, address: { city: "London" }, tag: "STANDARD", createdAt: old, updatedAt: old });
    p.other = contact.insert({ companyId: "company-b", type: "LEAD", name: { first: "Ann", last: "Lee" }, contact: { phone: "+447700900999" }, address: { city: "London" }, createdAt: old, updatedAt: old });
    return { sys, hub, p };
}

function listen(app) {
    return new Promise((resolve) => { const s = app.listen(0, "127.0.0.1", () => resolve(s)); });
}
function post(server, p, body, headers) {
    return new Promise((resolve, reject) => {
        const req = http.request({ host: "127.0.0.1", port: server.address().port, path: p, method: "POST", headers: Object.assign({ "content-type": "application/json" }, headers || {}) }, (res) => {
            let data = "";
            res.on("data", (c) => { data += c; });
            res.on("end", () => { let json = null; try { json = JSON.parse(data); } catch (e) { json = data; } resolve({ status: res.statusCode, body: json }); });
        });
        req.on("error", reject);
        req.end(JSON.stringify(body || {}));
    });
}
const ids = (rows) => rows.map((r) => String(r._id)).sort();
const membersOf = (fake, gid) => fake.contact.docs.filter((d) => (d.groupMeta || []).some((g) => String(g) === String(gid))).map((d) => d.name.first).sort();
const tick = () => new Promise((r) => setTimeout(r, 30));
const dump = (fake) => JSON.stringify({ c: fake.contact.docs, g: fake.contact_group.docs });

/* ───────────────────────────── routes ───────────────────────────── */

test("the two routes are registered once each, POST, ContactAuth first, before the catch-all 404", () => {
    const { route, w } = boot(APP);
    const { ContactAuth } = w("./src/middleware/ContactAuth.ts");
    const layers = route.router.stack;
    const paths = layers.map((l) => (l.route ? l.route.path : "<use>"));
    for (const p of ["/api/v1/contact/group/smart/preview", "/api/v1/contact/group/smart/refresh"]) {
        const hits = layers.filter((l) => l.route && l.route.path === p);
        assert.equal(hits.length, 1, p);
        assert.deepEqual(Object.keys(hits[0].route.methods), ["post"]);
        assert.equal(hits[0].route.stack[0].handle, ContactAuth, `${p}: ContactAuth first`);
        assert.ok(paths.indexOf(p) < paths.lastIndexOf("<use>"), `${p} before the catch-all`);
    }
    const before = boot(ORIG).route.router.stack.filter((l) => l.route).map((l) => l.route.path);
    const after = layers.filter((l) => l.route).map((l) => l.route.path).filter((p) => !p.includes("/group/smart/"));
    assert.deepEqual(after, before, "every original route is still there, in the same order");
});

test("without the tenant headers both routes answer 401 (not 404) and nothing is read", async () => {
    const { app, fake } = boot(APP);
    const s = await listen(app);
    try {
        for (const p of ["/api/v1/contact/group/smart/preview", "/api/v1/contact/group/smart/refresh"]) {
            const r = await post(s, p, { groupId: "0".repeat(24) });
            assert.equal(r.status, 401, p);
        }
        assert.equal((await post(s, "/api/v1/contact/group/smart/nope", {}, HEADERS)).status, 404);
    } finally { s.close(); }
    assert.equal(fake.contact.docs.length, 0);
});

/* ─────────────────────── static lists unchanged ─────────────────────── */

test("a STATIC list behaves exactly as before: same answers, same database, step by step", async () => {
    const a = boot(ORIG), b = boot(APP);
    const sa = seed(a.fake), sb = seed(b.fake);
    const steps = (s) => [
        ["create LEAD list with leadIds", { groupName: "Call me", type: "LEAD", leadIds: [String(s.p.ann._id), String(s.p.bob._id)] }],
        ["create, groupMode STATIC", { groupName: "Static two", type: "LEAD", groupMode: "STATIC", leadIds: [String(s.p.cara._id)] }],
        ["create CONTACT list, no type", { groupName: "Friends", contactIds: [String(s.p.dan._id)] }],
        ["duplicate name", { groupName: "Call me", type: "LEAD" }],
        ["update: rename + remove one", (g) => ({ groupId: g, groupName: "Call me later", type: "LEAD", idsToBeRemoved: [String(s.p.bob._id)] })],
        ["update: add one more", (g) => ({ groupId: g, groupName: "Call me later", type: "LEAD", leadIds: [String(s.p.cara._id)] })],
        ["update: no type (the old CONTACT default)", (g) => ({ groupId: g, groupName: "Call me later" })],
        ["system list sent as SMART with its old criteria", () => ({ groupId: String(s.sys._id), groupName: "DEFAULT", groupMode: "SMART", filterCriteria: { source: "X" } })],
        ["bad group name", { groupName: "!!!" }],
    ];
    const run = async (x, s) => {
        const out = [];
        let first = null;
        for (const [name, body] of steps(s)) {
            const rd = typeof body === "function" ? body(first) : body;
            let r;
            try { r = { ok: await x.repo.upsertContactGroup(JSON.parse(JSON.stringify(rd)), USER) }; } catch (e) { r = { status: e.status, message: e.message }; }
            if (!first && r.ok) first = String(r.ok.group._id);
            out.push([name, JSON.stringify(r), dump(x.fake)]);
        }
        out.push(["contact-lead list", JSON.stringify(await x.repo.groupContactLeadList({ groupId: first }, USER)), dump(x.fake)]);
        return out;
    };
    const ra = await run(a, sa), rb = await run(b, sb);
    for (let i = 0; i < ra.length; i++) {
        assert.equal(rb[i][1], ra[i][1], `answer differs at "${ra[i][0]}"`);
        assert.equal(rb[i][2], ra[i][2], `database differs after "${ra[i][0]}"`);
    }
    assert.ok(ra.some((r) => r[1].includes('"status":422')), "the scenario includes a refusal");
});

test("a STATIC list through HTTP (Validator -> ContactAuth -> controller) answers the same", async () => {
    const a = boot(ORIG), b = boot(APP);
    const sa = seed(a.fake), sb = seed(b.fake);
    const [x, y] = [await listen(a.app), await listen(b.app)];
    try {
        for (const [s1, s2, body] of [
            [sa, sb, (s) => ({ groupName: "Web list", type: "LEAD", leadIds: [String(s.p.ann._id)] })],
            [sa, sb, () => ({ groupName: "Web list", type: "LEAD" })],
            [sa, sb, () => ({ type: "LEAD" })],
        ]) {
            const r1 = await post(x, "/api/v1/contact/group/add", body(s1), HEADERS);
            const r2 = await post(y, "/api/v1/contact/group/add", body(s2), HEADERS);
            assert.equal(r2.status, r1.status);
            assert.deepEqual(r2.body, r1.body);
            assert.equal(dump(b.fake), dump(a.fake));
        }
    } finally { x.close(); y.close(); }
});

/* ───────────────────────────── smart lists ───────────────────────────── */

test("create a smart list: validated, saved, members written to groupMeta (company + kind scoped, no updatedAt bump)", async () => {
    const b = boot(APP);
    const s = seed(b.fake);
    const srv = await listen(b.app);
    try {
        const r = await post(srv, "/api/v1/contact/group/add", { groupName: "London leads", type: "LEAD", groupMode: "SMART", filterCriteria: { match: "all", rules: [{ field: "city", op: "eq", value: " london " }] } }, HEADERS);
        assert.equal(r.status, 200, JSON.stringify(r.body));
        const g = r.body.data.group;
        assert.equal(g.groupMode, "SMART");
        assert.deepEqual(g.filterCriteria, { match: "all", rules: [{ field: "city", op: "eq", value: "london" }] }, "stored normalised");
        assert.deepEqual(r.body.data.smart && { added: r.body.data.smart.added, removed: r.body.data.smart.removed, total: r.body.data.smart.total }, { added: 1, removed: 0, total: 1 });
        assert.deepEqual(membersOf(b.fake, g._id), ["Ann"], "Dan is a CONTACT, the other Ann is another company");
        assert.equal(b.fake.contact.docs.find((d) => d.name.first === "Ann" && d.companyId === COMPANY).updatedAt.toISOString(), "2026-01-01T00:00:00.000Z");
        assert.ok(b.fake.contact.docs.find((d) => String(d._id) === String(s.p.ann._id)).groupMeta.some((x) => String(x) === String(s.hub._id)), "other memberships kept");
        const stored = b.fake.contact_group.docs.find((d) => String(d._id) === String(g._id));
        assert.ok(stored.smartRefreshedAt instanceof Date);
        assert.equal(stored.smartStale, false);
        assert.equal(stored.smartMatchCount, 1);
    } finally { srv.close(); }
});

test("smart list refusals are 422 and create nothing", async () => {
    const b = boot(APP);
    const s = seed(b.fake);
    const srv = await listen(b.app);
    const groupsBefore = b.fake.contact_group.docs.length;
    try {
        const cases = [
            [{ rules: [{ field: "favourite_colour", op: "eq", value: "red" }] }, /field must be one of/],
            [{ rules: [{ field: "city", op: "gt", value: 3 }] }, /City cannot use/],
            [{ rules: Array.from({ length: 21 }, () => ({ field: "city", op: "eq", value: "x" })) }, /at most 20 rules/],
            [null, /needs a rule/],
        ];
        for (const [fc, re] of cases) {
            const r = await post(srv, "/api/v1/contact/group/add", { groupName: "Bad", type: "LEAD", groupMode: "SMART", filterCriteria: fc }, HEADERS);
            assert.equal(r.status, 422, JSON.stringify(r.body));
            assert.match(r.body.error.message, re);
        }
        const r = await post(srv, "/api/v1/contact/group/add", { groupName: "Bad", type: "LEAD", groupMode: "SMART", filterCriteria: { rules: [{ field: "city", op: "eq", value: "x" }] }, leadIds: [String(s.p.bob._id)] }, HEADERS);
        assert.equal(r.status, 422);
        assert.match(r.body.error.message, /come from its rule/);
    } finally { srv.close(); }
    assert.equal(b.fake.contact_group.docs.length, groupsBefore);
});

test("changing the rule adds and removes people; a rename without groupMode keeps the list smart; hand edits are refused", async () => {
    const b = boot(APP);
    seed(b.fake);
    const g = (await b.repo.upsertContactGroup({ groupName: "Smart", type: "LEAD", groupMode: "SMART", filterCriteria: { rules: [{ field: "city", op: "eq", value: "london" }] } }, USER)).group;
    const gid = String(g._id);
    let r = await b.repo.upsertContactGroup({ groupId: gid, groupName: "Smart", type: "LEAD", groupMode: "SMART", filterCriteria: { match: "any", rules: [{ field: "city", op: "eq", value: "london" }, { field: "city", op: "eq", value: "san francisco" }] } }, USER);
    assert.deepEqual([r.smart.added, r.smart.removed, r.smart.total], [1, 0, 2]);
    assert.deepEqual(membersOf(b.fake, gid), ["Ann", "Bob"]);
    r = await b.repo.upsertContactGroup({ groupId: gid, groupName: "Smart", type: "LEAD", groupMode: "SMART", filterCriteria: { rules: [{ field: "tag", op: "eq", value: "DNC" }] } }, USER);
    assert.deepEqual([r.smart.added, r.smart.removed, r.smart.total], [1, 2, 1]);
    assert.deepEqual(membersOf(b.fake, gid), ["Cara"]);
    // the portal's list editor sends { groupName, groupId, type } only
    r = await b.repo.upsertContactGroup({ groupId: gid, groupName: "Smart renamed" }, USER);
    assert.equal(r.group.groupMode, "SMART");
    assert.equal(r.group.type, "LEAD", "a missing type keeps the list a LEAD list");
    assert.deepEqual(r.group.filterCriteria.rules, [{ field: "tag", op: "eq", value: "DNC" }]);
    assert.deepEqual(membersOf(b.fake, gid), ["Cara"]);
    await assert.rejects(b.repo.upsertContactGroup({ groupId: gid, groupName: "Smart renamed", type: "LEAD", leadIds: [String(b.fake.contact.docs[2]._id)] }, USER), (e) => e.status === 422 && /come from its rule/.test(e.message));
    await assert.rejects(b.repo.upsertContactGroup({ groupId: gid, groupName: "Smart renamed", type: "LEAD", idsToBeRemoved: [String(b.fake.contact.docs[2]._id)] }, USER), (e) => e.status === 422);
    // explicitly turning it static keeps today's members as a static list
    r = await b.repo.upsertContactGroup({ groupId: gid, groupName: "Frozen", type: "LEAD", groupMode: "STATIC" }, USER);
    assert.equal(r.group.groupMode, "STATIC");
    assert.equal(r.smart, undefined);
    assert.deepEqual(membersOf(b.fake, gid), ["Cara"]);
});

test("preview: count + first 10 names with masked phones, company scoped, nothing written", async () => {
    const b = boot(APP);
    seed(b.fake);
    const before = dump(b.fake);
    const srv = await listen(b.app);
    try {
        let r = await post(srv, "/api/v1/contact/group/smart/preview", { type: "LEAD", filterCriteria: { rules: [{ field: "phone_country_code", op: "eq", value: "44" }] } }, HEADERS);
        assert.equal(r.status, 200, JSON.stringify(r.body));
        assert.equal(r.body.data.count, 2);
        assert.equal(r.body.data.tooMany, false);
        assert.equal(r.body.data.cap, 50000);
        assert.deepEqual(r.body.data.sample.map((x) => x.name).sort(), ["Ann Lee", "Cara"]);
        for (const x of r.body.data.sample) { assert.match(x.phone, /^\+•+\d{4}$/); assert.ok(!x.phone.includes("7700")); }
        r = await post(srv, "/api/v1/contact/group/smart/preview", { filterCriteria: { rules: [{ field: "city", op: "eq", value: "x" }] } }, HEADERS);
        assert.equal(r.status, 422);
        assert.match(r.body.error.message, /type must be/);
        r = await post(srv, "/api/v1/contact/group/smart/preview", { type: "LEAD", filterCriteria: { rules: [{ field: "city", op: "regex", value: "x" }] } }, HEADERS);
        assert.equal(r.status, 422);
    } finally { srv.close(); }
    assert.equal(dump(b.fake), before);
});

test("refresh route: smart lists only, 404 for another company's list, result counts", async () => {
    const b = boot(APP);
    const s = seed(b.fake);
    const g = (await b.repo.upsertContactGroup({ groupName: "Smart", type: "LEAD", groupMode: "SMART", filterCriteria: { rules: [{ field: "city", op: "eq", value: "london" }] } }, USER)).group;
    const st = (await b.repo.upsertContactGroup({ groupName: "Static", type: "LEAD", leadIds: [String(s.p.bob._id)] }, USER)).group;
    const foreign = b.fake.contact_group.insert({ groupName: "Theirs", slug: "theirs", type: "LEAD", companyId: "company-b", generatedBy: "COMPANY", groupMode: "SMART", filterCriteria: { rules: [{ field: "city", op: "eq", value: "london" }] } });
    b.fake.contact.docs.find((d) => String(d._id) === String(s.p.bob._id)).address.city = "london";
    const srv = await listen(b.app);
    try {
        let r = await post(srv, "/api/v1/contact/group/smart/refresh", { groupId: String(g._id) }, HEADERS);
        assert.equal(r.status, 200, JSON.stringify(r.body));
        assert.deepEqual([r.body.data.groupId, r.body.data.added, r.body.data.removed, r.body.data.total], [String(g._id), 1, 0, 2]);
        assert.ok(r.body.data.refreshedAt);
        r = await post(srv, "/api/v1/contact/group/smart/refresh", { groupId: String(st._id) }, HEADERS);
        assert.deepEqual([r.status, r.body.error.message], [422, "This list is not a smart list."]);
        r = await post(srv, "/api/v1/contact/group/smart/refresh", { groupId: String(s.hub._id) }, HEADERS);
        assert.equal(r.status, 422, "system lists are not refreshed");
        r = await post(srv, "/api/v1/contact/group/smart/refresh", { groupId: String(foreign._id) }, HEADERS);
        assert.equal(r.status, 404);
        r = await post(srv, "/api/v1/contact/group/smart/refresh", { groupId: "nope" }, HEADERS);
        assert.equal(r.status, 422);
        r = await post(srv, "/api/v1/contact/group/smart/refresh", {}, HEADERS);
        assert.equal(r.status, 422);
    } finally { srv.close(); }
    assert.deepEqual(membersOf(b.fake, st._id), ["Bob"], "the static list is untouched");
    assert.deepEqual(membersOf(b.fake, s.hub._id), ["Ann"], "the system list is untouched");
    assert.deepEqual(membersOf(b.fake, foreign._id), []);
});

test("read-time refresh: a list older than 10 minutes is refreshed when its people are read; a fresh one is not", async () => {
    const b = boot(APP);
    const s = seed(b.fake);
    const g = (await b.repo.upsertContactGroup({ groupName: "Smart", type: "LEAD", groupMode: "SMART", filterCriteria: { rules: [{ field: "city", op: "eq", value: "london" }] } }, USER)).group;
    const stored = b.fake.contact_group.docs.find((d) => String(d._id) === String(g._id));
    b.fake.contact.docs.find((d) => String(d._id) === String(s.p.bob._id)).address.city = "London";
    let r = await b.repo.groupContactLeadList({ groupId: String(g._id) }, USER);
    assert.equal(r.total, 1, "refreshed a moment ago: not refreshed again");
    stored.smartRefreshedAt = new Date(Date.now() - 11 * MIN);
    r = await b.repo.groupContactLeadList({ groupId: String(g._id) }, USER);
    assert.equal(r.total, 2);
    assert.deepEqual(ids(r.leadIds.map((x) => ({ _id: x }))), ids([s.p.ann, s.p.bob]));
});

test("contact writes mark the company's smart lists stale; the next read refreshes them (at most once a minute)", async () => {
    const calls = [];
    const b = boot(APP, {
        updateTag: (fake) => async (requestData, userData) => { calls.push(userData.companyUuid); fake.contact.docs.find((d) => d.name.first === "Cara").tag = "VIP"; return { ok: true }; },
        groupList: () => async () => ({ rows: [], total: 0 }),
    });
    seed(b.fake);
    const g = (await b.repo.upsertContactGroup({ groupName: "VIPs", type: "LEAD", groupMode: "SMART", filterCriteria: { rules: [{ field: "tag", op: "eq", value: "VIP" }] } }, USER)).group;
    const stored = b.fake.contact_group.docs.find((d) => String(d._id) === String(g._id));
    const sys = b.fake.contact_group.docs.filter((d) => d.generatedBy === "SYSTEM");
    assert.deepEqual(membersOf(b.fake, g._id), ["Ann"]);
    assert.deepEqual(await b.repo.updateTag({ tag: "VIP" }, USER), { ok: true }, "the write's own answer is unchanged");
    await tick();
    assert.equal(calls.length, 1);
    assert.equal(stored.smartStale, true);
    assert.ok(sys.every((d) => d.smartStale === undefined), "system lists are never marked");
    await b.repo.groupList({}, USER);
    assert.deepEqual(membersOf(b.fake, g._id), ["Ann"], "stale but refreshed under a minute ago: wait");
    stored.smartRefreshedAt = new Date(Date.now() - 2 * MIN);
    assert.deepEqual(await b.repo.groupList({}, USER), { rows: [], total: 0 });
    assert.deepEqual(membersOf(b.fake, g._id), ["Ann", "Cara"]);
    assert.equal(stored.smartStale, false);
});

test("the 50,000 cap: preview says tooMany, save and refresh refuse with 422 and leave membership alone", async () => {
    const b = boot(APP);
    seed(b.fake);
    const g = (await b.repo.upsertContactGroup({ groupName: "Leeds", type: "LEAD", groupMode: "SMART", filterCriteria: { rules: [{ field: "city", op: "eq", value: "bulk" }] } }, USER)).group;
    for (let i = 0; i < 50001; i++) b.fake.contact.docs.push({ _id: b.fake.newId(), companyId: COMPANY, type: "LEAD", name: { first: `P${i}` }, address: { city: "Bulk" }, createdAt: new Date(), updatedAt: new Date() });
    const srv = await listen(b.app);
    try {
        let r = await post(srv, "/api/v1/contact/group/smart/preview", { type: "LEAD", filterCriteria: { rules: [{ field: "city", op: "eq", value: "bulk" }] } }, HEADERS);
        assert.deepEqual([r.status, r.body.data.count, r.body.data.tooMany, r.body.data.sample.length], [200, 50001, true, 10]);
        r = await post(srv, "/api/v1/contact/group/smart/refresh", { groupId: String(g._id) }, HEADERS);
        assert.equal(r.status, 422);
        assert.match(r.body.error.message, /matches 50001 people; a smart list can hold up to 50000/);
        r = await post(srv, "/api/v1/contact/group/add", { groupName: "Too big", type: "LEAD", groupMode: "SMART", filterCriteria: { rules: [{ field: "city", op: "eq", value: "bulk" }] } }, HEADERS);
        assert.equal(r.status, 422);
        assert.ok(!b.fake.contact_group.docs.some((d) => d.groupName === "Too big"));
    } finally { srv.close(); }
    assert.equal(membersOf(b.fake, g._id).length, 0);
});
