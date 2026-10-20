"use strict";
/* MCM_IDENTITY_LOCAL_V1 - identities, proofs and supporting documents kept on 695.
 *
 * Installed as default-api dist/controllers/Identity/IdentityLocalController.js
 * by server/services-104/apply-identity-local.sh, and routed AHEAD of the old
 * IdentityController handlers in dist/routers/IdentityRoute.js.
 *
 * WHY (20 Oct 2026, the owner's decision)
 *   Every identity call went to wholesale-api.mycountrymobile.com first, which
 *   refuses 695's key, so nothing could be saved: no identity, no proof, no
 *   supporting document, and "Add New" had no document types to offer. The
 *   owner chose: the person fills the form and attaches documents, everything
 *   is kept on 695 only, and the company's admins review it - Verified or
 *   Rejected. Nothing is sent to the number supplier and no supplier key is
 *   involved.
 *
 * WHAT IT DOES
 *   - document types are a fixed list here (they match identity_proofs.type);
 *   - create / update / delete keep the row on 695; a new or changed identity,
 *     or one given new documents, is "pending" (Waiting for review);
 *   - uploads are stored under default-api/storage (not served publicly), with
 *     a random name; the original name is kept for display only;
 *   - an admin of the same company sets approved / rejected, with a note;
 *   - a document is opened through an authenticated route, for an admin of the
 *     same company or the person who uploaded it, never as a public file.
 *   The old handlers stay in place, untouched, for the routes this file does
 *   not take over (addresses, number assignment, carrier callbacks).
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const PROOF_TYPES = {
    Personal: [
        { id: "passport", name: "Passport" },
        { id: "national_id", name: "National ID card" },
        { id: "driving_licence", name: "Driving licence" },
        { id: "residence_permit", name: "Residence permit" },
        { id: "visa", name: "Visa" },
        { id: "other", name: "Other identity document" },
    ],
    Business: [
        { id: "business_registration", name: "Business registration certificate" },
        { id: "commercial_register", name: "Commercial register extract" },
        { id: "trade_license", name: "Trade licence" },
        { id: "passport", name: "Passport of a director" },
        { id: "national_id", name: "National ID card of a director" },
        { id: "other", name: "Other company document" },
    ],
};

const SUPPORTING_DOCUMENTS = [
    { id: "utility_bill", name: "Utility bill" },
    { id: "bank_statement", name: "Bank statement" },
    { id: "tax_certificate", name: "Tax certificate" },
    { id: "lease_agreement", name: "Lease or rental agreement" },
    { id: "letter_of_authorisation", name: "Letter of authorisation (LOI)" },
    { id: "other", name: "Other supporting document" },
];

const REVIEW_STATES = ["pending", "approved", "rejected"];

const MIME_BY_EXT = { ".pdf": "application/pdf", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };

const proofTypesFor = (type) => {
    const key = String(type || "").toLowerCase() === "business" ? "Business" : "Personal";
    return PROOF_TYPES[key];
};

const asArray = (value) => (Array.isArray(value) ? value : value === undefined || value === null || value === "" ? [] : [value]);

const ok = (res, message, result, status = 200) =>
    res.status(status).json(result === undefined ? { success: true, data: { message } } : { success: true, data: { message, result } });
const refuse = (res, message, status = 422) => res.status(status).json({ success: false, message });

/** Build the controller. Everything it touches is passed in, so the tests can
 *  run it with no database and no disk outside a temporary folder. */
function createIdentityLocalController(deps) {
    const { Identity, IdentityProof, IdentityAddress, DIDNumber, ownRow, storageDir, isAdmin } = deps;
    const log = deps.log || ((line) => console.log(line));

    const keepFile = async (file) => {
        await fs.promises.mkdir(storageDir, { recursive: true });
        const ext = path.extname(String(file.filename || file.originalname || file.path || "")).toLowerCase();
        const safeExt = MIME_BY_EXT[ext] ? ext : "";
        const name = `${crypto.randomUUID()}${safeExt}`;
        await fs.promises.rename(file.path, path.join(storageDir, name));
        return name;
    };
    const dropTemp = async (files) => {
        await Promise.allSettled((files || []).map((file) => (file && file.path ? fs.promises.unlink(file.path) : null)));
    };
    const dropStored = (filename) => {
        const name = path.basename(String(filename || ""));
        if (!name) return;
        fs.promises.unlink(path.join(storageDir, name)).catch(() => undefined);
    };

    /* One upload path for both kinds, so they cannot drift apart. */
    const saveDocuments = async (req, res, { kind, typeField, allowed, label }) => {
        const files = Array.isArray(req.files) ? req.files : [];
        try {
            const body = req.body || {};
            const identityId = String(body.identity_id || "").trim();
            const types = asArray(body[typeField] !== undefined ? body[typeField] : body[`${typeField}[]`]).map((v) => String(v));
            if (!identityId) return refuse(res, "Please choose the identity these documents belong to.");
            if (!files.length) return refuse(res, `Please attach at least one ${label}.`);
            if (types.length !== files.length) return refuse(res, `Each ${label} needs its document type.`);
            const unknown = types.find((t) => !allowed.some((row) => row.id === t));
            if (unknown) return refuse(res, `"${unknown}" is not a ${label} type this form accepts.`);
            const identity = await ownRow(req, Identity, { identity_id: identityId });
            if (!identity) return refuse(res, "The provided identity ID does not exist.");
            const saved = [];
            for (let i = 0; i < files.length; i += 1) {
                const filename = await keepFile(files[i]);
                saved.push(await IdentityProof.create({
                    user_uuid: req.auth.uuid,
                    identity_id: identityId,
                    proof_type_id: types[i],
                    proof_name: String(files[i].originalname || filename).slice(0, 255),
                    filename,
                    proof_of: kind,
                    proof_id: null,
                }));
            }
            /* New documents are something to look at: back to waiting for review. */
            await identity.update({ status_identity: "pending" });
            log(`identity-local: ${saved.length} ${kind} document(s) kept for identity ${identityId}`);
            return ok(res, `${saved.length === 1 ? "Document" : "Documents"} saved. Waiting for review.`, { rows: saved.map((row) => ({ uuid: row.uuid, proof_type_id: row.proof_type_id, proof_name: row.proof_name })) });
        } finally {
            await dropTemp(files.filter((file) => file && file.path && fs.existsSync(file.path)));
        }
    };

    return {
        PROOF_TYPES,
        SUPPORTING_DOCUMENTS,

        async requirements(_req, res) {
            /* The supplier's registration requirements; nothing is registered
               with the supplier now, so there are none to show. */
            return ok(res, "No supplier requirements: identities are reviewed on 695.", { rows: {} });
        },

        async proofTypes(req, res) {
            return ok(res, "Proof types", { rows: proofTypesFor((req.body || {}).type) });
        },

        async supportingDocumentTemplates(_req, res) {
            /* In the shape the form already reads (DIDWW's: attributes.name), and
               plain `name` too. There are no template files to download. */
            return ok(res, "Supporting document types", { rows: SUPPORTING_DOCUMENTS.map((row) => ({ ...row, attributes: { name: row.name } })) });
        },

        async create(req, res) {
            const body = req.body || {};
            const row = await Identity.create({
                identity: body,
                user_uuid: req.auth.uuid,
                identity_id: crypto.randomUUID(),
                identity_type: body.type,
                status_identity: "pending",
            });
            log(`identity-local: identity ${row.identity_id} created (pending review)`);
            return ok(res, "Identity saved. Waiting for review.", { rows: row });
        },

        async update(req, res) {
            const { uuid, ...rest } = req.body || {};
            if (!uuid) return refuse(res, "Please provide uuid");
            const identity = await ownRow(req, Identity, { identity_id: String(uuid) });
            if (!identity) return refuse(res, "The provided identity ID does not exist.");
            const updated = await identity.update({ identity: rest, status_identity: "pending" });
            return ok(res, "Identity updated. Waiting for review.", { rows: updated });
        },

        async remove(req, res) {
            const identityId = String((req.params || {}).identity_id || "");
            const identity = await ownRow(req, Identity, { identity_id: identityId });
            if (!identity) return refuse(res, "The provided identity ID does not exist.");
            const linked = await DIDNumber.count({ where: { identity_id: identityId } });
            if (linked) return refuse(res, "This identity is currently linked to DID number and therefore cannot be deleted");
            const documents = await IdentityProof.findAll({ where: { identity_id: identityId } });
            for (const doc of documents) {
                dropStored(doc.filename);
                await doc.destroy();
            }
            if (IdentityAddress) await IdentityAddress.destroy({ where: { identity_id: identityId } });
            await identity.destroy();
            return ok(res, "Identity deleted successfully");
        },

        async uploadProofs(req, res) {
            const allowed = [...PROOF_TYPES.Personal, ...PROOF_TYPES.Business];
            return saveDocuments(req, res, { kind: "identity", typeField: "proof_type_id", allowed, label: "proof" });
        },

        async uploadSupportingDocuments(req, res) {
            return saveDocuments(req, res, { kind: "supporting_document", typeField: "supporting_document_template_id", allowed: SUPPORTING_DOCUMENTS, label: "supporting document" });
        },

        async removeDocument(req, res) {
            const id = String((req.params || {}).proof_id || "");
            const proof = await ownRow(req, IdentityProof, { uuid: id });
            if (!proof) return refuse(res, "The provided proof ID does not exist.");
            dropStored(proof.filename);
            await proof.destroy();
            return ok(res, "Proof deleted successfully");
        },

        /** POST /identity/review { identity_id, status: approved|rejected|pending, note } - admins only (router). */
        async review(req, res) {
            const body = req.body || {};
            const status = String(body.status || "").toLowerCase();
            if (!REVIEW_STATES.includes(status)) return refuse(res, "Status must be approved, rejected or pending.");
            const note = String(body.note || "").trim().slice(0, 500);
            if (status === "rejected" && !note) return refuse(res, "Say why the identity is rejected, so the person knows what to fix.");
            const identity = await ownRow(req, Identity, { identity_id: String(body.identity_id || "") });
            if (!identity) return refuse(res, "The provided identity ID does not exist.");
            let details = {};
            try { details = typeof identity.identity === "string" ? JSON.parse(identity.identity) : (identity.identity || {}); } catch (_e) { details = {}; }
            const review = { status, note, by: req.auth.uuid, at: new Date().toISOString() };
            await identity.update({ status_identity: status, identity: { ...details, _review: review } });
            log(`identity-local: identity ${identity.identity_id} set ${status} by ${req.auth.uuid}`);
            return ok(res, status === "approved" ? "Identity verified." : status === "rejected" ? "Identity rejected." : "Identity set back to waiting for review.", { rows: { identity_id: identity.identity_id, status_identity: status, review } });
        },

        /** GET /identity/document/:uuid - the file itself, for an admin of the company or its uploader. */
        async openDocument(req, res) {
            const proof = await ownRow(req, IdentityProof, { uuid: String((req.params || {}).uuid || "") });
            if (!proof) return refuse(res, "That document does not exist.", 404);
            const mine = String(proof.user_uuid || "") === String(req.auth.uuid || "");
            if (!mine && !(await isAdmin(req))) return refuse(res, "Only an admin, or the person who added it, can open this document.", 403);
            const name = path.basename(String(proof.filename || ""));
            const full = path.join(storageDir, name);
            if (!name || !fs.existsSync(full)) return refuse(res, "The file for this document is missing.", 404);
            const type = MIME_BY_EXT[path.extname(name).toLowerCase()] || "application/octet-stream";
            const shown = String(proof.proof_name || name).replace(/[^\w.\- ]+/g, "_");
            res.setHeader("Content-Type", type);
            res.setHeader("Content-Disposition", `inline; filename="${shown}"`);
            res.setHeader("Cache-Control", "private, no-store");
            res.setHeader("X-Content-Type-Options", "nosniff");
            return fs.createReadStream(full).pipe(res);
        },
    };
}

module.exports = { createIdentityLocalController, PROOF_TYPES, SUPPORTING_DOCUMENTS, proofTypesFor };

/* The live instance, with default-api's own models and checks. Skipped when
   the tests load this file on its own. */
if (!process.env.MCM_IDENTITY_LOCAL_TEST) {
    const interop = (m) => (m && m.__esModule ? m.default : m);
    const exposure = require("../../helpers/exposureStore");
    const RoleResolver = interop(require("../../services/RoleResolverService"));
    const roleGuard = require("../../helpers/roleGuard");
    module.exports.live = createIdentityLocalController({
        Identity: interop(require("../../models/Identity/IdentityModel")),
        IdentityProof: interop(require("../../models/Identity/IdentityProofModel")),
        IdentityAddress: interop(require("../../models/Identity/IdentityAddressModel")),
        DIDNumber: interop(require("../../models/DIDNumber")),
        ownRow: exposure.ownRow,
        storageDir: path.resolve(process.cwd(), "storage"),
        isAdmin: async (req) => {
            try {
                const caller = await RoleResolver.resolveCaller(req.auth);
                return Boolean(roleGuard.decideAdminAction({ caller }).ok);
            } catch (_e) {
                return false;
            }
        },
    });
}
