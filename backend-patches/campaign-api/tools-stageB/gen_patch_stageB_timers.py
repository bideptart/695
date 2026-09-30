"""Generate backend-patches/campaign-api/patch_stageB_timers.py with the
reservation loop replacement, anchored on the DECODED live module text and
re-escaped exactly as webpack wrote it (round-trip checked against the raw
bundle)."""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
RAW = (HERE / "stageB-campaign-live-index.js").read_text(encoding="utf-8")
MODULE = (HERE / "stageB-repo-module.js").read_text(encoding="utf-8")
# AUDIT D-A8: this was an absolute path into an agent worktree that no longer
# exists, so regenerating the patcher wrote somewhere nobody would look. It is
# derived from this file's own location now, which is where the patcher lives.
OUT = HERE.parent / "patch_stageB_timers.py"

def esc(s: str) -> str:
    # webpack writes eval strings with JSON escaping, non-ASCII as \\uXXXX.
    return json.dumps(s)[1:-1]

# --- the live loop, decoded ---
start = MODULE.index("        let claimedCount = 0;\n        let candidateIndex = 0;")
end = MODULE.index("    static async getReservedCampaignNumbersForUser(")
old_loop = MODULE[start:end]
assert old_loop.endswith("        }\n    }\n"), old_loop[-40:]
assert RAW.count(esc(old_loop)) == 1, "escaped old loop must appear exactly once in the raw bundle"

new_loop = '''        let claimedCount = 0;
        let examinedCount = 0;
        /* ONE ATOMIC FIND-AND-CLAIM PER LEAD, IN QUEUE ORDER.

           Every agent polling a fresh list sees the same head of the queue.
           This used to read a window of 30 candidates, check each against the
           do-not-call list (a regex query plus a number parse) and the calling
           window, and only then try to reserve it - so all 100 agents joining
           a 5,000-lead campaign paid for every candidate and only one of them
           won each: the 100th request queued for 27 s (10 Sep 2026).

           findOneAndUpdate with the sort lets Mongo hand each caller the first
           lead nobody holds, so a claim never loses and costs one round trip;
           the ordered index keeps that read cheap. The checks then run once,
           by the agent who holds the lead, and a lead that fails one is
           released again carrying the flag or hold it would have carried
           before, so the next claim skips it. MAX_RESERVATION_SCAN still
           bounds one poll's walk through a list of dead numbers. */
        const released = {
            assignedTo: null,
            reservedTo: null,
            reservedAt: null,
            reservationExpiresAt: null,
        };
        while (claimedCount < effectiveDeficit && examinedCount < this.MAX_RESERVATION_SCAN) {
            const reservationExpiresAt = this.getReservationExpiryDate(campaignDetail?.dialerSetting);
            const lead = await CampaignNumberModel.findOneAndUpdate(candidateMatch, {
                $set: {
                    assignedTo: String(userData?.user_uuid),
                    reservedTo: String(userData?.user_uuid),
                    reservedAt: now,
                    reservationExpiresAt,
                    /* The lead is callable now, so whatever once held it is
                       history. Left behind, "It is 6:12 am for this number"
                       would sit on a record being dialled at 2 pm. */
                    dialerHeldReason: null,
                },
            }, {
                sort: { startExecutionDate: 1, createdAt: 1, _id: 1 },
                projection: { _id: 1, contactNumber: 1 },
                returnDocument: "after",
            }).lean();
            if (!lead) {
                break;
            }
            examinedCount += 1;
            // DNC validation is intentionally per-lead here so we avoid
            // bulk-refreshing the whole pool on every request.
            const isDnc = await this.isNumberInDnc(DncNumberModel, lead?.contactNumber, userData?.company_uuid);
            if (isDnc) {
                // Persist the DNC flag for future reads and let go of this lead.
                await CampaignNumberModel.updateOne({ _id: lead._id }, { $set: { isDnc: true, ...released } });
                continue;
            }
            /* The hours of the country being called, where the PERSON is,
               whatever the campaign's own hours allow. A country we have
               checked uses its real rule; anything else takes the
               conservative default, so an unreviewed market is never
               called more widely than a reviewed one. The engine applies
               the same rule to every server-dialled call; a preview agent
               was the one path that could still be handed a lead at 6 am
               local. The lead is pushed to its next opening rather than
               dropped, so it is neither re-examined by this scan nor lost,
               and the reason is recorded for the agent's screen. */
            const contactWindow = (0, jurisdictions_1.leadCallingWindow)(lead?.contactNumber, previewCampaign?.country, now);
            if (!contactWindow.open) {
                /* A window that will reopen is pushed to that moment. One
                   that never will - a number we cannot attribute to any
                   country - is held for a day instead, so a corrected list
                   is picked up tomorrow without this scan churning through
                   the same dead numbers on every pass. */
                const heldUntil = contactWindow.nextOpenAt
                    || new Date(now.getTime() + 24 * 60 * 60 * 1000);
                await CampaignNumberModel.updateOne({ _id: lead._id }, {
                    $set: {
                        startExecutionDate: heldUntil,
                        dialerHeldReason: contactWindow.reason,
                        ...released,
                    },
                });
                continue;
            }
            claimedCount += 1;
        }
    }
'''

old_count = "            CampaignNumberModel.countDocuments(candidateMatch),\n"
new_count = "            /* Only none / a handful / more is asked of this count, so it stops at the batch size + 1 instead of reading every due lead on every poll. */\n            CampaignNumberModel.countDocuments(candidateMatch, { limit: this.REALTIME_RESERVATION_BATCH_SIZE + 1 }),\n"
assert RAW.count(esc(old_count)) == 1

old_window = 'static getReservationExpiryDate() {\n        const fixedReservationWindowSeconds = 120;\n        return new Date(Date.now() + fixedReservationWindowSeconds * 1000);\n    }'
new_window = 'static reservationWindowSeconds(dialerSetting) {\n        /* At least two minutes, and always longer than the campaign\'s preview time: a fixed 120 s lapsed under a 300 s preview and the lead could be taken off the agent\'s screen. */\n        const previewTime = Number(dialerSetting?.preview_time);\n        const wanted = Number.isFinite(previewTime) && previewTime > 0 ? Math.round(previewTime) + 30 : 0;\n        return Math.max(120, wanted);\n    }\n    static getReservationExpiryDate(dialerSetting) {\n        return new Date(Date.now() + this.reservationWindowSeconds(dialerSetting) * 1000);\n    }'
old_due = 'const startExecutionEligibility = [\n            { startExecutionDate: { $lte: now } },\n            { startExecutionDate: null },\n        ];'
new_due = '/* Due now as ONE interval (null or not after now) so the ordered index provides the sort; an $or here read and sorted every due lead on every poll. */\n        const dueNow = { $not: { $gt: now } };'
old_cand = '$and: [\n                { $or: startExecutionEligibility },\n                { $or: this.getExpiredReservationMatch(now) },\n                skillGate,\n            ],'
new_cand = 'startExecutionDate: dueNow,\n            $and: [\n                { $or: this.getExpiredReservationMatch(now) },\n                skillGate,\n            ],'
old_engine = '$and: [\n                { $or: [{ startExecutionDate: null }, { startExecutionDate: { $lte: now } }] },\n'
new_engine = 'startExecutionDate: { $not: { $gt: now } },\n            $and: [\n'
old_joi = 'wait_after_call: seconds("wait_after_call", "Wait after a call").optional(),\n};'
new_joi = 'wait_after_call: seconds("wait_after_call", "Wait after a call").optional(),\n    contact_retry: joi_1.default.any().forbidden().messages({\n        "any.unknown": "contact_retry (check for leads every) is set for the whole company, not per campaign",\n    }),\n};'
for name, old in [("window", old_window), ("due", old_due), ("cand", old_cand), ("engine", old_engine), ("joi", old_joi)]:
    assert RAW.count(esc(old)) == 1, f"{name}: {RAW.count(esc(old))}"

edits = [
    ("reservation window follows preview_time", old_window, new_window),
    ("due-now predicate (definition)", old_due, new_due),
    ("due-now predicate (candidate query, keeps skillGate)", old_cand, new_cand),
    ("eligible-lead count stops at a handful", old_count, new_count),
    ("one atomic find-and-claim per lead (whole loop)", old_loop, new_loop),
    ("due-now predicate (engine claimLeads)", old_engine, new_engine),
    ("contact_retry refused on a campaign", old_joi, new_joi),
]

header = '''"""Stage B (campaign timers) on the live campaign-api bundle. Five changes:

 1. A reserved lead stays the agent's for the whole preview: the reservation
    window is max(120 s, preview_time + 30 s) instead of a fixed 120 s (with
    preview_time at its 300 s ceiling the reservation lapsed mid-preview).
 2. Leads due now as ONE interval: `startExecutionDate: { $not: { $gt: now } }`
    instead of `$or: [{ $lte: now }, { null }]` in the preview reservation and
    the engine's claimLeads, so the ordered index campaign_numbers
    (campaignId, company_uuid, requestStatus, isDnc, startExecutionDate,
    createdAt, _id) hands rows back in sort order. Created on all 22 live
    tenant DBs on 10 Sep 2026 (background) with the mongoose name.
 3. The eligible-lead count stops at the batch size + 1 (only "a handful or
    more" is asked of it) instead of reading every due lead per poll.
 4. One atomic find-and-claim per lead (findOneAndUpdate with the queue sort),
    checks after the claim: 100 agents joining a 5,000-lead campaign at once
    went from p95 27 s / 13 req/s to p95 2.2 s / 85 req/s, 0 errors.
 5. dialerSetting.contact_retry refused on a campaign (company-only), 422.

Source of truth: campaign-api branch feat/workday-stageB (worktree
/root/mcm-wt/campaign-api-stageB), commits a57baf6, c83c2dc, 625a3ae.
The live bundle is webpack eval("...") strings: every anchor is the ESCAPED
module text as it sits in dist/src/index.js (JSON escaping, round-trip
checked against the live bundle md5 128f63ef of 10 Sep 08:15, which carries
the skill-routing `skillGate` inside candidateMatch - the new loop reuses
candidateMatch, so the skill gate is kept).

Usage:  cd /var/www/prod/campaign-api && python3 patch_stageB_timers.py [--check] [BUNDLE]
        (BUNDLE defaults to dist/src/index.js). Idempotent. pm2 restart after.
GENERATED by the Stage B session's generator from the decoded live module;
do not hand-edit the anchors.
"""
import sys
from pathlib import Path

ARGS = [a for a in sys.argv[1:] if not a.startswith("--")]
BUNDLE = Path(ARGS[0]) if ARGS else Path("dist/src/index.js")
CHECK = "--check" in sys.argv

# (name, old, new) - escaped exactly as the bundle holds them; each old must occur once.
EDITS = [
'''
body = ""
for name, old, new in edits:
    body += f"    ({name!r},\n     {esc(old)!r},\n     {esc(new)!r}),\n"
footer = ''']

MARKER = "static reservationWindowSeconds(dialerSetting)"


def main():
    src = BUNDLE.read_text(encoding="utf-8")
    if MARKER in src and all(new in src for _, _, new in EDITS):
        print(f"{BUNDLE}: already applied")
        return
    for name, old, _ in EDITS:
        found = src.count(old)
        if found != 1:
            raise SystemExit(f"{BUNDLE}: anchor for '{name}' matched {found} times, expected 1")
    if CHECK:
        print(f"{BUNDLE}: would apply {len(EDITS)} edits")
        return
    out = src
    for _, old, new in EDITS:
        out = out.replace(old, new)
    BUNDLE.write_text(out, encoding="utf-8")
    print(f"{BUNDLE}: applied {len(EDITS)} edits (+{len(out) - len(src)} bytes)")


main()
'''
OUT.write_text(header + body + footer, encoding="utf-8")
print("wrote", OUT, "edits", len(edits))
