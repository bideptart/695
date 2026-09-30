"use strict";
/* MCM_AI_RECAP_SCOPE_V1 - the AI call recap routes, behind the recording decision.

   THE HOLE. POST /api/ai/call/recap, /call/recap/get and /call/recap/update take
   a call_uuid from the request body and are scoped by company_uuid off the
   session and by nothing else (routers/aiRoute.js:246,269,289 on 181,
   md5 2b4e83785191f67eaf06fa801e739f50). services/ai/AiCallRecapService.js
   getStoredRecap is "WHERE company_uuid = ? AND call_uuid = ?" - no extension,
   no queue. So any signed-in person could read the summary, action items,
   purpose, outcome, keywords, intent and sentiment of any colleague's call by
   naming its uuid. A recap is the same content as the recording it came from;
   narrowing the audio and leaving the text is no narrowing at all.

   ONE DECISION, NOT A SECOND ONE. This guard makes no rules of its own. It
   calls the same helpers/recordingScope.decideRecordingAccess, resolves reach
   with the same services/RecordingScopeService, and reads the same
   RECORDING_SCOPE_ENFORCE switch (report unless the value is exactly
   "enforce"). A second copy of a rule is a second thing to get wrong.

   THE ROW DECIDES, NOT THE UUID. Every one of these is a single-item read or
   write, so each one re-checks the call row: knowing a call uuid is not
   permission to read what was said on it. There is no recap LIST endpoint -
   recaps reach a list only through tenant-api's call history, which
   c2-recordings-scope already narrows IN THE QUERY.

   WHICH ACTION. get -> "play" (reading what was said). recap and
   recap/update -> "play" as well: generating or editing a recap is not
   destroying a call record, so mapping them to "delete" would refuse every
   supervisor who may legitimately hear the call. Deleting a recap is not a
   route that exists. */
Object.defineProperty(exports, "__esModule", { value: true });
exports.AiRecapScopeGuard = exports.MCM_AI_RECAP_SCOPE_MARKER = void 0;

var scope = require("../helpers/recordingScope");
var RecordingScopeService_1 = require("../services/RecordingScopeService");

exports.MCM_AI_RECAP_SCOPE_MARKER = "MCM_AI_RECAP_SCOPE_V1";

var str = function (v) { return String(v === null || v === undefined ? "" : v).trim(); };

/* C9's audit API when it is on the box, a log line when it is not. */
function recordRefusal(request, line, action, entity) {
    console.error("aiRecapScope: " + line);
    try {
        var AuditLogService = require("../services/AuditLogService");
        var service = (AuditLogService && AuditLogService.default) || AuditLogService;
        if (!service || typeof service.record !== "function") return;
        var auth = (request && request.auth) || {};
        service.record({
            company_uuid: str(auth.company_uuid),
            user_uuid: str(auth.uuid),
            action: action,
            entity_type: "call_recap",
            entity_uuid: entity,
            outcome: "failure",
            status_code: 403,
            summary: "Refused " + action + " of the recap for call " + entity,
        });
    } catch (error) { /* best effort; the log line above is not */ }
}

/**
 * `action` is the audit verb - "recap.read", "recap.generate", "recap.update".
 * The DECISION is always the recording one: may this person hear this call?
 */
function AiRecapScopeGuard(action) {
    var verb = str(action).toLowerCase() || "recap.read";
    return function (request, response, next) {
        var body = (request && request.body) || {};
        var callUuid = str(body.call_uuid);
        var mode = scope.scopeMode(process.env);

        /* No call named: the handler answers its own 422. Nothing to decide. */
        if (!callUuid) return next();

        RecordingScopeService_1.RecordingScopeService.contextForCall(request, callUuid)
            .then(function (context) {
                var decision = scope.decideRecordingAccess({
                    caller: context.caller,
                    action: "play",
                    row: context.row,
                    rowUnresolved: context.rowUnresolved,
                    reach: context.reach,
                });
                if (decision.ok) return next();

                var line = scope.refusalLine({
                    mode: mode,
                    user: context.caller.uuid,
                    company: context.caller.company_uuid,
                    action: verb,
                    reason: decision.reason,
                    route: str(request && request.originalUrl),
                    call_uuid: callUuid,
                });
                if (mode !== "enforce") {
                    console.warn("aiRecapScope: report mode, would have refused " + line);
                    return next();
                }
                recordRefusal(request, line, verb, callUuid);
                return response.status(403).json({
                    success: false,
                    message: decision.message,
                    error: { code: "AI_RECAP_NOT_YOURS" },
                });
            })
            .catch(function (error) {
                /* A guard that throws must not open the door. In report mode it
                   still lets through, because report mode is a measurement. */
                var line = scope.refusalLine({
                    mode: mode, action: verb, reason: "guard_failed",
                    route: str(request && request.originalUrl), call_uuid: callUuid,
                });
                if (mode !== "enforce") {
                    console.warn("aiRecapScope: report mode, would have refused " + line + " " + (error && error.message));
                    return next();
                }
                recordRefusal(request, line, verb, callUuid);
                return response.status(403).json({
                    success: false,
                    message: scope.RECORDING_DENY_MESSAGES.queue_unresolved,
                    error: { code: "AI_RECAP_NOT_YOURS" },
                });
            });
    };
}

exports.AiRecapScopeGuard = AiRecapScopeGuard;
exports.default = AiRecapScopeGuard;
