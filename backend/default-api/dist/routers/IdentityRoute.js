"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const express_1 = __importDefault(require("express"));
const responseHelper_1 = require("../helpers/responseHelper");
const AuthMiddleware_1 = __importDefault(require("../middlewares/AuthMiddleware"));
const IdentityController_1 = __importDefault(require("../controllers/Identity/IdentityController"));
const multer_1 = __importDefault(require("multer"));
const validator_1 = require("../middlewares/validator");
const DIDValidator_1 = require("../validators/DIDValidator");
const IdentityValidator_1 = require("../validators/IdentityValidator");
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const crypto_1 = require("crypto");
const identityUploadTempDir = path_1.default.resolve(process.cwd(), "storage", "tmp", "identity-proofs");
fs_1.default.mkdirSync(identityUploadTempDir, { recursive: true });
const identityUploadStorage = multer_1.default.diskStorage({
    destination: (_req, _file, callback) => {
        callback(null, identityUploadTempDir);
    },
    filename: (_req, file, callback) => {
        const extensionByMimeType = {
            "application/pdf": ".pdf",
            "image/jpeg": ".jpg",
            "image/png": ".png",
            "image/webp": ".webp",
        };
        const extension = extensionByMimeType[String(file.mimetype || "").toLowerCase()] ||
            path_1.default.extname(file.originalname || "").toLowerCase();
        callback(null, `${(0, crypto_1.randomUUID)()}${extension}`);
    },
});
const allowedIdentityMimeTypes = new Set([
    "application/pdf",
    "image/jpeg",
    "image/png",
    "image/webp",
]);
const upload = (0, multer_1.default)({
    storage: identityUploadStorage,
    limits: {
        fileSize: 10 * 1024 * 1024,
        files: 5,
    },
    fileFilter: (_req, file, callback) => {
        if (!allowedIdentityMimeTypes.has(String(file.mimetype || "").toLowerCase())) {
            return callback(new Error("Identity proofs must be PDF, JPEG, PNG, or WebP files."));
        }
        callback(null, true);
    },
});
const identityProofUpload = (fieldName) => {
    const uploadMiddleware = upload.array(fieldName);
    return (req, res, next) => {
        uploadMiddleware(req, res, (error) => {
            if (!error) {
                next();
                return;
            }
            const statusCode = error instanceof multer_1.default.MulterError ? 413 : 422;
            res.status(statusCode).json({
                success: false,
                message: (error === null || error === void 0 ? void 0 : error.message) || "Identity proof upload failed.",
            });
        });
    };
};
const identityRoute = express_1.default.Router();
/* MCM_IDENTITY_LOCAL_V1 - identities, proofs and supporting documents are kept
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
const { identityList, identityCreate, identityAddressCreate, uploadDidIdentityProof, didRequirements, getProofTypes, getSupportingDocumentTemplates, uploadSupportingDocument, identityUpdate, identityDelete, identityAddressUpdate, assignDidToIdentity, assignDidToIdentityCallBack, identityAddressList, identityAddressUploadProof, identityAddressDelete, identityAddressProofDelete, didIdentityVerificationList } = new IdentityController_1.default();
identityRoute.post("/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(identityList));
identityRoute.post("/create", AuthMiddleware_1.default, (0, validator_1.validate)(IdentityValidator_1.identityCreateValidation), (0, responseHelper_1.catchErrors)(identityCreate));
identityRoute.post("/update", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(identityUpdate));
identityRoute.delete("/delete/:identity_id", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(identityDelete));
identityRoute.get("/requirements", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(didRequirements));
identityRoute.post("/proof/types", AuthMiddleware_1.default, (0, validator_1.validate)(DIDValidator_1.didProofTypesValidation), (0, responseHelper_1.catchErrors)(getProofTypes));
identityRoute.post("/upload/proof", AuthMiddleware_1.default, identityProofUpload("identity_proof"), (0, responseHelper_1.catchErrors)(uploadDidIdentityProof));
//address routes
identityRoute.post("/address/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(identityAddressList));
identityRoute.post("/address/create", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(identityAddressCreate));
identityRoute.post("/address/update", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(identityAddressUpdate));
identityRoute.delete("/address/delete/:address_id", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(identityAddressDelete));
identityRoute.post("/address/upload/proof", AuthMiddleware_1.default, identityProofUpload("identity_address_proof"), (0, responseHelper_1.catchErrors)(identityAddressUploadProof));
//common api delete proof for address,identity,supporting document
identityRoute.delete("/address/delete/proof/:proof_id/:type", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(identityAddressProofDelete)); //common fun
//supporting templates
identityRoute.get("/supporting/document/templates", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(getSupportingDocumentTemplates));
identityRoute.post("/upload/supporting/document", AuthMiddleware_1.default, identityProofUpload("identity_supporting_document"), (0, responseHelper_1.catchErrors)(uploadSupportingDocument));
//last step
identityRoute.post("/did/assign", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(assignDidToIdentity));
identityRoute.post("/did/assign/callback", (0, responseHelper_1.catchErrors)(assignDidToIdentityCallBack));
//verification list
identityRoute.post("/did/identity/verification/list", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(didIdentityVerificationList));
exports.default = identityRoute;
