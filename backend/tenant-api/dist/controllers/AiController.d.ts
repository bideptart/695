import express, { Response } from "express";
import { BaseController } from "./BaseController";
export declare class AiController extends BaseController {
    createKnowledgeBase: (request: express.Request, response: Response) => Promise<any>;
    updateKnowledgeBase: (request: express.Request, response: Response) => Promise<any>;
    knowledgeBaseList: (request: express.Request, response: Response) => Promise<any>;
    knowledgeChunks: (request: express.Request, response: Response) => Promise<any>;
    deleteKnowledgeBase: (request: express.Request, response: Response) => Promise<any>;
    createAgent: (request: express.Request, response: Response) => Promise<any>;
    updateAiAgent: (request: express.Request, response: Response) => Promise<any>;
    updateDIDToAiAgent: (request: express.Request, response: Response) => Promise<any>;
    removeDIDToAiAgent: (request: express.Request, response: Response) => Promise<any>;
    agentList: (request: express.Request, response: Response) => Promise<void>;
    agentAnalytics: (request: express.Request, response: Response) => Promise<any>;
    getAgentById: (request: express.Request, response: Response) => Promise<void>;
    agentById: (request: express.Request, response: Response) => Promise<void>;
    deleteAiAgent: (request: express.Request, response: Response) => Promise<void>;
    createChatAgent: (request: express.Request, response: Response) => Promise<any>;
    updateAiChatAgent: (request: express.Request, response: Response) => Promise<any>;
    updateDIDToAiChatAgent: (request: express.Request, response: Response) => Promise<any>;
    chatAgentList: (request: express.Request, response: Response) => Promise<void>;
    chatAgentById: (request: express.Request, response: Response) => Promise<void>;
    deleteAiChatAgent: (request: express.Request, response: Response) => Promise<void>;
    agentIntegrationList: (request: express.Request, response: Response) => Promise<void>;
    agentIntegrationAdd: (request: express.Request, response: Response) => Promise<void>;
    agentIntegrationDelete: (request: express.Request, response: Response) => Promise<void>;
    getAiAgentData: (request: express.Request, response: Response) => Promise<express.Response<any, Record<string, any>>>;
    updateAiAgentStatus: (request: express.Request, response: Response) => Promise<any>;
}
