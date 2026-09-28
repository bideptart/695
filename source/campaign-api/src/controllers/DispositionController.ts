import { BaseController } from "@/base/BaseController";
import { ResponseModel } from "@/base/ResponseModel";
import { DispositionRepository } from "@/repositories/DispositionRepository";
import { Request, Response } from "express";


export class DispositionController extends BaseController {

    public serverVersion = async (request: Request, response: Response): Promise<Response | void> => {

        return response.status(200).send(`App version: ${process.version}`);

    };

    public upsert = async (request: Request, response: Response): Promise<Response> => {
        try {
            const requestData = request.body;
            const result = await DispositionRepository.upsert(requestData, request?.user);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: result
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    };

     public delete = async (request: Request, response: Response): Promise<Response> => {
        try {
            const requestData = request.body;
            const result = await DispositionRepository.delete(requestData, request?.user);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: result
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    };

    public list = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const result = await DispositionRepository.list(request.body, request.user);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: 'Disposition List',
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