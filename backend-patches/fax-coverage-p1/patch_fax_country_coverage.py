#!/usr/bin/env python3
"""Make the fax country list answer from carrier coverage, not the price list.

faxDidCountryList read did_countries_package_cost - a PRICE table - to decide
what was available. It knows nothing about carrier stock, so 31 of the
country/type combinations it advertised could not be filled, and 6 the carrier
did have were refused.

This patch leaves the endpoint's response shape untouched. It only makes
local.isAvailable and toll_free.isAvailable tell the truth, and drops countries
where nothing is sellable. The frontend needs no change.

Usage: patch_fax_country_coverage.py --check|--apply <path to FaxController.js>
"""
import sys, re, io

LOOKUP = '''                /* Availability is a carrier fact joined to a commercial choice, and
                   neither lives in the price table. fax_number_coverage holds
                   is_covered (what Telnyx can deliver, refreshed nightly) and
                   is_enabled (what we sell). Only both-true is offerable. */
                const mcmCoverageRows = yield database_1.sequelize.query("SELECT country_code_iso2 AS cc, number_type AS nt, (is_enabled = 1 AND is_covered = 1) AS sellable FROM fax_number_coverage", { type: sequelize_1.QueryTypes.SELECT });
                const mcmCoverage = {};
                for (const mcmRow of mcmCoverageRows || []) {
                    const mcmCc = String(mcmRow.cc || "").toUpperCase();
                    if (!mcmCoverage[mcmCc]) {
                        mcmCoverage[mcmCc] = { local: false, toll_free: false };
                    }
                    mcmCoverage[mcmCc][mcmRow.nt] = Number(mcmRow.sellable) === 1;
                }
                const mcmSellableCountries = Object.keys(mcmCoverage).filter((mcmCc) => mcmCoverage[mcmCc].local || mcmCoverage[mcmCc].toll_free);
                /* An empty coverage table means the nightly sweep has not run.
                   Offering nothing is safer than offering everything blindly. */
                where.country_code_iso2 = { [sequelize_1.Op.in]: mcmSellableCountries.length ? mcmSellableCountries : ["\\u0000none"] };
'''

OVERLAY = '''                /* Overwrite the price table's optimistic flags with what the
                   carrier will actually sell. Same field names, so every caller
                   keeps working; they just stop being lied to. */
                for (const mcmCountryRow of (result && result.rows) || []) {
                    const mcmFlags = mcmCoverage[String(mcmCountryRow.country_code_iso2 || "").toUpperCase()] || { local: false, toll_free: false };
                    if (mcmCountryRow.local && typeof mcmCountryRow.local === "object") {
                        mcmCountryRow.local = Object.assign({}, mcmCountryRow.local, { isAvailable: mcmFlags.local });
                    }
                    if (mcmCountryRow.toll_free && typeof mcmCountryRow.toll_free === "object") {
                        mcmCountryRow.toll_free = Object.assign({}, mcmCountryRow.toll_free, { isAvailable: mcmFlags.toll_free });
                    }
                }
'''

IMPORT_ANCHOR = 'const sequelize_1 = require("sequelize");'
IMPORT_ADD = 'const sequelize_1 = require("sequelize");\nconst database_1 = require("../config/database");'

LOOKUP_ANCHOR = '                if (andConditions.length > 0) {\n'
OVERLAY_ANCHOR = '                return this.sendSuccess(res, globalResponse_1.default.SUCCESS, yield (0, paginate_1.paginate)(req, result, { page: pageNumber, limit: limitNumber }), 200);\n'

MARKER = "MCM_FAX_COVERAGE_V1"


def main():
    if len(sys.argv) != 3 or sys.argv[1] not in ("--check", "--apply"):
        print(__doc__)
        return 2
    mode, path = sys.argv[1], sys.argv[2]
    src = io.open(path, encoding="utf-8").read()

    if MARKER in src:
        print("0 files ready (already applied)")
        return 0

    problems = []
    if src.count(IMPORT_ANCHOR) != 1:
        problems.append("sequelize import anchor x%d" % src.count(IMPORT_ANCHOR))
    if src.count(LOOKUP_ANCHOR) != 1:
        problems.append("andConditions anchor x%d" % src.count(LOOKUP_ANCHOR))
    if src.count(OVERLAY_ANCHOR) != 1:
        problems.append("sendSuccess anchor x%d" % src.count(OVERLAY_ANCHOR))
    if 'require("../config/database")' in src:
        problems.append("database already imported - review by hand")
    if problems:
        print("REFUSING: " + "; ".join(problems))
        return 1

    out = src.replace(IMPORT_ANCHOR, IMPORT_ADD, 1)
    out = out.replace(LOOKUP_ANCHOR, LOOKUP + LOOKUP_ANCHOR, 1)
    out = out.replace(OVERLAY_ANCHOR, OVERLAY + OVERLAY_ANCHOR, 1)
    out = out.replace(IMPORT_ADD, IMPORT_ADD + "\n/* " + MARKER + " */", 1)

    if mode == "--check":
        print("1 file ready")
        return 0

    io.open(path, "w", encoding="utf-8").write(out)
    print("patched " + path)
    return 0


sys.exit(main())
