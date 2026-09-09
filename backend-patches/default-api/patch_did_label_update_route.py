#!/usr/bin/env python3
"""Bind the number-rename route, and scope + harden the handler that serves it.

Applied to the COMPILED dist on api2:
    dist/routers/didRoute.js
    dist/controllers/DID/DidController.js

Why this exists
---------------
`DidController.update` has existed and correctly written the `did_numbers.did_name`
column since before the v3 migration, but it was never destructured or bound to a
route. Every "Name" / "Edit label" the numbers screens sent was silently dropped
(the Set Forwarding drawer wrote the name into the call-handling blob instead, where
Remove forwarding and Release both erase it). This binds `PATCH /api/did/:uuid` to
that handler so a label lands in the durable column.

Two hardening changes to the handler at the same time, matching the source:
  * read the number id from the path param, not a body field, so a caller cannot
    relabel an arbitrary uuid by putting it in the body;
  * scope the write to `req.auth.company_uuid`, so a known uuid from another tenant
    matches no row and reports "Number not found" rather than succeeding;
  * collapse whitespace and clip to 30 chars (the column is VARCHAR(30)).

The frontend calls this route and falls back to the old blob write on a 404, so
applying this patch turns labels durable with no second frontend deploy, and not
applying it leaves today's behaviour exactly as-is.

Usage
-----
    python3 patch_did_label_update_route.py --check [DIST_ROOT]
    python3 patch_did_label_update_route.py [DIST_ROOT]

Safe to re-run: it is a no-op once applied. It asserts every anchor exists exactly
once and aborts (writing nothing) otherwise, backs up each file it touches, and
`node --check`s each result before returning success.
"""

import io
import os
import shutil
import subprocess
import sys
import time

DIST_DEFAULT = "/var/www/prod/default-api/dist"
ROUTER_REL = "routers/didRoute.js"
CONTROLLER_REL = "controllers/DID/DidController.js"

# --- router: didRoute.js ------------------------------------------------------
ROUTER_DESTRUCTURE_OLD = "releasedNumberListing, } = new DidController_1.default();"
ROUTER_DESTRUCTURE_NEW = "releasedNumberListing, update, } = new DidController_1.default();"
ROUTER_EXPORT_ANCHOR = "exports.default = didRoute;"
ROUTER_ROUTE_LINE = (
    'didRoute.patch("/:uuid", AuthMiddleware_1.default, '
    "(0, responseHelper_1.catchErrors)(update));\n"
)
ROUTER_APPLIED_MARKER = 'didRoute.patch("/:uuid"'

# --- controller: DidController.js --------------------------------------------
CTRL_OLD = """            const { uuid, did_name } = req.body;
            if ((0, inputSecurity_1.hasHtmlMarkup)(did_name)) {
                return _super.sendError.call(this, res, "DID name cannot contain HTML markup.");
            }
            yield DIDNumber_1.default.update({
                did_name,
            }, {
                where: {
                    uuid,
                },
            });
            return _super.sendSuccess.call(this, res, "DID updated successfully");"""

CTRL_NEW = """            var _p, _b, _a;
            const uuid = String(((_p = req.params) === null || _p === void 0 ? void 0 : _p.uuid) || ((_b = req.body) === null || _b === void 0 ? void 0 : _b.uuid) || "").trim();
            const company_uuid = (_a = req.auth) === null || _a === void 0 ? void 0 : _a.company_uuid;
            let { did_name } = req.body;
            if (!uuid) {
                return _super.sendError.call(this, res, "A number id is required.");
            }
            if ((0, inputSecurity_1.hasHtmlMarkup)(did_name)) {
                return _super.sendError.call(this, res, "DID name cannot contain HTML markup.");
            }
            did_name = String(did_name !== null && did_name !== void 0 ? did_name : "").replace(/\\s+/g, " ").trim().slice(0, 30);
            const [affected] = yield DIDNumber_1.default.update({
                did_name,
            }, {
                where: {
                    uuid,
                    company_uuid,
                },
            });
            if (!affected) {
                return _super.sendError.call(this, res, "Number not found.");
            }
            return _super.sendSuccess.call(this, res, "DID updated successfully", { did_name });"""

CTRL_APPLIED_MARKER = 'return _super.sendSuccess.call(this, res, "DID updated successfully", { did_name })'


def read(path):
    with io.open(path, "r", encoding="utf-8") as fh:
        return fh.read()


def write(path, text):
    with io.open(path, "w", encoding="utf-8") as fh:
        fh.write(text)


def count(hay, needle):
    return hay.count(needle)


def node_check(path):
    try:
        subprocess.run(["node", "--check", path], check=True,
                       stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    except FileNotFoundError:
        print("  (node not on PATH; skipped syntax check for %s)" % path)
    except subprocess.CalledProcessError as exc:
        raise SystemExit("ABORT: node --check failed for %s\n%s"
                         % (path, exc.stderr.decode("utf-8", "replace")))


def patch_router(path, check_only):
    src = read(path)
    if ROUTER_APPLIED_MARKER in src:
        print("  router: already applied, no-op")
        return src, False
    if count(src, ROUTER_DESTRUCTURE_OLD) != 1:
        raise SystemExit("ABORT: expected exactly one router destructure anchor, found %d"
                         % count(src, ROUTER_DESTRUCTURE_OLD))
    if count(src, ROUTER_EXPORT_ANCHOR) != 1:
        raise SystemExit("ABORT: expected exactly one router export anchor, found %d"
                         % count(src, ROUTER_EXPORT_ANCHOR))
    out = src.replace(ROUTER_DESTRUCTURE_OLD, ROUTER_DESTRUCTURE_NEW, 1)
    out = out.replace(ROUTER_EXPORT_ANCHOR, ROUTER_ROUTE_LINE + ROUTER_EXPORT_ANCHOR, 1)
    if ROUTER_APPLIED_MARKER not in out or ", update, }" not in out:
        raise SystemExit("ABORT: router result did not contain expected markers")
    if not check_only:
        print("  router: destructure + PATCH /:uuid route added")
    return out, True


def patch_controller(path, check_only):
    src = read(path)
    if CTRL_APPLIED_MARKER in src:
        print("  controller: already applied, no-op")
        return src, False
    if count(src, CTRL_OLD) != 1:
        raise SystemExit("ABORT: expected exactly one controller update-body anchor, found %d"
                         % count(src, CTRL_OLD))
    out = src.replace(CTRL_OLD, CTRL_NEW, 1)
    if CTRL_APPLIED_MARKER not in out:
        raise SystemExit("ABORT: controller result did not contain expected marker")
    if not check_only:
        print("  controller: handler scoped to company + reads path param")
    return out, True


def main():
    args = [a for a in sys.argv[1:] if a != "--check"]
    check_only = "--check" in sys.argv
    dist = args[0] if args else DIST_DEFAULT
    router = os.path.join(dist, ROUTER_REL)
    controller = os.path.join(dist, CONTROLLER_REL)
    for p in (router, controller):
        if not os.path.isfile(p):
            raise SystemExit("ABORT: not found: %s" % p)

    print(("CHECK " if check_only else "APPLY ") + dist)
    router_out, router_changed = patch_router(router, check_only)
    ctrl_out, ctrl_changed = patch_controller(controller, check_only)

    if check_only:
        print("check ok: router_changes=%s controller_changes=%s"
              % (router_changed, ctrl_changed))
        return

    stamp = time.strftime("%Y%m%d-%H%M%S")
    if router_changed:
        shutil.copy2(router, "%s.bak-labelroute-%s" % (router, stamp))
        write(router, router_out)
        node_check(router)
    if ctrl_changed:
        shutil.copy2(controller, "%s.bak-labelroute-%s" % (controller, stamp))
        write(controller, ctrl_out)
        node_check(controller)
    print("done. pm2 reload default-api  (reload, not restart - cluster mode)")


if __name__ == "__main__":
    main()
