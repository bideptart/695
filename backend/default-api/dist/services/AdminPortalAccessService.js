"use strict";
/* Who may open admin-unified.mycountrymobile.com - edited from the admin
 * portal (Security -> Master OTP -> Admin portal access). Added 17 Sep 2026.
 *
 * This service only writes the wanted list to DESIRED. A root systemd unit
 * (mcm-adminunified-allow.path) notices, writes the nginx `geo` block, runs
 * `nginx -t`, reloads, and rolls back on failure, then reports in STATUS.
 * Keeping nginx out of this process means a bad request can at worst write a
 * file the applier refuses.
 *
 * Guard: a save must include the address it is made from, and cannot be
 * empty - otherwise one click locks the saver (or everyone) out.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.AdminPortalAccessService = void 0;
const fs = require("fs");
const path = require("path");
const net = require("net");

const STATE_DIR = "/var/lib/mcm-admin-access";
const DESIRED = path.join(STATE_DIR, "desired.json");
const STATUS = path.join(STATE_DIR, "status.json");
const MAX_IPS = 100;

const normalizeIp = (value) => String(value || "").trim().replace(/^::ffff:/, "");

const readJson = (file) => {
    try {
        return JSON.parse(fs.readFileSync(file, "utf8"));
    }
    catch (_a) {
        return null;
    }
};

class AdminPortalAccessService {
    static view(clientIp) {
        const desired = readJson(DESIRED);
        const status = readJson(STATUS);
        const savedAt = desired && desired.updated_at;
        /* Applied means the applier has reported on this exact save. */
        const applied = Boolean(status && status.ok && savedAt && status.saved_at === savedAt);
        return {
            available: Boolean(desired),
            allowed_ips: (desired && Array.isArray(desired.ips)) ? desired.ips : [],
            updated_by_email: (desired && desired.updated_by_email) || null,
            updated_at: savedAt || null,
            apply_state: !desired ? "unknown" : applied ? "applied" : status && !status.ok ? "failed" : "pending",
            apply_message: (status && status.message) || null,
            applied_at: (status && status.at) || null,
            your_ip: normalizeIp(clientIp) || null,
        };
    }

    static save(body, admin, clientIp) {
        if (!fs.existsSync(STATE_DIR)) {
            return { error: "Admin portal access is not installed on this server." };
        }
        const raw = Array.isArray(body && body.allowed_ips) ? body.allowed_ips : [];
        const ips = [];
        for (const item of raw) {
            const ip = normalizeIp(item);
            if (!ip) continue;
            if (!net.isIP(ip)) {
                return { error: `"${ip}" is not a valid IP address.` };
            }
            if (!ips.includes(ip)) ips.push(ip);
        }
        if (!ips.length) {
            return { error: "The list cannot be empty - nobody could open the admin portal." };
        }
        if (ips.length > MAX_IPS) {
            return { error: `At most ${MAX_IPS} addresses can be listed.` };
        }
        const me = normalizeIp(clientIp);
        if (!me || !ips.includes(me)) {
            return { error: `Your own address (${me || "unknown"}) must stay on the list, or you would lock yourself out.` };
        }

        const data = {
            ips,
            updated_by: (admin && admin.uuid) || null,
            updated_by_email: (admin && admin.email) || null,
            updated_at: new Date().toISOString(),
        };
        const tmp = `${DESIRED}.tmp-${process.pid}`;
        fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o644 });
        fs.renameSync(tmp, DESIRED);
        /*MCM_LOG_REDACTION_V1*/
        /* The administrator's address as its first letter and its domain; the
           saved file itself keeps who it was, whole. */
        console.warn(`[ADMIN_ACCESS] allowlist saved by=${((value) => { try { const mask = require("../helpers/requestLogRedaction").maskEmail; return typeof mask === "function" ? mask(value) : "*****"; } catch (error) { return "*****"; } })(data.updated_by_email || data.updated_by || "unknown")} ip=${me} count=${ips.length}`);
        return { result: AdminPortalAccessService.view(clientIp) };
    }
}
exports.AdminPortalAccessService = AdminPortalAccessService;
/*MCM_LOG_REDACTION_CUT b06d44a05efd*/
