import express, { Response } from "express";
import { BaseController } from "@/controllers/BaseController";
import { ApiErrors } from "@/constants/ApiErrors";
import { GlobalRequest } from "@/globalRequest";
import { ResponseModel } from "./ResponseModel";
import { IUserTemplate, IUserTemplateBody } from "@/interfaces/requests/IUserTemplateInterface";
import { UserTemplateRepository } from "@/repositories/UserTemplateRepository";

export class UserTemplateController extends BaseController {
    public list = async (request: express.Request, response: Response): Promise<any> => {
        try {
            const globalReq = request as GlobalRequest;
            const tenantDbName = globalReq.tenantDbName;
            const user = globalReq.user;
            const inputRequest: IUserTemplate = request.body;

            const result = await UserTemplateRepository.list(
                tenantDbName,
                inputRequest,
                user,
            );

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: { message: 'Success', result },
                }),
            );

        } catch (error) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public upsert = async (request: express.Request, response: Response): Promise<any> => {
        try {
            const globalReq = request as GlobalRequest;
            const tenantDbName = globalReq.tenantDbName;
            const user = globalReq.user;
            const inputRequest: IUserTemplateBody = request.body;
            const result = await UserTemplateRepository.upsert(tenantDbName, inputRequest, user,);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: { message: `Template ${(inputRequest?.uuid) ? 'updated' : 'created'} successfully`, result },
                }),
            );
        } catch (error) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public remove = async (request: express.Request, response: Response): Promise<any> => {
        try {
            const globalReq = request as GlobalRequest;
            const tenantDbName = globalReq.tenantDbName;
            const uuid = request?.params?.uuid as string;
            const result = await UserTemplateRepository.remove(tenantDbName, uuid);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: { message: 'Success', result },
                }),
            );
        } catch (error) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public info = async (request: express.Request, response: Response): Promise<any> => {
        try {
            const globalReq = request as GlobalRequest;
            const tenantDbName = globalReq.tenantDbName;
            const result = await UserTemplateRepository.info(tenantDbName, request?.params?.uuid as string);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: { message: 'Success', result },
                }),
            );
        } catch (error) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };


}
