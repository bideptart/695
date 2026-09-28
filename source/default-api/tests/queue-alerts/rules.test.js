/* The rule vocabulary and the section merge. Runs against the tsc output. */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

const DIST = process.env.QUEUE_ALERTS_DIST || path.resolve(__dirname, "../../dist");
const rules = require(path.join(DIST, "services/alerts/queueAlertRules.js"));

test("the catalogue names the six metrics, four operators and three windows", () => {
    assert.deepEqual(rules.QUEUE_ALERT_METRIC_KEYS, [
        "service_level_percent", "abandon_percent", "asa_seconds", "agents_on_duty", "longest_wait_seconds", "waiting",
    ]);
    assert.deepEqual(rules.QUEUE_ALERT_OPERATORS, ["<", "<=", ">", ">="]);
    assert.deepEqual([...rules.QUEUE_ALERT_WINDOWS], [5, 15, 60]);
    /* MCM_LIVE_QUEUE_V1: every metric is measured; the two "right now" ones off the switch. */
    assert.deepEqual(rules.QUEUE_ALERT_METRICS.filter((m) => !m.evaluated), []);
    assert.deepEqual(rules.LIVE_QUEUE_METRICS, ["waiting", "longest_wait_seconds"]);
    assert.equal(rules.QUEUE_ALERTS_SECTION, "queue_alerts");
});

test("normalise keeps a good rule whole and fills the defaults", () => {
    const [r] = rules.normaliseQueueAlertRules({ rules: [{ metric: "abandon_percent", threshold: "12.5" }] });
    assert.equal(r.metric, "abandon_percent");
    assert.equal(r.operator, ">", "the metric's own default comparison");
    assert.equal(r.threshold, 12.5);
    assert.equal(r.window_minutes, 15);
    assert.deepEqual(r.queue_uuids, []);
    assert.equal(r.min_calls, 1);
    assert.deepEqual(r.recipients, { mode: "admins", emails: [], phones: [] });
    assert.deepEqual(r.channel, { email: true, sms: false }, "SMS is never on by default");
    assert.equal(r.enabled, true);
    assert.match(r.id, /^qa_[0-9a-f]{8}$/);
    assert.equal(r.name, "Abandon rate goes above 12.5% over the last 15 minutes");
});

test("normalise drops what is not a rule and never invents one", () => {
    const out = rules.normaliseQueueAlertRules({
        rules: [
            null, "x", { metric: "made_up", threshold: 1 }, { metric: "asa_seconds" }, { metric: "asa_seconds", threshold: -1 },
            { metric: "asa_seconds", threshold: 30, window_minutes: 7, operator: "==" },
        ],
    });
    assert.equal(out.length, 1);
    assert.equal(out[0].window_minutes, 15, "an unknown window falls back");
    assert.equal(out[0].operator, ">", "an unknown operator falls back to the metric's default");
    assert.deepEqual(rules.normaliseQueueAlertRules(null), []);
    assert.deepEqual(rules.normaliseQueueAlertRules({ rules: "nope" }), []);
});

test("the same rule twice keeps the first; two different rules keep distinct ids; a supplied id wins", () => {
    const out = rules.normaliseQueueAlertRules({
        rules: [
            { metric: "service_level_percent", threshold: 80 },
            { metric: "service_level_percent", threshold: 80 },
            { metric: "service_level_percent", threshold: 70 },
            { id: "mine", metric: "asa_seconds", threshold: 30 },
        ],
    });
    assert.equal(out.length, 3);
    assert.notEqual(out[0].id, out[1].id);
    assert.equal(out[2].id, "mine");
});

test("recipients and channel are cleaned: trimmed, de-duplicated, capped, mode custom honoured", () => {
    const [r] = rules.normaliseQueueAlertRules({
        rules: [{
            metric: "asa_seconds", threshold: 30,
            recipients: { mode: "custom", emails: [" a@x.io ", "A@x.io", "b@x.io"], phones: ["+15551234567"] },
            channel: { email: false, sms: true },
        }],
    });
    assert.deepEqual(r.recipients, { mode: "custom", emails: ["a@x.io", "b@x.io"], phones: ["+15551234567"] });
    assert.deepEqual(r.channel, { email: false, sms: true });
});

test("describe reads as a sentence and agents on duty has no window", () => {
    assert.equal(rules.describeQueueAlertRule({ metric: "service_level_percent", operator: "<", threshold: 80, window_minutes: 60 }), "Service level drops below 80% over the last 60 minutes");
    assert.equal(rules.describeQueueAlertRule({ metric: "agents_on_duty", operator: "<", threshold: 1, window_minutes: 5 }), "Agents on duty drops below 1 agent");
    assert.equal(rules.describeQueueAlertRule({ metric: "asa_seconds", operator: ">=", threshold: 1, window_minutes: 5 }), "Average speed of answer is at or above 1 second over the last 5 minutes");
    assert.equal(rules.formatQueueAlertValue("abandon_percent", 12.345), "12.3%");
    assert.equal(rules.formatQueueAlertValue("waiting", null), "no data");
});

test("merge keeps the section's other keys and replaces only the rules", () => {
    const merged = rules.mergeQueueAlertSection({ future_key: { a: 1 }, rules: [{ old: true }], schema_version: 0 }, [{ id: "r" }]);
    assert.deepEqual(merged, { future_key: { a: 1 }, schema_version: 1, rules: [{ id: "r" }] });
    assert.deepEqual(rules.mergeQueueAlertSection(null, []), { schema_version: 1, rules: [] });
    assert.deepEqual(rules.mergeQueueAlertSection("junk", []), { schema_version: 1, rules: [] });
});

test("the vocabulary carries no competitor name", () => {
    const text = JSON.stringify(rules.QUEUE_ALERT_METRICS);
    assert.doesNotMatch(text, /dialpad|genesys|ringcentral|openphone|five9/i);
});
