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
const BaseController_1 = __importDefault(require("../BaseController"));
const TenantApiService_1 = require("../../services/admin/TenantApiService");
const ResponseModel_1 = require("../../base/ResponseModel");
const Company_1 = __importDefault(require("../../models/Company"));
const console_1 = require("console");
class TenantController extends BaseController_1.default {
    constructor() {
        super();
        this.list = this.list.bind(this);
        this.callGraph = this.callGraph.bind(this);
    }
    list(request, response) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            try {
                const req = request.auth;
                const requestedData = request.body;
                const company = yield Company_1.default.findOne({ where: { uuid: request.body.company_uuid, db_status: 1 } });
                if (!(company === null || company === void 0 ? void 0 : company.db_name))
                    return response.status(422).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: 'Company not found or invalid database name.',
                        },
                    }));
                const videoApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(company === null || company === void 0 ? void 0 : company.db_name, `company/${request.body.company_uuid}/call-history`, "POST", requestedData, req);
                return response.status(200).json(videoApiResponse.data);
            }
            catch (error) {
                console.error("List API error:", error); // ✅ Full log for debugging
                if (error instanceof TenantApiService_1.TenantApiError) {
                    // Specific error from the tenant API (like DB not found)
                    return response.status(error.statusCode).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: error.message || 'Error occurred in tenant API',
                            service: error === null || error === void 0 ? void 0 : error.service
                        },
                    }));
                }
                // Check for Sequelize connection errors
                if (error.name === 'SequelizeConnectionError' || error.name === 'SequelizeDatabaseError') {
                    return response.status(500).send(new ResponseModel_1.ResponseModel({
                        success: false,
                        error: {
                            message: `Database error: ${error.message}`,
                            details: ((_a = error.original) === null || _a === void 0 ? void 0 : _a.message) || null
                        },
                    }));
                }
                // Generic server-side error fallback
                return response.status(500).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message: `${error.message}`,
                    },
                }));
            }
        });
    }
    getCompany(company_uuid) {
        return __awaiter(this, void 0, void 0, function* () {
            const company = yield Company_1.default.findOne({ where: { uuid: company_uuid, db_status: 1 } });
            return company;
        });
    }
    callGraph(request, response) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            try {
                const req = request.auth;
                const requestedData = request.body;
                const company = yield Company_1.default.findOne({ where: { uuid: requestedData.company_uuid, db_status: 1 } });
                // if (!company) return response.status(422).send(
                //     new ResponseModel({
                //         success: false,
                //         error: {
                //             message: 'Company not found or invalid database name.',
                //         },
                //     })
                // );
                const videoApiResponse = yield TenantApiService_1.TenantApiService.callTenantApi(company === null || company === void 0 ? void 0 : company.db_name, `dashboard/call-history-graph`, "POST", requestedData, req);
                return ((_c = (_b = (_a = videoApiResponse.data) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.result) === null || _c === void 0 ? void 0 : _c.callGraph) || {};
                // return response.status(200).json(videoApiResponse.data?.data);
            }
            catch (error) {
                (0, console_1.log)("call graph api error", error === null || error === void 0 ? void 0 : error.message);
                // if (error instanceof TenantApiError) {
                //     return response.status(error.statusCode).send(
                //         new ResponseModel({
                //             success: false,
                //             error: {
                //                 message: error?.message,
                //             },
                //         })
                //     );
                // } else {
                //     return response.status(500).send(
                //         new ResponseModel({
                //             success: false,
                //             error: {
                //                 message: `${error?.message}`,
                //             },
                //         })
                //     );
                // }
            }
        });
    }
}
exports.default = TenantController;
