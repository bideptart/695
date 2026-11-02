#!/usr/bin/env python3
"""People > Add people for a company billed by Licensing (MCM_ADD_MEMBER_LICENSING_V1).

The real add-member pipeline already creates the person, e-mails the invite
link (UserInviteService) and finishes through the accept-invite page. Licensing
refused it outright, so Licensing-billed companies had no working way to add
somebody. This lets it run for them, on Licensing's seats:

  * routes/userRoute.js: /add-member no longer goes through billingGuard.
  * UserController.addMember, for a company that has a licensing_subscriptions
    row only: the free count is the company's free SEATS (company_licenses rows
    with no person, not revoked, not reserved by an invitation); more people
    than free seats is refused (nothing is bought or charged by this route);
    each new person TAKES a free seat (the row is updated in place, keeping its
    plan) instead of the old destroy-and-create, which lost the seat's plan.
Every other company is untouched.   usage: patch.py <dist-dir>
"""
import sys

MARK = "MCM_ADD_MEMBER_LICENSING_V1"
dist = sys.argv[1]

# ---- 1. the route
p = f"{dist}/routers/userRoute.js"
s = open(p).read()
if MARK not in s:
    a = 'userRoute.post("/add-member", AuthMiddleware_1.default, require("../helpers/licensing/billingGuard").refuseIfLicensing /*MCM_LICENSING_V1*/, RoleGuard_1.RequireAdminRole,'
    b = 'userRoute.post("/add-member", AuthMiddleware_1.default, /*' + MARK + ': Licensing seats are used by addMember itself*/ RoleGuard_1.RequireAdminRole,'
    if s.count(a) != 1:
        sys.exit("userRoute.js is not the expected version - nothing changed.")
    open(p, "w").write(s.replace(a, b))

# ---- 2. the controller
p = f"{dist}/controllers/UserController.js"
s = open(p).read()
if MARK not in s:
    a = "            let licenses_remaining = licenses - totalUsers;\n            let users_applying = values.length;\n"
    b = a.replace("            let users_applying = values.length;\n", "") + '''            let users_applying = values.length;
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
    if s.count(a) != 1:
        sys.exit("addMember (free count) is not the expected version - nothing changed.")
    s = s.replace(a, b)

    a = '''                            const emptyLicense = yield CompanyLicense_1.default.findOne({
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
    b = '''                            let emptyLicense = null;
                            let createdLicense = null;
                            if (licensedSeats) {
                                /* MCM_ADD_MEMBER_LICENSING_V1: the person takes a free seat; the row keeps its plan. */
                                emptyLicense = licensedSeats.shift() || null;
                                if (emptyLicense) {
                                    yield database_1.sequelize.query("UPDATE company_licenses SET user_uuid = :u, seat_status = 'assigned', assigned_at = NOW(), updated_at = NOW() WHERE uuid = :id AND user_uuid IS NULL", { replacements: { u: user === null || user === void 0 ? void 0 : user.uuid, id: emptyLicense.uuid } });
                                    createdLicense = { uuid: emptyLicense.uuid };
                                }
                            }
                            else {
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
    if s.count(a) != 1:
        sys.exit("addMember (seat step) is not the expected version - nothing changed.")
    s = s.replace(a, b)
    open(p, "w").write(s)
print("patched")
