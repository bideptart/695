import { IAuth, IRequest } from "@/interfaces/IRequest";
import { SecurityAlertApiService } from "@/services/SecurityAlertApiService";
import { Response } from "express";
import BaseController from "../BaseController";

export default class AlertController extends BaseController {
    private getUuid(request: IRequest): string {
        return String(request.params.uuid);
    }

    public rules = async (_request: IRequest, response: Response) => {
        const result = await SecurityAlertApiService.getAlertRules();
        return this.sendSuccess(response, "Success", result);
    };

    public recipients = async (_request: IRequest, response: Response) => {
        const result = await SecurityAlertApiService.getAlertRecipients();
        return this.sendSuccess(response, "Success", result);
    };

    public saveRules = async (request: IRequest, response: Response) => {
        const admin = request.auth as IAuth;
        const result = await SecurityAlertApiService.saveAlertRules({
            ...request.body,
            actor_uuid: admin.uuid,
        });

        return this.sendSuccess(response, "Alert rules updated successfully", result);
    };

    public saveRecipients = async (request: IRequest, response: Response) => {
        const admin = request.auth as IAuth;
        const result = await SecurityAlertApiService.saveAlertRecipients({
            ...request.body,
            actor_uuid: admin.uuid,
        });

        return this.sendSuccess(response, "Alert recipients updated successfully", result);
    };

    public list = async (request: IRequest, response: Response) => {
        const result = await SecurityAlertApiService.listAlerts(request.body);
        return this.sendSuccess(response, "Success", result);
    };

    public detail = async (request: IRequest, response: Response) => {
        const result = await SecurityAlertApiService.getAlertDetail(
            this.getUuid(request),
        );
        return this.sendSuccess(response, "Success", result);
    };

    public acknowledge = async (request: IRequest, response: Response) => {
        const admin = request.auth as IAuth;
        const result = await SecurityAlertApiService.acknowledgeAlert(
            this.getUuid(request),
            admin.uuid,
        );
        return this.sendSuccess(response, "Alert acknowledged", result);
    };

    public resolve = async (request: IRequest, response: Response) => {
        const admin = request.auth as IAuth;
        const result = await SecurityAlertApiService.resolveAlert(
            this.getUuid(request),
            admin.uuid,
        );
        return this.sendSuccess(response, "Alert resolved", result);
    };

    public releaseBlock = async (request: IRequest, response: Response) => {
        const admin = request.auth as IAuth;
        const result = await SecurityAlertApiService.releaseAlertBlock(
            this.getUuid(request),
            admin.uuid,
        );
        return this.sendSuccess(response, "Alert block released", result);
    };
}
