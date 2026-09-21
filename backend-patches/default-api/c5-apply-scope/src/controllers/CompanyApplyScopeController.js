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
 *  POST /api/company/apply-scope/undo — put back what an "everyone" run overwrote.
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
 * THE REQUEST NAMES A RULE. IT NEVER CARRIES ONE.     (RE-AUDIT R-5, HIGH)
 *
 * The first version of this endpoint re-decided which FIELDS a run could touch
 * and then wrote the VALUE the browser had sent. The re-auditor pushed
 * `{automatic:{value:"none"}, sneaked:"yes"}` onto a colleague's record, invented
 * key and all, while the company's own record said `{value:"all",enabled:true}`.
 * That made it a general "write these settings onto these people" primitive for
 * any administrator.
 *
 * So the body now names only: the level, the office when the level is an office,
 * ONE feature key, the choice, whether it is a dry run, and the counts the admin
 * was shown. Everything else is derived here:
 *
 *   - the value comes from re-reading the stored company or office rule;
 *   - the field list comes from the feature table, not from the request;
 *   - an unknown key, a person-only feature, or a feature the level may not
 *     govern is 422;
 *   - ANY body key this contract does not name is 422. A request that carries a
 *     settings blob is refused rather than quietly ignored, so an old browser
 *     fails loudly instead of appearing to work.
 *
 * -----------------------------------------------------------------------------
 * THE SERVER BUILDS THE TARGET SET.                   (RE-AUDIT R-4, HIGH)
 *
 * `people[]` is gone. It was scoped to `company_uuid` and nothing else, so an
 * office admin whose own site was A ran an `office` push and changed a person in
 * site B, and the response counted them as changed.
 *
 *   company-level run   only the account owner or a company-wide administrator
 *                       may run one, and it covers the whole company.
 *   office-level run    covers people whose HOME OFFICE is that office, and only
 *                       if the caller's own admin scope reaches that office.
 *   an empty scope      covers nobody. It is a refusal, not an empty run.
 *   no office at all    a person with no `site_uuid` is never swept into an
 *                       office run, whatever else matches.
 *
 * The scope comes from `AdminScopeService.scopeFilterFor`, which the role-scope
 * packages ship and which already answers exactly this question. Where that
 * service is not installed, `callerScope` falls back to reading the caller's own
 * stored `settings.admin_scope` and DENIES what it cannot prove. It never
 * guesses in the permissive direction.
 *
 * -----------------------------------------------------------------------------
 * "EVERYONE" CAN BE UNDONE.                           (RE-AUDIT R-6)
 *
 * "Everyone" is the one answer of the three that destroys something: it
 * overwrites a choice a person made deliberately. Every `from` in the old audit
 * entry was `null` by construction, so afterwards there was no record of what
 * that choice had been.
 *
 * Each run now snapshots, per person, the value they held before. It goes into
 * `apply_scope_runs` when that table exists (the additive migration ships beside
 * this file and has NOT been run anywhere), and into the audit entry as well.
 * The audit copy is redacted through the platform's own `redactAuditValue`, so a
 * feature whose name matches the secret pattern — `voicemail_pin` does — reads
 * `[hidden]` there. That is the reason the table is the real store and the audit
 * entry is the readable record, not a redundancy.
 *
 * `POST /apply-scope/undo {run_id}` restores exactly those people whose CURRENT
 * value is still what the run wrote. Anyone who has since chosen again is
 * reported as "changed since — left alone" and is not touched. Same guards, same
 * transaction, its own audit entry.
 *
 * -----------------------------------------------------------------------------
 * THE COUNT IS THE NUMBER THAT WILL BE WRITTEN.       (RE-AUDIT R-8)
 *
 * The live count included people who cannot act on it: on 181 that was 11 of
 * 150 — 9 inactive, 1 suspended, 1 invited and never accepted. The admin was
 * asked to type that inflated number to confirm.
 *
 * The count is now what will actually be WRITTEN. People who are excluded are
 * reported separately and by reason, so the screen can say "3 invited people
 * will follow this when they join" instead of counting them as changed. And the
 * server re-counts for itself: if its own number differs from the `expected` the
 * admin typed against, the run is refused with 409 rather than doing something
 * other than what was approved.
 *
 * -----------------------------------------------------------------------------
 * THE COUNTS DO NOT LIE.                              (RE-AUDIT R-7)
 *
 * `skipped` used to be one bucket for "does not exist", "another tenant" and "an
 * office lock holds them". It is now split by reason. And `already_run` used to
 * come back `true` from the nothing-to-do path, having looked at nobody; it is
 * now only true when the run really did examine people and found every one of
 * them already holding the value.
 *
 * -----------------------------------------------------------------------------
 * UNCHANGED FROM THE FIRST VERSION, AND STILL TRUE
 *
 * TRANSACTIONAL   one sequelize transaction per run.
 * IDEMPOTENT      by CONTENT. A person already holding the value is unchanged.
 * AUDITED         one entry per run. `AuditLogService.record` never throws.
 * DRY RUN         writes nothing, records nothing, returns the same counts.
 *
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
/* The whole contract. A key not on this list is a 422, which is what makes "the
   request carries no value" checkable rather than asserted. */
const ALLOWED_BODY_KEYS = ["level", "office_uuid", "feature", "scope", "dry_run", "run_id", "expected"];
const UNDO_BODY_KEYS = ["run_id", "dry_run"];
/* Statuses a written value would actually reach. Anything else is reported in
   its own bucket instead of being counted as a person who will follow the rule. */
const WRITABLE_STATUS = ["ACTIVE"];
const EXCLUDED_REASONS = {
    PENDING: "invited",
    INVITED: "invited",
    SUSPENDED: "suspended",
    INACTIVE: "inactive",
};
/* Optional on any given box: the role-scope packages install it, the migration
   below creates the table, and the redaction helper is only on newer bundles.
   Each one is asked for once and its absence is handled, never assumed away. */
/* Each `require` is written out in full rather than behind a variable, so a
   bundler, a mirror or a reader's grep can all see what this file depends on.
   A dependency only a runtime string knows about is a dependency nobody can
   check. */
const attempt = (load) => {
    try {
        return load();
    }
    catch (error) {
        return null;
    }
};
const AdminScope = attempt(() => require("../services/AdminScopeService"));
const AdminScopeService = AdminScope ? (AdminScope.default || AdminScope) : null;
const ApplyScopeRunModule = attempt(() => require("../models/ApplyScopeRun"));
const ApplyScopeRun = ApplyScopeRunModule ? (ApplyScopeRunModule.default || ApplyScopeRunModule) : null;
const redaction = attempt(() => require("../helpers/auditRedaction"));
const redactAuditValue = redaction && typeof redaction.redactAuditValue === "function"
    ? redaction.redactAuditValue
    : (value) => value;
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
const text = (value) => String(value === null || value === undefined ? "" : value).trim();
/* Where this feature lives on a person's `settings`. The table answers, not the
   caller: this is the half of R-5 the first version already had right. */
const settingsPathFor = (feature) => {
    const locations = settingsResolver.PERSON_PATHS[feature];
    if (!locations)
        return null;
    const home = locations.find((location) => location.column === "settings");
    return home && home.path ? home.path : null;
};
/* THE CALLER'S REACH. `AdminScopeService` when it is installed, and a deny-first
   reading of the caller's own stored scope when it is not. Returns one of:
     { kind: "all" }                    the owner or a company-wide administrator
     { kind: "sites", siteUuids: [..] } a location administrator
     { kind: "none" }                   covers nobody: always a refusal here */
const callerScope = (auth) => __awaiter(void 0, void 0, void 0, function* () {
    if (AdminScopeService && typeof AdminScopeService.scopeFilterFor === "function") {
        const answer = yield AdminScopeService.scopeFilterFor(auth);
        const filter = (answer && answer.filter) || {};
        if (filter.kind === "all")
            return { kind: "all", source: "AdminScopeService" };
        if (filter.kind === "sites")
            return { kind: "sites", siteUuids: filter.site_uuids || [], source: "AdminScopeService" };
        /* "users" is a group administrator: they reach named people, which is not
           the same shape as an office and is not enough to run one. */
        return { kind: "none", source: "AdminScopeService" };
    }
    /* THE SEAM. No scope service on this box. Read what the caller's own record
       says and refuse anything it does not positively support. */
    const own = parse(auth && auth.settings);
    const declared = isPlainObject(own.admin_scope) ? own.admin_scope : null;
    if (!declared)
        return { kind: "none", source: "seam: no scope recorded" };
    if (declared.level === "company")
        return { kind: "all", source: "seam: settings.admin_scope" };
    if (declared.level === "location" && Array.isArray(declared.site_uuids))
        return { kind: "sites", siteUuids: declared.site_uuids.map(text).filter(Boolean), source: "seam: settings.admin_scope" };
    return { kind: "none", source: "seam: scope covers nobody" };
});
const reaches = (scope, level, officeUuid) => {
    if (scope.kind === "all")
        return true;
    if (level === "company")
        return false;
    return scope.kind === "sites" && scope.siteUuids.indexOf(officeUuid) !== -1;
};
class CompanyApplyScopeController {
    /**
     * `POST /api/company/apply-scope`
     *
     * Body: { level, office_uuid?, feature, scope, dry_run?, run_id?, expected? }
     * and NOTHING else.
     */
    run(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const auth = req.auth || {};
            const body = req.body || {};
            const unknown = Object.keys(body).filter((key) => ALLOWED_BODY_KEYS.indexOf(key) === -1);
            if (unknown.length) {
                return res.status(422).json({
                    success: false,
                    message: `This request carries something it should not: ${unknown.join(", ")}. The rule is read from your company's own record, never from the browser.`,
                });
            }
            const scope = text(body.scope);
            const level = text(body.level) || "company";
            const feature = text(body.feature);
            const officeUuid = text(body.office_uuid);
            if (SCOPES.indexOf(scope) === -1)
                return res.status(400).json({ success: false, message: "Unknown choice." });
            if (LEVELS.indexOf(level) === -1)
                return res.status(400).json({ success: false, message: "Unknown level." });
            if (!auth.company_uuid)
                return res.status(401).json({ success: false, message: "Not signed in." });
            if (level === "office" && !officeUuid)
                return res.status(400).json({ success: false, message: "An office run has to name its office." });
            if (level === "company" && officeUuid)
                return res.status(422).json({ success: false, message: "A company run does not name an office." });
            const dryRun = body.dry_run === true;
            const runId = text(body.run_id);
            /* THE FEATURE, JUDGED BY THE TABLE. R-5. */
            const path = settingsPathFor(feature);
            if (!feature || !path) {
                return res.status(422).json({
                    success: false,
                    message: "That is not a rule this platform can apply to people.",
                });
            }
            if (typeof settingsResolver.isLockableAt === "function" && !settingsResolver.isLockableAt(feature, level)) {
                return res.status(422).json({
                    success: false,
                    message: `A ${level} rule cannot govern that setting.`,
                });
            }
            /* WHO MAY RUN THIS, AND OVER WHOM. R-4. */
            let reach;
            try {
                reach = yield callerScope(auth);
            }
            catch (scopeError) {
                return res.status(503).json({
                    success: false,
                    message: "Could not work out which people you administer, so nobody was changed. Try again.",
                });
            }
            if (!reaches(reach, level, officeUuid)) {
                return res.status(403).json({
                    success: false,
                    message: level === "company"
                        ? "Only the account owner or a company-wide administrator can apply a rule to the whole company."
                        : "That office is not one you administer.",
                });
            }
            /* THE MIDDLE ANSWER writes nothing, and saying so is the honest answer
               rather than inventing work to look busy. It is checked AFTER the
               guards above so that a caller who may not do this is told so
               whichever of the three they picked. */
            if (scope === "never_chose") {
                return res.status(200).json({
                    success: true,
                    message: "This applies to everyone who has not chosen for themselves. Nobody's record was changed.",
                    data: emptyOutcome(feature),
                });
            }
            /* THE VALUE, RE-READ FROM THE STORED RULE. R-5. */
            let rulePolicy = null;
            try {
                rulePolicy = level === "company"
                    ? yield CompanyPolicyService_1.default.readPolicy(auth)
                    : yield SitePolicyService_1.default.effective(auth.company_uuid, officeUuid);
            }
            catch (policyError) {
                return res.status(503).json({
                    success: false,
                    message: "Could not read your company's rules, so nobody was changed. Try again.",
                });
            }
            if (!rulePolicy || rulePolicy.source === "none") {
                return res.status(409).json({
                    success: false,
                    message: "There is no saved rule here to apply. Save it first, then choose who it applies to.",
                });
            }
            const ruleSettings = rulePolicy.settings;
            const derived = settingsResolver.readPath(ruleSettings, path);
            if (derived === undefined) {
                return res.status(409).json({
                    success: false,
                    message: "That rule holds no value to apply.",
                });
            }
            /* Rule flags describe the company's instruction and never a person. */
            const value = settingsResolver.stripRuleFlags(derived);
            const fields = [feature];
            /* The other level's lock puts a person out of reach: an office that has
               locked call recording has said its people may not change it, and a
               company push that moved them anyway would be overruling a rule the
               company itself delegated. */
            const companyLocked = level === "company"
                ? settingsResolver.lockedFieldsIn(ruleSettings)
                : yield lockedAtCompany(auth);
            /* THE TARGET SET, BUILT HERE. R-4. */
            let people;
            try {
                people = yield User_1.default.findAll({
                    where: targetWhere(auth, level, officeUuid, reach),
                    attributes: ["uuid", "site_uuid", "status", "settings"],
                });
            }
            catch (listError) {
                return res.status(503).json({
                    success: false,
                    message: "Could not read the people this would apply to, so nobody was changed. Try again.",
                });
            }
            const plan = yield planRun({
                people, level, officeUuid, feature, path, value, scope,
                companyLocked, auth,
            });
            /* R-8. The number the admin typed is the number that will be written,
               and the server proves its own arithmetic before writing anything. */
            if (body.expected !== undefined && body.expected !== null) {
                const expected = Number(isPlainObject(body.expected) ? body.expected.changed : body.expected);
                if (!Number.isFinite(expected) || expected !== plan.willChange.length) {
                    return res.status(409).json({
                        success: false,
                        message: `This has changed since you were shown it: ${plan.willChange.length} ${plan.willChange.length === 1 ? "person" : "people"} would be changed, not ${isPlainObject(body.expected) ? body.expected.changed : body.expected}. Look again before applying it.`,
                        data: outcomeOf(plan, fields, false),
                    });
                }
            }
            if (dryRun) {
                return res.status(200).json({
                    success: true,
                    message: `${plan.willChange.length} ${plan.willChange.length === 1 ? "person" : "people"} would be changed.`,
                    data: outcomeOf(plan, fields, false),
                });
            }
            const snapshot = [];
            const transaction = yield database_1.sequelize.transaction();
            try {
                for (const target of plan.willChange) {
                    yield User_1.default.update({ settings: target.next }, { where: { uuid: target.uuid }, transaction });
                    /* R-6. What they held BEFORE, per person, before it is gone. */
                    snapshot.push({ uuid: target.uuid, from: target.before, to: value });
                }
                yield writeRunSnapshot({
                    runId, auth, level, officeUuid, feature, path, scope, snapshot, transaction,
                });
                yield transaction.commit();
            }
            catch (error) {
                try {
                    yield transaction.rollback();
                }
                catch (rollbackError) { /* already closed */ }
                return res.status(500).json({
                    success: false,
                    message: "Nobody was changed. Nothing was half done — you can run this again safely.",
                });
            }
            if (snapshot.length > 0) {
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
                    summary: `Applied ${feature} to ${snapshot.length} ${snapshot.length === 1 ? "person" : "people"} (${scope}).`,
                    changes: Object.assign(auditCounts(plan, fields, scope, level, runId), {
                        /* R-6. Every `from` used to be null by construction. These
                           are the real prior values, redacted through the platform's
                           own rules — which means a feature whose name matches the
                           secret pattern reads `[hidden]` HERE and is recoverable
                           from `apply_scope_runs` instead. */
                        previous_values: { from: null, to: redactAuditValue(snapshot) },
                        undo: { from: null, to: runId ? `POST /api/company/apply-scope/undo {"run_id":"${runId}"}` : "no run_id was given, so this run cannot be undone by id" },
                    }),
                });
            }
            return res.status(200).json({
                success: true,
                message: snapshot.length === 0
                    ? "Everybody already had this. Nothing was changed."
                    : `${snapshot.length} ${snapshot.length === 1 ? "person" : "people"} changed.`,
                data: outcomeOf(plan, fields, true),
            });
        });
    }
    /**
     * `POST /api/company/apply-scope/undo`
     *
     * Body: { run_id } and nothing else. R-6.
     */
    undo(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const auth = req.auth || {};
            const body = req.body || {};
            const unknown = Object.keys(body).filter((key) => UNDO_BODY_KEYS.indexOf(key) === -1);
            if (unknown.length) {
                return res.status(422).json({
                    success: false,
                    message: `This request carries something it should not: ${unknown.join(", ")}.`,
                });
            }
            const runId = text(body.run_id);
            const dryRun = body.dry_run === true;
            if (!auth.company_uuid)
                return res.status(401).json({ success: false, message: "Not signed in." });
            if (!runId)
                return res.status(400).json({ success: false, message: "Which run should be undone?" });
            if (!ApplyScopeRun) {
                return res.status(503).json({
                    success: false,
                    message: "Undo is not available on this system yet: the record of what each run overwrote has not been installed.",
                });
            }
            let record;
            try {
                record = yield ApplyScopeRun.findOne({ where: { run_id: runId, company_uuid: auth.company_uuid } });
            }
            catch (readError) {
                return res.status(503).json({ success: false, message: "Could not read that run. Try again." });
            }
            if (!record)
                return res.status(404).json({ success: false, message: "There is no run with that name." });
            /* Same guards as the run it undoes. An office run may only be undone by
               somebody who still reaches that office. */
            let reach;
            try {
                reach = yield callerScope(auth);
            }
            catch (scopeError) {
                return res.status(503).json({ success: false, message: "Could not work out which people you administer." });
            }
            if (!reaches(reach, record.level, text(record.office_uuid))) {
                return res.status(403).json({
                    success: false,
                    message: record.level === "company"
                        ? "Only the account owner or a company-wide administrator can undo a company-wide run."
                        : "That office is not one you administer.",
                });
            }
            const snapshot = Array.isArray(record.snapshot) ? record.snapshot : parseList(record.snapshot);
            const path = settingsPathFor(text(record.feature));
            if (!path)
                return res.status(422).json({ success: false, message: "That run named a rule this platform no longer applies to people." });
            const restore = [];
            const changedSince = [];
            const gone = [];
            for (const entry of snapshot) {
                const uuid = text(entry && entry.uuid);
                if (!uuid)
                    continue;
                const stored = yield User_1.default.findOne({
                    where: { uuid, company_uuid: auth.company_uuid },
                    attributes: ["uuid", "settings"],
                });
                if (!stored) {
                    gone.push(uuid);
                    continue;
                }
                const current = parse(stored.settings);
                /* ONLY those whose current value is still what the run wrote.
                   Somebody who has chosen again since keeps their new choice — an
                   undo that overwrote it would be the same destruction the undo
                   exists to repair. */
                if (canonical(settingsResolver.readPath(current, path)) !== canonical(entry.to)) {
                    changedSince.push(uuid);
                    continue;
                }
                const next = Object.assign({}, current);
                if (entry.from === undefined || entry.from === null)
                    clearPath(next, path);
                else
                    writePath(next, path, entry.from);
                restore.push({ uuid, next, from: entry.from });
            }
            if (dryRun) {
                return res.status(200).json({
                    success: true,
                    message: `${restore.length} ${restore.length === 1 ? "person" : "people"} would be put back.`,
                    data: undoOutcome(restore, changedSince, gone, false),
                });
            }
            const transaction = yield database_1.sequelize.transaction();
            try {
                for (const target of restore) {
                    yield User_1.default.update({ settings: target.next }, { where: { uuid: target.uuid }, transaction });
                }
                yield ApplyScopeRun.update({ undone_at: new Date() }, { where: { run_id: runId, company_uuid: auth.company_uuid }, transaction });
                yield transaction.commit();
            }
            catch (error) {
                try {
                    yield transaction.rollback();
                }
                catch (rollbackError) { /* already closed */ }
                return res.status(500).json({
                    success: false,
                    message: "Nobody was put back. Nothing was half done — you can try again safely.",
                });
            }
            yield AuditLogService_1.default.record({
                company_uuid: auth.company_uuid,
                actor_uuid: auth.uuid || null,
                actor_role: auth.role || null,
                acting_for_uuid: null,
                client_ip: null,
            }, {
                action: "company.apply_scope.undo",
                entity_type: "company",
                entity_uuid: auth.company_uuid,
                summary: `Put back ${restore.length} ${restore.length === 1 ? "person" : "people"} from run ${runId}. ${changedSince.length} had chosen again since and were left alone.`,
                changes: {
                    run_id: { from: null, to: runId },
                    feature: { from: null, to: text(record.feature) },
                    people_restored: { from: null, to: restore.length },
                    people_changed_since: { from: null, to: changedSince.length },
                    people_gone: { from: null, to: gone.length },
                    restored: { from: null, to: redactAuditValue(restore.map((entry) => ({ uuid: entry.uuid, to: entry.from }))) },
                },
            });
            return res.status(200).json({
                success: true,
                message: `${restore.length} ${restore.length === 1 ? "person" : "people"} put back.`,
                data: undoOutcome(restore, changedSince, gone, true),
            });
        });
    }
}
exports.CompanyApplyScopeController = CompanyApplyScopeController;
/* ---- the planning half, kept out of the request handler ------------------ */

/* The where clause for the target set. Never a list from the browser. R-4. */
function targetWhere(auth, level, officeUuid, reach) {
    const where = { company_uuid: auth.company_uuid };
    if (level === "office") {
        /* A person with no office is never swept into an office run: an exact
           match on the office uuid cannot be satisfied by NULL. */
        where.site_uuid = officeUuid;
    }
    else if (reach.kind === "sites") {
        /* Unreachable today — a company run demands `all` — but if that ever
           changes, the narrowing travels with it rather than being forgotten. */
        where.site_uuid = reach.siteUuids;
    }
    return where;
}

/* The company's locked fields, for an OFFICE run. A company lock beats an office
   push, the same way an office lock beats a company one. */
function lockedAtCompany(auth) {
    return __awaiter(this, void 0, void 0, function* () {
        try {
            const policy = yield CompanyPolicyService_1.default.readPolicy(auth);
            return policy && policy.source !== "none" ? settingsResolver.lockedFieldsIn(policy.settings) : [];
        }
        catch (error) {
            /* Unknown is not "unlocked". Nobody is reachable if this cannot be read. */
            return null;
        }
    });
}

/* Decides, for every person in the target set, which bucket they fall in. The
   buckets are separate because R-7 found them conflated. */
function planRun(input) {
    return __awaiter(this, void 0, void 0, function* () {
        const plan = {
            willChange: [],
            alreadyHeld: [],
            excluded: { invited: [], suspended: [], inactive: [], other: [] },
            lockedElsewhere: [],
            pinnedOnly: [],
            noOfficeRule: [],
        };
        const outOfReach = input.companyLocked === null ? null : input.companyLocked;
        for (const person of input.people) {
            const uuid = text(person.uuid);
            if (!uuid)
                continue;
            /* R-8. Somebody a write cannot reach is not somebody the rule "applies
               to". They are named in their own bucket so the screen can say what
               will happen to them instead of counting them as changed. */
            const status = text(person.status).toUpperCase() || "ACTIVE";
            if (WRITABLE_STATUS.indexOf(status) === -1) {
                const reason = EXCLUDED_REASONS[status] || "other";
                plan.excluded[reason].push(uuid);
                continue;
            }
            /* R-7. "An office lock holds them" is its own answer, not a `skipped`. */
            if (outOfReach === null) {
                plan.lockedElsewhere.push(uuid);
                continue;
            }
            let held = outOfReach;
            if (input.level === "company") {
                try {
                    const office = yield SitePolicyService_1.default.effective(person.company_uuid || null, person.site_uuid);
                    held = office && office.source !== "none"
                        ? settingsResolver.lockedFieldsIn(office.settings)
                        : [];
                }
                catch (officeError) {
                    /* Unknown is not "unlocked". */
                    plan.lockedElsewhere.push(uuid);
                    continue;
                }
            }
            if (held.indexOf(input.feature) !== -1) {
                plan.lockedElsewhere.push(uuid);
                continue;
            }
            const current = parse(person.settings);
            const before = settingsResolver.readPath(current, input.path);
            if (canonical(before) === canonical(input.value)) {
                plan.alreadyHeld.push(uuid);
                continue;
            }
            /* "New people" pins the rule for anybody created after it: nothing is
               written to anybody who already exists. Everyone in the set is
               therefore reported, and nobody is changed. */
            if (input.scope === "new_people") {
                plan.pinnedOnly.push(uuid);
                continue;
            }
            const next = Object.assign({}, current);
            writePath(next, input.path, input.value);
            plan.willChange.push({ uuid, next, before: before === undefined ? null : before });
        }
        return plan;
    });
}

function emptyOutcome(feature) {
    return {
        changed: 0,
        unchanged: 0,
        already_run: false,
        fields: [feature],
        will_change: [],
        already_held: 0,
        locked_elsewhere: 0,
        pinned_only: 0,
        excluded: { invited: 0, suspended: 0, inactive: 0, other: 0 },
        excluded_note: null,
    };
}

/* R-7 and R-8. Every number here describes the company, not a list the browser
   sent, and each reason has its own bucket. */
function outcomeOf(plan, fields, written) {
    const excluded = {
        invited: plan.excluded.invited.length,
        suspended: plan.excluded.suspended.length,
        inactive: plan.excluded.inactive.length,
        other: plan.excluded.other.length,
    };
    const notes = [];
    if (excluded.invited)
        notes.push(`${excluded.invited} invited ${excluded.invited === 1 ? "person" : "people"} will follow this when they join`);
    if (excluded.suspended)
        notes.push(`${excluded.suspended} suspended ${excluded.suspended === 1 ? "person is" : "people are"} not included`);
    if (excluded.inactive)
        notes.push(`${excluded.inactive} inactive ${excluded.inactive === 1 ? "person is" : "people are"} not included`);
    const examined = plan.willChange.length + plan.alreadyHeld.length + plan.lockedElsewhere.length + plan.pinnedOnly.length;
    return {
        changed: written ? plan.willChange.length : 0,
        would_change: plan.willChange.length,
        unchanged: plan.alreadyHeld.length,
        /* R-7. Only true when people really were examined and every one of them
           already held the value. The nothing-to-do path can no longer claim it. */
        already_run: examined > 0 && plan.willChange.length === 0 && plan.alreadyHeld.length > 0,
        fields,
        will_change: plan.willChange.map((entry) => entry.uuid),
        already_held: plan.alreadyHeld.length,
        locked_elsewhere: plan.lockedElsewhere.length,
        pinned_only: plan.pinnedOnly.length,
        excluded,
        excluded_note: notes.length ? notes.join(". ") + "." : null,
    };
}

function auditCounts(plan, fields, scope, level, runId) {
    return {
        scope: { from: null, to: scope },
        level: { from: null, to: level },
        fields: { from: null, to: fields },
        run_id: { from: null, to: runId || null },
        people_changed: { from: null, to: plan.willChange.length },
        people_unchanged: { from: null, to: plan.alreadyHeld.length },
        people_locked_elsewhere: { from: null, to: plan.lockedElsewhere.length },
        people_excluded: { from: null, to: plan.excluded.invited.length + plan.excluded.suspended.length + plan.excluded.inactive.length + plan.excluded.other.length },
        people: { from: null, to: plan.willChange.map((entry) => entry.uuid) },
    };
}

function undoOutcome(restore, changedSince, gone, written) {
    return {
        restored: written ? restore.length : 0,
        would_restore: restore.length,
        changed_since: changedSince.length,
        changed_since_uuids: changedSince,
        gone: gone.length,
        note: changedSince.length
            ? `${changedSince.length} ${changedSince.length === 1 ? "person has" : "people have"} chosen again since this ran, so they were left alone.`
            : null,
    };
}

/* R-6. The durable record of what a run overwrote. Silently absent until the
   migration beside this file is run, which it has not been anywhere — so the run
   still succeeds and `undo` says honestly that it cannot help yet. */
function writeRunSnapshot(input) {
    return __awaiter(this, void 0, void 0, function* () {
        if (!ApplyScopeRun || !input.runId || !input.snapshot.length)
            return false;
        try {
            yield ApplyScopeRun.create({
                run_id: input.runId,
                company_uuid: input.auth.company_uuid,
                actor_uuid: input.auth.uuid || null,
                level: input.level,
                office_uuid: input.officeUuid || null,
                feature: input.feature,
                settings_path: input.path,
                scope: input.scope,
                snapshot: input.snapshot,
                undone_at: null,
            }, { transaction: input.transaction });
            return true;
        }
        catch (error) {
            /* A snapshot that cannot be written must not lose the run: the audit
               entry still carries the redacted copy. Rethrown would roll back a
               change the admin asked for because the OPTIONAL table is missing. */
            return false;
        }
    });
}

function parseList(value) {
    if (Array.isArray(value))
        return value;
    if (typeof value !== "string")
        return [];
    try {
        const parsed = JSON.parse(value);
        return Array.isArray(parsed) ? parsed : [];
    }
    catch (error) {
        return [];
    }
}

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

/* Puts a person back to having made no choice at all, which is what `from: null`
   in a snapshot means. Deleting the key is not the same as writing null — the
   resolver reads a stored null as "no choice" but a screen that round-trips it
   would write it back, so the key goes. */
function clearPath(target, path) {
    const parts = String(path).split(".");
    let node = target;
    for (let index = 0; index < parts.length - 1; index += 1) {
        const key = parts[index];
        if (!isPlainObject(node[key]))
            return;
        node[key] = Object.assign({}, node[key]);
        node = node[key];
    }
    delete node[parts[parts.length - 1]];
}

exports.default = CompanyApplyScopeController;
