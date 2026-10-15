#!/usr/bin/env python3
"""Bring esl-manager's SOURCE level with the build that is running.

    python3 patch_esl_baseline.py /path/to/esl-manager-copy

Two fixes were made to the running build only (lib/index.js), never to
src/:

  * MCM_MERGE_INCOMING_V1 (7 Oct 2026, /root/UCAAS/fix-merge-incoming.py):
    Merge finds a RECEIVED call's leg by asking the switch which bridged leg
    has that sip_call_id, and treats it as the agent's own leg.
  * the conference room fix (5 Oct 2026): a merged conference's `domain`
    prefers the internal member's domain over the external one, so the
    conference-update reaches the tenant's room.

A rebuild from src/ would silently drop both. This script writes them into
src/controllers/CallController.ts in TypeScript, so that a build of the
patched source is the running code module for module (module_compare.js
proves it before anything else is done). Round 4 is then applied on top.

Exact-anchor edits; refuses when an anchor is missing; a no-op when the
source already has MCM_PARK_ROUND4_BASELINE.
"""
import sys
from pathlib import Path

MARKER = "MCM_PARK_ROUND4_BASELINE"

EDITS = [
    (
        "merge-incoming: lookup by the switch",
        "const __createConferenceFromBridgedCalls = async (data) => {\n",
        """/* MCM_PARK_ROUND4_BASELINE: MCM_MERGE_INCOMING_V1, written into the source.
   It was applied to lib/index.js alone on 7 Oct 2026. A received call's
   Call-ID is the one the switch made for the leg towards the browser, which
   bridgeCalls never stores; ask the switch which bridged leg of the
   requester's company has it. A leg found that way is the agent's own. */
const mcmMergeOwnLegs = new Set<string>();
const mcmLegBySipCallId = async (sipCallId, domain) => {
  const wanted = String(sipCallId || "").trim();
  if (!wanted) return "";
  const tenant = String(domain || "").trim().toLowerCase();
  try {
    for (const call of (store.getState() as any).bridgeCalls || []) {
      if (tenant && String(call?.domain || "").trim().toLowerCase() !== tenant) continue;
      for (const uuid of [call?.callerUniqueId, call?.calledUniqueId]) {
        if (!uuid) continue;
        const value = String((await ESLController.api("uuid_getvar", `${uuid} sip_call_id`)) || "").trim();
        if (value === wanted) {
          console.log(`[merge-incoming] SIP Call-ID ${wanted} is leg ${uuid}`);
          mcmMergeOwnLegs.add(uuid);
          setTimeout(() => mcmMergeOwnLegs.delete(uuid), 60000);
          return uuid;
        }
      }
    }
  } catch (err) {
    console.warn("[merge-incoming] lookup failed", err);
  }
  return "";
};
const __createConferenceFromBridgedCalls = async (data) => {
""",
    ),
    (
        "merge-incoming: caller and child fall back to the switch",
        """  const callerUniqueId =
    data.callerUniqueId || __resolveLocalLegBySipCallId(data.callerSipCallId, conferenceOwner);
  const childUniqueId =
    data.childUniqueId || __resolveLocalLegBySipCallId(data.childSipCallId, conferenceOwner);
""",
        """  const callerUniqueId =
    data.callerUniqueId ||
    __resolveLocalLegBySipCallId(data.callerSipCallId, conferenceOwner) ||
    (await mcmLegBySipCallId(data.callerSipCallId, data.requester_domain));
  const childUniqueId =
    data.childUniqueId ||
    __resolveLocalLegBySipCallId(data.childSipCallId, conferenceOwner) ||
    (await mcmLegBySipCallId(data.childSipCallId, data.requester_domain));
""",
    ),
    (
        "merge-incoming: a leg found by its Call-ID is the agent's own",
        """    Boolean(childUser) &&
    childUser !== conferenceOwner;
""",
        """    Boolean(childUser) &&
    childUser !== conferenceOwner &&
    !mcmMergeOwnLegs.has(childUniqueId);
""",
    ),
    (
        "conference room: internal member's domain first",
        """      fallbackSnapshot.domain ||
      externalMember?.domain ||
      primaryInternalMember?.domain ||
""",
        """      fallbackSnapshot.domain ||
      primaryInternalMember?.domain ||
      externalMember?.domain ||
""",
    ),
]


def main():
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    path = Path(sys.argv[1]) / "src/controllers/CallController.ts"
    text = path.read_text()
    if MARKER in text:
        print(f"  baseline: already in {path}")
        return
    if "MCM_MERGE_INCOMING_V1" in text or "mcmLegBySipCallId" in text:
        raise SystemExit("baseline: the source already has a merge-incoming change of its own - not touched")
    for name, old, new in EDITS:
        count = text.count(old)
        if count != 1:
            raise SystemExit(f"baseline: anchor '{name}' found {count} times (expected 1) - nothing written")
        text = text.replace(old, new)
    path.write_text(text)
    print(f"  baseline: {len(EDITS)} edits written to {path}")


if __name__ == "__main__":
    main()
