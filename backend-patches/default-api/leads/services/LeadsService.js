"use strict";
/* Sales-lead capture and reads. Both write paths never throw - see each method. */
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
const uuid_1 = require("uuid");
const sequelize_1 = require("sequelize");
const database_1 = require("../config/database");
const SignupLead_1 = __importDefault(require("../models/SignupLead"));
/* Mirrors migrations/20260918000000-sync-signup-leads-table.js. That migration
   depends on scripts/migrations/syncModelByTable, which is not present on
   every deployed host - see patch_leads.py's header. Creating the table here
   on first use, same as company_audit_logs, means the feature still works
   even where the migration cannot yet run. */
const CREATE_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS \`signup_leads\` (
  \`id\` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  \`uuid\` VARCHAR(36) NOT NULL,
  \`email\` VARCHAR(120) NOT NULL,
  \`first_name\` VARCHAR(80) NULL,
  \`last_name\` VARCHAR(80) NULL,
  \`plan_uuid\` VARCHAR(36) NULL,
  \`path\` VARCHAR(20) NULL,
  \`status\` VARCHAR(20) NOT NULL DEFAULT 'open',
  \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  \`converted_at\` DATETIME NULL,
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`signup_leads_uuid\` (\`uuid\`),
  UNIQUE KEY \`signup_leads_email_plan\` (\`email\`, \`plan_uuid\`),
  KEY \`signup_leads_status_created\` (\`status\`, \`created_at\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
`;
let tableReady = null;
class LeadsService {
    static ensureTable() {
        if (!tableReady) {
            tableReady = database_1.sequelize
                .query(CREATE_TABLE_SQL)
                .then(() => undefined)
                .catch((error) => {
                tableReady = null;
                throw error;
            });
        }
        return tableReady;
    }
    /* plan_uuid is stored as "" rather than NULL whenever it is not yet known
       (e.g. at OTP-verify time, before a plan is chosen) so the (email,
       plan_uuid) unique index actually dedupes repeat verifications - MySQL
       treats every NULL in a unique index as distinct from every other NULL,
       which would otherwise let identical retries pile up as separate rows.
       The column itself stays nullable, matching the model. */
    static normalizePlanUuid(value) {
        return String(value !== null && value !== void 0 ? value : "").trim();
    }
    /** Called from the sign-up branch of verifyOtp. Never throws: a failure
     *  here must never turn a real OTP verification into a 500. */
    static recordOpenLead(input) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            const email = String((input === null || input === void 0 ? void 0 : input.email) || "").trim().toLowerCase();
            if (!email) {
                return;
            }
            try {
                yield LeadsService.ensureTable();
                const plan_uuid = LeadsService.normalizePlanUuid(input === null || input === void 0 ? void 0 : input.plan_uuid);
                const existing = yield SignupLead_1.default.findOne({ where: { email, plan_uuid } });
                if (!existing) {
                    yield SignupLead_1.default.create({
                        uuid: (0, uuid_1.v4)(),
                        email,
                        first_name: (_a = input === null || input === void 0 ? void 0 : input.first_name) !== null && _a !== void 0 ? _a : null,
                        last_name: (_b = input === null || input === void 0 ? void 0 : input.last_name) !== null && _b !== void 0 ? _b : null,
                        plan_uuid,
                        path: (_c = input === null || input === void 0 ? void 0 : input.path) !== null && _c !== void 0 ? _c : null,
                        status: "open",
                    });
                    return;
                }
                if (existing.status === "converted") {
                    return;
                }
                const patch = {};
                if (input === null || input === void 0 ? void 0 : input.first_name) {
                    patch.first_name = input.first_name;
                }
                if (input === null || input === void 0 ? void 0 : input.last_name) {
                    patch.last_name = input.last_name;
                }
                if (input === null || input === void 0 ? void 0 : input.path) {
                    patch.path = input.path;
                }
                if (Object.keys(patch).length) {
                    yield existing.update(patch);
                }
            }
            catch (error) {
                console.error(`[SIGNUP_LEAD] recordOpenLead failed for ${email}: ${(error === null || error === void 0 ? void 0 : error.message) !== null && (error === null || error === void 0 ? void 0 : error.message) !== void 0 ? error.message : error}`);
            }
        });
    }
    /** Called from the success path of signup() and signupOnTrial(), after the
     *  User/Company rows are committed and any payment step has run. Never
     *  throws: a failure here must never turn a real account creation into an
     *  error response for a customer who was actually just created. */
    static convertLead(input) {
        return __awaiter(this, void 0, void 0, function* () {
            const email = String((input === null || input === void 0 ? void 0 : input.email) || "").trim().toLowerCase();
            if (!email) {
                return;
            }
            try {
                yield LeadsService.ensureTable();
                const plan_uuid = LeadsService.normalizePlanUuid(input === null || input === void 0 ? void 0 : input.plan_uuid);
                const now = new Date();
                // Prefer the exact row the OTP-verify hook would have created.
                let lead = yield SignupLead_1.default.findOne({ where: { email, plan_uuid } });
                // Fall back to the most recent open lead for this email on any plan,
                // in case plan_uuid was not yet known when that hook first ran.
                if (!lead) {
                    lead = yield SignupLead_1.default.findOne({
                        where: { email, status: { [sequelize_1.Op.ne]: "converted" } },
                        order: [["id", "DESC"]],
                    });
                }
                if (lead) {
                    if (lead.status !== "converted") {
                        const patch = { status: "converted", converted_at: now };
                        if (input === null || input === void 0 ? void 0 : input.first_name) {
                            patch.first_name = input.first_name;
                        }
                        if (input === null || input === void 0 ? void 0 : input.last_name) {
                            patch.last_name = input.last_name;
                        }
                        if (plan_uuid) {
                            patch.plan_uuid = plan_uuid;
                        }
                        yield lead.update(patch);
                    }
                    return;
                }
                // No lead on file at all (e.g. the verify-otp hook never ran for this
                // email) - record the conversion anyway so funnel counts hold up.
                yield SignupLead_1.default.create({
                    uuid: (0, uuid_1.v4)(),
                    email,
                    first_name: (input === null || input === void 0 ? void 0 : input.first_name) || null,
                    last_name: (input === null || input === void 0 ? void 0 : input.last_name) || null,
                    plan_uuid,
                    path: null,
                    status: "converted",
                    converted_at: now,
                });
            }
            catch (error) {
                console.error(`[SIGNUP_LEAD] convertLead failed for ${email}: ${(error === null || error === void 0 ? void 0 : error.message) !== null && (error === null || error === void 0 ? void 0 : error.message) !== void 0 ? error.message : error}`);
            }
        });
    }
    /** Admin-console read. Excludes converted leads by default. */
    static list() {
        return __awaiter(this, arguments, void 0, function* (q = {}) {
            yield LeadsService.ensureTable();
            const page = Math.max(1, Number(q.page) || 1);
            const limit = Math.min(200, Math.max(1, Number(q.limit) || 50));
            const status = String(q.status || "").trim().toLowerCase();
            const where = {};
            if (!status) {
                where.status = { [sequelize_1.Op.ne]: "converted" };
            }
            else if (status !== "all") {
                where.status = status;
            }
            const { rows, count } = yield SignupLead_1.default.findAndCountAll({
                where,
                order: [["created_at", "DESC"], ["id", "DESC"]],
                offset: (page - 1) * limit,
                limit,
                raw: true,
            });
            return { rows, total: count, page, limit };
        });
    }
    /** Admin-console write - the only mutation exposed over HTTP. */
    static updateStatus(uuid, status) {
        return __awaiter(this, void 0, void 0, function* () {
            yield LeadsService.ensureTable();
            const lead = yield SignupLead_1.default.findOne({ where: { uuid } });
            if (!lead) {
                return null;
            }
            const patch = { status };
            if (status === "converted" && !lead.converted_at) {
                patch.converted_at = new Date();
            }
            yield lead.update(patch);
            return lead.get({ plain: true });
        });
    }
}
exports.default = LeadsService;
