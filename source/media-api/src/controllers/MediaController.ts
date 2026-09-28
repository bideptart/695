import { Request, Response } from "express";
import { BaseController } from "@/base/BaseController";
import { ResponseModel } from "@/base/ResponseModel";
import { ApiErrors } from "@/constants/ApiErrors";
import { MediaRepository } from "@/repositories/MediaRepository";
import axios from "axios";
import path from "path";
import { base64Encode, getMimeType } from "@/utils/commonUtils";

export class MediaController extends BaseController {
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

    public getUploadSignedUrl = async (request: Request, response: Response): Promise<any> => {
        try {
            const requestData: any = request.body;
            const result = await MediaRepository.getUploadSignedUrl(requestData);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: "Success",
                        result,
                    },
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

    public getMediaFile = async (request: Request, response: Response): Promise<any> => {
        try {
            const requestedParams: any = request?.params;
            const result = await MediaRepository.getPresignedUrl(requestedParams);
            // return response.redirect(result?.url);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: "Success",
                        result,
                    },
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

    public getDirectMediaFile = async (request: Request, response: Response): Promise<any> => {
        try {
            const requestedParams: any = request?.params;
            const getPresignedUrl =
                await MediaRepository.getPresignedUrl(requestedParams);

            const ext = path.extname(requestedParams?.file_name).substring(1);
            const contentType = getMimeType(ext);

            const res = await axios.get(getPresignedUrl?.url, {
                responseType: "arraybuffer",
            });

            /*
                  response.setHeader("Content-Type", contentType);
                  return response.send(res.data);
                  */

            const result = {
                file: `data:${contentType};base64,${Buffer.from(res.data).toString("base64")}`,
                content_type: contentType,
            };

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: "Success",
                        result,
                    },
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

    public getDefaultMediaFile = async (request: Request, response: Response): Promise<any> => {
        try {
            const requestedParams: any = request?.params;
            const result =
                await MediaRepository.getDefaultPresignedUrl(requestedParams);
            // return response.redirect(result?.url);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: "Success",
                        result,
                    },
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

    public deleteFile = async (request: Request, response: Response): Promise<any> => {
        try {
            const requestData: any = request.body;
            const result = await MediaRepository.deleteFile(requestData);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: "Success",
                        result,
                    },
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

    public getBucketSize = async (request: Request, response: Response): Promise<any> => {
        try {
            const requestData: any = request.body;
            const result = await MediaRepository.getBucketSize(requestData);
            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: "Success",
                        result,
                    },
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
}
