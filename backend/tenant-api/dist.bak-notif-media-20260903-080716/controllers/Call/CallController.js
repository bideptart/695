"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const BaseControllerOld_1 = __importDefault(require("../BaseControllerOld"));
const CallListRepository_1 = require("../../repositories/CallListRepository");
const ResponseModel_1 = require("../ResponseModel");
class CallController extends BaseControllerOld_1.default {
    //admin panel call history
    async list(req, res) {
        try {
            const globalReq = req;
            const tenantDbName = globalReq.tenantDbName;
            const callListRequest = req.body;
            const { uuid } = req.params;
            const result = await CallListRepository_1.CallListRepository.callHistorylist(tenantDbName, Object.assign(Object.assign({}, callListRequest), { uuid }));
            return res.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: { message: 'Success', result },
            }));
        }
        catch (error) {
            console.error("Error fetching userssssssssssssssssss:", error);
            res.status(500).json({ message: `${error}` });
        }
    }
    async callHistoryGraph(req, res) {
        try {
            const globalReq = req;
            const tenantDbName = globalReq.tenantDbName;
            const callListRequest = req.body;
            const result = await CallListRepository_1.CallListRepository.callHistoryGraph(tenantDbName, callListRequest);
            return res.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: { message: 'Success', result },
            }));
        }
        catch (error) {
            console.error("Error fetching users:", error);
            res.status(500).json({ message: "Failed to fetch users" });
        }
    }
    async liveCallTodaySummary(req, res) {
        try {
            const { tenantDbName, timezone } = req.body || {};
            if (!tenantDbName) {
                return res.status(400).json({ message: "tenantDbName is required" });
            }
            const result = await CallListRepository_1.CallListRepository.liveCallTodaySummary(tenantDbName, { timezone });
            return res.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: { message: "Success", result },
            }));
        }
        catch (error) {
            console.error("Error fetching live call today summary:", error);
            return res.status((error === null || error === void 0 ? void 0 : error.status) || 500).json({
                message: (error === null || error === void 0 ? void 0 : error.message) || "Failed to fetch live call today summary",
            });
        }
    }
    async xmlBasedCallLogs(req, res) {
        try {
            const globalReq = req;
            const tenantDbName = globalReq.tenantDbName;
            const xmlCallLogRequest = req.body;
            const result = await CallListRepository_1.CallListRepository.xmlBasedCallLogs(tenantDbName, xmlCallLogRequest);
            return res.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: { message: 'Success', result },
            }));
        }
        catch (error) {
            console.error("Error fetching users:", error);
            res.status(500).json({ message: "Failed to fetch users" });
        }
    }
    async updateContactDataInCallHistory(req, res) {
        try {
            const globalReq = req;
            const tenantDbName = globalReq.tenantDbName;
            const xmlCallLogRequest = req.body;
            const result = await CallListRepository_1.CallListRepository.updateContactDataInCallHistory(tenantDbName, xmlCallLogRequest);
            return res.status(200).send(new ResponseModel_1.ResponseModel({
                success: true,
                data: { message: 'Success', result },
            }));
        }
        catch (error) {
            console.error("Error fetching users:", error);
            res.status(500).json({ message: "Failed to fetch users" });
        }
    }
}
exports.default = CallController;
//# sourceMappingURL=CallController.js.map