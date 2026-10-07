"use strict";
/* The master OTP for the customer web app's OTP login, managed from the admin
 * portal (Security -> Master OTP). Added 17 Sep 2026.
 *
 * Before this the code and the addresses allowed to use it lived only in
 * MASTER_OTP / MASTER_OTP_ALLOWED_IPS in .env, so changing either meant editing
 * the server. They now live in one row of `master_otp_settings`.
 *
 * The code is stored as a bcrypt hash and is never returned: the screen can
 * say whether one is set and who changed it last, not what it is.
 *
 * Until somebody saves from the screen there is no row, and verifyOtp keeps
 * using the .env values exactly as before - deploying this changes nothing on
 * its own. Once a row exists it is the only source, including when it says
 * "disabled".
 *
 * Written straight as dist JavaScript like DidInventoryController, because
 * this service carries dist-only patches; the TypeScript twin is in the repo.
 */
Object.defineProperty(exports, "__esModule", { value: true });
exports.MasterOtpSettingService = void 0;
const { sequelize } = require("../config/database");
const { QueryTypes } = require("sequelize");
const bcryptjs_1 = require("bcryptjs");
const net = require("net");

const TABLE = "master_otp_settings";
const ROW_ID = 1;
const CACHE_MS = 15000;
const OTP_PATTERN = /^\d{6}$/;
const MAX_IPS = 50;

let tableReady = null;
let cache = null;
let cacheAt = 0;

const ensureTable = () => {
    if (!tableReady) {
        tableReady = sequelize
            .query(`CREATE TABLE IF NOT EXISTS ${TABLE} (
                id INT NOT NULL PRIMARY KEY,
                enabled TINYINT(1) NOT NULL DEFAULT 0,
                otp_hash VARCHAR(255) NULL,
                allowed_ips TEXT NULL,
                updated_by VARCHAR(64) NULL,
                updated_by_email VARCHAR(255) NULL,
                otp_changed_at DATETIME NULL,
                updated_at DATETIME NULL,
                created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
            )`)
            .catch((error) => {
                tableReady = null;
                throw error;
            });
    }
    return tableReady;
};

const normalizeIp = (value) => String(value || "").trim().replace(/^::ffff:/, "");

const parseIps = (raw) => {
    try {
        const list = JSON.parse(raw || "[]");
        return Array.isArray(list) ? list.map(normalizeIp).filter(Boolean) : [];
    }
    catch (_a) {
        return [];
    }
};

const readRow = async () => {
    await ensureTable();
    const rows = await sequelize.query(`SELECT * FROM ${TABLE} WHERE id = :id LIMIT 1`, {
        replacements: { id: ROW_ID },
        type: QueryTypes.SELECT,
    });
    return rows[0] || null;
};

const envSetting = () => {
    const code = String(process.env.MASTER_OTP || "").trim();
    return {
        source: "env",
        configured: code !== "",
        allowedIps: String(process.env.MASTER_OTP_ALLOWED_IPS || "")
            .split(",")
            .map(normalizeIp)
            .filter(Boolean),
        matches: async (otp) => code !== "" && String(otp || "").trim() === code,
    };
};

class MasterOtpSettingService {
    /* What verifyOtp should use right now. Never throws: if the table cannot be
       read, the .env values apply, so a database hiccup cannot lock support out
       or open anything new. */
    static async resolve() {
        if (cache && Date.now() - cacheAt < CACHE_MS) return cache;
        let setting;
        try {
            const row = await readRow();
            if (!row) {
                setting = envSetting();
            }
            else {
                const hash = row.otp_hash || "";
                const on = Boolean(Number(row.enabled)) && hash !== "";
                setting = {
                    source: "admin",
                    configured: on,
                    allowedIps: parseIps(row.allowed_ips),
                    matches: async (otp) => {
                        const code = String(otp || "").trim();
                        if (!on || !OTP_PATTERN.test(code)) return false;
                        try {
                            return await (0, bcryptjs_1.compare)(code, hash);
                        }
                        catch (_a) {
                            return false;
                        }
                    },
                };
            }
        }
        catch (error) {
            console.error("[MASTER_OTP] settings unreadable, using .env:", error && error.message);
            return envSetting();
        }
        cache = setting;
        cacheAt = Date.now();
        return setting;
    }

    /* The screen's view. No code, no hash. */
    static async view(clientIp) {
        const row = await readRow();
        const env = envSetting();
        if (!row) {
            return {
                source: "env",
                enabled: env.configured,
                otp_set: env.configured,
                allowed_ips: env.allowedIps,
                updated_by_email: null,
                updated_at: null,
                otp_changed_at: null,
                your_ip: normalizeIp(clientIp) || null,
            };
        }
        return {
            source: "admin",
            enabled: Boolean(Number(row.enabled)),
            otp_set: Boolean(row.otp_hash),
            allowed_ips: parseIps(row.allowed_ips),
            updated_by_email: row.updated_by_email || null,
            updated_at: row.updated_at || null,
            otp_changed_at: row.otp_changed_at || null,
            your_ip: normalizeIp(clientIp) || null,
        };
    }

    /* Returns { error } for a request that cannot be saved, else the new view. */
    static async save(body, admin, clientIp) {
        const enabled = Boolean(body && body.enabled);
        const newOtp = body && body.otp != null ? String(body.otp).trim() : "";
        const rawIps = Array.isArray(body && body.allowed_ips) ? body.allowed_ips : [];

        if (newOtp && !OTP_PATTERN.test(newOtp)) {
            return { error: "The master OTP must be exactly 6 digits, like the codes customers receive." };
        }
        const ips = [];
        for (const item of rawIps) {
            const ip = normalizeIp(item);
            if (!ip) continue;
            if (ip === "*") {
                return { error: "List specific IP addresses. \"*\" (any address) is not allowed here." };
            }
            if (!net.isIP(ip)) {
                return { error: `"${ip}" is not a valid IP address.` };
            }
            if (!ips.includes(ip)) ips.push(ip);
        }
        if (ips.length > MAX_IPS) {
            return { error: `At most ${MAX_IPS} IP addresses can be listed.` };
        }

        const existing = await readRow();
        const hasCode = Boolean(newOtp) || Boolean(existing && existing.otp_hash);
        if (enabled && !hasCode) {
            return { error: "Set a master OTP before turning it on." };
        }
        if (enabled && !ips.length) {
            return { error: "Add at least one IP address before turning it on." };
        }

        const otpHash = newOtp ? await (0, bcryptjs_1.hash)(newOtp, 10) : (existing ? existing.otp_hash : null);
        const replacements = {
            id: ROW_ID,
            enabled: enabled ? 1 : 0,
            otp_hash: otpHash,
            allowed_ips: JSON.stringify(ips),
            updated_by: (admin && admin.uuid) || null,
            updated_by_email: (admin && admin.email) || null,
            otp_changed: newOtp ? 1 : 0,
        };
        await sequelize.query(`INSERT INTO ${TABLE}
                (id, enabled, otp_hash, allowed_ips, updated_by, updated_by_email, otp_changed_at, updated_at)
            VALUES (:id, :enabled, :otp_hash, :allowed_ips, :updated_by, :updated_by_email,
                IF(:otp_changed = 1, NOW(), NULL), NOW())
            ON DUPLICATE KEY UPDATE
                enabled = VALUES(enabled),
                otp_hash = VALUES(otp_hash),
                allowed_ips = VALUES(allowed_ips),
                updated_by = VALUES(updated_by),
                updated_by_email = VALUES(updated_by_email),
                otp_changed_at = IF(:otp_changed = 1, NOW(), otp_changed_at),
                updated_at = NOW()`, { replacements, type: QueryTypes.INSERT });

        cache = null;
        /*MCM_LOG_REDACTION_V1*/
        /* The administrator's address as its first letter and its domain
           (helpers/requestLogRedaction: maskEmail). The row itself keeps who
           it was, whole: updated_by, updated_by_email. */
        console.warn(`[MASTER_OTP] settings changed by=${((value) => { try { const mask = require("../helpers/requestLogRedaction").maskEmail; return typeof mask === "function" ? mask(value) : "*****"; } catch (error) { return "*****"; } })(replacements.updated_by_email || replacements.updated_by || "unknown")} ip=${normalizeIp(clientIp)} enabled=${enabled} ips=${ips.length} otp_changed=${Boolean(newOtp)}`);
        return { result: await MasterOtpSettingService.view(clientIp) };
    }
}
exports.MasterOtpSettingService = MasterOtpSettingService;
/*MCM_LOG_REDACTION_CUT b06d44a05efd*/
