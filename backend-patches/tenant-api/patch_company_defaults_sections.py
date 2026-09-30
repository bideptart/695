#!/usr/bin/env python3
"""Company > Policies > "Who may listen to call recordings" reaches the gate.

RecordingAccessFilter (live tenant-api, dist-only) judges who may hear a
recording from readCompanyDefaults(), which read ONLY the old "Company Default"
template row. The website has saved company settings one row per section into
`company_settings` since 3 Sep 2026, so a Policies save through the new store
never reached the gate: it kept judging on a record that could be months stale.

Anchored, idempotent patch of the two LIVE dist files (both carry hand-applied
changes and are never replaced whole):

  dist/helpers/companyDefaults.js
    fetchCompanyDefaults() reads `company_settings` first and folds the rows
    with the service's own foldSectionsIntoTemplate(); a missing or empty table
    falls back to the template row exactly as before. The template list keeps
    injecting the template row only (fetchCompanyTemplateRow), because a record
    with no row to save back to has no business in that list.
  dist/repositories/CompanySettingsRepository.js
    a section save also clears the gate's one-minute copy, so an admin's change
    is judged on their very next request.

    python3 patch_company_defaults_sections.py            # dry run
    python3 patch_company_defaults_sections.py --apply    # backup + write
    HELPER=/copy/companyDefaults.js REPO=/copy/CompanySettingsRepository.js python3 ...
"""
import hashlib, os, shutil, sys, time

HELPER = os.environ.get("HELPER", "/var/www/prod/tenant-api/dist/helpers/companyDefaults.js")
REPO = os.environ.get("REPO", "/var/www/prod/tenant-api/dist/repositories/CompanySettingsRepository.js")

HELPER_REPLACEMENTS = [
    (
        "require the section fold",
        'const database_1 = __importDefault(require("../config/database"));\n',
        'const database_1 = __importDefault(require("../config/database"));\n'
        'const companySettingsSections_1 = require("./companySettingsSections");\n',
    ),
    (
        "export fetchCompanyTemplateRow",
        "exports.withCompanyDefaultRow = exports.invalidateCompanyDefaults = exports.readCompanyDefaults = exports.fetchCompanyDefaults = exports.mergeCompanyDefaultRows = exports.COMPANY_DEFAULT_TEMPLATE_NAME = void 0;\n",
        "exports.withCompanyDefaultRow = exports.invalidateCompanyDefaults = exports.readCompanyDefaults = exports.fetchCompanyDefaults = exports.fetchCompanyTemplateRow = exports.mergeCompanyDefaultRows = exports.COMPANY_DEFAULT_TEMPLATE_NAME = void 0;\n",
    ),
    (
        "sections first, template second",
        '''const fetchCompanyDefaults = async (tenantDbName) => {
    if (!tenantDbName)
        return null;
    try {
        const sequelize = (0, database_1.default)(tenantDbName);
        /* A plain query rather than the Sequelize model on purpose. The model
           class in this service is shared and re-pointed at whichever company's
           database was used last, which is safe enough inside one request but not
           worth the risk from a helper that many requests reach. */
        const rows = (await sequelize.query("SELECT uuid, name, settings, greetings, created_by, updated_at " +
            "FROM user_template WHERE name = :name", {
            replacements: { name: exports.COMPANY_DEFAULT_TEMPLATE_NAME },
            type: sequelize_1.QueryTypes.SELECT,
        }));
        return (0, exports.mergeCompanyDefaultRows)(rows);
    }
    catch (error) {
        /* Logged, never raised. A company whose rules cannot be read is treated
           as a company that has not set any, which is today's behaviour. */
        console.error(`companyDefaults: could not read the company record for ${tenantDbName}.`, (error === null || error === void 0 ? void 0 : error.message) || error);
        return null;
    }
};
exports.fetchCompanyDefaults = fetchCompanyDefaults;
''',
        '''/* The per-section store (`company_settings`, one row per section, the store the
   website has written since 3 Sep 2026) folded into the template shape. Sections
   win when any exist; a missing or empty table means "read the old place", the
   same rule the switch's company_section() follows. Returned with an empty uuid:
   there is no template row to send a save back to. */
const fetchFromSections = async (sequelize) => {
    let rows;
    try {
        rows = (await sequelize.query("SELECT section, settings, version, updated_by, updated_at FROM company_settings", {
            type: sequelize_1.QueryTypes.SELECT,
        }));
    }
    catch (error) {
        const message = String((error === null || error === void 0 ? void 0 : error.message) || error);
        if (/doesn't exist|ER_NO_SUCH_TABLE|no such table/i.test(message))
            return null;
        throw error;
    }
    if (!Array.isArray(rows) || !rows.length)
        return null;
    const folded = (0, companySettingsSections_1.foldSectionsIntoTemplate)(rows);
    const ordered = rows.slice().sort(byUpdatedAtAscending);
    const newest = ordered[ordered.length - 1];
    return {
        uuid: "",
        name: exports.COMPANY_DEFAULT_TEMPLATE_NAME,
        settings: folded.settings,
        greetings: folded.greetings,
        created_by: (newest === null || newest === void 0 ? void 0 : newest.updated_by) ? String(newest.updated_by) : null,
        updated_at: (newest === null || newest === void 0 ? void 0 : newest.updated_at) || null,
        sourceRowCount: rows.length,
    };
};
/* The old store only: the folded "Company Default" template row(s). */
const fetchCompanyTemplateRow = async (tenantDbName) => {
    if (!tenantDbName)
        return null;
    try {
        const sequelize = (0, database_1.default)(tenantDbName);
        /* A plain query rather than the Sequelize model on purpose. The model
           class in this service is shared and re-pointed at whichever company's
           database was used last, which is safe enough inside one request but not
           worth the risk from a helper that many requests reach. */
        const rows = (await sequelize.query("SELECT uuid, name, settings, greetings, created_by, updated_at " +
            "FROM user_template WHERE name = :name", {
            replacements: { name: exports.COMPANY_DEFAULT_TEMPLATE_NAME },
            type: sequelize_1.QueryTypes.SELECT,
        }));
        return (0, exports.mergeCompanyDefaultRows)(rows);
    }
    catch (error) {
        console.error(`companyDefaults: could not read the company template row for ${tenantDbName}.`, (error === null || error === void 0 ? void 0 : error.message) || error);
        return null;
    }
};
exports.fetchCompanyTemplateRow = fetchCompanyTemplateRow;
const fetchCompanyDefaults = async (tenantDbName) => {
    if (!tenantDbName)
        return null;
    try {
        const sequelize = (0, database_1.default)(tenantDbName);
        const fromSections = await fetchFromSections(sequelize);
        if (fromSections)
            return fromSections;
        return await (0, exports.fetchCompanyTemplateRow)(tenantDbName);
    }
    catch (error) {
        /* Logged, never raised. A company whose rules cannot be read is treated
           as a company that has not set any, which is today's behaviour. */
        console.error(`companyDefaults: could not read the company record for ${tenantDbName}.`, (error === null || error === void 0 ? void 0 : error.message) || error);
        return null;
    }
};
exports.fetchCompanyDefaults = fetchCompanyDefaults;
''',
    ),
    (
        "template list injects the template row only",
        "        const merged = await (0, exports.fetchCompanyDefaults)(tenantDbName);\n",
        "        const merged = await (0, exports.fetchCompanyTemplateRow)(tenantDbName);\n",
    ),
]

REPO_REPLACEMENTS = [
    (
        "migration clears the gate's copy",
        "        (0, exports.invalidateEffectiveSettings)(tenantDbName);\n        return rows.length;\n",
        "        (0, exports.invalidateEffectiveSettings)(tenantDbName);\n        (0, companyDefaults_1.invalidateCompanyDefaults)(tenantDbName);\n        return rows.length;\n",
    ),
    (
        "section save clears the gate's copy",
        "        (0, exports.invalidateEffectiveSettings)(tenantDbName);\n        const saved = await _a.selectOne(sequelize, section);\n",
        "        (0, exports.invalidateEffectiveSettings)(tenantDbName);\n        (0, companyDefaults_1.invalidateCompanyDefaults)(tenantDbName);\n        const saved = await _a.selectOne(sequelize, section);\n",
    ),
]


def md5(p):
    return hashlib.md5(open(p, "rb").read()).hexdigest()


def patch(path, replacements, tag, apply_it):
    src = open(path, encoding="utf-8").read()
    out = src
    print("file :", path)
    print("md5  :", md5(path))
    ok = True
    for label, old, new in replacements:
        if new in out:
            print("  [skip] %-44s already applied" % label)
            continue
        n = out.count(old)
        if n != 1:
            print("  [FAIL] %-44s anchor found %d times, expected 1" % (label, n))
            ok = False
            continue
        out = out.replace(old, new)
        print("  [ ok ] %-44s" % label)
    if not ok:
        sys.exit("ANCHORS DID NOT MATCH - nothing written.")
    print("size change: %+d bytes" % (len(out) - len(src)))
    if out == src:
        print("nothing to do")
        return
    if not apply_it:
        print("DRY RUN. Nothing written.")
        return
    bak = "%s.bak-%s-%s" % (path, tag, time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(path, bak)
    open(path, "w", encoding="utf-8").write(out)
    print("backup:", bak)
    print("md5 now:", md5(path))


def main():
    apply_it = "--apply" in sys.argv
    patch(HELPER, HELPER_REPLACEMENTS, "sections", apply_it)
    patch(REPO, REPO_REPLACEMENTS, "sections", apply_it)
    if apply_it:
        print("Now: pm2 restart tenant-api")
    else:
        print("Re-run with --apply.")


if __name__ == "__main__":
    main()
