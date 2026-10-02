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


if __name__ == "__main__":
    main()
