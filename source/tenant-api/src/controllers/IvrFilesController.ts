import express, { Response } from "express";
import { BaseController } from "./BaseController";
import { IvrFilesRepository } from "@/repositories/IvrFilesRepository";
import { ApiErrors } from "@/constants/ApiErrors";
import { ResponseModel } from "./ResponseModel";
import { IvrFilesByFilenameRequest, IvrFilesDeleteRequest, IvrFilesListRequest, IvrFilesRequest, UpdateIvrFilesRequest } from "@/interfaces/requests/IvrFilesRequest";
import { GlobalRequest } from "@/globalRequest";
import axios from "axios";
import fs from "fs"
import { v4 as uuidv4 } from 'uuid';
import FormData from "form-data";


export class IvrFilesController extends BaseController {
    public createGreeting = async (
        request: express.Request,
        response: Response,
    ): Promise<any> => {
        const globalReq = request as GlobalRequest;
        try {
            const tenantDbName = globalReq?.tenantDbName;
            const tenantUserUuid = globalReq?.user?.userUuid;
            const ivrFiles: IvrFilesRequest = globalReq?.body;
            const result = await IvrFilesRepository.createGreeting(
                tenantDbName,
                tenantUserUuid,
                ivrFiles,
            );

            const customMsg =
                ivrFiles?.type === "voicemail"
                    ? "Voicemail saved successfully."
                    : "Custom greeting saved successfully.";
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: { message: customMsg, result },
                }),
            );
        } catch (error: any) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public updateGreeting = async (
        request: express.Request,
        response: Response,
    ): Promise<any> => {
        const globalReq = request as GlobalRequest;
        try {
            const tenantDbName = globalReq?.tenantDbName;
            const tenantUserUuid = globalReq?.user?.userUuid;
            const ivrFiles: UpdateIvrFilesRequest = globalReq?.body;
            let result = await IvrFilesRepository.updateGreeting(
                tenantDbName,
                tenantUserUuid,
                ivrFiles,
            );

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: { message: result },
                }),
            );
        } catch (error: any) {
            return response.status(error.status).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message: error?.message,
                    },
                }),
            );
        }
    };

    public greetingList = async (
        request: express.Request,
        response: Response,
    ) => {
        const globalReq = request as GlobalRequest;
        try {
            const tenantDbName = globalReq.tenantDbName;
            const tenantUserUuid = globalReq.user.userUuid;
            const ivrFilesList: IvrFilesListRequest = globalReq.body;
            const result = await IvrFilesRepository.greetingList(
                tenantDbName,
                tenantUserUuid,
                ivrFilesList,
            );
            response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: { message: "Greeting List.", result },
                }),
            );
        } catch (error: any) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public deleteGreeting = async (
        request: express.Request,
        response: Response,
    ) => {
        const globalReq = request as GlobalRequest;
        try {
            const tenantDbName = globalReq.tenantDbName;
            const deleteIvrFiles: IvrFilesDeleteRequest = globalReq.body;
            const result = await IvrFilesRepository.deleteGreeting(
                tenantDbName,
                /* `roles` is the X-User-role header default-api sets from users.role. */
                { user_uuid: globalReq.user.userUuid, role: globalReq.user.roles },
                deleteIvrFiles,
            );
            response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: { message: "Greeting deleted successfully.", result },
                }),
            );
        } catch (error: any) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    /* The library row for one file name (null when there is none). default-api's
       file-delete route asks this before it removes anything from the bucket. */
    public greetingByFilename = async (
        request: express.Request,
        response: Response,
    ) => {
        const globalReq = request as GlobalRequest;
        try {
            const tenantDbName = globalReq.tenantDbName;
            const body: IvrFilesByFilenameRequest = globalReq.body;
            const result = await IvrFilesRepository.findByFilename(tenantDbName, body);
            response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: { message: result ? "Greeting found." : "No greeting with that file name.", result },
                }),
            );
        } catch (error: any) {
            if (!super.isNull(error.status)) {
                super.handleError(error, error, response);
            } else {
                super.handleError(ApiErrors.ServerError, error, response);
            }
        }
    };

    public textToSpeech = async (request: express.Request, res: Response) => {
        const globalReq = request as GlobalRequest;
        const { text } = globalReq.body as {
            text: string;
        };

        const ttsRequest = { text }

        try {
            const response = await axios({
                method: "post",
                url: "https://api.deepgram.com/v1/speak?model=aura-asteria-en",
                headers: {
                    Authorization: `Token ${process.env.TEXT_TO_SPEECH_KEY}`,
                    "Content-Type": "application/json",
                },
                data: ttsRequest,
                responseType: "stream", // important to get audio as stream
            });
            const chunks: Buffer[] = [];

            response.data.on("data", (chunk: Buffer) => {
                chunks.push(chunk);
            });

            response.data.on("end", async () => {
                const audioBuffer = Buffer.concat(chunks);
                const result = audioBuffer.toString("base64");
                return res.status(200).send(
                    new ResponseModel({
                        success: true,
                        data: { message: "Success.", result },
                    }),
                );
                // You can now use the base64 string as needed (send it via API, save it, etc.)
            });

        } catch (error: any) {
            console.error("Error during text-to-speech request:", error.message || error);
            super.handleError(ApiErrors.Unexpected, error, res);
        }
    }
}
