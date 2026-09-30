"use strict";
/* Kick a person's phone off the switch the moment they are suspended or removed.
 *
 * The directory service refuses a REGISTER from anyone who is not ACTIVE, but
 * a registration that already exists lasts until the phone's next REGISTER,
 * which can be an hour away. Until then the phone still rings and still
 * places calls. esl-manager (the switch's event manager, port 5555 on the
 * same box as this API) holds the ESL connection, so this asks it to run
 *
 *     sofia profile internal flush_inbound_reg <ext>@<domain>
 *
 * for every SIP user of that extension (the desk phone `1000` and the browser
 * phone `1000_web`). See esl-manager's RegistrationController.
 *
 * BEST EFFORT. This must never block or fail a suspend or a removal: one
 * request, 3 s hard cap, the outcome logged, never thrown. If esl-manager is
 * not there (or is an old build without the route) the person is still
 * suspended; their phone lapses at its next REGISTER exactly as before.
 */
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.KICK_TIMEOUT_MS = void 0;
exports.eslManagerUrl = eslManagerUrl;
exports.domainFromDbName = domainFromDbName;
exports.kickRequest = kickRequest;
exports.outcomeFromReply = outcomeFromReply;
const axios_1 = __importDefault(require("axios"));
exports.KICK_TIMEOUT_MS = 3000;
/** Where esl-manager answers. It listens on 5555 on the box that runs it. */
function eslManagerUrl(env = process.env) {
    return String(env.ESL_MANAGER_URL || "http://127.0.0.1:5555").replace(/\/+$/, "");
}
/**
 * The SIP domain for a company, the same way AuthMiddleware derives it:
 * `db_name` minus the `mcm_` prefix, plus DOMAIN_SUFFIX, `@` -> `.`.
 * Pure; empty when db_name is empty.
 */
function domainFromDbName(db_name, suffix = process.env.DOMAIN_SUFFIX) {
    const base = String(db_name !== null && db_name !== void 0 ? db_name : "").trim();
    if (!base)
        return "";
    return base.replace("mcm_", "").concat(String(suffix !== null && suffix !== void 0 ? suffix : "")).replace("@", ".");
}
/** The request body esl-manager expects; null when there is nothing to flush. */
function kickRequest(extension, domain) {
    const ext = String(extension !== null && extension !== void 0 ? extension : "").trim();
    const dom = String(domain !== null && domain !== void 0 ? domain : "").trim().toLowerCase();
    if (!ext || !dom)
        return null;
    if (!/^[A-Za-z0-9._+-]+$/.test(ext) || !/^[A-Za-z0-9._-]+$/.test(dom))
        return null;
    return { extension: ext, domain: dom };
}
/** Turn esl-manager's answer into a KickOutcome. Pure. */
function outcomeFromReply(extension, domain, status, body) {
    const flushed = Array.isArray(body === null || body === void 0 ? void 0 : body.flushed) ? body.flushed.map(String) : [];
    const found = Array.isArray(body === null || body === void 0 ? void 0 : body.found) ? body.found.length : 0;
    if (status === 404) {
        return { ok: false, extension, domain, flushed, found, reason: "esl-manager has no /registrations/flush route (old build) - redeploy it" };
    }
    if (status === 401) {
        return { ok: false, extension, domain, flushed, found, reason: "esl-manager refused the token (ESL_MANAGER_API_TOKEN differs)" };
    }
    if (status < 200 || status >= 300) {
        return { ok: false, extension, domain, flushed, found, reason: `esl-manager answered HTTP ${status}` };
    }
    if ((body === null || body === void 0 ? void 0 : body.ok) === true)
        return { ok: true, extension, domain, flushed, found };
    const failed = Array.isArray(body === null || body === void 0 ? void 0 : body.failed) ? body.failed.map((f) => `${f === null || f === void 0 ? void 0 : f.user}: ${f === null || f === void 0 ? void 0 : f.reply}`).join("; ") : "";
    return { ok: false, extension, domain, flushed, found, reason: (body === null || body === void 0 ? void 0 : body.error) || failed || "switch did not confirm the flush" };
}
class RegistrationKickService {
    /**
     * Flush every registration of `extension@domain`. Never throws; the
     * outcome is logged with `context` (who/why) and returned.
     */
    static kickRegistration(extension_1, domain_1) {
        return __awaiter(this, arguments, void 0, function* (extension, domain, context = "") {
            const request = kickRequest(extension, domain);
            if (!request) {
                const outcome = { ok: false, extension: String(extension !== null && extension !== void 0 ? extension : ""), domain: String(domain !== null && domain !== void 0 ? domain : ""), flushed: [], found: 0, reason: "no extension or domain to flush" };
                console.log(`RegistrationKickService: skipped ${context} - ${outcome.reason}`);
                return outcome;
            }
            let outcome;
            try {
                const headers = { "Content-Type": "application/json" };
                const token = String(process.env.ESL_MANAGER_API_TOKEN || "").trim();
                if (token)
                    headers.Authorization = `Bearer ${token}`;
                const response = yield axios_1.default.post(`${eslManagerUrl()}/registrations/flush`, request, {
                    timeout: exports.KICK_TIMEOUT_MS,
                    headers,
                    validateStatus: () => true,
                });
                outcome = outcomeFromReply(request.extension, request.domain, response.status, response.data);
            }
            catch (error) {
                const code = (error === null || error === void 0 ? void 0 : error.code) ? ` (${error.code})` : "";
                outcome = {
                    ok: false,
                    extension: request.extension,
                    domain: request.domain,
                    flushed: [],
                    found: 0,
                    reason: `esl-manager unreachable${code}: ${(error === null || error === void 0 ? void 0 : error.message) || error}`,
                };
            }
            const tag = outcome.ok ? "flushed" : "NOT flushed";
            console.log(`RegistrationKickService: ${tag} ${request.extension}@${request.domain} ${context} - found ${outcome.found}, flushed [${outcome.flushed.join(",")}]${outcome.reason ? `, reason: ${outcome.reason}` : ""}`);
            return outcome;
        });
    }
}
exports.default = RegistrationKickService;
