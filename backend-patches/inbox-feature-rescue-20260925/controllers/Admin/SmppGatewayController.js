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
const globalResponse_1 = __importDefault(require("../../responses/globalResponse"));
const InboxApiService_1 = require("../../services/InboxApiService");
/**
 * Thin proxy onto inbox-api's Api::Internal::SmppGatewaysController --
 * see InboxApiService's header comment for why this hop exists instead
 * of admin-portal calling inbox-api directly. No SmppGateway model/table
 * lives in this service; every action here just forwards to inbox-api
 * and relays its response back in this app's own sendSuccess/sendError
 * shape (same as every other Admin::*Controller).
 */
class SmppGatewayController extends BaseController_1.default {
    constructor() {
        super();
        this.list = this.list.bind(this);
        this.create = this.create.bind(this);
        this.update = this.update.bind(this);
        this.remove = this.remove.bind(this);
        this.test = this.test.bind(this);
        this.status = this.status.bind(this);
    }
    // Wrapped in the same page/limit/total/totalPages/rows shape
    // paginate() (utils/paginate.ts) produces for Carrier/Plans/etc, even
    // though there's no real pagination here (inbox-api returns every
    // gateway in one array, and this list is expected to stay small) --
    // CommonTable (admin-portal) only recognizes a handful of response
    // shapes, and `data.data.result.rows` is the one every other
    // Admin::*Controller list action already produces.
    list(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const gateways = yield InboxApiService_1.InboxApiService.listGateways();
            const rows = Array.isArray(gateways) ? gateways : [];
            return this.sendSuccess(res, globalResponse_1.default.SUCCESS, { page: 1, limit: rows.length, total: rows.length, totalPages: 1, rows }, 200);
        });
    }
    create(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const gateway = yield InboxApiService_1.InboxApiService.createGateway(req.body);
            return this.sendSuccess(res, globalResponse_1.default.SUCCESS, gateway, 201);
        });
    }
    update(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const gateway = yield InboxApiService_1.InboxApiService.updateGateway(req.params.id, req.body);
            return this.sendSuccess(res, globalResponse_1.default.SUCCESS, gateway, 200);
        });
    }
    remove(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            yield InboxApiService_1.InboxApiService.deleteGateway(req.params.id);
            return this.sendSuccess(res, globalResponse_1.default.SUCCESS, null, 200);
        });
    }
    // Validates a set of SMPP credentials via inbox-api's own POST /test
    // (which itself forwards to mcm-repos/smpp-gateway's ephemeral test
    // bind) without creating or touching any persisted row -- lets
    // admin-portal's create/edit form verify a bind before saving it.
    test(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const result = yield InboxApiService_1.InboxApiService.testGateway(req.body);
            return this.sendSuccess(res, globalResponse_1.default.SUCCESS, result, 200);
        });
    }
    // Live runtime state straight from mcm-repos/smpp-gateway's own
    // GET /status, relayed as-is -- admin-portal joins this onto the
    // #list rows client-side by id.
    status(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const result = yield InboxApiService_1.InboxApiService.gatewayStatus();
            return this.sendSuccess(res, globalResponse_1.default.SUCCESS, result, 200);
        });
    }
}
exports.default = SmppGatewayController;
