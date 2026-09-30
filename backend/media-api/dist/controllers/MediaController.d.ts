import { Request, Response } from "express";
import { BaseController } from "@/base/BaseController";
export declare class MediaController extends BaseController {
    serverVersion: (request: Request, response: Response) => Promise<any>;
    getUploadSignedUrl: (request: Request, response: Response) => Promise<any>;
    getMediaFile: (request: Request, response: Response) => Promise<any>;
    getDirectMediaFile: (request: Request, response: Response) => Promise<any>;
    getDefaultMediaFile: (request: Request, response: Response) => Promise<any>;
    deleteFile: (request: Request, response: Response) => Promise<any>;
    getBucketSize: (request: Request, response: Response) => Promise<any>;
}
