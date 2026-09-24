"use strict";
/*MCM_AUDIT_WRITE_FAILCLOSED_V1 -- hand-built from a live-dist call-site audit of
 * AuditLogService.record() on 104.194.8.181, 24 Sep 2026 (see this package's
 * README, table 1, for the full inventory including the 5 fire-and-forget
 * sites, which are alerted rather than refused and are not listed here).
 *
 * Every AWAITED call site of record()/deps.record()/service.record() in the
 * live default-api dist, and whether enforce mode can reach it safely:
 *   "recordOrRefuse"  -- edited by this package to convert the AuditWriteFailed
 *                        throw into a 503 before it can become an unhandled
 *                        rejection or a hung request.
 *   "own try/catch"   -- the file already wraps this await in a try/catch that
 *                        swallows any error and lets the write proceed; this
 *                        package left it alone (pre-existing "never throws"
 *                        design, not a CA-B3 regression either way).
 *
 * AuditLogService.js reads UNCOVERED_COUNT once at module load. If enforce is
 * requested and this file cannot be required, every site here counts as
 * uncovered (fail safe, not fail enforce).
 */
const AWAITED_CALL_SITES = [
  { file: "controllers/CompanyApplyScopeController.js", line: 440, fn: "apply", covered: true, via: "recordOrRefuse" },
  { file: "controllers/CompanyApplyScopeController.js", line: 585, fn: "undo", covered: true, via: "recordOrRefuse" },
  { file: "controllers/IncallAuditController.js", line: 77, fn: "recordIncallAudit", covered: true, via: "recordOrRefuse" },
  { file: "controllers/DID/DidController.js", line: 291, fn: "noteLockedCallerIdChange", covered: true, via: "own try/catch" },
  { file: "services/governedWriteGuard.js", line: 99, fn: "noteGovernedOverwrite", covered: true, via: "own try/catch" },
  { file: "services/governedWriteGuard.js", line: 244, fn: "noteRoutingRewrite", covered: true, via: "own try/catch" },
  { file: "services/governedFieldGuard.js", line: 221, fn: "recordGovernedField", covered: true, via: "own try/catch" },
  { file: "lib/c12/auditSeam.js", line: 55, fn: "recordC12", covered: true, via: "own try/catch" },
];
const UNCOVERED = AWAITED_CALL_SITES.filter((site) => !site.covered);
module.exports = { AWAITED_CALL_SITES, UNCOVERED, UNCOVERED_COUNT: UNCOVERED.length };
