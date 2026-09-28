import express, { Response } from "express";
import { BaseController } from "@/controllers/BaseController";
import { ApiErrors } from "@/constants/ApiErrors";
import { GlobalRequest, User } from "@/globalRequest";
import { ResponseModel } from "./ResponseModel";
import { DepartmentRepository } from "@/repositories/DepartmentRepository";
import { ForwardingActionRepository } from "@/repositories/ForwardingActionRepository";

interface IDepartment {
    page: number;
    limit: number;
    sort: {
        key?: string;
        desc?: "ASC" | "DESC";
    };
    filter: any[];
    filter_date: {
        from?: Date;
        to?: Date;
    };
}

interface IDepartmentBody {
    uuid?: string;
    name: string;
    members: string;
    manager: string;
    description: string;
    max_wait_time: number;
    ring_time: number;
    failure_action: string;
    caller_id: string;
}

export class ForwardingActionController extends BaseController {
    public forwardingActionList = async (request: express.Request, response: Response): Promise<any> => {
        try {
            const globalReq = request as GlobalRequest;
            const tenantDbName = globalReq.tenantDbName;
            const user = globalReq.user;
            const body: IDepartment = request.body;

            const result = await ForwardingActionRepository.forwardingActionList(
                tenantDbName,
                body,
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

    // public upsert = async (request: express.Request, response: Response): Promise<any> => {
    //     try {
    //         const globalReq = request as GlobalRequest;
    //         const tenantDbName: string = globalReq.tenantDbName;
    //         const user: User = globalReq.user;
    //         const body: IDepartmentBody = request.body;
    //         const result = await DepartmentRepository.upsert(tenantDbName, body, user);

    //         return response.status(200).send(
    //             new ResponseModel({
    //                 success: true,
    //                 data: { message: 'Success', result },
    //             }),
    //         );
    //     } catch (error) {
    //         if (!super.isNull(error.status)) {
    //             super.handleError(error, error, response);
    //         } else {
    //             super.handleError(ApiErrors.ServerError, error, response);
    //         }
    //     }
    // };

    // public remove = async (request: express.Request, response: Response): Promise<any> => {
    //     try {
    //         const globalReq = request as GlobalRequest;
    //         const tenantDbName = globalReq.tenantDbName;
    //         const uuid = request?.params?.uuid;
    //         const result = await DepartmentRepository.remove(tenantDbName, uuid);

    //         return response.status(200).send(
    //             new ResponseModel({
    //                 success: true,
    //                 data: { message: 'Success', result },
    //             }),
    //         );
    //     } catch (error) {
    //         if (!super.isNull(error.status)) {
    //             super.handleError(error, error, response);
    //         } else {
    //             super.handleError(ApiErrors.ServerError, error, response);
    //         }
    //     }
    // };

    // public info = async (request: express.Request, response: Response): Promise<any> => {
    //     try {
    //         const globalReq = request as GlobalRequest;
    //         const tenantDbName = globalReq.tenantDbName;
    //         const result = await DepartmentRepository.info(tenantDbName, request?.params?.uuid);

    //         return response.status(200).send(
    //             new ResponseModel({
    //                 success: true,
    //                 data: { message: 'Success', result },
    //             }),
    //         );
    //     } catch (error) {
    //         if (!super.isNull(error.status)) {
    //             super.handleError(error, error, response);
    //         } else {
    //             super.handleError(ApiErrors.ServerError, error, response);
    //         }
    //     }
    // };


}
