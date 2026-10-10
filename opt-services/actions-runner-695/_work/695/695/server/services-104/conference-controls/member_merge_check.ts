/* Scenario check for esl-manager's participant merge (round 3), run by
   apply-conference-controls.sh against the PATCHED source before anything is
   installed. The three functions are spliced in at //FNS from that source, so
   this checks the code that will actually run, with a fake switch and store.

     python3 member_merge_check.py <patched app dir>  (builds and runs this) */
let state: any = { conferenceMembers: [], bridgeCalls: [] };
const store = { getState: () => state };
const calls: string[] = [];
const published: any[] = [];
const ESLController = { api: async (c: string, a: string) => { calls.push(`${c} ${a}`); return c === "uuid_transfer" ? "+OK" : "+OK"; } };
const NatsController = { publishEvent: (_s: string, d: any) => { published.push(d.payload); } };
const fsServer = "127.0.0.1";
const __normalizeUser = (v?: string | null) => String(v || "").trim().replace(/_web$|_hw$/, "");
const __conferenceMemberNumber = (m: any) => m?.userNumber || m?.userName || "";
const __getConferenceMembersSnapshot = (confId: string) => state.conferenceMembers.filter((m: any) => m.confId === confId);
declare const setTimeout: any;
//FNS
(async () => {
  const assert = require("node:assert/strict");
  const D = "17874.mycountrymobile.com";
  const conf = (n: number) => [
    { confId: "C", uniqueId: "host", userNumber: "1000", domain: D, member_joined_timestamp: 1 },
    { confId: "C", uniqueId: "neelLeg", userNumber: "7242", domain: D, member_joined_timestamp: 2 },
    { confId: "C", uniqueId: "ext1", userNumber: "+16592427181", domain: D, member_joined_timestamp: 3 },
    ...Array.from({ length: n }, (_, i) => ({ confId: "C", uniqueId: `x${i}`, userNumber: `+1555000${i}`, domain: D })),
  ];
  const umarBridge = { callerUniqueId: "neelToUmar", calledUniqueId: "umarLeg", callerchannelName: "sofia/internal/7242_web@" + D, calledchannelName: "sofia/external-carrier/77701919004583988@1.2.3.4", callerUser: "7242_web", calledUser: "919004583988", fsServer };
  const req = { requester_extension: "7242", requester_domain: D };
  const reset = (members: any[], bridges: any[]) => { state = { conferenceMembers: members, bridgeCalls: bridges }; calls.length = 0; published.length = 0; };

  reset(conf(0), [umarBridge]);
  assert.equal(await __mergeIntoMemberConference(req, "neelToUmar", ""), true);
  assert.deepEqual(calls, ["uuid_setvar umarLeg mcm_conf_added_by 7242", "uuid_transfer umarLeg C XML conference"]);
  assert.equal(published[0].ok, true); assert.equal(published[0].conference_id, "C"); assert.equal(published[0].requester_extension, "7242");
  console.log("ok - participant merge moves the far end of their other call into the host's conference");

  reset(conf(0), [umarBridge]);
  assert.equal(await __mergeIntoMemberConference(req, "neelToUmar", "neelLeg"), true);
  assert.ok(calls.includes("uuid_transfer umarLeg C XML conference"));
  console.log("ok - also when the conference leg resolves to a member");

  reset([], [umarBridge, { callerUniqueId: "a1", calledUniqueId: "b1", callerchannelName: "sofia/internal/7242@" + D, calledchannelName: "sofia/external-carrier/x" }]);
  assert.equal(await __mergeIntoMemberConference(req, "neelToUmar", "a1"), false);
  assert.equal(calls.length, 0);
  console.log("ok - two ordinary calls, not in a conference: left to the existing merge");

  reset(conf(0), [umarBridge, { callerUniqueId: "a1", calledUniqueId: "b1", callerchannelName: "sofia/internal/7242@" + D, calledchannelName: "sofia/external-carrier/x" }]);
  assert.equal(await __mergeIntoMemberConference(req, "neelToUmar", "a1"), false);
  console.log("ok - in a conference but merging two other calls: left to the existing merge");

  reset(conf(0), [umarBridge]);
  assert.equal(await __mergeIntoMemberConference({}, "neelToUmar", ""), false);
  assert.equal(await __mergeIntoMemberConference({ requester_extension: "7242", requester_domain: "other.tenant.com" }, "neelToUmar", ""), false);
  assert.equal(calls.length, 0);
  console.log("ok - no token stamp (old socket-api) or another tenant: nothing happens");

  reset(conf(2), [umarBridge]);
  assert.equal(await __mergeIntoMemberConference(req, "neelToUmar", ""), true);
  assert.equal(published[0].ok, false); assert.match(published[0].reason, /full/);
  assert.ok(!calls.some((c) => c.startsWith("uuid_transfer")));
  console.log("ok - a full conference (5) is refused and nothing moves");

  reset(conf(0), []);
  assert.equal(await __mergeIntoMemberConference(req, "neelToUmar", ""), true);
  assert.equal(published[0].ok, false); assert.match(published[0].reason, /not connected/);
  console.log("ok - other call not bridged yet: refused with a reason");

  reset(conf(0), [{ ...umarBridge, calledchannelName: "sofia/internal/7242@" + D, calledUser: "7242" }]);
  assert.equal(await __mergeIntoMemberConference(req, "neelToUmar", ""), true);
  assert.equal(published[0].ok, false); assert.match(published[0].reason, /which side/);
  console.log("ok - cannot tell the sides apart: refused, nothing moves");

  reset(conf(0), [{ ...umarBridge, calledchannelName: "sofia/internal/abc@abc.invalid", calledUser: "" }]);
  assert.equal(await __mergeIntoMemberConference(req, "neelToUmar", ""), true);
  assert.ok(calls.includes("uuid_transfer umarLeg C XML conference"));
  console.log("ok - other call to a colleague on a browser phone: the colleague is brought in");

  reset(conf(0), [umarBridge]);
  assert.equal(await __mergeIntoMemberConference(req, "", ""), true);
  assert.equal(published[0].ok, false);
  console.log("ok - neither call found: refused with a reason, not silent");
  console.log("member merge scenarios: all passed");
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
