"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.MediaController = void 0;
const BaseController_1 = require("../../base/BaseController");
const ResponseModel_1 = require("../../base/ResponseModel");
const MediaApiService_1 = require("../../services/MediaApiService");
const path_1 = __importDefault(require("path"));
const commonUtils_1 = require("../../utils/commonUtils");
const axios_1 = __importDefault(require("axios"));
const Company_1 = __importDefault(require("../../models/Company"));
const Plan_1 = __importDefault(require("../../models/Plan"));
const VideoApiService_1 = require("../../services/VideoApiService");
const TenantApiService_1 = require("../../services/TenantApiService");
const mediaOwnership_1 = require("../../helpers/mediaOwnership");
class MediaController extends BaseController_1.BaseController {
    constructor() {
        super(...arguments);
        this.getUploadSignedUrl = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l;
            try {
                const requestData = request.body;
                if (!(requestData === null || requestData === void 0 ? void 0 : requestData.uuid)) {
                    return response.status(422).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: "UUID is Required",
                        },
                    }));
                }
                const mediaApiResponse = yield MediaApiService_1.MediaApiService.callMediaApi("upload/url", "POST", requestData);
                const company = yield Company_1.default.findOne({
                    where: { uuid: requestData === null || requestData === void 0 ? void 0 : requestData.uuid },
                    attributes: ["uuid", "plan_uuid", "extra_storage_space"],
                });
                if (!company) {
                    return response.status(404).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: "Invalid UUID",
                        },
                    }));
                }
                const plan = yield Plan_1.default.findOne({
                    where: { uuid: company.plan_uuid },
                    attributes: ["uuid", "free_storage"],
                });
                if (!plan) {
                    return response.status(404).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: "Plan not found",
                        },
                    }));
                }
                const planFreeStorage = Number((_a = plan.free_storage) !== null && _a !== void 0 ? _a : 0);
                const extraStorageSpace = Number((_b = company.extra_storage_space) !== null && _b !== void 0 ? _b : 0);
                const totalAllowedStorage = planFreeStorage + extraStorageSpace;
                const totalSizeGbRaw = (_f = (_e = (_d = (_c = mediaApiResponse === null || mediaApiResponse === void 0 ? void 0 : mediaApiResponse.data) === null || _c === void 0 ? void 0 : _c.data) === null || _d === void 0 ? void 0 : _d.result) === null || _e === void 0 ? void 0 : _e.get_bucket_size) === null || _f === void 0 ? void 0 : _f.total_size_gb;
                const totalSizeGb = Number(totalSizeGbRaw);
                const normalizedTotalSizeGb = Number.isFinite(totalSizeGb) ? totalSizeGb : 0;
                if (normalizedTotalSizeGb > totalAllowedStorage) {
                    return response.status(422).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: "Storage limit exceeded",
                            details: {
                                total_allowed_gb: totalAllowedStorage,
                                total_used_gb: normalizedTotalSizeGb,
                            },
                        },
                    }));
                }
                const responsePayload = Object.assign(Object.assign({}, mediaApiResponse.data), { data: Object.assign(Object.assign({}, ((_h = (_g = mediaApiResponse.data) === null || _g === void 0 ? void 0 : _g.data) !== null && _h !== void 0 ? _h : {})), { result: Object.assign(Object.assign({}, ((_l = (_k = (_j = mediaApiResponse === null || mediaApiResponse === void 0 ? void 0 : mediaApiResponse.data) === null || _j === void 0 ? void 0 : _j.data) === null || _k === void 0 ? void 0 : _k.result) !== null && _l !== void 0 ? _l : {})), { storage: {
                                plan_free_storage_gb: planFreeStorage,
                                extra_storage_gb: extraStorageSpace,
                                total_allowed_gb: totalAllowedStorage,
                                total_used_gb: normalizedTotalSizeGb,
                            } }) }) });
                return response.status(200).json(responsePayload);
            }
            catch (error) {
                if (error instanceof MediaApiService_1.MediaApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service,
                        },
                    }));
                }
                else {
                    return response.status(500).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `${error === null || error === void 0 ? void 0 : error.message}`,
                        },
                    }));
                }
            }
        });
        this.getUploadSignedUrlProsody = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q;
            try {
                const requestedData = request.body;
                const meetingId = requestedData === null || requestedData === void 0 ? void 0 : requestedData.uuid.replace(/^(dev_|qa_|live_)/, "");
                const videoApiResponse = yield VideoApiService_1.VideoApiService.callVideoApi(`meeting/detail/${meetingId}`, "POST", requestedData);
                const videoAPIData = (_b = (_a = videoApiResponse === null || videoApiResponse === void 0 ? void 0 : videoApiResponse.data) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.result;
                if (videoAPIData.length > 0) {
                    const mediaRequestData = {
                        file_name: requestedData === null || requestedData === void 0 ? void 0 : requestedData.file_name,
                        type: "video_recording",
                        uuid: (_c = videoAPIData[0]) === null || _c === void 0 ? void 0 : _c.companyId,
                    };
                    const mediaApiResponse = yield MediaApiService_1.MediaApiService.callMediaApi("upload/url", "POST", mediaRequestData);
                    const company = yield Company_1.default.findOne({
                        where: { uuid: (_d = videoAPIData[0]) === null || _d === void 0 ? void 0 : _d.companyId },
                        attributes: ["uuid", "plan_uuid", "extra_storage_space"],
                    });
                    if (!company) {
                        return response.status(404).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: "Invalid UUID",
                            },
                        }));
                    }
                    const plan = yield Plan_1.default.findOne({
                        where: { uuid: company.plan_uuid },
                        attributes: ["uuid", "free_storage"],
                    });
                    if (!plan) {
                        return response.status(404).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: "Plan not found",
                            },
                        }));
                    }
                    const planFreeStorage = Number((_e = plan.free_storage) !== null && _e !== void 0 ? _e : 0);
                    const extraStorageSpace = Number((_f = company.extra_storage_space) !== null && _f !== void 0 ? _f : 0);
                    const totalAllowedStorage = planFreeStorage + extraStorageSpace;
                    const totalSizeGbRaw = (_k = (_j = (_h = (_g = mediaApiResponse === null || mediaApiResponse === void 0 ? void 0 : mediaApiResponse.data) === null || _g === void 0 ? void 0 : _g.data) === null || _h === void 0 ? void 0 : _h.result) === null || _j === void 0 ? void 0 : _j.get_bucket_size) === null || _k === void 0 ? void 0 : _k.total_size_gb;
                    const totalSizeGb = Number(totalSizeGbRaw);
                    const normalizedTotalSizeGb = Number.isFinite(totalSizeGb)
                        ? totalSizeGb
                        : 0;
                    if (normalizedTotalSizeGb > totalAllowedStorage) {
                        return response.status(422).send(new ResponseModel_1.ResponseModel({
                            success: false,
                            error: {
                                message: "Storage limit exceeded",
                                details: {
                                    total_allowed_gb: totalAllowedStorage,
                                    total_used_gb: normalizedTotalSizeGb,
                                },
                            },
                        }));
                    }
                    const responsePayload = Object.assign(Object.assign({}, mediaApiResponse.data), { data: Object.assign(Object.assign({}, ((_m = (_l = mediaApiResponse.data) === null || _l === void 0 ? void 0 : _l.data) !== null && _m !== void 0 ? _m : {})), { result: Object.assign(Object.assign({}, ((_q = (_p = (_o = mediaApiResponse === null || mediaApiResponse === void 0 ? void 0 : mediaApiResponse.data) === null || _o === void 0 ? void 0 : _o.data) === null || _p === void 0 ? void 0 : _p.result) !== null && _q !== void 0 ? _q : {})), { storage: {
                                    plan_free_storage_gb: planFreeStorage,
                                    extra_storage_gb: extraStorageSpace,
                                    total_allowed_gb: totalAllowedStorage,
                                    total_used_gb: normalizedTotalSizeGb,
                                } }) }) });
                    return response.status(200).json(responsePayload);
                }
                else {
                    return response.status(422).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: "Invalid uuid",
                        },
                    }));
                }
            }
            catch (error) {
                if (error instanceof MediaApiService_1.MediaApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service,
                        },
                    }));
                }
                else {
                    return response.status(500).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `${error === null || error === void 0 ? void 0 : error.message}`,
                        },
                    }));
                }
            }
        });
        this.getMediaFile = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h;
            try {
                const requestedParams = request === null || request === void 0 ? void 0 : request.params;
                const { uuid, type, file_name } = requestedParams;
                /* The company id comes from the URL, so without this check any
                 * signed-in user could read any other company's files simply by
                 * putting that company's id in the path - recordings, message
                 * attachments, meeting recordings, MMS. Authentication was being
                 * mistaken for authorisation: the caller was proved to be somebody,
                 * never proved to be somebody entitled to this file.
                 *
                 * Every caller in the product passes its own company id already -
                 * all eight front-end call sites were checked before this landed -
                 * so refusing a mismatch costs nothing legitimate.
                 *
                 * It refuses rather than quietly substituting the caller's own id,
                 * because silently returning a different file than the one asked
                 * for is the kind of behaviour that takes days to explain. */
                const callerCompanyUuid = String((_b = (_a = request === null || request === void 0 ? void 0 : request.auth) === null || _a === void 0 ? void 0 : _a.company_uuid) !== null && _b !== void 0 ? _b : "").trim();
                const requestedCompanyUuid = String(uuid !== null && uuid !== void 0 ? uuid : "").trim();
                if (!callerCompanyUuid || callerCompanyUuid !== requestedCompanyUuid) {
                    return response.status(403).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: "That file does not belong to your company.",
                        },
                    }));
                }
                const mediaApiResponse = yield MediaApiService_1.MediaApiService.callMediaApi(`${uuid}/${type}/${file_name}`, "GET");
                const fileExtension = path_1.default.extname(file_name).substring(1);
                if (fileExtension === "zip") {
                    const contentType = (0, commonUtils_1.getMimeType)(fileExtension) || "application/octet-stream";
                    response.setHeader("Content-Disposition", `attachment; filename="${file_name}"`);
                    response.setHeader("Content-Type", `"${contentType}"`);
                    const fileBuffer = yield axios_1.default.get((_e = (_d = (_c = mediaApiResponse === null || mediaApiResponse === void 0 ? void 0 : mediaApiResponse.data) === null || _c === void 0 ? void 0 : _c.data) === null || _d === void 0 ? void 0 : _d.result) === null || _e === void 0 ? void 0 : _e.url, { responseType: "arraybuffer" });
                    return response.send(fileBuffer.data);
                }
                let signedUrl = (_h = (_g = (_f = mediaApiResponse === null || mediaApiResponse === void 0 ? void 0 : mediaApiResponse.data) === null || _f === void 0 ? void 0 : _f.data) === null || _g === void 0 ? void 0 : _g.result) === null || _h === void 0 ? void 0 : _h.url;
                /* A recording the platform ships lives under default/recording/,
                   not under the company. The caller cannot always tell which it
                   is holding - a value saved before the flag existed carries no
                   uuid, and a stock recording hidden from the pickers is not in
                   any list to look it up in - so a miss here is retried against
                   the default location before giving up. media-api signs a key
                   without checking it exists, which is why this has to HEAD the
                   URL rather than trust the 200 it just got. */
                try {
                    yield axios_1.default.get(signedUrl, { timeout: 5000, headers: { Range: "bytes=0-0" } });
                }
                catch (missing) {
                    try {
                        const fallback = yield MediaApiService_1.MediaApiService.callMediaApi("default/recording/" + file_name, "GET");
                        const fallbackUrl = fallback && fallback.data && fallback.data.data && fallback.data.data.result
                            ? fallback.data.data.result.url
                            : null;
                        if (fallbackUrl) {
                            yield axios_1.default.get(fallbackUrl, { timeout: 5000, headers: { Range: "bytes=0-0" } });
                            signedUrl = fallbackUrl;
                        }
                    }
                    catch (stillMissing) {
                        /* Neither place has it. Fall through and redirect to the
                           original URL so the client sees storage own 404
                           rather than a different error from here. */
                    }
                }
                /* Audio is sent as bytes rather than as a redirect to storage.
                 *
                 * The player fetches this URL with an Authorization header, which
                 * makes it a CORS request; a 302 then sends the browser on to a
                 * second, differently-origined URL, and the whole chain has to
                 * satisfy CORS at every hop for the fetch to be readable. That is
                 * a lot of ways to fail for a 100KB file, and it failed - the
                 * player reported "Unable to load this audio" for recordings that
                 * were present and served fine to curl. Returning the bytes from
                 * here keeps it to one request, on one origin, whose CORS headers
                 * this API already sets. Images and everything else still redirect,
                 * because they are loaded by tags that never needed CORS. */
                const audioTypes = ["mp3", "wav", "ogg", "m4a", "aac", "oga", "webm"];
                if (audioTypes.indexOf(String(fileExtension).toLowerCase()) !== -1) {
                    try {
                        const audio = yield axios_1.default.get(signedUrl, {
                            responseType: "arraybuffer",
                            timeout: 20000,
                        });
                        const audioType = (0, commonUtils_1.getMimeType)(fileExtension) || "audio/mpeg";
                        response.setHeader("Content-Type", audioType);
                        response.setHeader("Accept-Ranges", "bytes");
                        response.setHeader("Cache-Control", "private, max-age=300");
                        return response.send(Buffer.from(audio.data));
                    }
                    catch (streamFailed) {
                        /* Fall through to the redirect, so a failure here is no
                           worse than the behaviour this replaced. */
                    }
                }
                return response.redirect(signedUrl);
            }
            catch (error) {
                if (error instanceof MediaApiService_1.MediaApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service,
                        },
                    }));
                }
                else {
                    return response.status(500).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `${error === null || error === void 0 ? void 0 : error.message}`,
                        },
                    }));
                }
            }
        });
        this.getDirectMediaFile = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f;
            try {
                const requestedParams = request === null || request === void 0 ? void 0 : request.params;
                const { uuid, type, file_name } = requestedParams;
                const mediaApiResponse = yield MediaApiService_1.MediaApiService.callMediaApi(`direct/${uuid}/${type}/${file_name}`, "GET");
                const base64File = (_c = (_b = (_a = mediaApiResponse === null || mediaApiResponse === void 0 ? void 0 : mediaApiResponse.data) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.result) === null || _c === void 0 ? void 0 : _c.file;
                const contentType = (_f = (_e = (_d = mediaApiResponse === null || mediaApiResponse === void 0 ? void 0 : mediaApiResponse.data) === null || _d === void 0 ? void 0 : _d.data) === null || _e === void 0 ? void 0 : _e.result) === null || _f === void 0 ? void 0 : _f.content_type;
                if (!base64File) {
                    return response.status(422).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `No file data found`,
                        },
                    }));
                }
                const base64Data = base64File.split(",")[1] || base64File; // Remove Base64 prefix if present
                const fileBuffer = Buffer.from(base64Data, "base64");
                response.setHeader("Content-Type", contentType);
                response.setHeader("Content-Length", fileBuffer.length.toString());
                return response.send(fileBuffer);
            }
            catch (error) {
                if (error instanceof MediaApiService_1.MediaApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service,
                        },
                    }));
                }
                else {
                    return response.status(500).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `${error === null || error === void 0 ? void 0 : error.message}`,
                        },
                    }));
                }
            }
        });
        this.getDefaultMediaFile = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f;
            try {
                const requestedParams = request === null || request === void 0 ? void 0 : request.params;
                const { type, file_name } = requestedParams;
                const mediaApiResponse = yield MediaApiService_1.MediaApiService.callMediaApi(`default/${type}/${file_name}`, "GET");
                const fileExtension = path_1.default.extname(file_name).substring(1);
                if (fileExtension === "zip") {
                    const contentType = (0, commonUtils_1.getMimeType)(fileExtension) || "application/octet-stream";
                    response.setHeader("Content-Disposition", `attachment; filename="${file_name}"`);
                    response.setHeader("Content-Type", `"${contentType}"`);
                    const fileBuffer = yield axios_1.default.get((_c = (_b = (_a = mediaApiResponse === null || mediaApiResponse === void 0 ? void 0 : mediaApiResponse.data) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.result) === null || _c === void 0 ? void 0 : _c.url, { responseType: "arraybuffer" });
                    return response.send(fileBuffer.data);
                }
                const defaultUrl = (_f = (_e = (_d = mediaApiResponse === null || mediaApiResponse === void 0 ? void 0 : mediaApiResponse.data) === null || _d === void 0 ? void 0 : _d.data) === null || _e === void 0 ? void 0 : _e.result) === null || _f === void 0 ? void 0 : _f.url;
                /* Same reasoning as getMediaFile above: the player fetches this
                   with an Authorization header, so a redirect to storage turns
                   one CORS request into a chain of them. Stock recordings are
                   the ones most often played from the pickers, so this is the
                   path that has to be reliable. */
                const defaultAudioTypes = ["mp3", "wav", "ogg", "m4a", "aac", "oga", "webm"];
                if (defaultAudioTypes.indexOf(String(fileExtension).toLowerCase()) !== -1) {
                    try {
                        const audio = yield axios_1.default.get(defaultUrl, {
                            responseType: "arraybuffer",
                            timeout: 20000,
                        });
                        const audioType = (0, commonUtils_1.getMimeType)(fileExtension) || "audio/mpeg";
                        response.setHeader("Content-Type", audioType);
                        response.setHeader("Accept-Ranges", "bytes");
                        response.setHeader("Cache-Control", "private, max-age=300");
                        return response.send(Buffer.from(audio.data));
                    }
                    catch (streamFailed) {
                        /* Fall through to the redirect. */
                    }
                }
                return response.redirect(defaultUrl);
                // return response.status(200).json(mediaApiResponse.data);
            }
            catch (error) {
                if (error instanceof MediaApiService_1.MediaApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service,
                        },
                    }));
                }
                else {
                    return response.status(500).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `${error === null || error === void 0 ? void 0 : error.message}`,
                        },
                    }));
                }
            }
        });
        /* Delete one object from the bucket: `<uuid>/<type>/<file_name>`.
         *
         * Who may: the file must be in the caller's own company (or the caller's own
         * folder), and for the audio library (greeting / prompt / voicemail) the
         * caller must be an admin or the person who uploaded it - decided against the
         * library row in the company's database, the same rule the row delete uses.
         * Every other type (profile, recording, fax, ...) is admin-only here: nothing
         * in the website deletes those, and a non-admin has no business removing a
         * call recording. See helpers/mediaOwnership.ts.
         */
        this.deleteFile = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h;
            try {
                const requestData = request.body;
                const auth = request === null || request === void 0 ? void 0 : request.auth;
                const refuse = (status, message) => response.status(status).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: { message, service: "MEDIA" },
                }));
                if (!(auth === null || auth === void 0 ? void 0 : auth.uuid)) {
                    return refuse(401, "Authentication required");
                }
                const pathUuid = String((_a = requestData === null || requestData === void 0 ? void 0 : requestData.uuid) !== null && _a !== void 0 ? _a : "").trim();
                const type = String((_b = requestData === null || requestData === void 0 ? void 0 : requestData.type) !== null && _b !== void 0 ? _b : "").trim().toLowerCase();
                const fileName = String((_c = requestData === null || requestData === void 0 ? void 0 : requestData.file_name) !== null && _c !== void 0 ? _c : "").trim();
                if (!pathUuid || !type || !fileName) {
                    return refuse(422, "uuid, type and file_name are required");
                }
                if (!(0, mediaOwnership_1.fileBelongsToCaller)({ uuid: auth.uuid, company_uuid: auth.company_uuid }, pathUuid)) {
                    return refuse(403, "You can only delete files that belong to your company");
                }
                if ((0, mediaOwnership_1.isLibraryType)(type)) {
                    let dbName = String((_d = auth === null || auth === void 0 ? void 0 : auth.db_name) !== null && _d !== void 0 ? _d : "").trim();
                    if (!dbName) {
                        const company = yield Company_1.default.findOne({
                            where: { uuid: auth.company_uuid },
                            attributes: ["uuid", "db_name"],
                        });
                        dbName = String((_e = company === null || company === void 0 ? void 0 : company.db_name) !== null && _e !== void 0 ? _e : "").trim();
                    }
                    if (!dbName) {
                        return refuse(403, "Your company has no library to check this file against");
                    }
                    /* The row, or null for a file the library does not know. A failure to
                       ask is a refusal, not a pass: the whole point is to check. */
                    let row = null;
                    try {
                        const lookup = yield TenantApiService_1.TenantApiService.callTenantApi(dbName, "greeting/by-filename", "POST", { filename: fileName }, auth);
                        row = (_h = (_g = (_f = lookup === null || lookup === void 0 ? void 0 : lookup.data) === null || _f === void 0 ? void 0 : _f.data) === null || _g === void 0 ? void 0 : _g.result) !== null && _h !== void 0 ? _h : null;
                    }
                    catch (lookupError) {
                        console.error("media delete: could not read the library row:", (lookupError === null || lookupError === void 0 ? void 0 : lookupError.message) || lookupError);
                        return refuse(503, "Could not check who owns this recording. Try again.");
                    }
                    const decision = (0, mediaOwnership_1.libraryDeleteDecision)({ uuid: auth.uuid, role: auth.role }, row);
                    if (!decision.allowed) {
                        return refuse(403, decision.reason);
                    }
                }
                else if (!(0, mediaOwnership_1.isAdminRole)(auth.role)) {
                    return refuse(403, `Only an admin can delete ${type} files`);
                }
                const mediaApiResponse = yield MediaApiService_1.MediaApiService.callMediaApi("delete", "DELETE", requestData);
                return response.status(200).json(mediaApiResponse.data);
            }
            catch (error) {
                if (error instanceof MediaApiService_1.MediaApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service,
                        },
                    }));
                }
                else {
                    return response.status(500).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `${error === null || error === void 0 ? void 0 : error.message}`,
                        },
                    }));
                }
            }
        });
        this.getBucketSize = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const requestData = request.body;
                const mediaApiResponse = yield MediaApiService_1.MediaApiService.callMediaApi("get-bucket-size", "POST", requestData);
                return response.status(200).json(mediaApiResponse.data);
            }
            catch (error) {
                if (error instanceof MediaApiService_1.MediaApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service,
                        },
                    }));
                }
                else {
                    return response.status(500).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `${error === null || error === void 0 ? void 0 : error.message}`,
                        },
                    }));
                }
            }
        });
    }
}
exports.MediaController = MediaController;
