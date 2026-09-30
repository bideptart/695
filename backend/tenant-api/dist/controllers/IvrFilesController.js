"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.IvrFilesController = void 0;
const BaseController_1 = require("./BaseController");
const IvrFilesRepository_1 = require("../repositories/IvrFilesRepository");
const ApiErrors_1 = require("../constants/ApiErrors");
const ResponseModel_1 = require("./ResponseModel");
const axios_1 = __importDefault(require("axios"));
class IvrFilesController extends BaseController_1.BaseController {
    constructor() {
        super(...arguments);
        this.createGreeting = async (request, response) => {
            var _a;
            const globalReq = request;
            try {
                const tenantDbName = globalReq === null || globalReq === void 0 ? void 0 : globalReq.tenantDbName;
                const tenantUserUuid = (_a = globalReq === null || globalReq === void 0 ? void 0 : globalReq.user) === null || _a === void 0 ? void 0 : _a.userUuid;
                const ivrFiles = globalReq === null || globalReq === void 0 ? void 0 : globalReq.body;
                const result = await IvrFilesRepository_1.IvrFilesRepository.createGreeting(tenantDbName, tenantUserUuid, ivrFiles);
                const customMsg = (ivrFiles === null || ivrFiles === void 0 ? void 0 : ivrFiles.type) === "voicemail"
                    ? "Voicemail saved successfully."
                    : "Custom greeting saved successfully.";
                return response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: customMsg, result },
                }));
            }
            catch (error) {
                if (!super.isNull(error.status)) {
                    super.handleError(error, error, response);
                }
                else {
                    super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
                }
            }
        };
        this.updateGreeting = async (request, response) => {
            var _a;
            const globalReq = request;
            try {
                const tenantDbName = globalReq === null || globalReq === void 0 ? void 0 : globalReq.tenantDbName;
                const tenantUserUuid = (_a = globalReq === null || globalReq === void 0 ? void 0 : globalReq.user) === null || _a === void 0 ? void 0 : _a.userUuid;
                const ivrFiles = globalReq === null || globalReq === void 0 ? void 0 : globalReq.body;
                let result = await IvrFilesRepository_1.IvrFilesRepository.updateGreeting(tenantDbName, tenantUserUuid, ivrFiles);
                return response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: result },
                }));
            }
            catch (error) {
                return response.status(error.status).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message: error === null || error === void 0 ? void 0 : error.message,
                    },
                }));
            }
        };
        this.greetingList = async (request, response) => {
            const globalReq = request;
            try {
                const tenantDbName = globalReq.tenantDbName;
                const tenantUserUuid = globalReq.user.userUuid;
                const ivrFilesList = globalReq.body;
                const result = await IvrFilesRepository_1.IvrFilesRepository.greetingList(tenantDbName, tenantUserUuid, ivrFilesList);
                response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: "Greeting List.", result },
                }));
            }
            catch (error) {
                if (!super.isNull(error.status)) {
                    super.handleError(error, error, response);
                }
                else {
                    super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
                }
            }
        };
        this.deleteGreeting = async (request, response) => {
            const globalReq = request;
            try {
                const tenantDbName = globalReq.tenantDbName;
                const deleteIvrFiles = globalReq.body;
                const result = await IvrFilesRepository_1.IvrFilesRepository.deleteGreeting(tenantDbName, 
                /* `roles` is the X-User-role header default-api sets from users.role. */
                { user_uuid: globalReq.user.userUuid, role: globalReq.user.roles }, deleteIvrFiles);
                response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: "Greeting deleted successfully.", result },
                }));
            }
            catch (error) {
                if (!super.isNull(error.status)) {
                    super.handleError(error, error, response);
                }
                else {
                    super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
                }
            }
        };
        /* The library row for one file name (null when there is none). default-api's
           file-delete route asks this before it removes anything from the bucket. */
        this.greetingByFilename = async (request, response) => {
            const globalReq = request;
            try {
                const tenantDbName = globalReq.tenantDbName;
                const body = globalReq.body;
                const result = await IvrFilesRepository_1.IvrFilesRepository.findByFilename(tenantDbName, body);
                response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: result ? "Greeting found." : "No greeting with that file name.", result },
                }));
            }
            catch (error) {
                if (!super.isNull(error.status)) {
                    super.handleError(error, error, response);
                }
                else {
                    super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
                }
            }
        };
        this.textToSpeech = async (request, res) => {
            const globalReq = request;
            const { text } = globalReq.body;
            const ttsRequest = { text };
            try {
                const response = await (0, axios_1.default)({
                    method: "post",
                    url: "https://api.deepgram.com/v1/speak?model=aura-asteria-en",
                    headers: {
                        Authorization: `Token ${process.env.TEXT_TO_SPEECH_KEY}`,
                        "Content-Type": "application/json",
                    },
                    data: ttsRequest,
                    responseType: "stream", // important to get audio as stream
                });
                const chunks = [];
                response.data.on("data", (chunk) => {
                    chunks.push(chunk);
                });
                response.data.on("end", async () => {
                    const audioBuffer = Buffer.concat(chunks);
                    const result = audioBuffer.toString("base64");
                    return res.status(200).send(new ResponseModel_1.ResponseModel({
                        success: true,
                        data: { message: "Success.", result },
                    }));
                    // You can now use the base64 string as needed (send it via API, save it, etc.)
                });
            }
            catch (error) {
                console.error("Error during text-to-speech request:", error.message || error);
                super.handleError(ApiErrors_1.ApiErrors.Unexpected, error, res);
            }
        };
    }
}
exports.IvrFilesController = IvrFilesController;
//# sourceMappingURL=IvrFilesController.js.map