require("dotenv").config();
import { Request, Response } from "express";
import axios from "axios";
import { mediaUrl, sendPreAssignedUrl } from "@/helpers/mediaHelper";
import BaseController from "../BaseController";
import { getParams, getString } from "@/utils/request";


export default class MediaControllerOld extends BaseController {
    constructor() {
        super();
        /* Routers hand these methods to Express unbound, so anything reaching
           `this` throws at request time. Bind once here. */
        const proto = Object.getPrototypeOf(this);
        for (const name of Object.getOwnPropertyNames(proto)) {
            if (name === "constructor") continue;
            const fn = (this as any)[name];
            if (typeof fn === "function") (this as any)[name] = fn.bind(this);
        }
    }


    public async preAssignedUrlWasabi(req: Request, res: Response) {

        const { uuid, type, contentType, filename } = req.body;
        let _response: any = await sendPreAssignedUrl({ uuid, type, contentType, filename });

        return super.sendSuccess(res, "Pre-signed URL", { url: _response.url, uuid, type, contentType, filename: _response.filename });
    };

    public async download(req: Request, res: Response) {
        const { uuid, type, filename } = getParams(req.params);

        let _response = await mediaUrl({ uuid, type, filename });
        const response = await axios.get(_response.url, { responseType: "arraybuffer" });
        // Set the response headers
        res.setHeader("Content-Type", _response.contentType);
        res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);

        // Send the file content
        res.send(response.data);

    };
}

