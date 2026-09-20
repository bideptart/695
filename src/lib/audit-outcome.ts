/* What the audit trail should record, and what it records today.
 *
 * WHY THIS EXISTS
 *
 * Sheet row 55 asks whether the central audit trail covers every mutation and
 * whether it records the OUTCOME as well as the attempt. Read on the running
 * system (104.194.8.181, `reliablesite`) on 20 Sep 2026, the answer to the
 * second half is no, and it is no in a way that is easy to miss:
 *
 *   `dist/middlewares/AuditTrail.js` opens its finish listener with
 *       if (res.statusCode < 200 || res.statusCode >= 300) return;
 *
 * So the log holds successes and nothing else. `company_audit_logs` has 527
 * rows across 46 companies and 22 actions — it plainly works — and among them
 * are ZERO `recordings.play` rows, the one audited READ the rule set was
 * written for. The reason is that `getMediaFile` hands back the recording with
 * `response.redirect(url)`, which is 302, and 302 is on the wrong side of that
 * comparison. In the same five days nginx logged 661 recording fetches
 * returning 302, plus 10 × 401 and 3 × 403 — refused attempts to open a call
 * recording, which is precisely what an audit trail is for. None were recorded.
 *
 * This module is the decision, separated from Express so it can be tested: given
 * a status code, is there something to record, and what happened?
 *
 * THE COLUMN THAT DOES NOT EXIST YET
 *
 * `company_audit_logs` has no outcome column at all (id, uuid, company_uuid,
 * actor_uuid, actor_role, acting_for_uuid, action, entity_type, entity_uuid,
 * summary, changes, client_ip, created_at). Recording denials without an
 * outcome column would make a refusal indistinguishable from a success, which
 * is worse than not recording it. `REQUIRED_COLUMNS` below says what has to be
 * added first; the backend patch is gated on it.
 */

export type AuditOutcome = 'succeeded' | 'denied' | 'rejected' | 'failed';

export type AuditDecision = {
  record: boolean;
  outcome: AuditOutcome | null;
  why: string;
};

export type AuditDecisionOptions = {
  /** Ordinary 4xx (a validation refusal, a not-found) is noise on most routes
   *  and evidence on a few. Off by default; turned on per rule. */
  recordRejections?: boolean;
};

/** The migration this module's `record: true` answers depend on. Naming it here
 *  keeps the ordering honest: the column lands before the middleware changes. */
export const REQUIRED_COLUMNS = Object.freeze([
  { table: 'company_audit_logs', column: 'outcome', type: "VARCHAR(12) NOT NULL DEFAULT 'succeeded'" },
  { table: 'company_audit_logs', column: 'status_code', type: 'SMALLINT UNSIGNED NULL' },
]);

/**
 * What today's live middleware does, kept so the change can be tested as a
 * difference rather than asserted as an improvement.
 */
export function currentAuditDecision(statusCode: number): AuditDecision {
  if (!Number.isFinite(statusCode) || statusCode < 200 || statusCode >= 300) {
    return { record: false, outcome: null, why: 'live rule records 2xx only' };
  }
  return { record: true, outcome: 'succeeded', why: 'live rule records 2xx only' };
}

/**
 * What it should do.
 *
 * A redirect is a success. That is the whole recording-playback defect: the
 * product delivers a recording by redirecting to a signed URL, so the audited
 * event and the 2xx test have never once been true at the same time.
 *
 * A refusal is worth more than a success. 401 and 403 on an audited route are
 * somebody being told no, and an audit trail that only holds the times people
 * were told yes cannot answer the question anyone ever asks of it.
 *
 * A server error is recorded because a mutation that failed halfway is the
 * event most worth having later, and because silence there reads identically
 * to the request never happening.
 */
export function intendedAuditDecision(
  statusCode: number,
  options: AuditDecisionOptions = {},
): AuditDecision {
  if (!Number.isFinite(statusCode) || statusCode < 100 || statusCode > 599) {
    return { record: false, outcome: null, why: 'no usable status code' };
  }
  if (statusCode < 200) {
    return { record: false, outcome: null, why: 'informational; the response is not finished' };
  }
  if (statusCode < 400) {
    return {
      record: true,
      outcome: 'succeeded',
      why: statusCode < 300 ? 'completed' : 'redirect: the resource was handed over',
    };
  }
  if (statusCode === 401 || statusCode === 403) {
    return { record: true, outcome: 'denied', why: 'the caller was refused' };
  }
  if (statusCode < 500) {
    return options.recordRejections
      ? { record: true, outcome: 'rejected', why: 'the request was rejected and this rule records that' }
      : { record: false, outcome: 'rejected', why: 'ordinary client error; this rule does not record it' };
  }
  return { record: true, outcome: 'failed', why: 'the server failed partway through' };
}

/** Every status where the two disagree — the exact set the patch changes. */
export function auditDecisionGap(
  statusCodes: number[],
  options: AuditDecisionOptions = {},
): { statusCode: number; now: AuditDecision; intended: AuditDecision }[] {
  return statusCodes
    .map((statusCode) => ({
      statusCode,
      now: currentAuditDecision(statusCode),
      intended: intendedAuditDecision(statusCode, options),
    }))
    .filter((row) =>
      row.now.record !== row.intended.record ||
      // Only compare outcomes where something is actually stored; two different
      // reasons for storing nothing are still storing nothing.
      (row.intended.record && row.now.outcome !== row.intended.outcome));
}

/* --------------------------------------------------------------- coverage */

export type RouterRow = {
  router: string;
  /** POST/PUT/PATCH/DELETE registrations counted in the deployed bundle. */
  mutatingRoutes: number;
  /** Is the AuditTrail middleware mounted on this router? */
  audited: boolean;
};

export type AuditCoverage = {
  routers: number;
  auditedRouters: number;
  mutatingRoutes: number;
  mutatingRoutesUnderMiddleware: number;
  /** Rules actually written. Being under the middleware is not being recorded:
   *  a router with the middleware still records only the paths a rule matches. */
  rules: number;
  percentRoutersAudited: number;
  percentRoutesUnderMiddleware: number;
  percentRoutesWithARule: number;
  /** Routers with mutations and no middleware, worst first. */
  biggestGaps: string[];
};

export function auditCoverage(rows: RouterRow[], rules: number): AuditCoverage {
  const mutatingRoutes = rows.reduce((total, row) => total + row.mutatingRoutes, 0);
  const audited = rows.filter((row) => row.audited);
  const underMiddleware = audited.reduce((total, row) => total + row.mutatingRoutes, 0);
  const pct = (part: number, whole: number) => (whole === 0 ? 0 : Math.round((part / whole) * 100));

  return {
    routers: rows.length,
    auditedRouters: audited.length,
    mutatingRoutes,
    mutatingRoutesUnderMiddleware: underMiddleware,
    rules,
    percentRoutersAudited: pct(audited.length, rows.length),
    percentRoutesUnderMiddleware: pct(underMiddleware, mutatingRoutes),
    percentRoutesWithARule: pct(rules, mutatingRoutes),
    biggestGaps: rows
      .filter((row) => !row.audited && row.mutatingRoutes > 0)
      .sort((a, b) => b.mutatingRoutes - a.mutatingRoutes || a.router.localeCompare(b.router))
      .map((row) => row.router),
  };
}
