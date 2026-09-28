/* MCM_LIVE_QUEUE_V1: the "right now" queue metrics, read off the switch.
 *
 *   QUEUE_ALERTS_DIST=<compiled dist root> node --test tests/queue-alerts/live-queue.test.js
 *
 * Runs against the tsc output so the thing tested is the thing shipped. */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");

const DIST = process.env.QUEUE_ALERTS_DIST || path.resolve(__dirname, "../../dist");
const live = require(path.join(DIST, "services/alerts/liveQueueState.js"));
const ev = require(path.join(DIST, "services/alerts/QueueAlertEvaluator.js"));
const rules = require(path.join(DIST, "services/alerts/queueAlertRules.js"));

const NOW = new Date("2026-09-15T07:00:00Z");
const NOW_EPOCH = Math.floor(NOW.getTime() / 1000);

/* What `show channels as json` prints (two real rows, trimmed). */
const SHOW = JSON.stringify({
    row_count: 3,
    rows: [
        { uuid: "5de2c631-fb28-4d04-8dbf-2072ee2b593f", direction: "inbound", created_epoch: String(NOW_EPOCH - 90), application: "playback" },
        { uuid: "d48d1497-a4ec-46c5-8a81-ae5e77042043", direction: "outbound", created_epoch: String(NOW_EPOCH - 90), application: "bridge" },
        { uuid: "not-a-uuid", created_epoch: "x" },
    ],
});

/* What `uuid_dump` prints: `Name: value`, values URL-encoded. */
const dump = (vars) => Object.entries(vars).map(([k, v]) => `${k}: ${v}`).join("\n") + "\n";
const WAITING = dump({
    "Channel-State": "CS_EXECUTE",
    "Caller-Caller-ID-Name": "Aakash%20User",
    variable_cc_queue_call: "true",
    variable_cc_queue_id: "68b9d1f2c3a4e5f60718293a",
    variable_cc_agent_bridged: "false",
    variable_cc_queue_joined_epoch: String(NOW_EPOCH - 75),
});
const ANSWERED = dump({ variable_cc_queue_call: "true", variable_cc_queue_id: "68b9d1f2c3a4e5f60718293a", variable_cc_agent_bridged: "true", variable_cc_queue_joined_epoch: String(NOW_EPOCH - 300) });
const NOT_QUEUE = dump({ "Channel-State": "CS_EXECUTE", variable_sip_h_X_Outbound: "Y" });

test("show channels as json: uuids and creation times, junk rows dropped, non-JSON is an empty list", () => {
    const rows = live.parseShowChannelsJson(SHOW);
    assert.equal(rows.length, 2);
    assert.equal(rows[0].uuid, "5de2c631-fb28-4d04-8dbf-2072ee2b593f");
    assert.equal(rows[0].created_epoch, NOW_EPOCH - 90);
    assert.deepEqual(live.parseShowChannelsJson("-ERR no such thing"), []);
    assert.deepEqual(live.parseShowChannelsJson(""), []);
    assert.deepEqual(live.parseShowChannelsJson("{not json"), []);
});

test("uuid_dump: one variable per line, URL-decoded, -ERR is an empty map", () => {
    const vars = live.parseUuidDump(WAITING);
    assert.equal(vars["Caller-Caller-ID-Name"], "Aakash User");
    assert.equal(vars.variable_cc_queue_call, "true");
    assert.equal(vars.variable_cc_queue_id, "68b9d1f2c3a4e5f60718293a");
    assert.deepEqual(live.parseUuidDump("-ERR No such channel!\n"), {});
    assert.deepEqual(live.parseUuidDump("\r\n"), {});
});

test("a waiting caller is a queue call not yet bridged; answered and non-queue channels are not", () => {
    const ch = { uuid: "u1", created_epoch: NOW_EPOCH - 90 };
    const w = live.waitingCallerFromDump(ch, live.parseUuidDump(WAITING));
    assert.deepEqual(w, { uuid: "u1", queue_uuid: "68b9d1f2c3a4e5f60718293a", joined_epoch: NOW_EPOCH - 75 });
    assert.equal(live.waitingCallerFromDump(ch, live.parseUuidDump(ANSWERED)), null);
    assert.equal(live.waitingCallerFromDump(ch, live.parseUuidDump(NOT_QUEUE)), null);
    assert.equal(live.waitingCallerFromDump(ch, {}), null);
});

test("before the script stamps the join time, the channel's creation time stands in", () => {
    const ch = { uuid: "u1", created_epoch: NOW_EPOCH - 4 };
    const early = live.waitingCallerFromDump(ch, { variable_cc_queue_call: "true", variable_cc_queue_id: "q1" });
    assert.equal(early.joined_epoch, NOW_EPOCH - 4);
});

test("the reading counts only the rule's queues and takes the longest wait among them", () => {
    const callers = [
        { uuid: "a", queue_uuid: "q1", joined_epoch: NOW_EPOCH - 75 },
        { uuid: "b", queue_uuid: "q1", joined_epoch: NOW_EPOCH - 200 },
        { uuid: "c", queue_uuid: "q2", joined_epoch: NOW_EPOCH - 900 },
        { uuid: "d", queue_uuid: "q1", joined_epoch: 0 },
    ];
    assert.deepEqual(live.liveQueueReading(callers, ["q1"], NOW), { waiting: 3, longest_wait_seconds: 200 });
    assert.deepEqual(live.liveQueueReading(callers, ["q1", "q2"], NOW), { waiting: 4, longest_wait_seconds: 900 });
    assert.deepEqual(live.liveQueueReading(callers, ["q9"], NOW), { waiting: 0, longest_wait_seconds: 0 });
    assert.deepEqual(live.liveQueueReading([], ["q1"], NOW), { waiting: 0, longest_wait_seconds: 0 });
});

const env = { FS_ESL_HOST: "127.0.0.1", FS_ESL_PORT: "8021", FS_ESL_PASSWORD: "x" };

test("readLiveQueueState: two commands, one per channel, answers the waiting callers", async () => {
    const calls = [];
    const api = async (cmd) => {
        calls.push(cmd);
        if (cmd === "show channels as json") return SHOW;
        if (cmd.startsWith("uuid_dump 5de2c631")) return WAITING;
        if (cmd.startsWith("uuid_dump d48d1497")) return NOT_QUEUE;
        throw new Error("unexpected " + cmd);
    };
    const out = await live.readLiveQueueState(env, api);
    assert.equal(calls.length, 3);
    assert.equal(out.length, 1);
    assert.equal(out[0].queue_uuid, "68b9d1f2c3a4e5f60718293a");
});

test("readLiveQueueState: null (unknown) when not configured, when the switch refuses, when it times out, or when there are too many channels", async () => {
    assert.equal(await live.readLiveQueueState({}, async () => SHOW), null);
    assert.equal(await live.readLiveQueueState(env, async () => "-ERR command not found"), null);
    assert.equal(await live.readLiveQueueState(env, async () => { throw new Error("esl timeout"); }), null);
    const many = JSON.stringify({ rows: Array.from({ length: live.MAX_CHANNELS_TO_INSPECT + 1 }, (_, i) => ({ uuid: `00000000-0000-0000-0000-${String(i).padStart(12, "0")}`, created_epoch: "1" })) });
    assert.equal(await live.readLiveQueueState(env, async () => many), null);
});

test("readLiveQueueState: a channel that hangs up between the two commands is skipped, not fatal", async () => {
    const api = async (cmd) => {
        if (cmd === "show channels as json") return SHOW;
        if (cmd.startsWith("uuid_dump 5de2c631")) return "-ERR No such channel!\n";
        if (cmd.startsWith("uuid_dump d48d1497")) throw new Error("esl timeout");
        return "";
    };
    assert.deepEqual(await live.readLiveQueueState(env, api), []);
});

const rule = (over = {}) => ({
    id: "r1", name: "", metric: "waiting", operator: ">", threshold: 5, window_minutes: 15,
    queue_uuids: [], min_calls: 1, recipients: { mode: "admins", emails: [], phones: [] },
    channel: { email: true, sms: false }, enabled: true, ...over,
});
const noCalls = ev.computeQueueMetrics([], {}, []);

test("both live metrics are now in the catalogue as measured and need no calls", () => {
    for (const key of ["waiting", "longest_wait_seconds"]) {
        const def = rules.metricDefinition(key);
        assert.equal(def.evaluated, true, key);
        assert.equal(def.needs_calls, false, key);
        assert.equal(rules.isLiveQueueMetric(key), true, key);
    }
    assert.equal(rules.isLiveQueueMetric("asa_seconds"), false);
});

test("a live rule with no reading is 'not measured', never a breach on zero", () => {
    const d = ev.evaluateQueueAlertRule(rule({ operator: "<", threshold: 1 }), noCalls, 0, null, NOW, null);
    assert.equal(d.reason, "not_measured");
    assert.equal(d.value, null);
    assert.equal(d.notify, false);
});

test("calls waiting: breach above the threshold, within limits below it, recovery after a breach", () => {
    const breach = ev.evaluateQueueAlertRule(rule(), noCalls, 0, null, NOW, { waiting: 6, longest_wait_seconds: 30 });
    assert.equal(breach.reason, "breached");
    assert.equal(breach.notify, true);
    assert.equal(breach.value, 6);
    assert.equal(breach.value_text, "6 calls");
    const fine = ev.evaluateQueueAlertRule(rule(), noCalls, 0, { status: "breached", evaluated_at: NOW }, NOW, { waiting: 2, longest_wait_seconds: 10 });
    assert.equal(fine.reason, "within_limits");
    assert.equal(fine.recovered, true);
});

test("longest wait: judged in seconds and the email says 'checked at', not 'over the last'", () => {
    const r = rule({ metric: "longest_wait_seconds", operator: ">", threshold: 120 });
    const d = ev.evaluateQueueAlertRule(r, noCalls, 0, null, NOW, { waiting: 1, longest_wait_seconds: 200 });
    assert.equal(d.reason, "breached");
    assert.equal(d.value_text, "200 seconds");
    const mail = ev.queueAlertEmail({ rule: r, decision: d, queueNames: ["Sales"], windowFrom: NOW, windowTo: NOW, companyName: "Acme" });
    assert.match(mail.text, /Checked at 07:00 UTC/);
    assert.doesNotMatch(mail.text, /over the last/);
    assert.match(mail.subject, /Queue alert/);
});

test("the sentence for a live rule carries no window", () => {
    assert.equal(rules.describeQueueAlertRule(rule()), "Calls waiting right now goes above 5 calls");
    assert.equal(rules.describeQueueAlertRule(rule({ metric: "longest_wait_seconds", operator: ">=", threshold: 1 })), "Longest wait right now is at or above 1 second");
    assert.equal(rules.describeQueueAlertRule(rule({ metric: "asa_seconds", operator: ">", threshold: 60 })), "Average speed of answer goes above 60 seconds over the last 15 minutes");
});

test("a repeat of the same breach inside the rule's window is cooldown", () => {
    const d = ev.evaluateQueueAlertRule(rule(), noCalls, 0, { status: "breached", evaluated_at: new Date(NOW.getTime() - 4 * 60 * 1000) }, NOW, { waiting: 9, longest_wait_seconds: 30 });
    assert.equal(d.reason, "cooldown");
    assert.equal(d.notify, false);
});
