#!/usr/bin/env python3
"""Company > Desk phones > "People may set up their own desk phone" becomes real.

Two LIVE files (both built from source on 7 Sep, no hand patches):
  dist/controllers/SipDeviceController.js  - `mine` now also answers
      self_setup_allowed; new `mineAdd` adds a phone owned by the caller, and
      refuses with 403 when the company switch is off.
  dist/routers/sipDeviceRoute.js           - POST /api/desk-phones/mine/add,
      signed-in only (no admin role: the company switch is the gate).

Needs dist/lib/companySection.js in place first.

    python3 patch_desk_phone_self_setup.py            # dry run (both files)
    python3 patch_desk_phone_self_setup.py --apply
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _patchlib import run

CONTROLLER = [
    (
        "require the section reader",
        'const sipDeviceLogic_1 = require("../lib/sipDeviceLogic");\n',
        'const sipDeviceLogic_1 = require("../lib/sipDeviceLogic");\n'
        'const companySection_1 = require("../lib/companySection");\n',
    ),
    (
        "mine answers self_setup_allowed; mineAdd",
        '''        this.mine = (req, res) => __awaiter(this, void 0, void 0, function* () {
            const { company_uuid, uuid } = req.auth;
            const result = yield SipDeviceService_1.default.listMine(company_uuid, String(uuid));
            return (0, responseHelper_1.sendSuccess)(res, "Success", { result, total: result.length });
        });
''',
        '''        this.mine = (req, res) => __awaiter(this, void 0, void 0, function* () {
            const { company_uuid, uuid, db_name } = req.auth;
            const result = yield SipDeviceService_1.default.listMine(company_uuid, String(uuid));
            /* Told alongside the list so My Phone offers "Add a phone" only when
               the company allows it - the same rule mineAdd enforces. */
            const self_setup_allowed = yield SipDeviceController.selfSetupAllowed(db_name, company_uuid, String(uuid));
            return (0, responseHelper_1.sendSuccess)(res, "Success", { result, total: result.length, self_setup_allowed });
        });
        /* A person adds a phone for themselves. The owner is taken from the
           session, never from the body, and no room extension is accepted, so
           this route can never make somebody else's phone. */
        this.mineAdd = (req, res) => __awaiter(this, void 0, void 0, function* () {
            var _m;
            const { company_uuid, uuid, db_name, email } = req.auth;
            if (!(yield SipDeviceController.selfSetupAllowed(db_name, company_uuid, String(uuid)))) {
                return this.sendError(res, "Adding your own desk phone is switched off for your company. Ask an administrator to add it, or to turn on self setup under Company > Desk phones.", null, 403);
            }
            const body = (_m = req.body) !== null && _m !== void 0 ? _m : {};
            const input = {
                mac_address: body.mac_address,
                vendor: body.vendor,
                model: body.model,
                serial_number: body.serial_number,
                label: body.label,
                owner: String(email || ""),
            };
            try {
                const device = yield SipDeviceService_1.default.add(company_uuid, input, uuid !== null && uuid !== void 0 ? uuid : null);
                return (0, responseHelper_1.sendSuccess)(res, "Desk phone added.", device, 201);
            }
            catch (error) {
                return this.fail(res, error);
            }
        });
''',
    ),
    (
        "static selfSetupAllowed",
        "exports.default = SipDeviceController;\n",
        '''/** Company > Desk phones > "People may set up their own desk phone". */
SipDeviceController.selfSetupAllowed = (db_name, company_uuid, actor_uuid) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        return (0, companySection_1.selfSetupAllowedFrom)(yield (0, companySection_1.readCompanySection)(db_name, company_uuid, "desk_phones", actor_uuid));
    }
    catch (_a) {
        return false;
    }
});
exports.default = SipDeviceController;
''',
    ),
]

ROUTE = [
    (
        "POST /mine/add",
        'sipDeviceRoute.post("/mine/credentials", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(c.mineCredentials));\n',
        'sipDeviceRoute.post("/mine/credentials", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(c.mineCredentials));\n'
        '/* Self setup: a person adds their own phone. No admin role - the company switch is the gate, checked inside. */\n'
        'sipDeviceRoute.post("/mine/add", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(c.mineAdd));\n',
    ),
]

if __name__ == "__main__":
    base = os.environ.get("DIST", "/var/www/prod/default-api/dist")
    os.environ["FILE"] = os.environ.get("CONTROLLER_FILE", base + "/controllers/SipDeviceController.js")
    run(os.environ["FILE"], CONTROLLER, "self-setup")
    os.environ["FILE"] = os.environ.get("ROUTE_FILE", base + "/routers/sipDeviceRoute.js")
    run(os.environ["FILE"], ROUTE, "self-setup")
