#!/usr/bin/env python3
"""D10 - every campaign is held to a company line ceiling.

Dist patch for the live campaign-api bundle. Today `max_lines` of 0 means
unlimited, and every campaign was created with 0. This clamps the campaign's
ceiling, at READ time on every tick, to the company's:

    ceiling = company_queue_settings.campaign_max_lines        if set and > 0
            = DIALER_DEFAULT_COMPANY_LINES, else 50             otherwise
              (50 = 10x the highest campaign concurrency ever recorded on this
               platform, and about 2x its highest all-call concurrency)

The first draft fell back to licences x 3. The audit showed that can never fire:
the Company collection is empty in every Mongo database on 181 and campaign-api
has no MySQL connection, so the licence count is not readable from the engine.

The default then went 50 -> 200 on a review's claim that a tenant had reached 48
concurrent campaign legs. A second review could not reproduce that under any
method: sweeping ALL 2,024 campaign calls ever logged, across all 22 tenants
that have ever run one, the highest concurrency the platform has EVER reached is
5. The named tenant peaks at 5 campaign legs and 7 of any kind. 48 does not
appear, so the argument that killed 50 was unsound and 50 is restored. At 200 a
single campaign could approach the 219 of the one synthetic load test on record,
against a file-descriptor soft limit of 1024 and a carrier ceiling nobody can
read - that is an alibi, not a backstop.

A campaign stored on 0 gets the company ceiling; one stored above it is cut to
it; lowering the company figure reaches campaigns already running within a
minute. Fails OPEN: a ceiling that cannot be calculated must never become zero.

    python3 patch_company_line_ceiling.py --check /var/www/prod/campaign-api/dist/src/index.js
    python3 patch_company_line_ceiling.py --apply /var/www/prod/campaign-api/dist/src/index.js
"""
import io, sys, time

MARK = "MCM_COMPANY_LINE_CEILING"

SETTINGS_ANCHOR = '''        const settings = (0, pacing_1.settingsFromDialerSetting)(campaign.dialerSetting, (0, jurisdictions_1.jurisdictionFor)(campaign?.country).abandon.capPercent);
'''
SETTINGS_INSERT = '''        /* MCM_COMPANY_LINE_CEILING: the campaign's own ceiling never exceeds the
           company's, and a campaign saved with 0 (once "unlimited") takes the
           company's. Read fresh at most once a minute; unreadable = no clamp. */
        const companyCeiling = await DialerEngine.companyLineCeiling(campaign);
        if (companyCeiling > 0) {
            settings.maxLines = settings.maxLines > 0 ? Math.min(settings.maxLines, companyCeiling) : companyCeiling;
        }
        /* The ceiling actually in force, for the board: "3 of 40 lines". */
        state.effectiveMaxLines = settings.maxLines;
'''
SNAPSHOT_ANCHOR = '''                linesInUse: this.linesInUse(),
'''
SNAPSHOT_INSERT = '''                /* MCM_COMPANY_LINE_CEILING: 0 = no ceiling known yet. */
                maxLines: Math.max(0, Math.floor(Number(this.effectiveMaxLines) || 0)),
'''
METHOD_ANCHOR = '''    static async runCampaign(state) {
'''
METHOD_INSERT = '''    /* MCM_COMPANY_LINE_CEILING: company key -> { value, until }. */
    static companyCeilingCache = new Map();
    /** The most lines this company's campaigns may hold, or 0 when unknown. */
    static async companyLineCeiling(campaign) {
        try {
            const key = String(campaign?.company_uuid || campaign?.domain || "");
            if (!key)
                return 0;
            const hit = DialerEngine.companyCeilingCache.get(key);
            if (hit && hit.until > Date.now())
                return hit.value;
            const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
            let override = 0;
            try {
                const row = await mainDB.collection("company_queue_settings").findOne({ company_uuid: String(campaign?.company_uuid || "") }, { projection: { campaign_max_lines: 1 } });
                override = Math.floor(Number(row?.campaign_max_lines) || 0);
            }
            catch (_) { /* an unreadable override is simply no override */ }
            /* The licence count is NOT readable from here: the Company collection
               is empty in every Mongo database on 181 and this service has no
               MySQL connection (audit, 21 Sep). So: the company's own figure when
               one is set, otherwise the platform default. "Unlimited" is gone. */
            const platformDefault = Math.max(1, Math.min(500, Math.floor(Number(process.env.DIALER_DEFAULT_COMPANY_LINES) || 50)));
            const value = override > 0 ? Math.min(500, override) : platformDefault;
            DialerEngine.companyCeilingCache.set(key, { value, until: Date.now() + 60000 });
            return value;
        }
        catch (error) {
            console.log(`[dialer] company line ceiling unreadable, campaign ceiling only: ${error?.message || error}`);
            return 0;
        }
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
    for name, a in (("settings", esc(SETTINGS_ANCHOR)), ("method", esc(METHOD_ANCHOR)), ("snapshot", esc(SNAPSHOT_ANCHOR))):
        n = s.count(a)
        if n != 1:
            print(f"{name} anchor found {n} times, expected 1; not touching the file"); return 2
    out = s.replace(esc(SETTINGS_ANCHOR), esc(SETTINGS_ANCHOR) + esc(SETTINGS_INSERT)).replace(esc(METHOD_ANCHOR), esc(METHOD_INSERT) + esc(METHOD_ANCHOR)).replace(esc(SNAPSHOT_ANCHOR), esc(SNAPSHOT_ANCHOR) + esc(SNAPSHOT_INSERT))
    if mode == "--check":
        print("check ok: all three anchors found once; nothing written"); return 0
    bak = f"{path}.bak-company-line-ceiling-{time.strftime('%Y%m%d-%H%M%S')}"
    io.open(bak, "w", encoding="utf-8").write(s)
    io.open(path, "w", encoding="utf-8").write(out)
    print(f"applied; backup: {bak}"); return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
