#!/usr/bin/env python3
"""Route identities, proofs and supporting documents to IdentityLocalController.

    python3 patch_identity_route.py /path/to/dist/routers/IdentityRoute.js

MCM_IDENTITY_LOCAL_V1. Inserts the local routes straight after the router is
made, so they answer before the supplier-bound handlers registered below them.
Those handlers are left exactly as they were; the address and number-assign
routes keep using them. Address proofs on the shared delete route are passed on
to the old handler with next(). Idempotent.
"""
import sys

MARK = "MCM_IDENTITY_LOCAL_V1"
ANCHOR = "const identityRoute = express_1.default.Router();\n"

BLOCK = '''/* MCM_IDENTITY_LOCAL_V1 - identities, proofs and supporting documents are kept
   on 695 and reviewed by the company's admins (owner's decision, 20 Oct 2026).
   Registered first, so these answer before the supplier-bound handlers below. */
const IdentityLocal_1 = require("../controllers/Identity/IdentityLocalController").live;
const RoleGuard_1 = require("../middlewares/RoleGuard");
const local_1 = (name) => (0, responseHelper_1.catchErrors)(IdentityLocal_1[name]);
identityRoute.get("/requirements", AuthMiddleware_1.default, local_1("requirements"));
identityRoute.post("/proof/types", AuthMiddleware_1.default, local_1("proofTypes"));
identityRoute.get("/supporting/document/templates", AuthMiddleware_1.default, local_1("supportingDocumentTemplates"));
identityRoute.post("/create", AuthMiddleware_1.default, (0, validator_1.validate)(IdentityValidator_1.identityCreateValidation), local_1("create"));
identityRoute.post("/update", AuthMiddleware_1.default, local_1("update"));
identityRoute.delete("/delete/:identity_id", AuthMiddleware_1.default, local_1("remove"));
identityRoute.post("/upload/proof", AuthMiddleware_1.default, identityProofUpload("identity_proof"), local_1("uploadProofs"));
identityRoute.post("/upload/supporting/document", AuthMiddleware_1.default, identityProofUpload("identity_supporting_document"), local_1("uploadSupportingDocuments"));
identityRoute.delete("/address/delete/proof/:proof_id/:type", AuthMiddleware_1.default, (req, res, next) => (String(req.params.type) === "address" ? next() : local_1("removeDocument")(req, res, next)));
identityRoute.post("/review", AuthMiddleware_1.default, RoleGuard_1.RequireAdminRole, local_1("review"));
identityRoute.get("/document/:uuid", AuthMiddleware_1.default, local_1("openDocument"));
'''


def main():
    path = sys.argv[1]
    text = open(path, encoding="utf-8").read()
    if MARK in text:
        print(f"{path}: already patched ({MARK})")
        return
    if text.count(ANCHOR) != 1:
        raise SystemExit("router anchor not found exactly once - nothing written")
    for needed in ("identityProofUpload", "IdentityValidator_1", "validator_1", "responseHelper_1", "AuthMiddleware_1"):
        if needed not in text.split(ANCHOR)[0]:
            raise SystemExit(f"{needed} is not defined before the router - nothing written")
    open(path, "w", encoding="utf-8").write(text.replace(ANCHOR, ANCHOR + BLOCK))
    print(f"{path}: patched ({MARK})")


if __name__ == "__main__":
    main()
