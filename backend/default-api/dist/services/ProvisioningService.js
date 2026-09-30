"use strict";
/* Desk phone provisioning: answer a phone's request for its settings file.
 *
 * Reads the phone (sip_devices), its company (for the realm) and, best
 * effort, the company's handset admin password from the company settings.
 * Never throws for a missing phone or a bad login: it returns the same
 * "challenge" outcome for both, and the controller answers 401.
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
exports.RESYNC_MINUTES = void 0;
const SipDevice_1 = __importDefault(require("../models/SipDevice"));
const Company_1 = __importDefault(require("../models/Company"));
const User_1 = __importDefault(require("../models/User"));
const SipDeviceService_1 = __importDefault(require("./SipDeviceService"));
const CompanyPolicyService_1 = __importDefault(require("./CompanyPolicyService"));
const TenantApiService_1 = require("./TenantApiService");
const sipDeviceLogic_1 = require("../lib/sipDeviceLogic");
const provisioningTemplates_1 = require("../lib/provisioningTemplates");
exports.RESYNC_MINUTES = 60;
class ProvisioningService {
    /** The company's handset admin password, if the admin set one.
     *  Company settings live either as sections (company_settings table, read
     *  with "get") or, on older tenants, inside the Company Default template
     *  row (read through the folded "policy"). Try the section first. */
    static adminPasswordFor(db_name, company_uuid, actor_uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e;
            const pick = (raw) => {
                var _a;
                try {
                    const section = typeof raw === "string" ? JSON.parse(raw) : raw;
                    const pw = String((_a = section === null || section === void 0 ? void 0 : section.admin_password) !== null && _a !== void 0 ? _a : "").trim();
                    return pw || null;
                }
                catch (_b) {
                    return null;
                }
            };
            if (!db_name)
                return null;
            /* The tenant API insists on a user identity on every call. The phone's
               owner (or the phone itself) is the honest one to name. */
            const who = { db_name, role: "ADMIN", uuid: actor_uuid || "provisioning", company_uuid, extension: "", first_name: "Desk phone", last_name: "provisioning" };
            try {
                const response = yield TenantApiService_1.TenantApiService.callTenantApi(db_name, "user/company-settings/get", "POST", { section: "desk_phones" }, who);
                const row = (_b = (_a = response === null || response === void 0 ? void 0 : response.data) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.result;
                const pw = pick(row === null || row === void 0 ? void 0 : row.settings);
                if (pw)
                    return pw;
            }
            catch (error) {
                if (Number((_c = error === null || error === void 0 ? void 0 : error.status) !== null && _c !== void 0 ? _c : (_d = error === null || error === void 0 ? void 0 : error.response) === null || _d === void 0 ? void 0 : _d.status) !== 404) {
                    console.warn(`[provisioning] company settings get failed for ${db_name}: ${(error === null || error === void 0 ? void 0 : error.message) || error}`);
                }
            }
            try {
                const policy = yield CompanyPolicyService_1.default.readPolicy(who);
                return pick((_e = policy === null || policy === void 0 ? void 0 : policy.settings) === null || _e === void 0 ? void 0 : _e.desk_phones);
            }
            catch (_f) {
                return null;
            }
        });
    }
    static serve(path_1, authHeader_1) {
        return __awaiter(this, arguments, void 0, function* (path, authHeader, meta = {}) {
            var _a, _b, _c, _d, _e, _f, _g, _h;
            const file = (0, provisioningTemplates_1.parseProvisioningPath)(path);
            const url = (0, provisioningTemplates_1.provisioningUrl)();
            if (!url)
                return { status: 404 };
            if (file.kind === "ignore" || file.kind === "unknown")
                return { status: 404 };
            if (file.kind === "yealink-common") {
                return { status: 200, body: (0, provisioningTemplates_1.buildYealinkCommon)(url, exports.RESYNC_MINUTES), contentType: (0, provisioningTemplates_1.contentTypeFor)(file, "yealink") };
            }
            if (file.kind === "poly-common") {
                return { status: 200, body: (0, provisioningTemplates_1.buildPolyCommonMaster)(), contentType: (0, provisioningTemplates_1.contentTypeFor)(file, "poly") };
            }
            if (file.kind === "cisco-common") {
                return { status: 200, body: (0, provisioningTemplates_1.buildCiscoCommon)(url, exports.RESYNC_MINUTES), contentType: (0, provisioningTemplates_1.contentTypeFor)(file, "cisco") };
            }
            if (file.kind === "grandstream-common") {
                return { status: 200, body: (0, provisioningTemplates_1.buildGrandstreamCommon)(url, exports.RESYNC_MINUTES), contentType: (0, provisioningTemplates_1.contentTypeFor)(file, "grandstream") };
            }
            /* From here the file names a phone and carries its secrets. */
            const mac = (0, sipDeviceLogic_1.normaliseMac)(file.mac);
            if (!mac)
                return { status: 404 };
            yield SipDeviceService_1.default.ensureTable();
            const device = yield SipDevice_1.default.scope("withSecrets").findOne({ where: { mac_address: mac } });
            const auth = (0, provisioningTemplates_1.parseBasicAuth)(authHeader);
            if (!device || !(0, provisioningTemplates_1.basicAuthMatches)(auth, mac, device.prov_password))
                return { status: 401 };
            if (!device.sip_username)
                return { status: 401 }; // nothing to register as yet
            const company = yield Company_1.default.findOne({ where: { uuid: device.company_uuid }, attributes: ["uuid", "db_name"] });
            const realm = (0, sipDeviceLogic_1.realmFromDbName)(company === null || company === void 0 ? void 0 : company.db_name, process.env.DOMAIN_SUFFIX);
            if (!realm)
                return { status: 404 };
            let display = (_a = device.label) !== null && _a !== void 0 ? _a : "";
            if (device.user_uuid) {
                const u = yield User_1.default.unscoped().findOne({ where: { uuid: device.user_uuid }, attributes: ["first_name", "last_name"] });
                const full = `${(_b = u === null || u === void 0 ? void 0 : u.first_name) !== null && _b !== void 0 ? _b : ""} ${(_c = u === null || u === void 0 ? void 0 : u.last_name) !== null && _c !== void 0 ? _c : ""}`.trim();
                if (full)
                    display = full;
            }
            const { transport, port } = (0, provisioningTemplates_1.phoneTransportFor)(device.vendor, device.model);
            const ctx = {
                mac,
                vendor: device.vendor,
                model: device.model,
                username: device.sip_username,
                password: device.sip_password,
                display_name: display || device.sip_username,
                label: (_e = (_d = device.label) !== null && _d !== void 0 ? _d : display) !== null && _e !== void 0 ? _e : device.sip_username,
                realm,
                proxy_host: (0, sipDeviceLogic_1.proxyHostFromWss)(process.env.WSS_URL),
                transport,
                port,
                prov_url: url,
                prov_user: device.prov_username,
                prov_password: device.prov_password,
                admin_password: yield ProvisioningService.adminPasswordFor(String((_f = company === null || company === void 0 ? void 0 : company.db_name) !== null && _f !== void 0 ? _f : ""), device.company_uuid, device.user_uuid || device.uuid),
                resync_minutes: exports.RESYNC_MINUTES,
            };
            let body;
            if (file.kind === "poly-phone") {
                body = (0, provisioningTemplates_1.buildPolyPhoneConfig)(ctx);
            }
            else if (device.vendor === "poly") {
                body = (0, provisioningTemplates_1.buildPolyMaster)(mac);
            }
            else if (device.vendor === "poly-obi") {
                body = (0, provisioningTemplates_1.buildObiConfig)(ctx);
            }
            else if (device.vendor === "cisco") {
                body = (0, provisioningTemplates_1.buildCiscoConfig)(ctx);
            }
            else if (device.vendor === "grandstream") {
                body = (0, provisioningTemplates_1.buildGrandstreamConfig)(ctx);
            }
            else {
                body = (0, provisioningTemplates_1.buildYealinkConfig)(ctx);
            }
            /* The phone has fetched its settings: remember when and from where. */
            try {
                yield device.update({
                    provisioned_at: new Date(),
                    status: "provisioned",
                    last_user_agent: String((_g = meta.userAgent) !== null && _g !== void 0 ? _g : "").slice(0, 120) || device.last_user_agent,
                    last_ip: String((_h = meta.ip) !== null && _h !== void 0 ? _h : "").slice(0, 45) || device.last_ip,
                });
            }
            catch (_j) {
                /* a bookkeeping failure must not stop the phone getting its file */
            }
            return { status: 200, body, contentType: (0, provisioningTemplates_1.contentTypeFor)(file, device.vendor), mac };
        });
    }
}
exports.default = ProvisioningService;
