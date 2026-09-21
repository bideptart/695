"""default-api dist/controllers/AuthController.js - MA-4, logout is self only.

Live on 104.194.8.181 (`mcm-api-new`), md5 52f2989ae5e68be2928e9f9cf4ca008e:
the logout route carries a privilege gate marked MCM_LOGOUT_PRIVILEGE_GATE_V1
(1 occurrence) that exists NOWHERE in the source. It lets an ADMIN or a GLOBAL
end somebody else's sessions, with a same-company check.

MA-4 IS STRICTLY STRICTER, AND IS ADDED IN FRONT, NOT INSTEAD. The live gate's
bytes are not touched. Rolling this clause back therefore cannot leave the
route ungated: the worst case is the protection the box has had since 19 Sep.
MA-4 adds two things the live gate does not have:

  * a caller with no uuid is refused 401 rather than falling through to
    normalizedUserUuid = "";
  * the route becomes SELF ONLY.

Signing somebody else out moves to POST /api/person/sign-out/:uuid, which is
live on 181 in routers/personStateRoute.js:23 behind RequireAdminRole and
RequireInScope("person.signout", SCOPE_TARGET) - and which the office-scope
patch also puts on the group admin's forbidden list.

BEFORE DEPLOYING, ONE THING MUST BE CHECKED THAT CANNOT BE CHECKED FROM HERE:
whether any screen still calls this logout route with somebody else's uuid. If
one does, it must move to /api/person/sign-out/:uuid in the same release. That
is why this is a separate patcher from the C2 mint: the two can be deployed
and rolled back independently.
"""

MARKER = "MCM_MA4_LOGOUT_SELF_ONLY_V1"

OLD_GATE_HEAD = '''                const authUser = request === null || request === void 0 ? void 0 : request.auth;
                /*MCM_LOGOUT_PRIVILEGE_GATE_V1*/'''

NEW_GATE_HEAD = '''                const authUser = request === null || request === void 0 ? void 0 : request.auth;
                /*''' + MARKER + ''' - self only; signing others out is POST /api/person/sign-out/:uuid. */
                {
                    const mcmMa4Caller = String((authUser && authUser.uuid) || "").trim();
                    const mcmMa4Requested = String(user_uuid === null || user_uuid === undefined ? "" : user_uuid).trim();
                    if (!mcmMa4Caller) {
                        return _super.sendError.call(this, res, "Un-authenticate or deleted User", null, 401);
                    }
                    if (mcmMa4Requested && mcmMa4Requested !== mcmMa4Caller) {
                        return _super.sendError.call(this, res, "You can only sign out your own sessions.", null, 403);
                    }
                }
                /*MCM_LOGOUT_PRIVILEGE_GATE_V1*/'''

SPEC = {
    "marker": MARKER,
    "service": "default-api (104.194.8.181, /var/www/prod/default-api/dist)",
    "target": "controllers/AuthController.js",
    "expected_md5": "52f2989ae5e68be2928e9f9cf4ca008e",
    # THE BASE PIN, added in RC2 phase 3. MA-4 is deliberately independent of
    # step 6, so all FOUR positions it can legitimately land on are named and
    # every one of them was measured against today's live bytes. Anything else
    # is a file nobody in this programme has read.
    "require_md5": [
        "52f2989ae5e68be2928e9f9cf4ca008e",
        "c8c98ee647d9c22394b0b9d0eee95aac",
        "cea078b9bee5db76230ab2cfbeae7740",
        "2013a8214567fcfffae45783c0987fce",
    ],
    "require_md5_notes": {
        "52f2989ae5e68be2928e9f9cf4ca008e": "181 on 21 Sep, nothing applied",
        "c8c98ee647d9c22394b0b9d0eee95aac": "after D-1 only",
        "cea078b9bee5db76230ab2cfbeae7740": "after step 6 only (D-1 held back)",
        "2013a8214567fcfffae45783c0987fce": "after D-1 then step 6 - the deploy order",
    },
    "anchors": [
        ("/*MCM_LOGOUT_PRIVILEGE_GATE_V1*/", 1),
        ("logoutPrivilegeGate: could not resolve the caller's role:", 1),
        (OLD_GATE_HEAD, 1),
    ],
    "edits": [("MA-4 self-only clause in front of the live gate", OLD_GATE_HEAD, NEW_GATE_HEAD, 1)],
    "install": [],
    "guard_keys": [],
}
