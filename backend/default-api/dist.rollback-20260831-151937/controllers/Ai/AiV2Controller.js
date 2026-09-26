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
const AiV2ApiService_1 = require("../../services/AiV2ApiService");
class AiV2Controller {
    constructor() {
        this.createAgent = this.forward("chat-agent/create");
        this.createDraftAgent = this.forward("chat-agent/draft/create");
        this.listAgents = this.forward("chat-agent/list");
        this.getAgent = this.forward("chat-agent/get");
        this.updateAgent = this.forward("chat-agent/update");
        this.deleteAgent = this.forward("chat-agent/delete");
        this.deleteDraftAgent = this.forward("chat-agent/draft/delete");
        this.duplicateAgent = this.forward("chat-agent/duplicate");
        this.updateStatus = this.forward("chat-agent/status");
        this.siteCrawl = this.forward("chat-agent/site-crawl");
        this.startSiteCrawlJob = this.forward("chat-agent/site-crawl/start");
        this.getSiteCrawlJob = this.forward("chat-agent/site-crawl/job");
        this.listKnowledge = this.forward("chat-agent/knowledge/list");
        this.addKnowledge = this.forward("chat-agent/knowledge/add");
        this.updateKnowledge = this.forward("chat-agent/knowledge/update");
        this.deleteKnowledge = this.forward("chat-agent/knowledge/delete");
        this.duplicateKnowledge = this.forward("chat-agent/knowledge/duplicate");
        this.generateKnowledge = this.forward("chat-agent/knowledge/generate");
        this.addDomain = this.forward("chat-agent/domain/add");
        this.listDomains = this.forward("chat-agent/domain/list");
        this.deleteDomain = this.forward("chat-agent/domain/delete");
        this.playgroundMessage = this.forward("chat-agent/playground/message");
        this.listSessions = this.forward("chat-agent/sessions/list");
        this.getSession = this.forward("chat-agent/sessions/get");
        this.createSession = this.forward("chat-agent/sessions/create");
        this.analytics = this.forward("chat-agent/analytics");
        this.listUnanswered = this.forward("chat-agent/unanswered/list");
        this.createUnanswered = this.forward("chat-agent/unanswered/create");
        this.answerUnanswered = this.forward("chat-agent/unanswered/save-faq");
        this.settingsGet = this.forward("settings/get");
        this.settingsUpdate = this.forward("settings/update");
    }
    forward(endpoint) {
        return (req, res) => __awaiter(this, void 0, void 0, function* () {
            const response = yield AiV2ApiService_1.AiV2ApiService.callAiApi(endpoint, "POST", req.body || {}, req.auth);
            return res.status(response.status).json(response.data);
        });
    }
}
exports.default = AiV2Controller;
