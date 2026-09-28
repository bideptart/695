import { BaseController } from "@/base/BaseController";
import { ResponseModel } from "@/base/ResponseModel";
import { DncRepository } from "@/repositories/DncRepository";
import { Request, Response } from "express";


export class DncController extends BaseController {

    public verifyDnc = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const result = await DncRepository.verifyDnc(request.body);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: result.exists ? 'Dnc record found' : 'Dnc record not found',
                        result,
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }

    public syncFtcDnc = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const result = await DncRepository.syncFtcDnc(request.body);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: 'FTC DNC sync completed successfully',
                        result,
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }

    public addNumberToDnc = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const result = await DncRepository.addNumberToDnc(request.body, request.user);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: 'Dnc number added successfully',
                        result, // contains rows, total, page, limit, totalPages
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }

    public dncList = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const result = await DncRepository.dncList(request.body, request.user);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: 'Dnc List',
                        result, // contains rows, total, page, limit, totalPages
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }

    public removeDnc = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const result = await DncRepository.removeDnc(request.body, request.user);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: 'Dnc removed successfully',
                        result, // contains rows, total, page, limit, totalPages
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }

    public addDncCsvXlsx = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const requestData: any = {
                file: (request as any)?.file || request?.body?.file,
                body: request?.body?.body || request?.body,
            };
            const result = await DncRepository.addDncCsvXlsx(requestData, request.user);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: 'DNC file is under process. You will be notified once processing is complete.',
                        result, // contains rows, total, page, limit, totalPages
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }

}
