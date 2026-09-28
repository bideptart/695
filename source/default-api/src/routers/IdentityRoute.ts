import express, { NextFunction, Request, Response } from "express";
import { catchErrors } from "../helpers/responseHelper";
import auth from "../middlewares/AuthMiddleware";
import { IIdentity } from "@/interfaces/IIdentity";
import IdentityController from "@/controllers/Identity/IdentityController";
import multer from "multer";
import { validate } from "@/middlewares/validator";
import { didProofTypesValidation } from "@/validators/DIDValidator";
import { identityCreateValidation } from "@/validators/IdentityValidator";
import fs from "fs";
import path from "path";
import { randomUUID } from "crypto";

const identityUploadTempDir = path.resolve(
    process.cwd(),
    "storage",
    "tmp",
    "identity-proofs",
);

fs.mkdirSync(identityUploadTempDir, { recursive: true });

const identityUploadStorage = multer.diskStorage({
    destination: (_req, _file, callback) => {
        callback(null, identityUploadTempDir);
    },
    filename: (_req, file, callback) => {
        const extensionByMimeType: Record<string, string> = {
            "application/pdf": ".pdf",
            "image/jpeg": ".jpg",
            "image/png": ".png",
            "image/webp": ".webp",
        };
        const extension =
            extensionByMimeType[String(file.mimetype || "").toLowerCase()] ||
            path.extname(file.originalname || "").toLowerCase();
        callback(null, `${randomUUID()}${extension}`);
    },
});

const allowedIdentityMimeTypes = new Set([
    "application/pdf",
    "image/jpeg",
    "image/png",
    "image/webp",
]);

const upload = multer({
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

const identityProofUpload = (fieldName: string) => {
    const uploadMiddleware = upload.array(fieldName);

    return (req: Request, res: Response, next: NextFunction): void => {
        uploadMiddleware(req, res, (error: any) => {
            if (!error) {
                next();
                return;
            }

            const statusCode = error instanceof multer.MulterError ? 413 : 422;
            res.status(statusCode).json({
                success: false,
                message: error?.message || "Identity proof upload failed.",
            });
        });
    };
};
const identityRoute = express.Router();

const { identityList, identityCreate, identityAddressCreate, uploadDidIdentityProof, didRequirements, getProofTypes, getSupportingDocumentTemplates, uploadSupportingDocument, identityUpdate, identityDelete, identityAddressUpdate, assignDidToIdentity, assignDidToIdentityCallBack, identityAddressList, identityAddressUploadProof, identityAddressDelete, identityAddressProofDelete, didIdentityVerificationList } = new IdentityController() as unknown as IIdentity;


identityRoute.post("/list", auth, catchErrors(identityList));
identityRoute.post("/create", auth, validate(identityCreateValidation), catchErrors(identityCreate));
identityRoute.post("/update", auth, catchErrors(identityUpdate));
identityRoute.delete("/delete/:identity_id", auth, catchErrors(identityDelete));
identityRoute.get("/requirements", auth, catchErrors(didRequirements));
identityRoute.post("/proof/types", auth, validate(didProofTypesValidation), catchErrors(getProofTypes));
identityRoute.post("/upload/proof", auth, identityProofUpload("identity_proof"), catchErrors(uploadDidIdentityProof));

//address routes
identityRoute.post("/address/list", auth, catchErrors(identityAddressList));
identityRoute.post("/address/create", auth, catchErrors(identityAddressCreate));
identityRoute.post("/address/update", auth, catchErrors(identityAddressUpdate));
identityRoute.delete("/address/delete/:address_id", auth, catchErrors(identityAddressDelete));
identityRoute.post("/address/upload/proof", auth, identityProofUpload("identity_address_proof"), catchErrors(identityAddressUploadProof));


//common api delete proof for address,identity,supporting document
identityRoute.delete("/address/delete/proof/:proof_id/:type", auth, catchErrors(identityAddressProofDelete));//common fun

//supporting templates
identityRoute.get("/supporting/document/templates", auth, catchErrors(getSupportingDocumentTemplates));
identityRoute.post("/upload/supporting/document", auth, identityProofUpload("identity_supporting_document"), catchErrors(uploadSupportingDocument));

//last step
identityRoute.post("/did/assign", auth, catchErrors(assignDidToIdentity));
identityRoute.post("/did/assign/callback", catchErrors(assignDidToIdentityCallBack));

//verification list
identityRoute.post("/did/identity/verification/list", auth, catchErrors(didIdentityVerificationList));




export default identityRoute;
