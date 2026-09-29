#!/usr/bin/env python3
"""Add a live tenant check to confstate's conference-member-control rewrite.

Written 24 Sep 2026 after finding that the source confstate wrote on 23 Sep
(CallController.ts, `__conferenceMemberControl` / `__isConferenceOwnerUniqueId`)
checks OWNERSHIP but never TENANT. `__isConferenceOwnerUniqueId` matches the
requester's extension against the conference's stored `conferenceOwner`
string, nothing else - and extension numbers are not globally unique. A
caller in Company A whose own extension happens to equal Company B's
conference owner's extension passes the check and can mute/hold/drop
Company B's call. Same shape as the removeCallToConf hole CA-Q6/CA-Q9 closed,
one layer up, because whoever wrote this did not know the domain check was
the load-bearing part of that fix.

The fix mirrors esl-manager's own MonitorController, already live and proven:
do not trust anything in local state for the tenant boundary - re-verify the
TARGET member's domain against the SIP channel itself, live, via
`uuid_getvar ... sip_h_X-Domain`, and refuse on any mismatch or unresolved
value. socket-api already stamps `data.domain` on this event from the
verified token (see backend-patches/conference-controls/patch_socket_api_
conf_member_controls.py, applied 22 Sep) - this patch is the missing half
that actually reads it.

This is a SOURCE patch, not a dist patch. Target:
    /opt/esl-manager/src/controllers/CallController.ts
on 181 - confstate's edit was made directly there and has never been
committed to any git history (checked: absent from the local Bitbucket
clone on 215, absent from /opt/esl-manager's own local git repo, which shows
it as an uncommitted modification against baseline 6dfd956). Whoever commits
confstate's work should carry this patch's diff in the same commit, not
apply it separately - otherwise a plain checkout of their source drops the
fix again, exactly like today's incident.

Dry-run by default. --apply writes, after a backup, and refuses if the
anchor does not match exactly once.
"""
import argparse
import io
import sys
import time

TARGET_DEFAULT = "/opt/esl-manager/src/controllers/CallController.ts"
MARKER = "MCM_CONF_OWNER_DOMAIN_SCOPE_V1"

ANCHOR = """  const fsServer = member.fsServer || data?.fsServer;
  if (action === 'drop') {"""

REPLACEMENT = """  const fsServer = member.fsServer || data?.fsServer;
  /*MCM_CONF_OWNER_DOMAIN_SCOPE_V1*/
  /* Ownership above answers "who owns this conference," never "which
     company." Extension numbers repeat across tenants, so that alone let a
     same-numbered caller in a different company reach this point. Re-verify
     the TARGET member's domain live, off the channel itself - not from
     local state, which can be stale or absent - the same second-lock
     pattern esl-manager's own MonitorController already uses and that is
     proven correct today. */
  const __mcmRequesterDomain = String(data?.domain || '').trim().toLowerCase();
  if (!__mcmRequesterDomain) {
    console.warn('conference member control refused: no tenant on request', { confId, uniqueId });
    return false;
  }
  const __mcmMemberDomainRaw = await ESLController.api('uuid_getvar', `${uniqueId} sip_h_X-Domain`, fsServer);
  const __mcmMemberDomain = String(__mcmMemberDomainRaw == null ? '' : __mcmMemberDomainRaw).trim().toLowerCase();
  if (!__mcmMemberDomain || __mcmMemberDomain === '_undef_' || __mcmMemberDomain.indexOf('-err') === 0 || __mcmMemberDomain !== __mcmRequesterDomain) {
    console.warn('conference member control refused: tenant mismatch', {
      confId,
      uniqueId,
      requesterDomain: __mcmRequesterDomain,
      memberDomain: __mcmMemberDomain || 'unresolved',
    });
    return false;
  }
  if (action === 'drop') {"""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--target", default=TARGET_DEFAULT)
    parser.add_argument("--apply", action="store_true", help="write the file (default: dry-run, check only)")
    parser.add_argument("--print-snippet", action="store_true", help="print the inserted block and exit")
    args = parser.parse_args()

    if args.print_snippet:
        print(REPLACEMENT)
        return

    with io.open(args.target, encoding="utf-8") as handle:
        text = handle.read()

    if MARKER in text:
        print("already applied - marker %s present, nothing to do" % MARKER)
        return

    count = text.count(ANCHOR)
    if count != 1:
        raise SystemExit(
            "ABORT: anchor matched %d times, need exactly 1 - nothing written. "
            "The source has moved since this patch was written; re-cut the anchor "
            "against the current file before retrying." % count
        )

    new_text = text.replace(ANCHOR, REPLACEMENT, 1)

    if not args.apply:
        print("DRY RUN - anchor found exactly once, patch would apply cleanly.")
        print("%d lines in, %d lines out." % (text.count("\n"), new_text.count("\n")))
        print("Re-run with --apply to write.")
        return

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-ownerdomainscope-%s" % (args.target, stamp)
    with io.open(backup, "w", encoding="utf-8") as handle:
        handle.write(text)

    with io.open(args.target, "w", encoding="utf-8") as handle:
        handle.write(new_text)

    print("patched %s" % args.target)
    print("backup: %s" % backup)
    print("Roll back: cp -p %s %s" % (backup, args.target))
    print()
    print("This is a SOURCE file. It still needs a rebuild + restart to take effect,")
    print("and confstate's other pending changes were never committed to git anywhere -")
    print("commit this alongside them, do not ship this patch alone.")


if __name__ == "__main__":
    main()
