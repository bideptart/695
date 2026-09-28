import { Request, Response } from "express";
import { BaseController } from "@/controllers/BaseController";
import { ApiErrors } from "@/constants/ApiErrors";
import { GlobalRequest } from "@/globalRequest";
import { ResponseModel } from "./ResponseModel";
import { CoachingTeamRepository } from "@/repositories/CoachingTeamRepository";

/**
 * Coaching teams: coaches and the trainees they look after, and whether the
 * trainees' calls are recorded for review. See CoachingTeamModel for why this
 * is its own kind of team.
 */
export class CoachingTeamController extends BaseController {
    private fail(error: any, response: Response) {
        if (!super.isNull(error?.status)) return super.handleError(error, error, response);
        if (error instanceof Error && !/^(Sequelize|Connection)/.test(error.name)) {
            return super.handleError(ApiErrors.Unexpected, error, response);
        }
        return super.handleError(ApiErrors.ServerError, error, response);
    }

    public list = async (request: Request, response: Response): Promise<any> => {
        try {
            const globalReq = request as GlobalRequest;
            const body = request.body || {};
            const result = await CoachingTeamRepository.list(
                globalReq.tenantDbName, String(body.search || ""), Number(body.page) || 1, Number(body.limit) || 100,
            );
            return response.status(200).send(new ResponseModel({ success: true, data: { message: "Success.", result } }));
        } catch (error) { return this.fail(error, response); }
    };

    public get = async (request: Request, response: Response): Promise<any> => {
        try {
            const globalReq = request as GlobalRequest;
            const uuid = String(request.params?.uuid || "").trim();
            if (!uuid) return super.handleError(ApiErrors.Unexpected, new Error("uuid is required"), response);
            const result = await CoachingTeamRepository.get(globalReq.tenantDbName, uuid);
            if (!result) return super.handleError(ApiErrors.NotFound, new Error("Coaching team not found"), response);
            return response.status(200).send(new ResponseModel({ success: true, data: { message: "Success.", result } }));
        } catch (error) { return this.fail(error, response); }
    };

    /** The teams the signed-in person coaches, and the ones they are trained in. */
    public mine = async (request: Request, response: Response): Promise<any> => {
        try {
            const globalReq = request as GlobalRequest;
            const result = await CoachingTeamRepository.mine(globalReq.tenantDbName, String(globalReq.user?.userUuid || ""));
            return response.status(200).send(new ResponseModel({ success: true, data: { message: "Success.", result } }));
        } catch (error) { return this.fail(error, response); }
    };

    public save = async (request: Request, response: Response): Promise<any> => {
        try {
            const globalReq = request as GlobalRequest;
            const body = request.body || {};
            const result = await CoachingTeamRepository.save(globalReq.tenantDbName, String(globalReq.user?.userUuid || ""), {
                uuid: body.uuid,
                name: body.name,
                description: body.description,
                coaches: body.coaches,
                trainees: body.trainees,
                record_calls: body.record_calls,
                record_screen: body.record_screen === true,
            });
            return response.status(200).send(new ResponseModel({ success: true, data: { message: "Saved.", result } }));
        } catch (error) { return this.fail(error, response); }
    };

    public remove = async (request: Request, response: Response): Promise<any> => {
        try {
            const globalReq = request as GlobalRequest;
            const uuid = String(request.params?.uuid || "").trim();
            if (!uuid) return super.handleError(ApiErrors.Unexpected, new Error("uuid is required"), response);
            const removed = await CoachingTeamRepository.remove(globalReq.tenantDbName, uuid);
            if (!removed) return super.handleError(ApiErrors.NotFound, new Error("Coaching team not found"), response);
            return response.status(200).send(new ResponseModel({ success: true, data: { message: "Deleted.", result: { uuid } } }));
        } catch (error) { return this.fail(error, response); }
    };
}
