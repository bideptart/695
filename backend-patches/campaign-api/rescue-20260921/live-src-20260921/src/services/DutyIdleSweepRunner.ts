{
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.DutyIdleSweepRunner = void 0;
/**
 * Runs decideIdleSignOut against the live duty rows and, when it says to,
 * calls QueueRepository.signOutIdleAgent - the same write a person signing
 * themselves out would trigger, just with source "system" on the history
 * row, so nothing downstream needs new handling for an automatic sign-out.
 */
const DatabaseManager_1 = __importDefault(__webpack_require__(/*! @/config/DatabaseManager */ "./src/config/DatabaseManager.ts"));
const QueueRepository_1 = __webpack_require__(/*! @/repositories/QueueRepository */ "./src/repositories/QueueRepository.ts");
const dutyIdleSweep_1 = __webpack_require__(/*! ./dutyIdleSweep */ "./src/services/dutyIdleSweep.ts");
const SWEEP_INTERVAL_MS = 2 * 60 * 1000;
const SETTLE_DELAY_MS = 15000;
class DutyIdleSweepRunner {
    static started = false;
    static timer = null;
    static async start() {
        if (this.started)
            return;
        this.started = true;
        console.log("[duty-idle] sweep started: checking every 2 min for companies with idle sign-out on");
        this.timer = setInterval(() => void this.sweepOnce(), SWEEP_INTERVAL_MS);
        setTimeout(() => void this.sweepOnce(), SETTLE_DELAY_MS);
    }
    static stop() {
        if (this.timer)
            clearInterval(this.timer);
        this.timer = null;
        this.started = false;
    }
    static async sweepOnce() {
        let checked = 0;
        let signedOut = 0;
        try {
            const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
            const SettingsModel = mainDB?.models?.company_duty_settings;
            if (!SettingsModel)
                return { checked, signedOut };
            const activeSettings = (await SettingsModel.find({ idle_signout_minutes: { $gt: 0 } }).lean());
            if (!activeSettings.length)
                return { checked, signedOut };
            const now = Date.now();
            for (const setting of activeSettings) {
                const companyId = String(setting?.company_uuid ?? "").trim();
                const minutes = Number(setting?.idle_signout_minutes) || 0;
                if (!companyId || minutes <= 0)
                    continue;
                try {
                    const candidates = await QueueRepository_1.QueueRepository.companyDutyIdleCandidates(companyId);
                    checked += candidates.length;
                    const decisions = (0, dutyIdleSweep_1.decideIdleSignOuts)(candidates, minutes, now);
                    for (const decision of decisions) {
                        if (!decision.signOut)
                            continue;
                        const ok = await QueueRepository_1.QueueRepository.signOutIdleAgent(companyId, decision.userUuid, (0, dutyIdleSweep_1.idleSignoutReason)(decision.idleMinutes));
                        if (ok)
                            signedOut += 1;
                    }
                }
                catch (error) {
                    console.warn(`[duty-idle] company ${companyId} sweep failed:`, error?.message || error);
                }
            }
        }
        catch (error) {
            console.warn("[duty-idle] sweep failed:", error?.message || error);
        }
        if (signedOut > 0)
            console.log(`[duty-idle] checked ${checked}, signed out ${signedOut}`);
        return { checked, signedOut };
    }
}
exports.DutyIdleSweepRunner = DutyIdleSweepRunner;


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/services/DutyIdleSweepRunner.ts?
}