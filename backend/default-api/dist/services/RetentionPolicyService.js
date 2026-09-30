"use strict";
/* Retention policy: reading it, resolving it, and saying what it would affect.
 *
 * WHAT THIS FILE WILL NOT DO
 *
 * It does not delete anything, and there is no purge job in the product that
 * reads it. `preview()` reports what a policy WOULD cover; nothing acts on the
 * answer. That is deliberate and should stay that way until somebody has looked
 * at those numbers against real data. Deleting a customer's call recordings is
 * not a thing to get right on the second attempt.
 *
 * RESOLUTION: NARROWEST WINS
 *
 * For a piece of data we know the company, and usually a site, a group and a
 * person. `resolve()` picks the most specific policy that covers it:
 *
 *     user  >  group  >  site  >  company  >  (nothing: keep indefinitely)
 *
 * "Nothing" is a real answer and the current behaviour of the whole product -
 * data is kept until somebody deletes it. Writing it down as the fallback makes
 * it a decision instead of an accident.
 *
 * A note the reference material is emphatic about, and which surprises people:
 * a retention period is measured from the AGE OF THE DATA, not from when the
 * policy was saved. Setting a 365-day policy today immediately covers
 * everything already older than a year. `preview()` exists so that number is
 * seen before anything can act on it.
 *
 * LEGAL HOLD BEATS EVERYTHING
 *
 * If the resolved policy carries `legal_hold`, the decision is "keep", whatever
 * the day counts say. The hold is checked last and overrides, so a hold cannot
 * be lost by editing the rest of the row.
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
exports.ACTIONS = exports.DATA_TYPES = exports.SCOPE_TYPES = void 0;
const uuid_1 = require("uuid");
const database_1 = require("../config/database");
const RetentionPolicy_1 = __importDefault(require("../models/RetentionPolicy"));
/* Mirrors migrations/20260908170000-create-retention-policies-table.js.
   Tenant migrations are not re-applied on this platform, so a table that only
   exists in a migration only exists on the tenants created after it. Creating
   on first use is how sip_devices solves the same problem. */
const CREATE_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS \`retention_policies\` (
  \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
  \`uuid\` VARCHAR(36) NOT NULL,
  \`company_uuid\` VARCHAR(36) NOT NULL,
  \`scope_type\` VARCHAR(20) NOT NULL DEFAULT 'company',
  \`scope_uuid\` VARCHAR(36) NULL,
  \`data_type\` VARCHAR(30) NOT NULL,
  \`retain_days\` INT UNSIGNED NULL,
  \`access_days\` INT UNSIGNED NULL,
  \`action\` VARCHAR(20) NOT NULL DEFAULT 'delete',
  \`legal_hold\` TINYINT(1) NOT NULL DEFAULT 0,
  \`legal_hold_reason\` VARCHAR(255) NULL,
  \`legal_hold_set_by\` VARCHAR(36) NULL,
  \`legal_hold_set_at\` DATETIME NULL,
  \`updated_by\` VARCHAR(36) NULL,
  \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (\`id\`),
  UNIQUE KEY \`retention_policies_uuid\` (\`uuid\`),
  KEY \`retention_policies_company_data\` (\`company_uuid\`, \`data_type\`),
  UNIQUE KEY \`retention_policies_scope_unique\`
    (\`company_uuid\`, \`scope_type\`, \`scope_uuid\`, \`data_type\`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
`;
let tableReady = null;
/** Most specific first. The resolver walks this order and takes the first hit. */
const SCOPE_PRECEDENCE = ["user", "group", "site", "company"];
exports.SCOPE_TYPES = ["company", "site", "group", "user"];
exports.DATA_TYPES = [
    "recording", "transcript", "voicemail", "message", "call_record",
];
exports.ACTIONS = ["delete", "mask"];
class RetentionPolicyService {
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
    /* ---------- reading ---------- */
    static list(company_uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            yield RetentionPolicyService.ensureTable();
            const rows = yield RetentionPolicy_1.default.findAll({
                where: { company_uuid },
                order: [["data_type", "ASC"], ["scope_type", "ASC"]],
                raw: true,
            });
            return rows;
        });
    }
    /* ---------- resolution ---------- */
    /** Which policy governs one piece of data. Narrowest scope wins; a legal
     *  hold on the winner makes the answer "keep" regardless of the days. */
    static resolve(ctx, data_type) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            yield RetentionPolicyService.ensureTable();
            const rows = (yield RetentionPolicy_1.default.findAll({
                where: { company_uuid: ctx.company_uuid, data_type },
                raw: true,
            }));
            const uuidFor = (scope) => {
                if (scope === "user")
                    return ctx.user_uuid;
                if (scope === "group")
                    return ctx.group_uuid;
                if (scope === "site")
                    return ctx.site_uuid;
                return null; // company
            };
            for (const scope of SCOPE_PRECEDENCE) {
                const want = uuidFor(scope);
                /* A scope we have no id for cannot match - skip rather than treat
                   undefined as a wildcard, which would let a site policy decide a
                   piece of data whose site we do not know. */
                if (scope !== "company" && !want)
                    continue;
                const hit = rows.find((r) => r.scope_type === scope
                    && (scope === "company" ? true : r.scope_uuid === want));
                if (!hit)
                    continue;
                const held = Boolean(hit.legal_hold);
                return {
                    policy: hit,
                    source: scope,
                    retain_days: (_a = hit.retain_days) !== null && _a !== void 0 ? _a : null,
                    access_days: (_c = (_b = hit.access_days) !== null && _b !== void 0 ? _b : hit.retain_days) !== null && _c !== void 0 ? _c : null,
                    action: hit.action,
                    held,
                    reason: held
                        ? `Held: a legal hold is set on the ${scope} policy, so nothing matching it is deleted.`
                        : hit.retain_days == null
                            ? `Kept indefinitely by the ${scope} policy.`
                            : `Kept ${hit.retain_days} days by the ${scope} policy, then ${hit.action === "mask" ? "hidden from search" : "deleted"}.`,
                };
            }
            /* Nothing covers it. That is the product's behaviour today. */
            return {
                policy: null,
                source: "none",
                retain_days: null,
                access_days: null,
                action: "delete",
                held: false,
                reason: "Kept indefinitely: no retention policy covers this.",
            };
        });
    }
    /* ---------- writing ---------- */
    /** Returns the saved row and what it looked like beforehand (null when it
     *  is new), so the caller can record an honest field-level audit diff
     *  without a second read. */
    static upsert(company_uuid, actor_uuid, body) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e;
            yield RetentionPolicyService.ensureTable();
            const scope_type = ((_a = body.scope_type) !== null && _a !== void 0 ? _a : "company");
            const data_type = body.data_type;
            const scope_uuid = scope_type === "company" ? null : ((_b = body.scope_uuid) !== null && _b !== void 0 ? _b : null);
            const existing = yield RetentionPolicy_1.default.findOne({
                where: { company_uuid, scope_type, scope_uuid, data_type },
            });
            /* A hold is set and cleared through its own route, not by a general
               save - otherwise a screen that does not know about holds would drop
               one every time somebody edited the days. */
            const fields = {
                retain_days: (_c = body.retain_days) !== null && _c !== void 0 ? _c : null,
                access_days: (_d = body.access_days) !== null && _d !== void 0 ? _d : null,
                action: ((_e = body.action) !== null && _e !== void 0 ? _e : "delete"),
                updated_by: actor_uuid,
            };
            if (existing) {
                const before = existing.get({ plain: true });
                yield existing.update(fields);
                return {
                    policy: existing.get({ plain: true }),
                    before,
                };
            }
            const created = yield RetentionPolicy_1.default.create(Object.assign({ uuid: (0, uuid_1.v4)(), company_uuid,
                scope_type,
                scope_uuid,
                data_type, legal_hold: false, legal_hold_reason: null, legal_hold_set_by: null, legal_hold_set_at: null }, fields));
            return {
                policy: created.get({ plain: true }),
                before: null,
            };
        });
    }
    /** Set or clear a legal hold. Separate from upsert on purpose: a hold must
     *  survive an ordinary edit of the same row, and has to be an explicit act
     *  with a reason attached. */
    static setLegalHold(company_uuid, policy_uuid, actor_uuid, hold, reason) {
        return __awaiter(this, void 0, void 0, function* () {
            yield RetentionPolicyService.ensureTable();
            const row = yield RetentionPolicy_1.default.findOne({ where: { company_uuid, uuid: policy_uuid } });
            if (!row)
                return null;
            yield row.update({
                legal_hold: hold,
                legal_hold_reason: hold ? reason : null,
                legal_hold_set_by: hold ? actor_uuid : null,
                legal_hold_set_at: hold ? new Date() : null,
                updated_by: actor_uuid,
            });
            return row.get({ plain: true });
        });
    }
    static remove(company_uuid, policy_uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            yield RetentionPolicyService.ensureTable();
            const row = yield RetentionPolicy_1.default.findOne({ where: { company_uuid, uuid: policy_uuid } });
            if (!row)
                return false;
            /* Refusing to delete a held policy is the point of the hold: dropping
               the row would silently drop the protection with it. */
            if (row.get("legal_hold"))
                return false;
            yield row.destroy();
            return true;
        });
    }
    /* ---------- preview (reports only; deletes nothing) ---------- */
    /** What a policy would cover, expressed as a cut-off date rather than a
     *  count of rows. Counting rows means querying every data store this could
     *  touch; that comes later, wired per data type, and only once somebody has
     *  agreed the cut-off is right. The honest thing to show today is the date
     *  and the fact that nothing acts on it. */
    static preview(company_uuid, data_type, ctx) {
        return __awaiter(this, void 0, void 0, function* () {
            const resolved = yield RetentionPolicyService.resolve(Object.assign({ company_uuid }, (ctx !== null && ctx !== void 0 ? ctx : {})), data_type);
            const dateMinus = (days) => {
                if (days == null)
                    return null;
                const d = new Date();
                d.setUTCDate(d.getUTCDate() - days);
                return d.toISOString().slice(0, 10);
            };
            return {
                resolved,
                cutoff: resolved.held ? null : dateMinus(resolved.retain_days),
                access_cutoff: dateMinus(resolved.access_days),
                acts: false,
                note: resolved.held
                    ? "A legal hold is set. Nothing would be removed."
                    : resolved.retain_days == null
                        ? "Nothing would be removed: no retention period is set."
                        : `Anything older than this date is what the policy covers. Nothing acts on it yet - no purge job reads these policies.`,
            };
        });
    }
}
exports.default = RetentionPolicyService;
