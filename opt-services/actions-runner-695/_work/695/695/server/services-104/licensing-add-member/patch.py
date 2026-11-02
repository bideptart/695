#!/usr/bin/env python3
"""People > Add people for a company billed by Licensing.

V1 (MCM_ADD_MEMBER_LICENSING_V1): the real add-member pipeline (person created,
invite e-mail with a link, accept-invite page) runs on Licensing's free seats.
V2 (MCM_ADD_MEMBER_LICENSING_V2): every person can carry their OWN plan
(users[i].plan_uuid). The person takes a free seat OF THAT PLAN; if the company
has fewer free seats of a plan than people asking for it, nothing is created and
nothing is charged (seats are bought under Licensing first). A person sent with
no plan takes any free seat, as in V1.

Only a company with a licensing_subscriptions row is affected. Upgrades an
installed V1 in place.   usage: patch.py <dist-dir>
"""
import sys

V1, V2 = "MCM_ADD_MEMBER_LICENSING_V1", "MCM_ADD_MEMBER_LICENSING_V2"
dist = sys.argv[1]

# ---- 1. the route (unchanged from V1)
p = f"{dist}/routers/userRoute.js"
s = open(p).read()
if V1 not in s and V2 not in s:
    a = 'userRoute.post("/add-member", AuthMiddleware_1.default, require("../helpers/licensing/billingGuard").refuseIfLicensing /*MCM_LICENSING_V1*/, RoleGuard_1.RequireAdminRole,'
    b = 'userRoute.post("/add-member", AuthMiddleware_1.default, /*' + V1 + ': Licensing seats are used by addMember itself*/ RoleGuard_1.RequireAdminRole,'
    if s.count(a) != 1:
        sys.exit("userRoute.js is not the expected version - nothing changed.")
    open(p, "w").write(s.replace(a, b))

# ---- 2. the controller
p = f"{dist}/controllers/UserController.js"
s = open(p).read()

FREE_ORIG = "            let licenses_remaining = licenses - totalUsers;\n            let users_applying = values.length;\n"
V1_FREE = FREE_ORIG.replace("            let users_applying = values.length;\n", "") + '''            let users_applying = values.length;
            /* MCM_ADD_MEMBER_LICENSING_V1: a company billed by Licensing counts and uses its SEATS. */
            let licensedSeats = null;
            {
                const isLicensed = yield database_1.sequelize.query("SELECT 1 AS x FROM licensing_subscriptions WHERE company_uuid = :c LIMIT 1", { replacements: { c: company_uuid }, type: "SELECT" }).catch(() => []);
                if (isLicensed.length) {
                    licensedSeats = yield database_1.sequelize.query("SELECT uuid FROM company_licenses WHERE company_uuid = :c AND user_uuid IS NULL AND is_license_revoked = 0 AND (seat_status IS NULL OR seat_status = 'unassigned') ORDER BY created_at", { replacements: { c: company_uuid }, type: "SELECT" });
                    licenses_remaining = licensedSeats.length;
                    if (users_applying > licenses_remaining) {
                        return _super.sendError.call(this, res, licenses_remaining
                            ? `Only ${licenses_remaining} free seat${licenses_remaining === 1 ? "" : "s"} left for ${users_applying} people. Seats are bought under Billing, not here.`
                            : "Every seat is in use. Seats are bought under Billing (My Plans, or Sales for a Sales plan), not here.");
                    }
                }
            }
'''
V2_FREE = FREE_ORIG.replace("            let users_applying = values.length;\n", "") + '''            let users_applying = values.length;
            /* MCM_ADD_MEMBER_LICENSING_V2: a company billed by Licensing counts and uses its SEATS, one plan per person. */
            let licensedSeats = null;
            {
                const isLicensed = yield database_1.sequelize.query("SELECT 1 AS x FROM licensing_subscriptions WHERE company_uuid = :c LIMIT 1", { replacements: { c: company_uuid }, type: "SELECT" }).catch(() => []);
                if (isLicensed.length) {
                    licensedSeats = yield database_1.sequelize.query("SELECT l.uuid AS uuid, COALESCE(l.plan_uuid, s.main_plan_uuid) AS plan_uuid FROM company_licenses l JOIN licensing_subscriptions s ON s.company_uuid = l.company_uuid WHERE l.company_uuid = :c AND l.user_uuid IS NULL AND l.is_license_revoked = 0 AND (l.seat_status IS NULL OR l.seat_status = 'unassigned') ORDER BY l.created_at", { replacements: { c: company_uuid }, type: "SELECT" });
                    licenses_remaining = licensedSeats.length;
                    if (users_applying > licenses_remaining) {
                        return _super.sendError.call(this, res, licenses_remaining
                            ? `Only ${licenses_remaining} free seat${licenses_remaining === 1 ? "" : "s"} left for ${users_applying} people. Seats are bought under Billing, not here.`
                            : "Every seat is in use. Seats are bought under Billing (My Plans, or Sales for a Sales plan), not here.");
                    }
                    /* Each person needs a free seat of the plan chosen for them. */
                    const wantedCount = {};
                    for (let i = 0; i < users_applying; i++) {
                        const w = seatPlanWanted[i] || "";
                        if (w) wantedCount[w] = (wantedCount[w] || 0) + 1;
                    }
                    for (const w of Object.keys(wantedCount)) {
                        const have = licensedSeats.filter((x) => x.plan_uuid === w).length;
                        if (have < wantedCount[w]) {
                            const named = yield Plan_1.default.findOne({ where: { uuid: w }, attributes: ["plan_name"] }).catch(() => null);
                            const nm = (named && named.plan_name) || "that plan";
                            return _super.sendError.call(this, res, `Only ${have} free ${nm} seat${have === 1 ? "" : "s"} for ${wantedCount[w]} ${wantedCount[w] === 1 ? "person" : "people"}. Buy the seats first, then add them.`);
                        }
                    }
                }
            }
'''
SEAT_ORIG = '''                            const emptyLicense = yield CompanyLicense_1.default.findOne({
                                where: {
                                    company_uuid: company_uuid,
                                    user_uuid: null,
                                },
                                limit: 1,
                            });
                            if (emptyLicense) {
                                yield emptyLicense.destroy();
                            }
                            const createdLicense = yield CompanyLicense_1.default.create({
                                user_uuid: user === null || user === void 0 ? void 0 : user.uuid,
                                company_uuid: company_uuid,
                            });'''
SEAT_TAIL = '''                            else {
                                emptyLicense = yield CompanyLicense_1.default.findOne({
                                    where: {
                                        company_uuid: company_uuid,
                                        user_uuid: null,
                                    },
                                    limit: 1,
                                });
                                if (emptyLicense) {
                                    yield emptyLicense.destroy();
                                }
                                createdLicense = yield CompanyLicense_1.default.create({
                                    user_uuid: user === null || user === void 0 ? void 0 : user.uuid,
                                    company_uuid: company_uuid,
                                });
                            }'''
UPDATE = '''yield database_1.sequelize.query("UPDATE company_licenses SET user_uuid = :u, seat_status = 'assigned', assigned_at = NOW(), updated_at = NOW() WHERE uuid = :id AND user_uuid IS NULL", { replacements: { u: user === null || user === void 0 ? void 0 : user.uuid, id: emptyLicense.uuid } });'''
V1_SEAT = '''                            let emptyLicense = null;
                            let createdLicense = null;
                            if (licensedSeats) {
                                /* MCM_ADD_MEMBER_LICENSING_V1: the person takes a free seat; the row keeps its plan. */
                                emptyLicense = licensedSeats.shift() || null;
                                if (emptyLicense) {
                                    ''' + UPDATE + '''
                                    createdLicense = { uuid: emptyLicense.uuid };
                                }
                            }
''' + SEAT_TAIL
V2_SEAT = '''                            let emptyLicense = null;
                            let createdLicense = null;
                            if (licensedSeats) {
                                /* MCM_ADD_MEMBER_LICENSING_V2: the person takes a free seat of THEIR plan; the row keeps it. */
                                const wantedPlan = seatPlanWanted[createdUsers.indexOf(user)] || "";
                                const at = wantedPlan ? licensedSeats.findIndex((x) => x.plan_uuid === wantedPlan) : 0;
                                emptyLicense = at >= 0 ? licensedSeats.splice(at, 1)[0] : null;
                                if (emptyLicense) {
                                    ''' + UPDATE + '''
                                    createdLicense = { uuid: emptyLicense.uuid };
                                }
                            }
''' + SEAT_TAIL
LOOP_ORIG = '''            let index = 0;
            /**
             * VALIDATE EACH USER IN LOOP
             */
            for (let user of users) {
'''
LOOP_V2 = '''            let index = 0;
            /* MCM_ADD_MEMBER_LICENSING_V2: the plan chosen for each person travels beside the row, not inside it. */
            const seatPlanWanted = [];
            /**
             * VALIDATE EACH USER IN LOOP
             */
            for (let user of users) {
                if (user && user.plan_uuid !== undefined) {
                    seatPlanWanted[index] = String(user.plan_uuid || "").trim();
                    delete user.plan_uuid;
                }
'''

def swap(s, old, new, what):
    if s.count(old) != 1:
        sys.exit(f"addMember ({what}) is not the expected version - nothing changed.")
    return s.replace(old, new)

if V2 not in s:
    if V1 in s:                      # upgrade: put V1's text back to the original, then apply V2
        s = swap(s, V1_FREE, FREE_ORIG, "V1 free count")
        s = swap(s, V1_SEAT, SEAT_ORIG, "V1 seat step")
    s = swap(s, FREE_ORIG, V2_FREE, "free count")
    s = swap(s, SEAT_ORIG, V2_SEAT, "seat step")
    s = swap(s, LOOP_ORIG, LOOP_V2, "loop")
    open(p, "w").write(s)
print("patched")
