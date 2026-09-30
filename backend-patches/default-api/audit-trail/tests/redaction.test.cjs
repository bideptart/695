"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const { redactBody, redactAuditValue } = require("../helpers/auditRedaction");

test("redacts nested secrets, arrays and JSON-encoded settings before clipping", () => {
    const secret = "SYNTHETIC_PRIVATE_VALUE";
    const input = { settings: { voicemail_pin: { pin: secret }, devices: [{ sipPassword: secret }] },
        preferences: JSON.stringify({ auth: { api_key: secret }, name: "Example" }),
        password: secret, pin_hash: secret, voicemailPin: secret };
    const safe = JSON.stringify(redactBody(input));
    assert.equal(safe.includes(secret), false);
    assert.equal(safe.includes("Example"), true);
    assert.equal(input.settings.voicemail_pin.pin, secret);
});

test("service-level before/after redaction keeps safe diff shape", () => {
    const safe = redactAuditValue({ name: { from: "Old", to: "New" },
        password: { from: "OLD_PRIVATE", to: "NEW_PRIVATE" },
        settings: { from: { pinHash: "PRIVATE_HASH" }, to: { token: "PRIVATE_TOKEN" } } });
    assert.deepEqual(safe.name, { from: "Old", to: "New" });
    assert.deepEqual(safe.password, { from: "[hidden]", to: "[hidden]" });
    assert.equal(JSON.stringify(safe).includes("PRIVATE"), false);
});

test("malformed, deep and oversized structured values are not copied raw", () => {
    const input = { broken: '{"pin":"PRIVATE"', large: '{"token":"PRIVATE' + "x".repeat(64000) };
    let deep = { secret: "PRIVATE" };
    for (let i = 0; i < 30; i++) deep = { next: deep };
    input.deep = deep;
    assert.equal(JSON.stringify(redactBody(input)).includes("PRIVATE"), false);
});

test("handles cycles, prototype keys and primitive settings safely", () => {
    const cyclic = { name: "safe" }; cyclic.self = cyclic;
    assert.equal(redactAuditValue(cyclic).self, "[circular]");
    const safe = redactBody(JSON.parse('{"__proto__":{"polluted":true},"normal":false}'));
    assert.equal({}.polluted, undefined);
    assert.deepEqual(safe, { normal: false });
    assert.deepEqual(redactBody(null), {});
    assert.deepEqual(redactBody([]), {});
});

test("retains safe primitives with bounded text and field counts", () => {
    const result = redactBody({ name: "x".repeat(300), enabled: false, count: 0, value: null });
    assert.equal(result.name.length, 200);
    assert.deepEqual({ ...result, name: null }, { name: null, enabled: false, count: 0, value: null });
    assert.equal(Object.keys(redactBody(Object.fromEntries(Array.from({ length: 200 }, (_, i) => [`f${i}`, i])))).length, 40);
});
