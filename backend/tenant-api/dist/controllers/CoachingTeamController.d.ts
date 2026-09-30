import { Request, Response } from "express";
import { BaseController } from "./BaseController";
/**
 * Coaching teams: coaches and the trainees they look after, and whether the
 * trainees' calls are recorded for review. See CoachingTeamModel for why this
 * is its own kind of team.
 */
export declare class CoachingTeamController extends BaseController {
    private fail;
    list: (request: Request, response: Response) => Promise<any>;
    get: (request: Request, response: Response) => Promise<any>;
    /** The teams the signed-in person coaches, and the ones they are trained in. */
    mine: (request: Request, response: Response) => Promise<any>;
    save: (request: Request, response: Response) => Promise<any>;
    remove: (request: Request, response: Response) => Promise<any>;
}
