import { Request, Response } from "express";
import { ResponseModel } from "@/base/ResponseModel";
import { BaseController } from "@/base/BaseController";
import { IAuth, IRequest } from "@/interfaces/IRequest";
import jwt from "jsonwebtoken";
import { VideoApiError, VideoApiService } from "@/services/admin/VideoApiService";
import User from "@/models/User";
import { IVideoRequest } from "@/interfaces/IVideoRequest";

export class MeetingController extends BaseController {

    //for admin meeting listing
    public list = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            const requestedData: any = request.body;

            const videoApiResponse = await VideoApiService.callVideoApi(
                "meeting/listing/admin",
                "POST",
                requestedData, // Data if it's a POST request
                req,
            );

            return response.status(200).json(videoApiResponse.data);
        } catch (error: any) {
            if (error instanceof VideoApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    })
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    })
                );
            }
        }
    };

    //dashboard meeting logs/graph
    public dashboard = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            const requestedData: any = request.body;
            const queryParams: any = request.query as { company_uuid?: string };

            const videoApiResponse = await VideoApiService.callVideoApi(
                "meeting/dashboard",
                "GET",
                requestedData, // Data if it's a POST request
                req,
            );
            return videoApiResponse?.data?.data?.result?.meetingGraph || {}
            // return response.status(200).json(videoApiResponse.data);
        } catch (error: any) {
            if (error instanceof VideoApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    })
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    })
                );
            }
        }
    };
}