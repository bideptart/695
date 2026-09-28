import { BaseController } from "@/base/BaseController";
import { ResponseModel } from "@/base/ResponseModel";
import { LeadRepository } from "@/repositories/LeadRepository";
import { Request, Response } from "express";


export class LeadController extends BaseController {

    public serverVersion = async (request: Request, response: Response): Promise<Response | void> => {

        return response.status(200).send(`App version: ${process.version}`);

    };

    public leadList = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const result = await LeadRepository.leadList(request.body, request.user);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: 'Lead List',
                        result, // contains rows, total, page, limit, totalPages
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }

    public updateLead = async (request: Request, response: Response): Promise<Response> => {
        try {
            const requestData = request.body;
            const result = await LeadRepository.updateLead(requestData, request?.user);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: 'Lead updated successfully',
                        result, // contains rows, total, page, limit, totalPages
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    };

    public deleteLead = async (request: Request, response: Response): Promise<Response> => {
        try {
            const requestData = request.body;
            const result = await LeadRepository.deleteLead(requestData, request?.user);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: 'Lead deleted successfully',
                        result, // contains rows, total, page, limit, totalPages
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    };

    public addLeadCsvXlsx = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const requestData: any = {
                file: (request as any)?.file || request?.body?.file,
                body: request?.body?.body || request?.body,
            };
            const result = await LeadRepository.addLeadCsvXlsx(requestData, request.user);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: 'Lead file is under process. You will be notified once processing is complete.',
                        result, // contains rows, total, page, limit, totalPages
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }

    public leadGroupUpsert = async (request: Request, response: Response): Promise<Response> => {
        try {
            const requestData = request.body;
            const result = await LeadRepository.leadGroupUpsert(requestData, request?.user);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: 'Group saved successfully',
                        result,
                    }
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    };

    public leadGroupList = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const result = await LeadRepository.leadGroupList(request.body, request.user);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: 'group List retrieved successfully.',
                        result, // contains rows, total, page, limit, totalPages
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }

    public leadGroupGlobalSearch = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const result = await LeadRepository.leadGroupGlobalSearch(request.body, request.user);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: result,
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }

    public leadGroupById = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const result = await LeadRepository.leadGroupById(request.body, request.user);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: 'Group details retrieved successfully.',
                        result, // contains rows, total, page, limit, totalPages
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }

    public deleteGroup = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const result = await LeadRepository.deleteGroup(request.body, request.user);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: 'Lead group deleted successfully.',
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
