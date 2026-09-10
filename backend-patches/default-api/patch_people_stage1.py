#!/usr/bin/env python3
"""People module, stage 1 — gateway (default-api) dist patch. Idempotent.

  1. middlewares/AuthMiddleware.js   users.last_login_at stamped on activity,
                                     at most once every ten minutes per person
  2. controllers/UserController.js   the people list returns last_login_at and status
  3. routers/personStateRoute.js     POST /api/person/sign-out/:uuid (administrators, in scope)
  4. controllers/PersonStateController.js  the sign-out handler
  5. services/DeletedUserService.js  purge anonymises name/title/profile too;
                                     purgeEverywhere() for the nightly job
  6. app.js                          the 02:30 daily cron calls purgeEverywhere()

Usage: python3 patch_people_stage1.py [--check] [ROOT]   (ROOT = default-api dir with dist/)
"""
import io, os, sys, time

ARGS = [a for a in sys.argv[1:] if not a.startswith("--")]
CHECK = "--check" in sys.argv
ROOT = ARGS[0] if ARGS else os.getcwd()

EDITS = [
    ("middlewares/AuthMiddleware.js", "people-stage1: last sign-in stamp",
     "        next();\n    }\n",
     "        /* People module (10 Sep 2026): last sign-in / last activity, stamped at\n"
     "           most once every ten minutes per person, never on the request path. */\n"
     "        try {\n"
     "            const stampUuid = String((req.auth && (req.auth.uuid || req.auth.user_uuid)) || \"\").trim();\n"
     "            const stampType = String((req.auth && req.auth.type) || \"\");\n"
     "            if (stampUuid && stampType !== \"guest\" && stampType !== \"aiBot\") {\n"
     "                const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000);\n"
     "                User_1.default.update({ last_login_at: new Date() }, { where: { uuid: stampUuid, [sequelize_1.Op.or]: [{ last_login_at: null }, { last_login_at: { [sequelize_1.Op.lt]: tenMinutesAgo } }] }, hooks: false }).catch(() => undefined);\n"
     "            }\n"
     "        }\n"
     "        catch (stampError) { }\n"
     "        next();\n    }\n",
     "People module (10 Sep 2026): last sign-in"),
    ("controllers/UserController.js", "people-stage1: list returns last_login_at + status",
     "                        \"caller_id\",\n                        // \"job_title\",",
     "                        \"caller_id\",\n                        \"last_login_at\",\n                        \"status\",\n                        // \"job_title\",",
     "\"last_login_at\",\n                        \"status\",\n                        // \"job_title\","),
    ("routers/personStateRoute.js", "people-stage1: sign-out route",
     "(0, responseHelper_1.catchErrors)(Main.reactivate));\n",
     "(0, responseHelper_1.catchErrors)(Main.reactivate));\n"
     "/* People module (10 Sep 2026): end every session of one person. Administrators, in scope, never yourself. */\n"
     "personStateRoute.post(\"/sign-out/:uuid\", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, (0, PermissionGuard_1.RequireInScope)(\"person.signout\", SCOPE_TARGET), (0, responseHelper_1.catchErrors)(Main.signOut));\n",
     "/sign-out/:uuid"),
    ("controllers/PersonStateController.js", "people-stage1: sign-out handler",
     "    /** POST /api/person/state/:uuid",
     "    /** POST /api/person/sign-out/:uuid - end every session of one person (People module, 10 Sep 2026). */\n"
     "    signOut(req, res) {\n"
     "        const _super = Object.create(null, {\n"
     "            sendError: { get: () => super.sendError },\n"
     "            sendSuccess: { get: () => super.sendSuccess }\n"
     "        });\n"
     "        return __awaiter(this, void 0, void 0, function* () {\n"
     "            const uuid = getString(req.params.uuid);\n"
     "            if (!uuid)\n"
     "                return _super.sendError.call(this, res, \"Invalid user uuid\");\n"
     "            const { company_uuid } = req.auth;\n"
     "            const row = yield PersonStateService_1.default.stateOf(company_uuid, uuid);\n"
     "            if (!row)\n"
     "                return _super.sendError.call(this, res, \"Person not found.\", null, 404);\n"
     "            const sessions_ended = yield PersonStateService_1.default.endAllSessions(uuid);\n"
     "            console.log(`PersonStateController: ${req.auth.uuid} signed out ${uuid} everywhere (company ${company_uuid}, ${sessions_ended} session(s) ended)`);\n"
     "            return _super.sendSuccess.call(this, res, sessions_ended ? `Signed out on ${sessions_ended} device(s).` : \"They were not signed in anywhere.\", { uuid, sessions_ended });\n"
     "        });\n"
     "    }\n"
     "    /** POST /api/person/state/:uuid",
     "signOut(req, res)"),
    ("services/DeletedUserService.js", "people-stage1: purge anonymises the name too",
     "yield User_1.default.update({ email, phone: null }, { where: { uuid: row.uuid, company_uuid }, paranoid: false, hooks: false });",
     "yield User_1.default.update({ email, phone: null, first_name: \"Removed\", last_name: \"person\", job_title: null, profile: null, caller_id: null }, { where: { uuid: row.uuid, company_uuid }, paranoid: false, hooks: false });",
     "first_name: \"Removed\", last_name: \"person\""),
    ("services/DeletedUserService.js", "people-stage1: purgeEverywhere",
     "    static listDeleted(company_uuid) {\n",
     "    /** The nightly job: every company with removed people past the window (People module, 10 Sep 2026). */\n"
     "    static purgeEverywhere() {\n"
     "        return __awaiter(this, void 0, void 0, function* () {\n"
     "            const cutoff = new Date(Date.now() - removalRouting_1.RESTORE_WINDOW_HOURS * 60 * 60 * 1000);\n"
     "            const rows = yield User_1.default.findAll({\n"
     "                where: { deleted_at: { [sequelize_1.Op.ne]: null, [sequelize_1.Op.lt]: cutoff }, email: { [sequelize_1.Op.notLike]: \"deleted+%\" } },\n"
     "                attributes: [\"company_uuid\"], group: [\"company_uuid\"], paranoid: false, raw: true,\n"
     "            });\n"
     "            let total = 0;\n"
     "            for (const row of rows) {\n"
     "                const company_uuid = String((row && row.company_uuid) || \"\").trim();\n"
     "                if (!company_uuid) continue;\n"
     "                try {\n"
     "                    total += yield this.purgeExpired(company_uuid);\n"
     "                }\n"
     "                catch (error) {\n"
     "                    console.error(`DeletedUserService.purgeEverywhere: company ${company_uuid}:`, (error && error.message) || error);\n"
     "                }\n"
     "            }\n"
     "            console.log(`DeletedUserService: nightly purge anonymised ${total} removed people across ${rows.length} companies`);\n"
     "            return total;\n"
     "        });\n"
     "    }\n"
     "    static listDeleted(company_uuid) {\n",
     "static purgeEverywhere()"),
    ("app.js", "people-stage1: nightly purge",
     "            yield cronHandle.cleanupDeletedDIDNumbersCron();\n",
     "            yield cronHandle.cleanupDeletedDIDNumbersCron();\n"
     "            /* People module (10 Sep 2026): anonymise removed people past the 72-hour window, every company. */\n"
     "            try {\n"
     "                yield require(\"./services/DeletedUserService\").default.purgeEverywhere();\n"
     "            }\n"
     "            catch (purgeError) {\n"
     "                console.error(\"nightly people purge failed:\", (purgeError && purgeError.message) || purgeError);\n"
     "            }\n",
     "nightly people purge"),
]

def main():
    ok = True
    stamp = time.strftime("%Y%m%d-%H%M%S")
    for rel, what, anchor, replacement, marker in EDITS:
        path = os.path.join(ROOT, "dist", rel)
        s = io.open(path, encoding="utf-8").read()
        if marker in s:
            print(f"{rel}: {what}: already applied"); continue
        n = s.count(anchor)
        if n != 1:
            print(f"{rel}: {what}: anchor found {n} times, expected 1 - NOT written"); ok = False; continue
        if CHECK:
            print(f"{rel}: {what}: would apply"); continue
        bak = f"{path}.bak-people1-{stamp}"
        if not os.path.exists(bak):
            io.open(bak, "w", encoding="utf-8").write(s)
        io.open(path, "w", encoding="utf-8").write(s.replace(anchor, replacement))
        print(f"{rel}: {what}: applied (backup {os.path.basename(bak)})")
    return 0 if ok else 2

if __name__ == "__main__":
    sys.exit(main())
