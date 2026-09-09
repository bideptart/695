#!/usr/bin/env python3
"""
Two fixes to the live campaign-api bundle. Anchored, idempotent, dry-run by default.

WHY A BUNDLE PATCH AND NOT A SOURCE BUILD
  Ledger decision D-1: production campaign-api is AHEAD of the 215 source tree, so
  rebuilding from source would revert live changes. Every campaign-api change since
  then has gone in as an anchored patch of the running bundle. This follows that
  mechanism: backup, dry-run, md5 before and after.

FIX 1 - "Answered" reads 0% on every campaign  (the reported defect)
  campaign_numbers.systemDisposition is written by three different hands and they do
  not agree on a word for "a person picked up". Live data, tenant mcm_1787400463485,
  9 Sep 2026:

      SUCCESS                      17 rows   <- browser / preview path, answered
      ANSWERED                      3 rows   <- server dialer path
      NO_ANSWER, USER_BUSY, INCOMPATIBLE_DESTINATION, ORIGINATOR_CANCEL, ...

  Every analytics aggregation tests `$eq systemDisposition, "ANSWERED"`, so those 17
  answered calls total zero. "India Leads Campaign" shows 5 dialled and 0% answered
  while all five rows carry SUCCESS and one of them was a call an agent held for 22
  seconds.

  The bundle already carries the right vocabulary a few hundred lines away, written
  for campaign_call_logs, with a comment saying the words disagree:

      const ANSWERED = ["COMPLETED", "COMPLETE", "ANSWERED", "ANSWER", "SUCCESS"];

  This makes the campaign_numbers aggregations and the two list filters use that same
  set instead of the bare literal. No new vocabulary is invented here.

FIX 2 - a skip may carry a note
  The lead schema is strict, so an undeclared field is dropped on write with no error.
  lastSkipStatus, lastSkipDwellSeconds, lastSkipDispositionId and
  lastSkipDispositionName are declared; there is nowhere to put the sentence an agent
  types when skipping. Declares lastSkipNote and persists it beside the disposition,
  trimmed and capped at 500 characters.
"""
import hashlib
import os
import shutil
import sys
import time

BUNDLE = "/var/www/prod/campaign-api/dist/src/index.js"

# The bundle is webpack dev-mode: module bodies sit inside eval strings, so the file
# holds a literal backslash-quote for every quote and backslash-n for every newline.
# Anchors are written the same way.
Q = '\\"'
NL = '\\n'

SET = '[{q}ANSWERED{q}, {q}SUCCESS{q}, {q}COMPLETED{q}, {q}COMPLETE{q}, {q}ANSWER{q}]'.format(q=Q)

REPLACEMENTS = [
    (
        "isAnswered / connected aggregations",
        '$cond: [{{ $eq: [{q}$systemDisposition{q}, {q}ANSWERED{q}] }}, 1, 0]'.format(q=Q),
        '$cond: [{{ $in: [{q}$systemDisposition{q}, {s}] }}, 1, 0]'.format(q=Q, s=SET),
        # Three isAnswered pipelines (per campaign, overall, per member) and two
        # "connected" tiles. All five were checked individually and all five ask
        # the same question: did a person pick this lead up.
        5,
    ),
    (
        "not-answered guard",
        '{{ $ne: [{q}$systemDisposition{q}, {q}ANSWERED{q}] }}'.format(q=Q),
        '{{ $not: {{ $in: [{q}$systemDisposition{q}, {s}] }} }}'.format(q=Q, s=SET),
        1,
    ),
    (
        'list filter "connected"',
        'listMatchQuery[{q}systemDisposition{q}] = {q}ANSWERED{q};'.format(q=Q),
        'listMatchQuery[{q}systemDisposition{q}] = {{ $in: {s} }};'.format(q=Q, s=SET),
        1,
    ),
    (
        'list filter "DialedButNotAnswered"',
        'listMatchQuery[{q}systemDisposition{q}] = {{ $nin: [null, {q}ANSWERED{q}] }};'.format(q=Q),
        'listMatchQuery[{q}systemDisposition{q}] = {{ $nin: [null, {q}ANSWERED{q}, {q}SUCCESS{q}, '
        '{q}COMPLETED{q}, {q}COMPLETE{q}, {q}ANSWER{q}] }};'.format(q=Q),
        1,
    ),
    (
        "requestedSkipNote read from the request",
        'const offered = Array.isArray(campaignDetail?.declineDispositions)',
        'const requestedSkipNote = nextAction?.note ?? nextAction?.skipNote ?? '
        'nextAction?.description ?? null;{nl}                '
        'const offered = Array.isArray(campaignDetail?.declineDispositions)'.format(nl=NL),
        1,
    ),
    (
        "lastSkipNote declared on the lead schema",
        'lastSkipDispositionName: {{ type: String, default: null }}'.format(),
        'lastSkipDispositionName: {{ type: String, default: null }},{nl}'
        '    /* What the agent typed when they skipped. The schema is strict, so'
        '{nl}       without this line the sentence is dropped on write and the'
        '{nl}       supervisor sees a disposition with no story behind it. */{nl}'
        '    lastSkipNote: {{ type: String, default: null }}'.format(nl=NL),
        1,
    ),
    (
        "lastSkipNote persisted with the skip",
        'setPayload.lastSkipDispositionName = String(match?.disposition?.name || {q}{q}).trim() || null;'.format(q=Q),
        'setPayload.lastSkipDispositionName = String(match?.disposition?.name || {q}{q}).trim() || null;{nl}'
        '                    /* Capped so a paste cannot grow the lead document. */{nl}'
        '                    setPayload.lastSkipNote = String(requestedSkipNote || {q}{q}).trim().slice(0, 500) || null;'
        .format(q=Q, nl=NL),
        1,
    ),
]


def md5(path):
    with open(path, "rb") as fh:
        return hashlib.md5(fh.read()).hexdigest()


def main():
    apply_it = "--apply" in sys.argv
    if not os.path.exists(BUNDLE):
        sys.exit("bundle not found: %s" % BUNDLE)

    before = md5(BUNDLE)
    src = open(BUNDLE, encoding="utf-8", errors="surrogateescape").read()
    out = src

    print("bundle : %s" % BUNDLE)
    print("md5    : %s" % before)
    print("bytes  : %d" % len(src.encode("utf-8", "surrogateescape")))
    print()

    ok = True
    for label, old, new, expected in REPLACEMENTS:
        found = out.count(old)
        if out.count(new) >= expected and found == 0:
            print("  [skip] %-44s already patched" % label)
            continue
        if found != expected:
            print("  [FAIL] %-44s expected %d anchor(s), found %d" % (label, expected, found))
            ok = False
            continue
        out = out.replace(old, new)
        print("  [ ok ] %-44s %d replacement(s)" % (label, expected))

    print()
    if not ok:
        sys.exit("ANCHORS DID NOT MATCH - nothing written. The live bundle has moved; "
                 "re-derive the anchors before applying.")

    delta = (len(out.encode("utf-8", "surrogateescape"))
             - len(src.encode("utf-8", "surrogateescape")))
    print("size change: %+d bytes" % delta)

    if not apply_it:
        print("\nDRY RUN. Nothing written. Re-run with --apply to install.")
        return

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-answered-%s" % (BUNDLE, stamp)
    shutil.copy2(BUNDLE, backup)
    with open(BUNDLE, "w", encoding="utf-8", errors="surrogateescape") as fh:
        fh.write(out)

    print("backup     : %s" % backup)
    print("md5 before : %s" % before)
    print("md5 after  : %s" % md5(BUNDLE))
    print("\nNow restart:  pm2 restart campaign-api")


if __name__ == "__main__":
    main()
