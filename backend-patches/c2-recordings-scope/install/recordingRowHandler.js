"use strict";
/* MCM_RECORDING_SCOPE_V1 - POST /api/v1/report/recording-row.
   Answers ONE question for default-api's media and AI-recap guards: which call
   row does this media file - or this call uuid - belong to? It returns only the
   binding facts the decision needs - no audio, no URL, no caller details - and
   is reachable on the same private port and the same header gate as every other
   tenant-api route.

   file_name and call_uuid are two ways to name ONE row, answered by one
   handler so the media guard and the recap guard cannot decide on different
   rows. Exactly one of the two must be given. */
Object.defineProperty(exports, "__esModule", { value: true });

var tenantScope = require("./tenantRecordingScope");

var str = function (v) { return String(v === null || v === undefined ? "" : v).trim(); };

function recordingRowHandler(request, response) {
    var globalReq = request || {};
    var tenantDbName = str(globalReq.tenantDbName);
    var body = globalReq.body || {};
    var fileName = str(body.file_name);
    var callUuid = str(body.call_uuid);
    if (!tenantDbName || (!fileName && !callUuid)) {
        return response.status(422).json({ success: false, error: { message: "file_name or call_uuid is required" } });
    }
    var CallsHistory;
    try {
        var database = require("../config/database");
        var models = require("../models/CallHistoryModel");
        var instance = (database && database.default ? database.default : database)(tenantDbName);
        CallsHistory = models.initCallsHistoryModel(instance);
    } catch (error) {
        return response.status(500).json({ success: false, error: { message: "Could not open the call history" } });
    }
    var lookup = fileName
        ? tenantScope.recordingRowFor(CallsHistory, fileName)
        : tenantScope.recordingRowForCall(CallsHistory, callUuid);
    return lookup
        .then(function (row) {
            if (row === undefined) {
                return response.status(500).json({ success: false, error: { message: "Call lookup failed" } });
            }
            /* Not found is a 200 with found:false; the guard treats a missing
               row as a refusal, not as an error to retry. */
            return response.status(200).json({ success: true, data: { found: !!row, row: row || null } });
        })
        .catch(function () {
            return response.status(500).json({ success: false, error: { message: "Call lookup failed" } });
        });
}

module.exports = recordingRowHandler;
module.exports.recordingRowHandler = recordingRowHandler;
module.exports.default = recordingRowHandler;
