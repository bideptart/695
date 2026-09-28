/* Desk phone provisioning: answer a phone's request for its settings file.
 *
 * Reads the phone (sip_devices), its company (for the realm) and, best
 * effort, the company's handset admin password from the company settings.
 * Never throws for a missing phone or a bad login: it returns the same
 * "challenge" outcome for both, and the controller answers 401.
 */

import SipDevice from "@/models/SipDevice";
import Company from "@/models/Company";
import User from "@/models/User";
import SipDeviceService from "./SipDeviceService";
import CompanyPolicyService from "./CompanyPolicyService";
import { TenantApiService } from "./TenantApiService";
import { normaliseMac, proxyHostFromWss, realmFromDbName } from "@/lib/sipDeviceLogic";
import {
    basicAuthMatches,
    buildPolyCommonMaster,
    buildPolyMaster,
    buildPolyPhoneConfig,
    buildCiscoCommon,
    buildCiscoConfig,
    buildGrandstreamCommon,
    buildGrandstreamConfig,
    buildObiConfig,
    buildYealinkCommon,
    buildYealinkConfig,
    contentTypeFor,
    parseBasicAuth,
    parseProvisioningPath,
    PhoneConfigContext,
    phoneTransport,
    phoneTransportFor,
    provisioningUrl,
} from "@/lib/provisioningTemplates";

export const RESYNC_MINUTES = 60;

export type ProvisioningOutcome =
    | { status: 200; body: string; contentType: string; mac?: string }
    | { status: 401 }
    | { status: 404 };

export default class ProvisioningService {
    /** The company's handset admin password, if the admin set one.
     *  Company settings live either as sections (company_settings table, read
     *  with "get") or, on older tenants, inside the Company Default template
     *  row (read through the folded "policy"). Try the section first. */
    static async adminPasswordFor(db_name: string, company_uuid: string, actor_uuid: string): Promise<string | null> {
        const pick = (raw: unknown): string | null => {
            try {
                const section = typeof raw === "string" ? JSON.parse(raw) : raw;
                const pw = String((section as any)?.admin_password ?? "").trim();
                return pw || null;
            } catch {
                return null;
            }
        };
        if (!db_name) return null;
        /* The tenant API insists on a user identity on every call. The phone's
           owner (or the phone itself) is the honest one to name. */
        const who = { db_name, role: "ADMIN", uuid: actor_uuid || "provisioning", company_uuid, extension: "", first_name: "Desk phone", last_name: "provisioning" } as any;
        try {
            const response = await TenantApiService.callTenantApi(db_name, "user/company-settings/get", "POST", { section: "desk_phones" }, who);
            const row = response?.data?.data?.result;
            const pw = pick(row?.settings);
            if (pw) return pw;
        } catch (error: any) {
            if (Number(error?.status ?? error?.response?.status) !== 404) {
                console.warn(`[provisioning] company settings get failed for ${db_name}: ${error?.message || error}`);
            }
        }
        try {
            const policy = await CompanyPolicyService.readPolicy(who);
            return pick(policy?.settings?.desk_phones);
        } catch {
            return null;
        }
    }

    static async serve(path: string, authHeader: unknown, meta: { userAgent?: string; ip?: string } = {}): Promise<ProvisioningOutcome> {
        const file = parseProvisioningPath(path);
        const url = provisioningUrl();
        if (!url) return { status: 404 };

        if (file.kind === "ignore" || file.kind === "unknown") return { status: 404 };
        if (file.kind === "yealink-common") {
            return { status: 200, body: buildYealinkCommon(url, RESYNC_MINUTES), contentType: contentTypeFor(file, "yealink") };
        }
        if (file.kind === "poly-common") {
            return { status: 200, body: buildPolyCommonMaster(), contentType: contentTypeFor(file, "poly") };
        }
        if (file.kind === "cisco-common") {
            return { status: 200, body: buildCiscoCommon(url, RESYNC_MINUTES), contentType: contentTypeFor(file, "cisco") };
        }
        if (file.kind === "grandstream-common") {
            return { status: 200, body: buildGrandstreamCommon(url, RESYNC_MINUTES), contentType: contentTypeFor(file, "grandstream") };
        }

        /* From here the file names a phone and carries its secrets. */
        const mac = normaliseMac(file.mac);
        if (!mac) return { status: 404 };
        await SipDeviceService.ensureTable();
        const device = await SipDevice.scope("withSecrets").findOne({ where: { mac_address: mac } });
        const auth = parseBasicAuth(authHeader);
        if (!device || !basicAuthMatches(auth, mac, device.prov_password)) return { status: 401 };
        if (!device.sip_username) return { status: 401 }; // nothing to register as yet

        const company = await Company.findOne({ where: { uuid: device.company_uuid }, attributes: ["uuid", "db_name"] });
        const realm = realmFromDbName(company?.db_name, process.env.DOMAIN_SUFFIX);
        if (!realm) return { status: 404 };

        let display = device.label ?? "";
        if (device.user_uuid) {
            const u = await User.unscoped().findOne({ where: { uuid: device.user_uuid }, attributes: ["first_name", "last_name"] });
            const full = `${u?.first_name ?? ""} ${u?.last_name ?? ""}`.trim();
            if (full) display = full;
        }

        const { transport, port } = phoneTransportFor(device.vendor, device.model);
        const ctx: PhoneConfigContext = {
            mac,
            vendor: device.vendor,
            model: device.model,
            username: device.sip_username,
            password: device.sip_password,
            display_name: display || device.sip_username,
            label: device.label ?? display ?? device.sip_username,
            realm,
            proxy_host: proxyHostFromWss(process.env.WSS_URL),
            transport,
            port,
            prov_url: url,
            prov_user: device.prov_username,
            prov_password: device.prov_password,
            admin_password: await ProvisioningService.adminPasswordFor(String(company?.db_name ?? ""), device.company_uuid, device.user_uuid || device.uuid),
            resync_minutes: RESYNC_MINUTES,
        };

        let body: string;
        if (file.kind === "poly-phone") {
            body = buildPolyPhoneConfig(ctx);
        } else if (device.vendor === "poly") {
            body = buildPolyMaster(mac);
        } else if (device.vendor === "poly-obi") {
            body = buildObiConfig(ctx);
        } else if (device.vendor === "cisco") {
            body = buildCiscoConfig(ctx);
        } else if (device.vendor === "grandstream") {
            body = buildGrandstreamConfig(ctx);
        } else {
            body = buildYealinkConfig(ctx);
        }

        /* The phone has fetched its settings: remember when and from where. */
        try {
            await device.update({
                provisioned_at: new Date(),
                status: "provisioned",
                last_user_agent: String(meta.userAgent ?? "").slice(0, 120) || device.last_user_agent,
                last_ip: String(meta.ip ?? "").slice(0, 45) || device.last_ip,
            });
        } catch {
            /* a bookkeeping failure must not stop the phone getting its file */
        }
        return { status: 200, body, contentType: contentTypeFor(file, device.vendor), mac };
    }
}
