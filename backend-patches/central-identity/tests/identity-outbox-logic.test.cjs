"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const logic = require(path.join(process.env.BUILD_DIR, "identityOutboxLogic.js"));

test("consumer configuration is validated and duplicate keys are rejected", () => {
  const consumers = logic.parseIdentityOutboxConsumers(
    JSON.stringify([{ key: "video", url: "https://video.internal/events", secret: "1234567890abcdef" }]),
  );
  assert.equal(consumers[0].key, "video");
  assert.throws(
    () => logic.parseIdentityOutboxConsumers(JSON.stringify([
      { key: "video", url: "https://one/events", secret: "1234567890abcdef" },
      { key: "video", url: "https://two/events", secret: "1234567890abcdef" },
    ])),
    /duplicated/,
  );
});

test("retry backoff is exponential and capped", () => {
  assert.equal(logic.retryDelaySeconds(1), 5);
  assert.equal(logic.retryDelaySeconds(2), 10);
  assert.equal(logic.retryDelaySeconds(10), 2560);
  assert.equal(logic.retryDelaySeconds(20), 3600);
});

test("event signature is deterministic and body-sensitive", () => {
  const one = logic.signIdentityEvent('{"version":1}', "1234567890abcdef");
  const two = logic.signIdentityEvent('{"version":2}', "1234567890abcdef");
  assert.match(one, /^sha256=[a-f0-9]{64}$/);
  assert.notEqual(one, two);
});

test("delivery errors are bounded and do not serialize response bodies", () => {
  const text = logic.safeDeliveryError({ message: "request failed", response: { status: 503, data: { secret: "no" } } });
  assert.equal(text, "HTTP 503: request failed");
  assert.equal(text.includes("secret"), false);
});
