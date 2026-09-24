"use strict";
// Simulates a coverage manifest that still lists an uncovered awaited site -
// used only to prove AuditLogService.js's module-load guard (MCM_AUDIT_WRITE_ENFORCE
// computed once) refuses to honour AUDIT_WRITE_FAILCLOSED=enforce when this is
// what it finds.
const UNCOVERED = [{ file: "fixture/unsafe-caller.js", line: 1, fn: "unsafeCaller", covered: false }];
module.exports = { AWAITED_CALL_SITES: UNCOVERED, UNCOVERED, UNCOVERED_COUNT: UNCOVERED.length };
