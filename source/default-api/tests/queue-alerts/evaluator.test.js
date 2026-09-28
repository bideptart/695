/* Queue alert evaluator: pure functions over plain rows.
 *
 *   QUEUE_ALERTS_DIST=<compiled dist root> node --test tests/queue-alerts/
 *
 * Runs against the tsc output (services/alerts/QueueAlertEvaluator.js), so
 * the thing tested is the thing shipped. */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

const DIST = process.env.QUEUE_ALERTS_DIST || path.resolve(__dirname, "../../dist");
const ev = require(path.join(DIST, "services/alerts/QueueAlertEvaluator.js"));

const NOW = new Date("2026-09-09T14:00:00Z");
const targets = { q1: { target_seconds: 20, short_abandon_seconds: 5 }, q2: { target_seconds: 30, short_abandon_seconds: 10 } };
const call = (queue, missed, wait) => ({ forward_value: queue, is_missed: missed ? 1 : 0, waitsec: wait, start_stamp: "2026-09-09 13:55:00" });
const rule = (over = {}) => ({
    id: "r1", name: "SL", metric: "service_level_percent", operator: "<", threshold: 80, window_minutes: 15,
    queue_uuids: [], min_calls: 1, recipients: { mode: "admins", emails: [], phones: [] },
    channel: { email: true, sms: false }, enabled: true, ...over,
});

test("service level is answered-in-target over answered plus real abandons, never an average of percentages", () => {
    const rows = [
        call("q1", false, 10), call("q1", false, 25), call("q1", true, 30), call("q1", true, 2),
        call("q2", false, 28), call("q2", false, 40), call("q2", true, 3),
    ];
    const m = ev.computeQueueMetrics(rows, targets, []);
    /* answered: 4 (q1: 10 in, 25 out; q2: 28 in, 40 out) => 2 in target
       abandoned beyond floor: q1 wait 30 (>=5) -> 1; q1 wait 2 (<5) short; q2 wait 3 (<10) short */
    assert.equal(m.answered, 4);
    assert.equal(m.abandoned, 1);
    assert.equal(m.short_abandoned, 2);
    assert.equal(m.answered_within_target, 2);
    assert.equal(m.offered, 5);
    assert.equal(m.service_level_percent, 40);
    assert.equal(m.abandon_percent, 20);
    assert.equal(m.asa_seconds, 25.8); /* (10+25+28+40)/4 = 25.75 -> 25.8 */
});

test("a missed call with no wait recorded is a short abandon, as the queue report treats it", () => {
    const m = ev.computeQueueMetrics([call("q1", true, null), call("q1", false, 5)], targets, []);
    assert.equal(m.short_abandoned, 1);
    assert.equal(m.abandoned, 0);
    assert.equal(m.service_level_percent, 100);
});

test("an answered call with no wait recorded counts as answered but neither in target nor in ASA", () => {
    const m = ev.computeQueueMetrics([call("q1", false, null), call("q1", false, 10)], targets, []);
    assert.equal(m.answered, 2);
    assert.equal(m.answered_within_target, 1);
    assert.equal(m.service_level_percent, 50);
    assert.equal(m.asa_seconds, 10);
});

test("the scope keeps only the named queues and a queue without a target gets 20/5", () => {
    const rows = [call("q1", false, 10), call("q9", false, 25), call("q9", true, 4)];
    const scoped = ev.computeQueueMetrics(rows, targets, ["q9"]);
    assert.equal(scoped.answered, 1);
    assert.equal(scoped.answered_within_target, 0); /* 25 > default 20 */
    assert.equal(scoped.short_abandoned, 1); /* 4 < default 5 */
    const all = ev.computeQueueMetrics(rows, targets, []);
    assert.equal(all.answered, 2);
});

test("no calls means no percentages, not zero", () => {
    const m = ev.computeQueueMetrics([], targets, []);
    assert.equal(m.offered, 0);
    assert.equal(m.service_level_percent, null);
    assert.equal(m.abandon_percent, null);
    assert.equal(m.asa_seconds, null);
});

test("queueTargetFromSettings honours an enabled target and the short-abandon floor, falls back otherwise", () => {
    assert.deepEqual(ev.queueTargetFromSettings({ after_call: { service_level: { enabled: true, seconds: 30 }, short_abandon_seconds: 8 } }), { target_seconds: 30, short_abandon_seconds: 8 });
    assert.deepEqual(ev.queueTargetFromSettings({ after_call: { service_level: { enabled: false, seconds: 30 } } }), { target_seconds: 20, short_abandon_seconds: 5 });
    assert.deepEqual(ev.queueTargetFromSettings('{"after_call":{"service_level":{"enabled":true,"seconds":45}}}'), { target_seconds: 45, short_abandon_seconds: 5 });
    assert.deepEqual(ev.queueTargetFromSettings("not json"), { target_seconds: 20, short_abandon_seconds: 5 });
    assert.deepEqual(ev.queueTargetFromSettings(null), { target_seconds: 20, short_abandon_seconds: 5 });
});

test("agents on duty: Available, not disconnected, one person counted once across queues, status case-insensitive", () => {
    const agents = [
        { name: "1000@x", queue_uuid: "q1", status: "Available" },
        { name: "1000@x", queue_uuid: "q2", status: "Available" },
        { name: "1001@x", queue_uuid: "q1", status: "On break" },
        { name: "1002@x", queue_uuid: "q1", status: "available", disconnected_at: 1757400000 },
        { name: "1003@x", queue_uuid: "q1", status: "AVAILABLE", disconnected_at: 0 },
        { name: "1004@x", queue_uuid: "q3", status: "Available" },
    ];
    assert.equal(ev.countAgentsOnDuty(agents, []), 3); /* 1000, 1003, 1004 */
    assert.equal(ev.countAgentsOnDuty(agents, ["q1"]), 2);
    assert.equal(ev.countAgentsOnDuty(agents, ["q2"]), 1);
    assert.equal(ev.countAgentsOnDuty([], ["q1"]), 0);
});

test("compareMetric covers the four operators and refuses anything else", () => {
    assert.equal(ev.compareMetric("<", 79, 80), true);
    assert.equal(ev.compareMetric("<", 80, 80), false);
    assert.equal(ev.compareMetric("<=", 80, 80), true);
    assert.equal(ev.compareMetric(">", 11, 10), true);
    assert.equal(ev.compareMetric(">=", 10, 10), true);
    assert.equal(ev.compareMetric("==", 10, 10), false);
});

test("a breach with nothing sent before notifies", () => {
    const m = ev.computeQueueMetrics([call("q1", false, 25), call("q1", true, 30)], targets, []);
    const d = ev.evaluateQueueAlertRule(rule(), m, 0, null, NOW);
    assert.equal(d.breached, true);
    assert.equal(d.notify, true);
    assert.equal(d.reason, "breached");
    assert.equal(d.value, 0);
    assert.equal(d.value_text, "0%");
});

test("the same breach inside the rule's window is not mailed again (cooldown), after it is", () => {
    const m = ev.computeQueueMetrics([call("q1", false, 25)], targets, []);
    const recent = { status: "breached", evaluated_at: new Date(NOW.getTime() - 10 * 60 * 1000) };
    const d1 = ev.evaluateQueueAlertRule(rule({ window_minutes: 15 }), m, 0, recent, NOW);
    assert.equal(d1.breached, true);
    assert.equal(d1.notify, false);
    assert.equal(d1.reason, "cooldown");
    const old = { status: "breached", evaluated_at: new Date(NOW.getTime() - 16 * 60 * 1000) };
    const d2 = ev.evaluateQueueAlertRule(rule({ window_minutes: 15 }), m, 0, old, NOW);
    assert.equal(d2.notify, true);
    const recovered = { status: "recovered", evaluated_at: new Date(NOW.getTime() - 1 * 60 * 1000) };
    const d3 = ev.evaluateQueueAlertRule(rule({ window_minutes: 15 }), m, 0, recovered, NOW);
    assert.equal(d3.notify, true, "a fresh breach after a recovery is a new breach");
});

test("a reading within limits after a breach is a recovery; within limits otherwise is silence", () => {
    const m = ev.computeQueueMetrics([call("q1", false, 5)], targets, []);
    const afterBreach = ev.evaluateQueueAlertRule(rule(), m, 0, { status: "breached", evaluated_at: NOW }, NOW);
    assert.equal(afterBreach.breached, false);
    assert.equal(afterBreach.recovered, true);
    assert.equal(afterBreach.notify, false);
    const quiet = ev.evaluateQueueAlertRule(rule(), m, 0, null, NOW);
    assert.equal(quiet.recovered, false);
    assert.equal(quiet.reason, "within_limits");
});

test("too few calls says nothing either way and does not close an open breach", () => {
    const m = ev.computeQueueMetrics([call("q1", true, 30)], targets, []);
    const d = ev.evaluateQueueAlertRule(rule({ min_calls: 5 }), m, 0, { status: "breached", evaluated_at: NOW }, NOW);
    assert.equal(d.reason, "not_enough_calls");
    assert.equal(d.notify, false);
    assert.equal(d.recovered, false);
    const none = ev.evaluateQueueAlertRule(rule(), ev.computeQueueMetrics([], targets, []), 0, null, NOW);
    assert.equal(none.reason, "not_enough_calls");
});

test("agents on duty is judged without any calls", () => {
    const empty = ev.computeQueueMetrics([], targets, []);
    const d = ev.evaluateQueueAlertRule(rule({ metric: "agents_on_duty", operator: "<", threshold: 1 }), empty, 0, null, NOW);
    assert.equal(d.notify, true);
    assert.equal(d.value_text, "0 agents");
    const ok = ev.evaluateQueueAlertRule(rule({ metric: "agents_on_duty", operator: "<", threshold: 1 }), empty, 2, null, NOW);
    assert.equal(ok.breached, false);
});

test("the two live-queue metrics are accepted but not measured, and a disabled rule is skipped", () => {
    const m = ev.computeQueueMetrics([call("q1", false, 25)], targets, []);
    for (const metric of ["waiting", "longest_wait_seconds"]) {
        const d = ev.evaluateQueueAlertRule(rule({ metric, operator: ">", threshold: 1 }), m, 0, null, NOW);
        assert.equal(d.reason, "not_measured");
        assert.equal(d.notify, false);
    }
    const off = ev.evaluateQueueAlertRule(rule({ enabled: false }), m, 0, null, NOW);
    assert.equal(off.reason, "disabled");
});

test("abandon rate and speed of answer rules judge their own numbers", () => {
    const rows = [call("q1", false, 70), call("q1", false, 50), call("q1", true, 30), call("q1", true, 40)];
    const m = ev.computeQueueMetrics(rows, targets, []);
    const ab = ev.evaluateQueueAlertRule(rule({ metric: "abandon_percent", operator: ">", threshold: 10 }), m, 0, null, NOW);
    assert.equal(ab.value, 50);
    assert.equal(ab.notify, true);
    const asa = ev.evaluateQueueAlertRule(rule({ metric: "asa_seconds", operator: ">", threshold: 65 }), m, 0, null, NOW);
    assert.equal(asa.value, 60);
    assert.equal(asa.breached, false);
});

test("the email says what was measured, the limit, the window and the cooldown in plain words", () => {
    const m = ev.computeQueueMetrics([call("q1", false, 25), call("q1", true, 30)], targets, []);
    const r = rule({ name: "Sales queue service level" });
    const d = ev.evaluateQueueAlertRule(r, m, 0, null, NOW);
    const mail = ev.queueAlertEmail({ rule: r, decision: d, queueNames: ["Sales"], windowFrom: new Date(NOW.getTime() - 15 * 60000), windowTo: NOW, companyName: "Acme <Ltd>", portalUrl: "https://example.test/performance" });
    assert.equal(mail.subject, "Queue alert: Sales queue service level");
    assert.match(mail.text, /Service level is 0% on Sales/);
    assert.match(mail.text, /last 15 minutes/);
    assert.match(mail.text, /2 calls/);
    assert.match(mail.text, /< 80%/);
    assert.match(mail.body, /Acme &lt;Ltd&gt;/, "html is escaped");
    assert.match(mail.body, /example\.test\/performance/);
    assert.doesNotMatch(mail.body + mail.text, /Dialpad|Genesys|RingCentral/);
});
