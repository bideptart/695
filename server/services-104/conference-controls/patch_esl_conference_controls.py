#!/usr/bin/env python3
"""Conference roster controls and names for esl-manager (2 Oct 2026).

    python3 patch_esl_conference_controls.py <esl-manager app dir>

Patches a COPY of esl-manager's TypeScript source (the apply script builds and
installs it). Every edit is anchored on exactly one piece of text and marked,
so a second run changes nothing and a source that moved on stops the run.

  1. A browser phone registers with a random contact (`e4pl6y6b0g@e4pl6y6b0g
     .invalid`), and the conference took the member's number from the channel
     name - so a colleague added to a conference showed as that random string
     and could never be named. For such a channel the number is now the user
     the switch dialled (variable_dialed_user), i.e. their extension.
  2. `conf-member-control` {confId, uniqueId, action} mutes, unmutes, holds,
     resumes or hangs up one member, by their conference member id. Only the
     conference host, in the conference's own tenant: socket-api stamps
     `requester_extension` and `domain` from the login token.
  3. Each member in the roster carries is_muted / is_held, set from the
     switch's own mute-member / hold-member events (and from a confirmed
     command), so the browser can show the state and confirm its request.
"""
import sys
from pathlib import Path

MARK = "MCM_CONF_MEMBER_CONTROL"


def edit(path: Path, anchor: str, replacement: str, label: str) -> None:
    text = path.read_text()
    if f"{MARK}:{label}" in text:
        print(f"  {label}: already applied")
        return
    count = text.count(anchor)
    if count != 1:
        raise SystemExit(f"{path.name}: expected exactly one anchor for {label}, found {count}")
    path.write_text(text.replace(anchor, replacement.replace("@@MARK@@", f"{MARK}:{label}")))
    print(f"  {label}: applied")


TIMELINE_TYPE_OLD = """      joined: string | null;
      left: string | null;
    }
  >
>();
"""
TIMELINE_TYPE_NEW = """      joined: string | null;
      left: string | null;
      // @@MARK@@ - mute / hold as the switch last reported them
      muted?: boolean;
      held?: boolean;
    }
  >
>();
"""

UPSERT_OLD = """    left:
      overrides.left !== undefined
        ? overrides.left
        : existingMember?.left || null,
  });

  conferenceMemberTimelineMap.set(confId, conferenceTimeline);
"""
UPSERT_NEW = """    left:
      overrides.left !== undefined
        ? overrides.left
        : existingMember?.left || null,
    // @@MARK@@ - a roster rebuild must not forget who is muted or held
    muted: existingMember?.muted === true,
    held: existingMember?.held === true,
  });

  conferenceMemberTimelineMap.set(confId, conferenceTimeline);
"""

PAYLOAD_OLD = """    is_owner: __isConferenceOwnerMember(conference, member),
    joined: member.joined,
    left: member.left,
  }));
};
"""
PAYLOAD_NEW = """    is_owner: __isConferenceOwnerMember(conference, member),
    joined: member.joined,
    left: member.left,
    // @@MARK@@
    is_muted: member.muted === true,
    is_held: member.held === true,
  }));
};

/** Record a member's mute / hold state and tell the browsers, once per change. */
const __setConferenceMemberState = (
  confId: string,
  uniqueId: string,
  state: { muted?: boolean; held?: boolean },
) => {
  const timeline = conferenceMemberTimelineMap.get(confId);
  const entry = timeline?.get(uniqueId);
  if (!timeline || !entry) {
    return;
  }
  const next = { ...entry, ...state };
  if (next.muted === entry.muted && next.held === entry.held) {
    return;
  }
  timeline.set(uniqueId, next);
  __publishConferenceMembershipUpdate(confId);
};
"""

MEMBER_NAME_OLD = """  // Extract domain from channelName if Conference-Domain is 'cluecon.com'
  let domain = conferenceDomain;
"""
MEMBER_NAME_NEW = """  // @@MARK@@ - a browser phone's channel is named after its random contact
  // (abc123@abc123.invalid), which says nothing about who it is. The switch
  // dialled that leg as the user's extension, so name the member by that.
  const isBrowserContactChannel = /@[^@]*\\.invalid$/i.test(String(channelName || ""));
  if (isBrowserContactChannel) {
    const dialedUser = String(
      __firstEventValue(event, ["variable_dialed_user", "variable_user_name"]) || "",
    )
      .trim()
      .replace(/_web$|_hw$/, "");
    if (/^[0-9A-Za-z*#+_.-]{1,32}$/.test(dialedUser)) {
      userName = dialedUser;
    }
  }

  // Extract domain from channelName if Conference-Domain is 'cluecon.com'
  let domain = conferenceDomain;
"""

MEMBER_DOMAIN_OLD = """    const domainFromChannel = channelName.split("@")[1];
    if (domainFromChannel) {
      domain = domainFromChannel;
    }
  }
"""
MEMBER_DOMAIN_NEW = """    const domainFromChannel = channelName.split("@")[1];
    if (domainFromChannel) {
      domain = domainFromChannel;
    }
  }
  // @@MARK@@ - never take a browser contact's fake host as the tenant
  if (isBrowserContactChannel && /\\.invalid$/i.test(String(domain || ""))) {
    domain =
      __firstEventValue(event, ["variable_dialed_domain", "variable_domain_name"]) ||
      conferenceDomain;
  }
"""

ON_CUSTOM_OLD = """const __onCustom = async (event) => {
  const eventInfo = __getMemberInfo(event);
  const eventMemberNumber = eventInfo.userNumber || eventInfo.userName || "";
"""
ON_CUSTOM_NEW = """const __onCustom = async (event) => {
  const eventInfo = __getMemberInfo(event);
  const eventMemberNumber = eventInfo.userNumber || eventInfo.userName || "";

  // @@MARK@@ - the switch reports mute and hold itself, whoever caused them
  const memberStateChange = (
    {
      "mute-member": { muted: true },
      "unmute-member": { muted: false },
      "hold-member": { held: true },
      "unhold-member": { held: false },
    } as Record<string, { muted?: boolean; held?: boolean }>
  )[eventInfo.action];
  if (memberStateChange) {
    __setConferenceMemberState(eventInfo.confId, eventInfo.uniqueId, memberStateChange);
    return;
  }
"""

CONTROL_OLD = """  public static async removeCallToConf(data) {
"""
CONTROL_NEW = """  /** @@MARK@@
   *  Mute, unmute, hold, resume or hang up ONE person in a conference, by
   *  their conference member id. Only the conference host may, and only in
   *  the conference's own tenant: socket-api stamps requester_extension and
   *  domain from the login token, never from what the browser sent. */
  public static async controlConferenceMember(data) {
    const confId = String(data?.confId || "").trim();
    const uniqueId = String(data?.uniqueId || "").trim();
    const action = String(data?.action || "").trim();
    const command = (
      { mute: "mute", unmute: "unmute", hold: "hold", unhold: "unhold", drop: "hup" } as Record<string, string>
    )[action];
    const requester = __normalizeUser(data?.requester_extension);
    const domain = String(data?.domain || "").trim().toLowerCase();
    const refuse = (why: string) =>
      console.warn(
        `[conf-member-control] refused ${action || "?"} conf=${confId || "?"} member=${uniqueId || "?"}: ${why}`,
      );

    if (!command) return refuse("unknown action");
    if (!confId || !uniqueId) return refuse("missing conference or member");
    if (!requester || !domain) return refuse("no extension or domain on the token");

    const members = __getConferenceMembersSnapshot(confId);
    const target = members.find((member) => member?.uniqueId === uniqueId);
    if (!target) return refuse("not a member of this conference");
    if (!members.some((member) => String(member?.domain || "").trim().toLowerCase() === domain)) {
      return refuse(`conference is not in ${domain}`);
    }
    const conference = __getConferenceEntry(confId);
    if (!__isConferenceOwnerMember(conference, { number: requester })) {
      return refuse(`ext ${requester} is not the host`);
    }
    if (__normalizeUser(__conferenceMemberNumber(target)) === requester) {
      return refuse("the host controls their own line from the call bar");
    }
    const memberId = String(target?.memberId || "").trim();
    if (!/^\\d+$/.test(memberId)) return refuse("member id not known yet");

    const reply = String(
      (await ESLController.api(
        "conference",
        `${confId} ${command} ${memberId}`,
        target?.fsServer || fsServer,
      )) || "",
    ).trim();
    console.log(
      `[conf-member-control] ${domain} ext ${requester} ${action} member ${memberId} in ${confId}: ${reply || "no reply"}`,
    );
    if (!/^\\+?OK/i.test(reply) || action === "drop") {
      // A hang-up is confirmed by the switch's del-member, which republishes the roster.
      return;
    }
    __setConferenceMemberState(
      confId,
      uniqueId,
      action === "mute" || action === "unmute"
        ? { muted: action === "mute" }
        : { held: action === "hold" },
    );
  }

  public static async removeCallToConf(data) {
"""

NATS_OLD = """            case "merge-call":
              CallController.mergeCall(jsn);
              break;
"""
NATS_NEW = """            case "merge-call":
              CallController.mergeCall(jsn);
              break;
            // @@MARK@@
            case "conf-member-control":
              CallController.controlConferenceMember(jsn);
              break;
"""


# ---------------------------------------------------------------------------
# Round 2 (2 Oct 2026, after the first live test). Applied on top of round 1,
# whether round 1 was applied in this same run or earlier.
#
#  - Names: conference events carry only basic channel data, so
#    variable_dialed_user was never there and a browser-phone colleague still
#    showed as "e4pl6y6b0g". The extension is now asked of the switch
#    (uuid_getvar <leg> dialed_user -> "8706_web") when the member joins.
#  - Hold: this FreeSWITCH's `conference hold` only flags the member - they
#    kept hearing everyone and heard no music. Hold is now: mute them quietly
#    and replace what they hear with the hold music (uuid_displace). Resume
#    stops the music and unmutes them, unless they were muted before the hold.
# ---------------------------------------------------------------------------

TIMELINE_TYPE2_OLD = """      held?: boolean;
    }
  >
>();
"""
TIMELINE_TYPE2_NEW = """      held?: boolean;
      // @@MARK@@ - whether they were muted before Hold, so Resume does not unmute them
      heldMuted?: boolean;
    }
  >
>();
"""

UPSERT2_OLD = """    held: existingMember?.held === true,
  });
"""
UPSERT2_NEW = """    held: existingMember?.held === true,
    heldMuted: existingMember?.heldMuted === true, // @@MARK@@
  });
"""

STATE_SIG_OLD = """  state: { muted?: boolean; held?: boolean },
) => {
  const timeline = conferenceMemberTimelineMap.get(confId);"""
STATE_SIG_NEW = """  state: { muted?: boolean; held?: boolean; heldMuted?: boolean }, // @@MARK@@
) => {
  const timeline = conferenceMemberTimelineMap.get(confId);"""

HOLD_HELPER_OLD = """  timeline.set(uniqueId, next);
  __publishConferenceMembershipUpdate(confId);
};
"""
HOLD_HELPER_NEW = """  timeline.set(uniqueId, next);
  __publishConferenceMembershipUpdate(confId);
};

// @@MARK@@
// Hold one conference member: they stop being heard (a quiet mute, no
// "you are muted" prompt) and hear the hold music instead of the room
// (uuid_displace replaces the audio sent to their leg). FreeSWITCH's own
// `conference hold` only flags the member here; they kept hearing everyone.
const conferenceHoldMusic = "local_stream://moh";
const __holdConferenceMember = async (options: {
  confId: string;
  uniqueId: string;
  memberId: string;
  hold: boolean;
  fsServer: string;
  label: string;
}) => {
  const { confId, uniqueId, memberId, hold, label } = options;
  const entry = conferenceMemberTimelineMap.get(confId)?.get(uniqueId);
  if (!entry) {
    return;
  }
  const run = async (command: string, arg: string) =>
    String((await ESLController.api(command, arg, options.fsServer)) || "").trim();
  const ok = (reply: string) => /^\\+?OK/i.test(reply);

  if (hold) {
    if (entry.held) {
      return;
    }
    const mutedBefore = entry.muted === true;
    const mute = mutedBefore ? "already muted" : await run("conference", `${confId} mute ${memberId} quiet`);
    const music = await run("uuid_displace", `${uniqueId} start ${conferenceHoldMusic} 0`);
    console.log(
      `[conf-member-control] ${label} hold member ${memberId} in ${confId}: mute=${mute || "no reply"} music=${music || "no reply"}`,
    );
    if (!ok(music)) {
      // No music means no hold: put them back as they were rather than leave them silent.
      if (!mutedBefore && ok(mute)) await run("conference", `${confId} unmute ${memberId} quiet`);
      return;
    }
    __setConferenceMemberState(confId, uniqueId, {
      held: true,
      heldMuted: mutedBefore,
      ...(mutedBefore || ok(mute) ? { muted: true } : {}),
    });
    return;
  }

  const music = await run("uuid_displace", `${uniqueId} stop ${conferenceHoldMusic}`);
  const keepMuted = entry.heldMuted === true;
  const unmute = keepMuted ? "kept muted" : await run("conference", `${confId} unmute ${memberId} quiet`);
  console.log(
    `[conf-member-control] ${label} unhold member ${memberId} in ${confId}: music=${music || "no reply"} unmute=${unmute || "no reply"}`,
  );
  __setConferenceMemberState(confId, uniqueId, {
    held: false,
    heldMuted: false,
    ...(keepMuted || !ok(unmute) ? {} : { muted: false }),
  });
};
"""

CONTROL2_OLD = """    const reply = String(
      (await ESLController.api(
        "conference",
        `${confId} ${command} ${memberId}`,
        target?.fsServer || fsServer,
      )) || "",
    ).trim();
"""
CONTROL2_NEW = """    // @@MARK@@ - hold is done by hand: the switch's own conference hold is only a flag here
    if (action === "hold" || action === "unhold") {
      return __holdConferenceMember({
        confId,
        uniqueId,
        memberId,
        hold: action === "hold",
        fsServer: target?.fsServer || fsServer,
        label: `${domain} ext ${requester}`,
      });
    }
    const reply = String(
      (await ESLController.api(
        "conference",
        `${confId} ${command} ${memberId}`,
        target?.fsServer || fsServer,
      )) || "",
    ).trim();
"""

LEARN_HELPER_OLD = """const __getMemberInfo = (event) => {
"""
LEARN_HELPER_NEW = """// @@MARK@@
// A browser phone's leg is named after its random contact, and conference
// events carry no channel variables - so the extension it was dialled as
// (dialed_user, e.g. "8706_web") is asked of the switch once, when the member
// joins, and remembered by leg uuid for that member's later events.
const browserContactNumbers = new Map<string, string>();
const __learnBrowserContactNumber = async (event) => {
  if (__getEventValue(event, "Action") !== "add-member") {
    return;
  }
  const channelName = String(__getEventValue(event, "Channel-Name") || "");
  const uniqueId = String(__getEventValue(event, "Unique-ID") || "").trim();
  if (!uniqueId || !/@[^@]*\\.invalid$/i.test(channelName) || browserContactNumbers.has(uniqueId)) {
    return;
  }
  for (const variable of ["dialed_user", "callee_id_number"]) {
    const value = String(
      (await ESLController.api("uuid_getvar", `${uniqueId} ${variable}`, event.fsServer || fsServer)) || "",
    )
      .trim()
      .replace(/_web$|_hw$/, "");
    if (/^[0-9]{2,8}$/.test(value)) {
      if (browserContactNumbers.size > 5000) {
        browserContactNumbers.clear();
      }
      browserContactNumbers.set(uniqueId, value);
      console.log(`[browser-contact-number] ${uniqueId} is ext ${value} (${variable})`);
      return;
    }
  }
  console.log(`[browser-contact-number] ${uniqueId}: no extension found for ${channelName}`);
};

const __getMemberInfo = (event) => {
"""

LEARN_USE_OLD = """      __firstEventValue(event, ["variable_dialed_user", "variable_user_name"]) || "","""
LEARN_USE_NEW = """      browserContactNumbers.get(String(__getEventValue(event, "Unique-ID") || "").trim()) || // @@MARK@@
      __firstEventValue(event, ["variable_dialed_user", "variable_user_name"]) || "","""

LEARN_CALL_OLD = """const __onCustom = async (event) => {
  const eventInfo = __getMemberInfo(event);
"""
LEARN_CALL_NEW = """const __onCustom = async (event) => {
  await __learnBrowserContactNumber(event); // @@MARK@@
  const eventInfo = __getMemberInfo(event);
"""


# ---------------------------------------------------------------------------
# Round 3 (2 Oct 2026): a participant who is not the host adds someone to the
# host's conference (owner's decisions: anyone in the conference may add;
# only the host controls people; everyone sees who added whom).
#
#  - Merge from a participant: their phone sends the usual add-call-conf for
#    "my call to Umar" + "my call from the conference". The conference leg has
#    no Call-ID the switch tracked, so this used to stop at "missing UUIDs"
#    (or, had both resolved, build a SECOND conference and pull the
#    participant out of the host's). Now, when the asker - from the login
#    token, stamped by socket-api - is in a conference and the merge involves
#    it, the far end of their other call is moved into THAT conference and
#    their own line to it is ended. Merges of two ordinary calls are untouched.
#  - The asker gets a `conference-merge-result` {ok, reason} on their tenant's
#    socket room, so a refusal is said at once instead of timing out.
#  - Who added each person: `mcm_conf_added_by` is set on the leg (dial or
#    transfer), read back when it joins, and sent as `added_by` in the roster.
#  - A browser-phone participant's own Call-ID (sip_call_id of the leg the
#    switch sent to their browser) is added to the conference's sip_call_ids,
#    so their phone recognises the conference and shows its roster.
#  - add-call-conf into a conference of another tenant is refused.
# ---------------------------------------------------------------------------

MEMBER_FACTS_CALL_OLD = """  await __learnBrowserContactNumber(event); // MCM_CONF_MEMBER_CONTROL:browser-number-ask
"""
MEMBER_FACTS_CALL_NEW = """  await __learnBrowserContactNumber(event); // MCM_CONF_MEMBER_CONTROL:browser-number-ask
  await __learnConferenceMemberFacts(event); // @@MARK@@
"""

MEMBER_FACTS_HELPER_OLD = """const __getMemberInfo = (event) => {
"""
MEMBER_FACTS_HELPER_NEW = """// @@MARK@@
// Facts about a member that conference events do not carry, asked of the
// switch once when they join: who added them (mcm_conf_added_by, set by the
// add or merge that brought them in) and, for a browser phone, the Call-ID of
// the leg the switch sent to that browser - the id the phone itself knows.
const conferenceAddedBy = new Map<string, string>();
const browserContactSipIds = new Map<string, string>();
const __switchVar = async (uniqueId: string, variable: string, targetFsServer?: string) => {
  const value = String(
    (await ESLController.api("uuid_getvar", `${uniqueId} ${variable}`, targetFsServer || fsServer)) || "",
  ).trim();
  return value === "_undef_" || /^-ERR/i.test(value) ? "" : value;
};
const __learnConferenceMemberFacts = async (event) => {
  if (__getEventValue(event, "Action") !== "add-member") {
    return;
  }
  const uniqueId = String(__getEventValue(event, "Unique-ID") || "").trim();
  if (!uniqueId) {
    return;
  }
  if (conferenceAddedBy.size > 5000) conferenceAddedBy.clear();
  if (browserContactSipIds.size > 5000) browserContactSipIds.clear();
  const addedBy = __normalizeUser(await __switchVar(uniqueId, "mcm_conf_added_by", event.fsServer));
  if (/^[0-9A-Za-z_.-]{1,32}$/.test(addedBy)) {
    conferenceAddedBy.set(uniqueId, addedBy);
  }
  const channelName = String(__getEventValue(event, "Channel-Name") || "");
  if (browserContactSipIds.has(uniqueId)) {
    return;
  }
  // The phone's own leg: the member itself when the browser leg was moved in,
  // or - when the conference dialled the person (loopback/<ext>-a) - the leg
  // bridged to the other half of that loopback.
  let phoneLeg = "";
  if (/@[^@]*\\.invalid$/i.test(channelName)) {
    phoneLeg = uniqueId;
  } else if (/^loopback\\//i.test(channelName)) {
    const otherHalf = await __switchVar(uniqueId, "other_loopback_leg_uuid", event.fsServer);
    if (otherHalf) {
      phoneLeg =
        (await __switchVar(otherHalf, "bridge_uuid", event.fsServer)) ||
        (await __switchVar(otherHalf, "signal_bond", event.fsServer));
    }
  }
  if (!/^[0-9a-f-]{36}$/i.test(phoneLeg)) {
    return;
  }
  const sipCallId = await __switchVar(phoneLeg, "sip_call_id", event.fsServer);
  if (/^[A-Za-z0-9@._:+-]{6,128}$/.test(sipCallId)) {
    browserContactSipIds.set(uniqueId, sipCallId);
  }
};

const __getMemberInfo = (event) => {
"""

ROSTER_ADDED_BY_OLD = """    is_held: member.held === true,
"""
ROSTER_ADDED_BY_NEW = """    is_held: member.held === true,
    added_by: conferenceAddedBy.get(member.unique_id) || null, // @@MARK@@
"""

SIP_IDS_OLD = """        .map((member) => member?.xCid || member?.sipCallId)
"""
SIP_IDS_NEW = """        .map(
          (member) =>
            member?.xCid ||
            member?.sipCallId ||
            browserContactSipIds.get(member?.uniqueId), // @@MARK@@
        )
"""

MEMBER_MERGE_HELPER_OLD = """const __createConferenceFromBridgedCalls = async (data) => {
"""
MEMBER_MERGE_HELPER_NEW = """// @@MARK@@
// Who asked, from the login token: socket-api stamps requester_extension and
// requester_domain on add-call-conf. Absent (an older socket-api) means none
// of the participant paths below run and everything behaves as before.
const __trustedRequester = (data) => {
  const extension = __normalizeUser(data?.requester_extension);
  const domain = String(data?.requester_domain || "").trim();
  return {
    extension: /^[0-9A-Za-z_.-]{1,32}$/.test(extension) ? extension : "",
    domain,
    domainKey: domain.toLowerCase(),
  };
};

const __publishConferenceMergeResult = (
  requester: { extension: string; domain: string },
  result: { ok: boolean; reason?: string; confId?: string },
) => {
  console.log(
    `[conf-member-merge] ${requester.domain} ext ${requester.extension}: ${result.ok ? "joined" : "refused"} ${result.confId || ""} ${result.reason || ""}`,
  );
  NatsController.publishEvent("socket.emitRoom", {
    socketId: requester.domain,
    emitter: "conference-merge-result",
    payload: {
      requester_extension: requester.extension,
      conference_id: result.confId || "",
      ok: result.ok,
      reason: result.reason || "",
      at: new Date().toISOString(),
    },
  });
};

/** A participant (host or not) merging their other call into the conference
 *  they are in. Returns true when this merge was theirs to handle - joined or
 *  refused - and false when it is an ordinary two-call merge. */
const __mergeIntoMemberConference = async (data, callerUuid: string, childUuid: string) => {
  const requester = __trustedRequester(data);
  if (!requester.extension || !requester.domainKey) {
    return false;
  }
  const allMembers = (store.getState().conferenceMembers || []) as any[];
  const myMember = allMembers
    .filter(
      (member) =>
        __normalizeUser(__conferenceMemberNumber(member)) === requester.extension &&
        String(member?.domain || "").trim().toLowerCase() === requester.domainKey,
    )
    .sort((a, b) => (b?.member_joined_timestamp || 0) - (a?.member_joined_timestamp || 0))[0];
  if (!myMember?.confId) {
    return false;
  }
  const confId = String(myMember.confId);
  const confMembers = __getConferenceMembersSnapshot(confId);
  const memberUuids = new Set(confMembers.map((member) => member?.uniqueId).filter(Boolean));
  const bridgeCalls = ((store.getState() as any).bridgeCalls || []) as any[];
  const bridgeOf = (uuid: string) =>
    bridgeCalls.find((call) => call?.callerUniqueId === uuid || call?.calledUniqueId === uuid);
  const inConference = (uuid: string) => {
    if (memberUuids.has(uuid)) return true;
    const bridge = bridgeOf(uuid);
    return Boolean(bridge && (memberUuids.has(bridge.callerUniqueId) || memberUuids.has(bridge.calledUniqueId)));
  };
  const legs = [callerUuid, childUuid].filter(Boolean);
  const outside = legs.filter((uuid) => !inConference(uuid));
  // Theirs only when the conference is one of the two calls: it is either the
  // leg the switch could not place (the call the conference sent to their
  // browser has no Call-ID the switch tracked) or a leg already in it.
  if (legs.length === 2 && outside.length === 2) {
    return false;
  }
  const refuse = (reason: string) => {
    __publishConferenceMergeResult(requester, { ok: false, reason, confId });
    return true;
  };
  if (outside.length !== 1) {
    return refuse("Your other call was not found on the switch. Try Merge again in a moment.");
  }
  if (confMembers.length >= 5) {
    return refuse("This conference is full (5 people). Someone has to leave before another can join.");
  }
  const bridge = bridgeOf(outside[0]);
  if (!bridge) {
    return refuse("Your other call is not connected yet. Merge once they have answered.");
  }
  // The asker's own side of that call: their extension on the channel scores
  // above a browser contact (*.invalid), so a call to a colleague on a browser
  // phone still tells the two sides apart.
  const sideScore = (channelName: string, user: string) => {
    const name = String(channelName || "");
    if (
      name.includes(`/${requester.extension}@`) ||
      name.includes(`/${requester.extension}_`) ||
      __normalizeUser(user) === requester.extension
    ) {
      return 2;
    }
    return name.includes(".invalid") ? 1 : 0;
  };
  const callerScore = sideScore(bridge.callerchannelName, bridge.callerUser);
  const calledScore = sideScore(bridge.calledchannelName, bridge.calledUser);
  if (callerScore === calledScore) {
    return refuse("Could not tell which side of your other call to bring in.");
  }
  const mine = callerScore > calledScore ? bridge.callerUniqueId : bridge.calledUniqueId;
  const far = callerScore > calledScore ? bridge.calledUniqueId : bridge.callerUniqueId;
  if (!far || memberUuids.has(far)) {
    return refuse("That person is already in this conference.");
  }
  const targetFsServer = bridge.fsServer || myMember.fsServer || fsServer;
  await ESLController.api("uuid_setvar", `${far} mcm_conf_added_by ${requester.extension}`, targetFsServer);
  const moved = String(
    (await ESLController.api("uuid_transfer", `${far} ${confId} XML conference`, targetFsServer)) || "",
  ).trim();
  console.log(
    `[conf-member-merge] move ${far} into ${confId} for ext ${requester.extension}: ${moved || "no reply"}`,
  );
  if (!/^\\+?OK/i.test(moved)) {
    return refuse("The switch did not move the call into the conference. Both calls are unchanged.");
  }
  // Their own line to that person has nobody on it now; end it.
  if (mine && !memberUuids.has(mine)) {
    setTimeout(() => {
      ESLController.api("uuid_kill", `${mine} NORMAL_CLEARING`, targetFsServer);
    }, 2500);
  }
  __publishConferenceMergeResult(requester, { ok: true, confId });
  return true;
};

const __createConferenceFromBridgedCalls = async (data) => {
"""

MEMBER_MERGE_CALL_OLD = """  const confId = `${callerUniqueId}_${childUniqueId}`;
"""
MEMBER_MERGE_CALL_NEW = """  // @@MARK@@ - a merge that involves the conference the asker is already in
  if (await __mergeIntoMemberConference(data, callerUniqueId, childUniqueId)) {
    return;
  }

  const confId = `${callerUniqueId}_${childUniqueId}`;
"""

ADD_TENANT_OLD = """  let fsServer = initialFsServer;
"""
ADD_TENANT_NEW = """  let fsServer = initialFsServer;

  // @@MARK@@ - the asker comes from the login token (socket-api). Never add
  // into another tenant's conference; remember who added the person.
  const addRequester = __trustedRequester(data);
  if (addRequester.domainKey) {
    const conferenceDomains = conferenceMembers
      .filter((member) => member.confId === confId)
      .map((member) => String(member?.domain || "").trim().toLowerCase())
      .filter(Boolean);
    if (conferenceDomains.length && !conferenceDomains.includes(addRequester.domainKey)) {
      console.warn(`[conf-add] refused: conference ${confId} is not in ${addRequester.domain}`);
      return;
    }
  }
  const addedByVar = addRequester.extension ? `,mcm_conf_added_by=${addRequester.extension}` : "";
  if (childUniqueId && addRequester.extension) {
    await ESLController.api(
      "uuid_setvar",
      `${childUniqueId} mcm_conf_added_by ${addRequester.extension}`,
      initialFsServer || undefined,
    );
  }
"""

ADD_DIAL_OLD = """      arg: `${confId} dial {sip_from_user=${user},sip_h_X-Domain=${domain},conference_name=${confId}}loopback/${newcall}/internal`,
"""
ADD_DIAL_NEW = """      arg: `${confId} dial {sip_from_user=${user},sip_h_X-Domain=${domain},conference_name=${confId}${addedByVar}}loopback/${newcall}/internal`, // @@MARK@@
"""


def main() -> None:
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    controllers = Path(sys.argv[1]) / "src" / "controllers"
    call = controllers / "CallController.ts"
    nats = controllers / "NatsController.ts"
    edit(call, TIMELINE_TYPE_OLD, TIMELINE_TYPE_NEW, "timeline-type")
    edit(call, UPSERT_OLD, UPSERT_NEW, "timeline-keep-state")
    edit(call, PAYLOAD_OLD, PAYLOAD_NEW, "roster-state")
    edit(call, MEMBER_NAME_OLD, MEMBER_NAME_NEW, "browser-member-number")
    edit(call, MEMBER_DOMAIN_OLD, MEMBER_DOMAIN_NEW, "browser-member-domain")
    edit(call, ON_CUSTOM_OLD, ON_CUSTOM_NEW, "switch-member-state")
    edit(call, CONTROL_OLD, CONTROL_NEW, "member-control")
    edit(nats, NATS_OLD, NATS_NEW, "nats-route")
    # round 2
    edit(call, TIMELINE_TYPE2_OLD, TIMELINE_TYPE2_NEW, "timeline-held-muted")
    edit(call, UPSERT2_OLD, UPSERT2_NEW, "timeline-keep-held-muted")
    edit(call, STATE_SIG_OLD, STATE_SIG_NEW, "state-held-muted")
    edit(call, HOLD_HELPER_OLD, HOLD_HELPER_NEW, "hold-with-music")
    edit(call, CONTROL2_OLD, CONTROL2_NEW, "hold-route")
    edit(call, LEARN_HELPER_OLD, LEARN_HELPER_NEW, "browser-number-learn")
    edit(call, LEARN_USE_OLD, LEARN_USE_NEW, "browser-number-use")
    edit(call, LEARN_CALL_OLD, LEARN_CALL_NEW, "browser-number-ask")
    # round 3
    edit(call, MEMBER_FACTS_HELPER_OLD, MEMBER_FACTS_HELPER_NEW, "member-facts")
    edit(call, MEMBER_FACTS_CALL_OLD, MEMBER_FACTS_CALL_NEW, "member-facts-ask")
    edit(call, ROSTER_ADDED_BY_OLD, ROSTER_ADDED_BY_NEW, "roster-added-by")
    edit(call, SIP_IDS_OLD, SIP_IDS_NEW, "browser-sip-ids")
    edit(call, MEMBER_MERGE_HELPER_OLD, MEMBER_MERGE_HELPER_NEW, "member-merge")
    edit(call, MEMBER_MERGE_CALL_OLD, MEMBER_MERGE_CALL_NEW, "member-merge-route")
    edit(call, ADD_TENANT_OLD, ADD_TENANT_NEW, "add-tenant-and-added-by")
    edit(call, ADD_DIAL_OLD, ADD_DIAL_NEW, "add-dial-added-by")


if __name__ == "__main__":
    main()
