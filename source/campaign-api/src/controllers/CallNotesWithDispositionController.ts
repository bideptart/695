import { BaseController } from "@/base/BaseController";
import { ResponseModel } from "@/base/ResponseModel";
import { CallNotesWithDispositionRepository } from "@/repositories/CallNotesWithDispositionRepository";
import { IUser } from "@/RequestWithUser";
import { Request, Response } from "express";


export class CallNotesWithDispositionController extends BaseController {

    public callNoteList = async (request: Request, response: Response): Promise<Response> => {
        try {

            const result = await CallNotesWithDispositionRepository.callNoteList(request.body, request.user as IUser);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: "Notes retrieved successfully",
                        result
                    }
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    };

    public callNoteDispositionSave = async (request: Request, response: Response): Promise<Response> => {
        try {

            const result = await CallNotesWithDispositionRepository.callNoteDispositionSave(request.body, request.user as IUser);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: "Success",
                        result
                    }
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    };

};



