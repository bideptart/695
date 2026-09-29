#!/usr/bin/env python3
"""default-api dist - CA-Q16 fix / CA-B3: AuditLogService.record() stops
failing silently. Contract: docs/PROGRAM-BOARD.md rows CA-Q16, CA-B1, CA-B3.
Pattern copied from backend-patches/default-api/incall-audit/patch_incall_audit.py
(CA-B1's own reference implementation of the same report/enforce shape).

BASE. Pinned against the live bytes on 104.194.8.181, 24 Sep 2026, read via
`ssh mcm-api-new` (cat/md5sum only, nothing written there by this session).
services/AuditLogService.js is e0afc3c47e04da35de1d0fb1630e51fc - i.e. AFTER
CA-B1 Step 1 (incall-audit) already extended it. A pristine pre-CA-B1 file is
refused: apply backend-patches/default-api/incall-audit first.

WHAT THIS INSTALLS AND EDITS

  services/auditWriteCoverage.js     NEW. The hand-built inventory of every
                                      AWAITED call site of record() in the live
                                      dist (this package's README table 1 has
                                      the full inventory, awaited AND fire-and-
                                      forget). AuditLogService.js reads
                                      UNCOVERED_COUNT once at module load: if
                                      AUDIT_WRITE_FAILCLOSED=enforce is set but
                                      any awaited site is not covered, it logs
                                      one line and stays in report mode instead.

  services/AuditLogService.js        EDITED. record()'s catch keeps the
                                      existing `[AUDIT] failed` stderr line.
                                      Report mode (ships unset, or enforce
                                      requested with something uncovered) ADDS
                                      one structured JSON warn line
                                      "audit-write: report mode, would have
                                      refused {...}" and still returns null -
                                      every existing caller is unaffected.
                                      Enforce mode throws AuditWriteFailed
                                      (name, code:"audit-unavailable", the
                                      original message) instead of returning
                                      null. New static recordOrRefuse(actor,
                                      event, res): the one place an Express
                                      handler's awaited call converts that
                                      throw into 503 {message:"audit
                                      unavailable", code:"audit-unavailable"}
                                      - callers get an `undefined` sentinel
                                      back and must return immediately (the
                                      response is already sent).

  controllers/CompanyApplyScopeController.js  EDITED. Both awaited call sites
                                      (`run`'s apply and `undo`) now call
                                      recordOrRefuse(..., res) and stop on the
                                      undefined sentinel.

  controllers/IncallAuditController.js  EDITED. CA-B1's own awaited call site
                                      (recordIncallAudit) - same treatment.
                                      Report mode (the shipped default) is
                                      byte-for-byte the same OUTCOME as today
                                      (a null result still 500s "could not
                                      record the audit row"); only an operator
                                      who sets AUDIT_WRITE_FAILCLOSED=enforce
                                      sees the new 503 shape instead. Flagged
                                      for the Auditor: this is a CA-B1-owned,
                                      already-deployed file.

  middlewares/AuditTrail.js          EDITED. The C9 audit-outcome finish
                                      listener already wrote its row AFTER the
                                      response was sent, fire-and-forget
                                      (`void (() => ...)()`). Cannot become a
                                      503 (nothing left to refuse), so it stays
                                      fire-and-forget - the edit is `void` ->
                                      `.catch()`, so an enforce-mode refusal is
                                      alerted (report line, `unawaited:true`)
                                      instead of an unhandled rejection.

  services/inviteRevoke.js           EDITED. recordRevoke() is deliberately
                                      not awaited by its caller ("an audit
                                      table that is slow must not make revoke
                                      look broken" - the file's own comment).
                                      Same `void` -> `.catch()` treatment,
                                      alert-only, revoke's own timing unchanged.

  middlewares/AiRecapScopeGuard.js,
  middlewares/RecordingScopeGuard.js,
  middlewares/VoicemailScopeGuard.js EDITED. Each guard's recordRefusal()
                                      helper calls service.record(...) without
                                      awaiting it (best-effort, by the file's
                                      own comment). Same `.catch()` treatment.

NOT EDITED, on purpose - already safe. Five more awaited call sites each wrap
their own `await ...record(...)` in a try/catch that already swallows any
error and lets the write proceed (their own "never throws" / "the write went
ahead" design, predating this package):
  controllers/DID/DidController.js:291 (noteLockedCallerIdChange)
  services/governedWriteGuard.js:99 and :244 (noteGovernedOverwrite, noteRoutingRewrite)
  services/governedFieldGuard.js:221 (recordGovernedField)
  lib/c12/auditSeam.js:55 (recordC12)
An enforce-mode throw from any of these is caught locally and logged, exactly
as a DB error there already is today - unaffected by this package, still
fail-open BY THAT FILE'S OWN PRE-EXISTING DESIGN, not a CA-B3 regression.

DEFAULT MODE IS --check. It reads and writes nothing.

IDEMPOTENT. Every edit and the installed file is guarded by the marker
MCM_AUDIT_WRITE_FAILCLOSED_V1. A second run prints ALREADY APPLIED and leaves
every file byte-identical.

REFUSES rather than guesses: if an edited file's md5 is not the one this patch
was written against, it stops and says so (EXPECTED_PRE).

ROLLBACK
    python3 patch_audit_write_failclosed.py <root> --rollback            # report only
    python3 patch_audit_write_failclosed.py <root> --rollback --apply    # restore

Restores each edited file from the newest backup this script wrote beside it
(md5-verified against EXPECTED_PRE before it is trusted) and removes the
installed file. Refuses a backup it did not write.
"""

import hashlib
import glob
import os
import shutil
import subprocess
import sys
import time

MARKER = "MCM_AUDIT_WRITE_FAILCLOSED_V1"
HERE = os.path.dirname(os.path.abspath(__file__))

# md5 of each edited file as measured live on 104.194.8.181, 24 Sep 2026 (ssh
# mcm-api-new, cat + md5sum only - re-verified twice, identical both times).
EXPECTED_PRE = {
    "services/AuditLogService.js": "e0afc3c47e04da35de1d0fb1630e51fc",
    "controllers/CompanyApplyScopeController.js": "81a0a0ab0188f3605bb3d606e36633b1",
    "controllers/IncallAuditController.js": "af3a215a7f26b7c71702ec748d95fc27",
    "middlewares/AuditTrail.js": "8decce9835a2196d81dc320828b7248c",
    "services/inviteRevoke.js": "d02136e8f18a2b284b5c1a1965fa2dde",
    "middlewares/AiRecapScopeGuard.js": "8360bc764f24aa167ce7f20ba8c7a79e",
    "middlewares/RecordingScopeGuard.js": "fe44fac913bde7ed98a3226cab577a48",
    "middlewares/VoicemailScopeGuard.js": "ecf3d6da7fbb2d22e6adca5451ef2f0d",
}

INSTALL = {
    "services/auditWriteCoverage.js": os.path.join(HERE, "install", "services", "auditWriteCoverage.js"),
}

# ---------------------------------------------------------------- edits

AUDIT_LOG_SERVICE_EDITS = [
    ('/*MCM_AUDIT_OUTCOME_V1*/\nconst { normaliseOutcome, normaliseStatusCode } = require("../helpers/auditOutcome");\n', '/*MCM_AUDIT_OUTCOME_V1*/\nconst { normaliseOutcome, normaliseStatusCode } = require("../helpers/auditOutcome");\n/*MCM_AUDIT_WRITE_FAILCLOSED_V1 -- docs/PROGRAM-BOARD.md CA-Q16/CA-B3. record()\n   used to swallow every insert failure and return null with no other signal.\n   Report mode (ships unset) keeps that behaviour and adds one structured warn\n   line; AUDIT_WRITE_FAILCLOSED=enforce makes it throw AuditWriteFailed instead.\n   The coverage manifest below is the guard: enforce only takes effect once\n   every AWAITED caller in the live dist is proven safe against the throw (see\n   this package\'s README) - otherwise it logs once at load and stays report. */\nclass AuditWriteFailed extends Error {\n    constructor(message, details) {\n        super(message);\n        this.name = "AuditWriteFailed";\n        this.code = "audit-unavailable";\n        this.details = details || null;\n    }\n}\nlet __mcmCoverage;\ntry {\n    __mcmCoverage = require("./auditWriteCoverage");\n}\ncatch (error) {\n    __mcmCoverage = { UNCOVERED_COUNT: Infinity };\n}\nconst __mcmEnforceRequested = process.env.AUDIT_WRITE_FAILCLOSED === "enforce";\nconst __mcmUncoveredCount = __mcmCoverage.UNCOVERED_COUNT;\nconst MCM_AUDIT_WRITE_ENFORCE = __mcmEnforceRequested && __mcmUncoveredCount === 0;\nif (__mcmEnforceRequested && !MCM_AUDIT_WRITE_ENFORCE) {\n    console.error(`audit-write: enforce requested but ${__mcmUncoveredCount} awaited sites uncovered - staying in report mode`);\n}\n'),
    ('            catch (error) {\n                /* Loud, but not fatal to the caller. */\n                console.error(`[AUDIT] failed to record ${event.action} for company ${actor.company_uuid}: ${(_g = error === null || error === void 0 ? void 0 : error.message) !== null && _g !== void 0 ? _g : error}`);\n                /*MCM_INCALL_AUDIT_V1*/\n                return null;\n            }\n        });\n    }\n    static list(company_uuid_1) {\n', '            catch (error) {\n                /* Loud, but not fatal to the caller. */\n                console.error(`[AUDIT] failed to record ${event.action} for company ${actor.company_uuid}: ${(_g = error === null || error === void 0 ? void 0 : error.message) !== null && _g !== void 0 ? _g : error}`);\n                /*MCM_AUDIT_WRITE_FAILCLOSED_V1: report mode still returns null exactly\n                   as before (every existing caller is unaffected); enforce mode throws\n                   instead, and only once every awaited caller has been made safe against\n                   it (MCM_AUDIT_WRITE_ENFORCE, computed once at module load above). */\n                const __mcmDetails = {\n                    action: event.action,\n                    company_uuid: actor.company_uuid,\n                    entity_type: (event && event.entity_type) !== undefined && event.entity_type !== null ? event.entity_type : null,\n                    entity_uuid_len: (event && event.entity_uuid) ? String(event.entity_uuid).length : 0,\n                    error_code: (error && (error.code || (error.original && error.original.code) || (error.parent && error.parent.code))) || "unknown",\n                    error_message: String((error && error.message !== undefined && error.message !== null) ? error.message : (error || "")).slice(0, 200),\n                };\n                if (MCM_AUDIT_WRITE_ENFORCE) {\n                    throw new AuditWriteFailed(`audit write refused: ${__mcmDetails.error_message}`, __mcmDetails);\n                }\n                console.warn("audit-write: report mode, would have refused " + JSON.stringify(__mcmDetails));\n                return null;\n            }\n        });\n    }\n    /** Enforce-aware wrapper for an Express handler that awaits record(): on\n     *  success or report-mode failure it behaves exactly like record() (the\n     *  return value, including null, is unchanged). On an enforce-mode refusal\n     *  it sends 503 {message:"audit unavailable", code:"audit-unavailable"}\n     *  itself (once, guarded by res.headersSent) and resolves undefined, which\n     *  the caller must treat as "stop - a response has already been sent". */\n    static recordOrRefuse(actor, event, res) {\n        return AuditLogService.record(actor, event).catch((error) => {\n            if (!(error instanceof AuditWriteFailed))\n                throw error;\n            if (res && typeof res.status === "function" && !res.headersSent) {\n                res.status(503).json({ message: "audit unavailable", code: "audit-unavailable" });\n            }\n            return undefined;\n        });\n    }\n    static list(company_uuid_1) {\n'),
    ('exports.default = AuditLogService;\n', 'exports.default = AuditLogService;\n/*MCM_AUDIT_WRITE_FAILCLOSED_V1*/\nexports.AuditWriteFailed = AuditWriteFailed;\n'),
]

COMPANY_APPLY_SCOPE_EDITS = [
    ('yield AuditLogService_1.default.record({\n                    company_uuid: auth.company_uuid,\n                    actor_uuid: auth.uuid || null,\n                    actor_role: auth.role || null,\n                    acting_for_uuid: null,\n                    client_ip: null,\n                }, {\n                    action: "company.apply_scope",\n                    entity_type: "company",\n                    entity_uuid: auth.company_uuid,\n                    summary: `Applied ${feature} to ${snapshot.length} ${snapshot.length === 1 ? "person" : "people"} (${scope}).`,\n                    changes: Object.assign(auditCounts(plan, fields, scope, level, runId), {\n                        /* R-6. Every `from` used to be null by construction. These\n                           are the real prior values, redacted through the platform\'s\n                           own rules — which means a feature whose name matches the\n                           secret pattern reads `[hidden]` HERE and is recoverable\n                           from `apply_scope_runs` instead. */\n                        previous_values: { from: null, to: redactAuditValue(snapshot) },\n                        undo: { from: null, to: runId ? `POST /api/company/apply-scope/undo {"run_id":"${runId}"}` : "no run_id was given, so this run cannot be undone by id" },\n                    }),\n                });\n            }\n', 'const mcmAuditResult = yield AuditLogService_1.default.recordOrRefuse({\n                    company_uuid: auth.company_uuid,\n                    actor_uuid: auth.uuid || null,\n                    actor_role: auth.role || null,\n                    acting_for_uuid: null,\n                    client_ip: null,\n                }, {\n                    action: "company.apply_scope",\n                    entity_type: "company",\n                    entity_uuid: auth.company_uuid,\n                    summary: `Applied ${feature} to ${snapshot.length} ${snapshot.length === 1 ? "person" : "people"} (${scope}).`,\n                    changes: Object.assign(auditCounts(plan, fields, scope, level, runId), {\n                        /* R-6. Every `from` used to be null by construction. These\n                           are the real prior values, redacted through the platform\'s\n                           own rules — which means a feature whose name matches the\n                           secret pattern reads `[hidden]` HERE and is recoverable\n                           from `apply_scope_runs` instead. */\n                        previous_values: { from: null, to: redactAuditValue(snapshot) },\n                        undo: { from: null, to: runId ? `POST /api/company/apply-scope/undo {"run_id":"${runId}"}` : "no run_id was given, so this run cannot be undone by id" },\n                    }),\n                }, res);\n                /*MCM_AUDIT_WRITE_FAILCLOSED_V1: recordOrRefuse already sent 503 when enforce refused this write.*/\n                if (mcmAuditResult === undefined)\n                    return;\n            }\n'),
    ('yield AuditLogService_1.default.record({\n                company_uuid: auth.company_uuid,\n                actor_uuid: auth.uuid || null,\n                actor_role: auth.role || null,\n                acting_for_uuid: null,\n                client_ip: null,\n            }, {\n                action: "company.apply_scope.undo",\n                entity_type: "company",\n                entity_uuid: auth.company_uuid,\n                summary: `Put back ${restore.length} ${restore.length === 1 ? "person" : "people"} from run ${runId}. ${changedSince.length} had chosen again since and were left alone.`,\n                changes: {\n                    run_id: { from: null, to: runId },\n                    feature: { from: null, to: text(record.feature) },\n                    people_restored: { from: null, to: restore.length },\n                    people_changed_since: { from: null, to: changedSince.length },\n                    people_gone: { from: null, to: gone.length },\n                    restored: { from: null, to: redactAuditValue(restore.map((entry) => ({ uuid: entry.uuid, to: entry.from }))) },\n                },\n            });', 'const mcmAuditResult = yield AuditLogService_1.default.recordOrRefuse({\n                company_uuid: auth.company_uuid,\n                actor_uuid: auth.uuid || null,\n                actor_role: auth.role || null,\n                acting_for_uuid: null,\n                client_ip: null,\n            }, {\n                action: "company.apply_scope.undo",\n                entity_type: "company",\n                entity_uuid: auth.company_uuid,\n                summary: `Put back ${restore.length} ${restore.length === 1 ? "person" : "people"} from run ${runId}. ${changedSince.length} had chosen again since and were left alone.`,\n                changes: {\n                    run_id: { from: null, to: runId },\n                    feature: { from: null, to: text(record.feature) },\n                    people_restored: { from: null, to: restore.length },\n                    people_changed_since: { from: null, to: changedSince.length },\n                    people_gone: { from: null, to: gone.length },\n                    restored: { from: null, to: redactAuditValue(restore.map((entry) => ({ uuid: entry.uuid, to: entry.from }))) },\n                },\n            }, res);\n            /*MCM_AUDIT_WRITE_FAILCLOSED_V1: recordOrRefuse already sent 503 when enforce refused this write.*/\n            if (mcmAuditResult === undefined)\n                return;'),
]

INCALL_AUDIT_CONTROLLER_EDITS = [
    ('    const result = await AuditLogService_1.default.record(\n        { company_uuid, actor_uuid: actor_uuid || null, actor_extension, domain, client_ip: req.ip || null },\n        { audit_uuid, action, entity_type, entity_uuid, outcome, meta, refusal_code },\n    );\n    if (!result || !result.audit_id) {\n        return sendError(res, "could not record the audit row", null, 500);\n    }\n', '    const result = await AuditLogService_1.default.recordOrRefuse(\n        { company_uuid, actor_uuid: actor_uuid || null, actor_extension, domain, client_ip: req.ip || null },\n        { audit_uuid, action, entity_type, entity_uuid, outcome, meta, refusal_code },\n        res,\n    );\n    /*MCM_AUDIT_WRITE_FAILCLOSED_V1: recordOrRefuse already sent 503 when enforce refused this write.*/\n    if (result === undefined) return;\n    if (!result || !result.audit_id) {\n        return sendError(res, "could not record the audit row", null, 500);\n    }\n'),
]

AUDIT_TRAIL_EDITS = [
    ('            void (() => __awaiter(void 0, void 0, void 0, function* () {\n                var _a, _b, _c;\n                let clientIp = null;\n                try {\n                    clientIp = yield CommonHelper_1.default.getClientIp(req);\n                }\n                catch (_d) {\n                    clientIp = null;\n                }\n                yield AuditLogService_1.default.record({\n                    company_uuid: auth.company_uuid,\n                    actor_uuid: (_a = auth.uuid) !== null && _a !== void 0 ? _a : null,\n                    actor_role: (_b = auth.role) !== null && _b !== void 0 ? _b : null,\n                    acting_for_uuid: null,\n                    client_ip: clientIp,\n                }, {\n                    action: rule.action,\n                    entity_type: (_c = rule.entity_type) !== null && _c !== void 0 ? _c : null,\n                    entity_uuid: entityUuid,\n                    summary: String(summary).slice(0, 255),\n                    changes: Object.keys(changes).length ? changes : null,\n                    /*MCM_AUDIT_OUTCOME_V1*/\n                    outcome: decision.outcome,\n                    status_code: res.statusCode,\n                });\n            }))();\n', '            /*MCM_AUDIT_WRITE_FAILCLOSED_V1: fire-and-forget by design (the response\n               is already gone by res.on(\'finish\')) - a .catch() replaces the old\n               `void`, so an enforce-mode refusal is alerted, never an unhandled\n               rejection that would take the whole process down with it. */\n            (() => __awaiter(void 0, void 0, void 0, function* () {\n                var _a, _b, _c;\n                let clientIp = null;\n                try {\n                    clientIp = yield CommonHelper_1.default.getClientIp(req);\n                }\n                catch (_d) {\n                    clientIp = null;\n                }\n                yield AuditLogService_1.default.record({\n                    company_uuid: auth.company_uuid,\n                    actor_uuid: (_a = auth.uuid) !== null && _a !== void 0 ? _a : null,\n                    actor_role: (_b = auth.role) !== null && _b !== void 0 ? _b : null,\n                    acting_for_uuid: null,\n                    client_ip: clientIp,\n                }, {\n                    action: rule.action,\n                    entity_type: (_c = rule.entity_type) !== null && _c !== void 0 ? _c : null,\n                    entity_uuid: entityUuid,\n                    summary: String(summary).slice(0, 255),\n                    changes: Object.keys(changes).length ? changes : null,\n                    /*MCM_AUDIT_OUTCOME_V1*/\n                    outcome: decision.outcome,\n                    status_code: res.statusCode,\n                });\n            }))().catch((error) => {\n                console.warn("audit-write: report mode, would have refused " + JSON.stringify(Object.assign({}, (error && error.details) || {}, { unawaited: true })));\n            });\n'),
]

INVITE_REVOKE_EDITS = [
    ('        void (0, exports.recordRevoke)(req, auth, result);\n', '        /*MCM_AUDIT_WRITE_FAILCLOSED_V1: still fire-and-forget by design (see the\n           comment above) - the .catch() only stops an enforce-mode refusal from\n           becoming an unhandled rejection; it does not make revoke wait. */\n        (0, exports.recordRevoke)(req, auth, result).catch((error) => {\n            console.warn("audit-write: report mode, would have refused " + JSON.stringify(Object.assign({}, (error && error.details) || {}, { unawaited: true })));\n        });\n'),
]

AI_RECAP_SCOPE_GUARD_EDITS = [
    ('        service.record({\n            company_uuid: str(auth.company_uuid),\n            user_uuid: str(auth.uuid),\n            action: action,\n            entity_type: "call_recap",\n            entity_uuid: entity,\n            outcome: "failure",\n            status_code: 403,\n            summary: "Refused " + action + " of the recap for call " + entity,\n        });\n', '        /*MCM_AUDIT_WRITE_FAILCLOSED_V1*/\n        service.record({\n            company_uuid: str(auth.company_uuid),\n            user_uuid: str(auth.uuid),\n            action: action,\n            entity_type: "call_recap",\n            entity_uuid: entity,\n            outcome: "failure",\n            status_code: 403,\n            summary: "Refused " + action + " of the recap for call " + entity,\n        }).catch(function (error) {\n            console.warn("audit-write: report mode, would have refused " + JSON.stringify(Object.assign({}, (error && error.details) || {}, { unawaited: true })));\n        });\n'),
]

RECORDING_SCOPE_GUARD_EDITS = [
    ('        service.record({\n            company_uuid: str(auth.company_uuid),\n            user_uuid: str(auth.uuid),\n            action: action,\n            entity_type: "recording",\n            entity_uuid: entity,\n            outcome: "failure",\n            status_code: 403,\n            summary: "Refused " + action + " of " + entity,\n        });\n', '        /*MCM_AUDIT_WRITE_FAILCLOSED_V1*/\n        service.record({\n            company_uuid: str(auth.company_uuid),\n            user_uuid: str(auth.uuid),\n            action: action,\n            entity_type: "recording",\n            entity_uuid: entity,\n            outcome: "failure",\n            status_code: 403,\n            summary: "Refused " + action + " of " + entity,\n        }).catch(function (error) {\n            console.warn("audit-write: report mode, would have refused " + JSON.stringify(Object.assign({}, (error && error.details) || {}, { unawaited: true })));\n        });\n'),
]

VOICEMAIL_SCOPE_GUARD_EDITS = [
    ('        service.record({\n            company_uuid: str(auth.company_uuid),\n            user_uuid: str(auth.uuid),\n            action: action,\n            entity_type: "voicemail",\n            entity_uuid: entity,\n            outcome: "failure",\n            status_code: 403,\n            summary: "Refused " + action + " of voicemail " + entity,\n        });\n', '        /*MCM_AUDIT_WRITE_FAILCLOSED_V1*/\n        service.record({\n            company_uuid: str(auth.company_uuid),\n            user_uuid: str(auth.uuid),\n            action: action,\n            entity_type: "voicemail",\n            entity_uuid: entity,\n            outcome: "failure",\n            status_code: 403,\n            summary: "Refused " + action + " of voicemail " + entity,\n        }).catch(function (error) {\n            console.warn("audit-write: report mode, would have refused " + JSON.stringify(Object.assign({}, (error && error.details) || {}, { unawaited: true })));\n        });\n'),
]

EDITS = {
    "services/AuditLogService.js": AUDIT_LOG_SERVICE_EDITS,
    "controllers/CompanyApplyScopeController.js": COMPANY_APPLY_SCOPE_EDITS,
    "controllers/IncallAuditController.js": INCALL_AUDIT_CONTROLLER_EDITS,
    "middlewares/AuditTrail.js": AUDIT_TRAIL_EDITS,
    "services/inviteRevoke.js": INVITE_REVOKE_EDITS,
    "middlewares/AiRecapScopeGuard.js": AI_RECAP_SCOPE_GUARD_EDITS,
    "middlewares/RecordingScopeGuard.js": RECORDING_SCOPE_GUARD_EDITS,
    "middlewares/VoicemailScopeGuard.js": VOICEMAIL_SCOPE_GUARD_EDITS,
}

# --------------------------------------------------------------- mechanics


def md5(path):
    return hashlib.md5(open(path, "rb").read()).hexdigest()


def say(*parts):
    print(" ".join(str(p) for p in parts))


def node_check(path):
    if not path.endswith(".js"):
        return True, "not JavaScript"
    try:
        done = subprocess.run(["node", "--check", path], capture_output=True, text=True, timeout=60)
    except FileNotFoundError:
        return False, "node is not on PATH"
    if done.returncode != 0:
        return False, (done.stderr or done.stdout).strip()[:600]
    return True, "parses"


def do_check(root):
    ok = True
    for rel, pre in EXPECTED_PRE.items():
        path = os.path.join(root, rel)
        if not os.path.isfile(path):
            say("REFUSED", rel, "does not exist under", root)
            ok = False
            continue
        now = md5(path)
        text = open(path, encoding="utf8").read()
        if MARKER in text:
            say("OK", "ALREADY APPLIED:", rel, "carries", MARKER)
            continue
        if now != pre:
            say("REFUSED", rel, "is md5", now, "expected", pre,
                "- not the file this patch was written for")
            ok = False
            continue
        for old, new in EDITS[rel]:
            if text.count(old) != 1:
                say("REFUSED", rel, "anchor not found exactly once (found %d)" % text.count(old))
                ok = False
        say("WOULD EDIT", rel, "  md5", now)
    for rel, src in INSTALL.items():
        if not os.path.isfile(src):
            say("REFUSED", "install source missing:", src)
            ok = False
            continue
        dest = os.path.join(root, rel)
        if os.path.isfile(dest):
            if MARKER in open(dest, encoding="utf8", errors="replace").read():
                say("OK", "ALREADY INSTALLED:", rel)
            else:
                say("REFUSED", rel, "exists and is not ours. Not overwriting.")
                ok = False
        else:
            say("WOULD INSTALL", rel)
    if ok:
        say("CHECK ONLY: nothing written.")
    return 0 if ok else 3


def do_apply(root):
    stamp = time.strftime("%Y%m%d-%H%M%S")
    for rel, pre in EXPECTED_PRE.items():
        path = os.path.join(root, rel)
        if not os.path.isfile(path):
            say("REFUSED", rel, "does not exist under", root)
            return 3
        text = open(path, encoding="utf8").read()
        if MARKER in text:
            continue
        now = md5(path)
        if now != pre:
            say("REFUSED", rel, "is md5", now, "expected", pre)
            return 3
        for old, new in EDITS[rel]:
            if text.count(old) != 1:
                say("REFUSED", rel, "anchor not found exactly once (found %d)" % text.count(old))
                return 3
    for rel, src in INSTALL.items():
        if not os.path.isfile(src):
            say("REFUSED", "install source missing:", src)
            return 3
        dest = os.path.join(root, rel)
        if os.path.isfile(dest) and MARKER not in open(dest, encoding="utf8", errors="replace").read():
            say("REFUSED", rel, "exists and is not ours. Not overwriting.")
            return 3

    # ---- install ----------------------------------------------------------
    for rel, src in INSTALL.items():
        dest = os.path.join(root, rel)
        if os.path.isfile(dest) and MARKER in open(dest, encoding="utf8", errors="replace").read():
            say("OK", "ALREADY INSTALLED:", rel)
            continue
        os.makedirs(os.path.dirname(dest) or ".", exist_ok=True)
        shutil.copy2(src, dest)
        ok, why = node_check(dest)
        if not ok:
            os.remove(dest)
            say("FAILED", "node --check refused", rel, "- removed:", why)
            return 4
        say("INSTALLED", rel, " md5", md5(dest), "(%s)" % why)

    # ---- edit ---------------------------------------------------------------
    for rel in EXPECTED_PRE:
        path = os.path.join(root, rel)
        text = open(path, encoding="utf8").read()
        if MARKER in text:
            say("OK", "ALREADY APPLIED:", rel)
            continue
        before = md5(path)
        backup = "%s.bak-%s-%s" % (path, MARKER, stamp)
        shutil.copy2(path, backup)
        if md5(backup) != before:
            os.remove(backup)
            say("FAILED", "backup of", rel, "did not come back byte-identical")
            return 4
        out = text
        for old, new in EDITS[rel]:
            if out.count(old) != 1:
                shutil.copy2(backup, path)
                say("FAILED", rel, "anchor moved mid-run. Restored.")
                return 4
            out = out.replace(old, new)
        with open(path, "w", encoding="utf8") as fh:
            fh.write(out)
        ok, why = node_check(path)
        if not ok or MARKER not in out:
            shutil.copy2(backup, path)
            say("FAILED", rel, "refused, restored:", why)
            return 4
        say("APPLIED", rel, " ", before, "->", md5(path), "(%s)" % why)
        say("BACKUP", os.path.basename(backup))
    return 0


def accept_md5_values():
    # CA-Q13: every --accept-md5 on the command line, so two overrides can be named at once.
    out, argv = set(), sys.argv[1:]
    for i, a in enumerate(argv):
        if a == "--accept-md5" and i + 1 < len(argv):
            out.add(argv[i + 1].strip().lower())
        elif a.startswith("--accept-md5="):
            out.add(a.split("=", 1)[1].strip().lower())
    return out


def do_rollback(root, apply_it):
    problems = []
    plan_edit = {}
    accepted = accept_md5_values()
    for rel, pre in EXPECTED_PRE.items():
        path = os.path.join(root, rel)
        backups = sorted(glob.glob("%s.bak-%s-*" % (path, MARKER)))
        if not backups:
            continue
        backup = backups[-1]
        if md5(backup) != pre:
            problems.append("%s: backup %s is md5 %s, expected the pre-image %s"
                             % (rel, os.path.basename(backup), md5(backup), pre))
            continue
        if not os.path.isfile(path):
            problems.append("%s is missing" % rel)
            continue
        live = md5(path)
        if live == pre:
            say("OK", "ALREADY ROLLED BACK:", rel, "(live file is the backup). Nothing to do.")
            continue
        live_text = open(path, encoding="utf8", errors="replace").read()
        if MARKER not in live_text:
            problems.append("%s does not carry %s and is not the backup either (md5 %s) - foreign file"
                             % (rel, MARKER, live))
            continue
        # CA-Q13: the live file must be what THIS patch made from THAT backup, or be named.
        expected = open(backup, encoding="utf8").read()
        for old_s, new_s in EDITS[rel]:
            expected = expected.replace(old_s, new_s, 1)
        expected_md5 = hashlib.md5(expected.encode("utf8")).hexdigest()
        if live != expected_md5 and live not in accepted:
            problems.append("%s: live file is %s, not the %s this patch produced from %s. "
                             "Something else changed it after --apply; rolling back would destroy that. "
                             "Read it, then re-run with --accept-md5 %s if understood."
                             % (rel, live, expected_md5, os.path.basename(backup), live))
            continue
        plan_edit[rel] = backup
    plan_install = []
    for rel in INSTALL:
        dest = os.path.join(root, rel)
        if os.path.isfile(dest) and MARKER in open(dest, encoding="utf8", errors="replace").read():
            plan_install.append(dest)
    if problems:
        say("REFUSED", "phase one failed. Nothing touched:")
        for p in problems:
            say("REFUSED", " ", p)
        return 3
    if not plan_edit and not plan_install:
        say("OK", "nothing to roll back under", root)
        return 0
    for rel, backup in plan_edit.items():
        say("PHASE 1", rel, "verifies against backup", os.path.basename(backup))
    for dest in plan_install:
        say("PHASE 1", dest, "was installed by this marker")
    if not apply_it:
        say("REPORT ONLY. Re-run with --apply to restore.")
        return 0
    for rel, backup in plan_edit.items():
        path = os.path.join(root, rel)
        shutil.copy2(backup, path)
        ok, why = node_check(path)
        if not ok:
            say("FAILED", "restored", rel, "does not parse:", why)
            return 4
        say("ROLLED BACK", rel, "-> md5", md5(path))
    for dest in plan_install:
        os.remove(dest)
        say("REMOVED", dest)
    return 0


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    apply_it = "--apply" in sys.argv
    rollback = "--rollback" in sys.argv
    if not args:
        raise SystemExit("usage: patch_audit_write_failclosed.py <default-api/dist> [--apply] [--rollback] [--accept-md5 <live md5>]...")
    root = args[0]
    if not os.path.isdir(root):
        raise SystemExit("REFUSED: %s is not a directory" % root)
    if rollback:
        return do_rollback(root, apply_it)
    if apply_it:
        return do_apply(root)
    return do_check(root)


if __name__ == "__main__":
    sys.exit(main())
