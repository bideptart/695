import { BaseController } from "@/base/BaseController";
import { ResponseModel } from "@/base/ResponseModel";
import { ApiErrors } from "@/constants/ApiErrors";
import { QueueRepository } from "@/repositories/QueueRepository";
import { Request, Response } from "express";

export class QueueController extends BaseController {
    public upsert = async (request: Request, response: Response): Promise<Response> => {
        try {
            const result = await QueueRepository.upsert(request?.body, request?.user);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: result
                    }
                })
            );
        } catch (error: any) {
            if (super.isNull(error.status)) {
                return super.handleError(ApiErrors.ServerError, error, response);
            } else {
                return super.handleError(error, error, response);
            }
        }
    };

    public templateUpsert = async (request: Request, response: Response): Promise<Response> => {
        try {
            const result = await QueueRepository.templateUpsert(request?.body, request?.user);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: result
                    }
                })
            );
        } catch (error: any) {
            if (super.isNull(error.status)) {
                return super.handleError(ApiErrors.ServerError, error, response);
            } else {
                return super.handleError(error, error, response);
            }
        }
    };

    public list = async (request: Request, response: Response): Promise<Response> => {
        try {
            const result = await QueueRepository.list(request?.body, request?.user);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: "Success",
                        result
                    }
                })
            );
        } catch (error: any) {
            if (super.isNull(error.status)) {
                return super.handleError(ApiErrors.ServerError, error, response);
            } else {
                return super.handleError(error, error, response);
            }
        }
    };

    public templateList = async (request: Request, response: Response): Promise<Response> => {
        try {
            const result = await QueueRepository.templateList(request?.body, request?.user);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: "Success",
                        result
                    }
                })
            );
        } catch (error: any) {
            if (super.isNull(error.status)) {
                return super.handleError(ApiErrors.ServerError, error, response);
            } else {
                return super.handleError(error, error, response);
            }
        }
    };

    public delete = async (request: Request, response: Response): Promise<Response> => {
        try {
            const result = await QueueRepository.delete(request?.body, request?.user);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: result
                })
            );
        } catch (error: any) {
            if (super.isNull(error.status)) {
                return super.handleError(ApiErrors.ServerError, error, response);
            } else {
                return super.handleError(error, error, response);
            }
        }
    };

    public templateDelete = async (request: Request, response: Response): Promise<Response> => {
        try {
            const result = await QueueRepository.templateDelete(request?.body, request?.user);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: result
                })
            );
        } catch (error: any) {
            if (super.isNull(error.status)) {
                return super.handleError(ApiErrors.ServerError, error, response);
            } else {
                return super.handleError(error, error, response);
            }
        }
    };

    public templateInfo = async (request: Request, response: Response): Promise<Response> => {
        try {
            const result = await QueueRepository.templateInfo(request?.body, request?.user);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: "Success",
                        result
                    }
                })
            );
        } catch (error: any) {
            if (super.isNull(error.status)) {
                return super.handleError(ApiErrors.ServerError, error, response);
            } else {
                return super.handleError(error, error, response);
            }
        }
    };

    public info = async (request: Request, response: Response): Promise<Response> => {
        try {
            const result = await QueueRepository.info(request?.body, request?.user);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: "Success",
                        result
                    }
                })
            );
        } catch (error: any) {
            if (super.isNull(error.status)) {
                return super.handleError(ApiErrors.ServerError, error, response);
            } else {
                return super.handleError(error, error, response);
            }
        }
    };

    public publicInfo = async (request: Request, response: Response): Promise<Response> => {
        try {
            const result = await QueueRepository.publicInfo(request?.body);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: "Success",
                        result
                    }
                })
            );
        } catch (error: any) {
            if (super.isNull(error.status)) {
                return super.handleError(ApiErrors.ServerError, error, response);
            } else {
                return super.handleError(error, error, response);
            }
        }
    };

    public setAgentQueueStatus = async (request: Request, response: Response): Promise<Response> => {
        try {
            const result = await QueueRepository.setAgentQueueStatus(request?.body, request?.user);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: "Success",
                        result
                    }
                })
            );
        } catch (error: any) {
            if (super.isNull(error.status)) {
                return super.handleError(ApiErrors.ServerError, error, response);
            } else {
                return super.handleError(error, error, response);
            }
        }
    };

    /** default-api calls this when a person is suspended, reactivated, removed, restored or purged. */
    public memberState = async (request: Request, response: Response): Promise<Response> => {
        try {
            const result = await QueueRepository.setMemberState(request?.body, request?.user);
            return response.status(200).send(new ResponseModel({ success: true, data: result }));
        } catch (error: any) {
            if (super.isNull(error.status)) {
                return super.handleError(ApiErrors.ServerError, error, response);
            } else {
                return super.handleError(error, error, response);
            }
        }
    };

    public queueAgentStatus = async (request: Request, response: Response): Promise<Response | void | Object> => {
        try {
            return await QueueRepository.queueAgentStatus(request.body);
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(
                error as { status?: number },
                errObject,
                response,
            );
        }
    };

    public getQueueInvolvement = async (request: Request, response: Response): Promise<Response> => {
        try {
            const result = await QueueRepository.getQueueInvolvement(request?.body, request?.user);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: "Success",
                        result
                    }
                })
            );
        } catch (error: any) {
            if (super.isNull(error.status)) {
                return super.handleError(ApiErrors.ServerError, error, response);
            } else {
                return super.handleError(error, error, response);
            }
        }
    };

    public getRoleBasedQueue = async (request: Request, response: Response): Promise<Response> => {
        try {
            const result = await QueueRepository.getRoleBasedQueue(request?.body, request?.user);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: "Success",
                        result
                    }
                })
            );
        } catch (error: any) {
            if (super.isNull(error.status)) {
                return super.handleError(ApiErrors.ServerError, error, response);
            } else {
                return super.handleError(error, error, response);
            }
        }
    };
}
