"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __rest = (this && this.__rest) || function (s, e) {
    var t = {};
    for (var p in s) if (Object.prototype.hasOwnProperty.call(s, p) && e.indexOf(p) < 0)
        t[p] = s[p];
    if (s != null && typeof Object.getOwnPropertySymbols === "function")
        for (var i = 0, p = Object.getOwnPropertySymbols(s); i < p.length; i++) {
            if (e.indexOf(p[i]) < 0 && Object.prototype.propertyIsEnumerable.call(s, p[i]))
                t[p[i]] = s[p[i]];
        }
    return t;
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const BaseController_1 = __importDefault(require("../BaseController"));
const axios_1 = __importDefault(require("axios"));
const IdentityModel_1 = __importDefault(require("../../models/Identity/IdentityModel"));
const path = __importStar(require("path"));
const fs = __importStar(require("fs"));
const CommonHelper_1 = __importDefault(require("../../helpers/CommonHelper"));
const form_data_1 = __importDefault(require("form-data"));
const IdentityProofModel_1 = __importDefault(require("../../models/Identity/IdentityProofModel"));
const DIDNumber_1 = __importDefault(require("../../models/DIDNumber"));
const paginate_1 = require("../../utils/paginate");
const sequelize_1 = require("sequelize");
const IdentityAddressModel_1 = __importDefault(require("../../models/Identity/IdentityAddressModel"));
const didAdressVerificationModel_1 = __importDefault(require("../../models/Identity/didAdressVerificationModel"));
const DidwwHelper_1 = require("../../helpers/DidwwHelper");
const WholesaleApiLog_1 = __importDefault(require("../../models/WholesaleApiLog"));
const request_1 = require("../../utils/request");
const identityProofStorageDir = path.resolve(process.cwd(), "storage");
const appendIdentityProofFiles = (formData, fieldName, files) => {
    for (const file of files) {
        formData.append(fieldName, fs.createReadStream(file.path), {
            filename: file.originalname,
            contentType: file.mimetype,
            knownLength: file.size,
        });
    }
};
const persistIdentityProofFile = (file) => __awaiter(void 0, void 0, void 0, function* () {
    yield fs.promises.mkdir(identityProofStorageDir, { recursive: true });
    const fileExtension = path.extname(String((file === null || file === void 0 ? void 0 : file.filename) || (file === null || file === void 0 ? void 0 : file.path) || "").toLowerCase());
    const fileName = `${yield CommonHelper_1.default.generateUUID()}${fileExtension}`;
    const destinationPath = path.join(identityProofStorageDir, fileName);
    yield fs.promises.rename(file.path, destinationPath);
    return fileName;
});
const cleanupTemporaryIdentityProofFiles = (files) => __awaiter(void 0, void 0, void 0, function* () {
    yield Promise.allSettled(files.map((file) => __awaiter(void 0, void 0, void 0, function* () {
        const temporaryPath = String((file === null || file === void 0 ? void 0 : file.path) || "");
        if (!temporaryPath) {
            return;
        }
        try {
            yield fs.promises.unlink(temporaryPath);
        }
        catch (error) {
            if ((error === null || error === void 0 ? void 0 : error.code) !== "ENOENT") {
                console.error(`Failed to remove temporary identity proof ${temporaryPath}:`, error === null || error === void 0 ? void 0 : error.message);
            }
        }
    })));
});
class IdentityController extends BaseController_1.default {
    constructor() {
        super();
        /* Routers hand these methods to Express unbound, so anything reaching
           `this` throws at request time. Bind once here. */
        const proto = Object.getPrototypeOf(this);
        for (const name of Object.getOwnPropertyNames(proto)) {
            if (name === "constructor")
                continue;
            const fn = this[name];
            if (typeof fn === "function")
                this[name] = fn.bind(this);
        }
    }
    didRequirements(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            try {
                const response = yield (0, DidwwHelper_1.callDidwwRequestWholeSaleApi)(`did/requirements`, { type: "registration" });
                // const data = [];
                // data.push({
                //     data: response?.data?.data,
                //     CountryData: response?.data?.countryData,
                //     groupTypeData: response?.data?.groupTypeData
                // });
                const rows = { data: response === null || response === void 0 ? void 0 : response.data, CountryData: response === null || response === void 0 ? void 0 : response.countryData, groupTypeData: response === null || response === void 0 ? void 0 : response.groupTypeData };
                return _super.sendSuccess.call(this, res, "DID Requirements fetched successfully", { rows });
            }
            catch (error) {
                if (axios_1.default.isAxiosError(error)) {
                    const status = ((_a = error.response) === null || _a === void 0 ? void 0 : _a.status) || 'No status';
                    const data = ((_b = error.response) === null || _b === void 0 ? void 0 : _b.data) || error.message || 'Unknown Axios error';
                    console.error("Axios Error (didRequirements):", status, data);
                    return _super.sendError.call(this, res, `Axios Error: ${JSON.stringify(data)}`);
                }
                console.error("Unhandled Error (didRequirements):", error);
                return _super.sendError.call(this, res, error.message || "Unhandled error occurred while didRequirements.");
            }
        });
    }
    getProofTypes(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            try {
                const requestData = req.body;
                const response = yield (0, DidwwHelper_1.callDidwwRequestWholeSaleApi)(`did/proof/types`, { type: requestData === null || requestData === void 0 ? void 0 : requestData.type });
                return _super.sendSuccess.call(this, res, "Proof types fetched successfully", { rows: response === null || response === void 0 ? void 0 : response.data });
            }
            catch (error) {
                if (axios_1.default.isAxiosError(error)) {
                    const status = ((_a = error.response) === null || _a === void 0 ? void 0 : _a.status) || 'No status';
                    const data = ((_b = error.response) === null || _b === void 0 ? void 0 : _b.data) || error.message || 'Unknown Axios error';
                    console.error("Axios Error (list):", status, data);
                    return _super.sendError.call(this, res, `Axios Error: ${JSON.stringify(data)}`);
                }
                console.error("Unhandled Error (getProofTypes):", error);
                return _super.sendError.call(this, res, error.message || "Unhandled error occurred while getProofTypes.");
            }
        });
    }
    identityList(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            try {
                const requestData = req.body;
                const { uuid: user_uuid } = req.auth;
                const { search, search_filters, sort, sort_col = "id", sort_dir = "DESC", length = "10", page = "1", } = requestData;
                const limit = parseInt(length, 10) || 10;
                const currentPage = parseInt(page, 10) || 1;
                const offset = (parseInt(page, 25) - 1) * limit;
                let filterUUID = null;
                if (Array.isArray(search_filters) && search_filters.length > 0) {
                    filterUUID = ((_a = search_filters[0]) === null || _a === void 0 ? void 0 : _a.uuid) || null;
                }
                const queryOptions = {
                    where: Object.assign(Object.assign({ user_uuid }, (filterUUID && { uuid: filterUUID })), (search && { name: { [sequelize_1.Op.like]: `%${search}%` } })),
                    attributes: {
                        exclude: ["id", "updated_at", "user_id"],
                        include: [
                            [
                                (0, sequelize_1.literal)(`(SELECT COUNT(*) FROM identity_address ia WHERE ia.identity_id = Identity.identity_id)`),
                                "address_count",
                            ],
                            [
                                (0, sequelize_1.literal)(`(SELECT COUNT(*) FROM identity_proofs ip WHERE ip.identity_id = Identity.identity_id)`),
                                "proof_count",
                            ],
                        ],
                    },
                    include: [
                        {
                            model: IdentityProofModel_1.default,
                            as: "identity_proof",
                            attributes: {
                                exclude: [
                                    "id",
                                    "updated_at",
                                    "user_id",
                                    "identity_id",
                                    "type",
                                ],
                            },
                            where: { proof_of: "identity" },
                            required: false,
                        },
                        {
                            model: IdentityProofModel_1.default,
                            as: "identity_supporting_document",
                            attributes: {
                                exclude: ["id", "updated_at", "user_id", "identity_id"],
                            },
                            where: { proof_of: "supporting_document" },
                            required: false,
                        },
                    ],
                    limit,
                    offset,
                    order: sort_col ? [[sort_col, sort_dir]] : [],
                };
                const identityList = yield IdentityModel_1.default.findAndCountAll(queryOptions);
                return _super.sendSuccess.call(this, res, "Success", yield (0, paginate_1.paginate)(req, identityList, { limit, page: currentPage }), 200);
            }
            catch (error) {
                if (axios_1.default.isAxiosError(error)) {
                    const status = ((_b = error.response) === null || _b === void 0 ? void 0 : _b.status) || 'No status';
                    const data = ((_c = error.response) === null || _c === void 0 ? void 0 : _c.data) || error.message || 'Unknown Axios error';
                    console.error("Axios Error (list):", status, data);
                    return _super.sendError.call(this, res, `Axios Error: ${JSON.stringify(data)}`);
                }
                console.error("Unhandled Error (identityList):", error);
                return _super.sendError.call(this, res, error.message || "Unhandled error occurred while identityList.");
            }
        });
    }
    identityAddressList(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            try {
                const requestData = req.body;
                const { uuid: user_uuid } = req.auth;
                const { search, search_filters, sort, sort_col = "id", sort_dir = "DESC", length = "10", page = "1", } = requestData;
                const limit = parseInt(length, 10) || 10;
                const currentPage = parseInt(page, 10) || 1;
                const offset = (parseInt(page, 25) - 1) * limit;
                let filterUUID = null;
                if (Array.isArray(search_filters) && search_filters.length > 0) {
                    filterUUID = ((_a = search_filters[0]) === null || _a === void 0 ? void 0 : _a.uuid) || null;
                }
                const queryOptions = {
                    where: Object.assign(Object.assign({ user_uuid }, (filterUUID && { uuid: filterUUID })), (search && { name: { [sequelize_1.Op.like]: `%${search}%` } })),
                    attributes: [
                        "uuid",
                        "user_uuid",
                        "address_id",
                        "address",
                        "identity_id"
                    ],
                    include: [
                        {
                            model: IdentityProofModel_1.default,
                            as: "address_proof",
                            attributes: [
                                "uuid",
                                "created_at",
                                "proof_type_id",
                                "proof_id",
                                "encrypted_file_id",
                                "proof_name",
                                "filename",
                            ],
                            where: { proof_of: 'address' },
                            required: false
                        },
                    ],
                    limit,
                    offset,
                    order: sort_col ? [[sort_col, sort_dir]] : [],
                };
                const identityAddressList = yield IdentityAddressModel_1.default.findAndCountAll(queryOptions);
                return _super.sendSuccess.call(this, res, "Success", yield (0, paginate_1.paginate)(req, identityAddressList, { limit, page: currentPage }), 200);
            }
            catch (error) {
                if (axios_1.default.isAxiosError(error)) {
                    const status = ((_b = error.response) === null || _b === void 0 ? void 0 : _b.status) || 'No status';
                    const data = ((_c = error.response) === null || _c === void 0 ? void 0 : _c.data) || error.message || 'Unknown Axios error';
                    console.error("Axios Error (list):", status, data);
                    return _super.sendError.call(this, res, `Axios Error: ${JSON.stringify(data)}`);
                }
                console.error("Unhandled Error (identityAddressList):", error);
                return _super.sendError.call(this, res, error.message || "Unhandled error occurred while identityAddressList.");
            }
        });
    }
    //firstone
    identityCreate(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            try {
                const requestData = req.body;
                const { uuid: user_uuid } = req.auth;
                const response = yield (0, DidwwHelper_1.callDidwwRequestWholeSaleApi)(`identity/add`, Object.assign({}, requestData));
                const result = response === null || response === void 0 ? void 0 : response.data[0];
                const IdentityCreate = yield IdentityModel_1.default.create({
                    identity: requestData, user_uuid: user_uuid, identity_id: result === null || result === void 0 ? void 0 : result.uuid, identity_type: requestData === null || requestData === void 0 ? void 0 : requestData.type
                });
                return _super.sendSuccess.call(this, res, "identity created successfully", { rows: IdentityCreate });
            }
            catch (error) {
                if (axios_1.default.isAxiosError(error)) {
                    const status = ((_a = error.response) === null || _a === void 0 ? void 0 : _a.status) || 'No status';
                    const data = ((_b = error.response) === null || _b === void 0 ? void 0 : _b.data) || error.message || 'Unknown Axios error';
                    console.error("Axios Error (identity create):", status, data);
                    //return super.sendError(res, `Axios Error: ${JSON.stringify(data)}`);
                    return _super.sendError.call(this, res, `Axios Error Wholesale: ${(_d = (_c = error.response) === null || _c === void 0 ? void 0 : _c.data) === null || _d === void 0 ? void 0 : _d.data[0].msg}`);
                }
                console.error("Unhandled Error (identityCreate):", error);
                return _super.sendError.call(this, res, error.message || "Unhandled error occurred while identityCreate.");
            }
        });
    }
    identityUpdate(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            try {
                const requestData = req.body;
                const { uuid } = requestData, restpayload = __rest(requestData, ["uuid"]);
                const { uuid: user_uuid } = req.auth;
                if (!uuid) {
                    return _super.sendError.call(this, res, "Please provide uuid");
                }
                /*MCM_NUMBERS_ROUND3_V1*/ /* the caller's company's identity, or none */
                const identityExist = yield require("../../helpers/exposureStore").ownRow(req, IdentityModel_1.default, { identity_id: uuid });
                if (!identityExist) {
                    return _super.sendError.call(this, res, "The provided identity ID does not exist.");
                }
                const response = yield (0, DidwwHelper_1.callDidwwRequestWholeSaleApi)(`identity/update`, Object.assign({}, requestData, { uuid: identityExist.identity_id }));
                const updateResponse = yield identityExist.update({ identity: restpayload });
                return _super.sendSuccess.call(this, res, "identity updated successfully", { rows: updateResponse });
            }
            catch (error) {
                if (axios_1.default.isAxiosError(error)) {
                    const status = ((_a = error.response) === null || _a === void 0 ? void 0 : _a.status) || 'No status';
                    const data = ((_b = error.response) === null || _b === void 0 ? void 0 : _b.data) || error.message || 'Unknown Axios error';
                    console.error("Axios Error (identityUpdate):", status, data);
                    // return super.sendError(res, `Axios Error: ${JSON.stringify(data)}`);
                    return _super.sendError.call(this, res, `Axios Error Wholesale: ${(_d = (_c = error.response) === null || _c === void 0 ? void 0 : _c.data) === null || _d === void 0 ? void 0 : _d.data[0].msg}`);
                }
                console.error("Unhandled Error (identityUpdate):", error);
                return _super.sendError.call(this, res, error.message || "Unhandled error occurred while identityUpdate.");
            }
        });
    }
    identityDelete(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            try {
                const { identity_id } = req.params;
                /*MCM_NUMBERS_ROUND3_V1*/
                /* The caller's company's identity, or none. It was found by
                   its id alone: anybody signed in could delete any company's
                   identity - at the carrier too - with its addresses and its
                   proof files. */
                const result = yield require("../../helpers/exposureStore").ownRow(req, IdentityModel_1.default, { identity_id });
                if (result) {
                    const linkedDidCount = yield DIDNumber_1.default.count({
                        where: {
                            identity_id
                        },
                    });
                    if (!linkedDidCount) {
                        let responseStatus = 200;
                        if (result.identity_id) {
                            const response = yield (0, DidwwHelper_1.callDidwwRequestWholeSaleApi)(`identity/delete`, { identity_id });
                            responseStatus = response.status;
                        }
                        if (responseStatus == 200) {
                            yield result.destroy(); //identity delete
                            yield IdentityAddressModel_1.default.destroy({
                                where: { identity_id }
                            });
                            const getIdentityProof = yield IdentityProofModel_1.default.findAll({
                                where: { identity_id },
                            });
                            for (const proof of getIdentityProof) {
                                let FileName = `storage/${proof.filename}`;
                                fs.unlink(FileName, (err) => {
                                    if (err) {
                                        console.error("Error deleting file:", err);
                                        return;
                                    }
                                });
                                yield proof.destroy();
                            }
                            return _super.sendSuccess.call(this, res, "Identity deleted successfully");
                        }
                        else {
                            return _super.sendError.call(this, res, "something went wrong");
                        }
                    }
                    else {
                        return _super.sendError.call(this, res, "This identity is currently linked to DID number and therefore cannot be deleted");
                    }
                }
                else {
                    return _super.sendError.call(this, res, "Invalid identity_id");
                }
            }
            catch (error) {
                if (axios_1.default.isAxiosError(error)) {
                    const status = ((_a = error.response) === null || _a === void 0 ? void 0 : _a.status) || 'No status';
                    const data = ((_b = error.response) === null || _b === void 0 ? void 0 : _b.data) || error.message || 'Unknown Axios error';
                    console.error("Axios Error (identityDelete):", status, data);
                    return _super.sendError.call(this, res, `Axios Error Wholesale: ${(_d = (_c = error.response) === null || _c === void 0 ? void 0 : _c.data) === null || _d === void 0 ? void 0 : _d.data[0].msg}`);
                }
                console.error("Unhandled Error (identityDelete):", error);
                return _super.sendError.call(this, res, error.message || "Unhandled error occurred while identityDelete.");
            }
        });
    }
    identityAddressDelete(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            try {
                const { address_id } = req.params;
                /*MCM_NUMBERS_ROUND3_V1*/ /* the caller's company's address, or none */
                const result = yield require("../../helpers/exposureStore").ownRow(req, IdentityAddressModel_1.default, { address_id });
                if (result) {
                    const linkedDidCount = yield DIDNumber_1.default.count({
                        where: {
                            identity_address_id: address_id
                        },
                    });
                    if (!linkedDidCount) {
                        let responseStatus = 200;
                        if (result.identity_id) {
                            const response = yield (0, DidwwHelper_1.callDidwwRequestWholeSaleApi)(`identity/address/delete`, { uuid: address_id });
                            responseStatus = response.status;
                        }
                        if (responseStatus == 200) {
                            yield result.destroy();
                            const getIdentityProof = yield IdentityProofModel_1.default.findAll({
                                where: { address_id, proof_of: "address" },
                            });
                            for (const proof of getIdentityProof) {
                                let FileName = `storage/${proof.filename}`;
                                fs.unlink(FileName, (err) => {
                                    if (err) {
                                        console.error("Error deleting file:", err);
                                        return;
                                    }
                                });
                                yield proof.destroy();
                            }
                            return _super.sendSuccess.call(this, res, "Identity deleted successfully");
                        }
                        else {
                            return _super.sendError.call(this, res, "Error in deleting remote api");
                        }
                    }
                    else {
                        return _super.sendError.call(this, res, "This identity is currently linked to DID number and therefore cannot be deleted");
                    }
                }
                else {
                    return _super.sendError.call(this, res, "Invalid identity_id");
                }
            }
            catch (error) {
                if (axios_1.default.isAxiosError(error)) {
                    const status = ((_a = error.response) === null || _a === void 0 ? void 0 : _a.status) || 'No status';
                    const data = ((_b = error.response) === null || _b === void 0 ? void 0 : _b.data) || error.message || 'Unknown Axios error';
                    console.error("Axios Error (identityUpdate):", status, data);
                    return _super.sendError.call(this, res, `Axios Error: ${JSON.stringify(data)}`);
                }
                console.error("Unhandled Error (identityUpdate):", error);
                return _super.sendError.call(this, res, error.message || "Unhandled error occurred while identityUpdate.");
            }
        });
    }
    identityAddressCreate(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            try {
                const _c = req.body, { identity_id } = _c, addressData = __rest(_c, ["identity_id"]);
                const { uuid: user_uuid } = req.auth;
                if (!identity_id) {
                    return _super.sendError.call(this, res, "Plese provide identity id.");
                }
                /*MCM_NUMBERS_ROUND3_V1*/ /* the caller's company's identity, or none */
                const identityExist = yield require("../../helpers/exposureStore").ownRow(req, IdentityModel_1.default, { identity_id });
                if (!identityExist) {
                    return _super.sendError.call(this, res, "The provided identity ID does not exist.");
                }
                const response = yield (0, DidwwHelper_1.callDidwwRequestWholeSaleApi)(`identity/address/add`, Object.assign({}, req.body, { identity_id: identityExist.identity_id }));
                // ----------------------------------------------------
                // Create in local DB ONLY IF STATUS == 200
                // ----------------------------------------------------
                if (response.status === 200) {
                    // Extract UUID safely (response is NOT an array)
                    const responseObj = response.data[0];
                    const addressCreate = yield IdentityAddressModel_1.default.create({
                        identity_id,
                        address_id: responseObj.uuid,
                        user_uuid,
                        address: addressData
                    });
                    return _super.sendSuccess.call(this, res, "Address created successfully", { rows: addressCreate });
                }
                return _super.sendError.call(this, res, "Address creation failed on remote API.");
            }
            catch (error) {
                if (axios_1.default.isAxiosError(error)) {
                    const status = ((_a = error.response) === null || _a === void 0 ? void 0 : _a.status) || 'No status';
                    const data = ((_b = error.response) === null || _b === void 0 ? void 0 : _b.data) || error.message || 'Unknown Axios error';
                    console.error("Axios Error:", status, data);
                    return _super.sendError.call(this, res, `Axios Error: ${JSON.stringify(data)}`);
                }
                console.error("Unhandled Error:", error);
                return _super.sendError.call(this, res, error.message || "Unhandled error occurred while identityAddressCreate.");
            }
        });
    }
    identityAddressUpdate(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            try {
                const _e = req.body, { identity_id, address_id } = _e, addressData = __rest(_e, ["identity_id", "address_id"]);
                const { uuid: user_uuid } = req.auth;
                if (!identity_id || !address_id) {
                    return _super.sendError.call(this, res, "Please provide identity_id and address_id.");
                }
                // Check identity exists
                /*MCM_NUMBERS_ROUND3_V1*/ /* the caller's company's identity, or none */
                const identityExist = yield require("../../helpers/exposureStore").ownRow(req, IdentityModel_1.default, { identity_id });
                if (!identityExist) {
                    return _super.sendError.call(this, res, "The provided identity ID does not exist.");
                }
                // Check address exists locally
                /*MCM_NUMBERS_ROUND3_V1*/ /* the caller's company's address, or none */
                const identityAddressExist = yield require("../../helpers/exposureStore").ownRow(req, IdentityAddressModel_1.default, { address_id });
                if (!identityAddressExist) {
                    return _super.sendError.call(this, res, "The provided address ID does not exist.");
                }
                // Payload expected by API
                /*MCM_NUMBERS_ROUND3_V1*/
                /* The two ids LAST, and from the rows that were found: the rest
                   of the body came after them, so a `uuid` in it replaced the
                   address that had been checked with any address at all. */
                const payload = Object.assign({}, addressData, { uuid: identityAddressExist.address_id, identity_id: identityExist.identity_id });
                // Call Remote UPDATE API
                const response = yield (0, DidwwHelper_1.callDidwwRequestWholeSaleApi)(`identity/address/update`, payload);
                // Update ONLY if success
                if (response.status === 200) {
                    const updatedEntity = yield identityAddressExist.update({
                        address: addressData
                    });
                    //assign address again
                    const adress_verifications = yield didAdressVerificationModel_1.default.findOne({ where: { identity_address_id: identityAddressExist.address_id } });
                    // if (adress_verifications) {
                    //     const idController = new IdentityController();
                    //     const result = await idController.assignDidToIdentityCommon({
                    //         did_id: adress_verifications.did_id,
                    //         did_number: adress_verifications.did_number,
                    //         identity_id: adress_verifications.identity_id,
                    //         address_id: adress_verifications.identity_address_id,
                    //         user_uuid,
                    //     });
                    //     return super.sendSuccess(res, "Identity assigned successfully", {
                    //         rows: result
                    //     });
                    // }
                    return _super.sendSuccess.call(this, res, "Address updated successfully", {
                        rows: updatedEntity
                    });
                }
                return _super.sendError.call(this, res, "Remote API update failed.");
            }
            catch (error) {
                if (axios_1.default.isAxiosError(error)) {
                    const status = ((_a = error.response) === null || _a === void 0 ? void 0 : _a.status) || 'No status';
                    const data = ((_b = error.response) === null || _b === void 0 ? void 0 : _b.data) || error.message;
                    console.error("Axios Error:", status, data);
                    // return super.sendError(res, `Axios Error: ${JSON.stringify(data)}`);
                    return _super.sendError.call(this, res, `Axios Error Wholesale: ${(_d = (_c = error.response) === null || _c === void 0 ? void 0 : _c.data) === null || _d === void 0 ? void 0 : _d.data[0].msg}`);
                }
                console.error("Unhandled Error:", error);
                return _super.sendError.call(this, res, error.message || "Unhandled error occurred while identityAddressUpdate.");
            }
        });
    }
    uploadDidIdentityProof(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g;
            const files = Array.isArray(req.files)
                ? req.files
                : [];
            try {
                const { uuid: user_uuid } = req.auth;
                const { identity_id, proof_type_id, type } = req.body;
                if (!Array.isArray(proof_type_id)) {
                    return _super.sendError.call(this, res, "proof_type_id must be an array.");
                }
                if (!files || files.length === 0) {
                    return _super.sendError.call(this, res, "Please upload identity proof");
                }
                if (proof_type_id.length !== files.length) {
                    return _super.sendError.call(this, res, "Each identity proof requires one proof_type_id.");
                }
                if (!type) {
                    return _super.sendError.call(this, res, "Please provide type ");
                }
                const statusValue = (0, request_1.getString)(type);
                const validTypes = ['identity', 'address'];
                if (!validTypes.includes(statusValue)) {
                    return _super.sendError.call(this, res, `Invalid type. Please select 'identity' or 'address'.`);
                }
                /*MCM_NUMBERS_ROUND3_V1*/ /* the caller's company's identity, or none */
                const identity = yield require("../../helpers/exposureStore").ownRow(req, IdentityModel_1.default, { identity_id });
                if (!identity) {
                    return _super.sendError.call(this, res, `The provided identity ID does not exist.`);
                }
                // ✅ Build multipart form
                const formData = new form_data_1.default();
                formData.append("identity_id", identity.identity_id);
                // ✅ Append proof_type_id[] correctly
                proof_type_id.forEach((idVal) => {
                    formData.append("proof_type_id[]", idVal);
                });
                appendIdentityProofFiles(formData, "identity_proof", files);
                const addressProofResponse = yield (0, DidwwHelper_1.callDidwwRequestWholeSaleApi)(`identity/upload/proof`, formData, 'post', formData.getHeaders());
                const uploadedProofs = (_b = (_a = addressProofResponse === null || addressProofResponse === void 0 ? void 0 : addressProofResponse.data[1]) === null || _a === void 0 ? void 0 : _a.documents) !== null && _b !== void 0 ? _b : [];
                for (const [counter, typeVal] of proof_type_id.entries()) {
                    const proofFile = files[counter];
                    const proof_name = proofFile.originalname;
                    const fileName = yield persistIdentityProofFile(proofFile);
                    // ✅ extract proof_id safely
                    const proofIdFromAPI = (_d = (_c = uploadedProofs[counter]) === null || _c === void 0 ? void 0 : _c.uuid) !== null && _d !== void 0 ? _d : null;
                    yield IdentityProofModel_1.default.create({
                        user_uuid: user_uuid,
                        identity_id: identity_id,
                        proof_type_id: typeVal,
                        proof_name: proof_name,
                        filename: fileName,
                        proof_of: type,
                        proof_id: proofIdFromAPI
                    });
                }
                return _super.sendSuccess.call(this, res, "Proof Identity uploaded successfully", { rows: (_e = addressProofResponse === null || addressProofResponse === void 0 ? void 0 : addressProofResponse.data) === null || _e === void 0 ? void 0 : _e.data });
            }
            catch (error) {
                if (axios_1.default.isAxiosError(error)) {
                    const status = ((_f = error.response) === null || _f === void 0 ? void 0 : _f.status) || 'No status';
                    const data = ((_g = error.response) === null || _g === void 0 ? void 0 : _g.data) || error.message || 'Unknown Axios error';
                    console.error("Axios Error (uploadDidIdentityProof):", status, data);
                    return _super.sendError.call(this, res, `Axios Error (uploadDidIdentityProof): ${JSON.stringify(data)}`);
                }
                console.error("Unhandled Error (uploadDidIdentityProof):", error);
                return _super.sendError.call(this, res, error.message || "Unhandled error occurred while uploadDidIdentityProof.");
            }
            finally {
                yield cleanupTemporaryIdentityProofFiles(files);
            }
        });
    }
    identityAddressUploadProof(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g;
            const files = Array.isArray(req.files)
                ? req.files
                : [];
            try {
                const { uuid: user_uuid } = req.auth;
                const { identity_id, address_id, proof_type_id, type } = req.body;
                if (!Array.isArray(proof_type_id)) {
                    return _super.sendError.call(this, res, "proof_type_id must be an array.");
                }
                if (!files || files.length === 0) {
                    return _super.sendError.call(this, res, "Please upload address proof");
                }
                if (proof_type_id.length !== files.length) {
                    return _super.sendError.call(this, res, "Each address proof requires one proof_type_id.");
                }
                if (!type) {
                    return _super.sendError.call(this, res, "Please provide type ");
                }
                const validTypes = ['identity', 'address', 'supporting_document'];
                if (!validTypes.includes(type)) {
                    return _super.sendError.call(this, res, `Invalid type. Please select ${validTypes}.`);
                }
                /*MCM_NUMBERS_ROUND3_V1*/ /* the caller's company's identity, or none */
                const identity = yield require("../../helpers/exposureStore").ownRow(req, IdentityModel_1.default, { identity_id });
                if (!identity) {
                    return _super.sendError.call(this, res, `The provided identity ID does not exist.`);
                }
                /*MCM_NUMBERS_ROUND3_V1*/ /* the caller's company's address, or none */
                const address = yield require("../../helpers/exposureStore").ownRow(req, IdentityAddressModel_1.default, { address_id });
                if (!address) {
                    return _super.sendError.call(this, res, `The provided address ID does not exist.`);
                }
                // ✅ Build multipart form
                const formData = new form_data_1.default();
                formData.append("identity_id", identity.identity_id);
                formData.append("address_id", address.address_id);
                // ✅ Append proof_type_id[] correctly
                proof_type_id.forEach((idVal) => {
                    formData.append("proof_type_id[]", idVal);
                });
                appendIdentityProofFiles(formData, "identity_address_proof", files);
                const addressProofResponse = yield (0, DidwwHelper_1.callDidwwRequestWholeSaleApi)(`identity/upload/address/proof`, formData, 'post', formData.getHeaders());
                const uploadedProofs = (_b = (_a = addressProofResponse === null || addressProofResponse === void 0 ? void 0 : addressProofResponse.data[1]) === null || _a === void 0 ? void 0 : _a.documents) !== null && _b !== void 0 ? _b : [];
                for (const [counter, typeVal] of proof_type_id.entries()) {
                    const proofFile = files[counter];
                    const proof_name = proofFile.originalname;
                    const fileName = yield persistIdentityProofFile(proofFile);
                    // ✅ extract proof_id safely
                    const proofIdFromAPI = (_d = (_c = uploadedProofs[counter]) === null || _c === void 0 ? void 0 : _c.uuid) !== null && _d !== void 0 ? _d : null;
                    yield IdentityProofModel_1.default.create({
                        user_uuid: user_uuid,
                        identity_id,
                        address_id,
                        proof_type_id: typeVal,
                        proof_name: proof_name,
                        filename: fileName,
                        proof_of: type,
                        proof_id: proofIdFromAPI
                    });
                }
                return _super.sendSuccess.call(this, res, "Proof Address uploaded successfully", { rows: (_e = addressProofResponse === null || addressProofResponse === void 0 ? void 0 : addressProofResponse.data) === null || _e === void 0 ? void 0 : _e.data });
            }
            catch (error) {
                if (axios_1.default.isAxiosError(error)) {
                    const status = ((_f = error.response) === null || _f === void 0 ? void 0 : _f.status) || 'No status';
                    const data = ((_g = error.response) === null || _g === void 0 ? void 0 : _g.data) || error.message || 'Unknown Axios error';
                    console.error("Axios Error (identityAddressUploadProof):", status, data);
                    return _super.sendError.call(this, res, `Axios Error (identityAddressUploadProof): ${JSON.stringify(data)}`);
                }
                console.error("Unhandled Error (identityAddressUploadProof):", error);
                return _super.sendError.call(this, res, error.message || "Unhandled error occurred while identityAddressUploadProof.");
            }
            finally {
                yield cleanupTemporaryIdentityProofFiles(files);
            }
        });
    }
    //for both identity and address proof delete
    identityAddressProofDelete(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            try {
                const { proof_id, type } = req.params;
                const validTypes = ['identity', 'address', 'supporting_document'];
                if (!validTypes.includes((0, request_1.getString)(type))) {
                    return _super.sendError.call(this, res, `Invalid type. Please select ${validTypes}.`);
                }
                /*MCM_NUMBERS_ROUND3_V1*/ /* the caller's company's proof, or none */
                const proof = yield require("../../helpers/exposureStore").ownRow(req, IdentityProofModel_1.default, {
                    [sequelize_1.Op.or]: [
                        { proof_id }, // match proof_id
                        { uuid: proof_id } // OR match uuid with same incoming value
                    ]
                });
                if (!proof) {
                    return _super.sendError.call(this, res, `The provided proof ID does not exist.`);
                }
                let url = "";
                if (type === 'address') {
                    url = "identity/delete/address/proof";
                }
                else if (type === 'identity') {
                    url = "identity/delete/proof";
                }
                else if (type == 'supporting_document') {
                    url = "identity/delete/supporting/document";
                }
                const addressProofResponse = yield (0, DidwwHelper_1.callDidwwRequestWholeSaleApi)(url, { uuid: proof.proof_id }, 'post');
                let FileName = `storage/${proof.filename}`;
                fs.unlink(FileName, (err) => {
                    if (err) {
                        console.error("Error deleting file:", err);
                        return;
                    }
                });
                /** Deleting Identity Proof  */
                proof.destroy();
                return _super.sendSuccess.call(this, res, "Proof deleted successfully");
            }
            catch (error) {
                if (axios_1.default.isAxiosError(error)) {
                    const status = ((_a = error.response) === null || _a === void 0 ? void 0 : _a.status) || 'No status';
                    const data = ((_b = error.response) === null || _b === void 0 ? void 0 : _b.data) || error.message || 'Unknown Axios error';
                    console.error("Axios Error (identityAddressProofDelete):", status, data);
                    return _super.sendError.call(this, res, `Axios Error (identityAddressProofDelete): ${JSON.stringify(data)}`);
                }
                console.error("Unhandled Error (identityAddressProofDelete):", error);
                return _super.sendError.call(this, res, error.message || "Unhandled error occurred while identityAddressProofDelete.");
            }
        });
    }
    commonUploadFunction(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
        });
    }
    getSupportingDocumentTemplates(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            try {
                const response = yield (0, DidwwHelper_1.callDidwwRequestWholeSaleApi)(`did/supporting/document/templates`, {});
                return _super.sendSuccess.call(this, res, "Supporting document templates fetched successfully", { rows: (_a = response === null || response === void 0 ? void 0 : response.data) === null || _a === void 0 ? void 0 : _a.data });
            }
            catch (error) {
                if (axios_1.default.isAxiosError(error)) {
                    const status = ((_b = error.response) === null || _b === void 0 ? void 0 : _b.status) || 'No status';
                    const data = ((_c = error.response) === null || _c === void 0 ? void 0 : _c.data) || error.message || 'Unknown Axios error';
                    console.error("Axios Error (list):", status, data);
                    return _super.sendError.call(this, res, `Axios Error: ${JSON.stringify(data)}`);
                }
                console.error("Unhandled Error (getSupportingDocumentTemplates):", error);
                return _super.sendError.call(this, res, error.message || "Unhandled error occurred while getSupportingDocumentTemplates.");
            }
        });
    }
    uploadSupportingDocument(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g;
            const files = Array.isArray(req.files)
                ? req.files
                : [];
            try {
                const { uuid: user_uuid } = req.auth;
                const { identity_id, supporting_document_template_id, type } = req.body;
                if (!Array.isArray(supporting_document_template_id)) {
                    return _super.sendError.call(this, res, "proof_type_id must be an array.");
                }
                if (!files || files.length === 0) {
                    return _super.sendError.call(this, res, "Please upload supporting_document proof");
                }
                if (supporting_document_template_id.length !== files.length) {
                    return _super.sendError.call(this, res, "Each supporting document requires one supporting_document_template_id.");
                }
                if (!type) {
                    return _super.sendError.call(this, res, "Please provide type ");
                }
                const validTypes = ['supporting_document'];
                if (!validTypes.includes(type)) {
                    return _super.sendError.call(this, res, `Invalid type. Please select ${validTypes}`);
                }
                /*MCM_NUMBERS_ROUND3_V1*/ /* the caller's company's identity, or none */
                const identity = yield require("../../helpers/exposureStore").ownRow(req, IdentityModel_1.default, { identity_id });
                if (!identity) {
                    return _super.sendError.call(this, res, `The provided identity ID does not exist.`);
                }
                // ✅ Build multipart form
                const formData = new form_data_1.default();
                formData.append("identity_id", identity.identity_id);
                // ✅ Append proof_type_id[] correctly
                supporting_document_template_id.forEach((idVal) => {
                    formData.append("supporting_document_template_id[]", idVal);
                });
                appendIdentityProofFiles(formData, "identity_supporting_document", files);
                const addressProofResponse = yield (0, DidwwHelper_1.callDidwwRequestWholeSaleApi)(`identity/upload/supporting/document`, formData, 'post', formData.getHeaders());
                const uploadedProofs = (_b = (_a = addressProofResponse === null || addressProofResponse === void 0 ? void 0 : addressProofResponse.data[1]) === null || _a === void 0 ? void 0 : _a.documents) !== null && _b !== void 0 ? _b : [];
                for (const [counter, typeVal] of supporting_document_template_id.entries()) {
                    const proofFile = files[counter];
                    const proof_name = proofFile.originalname;
                    const fileName = yield persistIdentityProofFile(proofFile);
                    // ✅ extract proof_id safely
                    const proofIdFromAPI = (_d = (_c = uploadedProofs[counter]) === null || _c === void 0 ? void 0 : _c.uuid) !== null && _d !== void 0 ? _d : null;
                    yield IdentityProofModel_1.default.create({
                        user_uuid: user_uuid,
                        identity_id: identity_id,
                        proof_type_id: typeVal,
                        proof_name: proof_name,
                        filename: fileName,
                        proof_of: type,
                        proof_id: proofIdFromAPI
                    });
                }
                return _super.sendSuccess.call(this, res, "Proof uploaded successfully", { rows: (_e = addressProofResponse === null || addressProofResponse === void 0 ? void 0 : addressProofResponse.data) === null || _e === void 0 ? void 0 : _e.data });
            }
            catch (error) {
                if (axios_1.default.isAxiosError(error)) {
                    const status = ((_f = error.response) === null || _f === void 0 ? void 0 : _f.status) || 'No status';
                    const data = ((_g = error.response) === null || _g === void 0 ? void 0 : _g.data) || error.message || 'Unknown Axios error';
                    console.error("Axios Error (uploadSupportingDocument):", status, data);
                    return _super.sendError.call(this, res, `Axios Error (uploadSupportingDocument): ${JSON.stringify(data)}`);
                }
                console.error("Unhandled Error (uploadSupportingDocument):", error);
                return _super.sendError.call(this, res, error.message || "Unhandled error occurred while uploadSupportingDocument.");
            }
            finally {
                yield cleanupTemporaryIdentityProofFiles(files);
            }
        });
    }
    //from whoelsale returnd data
    // "data": [
    //     {
    //         "msg": "Identity assigned successfully.",
    //         "verification": {
    //             "address_verification_id": 19,
    //             "address_verification_data": {
    //                 "status": "Pending",
    //                 "reject_reasons": null
    //             }
    //         }
    //     }
    // ]
    //last step
    assignDidToIdentity(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e;
            try {
                const { did_id, identity_id, address_id, did_number, callBack_url } = req.body;
                const { uuid: user_uuid } = req.auth;
                /*MCM_NUMBERS_ROUND3_V1*/
                /* The caller's company's number, or none. It was found by the
                   number alone, and the carrier was then asked to put the
                   identity on it - another company's number included. */
                const didResult = yield DIDNumber_1.default.findOne({
                    where: { did_number: require("../../helpers/exposureStore").plainId(did_number), company_uuid: require("../../helpers/exposureStore").callerCompany(req) },
                });
                if (!didResult) {
                    return _super.sendError.call(this, res, "Didnumber not found");
                }
                /* ...and the identity and the address put on it are the
                   caller's company's own (Z4): the carrier was handed
                   whatever ids the body named - another company's verified
                   identity could be put on the caller's number. */
                const ownIdentity = yield require("../../helpers/exposureStore").ownRow(req, IdentityModel_1.default, { identity_id });
                if (!ownIdentity) {
                    return _super.sendError.call(this, res, "The provided identity ID does not exist.");
                }
                const ownAddress = yield require("../../helpers/exposureStore").ownRow(req, IdentityAddressModel_1.default, { address_id });
                if (!ownAddress) {
                    return _super.sendError.call(this, res, "The provided address ID does not exist.");
                }
                // return super.sendSuccess(res, "Did identity assigned successfully");
                const orderstatus = yield (0, DidwwHelper_1.callDidwwRequestWholeSaleApi)(`did/order/status`, { order_id: didResult === null || didResult === void 0 ? void 0 : didResult.did_order_id });
                if (orderstatus.status !== 200) {
                    return _super.sendError.call(this, res, "Didnumber order not found");
                }
                const order_id = (_a = orderstatus === null || orderstatus === void 0 ? void 0 : orderstatus.data) === null || _a === void 0 ? void 0 : _a.uuid; //uuid of did numbers table form wholesale
                // return super.sendSuccess(res, "Didnumber order  found", orderstatus?.data?.uuid)
                const addressVerificationsPostResp = yield (0, DidwwHelper_1.callDidwwRequestWholeSaleApi)(`did/assign/identity/address`, Object.assign(Object.assign({}, req.body), { did_id: order_id, did_number: didResult.did_number, identity_id: ownIdentity.identity_id, address_id: ownAddress.address_id }));
                //return super.sendSuccess(res, "Didnumber order  found", addressVerificationsPostResp)
                if (addressVerificationsPostResp.status === 200) {
                    const addressVerificationsPostData = addressVerificationsPostResp === null || addressVerificationsPostResp === void 0 ? void 0 : addressVerificationsPostResp.data[0];
                    // const {  id, attributes: { status } } = addressVerificationsPostData;
                    const verificationResult = yield didAdressVerificationModel_1.default.create({
                        user_uuid,
                        did_id: did_id,
                        did_number,
                        identity_id,
                        identity_address_id: address_id,
                        address_verification_id: addressVerificationsPostData.verification.address_verification_id,
                        address_verification_data: addressVerificationsPostData.verification,
                    });
                    // if (verificationResult) {
                    //     await didResult.update({
                    //address_verification_id: verificationResult.id,
                    //         verification_status: status,
                    //     });
                    // }
                    return _super.sendSuccess.call(this, res, "Did identity assigned successfully", verificationResult);
                }
                else {
                    console.error("DidController ~ didAssignIdentityAddress ~ err-3");
                    return _super.sendError.call(this, res, addressVerificationsPostResp.data);
                }
            }
            catch (error) {
                if (axios_1.default.isAxiosError(error)) {
                    const status = ((_b = error.response) === null || _b === void 0 ? void 0 : _b.status) || 'No status';
                    const data = ((_c = error.response) === null || _c === void 0 ? void 0 : _c.data) || error.message || 'Unknown Axios error';
                    console.error("Axios Error (assignDidToIdentity):", status, data);
                    //return super.sendError(res, `Axios Error: ${JSON.stringify(data)}`);
                    return _super.sendError.call(this, res, `Axios Error Wholesale: ${(_e = (_d = error.response) === null || _d === void 0 ? void 0 : _d.data) === null || _e === void 0 ? void 0 : _e.data[0].msg}`);
                }
                console.error("Unhandled Error (assignDidToIdentity):", error);
                return _super.sendError.call(this, res, error.message || "Unhandled error occurred while assignDidToIdentity.");
            }
        });
    }
    assignDidToIdentityCallBack(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const requestData = req.body;
                /*MCM_NUMBERS_ROUND3_V1*/
                /* A CARRIER'S CALLBACK, WITH NO SIGN-IN - and nothing in a
                   request proves it is the carrier's. It kept a copy of
                   whatever anybody posted, whether or not it named anything
                   of ours. It is held to the one thing that can be checked:
                   the verification it names must be one THIS platform
                   started (helpers/exposureStore: startedVerification). One
                   that is not is answered as ever, changes nothing and is not
                   kept. */
                const result = yield require("../../helpers/exposureStore").startedVerification(requestData);
                if (!result) {
                    return _super.sendSuccess.call(this, res, "callback recived");
                }
                const address_verification_id = result.address_verification_id;
                const status = requestData === null || requestData === void 0 ? void 0 : requestData.status;
                const reject_reasons = requestData.reject_reason;
                if (result) {
                    const addressVerifcationData = {
                        address_verification_id,
                        status,
                        reject_reasons
                    };
                    const didResult = yield DIDNumber_1.default.findOne({
                        where: {
                            did_number: result.did_number
                        },
                    });
                    if (didResult) {
                        yield didResult.update({
                            verification_status: status.toLowerCase() === "rejected" ? "awaiting" : status.toLowerCase(),
                        });
                    }
                    yield result.update({
                        address_verification_data: addressVerifcationData,
                        // did_id: status.toLowerCase() === "rejected" ? 0 : result.did_id,
                    });
                }
                yield WholesaleApiLog_1.default.create({
                    action: "Assign did CallBack",
                    response_payload: requestData,
                    success: true,
                });
                return _super.sendSuccess.call(this, res, "callback recived");
            }
            catch (error) {
                yield WholesaleApiLog_1.default.create({
                    action: "Assign did CallBack",
                    response_payload: req.body,
                    success: false,
                    error_message: error.message || error.toString(),
                });
                console.error("DidController ~ didwwAddressVerificationCallback ~ err:", error);
                return _super.sendError.call(this, res, error.message || "Unhandled error occurred while assignDidToIdentityCallBack.");
            }
        });
    }
    didIdentityVerificationList(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            try {
                const requestData = req.body;
                const { uuid: user_uuid } = req.auth;
                const { search, search_filters, sort, sort_col = "id", sort_dir = "DESC", length = "10", page = "1", } = requestData;
                const limit = parseInt(length, 10) || 10;
                const currentPage = parseInt(page, 10) || 1;
                const offset = (parseInt(page, 25) - 1) * limit;
                let filterUUID = null;
                if (Array.isArray(search_filters) && search_filters.length > 0) {
                    filterUUID = ((_a = search_filters[0]) === null || _a === void 0 ? void 0 : _a.uuid) || null;
                }
                const queryOptions = {
                    where: Object.assign(Object.assign({ user_uuid }, (filterUUID && { uuid: filterUUID })), (search && { name: { [sequelize_1.Op.like]: `%${search}%` } })),
                    attributes: {
                        exclude: ["id", "updated_at", "user_id"],
                        include: [
                            [
                                (0, sequelize_1.literal)(`(SELECT did_id FROM did_numbers dn WHERE dn.did_id = DidAddressVerification.did_id)`),
                                "did_id",
                            ],
                            [
                                (0, sequelize_1.literal)(`(SELECT did_number FROM did_numbers dn WHERE dn.did_id = DidAddressVerification.did_id)`),
                                "did_number",
                            ],
                            [
                                (0, sequelize_1.literal)(`(SELECT identity_id FROM identities i WHERE i.id = DidAddressVerification.identity_id)`),
                                "identity_id",
                            ],
                            [
                                (0, sequelize_1.literal)(`(SELECT TRIM(  CONCAT_WS(
                                    ' ',
                                    JSON_UNQUOTE(JSON_EXTRACT(i.identity, '$.firstname')),
                                    JSON_UNQUOTE(JSON_EXTRACT(i.identity, '$.lastname'))
                                    )) as identity FROM identities i WHERE i.id = DidAddressVerification.identity_id)`),
                                "identity",
                            ],
                            [
                                (0, sequelize_1.literal)(`
                                (SELECT JSON_UNQUOTE(JSON_EXTRACT(i.identity, '$.type'))
                                FROM identities i 
                                WHERE i.id = DidAddressVerification.identity_id)
                            `),
                                "type"
                            ],
                            [
                                (0, sequelize_1.literal)(`(SELECT address_id FROM identity_address ia WHERE ia.address_id = DidAddressVerification.identity_address_id)`),
                                "identity_address_id",
                            ],
                            [
                                (0, sequelize_1.literal)(`(SELECT TRIM(CONCAT_WS(', ',
                                    JSON_UNQUOTE(JSON_EXTRACT(ia.address, '$.address')),
                                    JSON_UNQUOTE(JSON_EXTRACT(ia.address, '$.city')),
                                    JSON_UNQUOTE(JSON_EXTRACT(ia.address, '$.state')),
                                    JSON_UNQUOTE(JSON_EXTRACT(ia.address, '$.zipcode')),
                                    JSON_UNQUOTE(JSON_EXTRACT(ia.address, '$.country'))
                                )) 
                                FROM identity_address ia 
                                WHERE ia.address_id = DidAddressVerification.identity_address_id)`),
                                "identity_address"
                            ]
                        ],
                    },
                    limit,
                    offset,
                    order: sort_col ? [[sort_col, sort_dir]] : [],
                };
                const identityList = yield didAdressVerificationModel_1.default.findAndCountAll(queryOptions);
                return _super.sendSuccess.call(this, res, "Success", yield (0, paginate_1.paginate)(req, identityList, { limit, page: currentPage }), 200);
            }
            catch (error) {
                if (axios_1.default.isAxiosError(error)) {
                    const status = ((_b = error.response) === null || _b === void 0 ? void 0 : _b.status) || 'No status';
                    const data = ((_c = error.response) === null || _c === void 0 ? void 0 : _c.data) || error.message || 'Unknown Axios error';
                    console.error("Axios Error (didIdentityVerificationList):", status, data);
                    return _super.sendError.call(this, res, `Axios Error: ${JSON.stringify(data)}`);
                }
                console.error("Unhandled Error (didIdentityVerificationList):", error);
                return _super.sendError.call(this, res, error.message || "Unhandled error occurred while didIdentityVerificationList.");
            }
        });
    }
    assignDidToIdentityCommon(data) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            try {
                const { did_id, did_number, identity_id, address_id, user_uuid } = data;
                const didResult = yield DIDNumber_1.default.findOne({
                    where: { did_number },
                });
                if (!didResult) {
                    return { status: false, message: "Didnumber not found" };
                }
                //get did_id from wholesale
                const orderstatus = yield (0, DidwwHelper_1.callDidwwRequestWholeSaleApi)(`did/order/status`, { order_id: didResult === null || didResult === void 0 ? void 0 : didResult.did_order_id });
                if (orderstatus.status !== 200) {
                    return { status: false, message: "Didnumber order not found" };
                }
                const order_id = (_a = orderstatus === null || orderstatus === void 0 ? void 0 : orderstatus.data) === null || _a === void 0 ? void 0 : _a.uuid;
                const addressVerificationsPostResp = yield (0, DidwwHelper_1.callDidwwRequestWholeSaleApi)(`did/assign/identity/address`, { did_id: order_id, identity_id, address_id });
                if (addressVerificationsPostResp.status === 200) {
                    const addressVerificationsPostData = addressVerificationsPostResp === null || addressVerificationsPostResp === void 0 ? void 0 : addressVerificationsPostResp.data[0];
                    const verificationResult = yield didAdressVerificationModel_1.default.create({
                        user_uuid,
                        did_id: did_id,
                        did_number,
                        identity_id,
                        identity_address_id: address_id,
                        address_verification_id: addressVerificationsPostData.verification.address_verification_id,
                        address_verification_data: addressVerificationsPostData.verification,
                    });
                    return { status: true, data: verificationResult };
                }
                return { status: false, message: addressVerificationsPostResp.data };
            }
            catch (error) {
                return { status: false, message: error.message };
            }
        });
    }
}
exports.default = IdentityController;
/*MCM_NUMBERS_ROUND3_CUT ddf3913f18a2*/
