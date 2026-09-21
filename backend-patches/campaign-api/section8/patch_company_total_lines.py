#!/usr/bin/env python3
"""D20 - all of a company's campaigns together are held to one total.

Dist patch for the live campaign-api bundle. The per-campaign ceiling (D10)
stops one campaign running away; it does nothing about five campaigns each
inside their own ceiling together taking every line the company has, which is
how outbound starves the same company's inbound queue. Campaign traffic is
deliberately outside the switch's licence limit, so this is enforced here, in
the engine, by NOT PLACING THE NEXT CALL - never by ending one.

Setting: company_queue_settings.campaign_total_lines (1-500). Absent / 0 = OFF,
so nothing changes for any company until it chooses a number. (A percentage of
licences was the first design; the engine cannot read the licence count - no
MySQL, and the Company collection is empty on 181 - so it is an absolute.)

Each tick, per campaign: remaining = total - lines held by the company's OTHER
running campaigns. remaining <= 0 -> this campaign opens nothing this tick and
says why on its board; otherwise its ceiling is cut to `remaining`. Fails OPEN.

    python3 patch_company_total_lines.py --check <bundle>
    python3 patch_company_total_lines.py --apply <bundle>
"""
import io, sys, time

MARK = "MCM_COMPANY_TOTAL_LINES"

SETTINGS_ANCHOR = '''        const settings = (0, pacing_1.settingsFromDialerSetting)(campaign.dialerSetting, (0, jurisdictions_1.jurisdictionFor)(campaign?.country).abandon.capPercent);
'''
SETTINGS_INSERT = '''        /* MCM_COMPANY_TOTAL_LINES: every campaign of this company shares one total.
           Enforced by not placing the next call; a connected call is never touched. */
        const companyTotal = await DialerEngine.companyTotalLines(campaign);
        if (companyTotal > 0) {
            const heldByOthers = DialerEngine.linesHeldByCompany(campaign?.company_uuid, state);
            const remaining = companyTotal - heldByOthers;
            if (remaining <= state.linesInUse()) {
                settings.perTickCap = 0;
                if (!state.companyTotalReached) {
                    state.record("engine", `Holding: the company's campaigns already hold ${heldByOthers + state.linesInUse()} of its ${companyTotal} campaign lines`);
                    console.log(`[dialer] campaign ${state.campaignId} held at the company total: ${heldByOthers + state.linesInUse()}/${companyTotal} lines across its campaigns`);
                }
                state.companyTotalReached = true;
            }
            else {
                settings.maxLines = settings.maxLines > 0 ? Math.min(settings.maxLines, remaining) : remaining;
                if (state.companyTotalReached)
                    state.record("engine", `Back under the company total of ${companyTotal} campaign lines; dialling again`);
                state.companyTotalReached = false;
            }
        }
'''
METHOD_ANCHOR = '''    static async runCampaign(state) {
'''
METHOD_INSERT = '''    /* MCM_COMPANY_TOTAL_LINES: company -> { value, until }. */
    static companyTotalCache = new Map();
    /** The company's total across all campaigns, or 0 when off / unknown. Never throws. */
    static async companyTotalLines(campaign) {
        try {
            const key = String(campaign?.company_uuid || "");
            if (!key)
                return 0;
            const hit = DialerEngine.companyTotalCache.get(key);
            if (hit && hit.until > Date.now())
                return hit.value;
            const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
            const row = await mainDB.collection("company_queue_settings").findOne({ company_uuid: key }, { projection: { campaign_total_lines: 1 } });
            const value = Math.max(0, Math.min(500, Math.floor(Number(row?.campaign_total_lines) || 0)));
            DialerEngine.companyTotalCache.set(key, { value, until: Date.now() + 60000 });
            return value;
        }
        catch (error) {
            console.log(`[dialer] company total lines unreadable, not applied: ${error?.message || error}`);
            return 0;
        }
    }
    /** Lines held right now by the company's OTHER campaigns. */
    static linesHeldByCompany(companyUuid, except) {
        let held = 0;
        try {
            for (const other of this.states.values()) {
                if (other === except)
                    continue;
                if (String(other?.campaign?.company_uuid || "") !== String(companyUuid || ""))
                    continue;
                held += Math.max(0, Number(other.linesInUse()) || 0);
            }
        }
        catch (_) { /* an uncountable neighbour counts as none: fail open */ }
        return held;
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
    for name, a in (("settings", esc(SETTINGS_ANCHOR)), ("method", esc(METHOD_ANCHOR))):
        n = s.count(a)
        if n != 1:
            print(f"{name} anchor found {n} times, expected 1; not touching the file"); return 2
    out = s.replace(esc(SETTINGS_ANCHOR), esc(SETTINGS_ANCHOR) + esc(SETTINGS_INSERT)).replace(esc(METHOD_ANCHOR), esc(METHOD_INSERT) + esc(METHOD_ANCHOR))
    if mode == "--check":
        print("check ok: both anchors found once; nothing written"); return 0
    bak = f"{path}.bak-company-total-lines-{time.strftime('%Y%m%d-%H%M%S')}"
    io.open(bak, "w", encoding="utf-8").write(s)
    io.open(path, "w", encoding="utf-8").write(out)
    print(f"applied; backup: {bak}"); return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
