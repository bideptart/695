#!/usr/bin/env python3
"""The dialer knows exactly why an agent has no lead, and does not say it.

WHAT THE AGENT SEES
  Campaign dialer, campaign PROCESSING, contacts loaded:

      Standing by
      Nothing to call right now.
      8 contacts are scheduled for later, so there is nothing to call yet.

  "Scheduled for later" reads as somebody's decision. Nobody decided it.

WHAT IS ACTUALLY HAPPENING
  Every one of those leads already carries the answer, written by the dialer's
  own jurisdiction check. Measured on the live tenant, all 8 rows of campaign
  "preview testing 1" hold:

      requestStatus       SCHEDULED
      startExecutionDate  2026-09-14T03:30:00.000Z   (Monday 09:00 IST)
      dialerHeldReason    "We do not call on Saturdays by default.
                           IN's own rules have not been checked yet."

  So the sentence exists, on the row, in the database. The browser never gets
  it, because of the query one layer up:

      const baseAssignmentMatch = {
        campaignId, requestStatus: { $in: ["SCHEDULED","CALLBACK_SCHEDULED"] },
        assignedTo: user_uuid,
        $or: [ { startExecutionDate: { $lte: nowUTC } },
               { startExecutionDate: null } ],
      };

  A held lead is not due, so it does not match, so `rows` is empty and every
  held row - reason included - is filtered out server-side. The card's count of
  8 comes from a different feed (the engine's stats push), which is why the
  number is right and the explanation is missing. The front end already looks
  for `payload.reason` when it receives no rows; nothing has ever set it.

WHAT CHANGES
  When, and only when, the query returns nothing, ask one more question: of the
  leads assigned to THIS agent on THIS campaign, which is released soonest, and
  what reason is written on it? Put that on the response as `reason` and
  `heldUntil`.

  Costs one indexed findOne, on the path that had nothing to return anyway.
  When rows come back the extra query does not run at all, so the hot path is
  untouched. If the lookup fails for any reason it is swallowed - a missing
  explanation must never cost an agent their lead.

WHAT THIS IS NOT
  It does not change which leads are handed out, or when. The hold itself is
  correct behaviour by design (see backend-patches/campaign-api/README-calling-
  hours.md); whether India should really be closed on Saturdays is a legal
  question for the owner, not a bug to patch quietly.
"""

import hashlib
import shutil
import sys
import time

TARGET = "/var/www/prod/campaign-api/dist/src/index.js"
MARKER = "MCM_HELD_REASON"

# Inside a webpack eval() string: newlines are the two characters \ n, quotes
# are escaped. Matched against the file's bytes.
ANCHOR = (
    'const totalPages = Math.ceil(totalItems / limit);\\n'
    '            const response = {\\n'
    '                limit,\\n'
    '                currentPage: page,\\n'
    '                total: totalItems,\\n'
    '                totalPages,\\n'
    '                campaignStatus: currentCampaignStatus,\\n'
    '                rows,\\n'
    '            };\\n'
    '            return response;'
)

REPLACEMENT = (
    'const totalPages = Math.ceil(totalItems / limit);\\n'
    '            const response = {\\n'
    '                limit,\\n'
    '                currentPage: page,\\n'
    '                total: totalItems,\\n'
    '                totalPages,\\n'
    '                campaignStatus: currentCampaignStatus,\\n'
    '                rows,\\n'
    '            };\\n'
    '            /* ' + MARKER + ': nothing due for this agent. The held rows carry\\n'
    '               the reason the engine wrote and the moment it lifts; hand the soonest one\\n'
    '               back so the dialer can say why instead of \\"scheduled for later\\". */\\n'
    '            if (!rows.length) {\\n'
    '                try {\\n'
    '                    const held = await CampaignNumberModel.findOne('
    '{ ...baseAssignmentMatch, startExecutionDate: { $gt: nowUTC } }, '
    '{ dialerHeldReason: 1, startExecutionDate: 1 })'
    '.sort({ startExecutionDate: 1 }).lean();\\n'
    '                    if (held) {\\n'
    '                        const why = String(held.dialerHeldReason || \\"\\").trim();\\n'
    '                        if (why) response.reason = why;\\n'
    '                        if (held.startExecutionDate) response.heldUntil = held.startExecutionDate;\\n'
    '                    }\\n'
    '                }\\n'
    '                catch (heldLookupError) {\\n'
    '                    console.warn(\\"' + MARKER + ': could not read the held lead:\\", '
    'heldLookupError?.message || heldLookupError);\\n'
    '                }\\n'
    '            }\\n'
    '            return response;'
)


def main():
    apply = "--apply" in sys.argv
    with open(TARGET) as fh:
        text = fh.read()

    print("target : %s" % TARGET)
    print("md5 now: %s" % hashlib.md5(text.encode()).hexdigest())

    if MARKER in text:
        print("ALREADY APPLIED.")
        return 0

    n = text.count(ANCHOR)
    if n != 1:
        print("REFUSING: expected exactly 1 anchor, found %d" % n)
        return 1

    patched = text.replace(ANCHOR, REPLACEMENT, 1)

    # The fault, restated as assertions.
    if patched.count(MARKER) != 2:
        print("REFUSING: marker should appear twice (comment + warn), found %d"
              % patched.count(MARKER))
        return 1
    if patched.count("baseAssignmentMatch") != text.count("baseAssignmentMatch") + 1:
        print("REFUSING: the due-lead query itself was touched")
        return 1
    if patched.count("$lte: nowUTC") != text.count("$lte: nowUTC"):
        print("REFUSING: the due filter changed - held leads could now be dialled")
        return 1
    if patched.count("return response;") != text.count("return response;"):
        print("REFUSING: return count changed")
        return 1
    grew = len(patched) - len(text)
    if not (600 < grew < 1600):
        print("REFUSING: unexpected size change of %d bytes" % grew)
        return 1

    print("patch adds %d bytes; md5 after: %s"
          % (grew, hashlib.md5(patched.encode()).hexdigest()))

    if not apply:
        print("\ndry run only. re-run with --apply, then: pm2 restart campaign-api")
        return 0

    backup = "%s.bak-heldreason-%s" % (TARGET, time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(TARGET, backup)
    with open(TARGET, "w") as fh:
        fh.write(patched)
    print("backed up to %s" % backup)
    print("installed. NOW: pm2 restart campaign-api")
    return 0


if __name__ == "__main__":
    sys.exit(main())
