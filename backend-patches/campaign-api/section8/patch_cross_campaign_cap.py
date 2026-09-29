#!/usr/bin/env python3
"""D18 - a cap on calls to a PERSON, not to a row.

Dist patch for the live campaign-api bundle. Attempt counters live on the
per-campaign copy of a lead, so "three attempts" meant three per campaign and
one person on four lists could be called twelve times. This adds a company-wide
ledger keyed on the phone number, checked beside the do-not-call and consent
gates on every claim, and counted when a claim succeeds.

Settings, read from company_queue_settings (the mirror the gateway already
writes), cached a minute:
    cross_campaign_attempt_cap     0 / absent = OFF (nothing changes for anyone)
    cross_campaign_attempt_window  "day" (default) | "week" | "month"
The window is computed in the CONTACT'S timezone (area code), not the server's.
Ledger: main DB collection contact_attempts, unique on
(company_uuid, phone, window_key). Fails OPEN: any error means no block.

    python3 patch_cross_campaign_cap.py --check <bundle>
    python3 patch_cross_campaign_cap.py --apply <bundle>
"""
import io, sys, time

MARK = "MCM_CROSS_CAMPAIGN_CAP"

GATE_ANCHOR = '''            // Per-lead skill guard (skillIsCovered, one line by design): the lead
            // is dialable only while a free, on-duty member holds its skill.
            if (!this.skillIsCovered(candidate, state))
                continue;
'''
GATE_INSERT = '''            /* MCM_CROSS_CAMPAIGN_CAP: a person over the company's cap is skipped,
               whichever list they came in on. Not an attempt; named on the board. */
            const capBlock = await DialerEngine.crossCampaignCapBlocks(campaign, candidate);
            if (capBlock) {
                await campaignNumberModel.updateOne({ _id: candidate._id, requestStatus: candidate.requestStatus }, { $set: { startExecutionDate: capBlock.until, dialerHeldReason: capBlock.reason } });
                if (state) {
                    state.counters.skipped += 1;
                    state.record("skip", `${clean(candidate?.contactName) || candidate?.contactNumber} held: ${capBlock.reason}`, { contactName: clean(candidate?.contactName), phone: candidate?.contactNumber, outcome: "ATTEMPT_CAP", detail: capBlock.reason });
                }
                continue;
            }
'''
COUNT_ANCHOR = '''            if (result?.modifiedCount === 1) {
                claimed.push(candidate);
'''
COUNT_INSERT = '''                await DialerEngine.recordCrossCampaignAttempt(campaign, candidate);
'''
METHOD_ANCHOR = '''    static async runCampaign(state) {
'''
METHOD_INSERT = '''    /* MCM_CROSS_CAMPAIGN_CAP: company -> { cap, window, until }. */
    static crossCapCache = new Map();
    static crossCapIndexed = false;
    static async crossCampaignSettings(companyUuid) {
        const key = String(companyUuid || "");
        const hit = DialerEngine.crossCapCache.get(key);
        if (hit && hit.until > Date.now())
            return hit;
        let cap = 0, window = "day";
        try {
            const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
            const row = await mainDB.collection("company_queue_settings").findOne({ company_uuid: key }, { projection: { cross_campaign_attempt_cap: 1, cross_campaign_attempt_window: 1 } });
            cap = Math.max(0, Math.floor(Number(row?.cross_campaign_attempt_cap) || 0));
            const w = String(row?.cross_campaign_attempt_window || "day").toLowerCase();
            window = w === "week" || w === "month" ? w : "day";
        }
        catch (_) { cap = 0; }
        const value = { cap, window, until: Date.now() + 60000 };
        DialerEngine.crossCapCache.set(key, value);
        return value;
    }
    /** The ledger key for this phone right now, in the contact's own timezone. */
    static crossCampaignWindowKey(phone, window, now = new Date()) {
        const areaCodeTimezone_1 = __webpack_require__(/*! ./areaCodeTimezone */ "./src/services/dialer/areaCodeTimezone.ts");
        /* zoneForNumber returns { tz, split } or null - an OBJECT, not a name
           (audit 21 Sep: passing it to moment.tz threw on every US number, so
           the cap silently never applied). leadWindow reads .tz; so do we. */
        const found = areaCodeTimezone_1.zoneForNumber(phone);
        const zone = (found && typeof found === "object" ? found.tz : found) || "UTC";
        const m = moment_1.default.tz(now, zone);
        if (window === "month")
            return { key: m.format("YYYY-MM"), resets: m.clone().add(1, "month").startOf("month").toDate() };
        if (window === "week")
            return { key: m.format("GGGG-[W]WW"), resets: m.clone().add(1, "week").startOf("isoWeek").toDate() };
        return { key: m.format("YYYY-MM-DD"), resets: m.clone().add(1, "day").startOf("day").toDate() };
    }
    static crossCampaignPhone(phone) {
        const digits = String(phone ?? "").replace(/\\D/g, "");
        if (!digits)
            return "";
        /* One person, one key: a bare ten-digit North American number is the
           same person as its +1 form (audit: 2125551000 and +12125551000 were
           two ledger rows). Eleven digits starting 1 already carries it. */
        return digits.length === 10 ? "+1" + digits : "+" + digits;
    }
    /** { reason, until } when the person is over the cap; null otherwise. Never throws. */
    static async crossCampaignCapBlocks(campaign, candidate) {
        try {
            const settings = await DialerEngine.crossCampaignSettings(campaign?.company_uuid);
            if (!(settings.cap > 0))
                return null;
            const phone = DialerEngine.crossCampaignPhone(candidate?.contactNumber);
            if (!phone)
                return null;
            const { key, resets } = DialerEngine.crossCampaignWindowKey(phone, settings.window);
            const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
            const row = await mainDB.collection("contact_attempts").findOne({ company_uuid: String(campaign.company_uuid), phone, window_key: key }, { projection: { attempts: 1 } });
            const attempts = Number(row?.attempts) || 0;
            if (attempts < settings.cap)
                return null;
            return { reason: `already called ${attempts} time(s) this ${settings.window} across all campaigns (cap ${settings.cap})`, until: resets };
        }
        catch (error) {
            console.log(`[dialer] cross-campaign cap unreadable, not applied: ${error?.message || error}`);
            return null;
        }
    }
    /** One more attempt against this person, in the window that holds now. Never throws. */
    static async recordCrossCampaignAttempt(campaign, candidate) {
        try {
            const settings = await DialerEngine.crossCampaignSettings(campaign?.company_uuid);
            const phone = DialerEngine.crossCampaignPhone(candidate?.contactNumber);
            if (!phone)
                return;
            const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
            const coll = mainDB.collection("contact_attempts");
            if (!DialerEngine.crossCapIndexed) {
                DialerEngine.crossCapIndexed = true;
                coll.createIndex({ company_uuid: 1, phone: 1, window_key: 1 }, { unique: true }).catch(() => { });
                coll.createIndex({ expires_at: 1 }, { expireAfterSeconds: 0 }).catch(() => { });
            }
            /* One row, for the window the company chose, and it expires a week
               after its window closes (TTL index below) so the ledger cannot
               grow without bound. Changing the window setting starts a fresh
               count for the new period - said plainly rather than kept in
               three rows per attempt for ever. Counted on CLAIM, like the
               per-campaign counters beside it: a carrier-refused dial still
               spends an attempt there too, and the two must not disagree. */
            if (!(settings.cap > 0))
                return;
            const now = new Date();
            const { key, resets } = DialerEngine.crossCampaignWindowKey(phone, settings.window, now);
            await coll.updateOne({ company_uuid: String(campaign.company_uuid), phone, window_key: key }, { $inc: { attempts: 1 }, $set: { last_attempt_at: now, last_campaign_id: String(campaign._id) }, $setOnInsert: { window: settings.window, expires_at: new Date(resets.getTime() + 7 * 24 * 60 * 60 * 1000) } }, { upsert: true });
        }
        catch (error) {
            console.log(`[dialer] cross-campaign attempt not recorded: ${error?.message || error}`);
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
    for name, a in (("gate", esc(GATE_ANCHOR)), ("count", esc(COUNT_ANCHOR)), ("method", esc(METHOD_ANCHOR))):
        n = s.count(a)
        if n != 1:
            print(f"{name} anchor found {n} times, expected 1; not touching the file"); return 2
    out = (s.replace(esc(GATE_ANCHOR), esc(GATE_INSERT) + esc(GATE_ANCHOR))
            .replace(esc(COUNT_ANCHOR), esc(COUNT_ANCHOR) + esc(COUNT_INSERT))
            .replace(esc(METHOD_ANCHOR), esc(METHOD_INSERT) + esc(METHOD_ANCHOR)))
    if mode == "--check":
        print("check ok: all three anchors found once; nothing written"); return 0
    bak = f"{path}.bak-cross-campaign-cap-{time.strftime('%Y%m%d-%H%M%S')}"
    io.open(bak, "w", encoding="utf-8").write(s)
    io.open(path, "w", encoding="utf-8").write(out)
    print(f"applied; backup: {bak}"); return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
