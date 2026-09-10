"""Stage B (campaign timers) on the live campaign-api bundle, three changes:

 1. A reserved lead stays the agent's for the whole preview. The reservation
    window is max(120 s, preview_time + 30 s) instead of a fixed 120 s: with
    preview_time at its 300 s ceiling the reservation lapsed while the agent
    was still looking at the card, and the engine or another agent could take
    the same lead. (CampaignRepository.getReservationExpiryDate + its call.)
 2. The due-now predicate is one interval. `startExecutionDate: { $not: { $gt:
    now } }` instead of `$or: [{ $lte: now }, { null }]` in the preview
    reservation scan (candidate query + claim filter) and in the engine's
    claimLeads, so the ordered index campaign_numbers
    (campaignId, company_uuid, requestStatus, isDnc, startExecutionDate,
    createdAt, _id) hands rows back in sort order and the scan stops at the
    limit. Measured on 5,000 due leads: 366 ms / 5,000 documents per poll ->
    9 ms / 37 keys. Same answer (proved by count). The index was created on
    all 22 live tenant DBs on 10 Sep 2026 (background) with the mongoose name
    so the model's ensureIndexes recognises it.
 3. dialerSetting.contact_retry is refused on a campaign (company-only), with
    the reason in the 422.

Source of truth: campaign-api branch feat/workday-stageB (worktree
/root/mcm-wt/campaign-api-stageB), commits a57baf6 + the query rewrite.
The live bundle is webpack eval("...") strings: every anchor below is the
ESCAPED module text (literal backslash-n, backslash-quote), as it sits in
dist/src/index.js. The live bundle (md5 128f63ef, 10 Sep 08:15) carries the
skill-routing `skillGate` entries inside the same $and blocks; the anchors
keep them.

Usage:  cd /var/www/prod/campaign-api && python3 patch_stageB_timers.py [--check] [BUNDLE]
        (BUNDLE defaults to dist/src/index.js). Idempotent. pm2 restart after.
Then re-apply the other sessions' dist patches per the ledger rule if a
bundle install happened in between (this patch only edits its own anchors).
"""
import sys
from pathlib import Path

ARGS = [a for a in sys.argv[1:] if not a.startswith("--")]
BUNDLE = Path(ARGS[0]) if ARGS else Path("dist/src/index.js")
CHECK = "--check" in sys.argv

# Each entry: (name, old, new, expected count). Escaped as in the bundle.
EDITS = [
    (
        "reservation window follows preview_time",
        r'static getReservationExpiryDate() {\n        const fixedReservationWindowSeconds = 120;\n        return new Date(Date.now() + fixedReservationWindowSeconds * 1000);\n    }',
        r'static reservationWindowSeconds(dialerSetting) {\n        /* At least two minutes, and always longer than the campaign\'s preview time: a fixed 120 s lapsed under a 300 s preview and the lead could be taken off the agent\'s screen. */\n        const previewTime = Number(dialerSetting?.preview_time);\n        const wanted = Number.isFinite(previewTime) && previewTime > 0 ? Math.round(previewTime) + 30 : 0;\n        return Math.max(120, wanted);\n    }\n    static getReservationExpiryDate(dialerSetting) {\n        return new Date(Date.now() + this.reservationWindowSeconds(dialerSetting) * 1000);\n    }',
        1,
    ),
    (
        "reservation call passes the campaign's timers",
        r'const reservationExpiresAt = this.getReservationExpiryDate();',
        r'const reservationExpiresAt = this.getReservationExpiryDate(campaignDetail?.dialerSetting);',
        1,
    ),
    (
        "due-now predicate (definition)",
        r'const startExecutionEligibility = [\n            { startExecutionDate: { $lte: now } },\n            { startExecutionDate: null },\n        ];',
        r'/* Due now as ONE interval (null or not after now) so the ordered index provides the sort; an $or here read and sorted every due lead on every poll. */\n        const dueNow = { $not: { $gt: now } };',
        1,
    ),
    (
        "due-now predicate (candidate query)",
        r'$and: [\n                { $or: startExecutionEligibility },\n                { $or: this.getExpiredReservationMatch(now) },\n                skillGate,\n            ],',
        r'startExecutionDate: dueNow,\n            $and: [\n                { $or: this.getExpiredReservationMatch(now) },\n                skillGate,\n            ],',
        1,
    ),
    (
        "due-now predicate (claim filter)",
        r'$and: [\n                            { $or: startExecutionEligibility },\n                            { $or: this.getExpiredReservationMatch(now) },\n                            skillGate,\n',
        r'startExecutionDate: dueNow,\n                            $and: [\n                            { $or: this.getExpiredReservationMatch(now) },\n                            skillGate,\n',
        1,
    ),
    (
        "due-now predicate (engine claimLeads)",
        r'$and: [\n                { $or: [{ startExecutionDate: null }, { startExecutionDate: { $lte: now } }] },\n',
        r'startExecutionDate: { $not: { $gt: now } },\n            $and: [\n',
        1,
    ),
    (
        "contact_retry refused on a campaign",
        r'wait_after_call: seconds(\"wait_after_call\", \"Wait after a call\").optional(),\n};',
        r'wait_after_call: seconds(\"wait_after_call\", \"Wait after a call\").optional(),\n    contact_retry: joi_1.default.any().forbidden().messages({\n        \"any.unknown\": \"contact_retry (check for leads every) is set for the whole company, not per campaign\",\n    }),\n};',
        1,
    ),
]

MARKER = "static reservationWindowSeconds(dialerSetting)"


def main():
    src = BUNDLE.read_text(encoding="utf-8")
    if MARKER in src and all(new in src for _, _, new, _ in EDITS):
        print(f"{BUNDLE}: already applied")
        return
    for name, old, new, count in EDITS:
        found = src.count(old)
        if found != count:
            raise SystemExit(f"{BUNDLE}: anchor for '{name}' matched {found} times, expected {count}")
    if CHECK:
        print(f"{BUNDLE}: would apply {len(EDITS)} edits")
        return
    out = src
    for _, old, new, _ in EDITS:
        out = out.replace(old, new)
    BUNDLE.write_text(out, encoding="utf-8")
    print(f"{BUNDLE}: applied {len(EDITS)} edits (+{len(out) - len(src)} bytes)")


main()
