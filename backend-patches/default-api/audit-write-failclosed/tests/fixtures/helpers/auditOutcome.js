"use strict";
module.exports = {
    normaliseOutcome: (o) => (o === "rejected" ? "rejected" : "succeeded"),
    normaliseStatusCode: (s) => (Number.isFinite(Number(s)) ? Number(s) : null),
    auditDecision: (statusCode, opts) => ({
        record: statusCode < 300 || !!(opts && opts.recordRejections),
        outcome: statusCode < 300 ? "succeeded" : "rejected",
    }),
};
