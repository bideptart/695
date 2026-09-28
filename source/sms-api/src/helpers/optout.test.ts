/**
 * Unit tests for the STOP / START / HELP rules. No database, no network:
 *   node --experimental-strip-types src/helpers/optout.test.ts
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
    classifyKeyword, normaliseNumber, isOptedOut, handleInboundKeyword, setOptoutStore, replyFor,
    DEFAULT_STOP_REPLY, DEFAULT_START_REPLY, DEFAULT_HELP_REPLY, type OptoutStore,
} from "./optout.ts";

/** An in-memory opt-out list with the two calls the rules use. */
const fakeStore = () => {
    const rows = new Map<string, any>();
    const key = (q: any) => `${q.our_number}|${q.customer_number}`;
    const store: OptoutStore & { rows: Map<string, any>; failNext: boolean } = {
        rows,
        failNext: false,
        async findOne(q) { if (store.failNext) { store.failNext = false; throw new Error("db down"); } return rows.get(key(q)) ?? null; },
        async findOneAndUpdate(q, u) { if (store.failNext) { store.failNext = false; throw new Error("db down"); } rows.set(key(q), { ...(rows.get(key(q)) || {}), ...u }); return rows.get(key(q)); },
    };
    return store;
};

test("a keyword only counts when it is the whole message", () => {
    assert.equal(classifyKeyword("STOP"), "stop");
    assert.equal(classifyKeyword("  stop. "), "stop");
    assert.equal(classifyKeyword("Unsubscribe!"), "stop");
    assert.equal(classifyKeyword("START"), "start");
    assert.equal(classifyKeyword("yes"), "start");
    assert.equal(classifyKeyword("HELP"), "help");
    assert.equal(classifyKeyword("info"), "help");
    assert.equal(classifyKeyword("please stop calling"), null);
    assert.equal(classifyKeyword("stop by later"), null);
    assert.equal(classifyKeyword(""), null);
    assert.equal(classifyKeyword(undefined), null);
});

test("numbers normalise to +digits whatever shape they arrive in", () => {
    assert.equal(normaliseNumber("+15551234567"), "+15551234567");
    assert.equal(normaliseNumber("15551234567"), "+15551234567");
    assert.equal(normaliseNumber("+1 (555) 123-4567"), "+15551234567");
    assert.equal(normaliseNumber(" 1555 123 4567 "), "+15551234567");
    assert.equal(normaliseNumber("5551234567"), "+15551234567", "a bare ten-digit number is +1");
    assert.equal(normaliseNumber("+442071234567"), "+442071234567", "control: a UK number is left alone");
    assert.equal(normaliseNumber(""), "");
    assert.equal(normaliseNumber(null), "");
});

test("STOP is recorded, blocks the next send, and earns a confirmation", async () => {
    const store = fakeStore(); setOptoutStore(store);
    assert.equal(await isOptedOut("+15550001111", "+15559998888"), false);
    const r = await handleInboundKeyword("+15550001111", "+15559998888", "STOP", "company-1");
    assert.equal(r.action, "stop");
    assert.equal(r.reply, DEFAULT_STOP_REPLY);
    assert.equal(await isOptedOut("+15550001111", "+15559998888"), true);
    // the send path may hand the numbers over without the plus: still blocked
    assert.equal(await isOptedOut("5550001111", "5559998888"), true, "and without the country code: still blocked");
    assert.equal(await isOptedOut("15550001111", "15559998888"), true);
    // control: a different customer on the same number is not blocked
    assert.equal(await isOptedOut("+15550001111", "+15557770000"), false);
    // control: the same customer on a different number of ours is not blocked
    assert.equal(await isOptedOut("+15550002222", "+15559998888"), false);
    setOptoutStore(null);
});

test("START re-subscribes, keeping the row so the history survives", async () => {
    const store = fakeStore(); setOptoutStore(store);
    await handleInboundKeyword("+15550001111", "+15559998888", "STOP");
    const r = await handleInboundKeyword("+15550001111", "+15559998888", "start");
    assert.equal(r.action, "start");
    assert.equal(r.reply, DEFAULT_START_REPLY);
    assert.equal(await isOptedOut("+15550001111", "+15559998888"), false);
    assert.equal(store.rows.size, 1, "the row is updated in place, not deleted");
    assert.equal(store.rows.values().next().value.last_keyword, "start");
    setOptoutStore(null);
});

test("HELP replies and touches nothing", async () => {
    const store = fakeStore(); setOptoutStore(store);
    const r = await handleInboundKeyword("+15550001111", "+15559998888", "Help");
    assert.equal(r.action, "help");
    assert.equal(r.reply, DEFAULT_HELP_REPLY);
    assert.equal(store.rows.size, 0);
    assert.equal(await isOptedOut("+15550001111", "+15559998888"), false);
    setOptoutStore(null);
});

test("an ordinary message is a no-op with nothing to send", async () => {
    const store = fakeStore(); setOptoutStore(store);
    const r = await handleInboundKeyword("+15550001111", "+15559998888", "what time do you open?");
    assert.deepEqual(r, { action: null, reply: null });
    assert.equal(store.rows.size, 0);
    setOptoutStore(null);
});

test("a lookup failure fails CLOSED: on doubt, do not send", async () => {
    const store = fakeStore(); setOptoutStore(store);
    store.failNext = true;
    assert.equal(await isOptedOut("+15550001111", "+15559998888"), true);
    // control: once the store is back, an unknown customer is not blocked
    assert.equal(await isOptedOut("+15550001111", "+15559998888"), false);
    setOptoutStore(null);
});

test("a recording failure still returns the reply the customer is owed", async () => {
    const store = fakeStore(); setOptoutStore(store);
    store.failNext = true;
    const r = await handleInboundKeyword("+15550001111", "+15559998888", "STOP");
    assert.equal(r.reply, DEFAULT_STOP_REPLY);
    setOptoutStore(null);
});

test("missing numbers never block and never record", async () => {
    const store = fakeStore(); setOptoutStore(store);
    assert.equal(await isOptedOut("", "+15559998888"), false);
    const r = await handleInboundKeyword("", "+15559998888", "STOP");
    assert.equal(r.action, "stop");
    assert.equal(store.rows.size, 0);
    setOptoutStore(null);
});

test("every action has exactly one reply", () => {
    assert.equal(replyFor("stop"), DEFAULT_STOP_REPLY);
    assert.equal(replyFor("start"), DEFAULT_START_REPLY);
    assert.equal(replyFor("help"), DEFAULT_HELP_REPLY);
    assert.equal(replyFor(null), null);
});
