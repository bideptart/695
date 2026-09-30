import express, { Response } from "express";
import { BaseController } from "./BaseController";
export declare class IvrFilesController extends BaseController {
    createGreeting: (request: express.Request, response: Response) => Promise<any>;
    updateGreeting: (request: express.Request, response: Response) => Promise<any>;
    greetingList: (request: express.Request, response: Response) => Promise<void>;
    deleteGreeting: (request: express.Request, response: Response) => Promise<void>;
    greetingByFilename: (request: express.Request, response: Response) => Promise<void>;
    textToSpeech: (request: express.Request, res: Response) => Promise<void>;
}
