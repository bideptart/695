"""Stop the people picker returning users from OTHER companies.

Applied to the COMPILED dist on api2:
    dist/controllers/Tenant/TenantForwardingActionController.js

This is a tenant-isolation fix, not a cosmetic one. Treat it as such.

What was happening
------------------
`POST /api/tenant/forwarding-action/type` with `type: "EXTENSION"` is the people
picker behind sixteen screens - queue members, department members, skills,
campaign agents, call handling, voicemail targets, AI agent, holidays,
forwarding, and the call-log filters.

Its user query built the WHERE clause like this:

    let where = {};
    if (site_uuid) {
        ...
        where = { site_uuid, company_uuid };
    }
    // no else

`company_uuid` was only applied INSIDE the site branch. Any caller that asked
for every site - which several deliberately do - left `where` as `{}`, and
`User.findAndCountAll({ where: {} })` returns **every user in the database**.

Observed on production 2026-09-09. An admin of "TestersCompany" (which has
exactly two live users, extensions 1000 and 7229) was shown a picker offering:

    User six  ext 6711   ->  UCaaS 2
    User ten  ext 7876   ->  UCaaS 2
    User six  ext 5702   ->  UCaaS 3
    User ten  ext 6218   ->  TechTestCompany

Four other customers' staff - names, emails and extensions - visible to, and
addable by, an unrelated tenant's administrator. It was reported as "removed
users keep appearing", which is exactly how it looks from the inside: the
admin does not recognise the names, because those people were never theirs.

Adding one of them would have written another company's user_uuid into this
tenant's skill roster / queue / campaign.

Why soft-delete was NOT the cause, so nobody re-investigates it
--------------------------------------------------------------
The User model is `paranoid: true` and 4,029 of 4,089 user rows are
soft-deleted. Paranoid is working: were it broken, every picker would list
four thousand people. All six people in the reported screenshot have
`deleted_at IS NULL` and `status = 'ACTIVE'` - they are live users, just not
this company's.

The fix
-------
Scope by company ALWAYS; narrow by site only when one is given.

Also hardened: the site lookup now validates `uuid AND company_uuid`, so a
caller cannot pass another company's site id and have it accepted.

Also corrected: `search` was previously only honoured inside the site branch,
so searching without a site silently did nothing. It now applies in both cases,
combined with the company scope.

Usage
-----
    python3 patch_forwarding_action_tenant_scope.py --check [DIST_ROOT]
    python3 patch_forwarding_action_tenant_scope.py [DIST_ROOT]
"""

import io
import os
import sys

DIST_DEFAULT = "/var/www/prod/default-api/dist"
TARGET_REL = "controllers/Tenant/TenantForwardingActionController.js"
APPLIED_MARKER = "company_uuid is not optional"

OLD = '''                    let where = {};
                    if (site_uuid) {
                        const validateSite = yield Site_1.default.findOne({
                            where: { uuid: site_uuid },
                        });
                        if (!validateSite) {
                            return res.status(422).json({ message: "Invalid Site ID" });
                        }
                        where = {
                            site_uuid,
                            company_uuid,
                        };
                        if (search) {
                            const searchTerm = search.trim();
                            where = {
                                site_uuid,
                                company_uuid,
                                [sequelize_1.Op.or]: [
                                    { email: { [sequelize_1.Op.like]: `%${searchTerm}%` } },
                                    { extension: { [sequelize_1.Op.like]: `%${searchTerm}%` } },
                                    {
                                        [sequelize_1.Op.or]: [
                                            sequelize_1.Sequelize.where(sequelize_1.Sequelize.fn("concat", sequelize_1.Sequelize.col("first_name"), " ", sequelize_1.Sequelize.col("last_name")), { [sequelize_1.Op.like]: `%${searchTerm}%` }),
                                            sequelize_1.Sequelize.where(sequelize_1.Sequelize.fn("concat", sequelize_1.Sequelize.col("last_name"), " ", sequelize_1.Sequelize.col("first_name")), { [sequelize_1.Op.like]: `%${searchTerm}%` }),
                                        ],
                                    },
                                ],
                            };
                        }
                    }'''

NEW = '''                    /* company_uuid is not optional. It used to be applied only
                       inside `if (site_uuid)`, so any caller asking for every site
                       - the skills picker among them - left `where` as {} and this
                       query returned EVERY user in the database. One tenant's
                       administrator was shown, and could add, other customers'
                       staff. Scope by company first, then narrow by site. */
                    let where = { company_uuid };
                    if (site_uuid) {
                        /* Validate the site within THIS company, so another
                           company's site id cannot be passed in and accepted. */
                        const validateSite = yield Site_1.default.findOne({
                            where: { uuid: site_uuid, company_uuid },
                        });
                        if (!validateSite) {
                            return res.status(422).json({ message: "Invalid Site ID" });
                        }
                        where.site_uuid = site_uuid;
                    }
                    if (search) {
                        /* Search used to be honoured only when a site was given,
                           so searching without one silently did nothing. */
                        const searchTerm = search.trim();
                        where[sequelize_1.Op.or] = [
                            { email: { [sequelize_1.Op.like]: `%${searchTerm}%` } },
                            { extension: { [sequelize_1.Op.like]: `%${searchTerm}%` } },
                            {
                                [sequelize_1.Op.or]: [
                                    sequelize_1.Sequelize.where(sequelize_1.Sequelize.fn("concat", sequelize_1.Sequelize.col("first_name"), " ", sequelize_1.Sequelize.col("last_name")), { [sequelize_1.Op.like]: `%${searchTerm}%` }),
                                    sequelize_1.Sequelize.where(sequelize_1.Sequelize.fn("concat", sequelize_1.Sequelize.col("last_name"), " ", sequelize_1.Sequelize.col("first_name")), { [sequelize_1.Op.like]: `%${searchTerm}%` }),
                                ],
                            },
                        ];
                    }'''


def main() -> None:
    args = [a for a in sys.argv[1:] if a != "--check"]
    check_only = "--check" in sys.argv
    path = os.path.join(args[0] if args else DIST_DEFAULT, TARGET_REL)

    if not os.path.exists(path):
        raise SystemExit("missing file: %s" % path)
    text = io.open(path, encoding="utf-8").read()

    if APPLIED_MARKER in text:
        print("SKIP  %s - already applied" % TARGET_REL)
        return

    count = text.count(OLD)
    if count != 1:
        raise SystemExit("anchor matched %d times, expected 1 - aborted" % count)

    print("OK    %s - anchor matched once" % TARGET_REL)
    if check_only:
        print("\n--check: ready to patch, nothing written")
        return

    io.open(path, "w", encoding="utf-8").write(text.replace(OLD, NEW))
    print("PATCHED %s" % path)
    print("\nDone. Restart required:  pm2 reload default-api")


if __name__ == "__main__":
    main()
