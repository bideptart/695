import { Router } from "express";
import Validator from "@/middleware/Validator";
import { Routes } from "./interfaces/IRoutesInterface";
import { MediaController } from "@/controllers/MediaController";
import { deleteFile, getBucketSize, uploadUrl } from "@/schema/Media";

export class ApiRoute implements Routes {
    public path = "/api/v1";
    public router = Router();
    public media = new MediaController();

    constructor() {
        this.initializeRoutes();
    }

    private initializeRoutes() {
        this.router.get(`/`, this.media.serverVersion);

        this.router.post(`${this.path}/upload/url`, Validator(uploadUrl, 'body'), this.media.getUploadSignedUrl);
        this.router.get(`${this.path}/:uuid/:type/:file_name`, this.media.getMediaFile);
        this.router.get(`${this.path}/direct/:uuid/:type/:file_name`, this.media.getDirectMediaFile);
        this.router.get(`${this.path}/default/:type/:file_name`, this.media.getDefaultMediaFile);
        this.router.delete(`${this.path}/delete`, Validator(deleteFile, 'body'), this.media.deleteFile);
        this.router.post(`${this.path}/get-bucket-size`, Validator(getBucketSize, 'body'), this.media.getBucketSize);
    }
}
