/* The owner's failure, run for real against a stand-in database - never the
 * live one:
 *
 *   node plan-id-fix/test/owner-failure.cjs /path/to/dist
 *
 * It calls the tree's own CompanyOpsController.plan - POST
 * /api/admin/company-ops/plan - to move a company to the Ultimate plan, whose
 * id is not a GUID, and prints what the handler answers and what it wrote.
 * On a tree without the fix: 422, '"plan_uuid" must be a valid GUID', nothing
 * written. On a tree with it: 200, "Plan changed to Ultimate.", the company on
 * the plan. Exit 0 when the plan was changed, 1 when it was refused.
 */
const dist = process.argv[2];
if (!dist) { console.error("give the path of a dist directory"); process.exit(2); }
const S = require("./standin.cjs")(require("node:path").resolve(dist));
(async () => {
    const out = await S.movePlan({ uuid: S.COMPANY, plan_uuid: S.LEGACY.Ultimate, reason: "moved by the owner" });
    console.log(`   POST /api/admin/company-ops/plan  plan_uuid=${S.LEGACY.Ultimate} (Ultimate)`);
    console.log(`   answered ${out.statusCode} ${JSON.stringify({ success: out.body.success, message: out.body.message })}`);
    console.log(`   the company's plan is now ${S.company.plan_uuid}; writes made: ${S.writes.length ? S.writes.map((write) => write[0]).join(", ") : "none"}`);
    process.exit(out.statusCode === 200 ? 0 : 1);
})().catch((error) => { console.error(`   failed: ${error.message}`); process.exit(3); });
