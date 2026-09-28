import express, { Response } from "express";
import { BaseController } from "@/controllers/BaseController";
import { ApiErrors } from "@/constants/ApiErrors";
import { GlobalRequest, User } from "@/globalRequest";
import { ResponseModel } from "./ResponseModel";
import { UserRepository } from "@/repositories/UserRepository";


export class UserController extends BaseController {
    public userInvolvement = async (request: express.Request, response: Response): Promise<any> => {
        try {
            const globalReq = request as GlobalRequest;
            const tenantDbName = globalReq.tenantDbName;
            const user = globalReq.user;
            const body: any = request.body;

            const result = await UserRepository.userInvolvement(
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

    public tenantCompanyList = async (request: express.Request, response: Response): Promise<any> => {
        try {
            const globalReq = request.body

            const result = await UserRepository.tenantCompanyList(globalReq?.tenantDbName);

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
