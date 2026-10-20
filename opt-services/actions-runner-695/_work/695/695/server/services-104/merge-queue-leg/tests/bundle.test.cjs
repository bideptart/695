// End-to-end: the REAL merge code of esl-manager (webpack module 179 of
// lib/index.js), patched and unpatched, driven with the 20 Oct 2026 call
// shapes. Env: MCM_PATCHED_BUNDLE, MCM_ORIGINAL_BUNDLE.
"use strict";
const test = require("node:test");
const assert = require("node:assert");
const { load } = require("./harness.cjs");

const PATCHED = process.env.MCM_PATCHED_BUNDLE;
const ORIGINAL = process.env.MCM_ORIGINAL_BUNDLE;
if (!PATCHED || !ORIGINAL) throw new Error("set MCM_PATCHED_BUNDLE and MCM_ORIGINAL_BUNDLE");

const DOM = "1788355756574.mycountrymobile.com"; // agent 1000's company
const OTHER = "1787400463485.mycountrymobile.com"; // the caller's company (on-net test call)
const AGENT_C2 = "7f0f1cd5-d579-4034-bb57-d90ae010159b"; // agent's phone leg, call 2 (dialled out)
const CARRIER = "1e900f86-8624-4f0e-9b22-80d4a1a52cea";
const CUST1 = "1f29ff2c-db5b-4e81-a225-df3b1b39739b"; // caller of call 1 (+12135103420)
const LOOP_A = "c01ab0a1-f0f6-4778-97fc-5a62597c8c35";
const LOOP_B = "1c1d9a27-1ae5-4ef7-a7b2-f4eb7b8f8817";
const AGENT_C1 = "e49eafc9-acc4-4bd0-9f48-25838788bd7f"; // agent's browser leg the queue rang
const N_AGENT_C2 = `sofia/internal/1000@${DOM}`;
const N_CARRIER = "sofia/external-carrier/77701919004583988@38.147.130.91";
const N_CUST1 = `sofia/internal/1000@${OTHER}`;
const N_AGENT_C1 = "sofia/internal/j9lg1t16mp@j9lg1t16mp.invalid";
const CID_C2 = "jq58mohdojmj8783083u";
const CID_C1 = "836e8181-470c-1240-bd93-0cc47ac36cf8";
const CID_CUST1 = "m8gc50ijlu4kseftvt2q";
const CONF = `${AGENT_C2}_${AGENT_C1}`;

const payload = (over = {}) => Object.assign({
  confId: "", callerUniqueId: "", childUniqueId: "",
  callerSipCallId: CID_C2, childSipCallId: CID_C1,
  conferenceOwner: "1000", type: "add-call-conf",
  requester_extension: "1000", requester_domain: DOM,
}, over);

// bridgeCalls as they stood at 09:37:46 (queue loopback already bowed out).
const bridgesAfterBowout = () => [
  { callerUniqueId: CUST1, calledUniqueId: AGENT_C1, callerchannelName: N_CUST1, calledchannelName: N_AGENT_C1,
    sipCallId: CID_CUST1, xCid: "", callerUser: "1000", calledUser: "j9lg1t16mp", domain: OTHER },
  { callerUniqueId: AGENT_C2, calledUniqueId: CARRIER, callerchannelName: N_AGENT_C2, calledchannelName: N_CARRIER,
    sipCallId: CID_C2, xCid: "", callerUser: "1000", calledUser: "77701919004583988", domain: DOM },
];
const switchAfterBowout = () => ({
  vars: {
    [AGENT_C1]: { sip_call_id: CID_C1, bridge_uuid: CUST1, channel_name: N_AGENT_C1, dialed_domain: DOM, presence_id: `1000_web@${DOM}` },
    [CUST1]: { sip_call_id: CID_CUST1, bridge_uuid: AGENT_C1, channel_name: N_CUST1, "sip_h_X-Domain": OTHER },
    [AGENT_C2]: { sip_call_id: CID_C2, bridge_uuid: CARRIER, channel_name: N_AGENT_C2 },
    [CARRIER]: { bridge_uuid: AGENT_C2, channel_name: N_CARRIER },
  },
  channels: [
    { uuid: CUST1, name: N_CUST1, presence_id: `1000@${OTHER}` },
    { uuid: AGENT_C1, name: N_AGENT_C1, presence_id: `1000_web@${DOM}` },
    { uuid: AGENT_C2, name: N_AGENT_C2, presence_id: `1000@${DOM}` },
    { uuid: CARRIER, name: N_CARRIER, presence_id: "" },
  ],
});

// The ESL events esl-manager saw for these legs (only the headers that matter).
const feedEvents = async (x) => {
  await x.event("CHANNEL_CREATE", { "Unique-ID": AGENT_C1, "Channel-Name": N_AGENT_C1,
    "variable_dialed_domain": DOM, "variable_presence_id": `1000_web@${DOM}` });
  await x.event("CHANNEL_ANSWER", { "Unique-ID": AGENT_C1, "Channel-Name": N_AGENT_C1, "variable_sip_call_id": CID_C1 });
  await x.event("CHANNEL_BRIDGE", { "Unique-ID": LOOP_B, "Channel-Name": "loopback/16592427181-b",
    "Other-Leg-Unique-ID": AGENT_C1, "variable_sip_h_X-Domain": DOM });
  await x.event("CHANNEL_BRIDGE", { "Unique-ID": CUST1, "Channel-Name": N_CUST1, "Other-Leg-Unique-ID": AGENT_C1,
    "variable_sip_call_id": CID_CUST1, "variable_sip_h_X-Domain": OTHER });
  await x.event("CHANNEL_CREATE", { "Unique-ID": AGENT_C2, "Channel-Name": N_AGENT_C2, "variable_sip_call_id": CID_C2,
    "variable_sip_h_X-Domain": DOM });
};

const transfers = (x) => x.sent.filter((s) => s.startsWith("uuid_transfer "));

test("UNPATCHED bundle reproduces 20 Oct: child=none, nothing moved", async () => {
  const state = { bridgeCalls: bridgesAfterBowout(), conferenceMembers: [] };
  const x = load(ORIGINAL, { state, fakeSwitch: switchAfterBowout() });
  await feedEvents(x);
  await x.merge(payload());
  await x.waitFor(() => x.logs.some((l) => l.includes("Merge legs resolved")), 3000);
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(x.logs.some((l) => l.includes(`caller=${AGENT_C2} (${CID_C2}) child=none (${CID_C1})`)), "same log line as 20 Oct");
  assert.deepStrictEqual(transfers(x), []);
});

test("patched: queue browser leg found by its own Call-ID from events; caller 1 + caller 2 + agent in one conference", async () => {
  const state = { bridgeCalls: bridgesAfterBowout(), conferenceMembers: [] };
  const sw = switchAfterBowout();
  for (const u of Object.keys(sw.vars)) delete sw.vars[u].sip_call_id; // the switch cannot help: events only
  sw.channels = [];
  const x = load(PATCHED, { state, fakeSwitch: sw });
  await feedEvents(x);
  await x.merge(payload());
  assert.ok(await x.waitFor(() => transfers(x).length >= 2, 5000), "two transfers sent: " + JSON.stringify(x.sent));
  assert.deepStrictEqual(transfers(x), [
    `uuid_transfer ${AGENT_C2} -both ${CONF} XML conference`, // agent + carrier (+919004583988)
    `uuid_transfer ${AGENT_C1} -bleg ${CONF} XML conference`, // the far side of the queue leg = caller 1
  ]);
  assert.ok(x.logs.some((l) => l.includes(`child=${AGENT_C1} (${CID_C1})`)));
  assert.ok(x.logs.some((l) => /mode=bleg/.test(l)));
});

test("patched: after an esl-manager restart (no events) the switch is asked and finds the same leg", async () => {
  const state = { bridgeCalls: bridgesAfterBowout(), conferenceMembers: [] };
  const x = load(PATCHED, { state, fakeSwitch: switchAfterBowout() });
  await x.merge(payload());
  assert.ok(await x.waitFor(() => transfers(x).length >= 2, 5000), JSON.stringify(x.logs.slice(-8)));
  assert.deepStrictEqual(transfers(x), [
    `uuid_transfer ${AGENT_C2} -both ${CONF} XML conference`,
    `uuid_transfer ${AGENT_C1} -bleg ${CONF} XML conference`,
  ]);
  assert.ok(x.apiCalls.includes("show channels as json"));
  assert.ok(x.logs.some((l) => l.includes("switch says Call-ID " + CID_C1)));
});

test("patched: loopback not bowed out yet - the real caller behind the loopback pair is moved, not loopback-b", async () => {
  const state = {
    bridgeCalls: [
      { callerUniqueId: LOOP_B, calledUniqueId: AGENT_C1, callerchannelName: "loopback/16592427181-b",
        calledchannelName: N_AGENT_C1, sipCallId: null, xCid: "", callerUser: "1000", calledUser: "j9lg1t16mp", domain: DOM },
      bridgesAfterBowout()[1],
    ],
    conferenceMembers: [],
  };
  const sw = switchAfterBowout();
  sw.vars[AGENT_C1].bridge_uuid = LOOP_B;
  sw.vars[LOOP_B] = { channel_name: "loopback/16592427181-b", bridge_uuid: AGENT_C1, other_loopback_leg_uuid: LOOP_A };
  sw.vars[LOOP_A] = { channel_name: "loopback/16592427181-a", bridge_uuid: CUST1 };
  sw.vars[CUST1].bridge_uuid = LOOP_A;
  const x = load(PATCHED, { state, fakeSwitch: sw });
  await x.event("CHANNEL_ANSWER", { "Unique-ID": AGENT_C1, "Channel-Name": N_AGENT_C1, "variable_sip_call_id": CID_C1 });
  await x.event("CHANNEL_BRIDGE", { "Unique-ID": LOOP_B, "Other-Leg-Unique-ID": AGENT_C1, "variable_sip_h_X-Domain": DOM });
  await x.merge(payload());
  assert.ok(await x.waitFor(() => transfers(x).length >= 2, 5000), JSON.stringify(x.logs.slice(-8)));
  assert.deepStrictEqual(transfers(x), [
    `uuid_transfer ${AGENT_C2} -both ${CONF} XML conference`,
    `uuid_transfer ${CUST1} ${CONF} XML conference`,
  ]);
});

test("patched: another company cannot use the Call-ID (events and switch both refuse)", async () => {
  const state = { bridgeCalls: bridgesAfterBowout(), conferenceMembers: [] };
  const x = load(PATCHED, { state, fakeSwitch: switchAfterBowout() });
  await feedEvents(x);
  await x.merge(payload({ requester_domain: "1799999999999.mycountrymobile.com", callerSipCallId: "nope-1", conferenceOwner: "1000" }));
  await x.waitFor(() => x.logs.some((l) => l.includes("Merge legs resolved")), 3000);
  await new Promise((r) => setTimeout(r, 300));
  assert.ok(x.logs.some((l) => l.includes(`child=none (${CID_C1})`)), JSON.stringify(x.logs.slice(-6)));
  assert.deepStrictEqual(transfers(x), []);
});

test("patched: Merge arriving twice (as at 09:37:46) moves the calls once", async () => {
  const state = { bridgeCalls: bridgesAfterBowout(), conferenceMembers: [] };
  const x = load(PATCHED, { state, fakeSwitch: switchAfterBowout() });
  await feedEvents(x);
  await Promise.all([x.merge(payload()), x.merge(payload())]);
  await x.waitFor(() => transfers(x).length >= 2, 5000);
  await new Promise((r) => setTimeout(r, 2500));
  assert.strictEqual(transfers(x).length, 2, JSON.stringify(x.sent));
  assert.ok(x.logs.some((l) => l.includes("same merge request again")));
});

test("patched: 7 Oct shape (received direct call, same company) still merges with -bleg", async () => {
  const A = "f4004c99-a31f-4105-8497-c0f6f2648d6b", B = "79025d7c-99e0-45cf-8ab5-96e11e9d48a7";
  const OUT = "aaaaaaaa-0000-4000-8000-000000000001", OUTP = "aaaaaaaa-0000-4000-8000-000000000002";
  const state = {
    bridgeCalls: [
      { callerUniqueId: OUT, calledUniqueId: OUTP, callerchannelName: `sofia/internal/7242@${DOM}`, calledchannelName: N_CARRIER,
        sipCallId: "out-call-id-7242", xCid: "", callerUser: "7242", calledUser: "mobile", domain: DOM },
      { callerUniqueId: A, calledUniqueId: B, callerchannelName: `sofia/internal/1000@${DOM}`,
        calledchannelName: "sofia/internal/zxnr5akm44@zxnr5akm44.invalid", sipCallId: "a-leg-call-id", xCid: "",
        callerUser: "1000", calledUser: "zxnr5akm44", domain: DOM },
    ],
    conferenceMembers: [],
  };
  const sw = { vars: { [B]: { sip_call_id: "0b445cbc-3cc7-1240-bd93-0cc47ac36cf8", bridge_uuid: A, channel_name: "sofia/internal/zxnr5akm44@zxnr5akm44.invalid" },
    [A]: { bridge_uuid: B }, [OUT]: { sip_call_id: "out-call-id-7242", bridge_uuid: OUTP } }, channels: [] };
  const x = load(PATCHED, { state, fakeSwitch: sw });
  await x.merge(payload({ callerSipCallId: "out-call-id-7242", childSipCallId: "0b445cbc-3cc7-1240-bd93-0cc47ac36cf8",
    conferenceOwner: "7242", requester_extension: "7242" }));
  assert.ok(await x.waitFor(() => transfers(x).length >= 2, 5000), JSON.stringify(x.logs.slice(-8)));
  assert.deepStrictEqual(transfers(x), [
    `uuid_transfer ${OUT} -both ${OUT}_${B} XML conference`,
    `uuid_transfer ${B} -bleg ${OUT}_${B} XML conference`,
  ]);
});

test("patched: 17 Oct shape (child sent as the X-cid, store hit on a browser leg) now uses -bleg, not direct", async () => {
  const A = "96ce5f8d-a7b0-463b-887d-f5fdf4134449", B = "1abeaf74-2d09-4e59-94d9-5bfe5c36db6a";
  const C = "b03c73eb-0dbe-43f1-a650-f83a1066074e", CP = "bbbbbbbb-0000-4000-8000-000000000002";
  const state = {
    bridgeCalls: [
      { callerUniqueId: C, calledUniqueId: CP, callerchannelName: `sofia/internal/8706@${DOM}`, calledchannelName: N_CARRIER,
        sipCallId: "1fljp4jirl8n2kup9dtc", xCid: "", callerUser: "8706", calledUser: "x", domain: DOM },
      { callerUniqueId: A, calledUniqueId: B, callerchannelName: `sofia/internal/7242@${DOM}`,
        calledchannelName: "sofia/internal/6u3tr29a72@6u3tr29a72.invalid", sipCallId: "zzz", xCid: A,
        callerUser: "7242", calledUser: "6u3tr29a72", domain: DOM },
    ],
    conferenceMembers: [],
  };
  const x = load(PATCHED, { state, fakeSwitch: { vars: {}, channels: [] } });
  await x.merge(payload({ callerSipCallId: "1fljp4jirl8n2kup9dtc", childSipCallId: A, conferenceOwner: "8706", requester_extension: "8706" }));
  assert.ok(await x.waitFor(() => transfers(x).length >= 2, 5000), JSON.stringify(x.logs.slice(-8)));
  assert.deepStrictEqual(transfers(x)[1], `uuid_transfer ${B} -bleg ${C}_${B} XML conference`);
});

test.after(() => setTimeout(() => process.exit(0), 50).unref());
