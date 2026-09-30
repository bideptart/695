"""default-api dist/middlewares/AuditTrail.js - record_rejections on the rules.

C9 turns the switch on for the five rule sets the office and contact-centre
scope guards refuse on: PEOPLE, ROLE, NUMBER, NUMBER_RELEASE and SITE.

READ THIS BEFORE DEPLOYING IT. On 104.194.8.181 (`mcm-api-new`), 21 Sep 2026,
this flag is read by NOTHING. Measured, with controls:

    middlewares/AuditTrail.js    record_rejections   0 occurrences
                                 PEOPLE_RULES        3 occurrences  <- control
    helpers/auditOutcome.js      ABSENT (the file that would consume it)
    services/AuditLogService.js  outcome             0 occurrences
                                 company_audit_logs  8 occurrences  <- control

The live listener still opens with
`if (res.statusCode < 200 || res.statusCode >= 300) return;`, so a refusal
never reaches the rule at all. Setting record_rejections today is CORRECT and
INERT: it changes no behaviour until the MCM_AUDIT_OUTCOME_V1 chain ships
(helpers/auditOutcome.js, the listener's decision branch, AuditLogService's
outcome/status_code plumbing and migration
20260920120000-company-audit-logs-outcome). That chain is a separate lane and
is NOT in this package. Do not describe this as making refusals visible.

The patch re-wraps the arrays after they are built rather than editing the five
literals, because their closing `];` is not unique in this file and an anchor
that can match the wrong line is worse than no anchor. The wrap runs at module
load, before any router requires the lists.
"""

MARKER = "MCM_C9_RECORD_REJECTIONS_V1"

OLD = "exports.DESK_PHONE_RULES = ["
NEW = '''/*''' + MARKER + ''' - the surfaces the scope guards refuse on. */
const withRefusals = (rules) => rules.map((rule) => Object.assign({}, rule, { record_rejections: true }));
exports.PEOPLE_RULES = withRefusals(exports.PEOPLE_RULES);
exports.ROLE_RULES = withRefusals(exports.ROLE_RULES);
exports.NUMBER_RULES = withRefusals(exports.NUMBER_RULES);
exports.NUMBER_RELEASE_RULES = withRefusals(exports.NUMBER_RELEASE_RULES);
exports.SITE_RULES = withRefusals(exports.SITE_RULES);
''' + OLD

SPEC = {
    "marker": MARKER,
    "service": "default-api (104.194.8.181, /var/www/prod/default-api/dist)",
    "target": "middlewares/AuditTrail.js",
    "expected_md5": "3fec0fc696f721ec319a2ce3bcb9ed72",
    "anchors": [
        ("exports.AuditTrail = AuditTrail;", 1),
        ("exports.PEOPLE_RULES = [", 1),
        ("exports.ROLE_RULES = [", 1),
        ("exports.NUMBER_RULES = [", 1),
        ("exports.NUMBER_RELEASE_RULES = [", 1),
        ("exports.SITE_RULES = [", 1),
        (OLD, 1),
    ],
    "edits": [("withRefusals over the five scope-guarded rule sets", OLD, NEW, 1)],
    "install": [],
    "guard_keys": [],
}
