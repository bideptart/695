/* The Joi shape a saved rule must pass. Runs against the tsc output; needs
   `joi` resolvable (NODE_PATH=<default-api>/node_modules). */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

const DIST = process.env.QUEUE_ALERTS_DIST || path.resolve(__dirname, "../../dist");
const { queueAlertRulesUpdate, queueAlertHistoryQuery } = require(path.join(DIST, "validators/QueueAlertValidator.js"));

const good = { metric: "service_level_percent", operator: "<", threshold: 80, window_minutes: 15 };
const check = (body) => queueAlertRulesUpdate.validate(body);

test("a minimal rule passes and the defaults are filled in", () => {
    const { error, value } = check({ rules: [good] });
    assert.equal(error, undefined);
    const r = value.rules[0];
    assert.deepEqual(r.queue_uuids, []);
    assert.equal(r.min_calls, 1);
    assert.deepEqual(r.recipients, { mode: "admins", emails: [], phones: [] });
    assert.deepEqual(r.channel, { email: true, sms: false });
    assert.equal(r.enabled, true);
});

test("an empty list is allowed (that is how the last rule is deleted)", () => {
    assert.equal(check({ rules: [] }).error, undefined);
    assert.notEqual(check({}).error, undefined);
});

test("every metric in the vocabulary is accepted, including the two not measured yet", () => {
    for (const metric of ["service_level_percent", "abandon_percent", "asa_seconds", "agents_on_duty", "longest_wait_seconds", "waiting"]) {
        assert.equal(check({ rules: [{ ...good, metric }] }).error, undefined, metric);
    }
    const bad = check({ rules: [{ ...good, metric: "made_up" }] });
    assert.match(bad.error.message, /Pick a metric/);
});

test("operator, window and threshold are checked with plain messages", () => {
    assert.match(check({ rules: [{ ...good, operator: "==" }] }).error.message, /comparison/);
    assert.match(check({ rules: [{ ...good, window_minutes: 10 }] }).error.message, /5, 15 or 60/);
    assert.match(check({ rules: [{ ...good, threshold: -5 }] }).error.message, /cannot be negative/);
    assert.match(check({ rules: [{ ...good, threshold: "abc" }] }).error.message, /must be a number/);
    assert.equal(check({ rules: [{ ...good, window_minutes: 60 }] }).error, undefined);
});

test("custom recipients need an address; email addresses and phone numbers are checked", () => {
    assert.match(check({ rules: [{ ...good, recipients: { mode: "custom" } }] }).error.message, /at least one email/);
    assert.match(check({ rules: [{ ...good, recipients: { mode: "custom", emails: ["not-an-email"] } }] }).error.message, /not valid/);
    assert.match(check({ rules: [{ ...good, recipients: { mode: "custom", phones: ["abc"] } }] }).error.message, /digits/);
    assert.equal(check({ rules: [{ ...good, recipients: { mode: "custom", emails: ["ops@example.com"] } }] }).error, undefined);
    assert.equal(check({ rules: [{ ...good, recipients: { mode: "custom", phones: ["+15551234567"] } }] }).error, undefined);
});

test("at least one channel must be on; SMS may be chosen but is never assumed", () => {
    assert.match(check({ rules: [{ ...good, channel: { email: false, sms: false } }] }).error.message, /Turn on email or text/);
    const { value } = check({ rules: [{ ...good, channel: { email: true, sms: true } }] });
    assert.deepEqual(value.rules[0].channel, { email: true, sms: true });
    const { value: emailOnly } = check({ rules: [{ ...good, channel: { email: true } }] });
    assert.equal(emailOnly.rules[0].channel.sms, false);
});

test("unknown keys are stripped rather than refused, so an older screen keeps working", () => {
    const { error, value } = check({ rules: [{ ...good, made_up: 1 }], something_else: true, version: 3 });
    assert.equal(error, undefined);
    assert.equal(value.rules[0].made_up, undefined);
    assert.equal(value.something_else, undefined);
    assert.equal(value.version, 3);
});

test("more than fifty rules is refused", () => {
    const many = Array.from({ length: 51 }, () => ({ ...good }));
    assert.match(check({ rules: many }).error.message, /At most 50/);
});

test("the history query caps the page and accepts a rule filter", () => {
    assert.equal(queueAlertHistoryQuery.validate({}).value.limit, 50);
    assert.notEqual(queueAlertHistoryQuery.validate({ limit: 1000 }).error, undefined);
    assert.equal(queueAlertHistoryQuery.validate({ limit: 10, rule_id: "qa_1" }).value.rule_id, "qa_1");
});
