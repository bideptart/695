import express, { Response } from "express";
import { BaseController } from "@/controllers/BaseController";
import { IvrRepository } from "@/repositories/IvrRepository";
import { ApiErrors } from "@/constants/ApiErrors";
import { IvrDeleteRequest, IvrListRequest, IvrRequest } from "@/interfaces/requests/IvrRequest";
import { GlobalRequest } from "@/globalRequest";
import { ResponseModel } from "./ResponseModel";

export class IvrController extends BaseController {
    public upsertIvr = async (request: express.Request, response: Response): Promise<any> => {
        const globalReq = request as GlobalRequest;
        try {
            const tenantDbName = globalReq.tenantDbName;
            const tenantUserUuid = globalReq.user.userUuid;
            const ivr: IvrRequest = globalReq.body;
            const result = await IvrRepository.upsertIvr(
                tenantDbName,
                tenantUserUuid,
                ivr,
            );
            response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: { message: "IVR saved successfully.", result },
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

    public ivrList = async (request: express.Request, response: Response): Promise<any> => {
        const globalReq = request as GlobalRequest;
        try {
            const tenantDbName = globalReq.tenantDbName;
            const listIvr: IvrListRequest = globalReq.body;
            const result = await IvrRepository.ivrList(tenantDbName, listIvr);
            response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: { message: "Ivr List.", result },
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

    public ivrDelete = async (request: express.Request, response: Response): Promise<any> => {
        const globalReq = request as GlobalRequest;
        try {
            const tenantDbName = globalReq.tenantDbName;
            const deleteIvr: IvrDeleteRequest = globalReq.body;
            const result = await IvrRepository.ivrDelete(tenantDbName, deleteIvr);
            response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: { message: "IVR deleted successfully.", result },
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

    public ivrInfo = async (request: express.Request, response: Response): Promise<any> => {
        const globalReq = request as GlobalRequest;
        try {
            const tenantDbName = globalReq.tenantDbName;
            const deleteIvr: IvrDeleteRequest = globalReq.body;
            const result = await IvrRepository.ivrInfo(tenantDbName, request?.params?.uuid as string);
            response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: { message: "IVR info retrieved successfully.", result },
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

    public setDeleteMemberStatusIvr = async (request: express.Request, response: Response): Promise<any> => {
        try {
            const globalReq = request as GlobalRequest;
            const tenantDbName = globalReq.tenantDbName;
            const requestedData: any = globalReq.body;
            const result = await IvrRepository.setDeleteMemberStatusIvr(tenantDbName, requestedData);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: { message: "Success", result },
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
