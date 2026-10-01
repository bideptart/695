#!/usr/bin/env python3
"""Super-admin company actions on the new backend (104.131.68.96). Marker: admin-company-ops-104-131.

NEW   controllers/Admin/CompanyOpsController.js, routers/Admin/companyOpsRoute.js
EDIT  routers/Admin/index.js              mount /company-ops behind AdminMiddleware
EDIT  controllers/Admin/CompanyController.js  the company search also matches users' emails
EDIT  controllers/CronController.js       the daily expiry job expires only ACTIVE companies. It used to
                                          flip EVERY past-dated company to EXPIRED, so a company a
                                          super-admin had switched off became EXPIRED overnight, and its
                                          admin could renew and reactivate it - undoing the decision.
md5-guarded, all-or-nothing, idempotent. Usage: <dist dir> <files dir> [--check]"""
import sys, os, shutil, time, hashlib
d, F = sys.argv[1], sys.argv[2]; CHECK = "--check" in sys.argv[3:]
TAG = "admin-company-ops-104-131"; md5 = lambda b: hashlib.md5(b).hexdigest()
NEW = ["controllers/Admin/CompanyOpsController.js", "routers/Admin/companyOpsRoute.js"]
EDITS = {
 "routers/Admin/index.js": ("2f805787de0c490ebeb2abd11a6ccd34", [
  ('const addonRoute_1 = __importDefault(require("./addonRoute"));\n',
   'const addonRoute_1 = __importDefault(require("./addonRoute"));\n'
   'const companyOpsRoute_1 = __importDefault(require("./companyOpsRoute")); // admin-company-ops-104-131\n'),
  ('adminRoute.use("/addon", AdminMiddleware_1.default, addonRoute_1.default);\n',
   'adminRoute.use("/addon", AdminMiddleware_1.default, addonRoute_1.default);\n'
   'adminRoute.use("/company-ops", AdminMiddleware_1.default, companyOpsRoute_1.default); // admin-company-ops-104-131\n'),
 ]),
 "controllers/Admin/CompanyController.js": ("5bb68b5571a1e1989860020b34a65038", [
  ('''                        { amount: { [sequelize_1.Op.like]: `%${search}%` } },
                        //{ '$plan.plan_name$': { [Op.like]: `%${search}%` } },
                    ],
                };
            }''',
   '''                        { amount: { [sequelize_1.Op.like]: `%${search}%` } },
                        //{ '$plan.plan_name$': { [Op.like]: `%${search}%` } },
                    ],
                };
                /* admin-company-ops-104-131: the same search bar finds a company by any of its users'
                   emails. At most 500 matching users are read; each adds its company to the OR. */
                const emailHits = String(search).trim().length >= 3 ? yield User_1.default.findAll({
                    where: { email: { [sequelize_1.Op.like]: `%${String(search).trim()}%` } },
                    attributes: ["company_uuid"],
                    raw: true,
                    limit: 500,
                }) : [];
                const emailCompanyUuids = [...new Set(emailHits.map((u) => u.company_uuid).filter(Boolean))];
                if (emailCompanyUuids.length) {
                    where[sequelize_1.Op.or].push({ uuid: { [sequelize_1.Op.in]: emailCompanyUuids } });
                }
            }'''),
 ]),
 "controllers/CronController.js": ("42d60ee93c5069745d80b9515b7bf1f1", [
  ('''                yield Company_1.default.update({
                    plan_status: "EXPIRED",
                }, {
                    where: {
                        plan_expiration_date: {
                            [sequelize_1.Op.lt]: today,
                        },
                    },
                });''',
   '''                yield Company_1.default.update({
                    plan_status: "EXPIRED",
                }, {
                    where: {
                        /* admin-company-ops-104-131: only ACTIVE companies expire, as the query above
                           selects. A switched-off (INACTIVE) company must stay off until a super-admin
                           turns it back on; flipping it to EXPIRED let its admin renew it back to life. */
                        plan_status: "ACTIVE",
                        plan_expiration_date: {
                            [sequelize_1.Op.lt]: today,
                        },
                    },
                });'''),
 ]),
}
problems, writes = [], []
for rel in NEW:
    new = open(os.path.join(F, rel), "rb").read(); p = os.path.join(d, rel)
    if os.path.exists(p):
        if open(p, "rb").read() == new: print(f"  {rel}: already installed")
        else: problems.append(f"{rel}: exists and is not ours")
    else: writes.append((rel, new)); print(f"  {rel}: absent, will be installed")
for rel, (want, edits) in EDITS.items():
    b = open(os.path.join(d, rel), "rb").read(); s = b.decode()
    if TAG in s: print(f"  {rel}: already patched"); continue
    if md5(b) != want: problems.append(f"{rel}: md5 {md5(b)} is not the measured {want}"); continue
    for i, (a, n) in enumerate(edits, 1):
        if s.count(a) != 1: problems.append(f"{rel}: anchor {i} found {s.count(a)} times"); break
        s = s.replace(a, n)
    else: writes.append((rel, s.encode())); print(f"  {rel}: md5 matches, {len(edits)} anchor(s) found once")
if problems: print("\nNOT SAFE - nothing written:"); [print("  - " + x) for x in problems]; sys.exit(1)
if CHECK: print("\n--check: nothing written"); sys.exit(0)
if not writes: print("\nalready installed - nothing written"); sys.exit(0)
stamp = time.strftime("%Y%m%d-%H%M%S")
for rel, data in writes:
    p = os.path.join(d, rel)
    if os.path.exists(p): shutil.copy2(p, p + f".bak-company-ops-{stamp}")
    open(p, "wb").write(data); print(f"  wrote {rel}")
print(f"\ncompany ops: done. Backups *.bak-company-ops-{stamp}; new files to delete on rollback: {', '.join(NEW)}")
