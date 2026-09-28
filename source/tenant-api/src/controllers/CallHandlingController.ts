import express, { Response } from "express";
import { BaseController } from "@/controllers/BaseController";
import { ApiErrors } from "@/constants/ApiErrors";
import { GlobalRequest } from "@/globalRequest";
import { ResponseModel } from "./ResponseModel";
import { ICallHandling, ICallHandlingBody } from "@/interfaces/requests/ICallHandlingInterface";
import { CallHandlingRepository } from "@/repositories/CallHandlingRepository";

export class CallHandlingController extends BaseController {
    public list = async (request: express.Request, response: Response): Promise<any> => {
        try {
            const globalReq = request as GlobalRequest;
            const tenantDbName = globalReq.tenantDbName;
            const user = globalReq.user;
            const callListRequest: ICallHandling = request.body;

            const result = await CallHandlingRepository.list(
                tenantDbName,
                callListRequest,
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
            const contactRequest: ICallHandlingBody = request.body;
            const result = await CallHandlingRepository.upsert(tenantDbName, contactRequest, user,);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: { message: `Template ${(contactRequest?.uuid) ? 'updated' : 'created'} successfully`, result },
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
            const result = await CallHandlingRepository.remove(tenantDbName, uuid);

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
            const result = await CallHandlingRepository.info(tenantDbName, request?.params?.uuid as string);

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
