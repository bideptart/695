#!/usr/bin/env python3
"""Plan list visibility (closes the Change plan leak).

GET /api/plan/list filtered on status only, so a plan hidden from the pricing page
(show_on_pricing = 0) was still listed - and selectable - from inside the portal.
Now the list is what is for sale, plus the caller's OWN plan when a valid login token
is on the request: the Plan, Storage and Change plan screens look their own plan up in
this list, and 67 grandfathered companies sit on hidden plans. No token, or a bad one,
means the public list, never an error - the pricing page calls this with no token.

Idempotent, anchored. Usage: <dist dir>"""
import sys, os, shutil, time
d = sys.argv[1]; stamp = time.strftime("%Y%m%d-%H%M%S")
p = os.path.join(d, "controllers/PlanController.js"); s = open(p).read()
if "plan-list-visibility" in s:
    print("already patched"); sys.exit(0)

old_req = 'const database_1 = require("../config/database");\n'
new_req = old_req + (
    'const User_1 = __importDefault(require("../models/User")); // plan-list-visibility\n'
    'const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));\n')
assert s.count(old_req) == 1, ("requires anchor", s.count(old_req))

old_where = """            // Build query options
            const queryOptions = {
                where: Object.assign(Object.assign({}, (search && {
                    name: { [sequelize_1.Op.like]: `%${search}%` }, // Assuming `name` is a searchable column
                })), { status: 'A' }),"""
new_where = """            // plan-list-visibility: the public list is what is for sale (show_on_pricing).
            // A signed-in caller also gets the plan their company is on, even when it is
            // hidden from new customers - the Plan, Storage and Change plan screens look
            // their own plan up in this list. An invalid or absent token means the public
            // list, never an error: the pricing page calls this with no token at all.
            let ownPlanUuid = null;
            try {
                const header = String((req.headers && req.headers.authorization) || "");
                const parts = header.split(" ");
                if (parts.length === 2 && parts[0] === "Bearer" && process.env.JWT_SECRET) {
                    const decoded = jsonwebtoken_1.default.verify(parts[1], process.env.JWT_SECRET);
                    const userUuid = String((decoded && decoded.uuid) || "").trim();
                    if (userUuid) {
                        const user = yield User_1.default.findOne({ where: { uuid: userUuid }, attributes: ["uuid", "company_uuid"] });
                        if (user && user.company_uuid) {
                            const company = yield Company_1.default.findOne({ where: { uuid: user.company_uuid }, attributes: ["uuid", "plan_uuid"] });
                            ownPlanUuid = company && company.plan_uuid ? String(company.plan_uuid) : null;
                        }
                    }
                }
            }
            catch (e) {
                ownPlanUuid = null;
            }
            const visibility = ownPlanUuid
                ? { [sequelize_1.Op.or]: [{ show_on_pricing: 1 }, { uuid: ownPlanUuid }] }
                : { show_on_pricing: 1 };
            // Build query options
            const queryOptions = {
                where: Object.assign(Object.assign(Object.assign({}, (search && {
                    name: { [sequelize_1.Op.like]: `%${search}%` }, // Assuming `name` is a searchable column
                })), { status: 'A' }), visibility),"""
assert s.count(old_where) == 1, ("where anchor", s.count(old_where))

shutil.copy2(p, p + ".bak-plan-list-visibility-" + stamp)
open(p, "w").write(s.replace(old_req, new_req).replace(old_where, new_where))
print("patched", p)
