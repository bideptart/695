"use strict";
/* MCM_CAMPAIGN_SESSION_MODE_V1 - the gateway handler against a fake Sequelize.
 *
 *   node --test tests/handler.test.cjs
 *   MCM_SESSION_HANDLER=/path/to/dist/mcm-campaign-session.js node --test tests/handler.test.cjs
 *
 * The fake keeps users rows as the column TEXT MySQL would hand back for
 * CAST(call_forwarding AS CHAR), applies the UPDATE the way a JSON column
 * stores a string parameter (parsed, so the stored text is the parameter), and
 * records every statement with the transaction it ran in.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const HANDLER = process.env.MCM_SESSION_HANDLER || path.join(__dirname, "..", "mcm-campaign-session.js");
const mod = require(HANDLER);

const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const NOW = 1797000000;

function fakeSequelize(rows) {
    const log = [];
    let txSeq = 0;
    const seq = {
        rows, log,
        async transaction(fn) {
            const t = { id: ++txSeq, committed: false };
            const snapshot = JSON.stringify(rows);
            try {
                const out = await fn(t);
                t.committed = true;
                return out;
            }
            catch (e) {
                // roll back
                const back = JSON.parse(snapshot);
                for (const k of Object.keys(rows)) delete rows[k];
                Object.assign(rows, back);
                throw e;
            }
        },
        async query(sql, opts) {
            log.push({ sql, opts });
            assert.ok(opts.transaction, "every statement runs inside the transaction");
            if (/^SELECT/.test(sql)) {
                assert.match(sql, /FOR UPDATE$/, "the row is locked");
                assert.equal(opts.type, "SELECT");
                const uuid = opts.replacements[0];
                return Object.prototype.hasOwnProperty.call(rows, uuid) ? [{ cf: rows[uuid].call_forwarding }] : [];
            }
            if (/^UPDATE/.test(sql)) {
                assert.match(sql, /^UPDATE users SET call_forwarding = \? WHERE uuid = \?/, "only call_forwarding is written");
                const [text, uuid] = opts.replacements;
                JSON.parse(text); // a JSON column refuses anything else
                rows[uuid].call_forwarding = text;
                return [undefined, 1];
            }
            throw new Error("unexpected SQL " + sql);
        },
    };
    return seq;
}

function fakeRes() {
    return {
        statusCode: 0, body: undefined,
        status(c) { this.statusCode = c; return this; },
        json(b) { this.body = b; return this; },
    };
}

const quiet = { log() { }, warn() { }, error() { } };
const auth = (extra = {}) => Object.assign({ uuid: ME, current_device_uuid: "dev-1", company_uuid: "c-1" }, extra);

async function call(seq, body, a = auth(), now = NOW) {
    const h = mod.makeHandler({ sequelize: seq, now: () => now, logger: quiet });
    const res = fakeRes();
    await h({ auth: a, body }, res);
    return res;
}

const writes = (seq) => seq.log.filter((e) => /^UPDATE/.test(e.sql));

test("protected sets the key with until = now + 900 and keeps every other key", async () => {
    const stored = { status: "online", dnd: false, forward_calls: { enabled: false, type: "EXTENSION", value: "2000" }, priority_callers: { enabled: true, list: [{ number: "+13159616248" }] } };
    const seq = fakeSequelize({ [ME]: { call_forwarding: JSON.stringify(stored) }, [OTHER]: { call_forwarding: '{"status":"dnd"}' } });
    const res = await call(seq, { mode: "protected", campaign_id: "6ad0852c7e1b8fc9021fbee0" });
    assert.equal(res.statusCode, 200);
    assert.deepEqual(res.body, { success: true, data: { until: NOW + 900 } });
    const after = JSON.parse(seq.rows[ME].call_forwarding);
    assert.deepEqual(after.campaign_session, { mode: "protected", campaign_id: "6ad0852c7e1b8fc9021fbee0", until: NOW + 900, set_at: NOW });
    delete after.campaign_session;
    assert.deepEqual(after, stored, "every other key is untouched");
    assert.equal(seq.rows[OTHER].call_forwarding, '{"status":"dnd"}', "another person's row is untouched");
    assert.equal(writes(seq).length, 1);
    assert.equal(seq.log[0].opts.transaction, seq.log[1].opts.transaction, "read and write share one transaction");
});

test("a heartbeat renews until and replaces the previous session", async () => {
    const seq = fakeSequelize({ [ME]: { call_forwarding: JSON.stringify({ campaign_session: { mode: "protected", campaign_id: "c1", until: NOW + 10, set_at: NOW - 890 } }) } });
    const res = await call(seq, { mode: "protected", campaign_id: "c1" }, auth(), NOW + 300);
    assert.equal(res.body.data.until, NOW + 1200);
    assert.equal(JSON.parse(seq.rows[ME].call_forwarding).campaign_session.set_at, NOW + 300);
});

test("off removes the key only when the campaign matches", async () => {
    const session = { mode: "protected", campaign_id: "camp_A", until: NOW + 600, set_at: NOW - 300 };
    const seq = fakeSequelize({ [ME]: { call_forwarding: JSON.stringify({ status: "online", campaign_session: session }) } });

    let res = await call(seq, { mode: "off", campaign_id: "camp_B" });
    assert.deepEqual(res.body, { success: true, data: { cleared: false } });
    assert.deepEqual(JSON.parse(seq.rows[ME].call_forwarding).campaign_session, session, "another campaign's window cannot lift it");
    assert.equal(writes(seq).length, 0, "nothing written for a mismatch");

    res = await call(seq, { mode: "off", campaign_id: "camp_A" });
    assert.deepEqual(res.body, { success: true, data: { cleared: true } });
    assert.deepEqual(JSON.parse(seq.rows[ME].call_forwarding), { status: "online" });

    res = await call(seq, { mode: "off", campaign_id: "camp_A" });
    assert.deepEqual(res.body, { success: true, data: { cleared: false } }, "a second off is harmless");
});

test("a row stored as a JSON string stays a JSON string", async () => {
    const inner = { status: "busy", incoming_calls: { failure_action: { enabled: true, type: "VOICEMAIL", personal: true } } };
    const storedText = JSON.stringify(JSON.stringify(inner)); // what CAST(... AS CHAR) returns for a JSON string value
    const seq = fakeSequelize({ [ME]: { call_forwarding: storedText } });
    let res = await call(seq, { mode: "protected", campaign_id: "c-9" });
    assert.equal(res.statusCode, 200);
    const outer = JSON.parse(seq.rows[ME].call_forwarding);
    assert.equal(typeof outer, "string", "still a string");
    const obj = JSON.parse(outer);
    assert.equal(obj.campaign_session.campaign_id, "c-9");
    delete obj.campaign_session;
    assert.deepEqual(obj, inner);

    res = await call(seq, { mode: "off", campaign_id: "c-9" });
    assert.equal(res.body.data.cleared, true);
    assert.equal(seq.rows[ME].call_forwarding, storedText, "off restores the exact stored text");
});

test("an object row stays an object; NULL becomes an object", async () => {
    const seq = fakeSequelize({ [ME]: { call_forwarding: null } });
    let res = await call(seq, { mode: "off", campaign_id: "x" });
    assert.deepEqual(res.body.data, { cleared: false });
    assert.equal(seq.rows[ME].call_forwarding, null, "off on NULL writes nothing");
    res = await call(seq, { mode: "protected", campaign_id: "x" });
    assert.equal(res.statusCode, 200);
    assert.equal(typeof JSON.parse(seq.rows[ME].call_forwarding), "object");
});

test("unreadable stored values are never overwritten (409)", async () => {
    for (const bad of ["not json", "[1,2]", "42", JSON.stringify("not json inside"), JSON.stringify("[1]")]) {
        const seq = fakeSequelize({ [ME]: { call_forwarding: bad } });
        const res = await call(seq, { mode: "protected", campaign_id: "c1" });
        assert.equal(res.statusCode, 409, "refused: " + bad);
        assert.equal(seq.rows[ME].call_forwarding, bad);
        assert.equal(writes(seq).length, 0);
    }
});

test("bad input is 422 and touches nothing", async () => {
    const cases = [
        undefined, null, "protected", {},
        { mode: "PROTECTED", campaign_id: "c1" },
        { mode: "blended", campaign_id: "c1" },
        { mode: "protected" },
        { mode: "protected", campaign_id: "" },
        { mode: "protected", campaign_id: "a".repeat(65) },
        { mode: "protected", campaign_id: "has space" },
        { mode: "protected", campaign_id: "x';DROP" },
        { mode: "protected", campaign_id: "a/b" },
        { mode: "protected", campaign_id: 123 },
        { mode: "protected", campaign_id: ["c1"] },
        { mode: ["protected"], campaign_id: "c1" },
    ];
    for (const body of cases) {
        const seq = fakeSequelize({ [ME]: { call_forwarding: "{}" } });
        const res = await call(seq, body);
        assert.equal(res.statusCode, 422, "refused: " + JSON.stringify(body));
        assert.equal(res.body.success, false);
        assert.equal(seq.log.length, 0, "no SQL for bad input");
    }
    const seq = fakeSequelize({ [ME]: { call_forwarding: "{}" } });
    assert.equal((await call(seq, { mode: "protected", campaign_id: "a".repeat(64) })).statusCode, 200, "64 characters is allowed");
});

test("the person is taken from req.auth.uuid only", async () => {
    const seq = fakeSequelize({ [ME]: { call_forwarding: "{}" }, [OTHER]: { call_forwarding: "{}" } });
    const res = await call(seq, { mode: "protected", campaign_id: "c1", uuid: OTHER, user_uuid: OTHER, users: [OTHER] });
    assert.equal(res.statusCode, 200);
    assert.equal(seq.rows[OTHER].call_forwarding, "{}", "a uuid in the body is ignored");
    assert.ok(JSON.parse(seq.rows[ME].call_forwarding).campaign_session);
    for (const e of seq.log) assert.equal(e.opts.replacements[e.opts.replacements.length - 1], ME);
});

test("guest / aiBot tokens and tokens without a person are refused (403)", async () => {
    for (const a of [auth({ type: "guest" }), auth({ type: "aiBot" }), auth({ uuid: "" }), auth({ current_device_uuid: undefined }), undefined]) {
        const seq = fakeSequelize({ [ME]: { call_forwarding: "{}" } });
        const h = mod.makeHandler({ sequelize: seq, now: () => NOW, logger: quiet });
        const res = fakeRes();
        await h({ auth: a, body: { mode: "protected", campaign_id: "c1" } }, res);
        assert.equal(res.statusCode, 403);
        assert.equal(seq.log.length, 0);
    }
});

test("a missing row is 409 (never 404, which means 'kit not installed'); a database error is 500 and rolls back", async () => {
    let seq = fakeSequelize({});
    let res = await call(seq, { mode: "protected", campaign_id: "c1" });
    assert.equal(res.statusCode, 409);

    seq = fakeSequelize({ [ME]: { call_forwarding: '{"status":"online"}' } });
    const realQuery = seq.query;
    seq.query = async (sql, opts) => { if (/^UPDATE/.test(sql)) throw new Error("Lock wait timeout"); return realQuery(sql, opts); };
    res = await call(seq, { mode: "protected", campaign_id: "c1" });
    assert.equal(res.statusCode, 500);
    assert.equal(seq.rows[ME].call_forwarding, '{"status":"online"}');
});

test("concurrent requests are serialised by the transaction (no lost keys)", async () => {
    // A fake that runs transactions one at a time, like a row lock does.
    const seq = fakeSequelize({ [ME]: { call_forwarding: '{"status":"online"}' } });
    let chain = Promise.resolve();
    const realTx = seq.transaction.bind(seq);
    seq.transaction = (fn) => { const p = chain.then(() => realTx(fn)); chain = p.catch(() => { }); return p; };
    await Promise.all([
        call(seq, { mode: "protected", campaign_id: "c1" }),
        call(seq, { mode: "off", campaign_id: "c1" }),
        call(seq, { mode: "protected", campaign_id: "c1" }),
    ]);
    const after = JSON.parse(seq.rows[ME].call_forwarding);
    assert.equal(after.status, "online");
    assert.equal(after.campaign_session.campaign_id, "c1");
});

test("decode / encode round trip", () => {
    assert.deepEqual(mod.decode(null), { format: "object", value: {} });
    assert.deepEqual(mod.decode('{"a":1}'), { format: "object", value: { a: 1 } });
    assert.deepEqual(mod.decode('"{\\"a\\":1}"'), { format: "string", value: { a: 1 } });
    assert.deepEqual(mod.decode({ a: 1 }), { format: "object", value: { a: 1 } });
    assert.deepEqual(mod.decode(Buffer.from('{"a":1}')), { format: "object", value: { a: 1 } });
    assert.equal(mod.encode("object", { a: 1 }), '{"a":1}');
    assert.equal(mod.encode("string", { a: 1 }), '"{\\"a\\":1}"');
    assert.equal(mod.MARK, "MCM_CAMPAIGN_SESSION_MODE_V1");
});
