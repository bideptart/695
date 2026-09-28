import { Request, Response } from "express";
import { BaseController } from "@/base/BaseController";
import { ResponseModel } from "@/base/ResponseModel";
import { ApiErrors } from "@/constants/ApiErrors";
import { ContactRepository } from "@/repositories/ContactRepository";
import { BlockedNumberRepository } from "@/repositories/BlockedNumberRepository";
import { IAddAIContactRequest, IAddContactRequest, ICallNotesRequest, IContactActivityListRequest, IContactActivityNoteSaveRequest, IContactListRequest, IDeleteContactRequest, IPhoneInfoRequest } from "@/interfaces/IContactRequest";
import { RequestWithUser } from "@/RequestWithUser";

export class ContactController extends BaseController {
    public serverVersion = async (request: Request, response: Response): Promise<any> => {
        try {
            return response.status(200).send(`App version: ${process.version}`);
        } catch (error: any) {
            if (!super.isNull(error.HttpStatusCode)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.Unexpected, error, response);
            }
        }
    };

    public list = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const req = request as RequestWithUser;
            const result = await ContactRepository.list(request.body, req.user);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: 'Contact List',
                        result, // contains rows, total, page, limit, totalPages
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }

    public bulkUpsert = async (request: Request, response: Response): Promise<Response> => {
        try {
            const requestData = request.body;
            const req = request as RequestWithUser;
            const result = await ContactRepository.bulkUpsert(requestData, req?.user);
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

    public addPhone = async (request: Request, response: Response): Promise<Response> => {
        try {
            const req = request as RequestWithUser;
            const result = await ContactRepository.addPhone(request.body, req?.user);
            return response.status(200).send(new ResponseModel({ success: true, data: result }));
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    };

    public removePhone = async (request: Request, response: Response): Promise<Response> => {
        try {
            const req = request as RequestWithUser;
            const result = await ContactRepository.removePhone(request.body, req?.user);
            return response.status(200).send(new ResponseModel({ success: true, data: result }));
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    };

    public upsert = async (request: Request, response: Response): Promise<Response> => {
        try {
            const requestData = request.body;
            const req = request as RequestWithUser;
            const result = await ContactRepository.upsert(requestData, req?.user);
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

    public addAiContact = async (request: Request, response: Response): Promise<any> => {
        try {
            const requestData: IAddAIContactRequest = request.body;
            const result = await ContactRepository.addAiContact(requestData);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: "Contact added successfully",
                        result
                    }
                })
            );
        } catch (error: any) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };



    public delete = async (request: Request, response: Response): Promise<Response> => {
        try {
            const requestData = request.body;
            const req = request as RequestWithUser
            const result = await ContactRepository.delete(requestData, req?.user);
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

    public contactInfo = async (request: Request, response: Response): Promise<Response> => {
        try {
            const requestData = request.body;
            const req = request as RequestWithUser

            const result = await ContactRepository.contactInfo(requestData, req?.user);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: result || {},
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    };


    public addContactCsvXlsx = async (request: Request, response: Response): Promise<Response | void> => {
        try {

            const req = request as RequestWithUser
            const requestData: any = {
                file: (request as any)?.file || request?.body?.file,
                body: request?.body?.body || request?.body,
            };

            const result = await ContactRepository.addContactCsvXlsx(requestData, req.user);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: 'File is being processed in background',
                        result, // contains rows, total, page, limit, totalPages
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }

    public addContactCsvXlsxOptimized = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const req = request as RequestWithUser;
            const requestData: any = {
                file: (request as any)?.file || request?.body?.file,
                body: request?.body?.body || request?.body,
            };

            const result = await ContactRepository.addContactCsvXlsxOptimized(requestData, req.user);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: "File is being processed in background",
                        result,
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    }



    public contactActivityNoteSave = async (request: Request, response: Response): Promise<any> => {
        try {
            const req = request as RequestWithUser;
            const requestData: IContactActivityNoteSaveRequest = request.body;
            if (!requestData.creator_uuid) {
                requestData.creator_uuid = req?.user?.userUuid;
            }
            const result = await ContactRepository.contactActivityNoteSave(requestData, req?.user);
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
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public contactActivityList = async (request: Request, response: Response): Promise<any> => {
        try {
            const req = request as RequestWithUser;
            const requestData: IContactActivityListRequest = request.body;
            const result = await ContactRepository.contactActivityList(requestData, req?.user);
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
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public contactActivityCallSave = async (request: Request, response: Response): Promise<any> => {
        try {
            const req = request as RequestWithUser;
            const requestData: any = request.body;
            const result = await ContactRepository.contactActivityCallSave(requestData, req?.user);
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
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public contactSearch = async (request: Request, response: Response): Promise<Response> => {
        try {
            const requestData = request.body;
            const hookContext = { connectionTenant: requestData?.db_name };

            const result = await ContactRepository.contactSearch(requestData, hookContext);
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
    };

    public callNotesBySipCallId = async (request: Request, response: Response): Promise<any> => {
        try {
            const req = request as RequestWithUser;
            const requestData: ICallNotesRequest = request.body;
            const result = await ContactRepository.callNotesBySipCallId(requestData, req?.user);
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
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public getCallNotes = async (request: Request, response: Response): Promise<any> => {
        try {
            const req = request as RequestWithUser;
            const requestData: ICallNotesRequest = request.body;
            const result = await ContactRepository.getCallNotes(requestData, req?.user);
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
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };


    public upsertContactGroup = async (request: Request, response: Response): Promise<Response> => {
        try {
            const requestData = request.body;
            const req = request as RequestWithUser;

            const result = await ContactRepository.upsertContactGroup(requestData, req?.user);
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

    public groupList = async (request: Request, response: Response): Promise<Response> => {
        try {

            const req = request as RequestWithUser;
            const result = await ContactRepository.groupList(request.body, req?.user);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: "Contact Group List",
                        result,
                    }
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    };

    public groupContactLeadList = async (request: Request, response: Response): Promise<Response> => {
        try {
            const req = request as RequestWithUser;
            const result = await ContactRepository.groupContactLeadList(request.body, req?.user);

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: "Contact Group Contact/Lead List",
                        result,
                    }
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    };

    public exportContactGroup = async (request: Request, response: Response): Promise<Response | void> => {
        try {
            const req = request as RequestWithUser;
            const result = await ContactRepository.exportContactGroup(request.query as any, req?.user);

            response.setHeader("Content-Type", result.mimeType);
            response.setHeader("Content-Disposition", `attachment; filename="${result.fileName}"`);
            response.setHeader("X-Export-Total", String(result.total || 0));
            response.setHeader("X-File-Name", result.fileName);
            response.setHeader("Access-Control-Expose-Headers", "Content-Disposition,Content-Type,X-Export-Total,X-File-Name");
            response.setHeader("Content-Transfer-Encoding", "binary");

            if (result.fileStream) {
                return await new Promise((resolve, reject) => {
                    result.fileStream?.on("error", reject);
                    response.on("finish", () => resolve(response));
                    result.fileStream?.pipe(response);
                });
            }

            if (result.fileBuffer) {
                response.setHeader("Content-Length", String(result.fileBuffer.length));
                response.status(200);
                response.end(result.fileBuffer);
                return;
            }

            return response.status(500).send(
                new ResponseModel({
                    success: false,
                    data: {
                        message: "Failed to generate export file.",
                    },
                })
            );
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    };

    public deleteContactGroup = async (request: Request, response: Response): Promise<Response> => {
        try {

            const req = request as RequestWithUser;
            const result = await ContactRepository.deleteContactGroup(request.body, req?.user);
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

    public hubspotWebhook = async (request: Request, response: Response): Promise<Response> => {
        try {
            const requestData = request.body;
            const req = request as RequestWithUser;

            const result = await ContactRepository.hubspotWebhook(requestData, req?.user);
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

    public zohoWebhook = async (request: Request, response: Response): Promise<Response> => {
        try {
            const requestData = request.body;
            const req = request as RequestWithUser;

            const result = await ContactRepository.zohoWebhook(requestData, req?.user);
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

    public pipedriveWebhook = async (request: Request, response: Response): Promise<Response> => {
        try {
            const requestData = request.body;
            const req = request as RequestWithUser;

            const result = await ContactRepository.pipedriveWebhook(requestData, req?.user);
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

    public msTeamsWebhook = async (request: Request, response: Response): Promise<Response> => {
        try {
            const requestData = request.body;
            const req = request as RequestWithUser;

            const result = await ContactRepository.msTeamsWebhook(requestData, req?.user);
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

    public salesforceWebhook = async (request: Request, response: Response): Promise<Response> => {
        try {
            const requestData = request.body;
            const req = request as RequestWithUser;

            const result = await ContactRepository.salesforceWebhook(requestData, req?.user);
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

    public mondayWebhook = async (request: Request, response: Response): Promise<Response> => {
        try {
            const requestData = request.body;
            const req = request as RequestWithUser;

            const result = await ContactRepository.mondayWebhook(requestData, req?.user);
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

    public zenddeskWebhook = async (request: Request, response: Response): Promise<Response> => {
        try {
            const requestData = request.body;
            const req = request as RequestWithUser;

            const result = await ContactRepository.zenddeskWebhook(requestData, req?.user);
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

    public updateTag = async (request: Request, response: Response): Promise<Response> => {
        try {
            const requestData = request.body;
            const req = request as RequestWithUser;

            const result = await ContactRepository.updateTag(requestData, req?.user);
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

    /* The block list: numbers, prefixes and anonymous callers a company or a
       person has stopped hearing from. Read by the switch and the SMS gateway. */
    public blockedList = async (request: Request, response: Response): Promise<Response> => {
        try {
            const req = request as RequestWithUser;
            const result = await BlockedNumberRepository.list(request.body, req?.user);
            return response.status(200).send(new ResponseModel({ success: true, data: result }));
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    };

    public blockedAdd = async (request: Request, response: Response): Promise<Response> => {
        try {
            const req = request as RequestWithUser;
            const result = await BlockedNumberRepository.add(request.body, req?.user);
            return response.status(200).send(new ResponseModel({ success: true, data: result }));
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    };

    public blockedUpdate = async (request: Request, response: Response): Promise<Response> => {
        try {
            const req = request as RequestWithUser;
            const result = await BlockedNumberRepository.update(request.body, req?.user);
            return response.status(200).send(new ResponseModel({ success: true, data: result }));
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    };

    public blockedRemove = async (request: Request, response: Response): Promise<Response> => {
        try {
            const req = request as RequestWithUser;
            const result = await BlockedNumberRepository.remove(request.body?.ids, req?.user);
            return response.status(200).send(new ResponseModel({ success: true, data: result }));
        } catch (error: unknown) {
            const errObject = error instanceof Error ? error : new Error(String(error));
            return super.handleError(error as { status?: number }, errObject, response);
        }
    };

    public sourceUpdate = async (request: Request, response: Response): Promise<Response> => {
        try {
            const requestData = request.body;
            const req = request as RequestWithUser;

            const result = await ContactRepository.sourceUpdate(requestData, req?.user);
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


    public sync = async (request: Request, response: Response): Promise<Response> => {
        try {
            const req = request as RequestWithUser;

            const syncPayload = Array.isArray(request.body) ? request.body : [request.body];
            const result = await ContactRepository.sync(syncPayload, req?.user);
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

}
