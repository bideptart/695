"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.AiController = void 0;
const BaseController_1 = require("./BaseController");
const ApiErrors_1 = require("../constants/ApiErrors");
const ResponseModel_1 = require("./ResponseModel");
const AiRepository_1 = require("../repositories/AiRepository");
class AiController extends BaseController_1.BaseController {
    constructor() {
        super(...arguments);
        this.createKnowledgeBase = async (request, response) => {
            var _a;
            const globalReq = request;
            try {
                const result = await AiRepository_1.AiRepository.createKnowledgeBase(globalReq === null || globalReq === void 0 ? void 0 : globalReq.tenantDbName, (_a = globalReq === null || globalReq === void 0 ? void 0 : globalReq.user) === null || _a === void 0 ? void 0 : _a.companyUuid, globalReq === null || globalReq === void 0 ? void 0 : globalReq.body);
                return response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: "Knowledge base created", result },
                }));
            }
            catch (error) {
                return response.status(error.status || 500).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message: (error === null || error === void 0 ? void 0 : error.message) || "Could not create knowledge base",
                    },
                }));
            }
        };
        this.updateKnowledgeBase = async (request, response) => {
            var _a;
            const globalReq = request;
            try {
                const result = await AiRepository_1.AiRepository.updateKnowledgeBase(globalReq === null || globalReq === void 0 ? void 0 : globalReq.tenantDbName, (_a = globalReq === null || globalReq === void 0 ? void 0 : globalReq.user) === null || _a === void 0 ? void 0 : _a.companyUuid, globalReq === null || globalReq === void 0 ? void 0 : globalReq.body);
                return response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: "Knowledge base updated", result },
                }));
            }
            catch (error) {
                return response.status(error.status || 500).send(new ResponseModel_1.ResponseModel({
                    success: false,
                    error: {
                        message: (error === null || error === void 0 ? void 0 : error.message) || "Could not update knowledge base",
                    },
                }));
            }
        };
        this.knowledgeBaseList = async (request, response) => {
            var _a;
            const globalReq = request;
            try {
                const result = await AiRepository_1.AiRepository.knowledgeBaseList(globalReq === null || globalReq === void 0 ? void 0 : globalReq.tenantDbName, (_a = globalReq === null || globalReq === void 0 ? void 0 : globalReq.user) === null || _a === void 0 ? void 0 : _a.companyUuid, globalReq === null || globalReq === void 0 ? void 0 : globalReq.body);
                return response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: "Knowledge base list", result },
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
        this.knowledgeChunks = async (request, response) => {
            var _a;
            const globalReq = request;
            try {
                const result = await AiRepository_1.AiRepository.knowledgeChunks(globalReq === null || globalReq === void 0 ? void 0 : globalReq.tenantDbName, (_a = globalReq === null || globalReq === void 0 ? void 0 : globalReq.user) === null || _a === void 0 ? void 0 : _a.companyUuid, globalReq === null || globalReq === void 0 ? void 0 : globalReq.body);
                return response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: "Knowledge chunks", result },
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
        this.deleteKnowledgeBase = async (request, response) => {
            var _a;
            const globalReq = request;
            try {
                const result = await AiRepository_1.AiRepository.deleteKnowledgeBase(globalReq === null || globalReq === void 0 ? void 0 : globalReq.tenantDbName, (_a = globalReq === null || globalReq === void 0 ? void 0 : globalReq.user) === null || _a === void 0 ? void 0 : _a.companyUuid, globalReq === null || globalReq === void 0 ? void 0 : globalReq.body);
                return response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: "Knowledge base deleted", result },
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
        this.createAgent = async (request, response) => {
            var _a;
            const globalReq = request;
            try {
                const tenantDbName = globalReq === null || globalReq === void 0 ? void 0 : globalReq.tenantDbName;
                const tenantCompanyUuid = (_a = globalReq === null || globalReq === void 0 ? void 0 : globalReq.user) === null || _a === void 0 ? void 0 : _a.companyUuid;
                const aiAgent = globalReq === null || globalReq === void 0 ? void 0 : globalReq.body;
                const result = await AiRepository_1.AiRepository.createAgent(tenantDbName, tenantCompanyUuid, aiAgent);
                return response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: "success", result },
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
        this.updateAiAgent = async (request, response) => {
            var _a;
            const globalReq = request;
            try {
                const tenantDbName = globalReq === null || globalReq === void 0 ? void 0 : globalReq.tenantDbName;
                const tenantCompanyUuid = (_a = globalReq === null || globalReq === void 0 ? void 0 : globalReq.user) === null || _a === void 0 ? void 0 : _a.companyUuid;
                const aiAgentRequest = globalReq === null || globalReq === void 0 ? void 0 : globalReq.body;
                let result = await AiRepository_1.AiRepository.updateAiAgent(tenantDbName, tenantCompanyUuid, aiAgentRequest);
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
        this.updateDIDToAiAgent = async (request, response) => {
            var _a;
            const globalReq = request;
            try {
                const tenantDbName = globalReq === null || globalReq === void 0 ? void 0 : globalReq.tenantDbName;
                const tenantCompanyUuid = (_a = globalReq === null || globalReq === void 0 ? void 0 : globalReq.user) === null || _a === void 0 ? void 0 : _a.companyUuid;
                const aiAgentRequest = globalReq === null || globalReq === void 0 ? void 0 : globalReq.body;
                let result = await AiRepository_1.AiRepository.updateDIDToAiAgent(tenantDbName, tenantCompanyUuid, aiAgentRequest);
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
        this.removeDIDToAiAgent = async (request, response) => {
            var _a;
            const globalReq = request;
            try {
                const tenantDbName = globalReq === null || globalReq === void 0 ? void 0 : globalReq.tenantDbName;
                const tenantCompanyUuid = (_a = globalReq === null || globalReq === void 0 ? void 0 : globalReq.user) === null || _a === void 0 ? void 0 : _a.companyUuid;
                const aiAgentRequest = globalReq === null || globalReq === void 0 ? void 0 : globalReq.body;
                let result = await AiRepository_1.AiRepository.removeDIDToAiAgent(tenantDbName, tenantCompanyUuid, aiAgentRequest);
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
        this.agentList = async (request, response) => {
            var _a;
            const globalReq = request;
            try {
                const tenantDbName = globalReq === null || globalReq === void 0 ? void 0 : globalReq.tenantDbName;
                const tenantCompanyUuid = (_a = globalReq === null || globalReq === void 0 ? void 0 : globalReq.user) === null || _a === void 0 ? void 0 : _a.companyUuid;
                const aiAgent = globalReq === null || globalReq === void 0 ? void 0 : globalReq.body;
                const result = await AiRepository_1.AiRepository.agentList(tenantDbName, tenantCompanyUuid, aiAgent);
                response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: "Agent List", result },
                }));
            }
            catch (error) {
                console.error("AiController ~ agentList ~ error:", error);
                if (!super.isNull(error.status)) {
                    super.handleError(error, error, response);
                }
                else {
                    super.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
                }
            }
        };
        this.agentAnalytics = async (request, response) => {
            var _a;
            const globalReq = request;
            try {
                const result = await AiRepository_1.AiRepository.agentAnalytics(globalReq === null || globalReq === void 0 ? void 0 : globalReq.tenantDbName, (_a = globalReq === null || globalReq === void 0 ? void 0 : globalReq.user) === null || _a === void 0 ? void 0 : _a.companyUuid, globalReq === null || globalReq === void 0 ? void 0 : globalReq.body);
                return response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: {
                        message: "Agent analytics",
                        result,
                    },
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
        this.getAgentById = async (request, response) => {
            var _a;
            const globalReq = request;
            try {
                const tenantDbName = globalReq === null || globalReq === void 0 ? void 0 : globalReq.tenantDbName;
                const tenantCompanyUuid = (_a = globalReq === null || globalReq === void 0 ? void 0 : globalReq.user) === null || _a === void 0 ? void 0 : _a.companyUuid;
                const aiAgent = globalReq === null || globalReq === void 0 ? void 0 : globalReq.body;
                const result = await AiRepository_1.AiRepository.getAgentById(tenantDbName, tenantCompanyUuid, aiAgent);
                response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: "Agent Info", result },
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
        this.agentById = async (request, response) => {
            var _a;
            const globalReq = request;
            try {
                const tenantDbName = globalReq === null || globalReq === void 0 ? void 0 : globalReq.tenantDbName;
                const tenantCompanyUuid = (_a = globalReq === null || globalReq === void 0 ? void 0 : globalReq.user) === null || _a === void 0 ? void 0 : _a.companyUuid;
                const aiAgent = globalReq === null || globalReq === void 0 ? void 0 : globalReq.body;
                const result = await AiRepository_1.AiRepository.agentById(tenantDbName, tenantCompanyUuid, aiAgent);
                response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: "Agent Info", result },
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
        this.deleteAiAgent = async (request, response) => {
            const globalReq = request;
            try {
                const tenantDbName = globalReq.tenantDbName;
                const tenantCompanyUuid = globalReq.user.companyUuid;
                const deleteAgent = globalReq.body;
                const result = await AiRepository_1.AiRepository.deleteAiAgent(tenantDbName, tenantCompanyUuid, deleteAgent);
                response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: "Ai Agent deleted successfully.", result },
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
        this.createChatAgent = async (request, response) => {
            var _a;
            const globalReq = request;
            try {
                const tenantDbName = globalReq === null || globalReq === void 0 ? void 0 : globalReq.tenantDbName;
                const tenantCompanyUuid = (_a = globalReq === null || globalReq === void 0 ? void 0 : globalReq.user) === null || _a === void 0 ? void 0 : _a.companyUuid;
                const aiAgent = globalReq === null || globalReq === void 0 ? void 0 : globalReq.body;
                const result = await AiRepository_1.AiRepository.createChatAgent(tenantDbName, tenantCompanyUuid, aiAgent);
                return response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: "success", result },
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
        this.updateAiChatAgent = async (request, response) => {
            var _a;
            const globalReq = request;
            try {
                const tenantDbName = globalReq === null || globalReq === void 0 ? void 0 : globalReq.tenantDbName;
                const tenantCompanyUuid = (_a = globalReq === null || globalReq === void 0 ? void 0 : globalReq.user) === null || _a === void 0 ? void 0 : _a.companyUuid;
                const aiAgentRequest = globalReq === null || globalReq === void 0 ? void 0 : globalReq.body;
                let result = await AiRepository_1.AiRepository.updateAiChatAgent(tenantDbName, tenantCompanyUuid, aiAgentRequest);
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
        this.updateDIDToAiChatAgent = async (request, response) => {
            var _a;
            const globalReq = request;
            try {
                const tenantDbName = globalReq === null || globalReq === void 0 ? void 0 : globalReq.tenantDbName;
                const tenantCompanyUuid = (_a = globalReq === null || globalReq === void 0 ? void 0 : globalReq.user) === null || _a === void 0 ? void 0 : _a.companyUuid;
                const aiAgentRequest = globalReq === null || globalReq === void 0 ? void 0 : globalReq.body;
                let result = await AiRepository_1.AiRepository.updateDIDToAiChatAgent(tenantDbName, tenantCompanyUuid, aiAgentRequest);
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
        this.chatAgentList = async (request, response) => {
            var _a;
            const globalReq = request;
            try {
                const tenantDbName = globalReq === null || globalReq === void 0 ? void 0 : globalReq.tenantDbName;
                const tenantCompanyUuid = (_a = globalReq === null || globalReq === void 0 ? void 0 : globalReq.user) === null || _a === void 0 ? void 0 : _a.companyUuid;
                const aiAgent = globalReq === null || globalReq === void 0 ? void 0 : globalReq.body;
                const result = await AiRepository_1.AiRepository.chatAgentList(tenantDbName, tenantCompanyUuid, aiAgent);
                response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: "Agent List", result },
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
        this.chatAgentById = async (request, response) => {
            var _a;
            const globalReq = request;
            try {
                const tenantDbName = globalReq === null || globalReq === void 0 ? void 0 : globalReq.tenantDbName;
                const tenantCompanyUuid = (_a = globalReq === null || globalReq === void 0 ? void 0 : globalReq.user) === null || _a === void 0 ? void 0 : _a.companyUuid;
                const aiAgent = globalReq === null || globalReq === void 0 ? void 0 : globalReq.body;
                const result = await AiRepository_1.AiRepository.chatAgentById(tenantDbName, tenantCompanyUuid, aiAgent);
                response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: "Agent Info", result },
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
        this.deleteAiChatAgent = async (request, response) => {
            const globalReq = request;
            try {
                const tenantDbName = globalReq.tenantDbName;
                const tenantCompanyUuid = globalReq.user.companyUuid;
                const deleteAgent = globalReq.body;
                const result = await AiRepository_1.AiRepository.deleteAiChatAgent(tenantDbName, tenantCompanyUuid, deleteAgent);
                response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: "Ai Agent deleted successfully.", result },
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
        this.agentIntegrationList = async (request, response) => {
            const globalReq = request;
            try {
                const result = await AiRepository_1.AiRepository.agentIntegrationList(globalReq.tenantDbName, globalReq.user.companyUuid, globalReq.body);
                response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: "Integration list", result },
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
        this.agentIntegrationAdd = async (request, response) => {
            const globalReq = request;
            try {
                const result = await AiRepository_1.AiRepository.agentIntegrationAdd(globalReq.tenantDbName, globalReq.user.companyUuid, globalReq.body);
                response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: "Domain added successfully.", result },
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
        this.agentIntegrationDelete = async (request, response) => {
            const globalReq = request;
            try {
                const result = await AiRepository_1.AiRepository.agentIntegrationDelete(globalReq.tenantDbName, globalReq.user.companyUuid, globalReq.body);
                response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: "Domain deleted successfully.", result },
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
        this.getAiAgentData = async (request, response) => {
            try {
                const tenantDbName = request.headers["x-db-name"];
                const requestedData = request.body;
                const result = await AiRepository_1.AiRepository.getAiAgentData(tenantDbName, requestedData);
                return response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: { message: "Success", result },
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
        this.updateAiAgentStatus = async (request, response) => {
            var _a;
            const globalReq = request;
            try {
                await AiRepository_1.AiRepository.updateAiAgentStatus(globalReq === null || globalReq === void 0 ? void 0 : globalReq.tenantDbName, (_a = globalReq === null || globalReq === void 0 ? void 0 : globalReq.user) === null || _a === void 0 ? void 0 : _a.companyUuid, globalReq === null || globalReq === void 0 ? void 0 : globalReq.body);
                return response.status(200).send(new ResponseModel_1.ResponseModel({
                    success: true,
                    data: {
                        message: "Agent status updated successfully",
                    },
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
    }
}
exports.AiController = AiController;
//# sourceMappingURL=AiController.js.map