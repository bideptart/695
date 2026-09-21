"use strict";
/* MCM_VOICEMAIL_SCOPE_V1 - the express guard for every route that reaches a
   voicemail message.

   IT RUNS BEFORE THE HANDLER, AND THAT IS NOT A STYLE CHOICE.
   `MediaController.js:261` finishes with `response.redirect(signedUrl)`. Once
   the signed URL has been minted and handed over there is nothing left to
   refuse, so a check inside the handler is a check that has already lost. The
   harness asserts the ordering on the patched bytes rather than trusting it.

   REPORT MODE IS THE DEFAULT. With VOICEMAIL_SCOPE_ENFORCE unset, or set to
   anything but the exact word "enforce", this guard writes one
   "would have refused" line with the reason and the caller and calls next().
   Same semantics as RECORDING_SCOPE_ENFORCE, deliberately: two switches that
   behave differently is how somebody flips the wrong one. */
Object.defineProperty(exports, "__esModule", { value: true });
exports.VoicemailScopeGuard = exports.MCM_VOICEMAIL_SCOPE_MARKER = void 0;

var scope = require("../helpers/voicemailScope");
var VoicemailScopeService_1 = require("../services/VoicemailScopeService");

exports.MCM_VOICEMAIL_SCOPE_MARKER = "MCM_VOICEMAIL_SCOPE_V1";

var str = function (v) { return String(v === null || v === undefined ? "" : v).trim(); };

/* C9's audit API when it is on the box, a log line when it is not. Either way a
   refusal is written down.

   NOTE FOR AN AUDITOR: the live `company_audit_logs` table has NO `outcome`
   column until C9 is deployed (backend-patches/default-api/audit-outcome). Until
   then `AuditLogService.record` is absent or ignores the field, and the log line
   below is the whole trail. Do not read an empty query as "no refusals". */
function recordRefusal(request, line, action, entity) {
    console.error("voicemailScope: " + line);
    try {
        var AuditLogService = require("../services/AuditLogService");
        var service = (AuditLogService && AuditLogService.default) || AuditLogService;
        if (!service || typeof service.record !== "function") return;
        var auth = (request && request.auth) || {};
        service.record({
            company_uuid: str(auth.company_uuid),
            user_uuid: str(auth.uuid),
            action: action,
            entity_type: "voicemail",
            entity_uuid: entity,
            outcome: "failure",
            status_code: 403,
            summary: "Refused " + action + " of voicemail " + entity,
        });
    } catch (error) { /* the seam is best-effort; the log line above is not */ }
}

/* Only voicemail. Recordings are the c2 lane's guard, on the same route, with
   its own key and its own switch. */
function isVoicemailRequest(request) {
    var params = (request && request.params) || {};
    var body = (request && request.body) || {};
    var type = str(params.type || body.type).toLowerCase();
    if (type) return type === "voicemail";
    /* A route with no `type` at all (the tenant report routes) is voicemail-only
       when the caller asked for voicemail, and otherwise is handled row by row
       once the message has been looked up. */
    return null;
}

/* Where this route names the message. The route says; the caller never does. */
function locatorFor(request, from) {
    var params = (request && request.params) || {};
    var body = (request && request.body) || {};
    if (from === "file") return { file: str(params.file_name || params.fileName || body.file_name) };
    if (from === "call_uuid") return { call_uuid: str(params.uuid || params.call_uuid || body.call_uuid) };
    return {};
}

/**
 * VoicemailScopeGuard(action, from)
 *   action  one of helpers/voicemailScope ACTIONS
 *   from    "file" (the media path) or "call_uuid" (the tenant report paths)
 */
function VoicemailScopeGuard(action, from) {
    var wanted = str(action).toLowerCase() || "listen";
    var where = str(from).toLowerCase() || "file";

    return function (request, response, next) {
        var typed = isVoicemailRequest(request);
        if (typed === false) return next();

        var locator = locatorFor(request, where);
        var key = locator.file || locator.call_uuid;
        /* Nothing named means nothing to bind. The list routes have their own
           filter; this guard is for a named message. */
        if (!key) return next();

        var mode = scope.scopeMode(process.env);

        var finish = function (decision, context) {
            if (decision.ok) return next();
            var line = scope.refusalLine({
                mode: mode,
                user: context.caller.uuid,
                company: context.caller.company_uuid,
                action: "voicemail." + wanted,
                reason: decision.reason,
                mailbox: (context.mailbox || {}).extension,
                route: str(request.originalUrl || request.url),
                call_uuid: context.row ? str(context.row.sipcall_id) : null,
            });
            if (mode !== "enforce") {
                console.warn("voicemailScope: report mode, would have refused " + line);
                return next();
            }
            recordRefusal(request, line, "voicemail." + wanted, key);
            /* A legal hold answers 409, not 403: the request is understood and
               refused on the state of the message, not on who is asking. */
            return response.status(decision.status || 403).json({
                success: false,
                error: { message: decision.message, service: "VOICEMAIL" },
                reason: decision.reason,
            });
        };

        VoicemailScopeService_1.VoicemailScopeService.contextFor(request, locator, { hold: wanted === "delete" })
            .then(function (context) {
                if (context && context.fatal) throw new Error(context.fatal);
                /* A row that is not a voicemail belongs to another guard. */
                if (typed === null && context.rowFound && !scope.isVoicemailRow(context.row)) return next();
                return finish(scope.decideVoicemailAccess({
                    caller: context.caller,
                    action: wanted,
                    mailbox: context.mailbox,
                    reach: context.reach,
                    grant: context.grant,
                    hold: context.hold,
                    rowFound: context.rowFound,
                }), context);
            })
            .catch(function (error) {
                /* A lookup that throws must not open the door. In report mode it
                   is still only written down. */
                var line = scope.refusalLine({
                    mode: mode,
                    action: "voicemail." + wanted,
                    reason: "lookup_failed",
                    route: str(request.originalUrl || request.url),
                });
                if (mode !== "enforce") {
                    console.warn("voicemailScope: report mode, would have refused " + line + " " + str(error && error.message));
                    return next();
                }
                recordRefusal(request, line, "voicemail." + wanted, key);
                return response.status(403).json({
                    success: false,
                    error: { message: scope.DENY.mailbox_unresolved, service: "VOICEMAIL" },
                    reason: "lookup_failed",
                });
            });
    };
}

exports.VoicemailScopeGuard = VoicemailScopeGuard;
exports.default = VoicemailScopeGuard;
