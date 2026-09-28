import { IRequest } from "@/interfaces/IRequest";
import { AiV2ApiService } from "@/services/AiV2ApiService";
import { Response } from "express";

export default class AiV2Controller {
    private forward(endpoint: string) {
        return async (req: IRequest, res: Response) => {
            const response = await AiV2ApiService.callAiApi(
                endpoint,
                "POST",
                req.body || {},
                req.auth,
            );

            return res.status(response.status).json(response.data);
        };
    }

    createAgent = this.forward("chat-agent/create");
    createDraftAgent = this.forward("chat-agent/draft/create");
    listAgents = this.forward("chat-agent/list");
    getAgent = this.forward("chat-agent/get");
    updateAgent = this.forward("chat-agent/update");
    deleteAgent = this.forward("chat-agent/delete");
    deleteDraftAgent = this.forward("chat-agent/draft/delete");
    duplicateAgent = this.forward("chat-agent/duplicate");
    updateStatus = this.forward("chat-agent/status");
    siteCrawl = this.forward("chat-agent/site-crawl");
    startSiteCrawlJob = this.forward("chat-agent/site-crawl/start");
    getSiteCrawlJob = this.forward("chat-agent/site-crawl/job");

    listKnowledge = this.forward("chat-agent/knowledge/list");
    addKnowledge = this.forward("chat-agent/knowledge/add");
    updateKnowledge = this.forward("chat-agent/knowledge/update");
    deleteKnowledge = this.forward("chat-agent/knowledge/delete");
    duplicateKnowledge = this.forward("chat-agent/knowledge/duplicate");
    generateKnowledge = this.forward("chat-agent/knowledge/generate");

    addDomain = this.forward("chat-agent/domain/add");
    listDomains = this.forward("chat-agent/domain/list");
    deleteDomain = this.forward("chat-agent/domain/delete");

    playgroundMessage = this.forward("chat-agent/playground/message");

    listSessions = this.forward("chat-agent/sessions/list");
    getSession = this.forward("chat-agent/sessions/get");
    createSession = this.forward("chat-agent/sessions/create");

    analytics = this.forward("chat-agent/analytics");

    listUnanswered = this.forward("chat-agent/unanswered/list");
    createUnanswered = this.forward("chat-agent/unanswered/create");
    answerUnanswered = this.forward("chat-agent/unanswered/save-faq");

    settingsGet = this.forward("settings/get");
    settingsUpdate = this.forward("settings/update");
}
