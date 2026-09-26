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
Object.defineProperty(exports, "__esModule", { value: true });
exports.MeetingController = void 0;
const ResponseModel_1 = require("../../base/ResponseModel");
const BaseController_1 = require("../../base/BaseController");
const VideoApiService_1 = require("../../services/admin/VideoApiService");
class MeetingController extends BaseController_1.BaseController {
    constructor() {
        super(...arguments);
        //for admin meeting listing
        this.list = (request, response) => __awaiter(this, void 0, void 0, function* () {
            try {
                const req = request.auth;
                const requestedData = request.body;
                const videoApiResponse = yield VideoApiService_1.VideoApiService.callVideoApi("meeting/listing/admin", "POST", requestedData, // Data if it's a POST request
                req);
                return response.status(200).json(videoApiResponse.data);
            }
            catch (error) {
                if (error instanceof VideoApiService_1.VideoApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service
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
        //dashboard meeting logs/graph
        this.dashboard = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            try {
                const req = request.auth;
                const requestedData = request.body;
                const queryParams = request.query;
                const videoApiResponse = yield VideoApiService_1.VideoApiService.callVideoApi("meeting/dashboard", "GET", requestedData, // Data if it's a POST request
                req);
                return ((_c = (_b = (_a = videoApiResponse === null || videoApiResponse === void 0 ? void 0 : videoApiResponse.data) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.result) === null || _c === void 0 ? void 0 : _c.meetingGraph) || {};
                // return response.status(200).json(videoApiResponse.data);
            }
            catch (error) {
                if (error instanceof VideoApiService_1.VideoApiError) {
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error === null || error === void 0 ? void 0 : error.message,
                            service: error === null || error === void 0 ? void 0 : error.service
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
exports.MeetingController = MeetingController;
