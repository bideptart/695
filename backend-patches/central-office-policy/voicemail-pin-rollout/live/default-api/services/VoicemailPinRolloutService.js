"use strict";

Object.defineProperty(exports, "__esModule", { value: true });
exports.VoicemailPinRolloutError = void 0;

const axiosModule = require("axios");
const axios = axiosModule.default || axiosModule;
const { QueryTypes } = require("sequelize");
const { v4: uuidv4 } = require("uuid");
const { sequelize } = require("../config/database");
const CompanyPolicyService = require("./CompanyPolicyService").default;
const { minPinLengthFrom } = require("../lib/companySection");

const PORTAL_URL = String(process.env.PORTAL_URL || "https://unified.mycountrymobile.com").replace(/\/+$/, "");
const MAIL_URL = `http://127.0.0.1:${process.env.NOTIFICATION_PORT || 3002}/api/v1/notification/send`;
const REMINDER_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;
const MIN_SCHEDULE_MS = 24 * 60 * 60 * 1000;
const MAX_REMINDERS_PER_REQUEST = 100;

class VoicemailPinRolloutError extends Error {
  constructor(message, status = 400, data = undefined) {
    super(message);
    this.name = "VoicemailPinRolloutError";
    this.status = status;
    this.data = data;
  }
}
exports.VoicemailPinRolloutError = VoicemailPinRolloutError;

const asObject = (value) => {
  if (value && typeof value === "object" && !Array.isArray(value)) return value;
  if (typeof value !== "string" || !value.trim()) return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

const pinOf = (settings) => String(asObject(asObject(settings).voicemail_pin).value || "").trim();
const validEmail = (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || "").trim());
const iso = (value) => value ? new Date(value).toISOString() : null;

const toPolicy = (row, now = new Date()) => {
  if (!row) {
    return { required: false, enforce_after: null, active: false, version: 0, updated_at: null, updated_by: null, updated_by_name: null };
  }
  const enforceAfter = row.enforce_after ? new Date(row.enforce_after) : null;
  const required = !!row.required;
  return {
    required,
    enforce_after: enforceAfter && !Number.isNaN(enforceAfter.getTime()) ? enforceAfter.toISOString() : null,
    active: required && !!enforceAfter && !Number.isNaN(enforceAfter.getTime()) && enforceAfter.getTime() <= now.getTime(),
    version: Number(row.version || 0),
    updated_at: iso(row.updated_at),
    updated_by: row.updated_by || null,
    updated_by_name: row.updated_by_name || null,
  };
};
exports.toPolicy = toPolicy;

const readPolicyRow = async (companyUuid, transaction, forUpdate = false) => {
  const rows = await sequelize.query(
    `SELECT company_uuid, required, enforce_after, version, updated_by, updated_by_name, updated_at
       FROM voicemail_pin_rollout_policies WHERE company_uuid = ? LIMIT 1${forUpdate ? " FOR UPDATE" : ""}`,
    { replacements: [companyUuid], type: QueryTypes.SELECT, transaction },
  );
  return rows[0] || null;
};

const minimumPinLength = async (auth) => {
  try {
    const company = await CompanyPolicyService.readPolicy(auth);
    const length = company.source === "none" ? null : minPinLengthFrom(asObject(company.settings).company_policies);
    return Math.min(Math.max(Number(length) || 4, 4), 10);
  } catch {
    return 4;
  }
};

const adoptionRows = async (companyUuid) => sequelize.query(
  `SELECT u.uuid, u.first_name, u.last_name, u.email, u.extension, u.site_uuid, u.settings,
          s.name AS site_name, r.reminder_count, r.last_reminded_at
     FROM users u
     LEFT JOIN sites s ON s.uuid = u.site_uuid AND s.company_uuid = u.company_uuid AND s.deleted_at IS NULL
     LEFT JOIN voicemail_pin_reminders r ON r.company_uuid = u.company_uuid AND r.user_uuid = u.uuid
    WHERE u.company_uuid = ? AND u.deleted_at IS NULL AND u.status = 'ACTIVE'
      AND u.extension IS NOT NULL AND u.extension <> ''
    ORDER BY COALESCE(s.name, ''), u.first_name, u.last_name, u.extension`,
  { replacements: [companyUuid], type: QueryTypes.SELECT },
);

const summarize = (rows, minLength, now = new Date()) => {
  const users = [];
  const sites = new Map();
  let configured = 0;
  let missing = 0;
  let weak = 0;
  let reminderEligible = 0;
  rows.forEach((row) => {
    const pin = pinOf(row.settings);
    const status = !pin ? "missing" : new RegExp(`^[0-9]{${minLength},10}$`).test(pin) ? "configured" : "weak";
    if (status === "configured") configured += 1;
    else if (status === "missing") missing += 1;
    else weak += 1;
    const last = row.last_reminded_at ? new Date(row.last_reminded_at) : null;
    const cooldownComplete = !last || Number.isNaN(last.getTime()) || now.getTime() - last.getTime() >= REMINDER_COOLDOWN_MS;
    const eligible = status !== "configured" && validEmail(row.email) && cooldownComplete;
    if (eligible) reminderEligible += 1;
    const siteUuid = row.site_uuid || null;
    const siteKey = siteUuid || "unassigned";
    const site = sites.get(siteKey) || {
      site_uuid: siteUuid,
      site_name: row.site_name || "No office assigned",
      total: 0,
      configured: 0,
      missing: 0,
      weak: 0,
    };
    site.total += 1;
    site[status] += 1;
    sites.set(siteKey, site);
    users.push({
      user_uuid: String(row.uuid),
      name: `${row.first_name || ""} ${row.last_name || ""}`.trim() || String(row.extension),
      email: String(row.email || "").trim(),
      extension: String(row.extension),
      site_uuid: siteUuid,
      site_name: row.site_name || "No office assigned",
      status,
      reminder_count: Number(row.reminder_count || 0),
      last_reminded_at: last && !Number.isNaN(last.getTime()) ? last.toISOString() : null,
      reminder_eligible: eligible,
    });
  });
  const total = rows.length;
  return {
    summary: {
      total,
      configured,
      missing,
      weak,
      reminder_eligible: reminderEligible,
      adoption_percent: total ? Math.round((configured / total) * 10000) / 100 : 100,
      minimum_pin_length: minLength,
    },
    sites: Array.from(sites.values()),
    users,
  };
};
exports.summarize = summarize;

const sendReminderEmail = async (user, companyName) => {
  const name = String(user.name || "there").replace(/[<>&"]/g, "");
  const company = String(companyName || "your company").replace(/[<>&"]/g, "");
  const url = `${PORTAL_URL}/admin-settings/account/preferences`;
  const html = [
    '<div style="font-family:system-ui,sans-serif;font-size:15px;color:#1B2430">',
    `<p>Hello ${name},</p>`,
    `<p>${company} is preparing to require a PIN when voicemail is opened from a phone.</p>`,
    '<p>Please set your own private PIN in Unified under <b>Account → Preferences → Voicemail Settings</b>.</p>',
    `<p><a href="${url}">Set my voicemail PIN</a></p>`,
    '<p>Do not share the PIN by email or chat. An administrator cannot see it in the rollout report.</p>',
    '</div>',
  ].join("");
  return axios.post(MAIL_URL, {
    notification_payload: {
      type: "voicemail_pin_setup",
      email_notification: {
        service_type: "SMTP",
        data: { to: user.email, subject: "Set your voicemail PIN", body: html },
      },
    },
    notification_settings: { voicemail_pin_setup: { email: true, socket: false, sms: false, push: false } },
  }, { timeout: 30000 });
};

class VoicemailPinRolloutService {
  static async status(auth) {
    const [row, minLength, rows] = await Promise.all([
      readPolicyRow(auth.company_uuid),
      minimumPinLength(auth),
      adoptionRows(auth.company_uuid),
    ]);
    return { policy: toPolicy(row), ...summarize(rows, minLength) };
  }

  static async savePolicy(input) {
    const expectedVersion = Number(input.expectedVersion);
    if (!Number.isInteger(expectedVersion) || expectedVersion < 0) {
      throw new VoicemailPinRolloutError("version is required and must be a non-negative integer.", 400);
    }
    const required = input.required === true;
    if (required) {
      const adoption = await this.status(input.auth);
      const incomplete = Number(adoption.summary.missing || 0) + Number(adoption.summary.weak || 0);
      if (incomplete > 0) {
        throw new VoicemailPinRolloutError(
          `Mandatory enforcement cannot be scheduled while ${incomplete} active extension${incomplete === 1 ? "" : "s"} still need a compliant PIN.`,
          409,
          { adoption: adoption.summary },
        );
      }
    }
    return sequelize.transaction(async (transaction) => {
      const currentRow = await readPolicyRow(input.companyUuid, transaction, true);
      const current = toPolicy(currentRow);
      if (current.version !== expectedVersion) {
        throw new VoicemailPinRolloutError(
          `Voicemail PIN rollout changed elsewhere (you have version ${expectedVersion}, the server has ${current.version}).`,
          409,
          { conflict: true, current },
        );
      }
      let enforceAfter = null;
      if (required) {
        enforceAfter = new Date(input.enforceAfter || "");
        if (Number.isNaN(enforceAfter.getTime())) {
          throw new VoicemailPinRolloutError("Choose when mandatory PIN enforcement should start.", 422);
        }
      }
      const normalizedDate = enforceAfter ? enforceAfter.toISOString() : null;
      if (current.required === required && current.enforce_after === normalizedDate) {
        return { changed: false, policy: current, event_id: null };
      }
      if (required && enforceAfter.getTime() < Date.now() + MIN_SCHEDULE_MS) {
        throw new VoicemailPinRolloutError("Mandatory enforcement must be scheduled at least 24 hours ahead so users can set a PIN.", 422);
      }
      const version = current.version + 1;
      const actorUuid = String(input.actorUuid || "").slice(0, 36) || null;
      const actorName = String(input.actorName || "").trim().slice(0, 120) || null;
      if (currentRow) {
        await sequelize.query(
          `UPDATE voicemail_pin_rollout_policies
              SET required = ?, enforce_after = ?, version = ?, updated_by = ?, updated_by_name = ?, updated_at = NOW()
            WHERE company_uuid = ?`,
          { replacements: [required, enforceAfter, version, actorUuid, actorName, input.companyUuid], transaction },
        );
      } else {
        await sequelize.query(
          `INSERT INTO voicemail_pin_rollout_policies
             (company_uuid, required, enforce_after, version, updated_by, updated_by_name, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, NOW(), NOW())`,
          { replacements: [input.companyUuid, required, enforceAfter, version, actorUuid, actorName], transaction },
        );
      }
      const savedRow = await readPolicyRow(input.companyUuid, transaction);
      const saved = toPolicy(savedRow);
      const eventId = uuidv4();
      await sequelize.query(
        `INSERT INTO voicemail_pin_rollout_history
           (event_id, company_uuid, version, actor_uuid, actor_name, before_state, after_state, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, NOW())`,
        {
          replacements: [
            eventId,
            input.companyUuid,
            version,
            actorUuid,
            actorName,
            currentRow ? JSON.stringify(current) : null,
            JSON.stringify(saved),
          ],
          transaction,
        },
      );
      return { changed: true, policy: saved, event_id: eventId };
    });
  }

  static async history(companyUuid, limit = 50) {
    const safeLimit = Math.min(Math.max(Number(limit) || 50, 1), 200);
    const rows = await sequelize.query(
      `SELECT event_id, company_uuid, version, actor_uuid, actor_name, before_state, after_state, created_at
         FROM voicemail_pin_rollout_history WHERE company_uuid = ? ORDER BY id DESC LIMIT ${safeLimit}`,
      { replacements: [companyUuid], type: QueryTypes.SELECT },
    );
    return rows.map((row) => ({
      ...row,
      version: Number(row.version || 0),
      before_state: row.before_state ? asObject(row.before_state) : null,
      after_state: asObject(row.after_state),
      created_at: iso(row.created_at),
    }));
  }

  static async remind(auth, input) {
    const requested = Array.from(new Set((Array.isArray(input.userUuids) ? input.userUuids : [])
      .map((value) => String(value || "").trim())
      .filter(Boolean))).slice(0, MAX_REMINDERS_PER_REQUEST);
    if (!requested.length) {
      throw new VoicemailPinRolloutError("Select at least one person who still needs a PIN.", 422);
    }
    const report = await this.status(auth);
    const wanted = new Set(requested);
    const targets = report.users.filter((user) => wanted.has(user.user_uuid) && user.reminder_eligible);
    const preview = {
      requested: requested.length,
      eligible: targets.length,
      skipped: requested.length - targets.length,
      users: targets.map((user) => ({ user_uuid: user.user_uuid, name: user.name, email: user.email })),
    };
    if (input.confirm !== true) return { preview: true, ...preview };
    const sent = [];
    const failed = [];
    for (const user of targets) {
      try {
        await sendReminderEmail(user, auth.company_name || auth.company || "Your company");
        await sequelize.query(
          `INSERT INTO voicemail_pin_reminders
             (company_uuid, user_uuid, reminder_count, last_reminded_at, last_reminded_by, created_at, updated_at)
           VALUES (?, ?, 1, NOW(), ?, NOW(), NOW())
           ON DUPLICATE KEY UPDATE reminder_count = reminder_count + 1,
             last_reminded_at = NOW(), last_reminded_by = VALUES(last_reminded_by), updated_at = NOW()`,
          { replacements: [auth.company_uuid, user.user_uuid, auth.uuid || null] },
        );
        sent.push(user.user_uuid);
      } catch (error) {
        failed.push({ user_uuid: user.user_uuid, message: String(error?.message || error).slice(0, 160) });
      }
    }
    return { preview: false, ...preview, sent: sent.length, failed };
  }
}

exports.default = VoicemailPinRolloutService;
