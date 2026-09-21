"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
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
exports.CompanyApplyScopeController = void 0;
/* POST /api/company/apply-scope — run the "who does this apply to?" answer.
 *
 * -----------------------------------------------------------------------------
 * WHAT THIS IS FOR
 *
 * When a company or office default changes, the product asks who it applies to:
 * everyone, only people who never chose for themselves, or only new people. The
 * middle answer needs no endpoint — the settings cascade already gives a company
 * default to anybody with no value of their own. The other two are writes, and
 * this is where they happen.
 *
 * -----------------------------------------------------------------------------
 * FOUR PROPERTIES, AND HOW EACH IS ACHIEVED
 *
 * TRANSACTIONAL   every person in one run is written inside one sequelize
 *                 transaction. A run that fails half way leaves nobody changed,
 *                 which is what makes it safe to press again.
 *
 * IDEMPOTENT      by CONTENT, not by a ledger. A person whose stored settings
 *                 already equal what the run would write is skipped and counted
 *                 as unchanged. So the second run of the same plan writes
 *                 nothing and reports `already_run`. A ledger would need a new
 *                 table, and a migration on the live database is not something
 *                 this package is allowed to want.
 *
 * NEVER TOUCHES   the fields are re-checked HERE, against the company's and the
 * WHAT IT MUST    office's own records, not taken from the browser. A field the
 * NOT             caller asked for is dropped when: the feature table does not
 *                 govern it; the table says it is not lockable (international
 *                 dialling — one level, the person's, and the switch reads it
 *                 there); or a level OTHER than the one running this has locked
 *                 it for that person.
 *
 * AUDITED         one entry per run, with the counts and the answer chosen.
 *                 `AuditLogService.record` never throws and never blocks the
 *                 change, which is this codebase's existing trade-off.
 *
 * A DRY RUN writes nothing and returns the same counts, so the number an admin
 * approves is produced by the same code that does the work.
 *
 * -----------------------------------------------------------------------------
 * NOTHING HERE HAS BEEN RUN ANYWHERE. Deploy is not approved.
 */
const User_1 = __importDefault(require("../models/User"));
const database_1 = require("../config/database");
const settingsResolver = __importStar(require("../services/settingsResolver"));
const CompanyPolicyService_1 = __importDefault(require("../services/CompanyPolicyService"));
const SitePolicyService_1 = __importDefault(require("../services/SitePolicyService"));
const AuditLogService_1 = __importDefault(require("../services/AuditLogService"));
const SCOPES = ["everyone", "never_chose", "new_people"];
const LEVELS = ["company", "office"];
/* Features a push may never claim, whatever the caller asked for. Read off the
   shipped feature table rather than listed here, so adding a row in one place
   cannot leave this out of step. */
const pushableField = (field) => {
    const locations = settingsResolver.PERSON_PATHS[field];
    if (!locations)
        return false;
    /* `international_calling` has no row in PERSON_PATHS at all on the server
       side, so it is already excluded; this is the general rule, not a name. */
    return locations.some((location) => location.column === "settings");
};
const isPlainObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);
const parse = (value) => {
    if (typeof value === "string") {
        try {
            const parsed = JSON.parse(value);
            return isPlainObject(parsed) ? parsed : {};
        }
        catch (error) {
            return {};
        }
    }
    return isPlainObject(value) ? value : {};
};
/* Key order is not a change, so two blobs a browser and a server built in
   different orders are equal. The same trick the lock comparison uses. */
const canonical = (value) => settingsResolver.canonical(value);
class CompanyApplyScopeController {
    /**
     * `POST /api/company/apply-scope`
     *
     * Body: { scope, level, fields[], dry_run, run_id, people: [{uuid, settings}] }
     */
    run(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const auth = req.auth || {};
            const body = req.body || {};
            const scope = String(body.scope || "").trim();
            const level = String(body.level || "company").trim();
            if (SCOPES.indexOf(scope) === -1) {
                return res.status(400).json({ success: false, message: "Unknown choice." });
            }
            if (LEVELS.indexOf(level) === -1) {
                return res.status(400).json({ success: false, message: "Unknown level." });
            }
            if (!auth.company_uuid) {
                return res.status(401).json({ success: false, message: "Not signed in." });
            }
            const dryRun = body.dry_run === true;
            const runId = String(body.run_id || "").trim();
            const requested = Array.isArray(body.fields) ? body.fields.map(String) : [];
            /* The middle answer is the cascade's own behaviour. It writes
               nothing, and saying so is the honest answer rather than inventing
               work to look busy. */
            if (scope === "never_chose") {
                return res.status(200).json({
                    success: true,
                    message: "This applies to everyone who has not chosen for themselves. Nobody's record was changed.",
                    data: { changed: 0, unchanged: 0, skipped: 0, already_run: false, fields: [] },
                });
            }
            /* The fields, re-decided here. The browser's list is a request, not
               an instruction. */
            const fields = requested.filter(pushableField);
            const rows = Array.isArray(body.people) ? body.people : [];
            if (fields.length === 0 || rows.length === 0) {
                return res.status(200).json({
                    success: true,
                    message: "There was nothing to change.",
                    data: { changed: 0, unchanged: 0, skipped: 0, already_run: rows.length > 0, fields },
                });
            }
            let companyPolicy = null;
            try {
                companyPolicy = yield CompanyPolicyService_1.default.readPolicy(auth);
            }
            catch (policyError) {
                return res.status(503).json({
                    success: false,
                    message: "Could not read your company's rules, so nobody was changed. Try again.",
                });
            }
            const companySettings = companyPolicy && companyPolicy.source !== "none" ? companyPolicy.settings : null;
            const companyLocked = settingsResolver.lockedFieldsIn(companySettings);
            let changed = 0;
            let unchanged = 0;
            let skipped = 0;
            const written = [];
            const transaction = dryRun ? null : yield database_1.sequelize.transaction();
            try {
                for (const row of rows) {
                    const uuid = String((row && row.uuid) || "").trim();
                    if (!uuid) {
                        skipped += 1;
                        continue;
                    }
                    const wanted = parse(row && row.settings);
                    /* Scoped to the caller's own company. A uuid from another
                       tenant simply is not found. */
                    const stored = yield User_1.default.findOne(Object.assign({ where: { uuid, company_uuid: auth.company_uuid }, attributes: ["uuid", "site_uuid", "settings"] }, (transaction ? { transaction } : {})));
                    if (!stored) {
                        skipped += 1;
                        continue;
                    }
                    /* A lock at a level OTHER than the one running this puts the
                       person out of reach. An office that has locked call
                       recording has said its people may not change it, and a
                       company push that moved them anyway would be overruling a
                       rule the company itself delegated. */
                    let officeLocked = [];
                    try {
                        const office = yield SitePolicyService_1.default.effective(auth.company_uuid, stored.site_uuid);
                        officeLocked = office && office.source !== "none"
                            ? settingsResolver.lockedFieldsIn(office.settings)
                            : [];
                    }
                    catch (officeError) {
                        /* Unknown is not "unlocked". A person whose office rules
                           cannot be read is left alone. */
                        skipped += 1;
                        continue;
                    }
                    const outOfReach = (level === "company" ? officeLocked : companyLocked);
                    const reachable = fields.filter((field) => outOfReach.indexOf(field) === -1);
                    if (reachable.length === 0) {
                        skipped += 1;
                        continue;
                    }
                    const current = parse(stored.settings);
                    const next = Object.assign({}, current);
                    let moved = false;
                    reachable.forEach((field) => {
                        const path = (settingsResolver.PERSON_PATHS[field].find((l) => l.column === "settings") || {}).path;
                        if (!path)
                            return;
                        const value = settingsResolver.readPath(wanted, path);
                        if (value === undefined)
                            return;
                        /* Rule flags describe the company's instruction and never
                           a person. */
                        const clean = settingsResolver.stripRuleFlags(value);
                        if (canonical(settingsResolver.readPath(current, path)) === canonical(clean))
                            return;
                        writePath(next, path, clean);
                        moved = true;
                    });
                    /* IDEMPOTENCE. Nothing moved means this person already holds
                       what the run would write, which is exactly the state a
                       second run of the same plan finds. */
                    if (!moved) {
                        unchanged += 1;
                        continue;
                    }
                    if (!dryRun) {
                        yield User_1.default.update({ settings: next }, { where: { uuid: stored.uuid }, transaction });
                    }
                    changed += 1;
                    written.push(stored.uuid);
                }
                if (transaction)
                    yield transaction.commit();
            }
            catch (error) {
                if (transaction) {
                    try {
                        yield transaction.rollback();
                    }
                    catch (rollbackError) { /* already closed */ }
                }
                return res.status(500).json({
                    success: false,
                    message: "Nobody was changed. Nothing was half done — you can run this again safely.",
                });
            }
            /* ONE entry per run, with the counts and the answer. Written after
               the commit so it records what happened rather than what was
               attempted. Never throws. */
            if (!dryRun && changed > 0) {
                yield AuditLogService_1.default.record({
                    company_uuid: auth.company_uuid,
                    actor_uuid: auth.uuid || null,
                    actor_role: auth.role || null,
                    acting_for_uuid: null,
                    client_ip: null,
                }, {
                    action: "company.apply_scope",
                    entity_type: "company",
                    entity_uuid: auth.company_uuid,
                    summary: `Applied ${fields.join(", ")} to ${changed} ${changed === 1 ? "person" : "people"} (${scope}).`,
                    changes: {
                        scope: { from: null, to: scope },
                        level: { from: null, to: level },
                        fields: { from: null, to: fields },
                        run_id: { from: null, to: runId || null },
                        people_changed: { from: null, to: changed },
                        people_unchanged: { from: null, to: unchanged },
                        people_skipped: { from: null, to: skipped },
                        people: { from: null, to: written },
                    },
                });
            }
            return res.status(200).json({
                success: true,
                message: dryRun
                    ? `${changed} ${changed === 1 ? "person" : "people"} would be changed.`
                    : changed === 0
                        ? "Everybody already had this. Nothing was changed."
                        : `${changed} ${changed === 1 ? "person" : "people"} changed.`,
                data: {
                    changed,
                    unchanged,
                    skipped,
                    /* True when the run found nothing left to do, which is what a
                       repeat of the same plan looks like. */
                    already_run: changed === 0 && unchanged > 0,
                    fields,
                },
            });
        });
    }
}
exports.CompanyApplyScopeController = CompanyApplyScopeController;
/* Clones only the nodes along the path, so nothing off it is touched. */
function writePath(target, path, value) {
    const parts = String(path).split(".");
    let node = target;
    for (let index = 0; index < parts.length - 1; index += 1) {
        const key = parts[index];
        node[key] = isPlainObject(node[key]) ? Object.assign({}, node[key]) : {};
        node = node[key];
    }
    node[parts[parts.length - 1]] = value;
}
exports.default = CompanyApplyScopeController;
