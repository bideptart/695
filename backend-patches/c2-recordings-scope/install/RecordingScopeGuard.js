"use strict";
/* MCM_RECORDING_SCOPE_V1 - the media route's per-row check.
   The live route proves the file is in the caller's COMPANY and stops there, so
   any signed-in person can fetch any colleague's recording by its file name.
   This binds the file to its call row and applies the recording decision.
   Report mode by default: it logs "would have refused" and calls next(). */
Object.defineProperty(exports, "__esModule", { value: true });
exports.RecordingScopeGuard = exports.MCM_RECORDING_SCOPE_MARKER = void 0;

var scope = require("../helpers/recordingScope");
var RecordingScopeService_1 = require("../services/RecordingScopeService");

exports.MCM_RECORDING_SCOPE_MARKER = "MCM_RECORDING_SCOPE_V1";

var str = function (v) { return String(v === null || v === undefined ? "" : v).trim(); };

/* The media types this guard owns. Everything else it lets past untouched. */
var GUARDED_TYPES = ["recording", "voicemail"];

/* C9's audit API when it is on the box, a log line when it is not. Either way a
   refusal is written down with outcome=failure. */
function recordRefusal(request, line, action, entity) {
    console.error("recordingScope: " + line);
    try {
        var AuditLogService = require("../services/AuditLogService");
        var service = (AuditLogService && AuditLogService.default) || AuditLogService;
        if (!service || typeof service.record !== "function") return;
        var auth = (request && request.auth) || {};
        service.record({
            company_uuid: str(auth.company_uuid),
            user_uuid: str(auth.uuid),
            action: action,
            entity_type: "recording",
            entity_uuid: entity,
            outcome: "failure",
            status_code: 403,
            summary: "Refused " + action + " of " + entity,
        });
    } catch (error) { /* the seam is best-effort; the log line above is not */ }
}

/**
 * `action` is "play", "download" or "delete". The route says which; the caller
 * never does.
 */
function RecordingScopeGuard(action) {
    var wanted = str(action).toLowerCase() || "play";
    return function (request, response, next) {
        var params = (request && request.params) || {};
        var body = (request && request.body) || {};
        /* The play route names the file in the path, the delete route in the body. */
        var type = str(params.type || body.type).toLowerCase();
        var fileName = str(params.file_name || params.fileName || body.file_name);
        if (GUARDED_TYPES.indexOf(type) === -1) return next();
        if (!fileName) return next();

        var mode = scope.scopeMode(process.env);

        RecordingScopeService_1.RecordingScopeService.contextFor(request, fileName)
            .then(function (context) {
                var decision;
                if (type === "voicemail") {
                    var own = !!(context.row && scope.isOwnCallRow(context.row, context.caller.extension));
                    decision = scope.decideMailboxAccess({
                        caller: context.caller,
                        action: wanted === "delete" ? "configure" : "listen",
                        grant: (request.auth && request.auth.voicemail_grant) || null,
                        isOwnMailbox: own,
                    });
                } else {
                    decision = scope.decideRecordingAccess({
                        caller: context.caller,
                        action: wanted,
                        row: context.row,
                        rowUnresolved: context.rowUnresolved,
                        reach: context.reach,
                    });
                }
                if (decision.ok) return next();

                var line = scope.refusalLine({
                    mode: mode,
                    user: context.caller.uuid,
                    company: context.caller.company_uuid,
                    action: type + "." + wanted,
                    reason: decision.reason,
                    route: str(request.originalUrl || request.url),
                    call_uuid: context.row ? str(context.row.sipcall_id) : null,
                });
                if (mode !== "enforce") {
                    console.warn("recordingScope: report mode, would have refused " + line);
                    return next();
                }
                recordRefusal(request, line, type + "." + wanted, fileName);
                return response.status(403).json({
                    success: false,
                    error: { message: decision.message, service: "MEDIA" },
                });
            })
            .catch(function (error) {
                /* A lookup that throws must not open the door. In report mode it
                   is still only written down. */
                var line = scope.refusalLine({
                    mode: mode, action: type + "." + wanted, reason: "lookup_failed",
                    route: str(request.originalUrl || request.url),
                });
                if (mode !== "enforce") {
                    console.warn("recordingScope: report mode, would have refused " + line + " " + (error && error.message));
                    return next();
                }
                recordRefusal(request, line, type + "." + wanted, fileName);
                return response.status(403).json({
                    success: false,
                    error: { message: scope.RECORDING_DENY_MESSAGES.queue_unresolved, service: "MEDIA" },
                });
            });
    };
}

exports.RecordingScopeGuard = RecordingScopeGuard;
exports.default = RecordingScopeGuard;
