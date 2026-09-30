#!/usr/bin/env python3
"""
campaign-api live bundle: say WHY a preview/progressive agent got no record.

reserveRealtimeLeadBuffer() used to `return;` for five different reasons -
not a realtime mode, agent not joined / not online, campaign outside its
calling hours, nothing eligible (often: consent required and no lead has it),
nothing to claim - and getCampaignAssignmentsForUsers() answered
{ rows: [] } for all of them. The agent's card then showed "Waiting for
another contact." with a countdown that could never end (live case 9 Sep
2026: India Leads Campaign, require_consent on, all 5 leads UNKNOWN).

After this patch the routine returns a sentence (or null), and the contact
list response carries it as `reason` when `rows` is empty. The website reads
`reason` and shows it on the waiting card.

Usage:
  python3 patch_preview_empty_reason.py <path-to-dist/src/index.js> [--write]

Without --write it only reports what it would do. With --write it leaves a
dated .bak beside the file and runs `node --check` on the result. It refuses
to touch a file where any anchor is missing or appears more than once, and
is a no-op when the marker is already present.
"""
import datetime
import pathlib
import subprocess
import sys

MARKER = "/* preview-empty-reason */"

# (anchor, replacement) - every anchor must occur exactly once.
EDITS = [
    (
        "static async reserveRealtimeLeadBuffer(requestData, userData, campaignDetail, desiredReservationCount = this.REALTIME_RESERVATION_BATCH_SIZE) {\n"
        "        if (!this.isRealtimeReservationDialMethod(campaignDetail?.dialMethod)) {\n"
        "            return;\n"
        "        }",
        "static async reserveRealtimeLeadBuffer(requestData, userData, campaignDetail, desiredReservationCount = this.REALTIME_RESERVATION_BATCH_SIZE) {\n"
        "        " + MARKER + "\n"
        "        if (!this.isRealtimeReservationDialMethod(campaignDetail?.dialMethod)) {\n"
        "            return null;\n"
        "        }",
    ),
    (
        "        if (!isAgentEligible) {\n"
        "            return;\n"
        "        }",
        "        if (!isAgentEligible) {\n"
        "            return \"You are not joined to this campaign, or your status is not Available, so no record is offered.\";\n"
        "        }",
    ),
    (
        "        if (!(0, pacing_1.operatingWindow)(previewCampaign, now).open) {\n"
        "            return;\n"
        "        }",
        "        const callingWindow = (0, pacing_1.operatingWindow)(previewCampaign, now);\n"
        "        if (!callingWindow.open) {\n"
        "            return `Outside this campaign's calling hours: ${String(callingWindow.reason || \"\").replace(/\\.$/, \"\")} (${callingWindow.timezone || \"UTC\"}).`;\n"
        "        }",
    ),
    (
        "        const effectiveDesiredCount = eligibleLeadCount > 0 &&",
        "        if (eligibleLeadCount === 0) {\n"
        "            /* The commonest silent case: the campaign only offers consented\n"
        "               leads and the group was uploaded without a consent column. Say\n"
        "               how many are waiting behind that rule, so nobody blames the dialer. */\n"
        "            if (previewCampaign?.require_consent === true) {\n"
        "                const { \"consent.status\": _consent, ...withoutConsent } = candidateMatch;\n"
        "                const waitingWithoutConsent = await CampaignNumberModel.countDocuments(withoutConsent);\n"
        "                if (waitingWithoutConsent > 0) {\n"
        "                    return `${waitingWithoutConsent} contact${waitingWithoutConsent === 1 ? \" is\" : \"s are\"} waiting but none has consent on file, and this campaign only offers consented leads.`;\n"
        "                }\n"
        "            }\n"
        "            return \"No contact is due right now.\";\n"
        "        }\n"
        "        const effectiveDesiredCount = eligibleLeadCount > 0 &&",
    ),
    (
        "        const effectiveDeficit = effectiveDesiredCount - activeReservationCount;\n"
        "        if (effectiveDeficit <= 0) {\n"
        "            return;\n"
        "        }",
        "        const effectiveDeficit = effectiveDesiredCount - activeReservationCount;\n"
        "        if (effectiveDeficit <= 0) {\n"
        "            return null;\n"
        "        }",
    ),
    (
        "            if (examinedCount >= this.MAX_RESERVATION_SCAN) {\n"
        "                break;\n"
        "            }\n"
        "        }\n"
        "    }\n",
        "            if (examinedCount >= this.MAX_RESERVATION_SCAN) {\n"
        "                break;\n"
        "            }\n"
        "        }\n"
        "        return null;\n"
        "    }\n",
    ),
    (
        "                await this.reserveRealtimeLeadBuffer(requestData, userData, currentCampaignDetail, this.REALTIME_RESERVATION_BATCH_SIZE);\n"
        "                const rows = await this.getReservedCampaignNumbersForUser(requestData, userData, 1);\n"
        "                return {\n"
        "                    limit: 1,\n"
        "                    currentPage: requestData.page || 1,\n"
        "                    total: rows.length,\n"
        "                    totalPages: rows.length ? 1 : 0,\n"
        "                    campaignStatus: currentCampaignStatus,\n"
        "                    rows,\n"
        "                };",
        "                const emptyReason = await this.reserveRealtimeLeadBuffer(requestData, userData, currentCampaignDetail, this.REALTIME_RESERVATION_BATCH_SIZE);\n"
        "                const rows = await this.getReservedCampaignNumbersForUser(requestData, userData, 1);\n"
        "                return {\n"
        "                    limit: 1,\n"
        "                    currentPage: requestData.page || 1,\n"
        "                    total: rows.length,\n"
        "                    totalPages: rows.length ? 1 : 0,\n"
        "                    campaignStatus: currentCampaignStatus,\n"
        "                    rows,\n"
        "                    reason: rows.length ? null : emptyReason || null,\n"
        "                };",
    ),
]


def escaped(text: str) -> str:
    """The live bundle is a webpack development build: each module's code is
    a double-quoted string handed to eval(), so backslashes, quotes and line
    breaks are escaped. Anchors are written above as plain JavaScript and
    converted here, which keeps them readable and diff-able."""
    return text.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n")


def main() -> int:
    global EDITS
    if len(sys.argv) < 2:
        print(__doc__)
        return 2
    path = pathlib.Path(sys.argv[1])
    write = "--write" in sys.argv
    source = path.read_text(encoding="utf-8")

    plain = "static async reserveRealtimeLeadBuffer(requestData, userData, campaignDetail"
    if source.count(plain) == 1 and source.count(escaped(EDITS[0][0])) == 0 and source.count(EDITS[0][0]) == 1:
        conv = lambda s: s  # a production (non-eval) build: code is plain
    else:
        conv = escaped
    EDITS = [(conv(a), conv(b)) for a, b in EDITS]
    marker = conv(MARKER)

    if marker in source:
        print("already applied: marker present, nothing to do")
        return 0

    for anchor, _ in EDITS:
        count = source.count(anchor)
        if count != 1:
            print("ABORT: expected exactly one occurrence of anchor, found %d:\n%s" % (count, anchor[:160]))
            return 1

    patched = source
    for anchor, replacement in EDITS:
        patched = patched.replace(anchor, replacement, 1)

    for must in [marker, conv("reason: rows.length ? null : emptyReason || null")]:
        if patched.count(must) != 1:
            print("ABORT: post-check failed for %r" % must)
            return 1

    print("ok: %d edits, %+d bytes" % (len(EDITS), len(patched) - len(source)))
    if not write:
        print("dry run - pass --write to apply")
        return 0

    stamp = datetime.datetime.utcnow().strftime("%Y%m%d-%H%M%S")
    backup = path.with_name(path.name + ".bak-preview-reason-" + stamp)
    backup.write_bytes(path.read_bytes())
    path.write_text(patched, encoding="utf-8")
    check = subprocess.run(["node", "--check", str(path)], capture_output=True, text=True)
    if check.returncode != 0:
        path.write_bytes(backup.read_bytes())
        print("ABORT: node --check failed, original restored:\n" + check.stderr)
        return 1
    print("written; backup at %s" % backup)
    return 0


if __name__ == "__main__":
    sys.exit(main())
