#!/usr/bin/env python3
"""Phase two - the company's campaign limits are STORED when the settings screen saves them.

Dist patch for the live campaign-api bundle. The gateway already mirrors the
`queue` company-settings section to POST queue/company-settings, and the Joi
rule already lets unknown keys through - but saveCompanyQueueSettings persisted
exactly one key (disconnect_grace_seconds) and the mongoose schema declared
only that one, so anything else was silently dropped. D10 (line ceiling) and
D18 (cross-campaign attempt cap) both READ from this row, so until this lands
the only way to set them is by hand in the database.

Three keys, each written only when the request names it, each clamped:
    campaign_max_lines             1-500, null = platform default
    campaign_total_lines           1-500, null = off (all campaigns together)
    cross_campaign_attempt_cap     1-50,  null/0 = off
    cross_campaign_attempt_window  day | week | month

    python3 patch_company_campaign_limits.py --check <bundle>
    python3 patch_company_campaign_limits.py --apply <bundle>
"""
import io, sys, time

MARK = "MCM_COMPANY_CAMPAIGN_LIMITS"

SCHEMA_ANCHOR = '''    disconnect_grace_seconds: { type: Number, default: null },
    updated_by: { type: String, default: "" },
'''
SCHEMA_REPLACEMENT = '''    disconnect_grace_seconds: { type: Number, default: null },
    /* MCM_COMPANY_CAMPAIGN_LIMITS: read by the dialler's line ceiling and
       cross-campaign attempt cap. null = not set. */
    campaign_max_lines: { type: Number, default: null },
    cross_campaign_attempt_cap: { type: Number, default: null },
    cross_campaign_attempt_window: { type: String, default: null },
    campaign_total_lines: { type: Number, default: null },
    updated_by: { type: String, default: "" },
'''
SAVE_ANCHOR = '''        if (Object.prototype.hasOwnProperty.call(settings, "disconnect_grace_seconds")) {
            set.disconnect_grace_seconds = (0, QueueDutyPlan_1.companyGraceSeconds)(settings.disconnect_grace_seconds);
        }
'''
SAVE_INSERT = '''        /* MCM_COMPANY_CAMPAIGN_LIMITS: each key only when the request names it,
           so a save from the lost-connection card never blanks the limits. */
        const wholeOrNull = (raw, min, max) => {
            const n = Number(raw);
            if (raw === null || raw === undefined || raw === "" || !Number.isFinite(n) || n <= 0)
                return null;
            return Math.max(min, Math.min(max, Math.round(n)));
        };
        if (Object.prototype.hasOwnProperty.call(settings, "campaign_max_lines")) {
            set.campaign_max_lines = wholeOrNull(settings.campaign_max_lines, 1, 500);
        }
        if (Object.prototype.hasOwnProperty.call(settings, "campaign_total_lines")) {
            set.campaign_total_lines = wholeOrNull(settings.campaign_total_lines, 1, 500);
        }
        if (Object.prototype.hasOwnProperty.call(settings, "cross_campaign_attempt_cap")) {
            set.cross_campaign_attempt_cap = wholeOrNull(settings.cross_campaign_attempt_cap, 1, 50);
        }
        if (Object.prototype.hasOwnProperty.call(settings, "cross_campaign_attempt_window")) {
            const w = String(settings.cross_campaign_attempt_window || "").toLowerCase();
            set.cross_campaign_attempt_window = w === "week" || w === "month" ? w : "day";
        }
'''


def esc(text):
    return text.replace("\\", "\\\\").replace('"', '\\"').replace("\n", "\\n")


def main(argv):
    if len(argv) != 3 or argv[1] not in ("--check", "--apply"):
        print(__doc__); return 2
    mode, path = argv[1], argv[2]
    s = io.open(path, encoding="utf-8").read()
    if MARK in s:
        print("already applied"); return 0
    for name, a in (("schema", esc(SCHEMA_ANCHOR)), ("save", esc(SAVE_ANCHOR))):
        n = s.count(a)
        if n != 1:
            print(f"{name} anchor found {n} times, expected 1; not touching the file"); return 2
    out = s.replace(esc(SCHEMA_ANCHOR), esc(SCHEMA_REPLACEMENT)).replace(esc(SAVE_ANCHOR), esc(SAVE_ANCHOR) + esc(SAVE_INSERT))
    if mode == "--check":
        print("check ok: both anchors found once; nothing written"); return 0
    bak = f"{path}.bak-company-campaign-limits-{time.strftime('%Y%m%d-%H%M%S')}"
    io.open(bak, "w", encoding="utf-8").write(s)
    io.open(path, "w", encoding="utf-8").write(out)
    print(f"applied; backup: {bak}"); return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
