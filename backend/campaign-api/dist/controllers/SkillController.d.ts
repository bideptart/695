import { BaseController } from "@/base/BaseController";
import { Request, Response } from "express";
export declare class SkillController extends BaseController {
    upsert: (request: Request, response: Response) => Promise<Response>;
    delete: (request: Request, response: Response) => Promise<Response>;
    list: (request: Request, response: Response) => Promise<Response>;
    userGet: (request: Request, response: Response) => Promise<Response>;
    usersGet: (request: Request, response: Response) => Promise<Response>;
    categoriesList: (request: Request, response: Response) => Promise<Response>;
    categoryUpsert: (request: Request, response: Response) => Promise<Response>;
    categoryDelete: (request: Request, response: Response) => Promise<Response>;
    peopleGet: (request: Request, response: Response) => Promise<Response>;
    peopleSet: (request: Request, response: Response) => Promise<Response>;
    userSet: (request: Request, response: Response) => Promise<Response>;
}
