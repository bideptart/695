"use strict";
/* The super admin's fax (Telnyx) settings for an organisation.
 *
 *   POST /api/admin/organisation/add-telnyx-details   save what was sent, keep the rest
 *   POST /api/admin/organisation/telnyx-status        what is set, what is missing, the webhook URLs
 *   POST /api/admin/organisation/telnyx-check         ask Telnyx: does the key work, does the
 *                                                     Fax Application exist, where does it send events
 *
 * All three are behind AdminMiddleware (in front of the validator, so a caller
 * with no session learns nothing). No answer carries a secret: the API key is
 * "set" with its last four characters, never more. The check only READS from
 * Telnyx (GET /v2/fax_applications/{id}).
 *
 * The decisions are in helpers/orgTelnyx.js. Installed by
 * server/services-104/apply-org-telnyx.sh. Marker: MCM_ORG_TELNYX_V1.
 */
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.OrgTelnyxController = void 0;
const Organisation_1 = __importDefault(require("../../models/Admin/Organisation"));
const CommonHelper_1 = __importDefault(require("../../helpers/CommonHelper"));
const orgTelnyx = require("../../helpers/orgTelnyx");

const TELNYX_API = () => String(process.env.TELNYX_API_URL || "https://api.telnyx.com/v2").replace(/\/+$/, "");
const CHECK_TIMEOUT_MS = 8000;

const ok = (res, message, result) => res.status(200).json({ success: true, data: { message, result } });
const refuse = (res, message, data, status = 422) => res.status(status).json(Object.assign({ success: false, message }, data ? { data } : {}));

const who = (req) => {
    const auth = (req && req.auth) || {};
    return String(auth.email || auth.uuid || "unknown admin");
};

const findOrganisation = (uuid) => Organisation_1.default.findOne({
    where: { uuid: String(uuid || "").trim() },
    attributes: ["uuid", "api_url", "telnyx_details"],
});

const decryptQuietly = async (value) => {
    const encrypted = String(value || "").trim();
    if (!encrypted)
        return "";
    try {
        return String((await CommonHelper_1.default.decrypt(encrypted)) || "").trim();
    }
    catch (error) {
        return "";
    }
};

const statusFor = async (organisation) => orgTelnyx.statusOf({
    details: organisation.telnyx_details,
    apiKeyPlain: await decryptQuietly(organisation.telnyx_details && organisation.telnyx_details.telnyx_api_key),
    env: process.env,
    apiUrl: organisation.api_url,
});

/* The webhook check keeps the keys it read for a minute; a new key should
   count from the moment it is saved. */
const forgetWebhookKeys = () => {
    try {
        const auth = require("../../middlewares/TelnyxWebhookAuth");
        if (auth && typeof auth.forgetCachedKeys === "function")
            auth.forgetCachedKeys();
    }
    catch (error) {
        /* the check reads again within a minute anyway */
    }
};

class OrgTelnyxController {
    constructor() {
        this.save = this.save.bind(this);
        this.status = this.status.bind(this);
        this.check = this.check.bind(this);
    }

    async save(req, res) {
        try {
            const { uuid, telnyx_details } = req.body || {};
            const organisation = await findOrganisation(uuid);
            if (!organisation)
                return refuse(res, "Website settings not found.");
            const plan = orgTelnyx.mergeSave(organisation.telnyx_details, telnyx_details);
            const fields = Object.keys(plan.problems);
            if (fields.length) {
                return refuse(res, plan.problems[fields[0]], { problems: plan.problems });
            }
            const next = Object.assign({}, plan.next);
            if (plan.apiKeyPlain)
                next.telnyx_api_key = await CommonHelper_1.default.encrypt(plan.apiKeyPlain);
            if (plan.changed.length) {
                await organisation.update({ telnyx_details: next });
                if (plan.changed.includes("telnyx_public_key"))
                    forgetWebhookKeys();
            }
            console.log(`[org-telnyx] ${who(req)} saved organisation ${organisation.uuid}: ${plan.changed.length ? plan.changed.join(", ") : "nothing changed"}`);
            organisation.telnyx_details = next;
            return ok(res, plan.changed.length ? "Fax settings saved." : "Nothing changed.", Object.assign({ changed: plan.changed }, await statusFor(organisation)));
        }
        catch (error) {
            console.error("[org-telnyx] save failed:", error && error.message);
            return refuse(res, "The fax settings could not be saved. Nothing was changed.");
        }
    }

    async status(req, res) {
        try {
            const organisation = await findOrganisation((req.body || {}).uuid);
            if (!organisation)
                return refuse(res, "Website settings not found.");
            return ok(res, "Fax settings", await statusFor(organisation));
        }
        catch (error) {
            console.error("[org-telnyx] status failed:", error && error.message);
            return refuse(res, "The fax settings could not be read.");
        }
    }

    async check(req, res) {
        try {
            const organisation = await findOrganisation((req.body || {}).uuid);
            if (!organisation)
                return refuse(res, "Website settings not found.");
            const details = organisation.telnyx_details || {};
            const apiKey = await decryptQuietly(details.telnyx_api_key);
            const appId = String(details.telnyx_fax_connection_id || "").trim();
            const expected = orgTelnyx.webhookUrls(organisation.api_url);
            if (!apiKey || !appId) {
                return ok(res, "Fax settings checked", {
                    reached: false, key_ok: null, app_found: null,
                    problem: !apiKey ? "There is no readable API key to check with. Save the key first." : "There is no Fax Application ID to check. Save it first.",
                    expected,
                });
            }
            let status = 0;
            let body = null;
            let reachError = "";
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS);
            try {
                const answer = await fetch(`${TELNYX_API()}/fax_applications/${encodeURIComponent(appId)}`, {
                    method: "GET",
                    headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
                    signal: controller.signal,
                });
                status = answer.status;
                body = await answer.json().catch(() => null);
            }
            catch (error) {
                reachError = error && error.name === "AbortError" ? "no answer within 8 seconds" : String((error && error.message) || error);
            }
            finally {
                clearTimeout(timer);
            }
            const result = orgTelnyx.readCheck({ status, body, expected, reachError });
            console.log(`[org-telnyx] ${who(req)} checked organisation ${organisation.uuid} at Telnyx: ${status || "unreached"}${result.problem ? " - " + result.problem : " - all good"}`);
            return ok(res, "Fax settings checked", Object.assign({ expected, checked_at: new Date().toISOString() }, result));
        }
        catch (error) {
            console.error("[org-telnyx] check failed:", error && error.message);
            return refuse(res, "The check could not be run.");
        }
    }
}
exports.OrgTelnyxController = OrgTelnyxController;
exports.default = OrgTelnyxController;
