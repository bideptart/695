import { Request, Response } from "express";
import { BaseController } from "@/controllers/BaseController";
import { ApiErrors } from "@/constants/ApiErrors";
import { GlobalRequest } from "@/globalRequest";
import { ResponseModel } from "./ResponseModel";
import { ScreenRecordingRepository } from "@/repositories/ScreenRecordingRepository";

/** Agent screen recordings: link one to a call after the browser uploaded it,
 *  and find the ones belonging to a page of call rows. */
export class ScreenRecordingController extends BaseController {
    private fail(error: any, response: Response) {
        if (!super.isNull(error?.status)) return super.handleError(error, error, response);
        if (error instanceof Error && !/^(Sequelize|Connection)/.test(error.name)) {
            return super.handleError(ApiErrors.Unexpected, error, response);
        }
        return super.handleError(ApiErrors.ServerError, error, response);
    }

    public save = async (request: Request, response: Response): Promise<any> => {
        try {
            const globalReq = request as GlobalRequest;
            const body = request.body || {};
            const result = await ScreenRecordingRepository.save(globalReq.tenantDbName, String(globalReq.user?.userUuid || ""), {
                call_uuid: body.call_uuid,
                extension: body.extension,
                file_name: body.file_name,
                mime: body.mime,
                size_bytes: body.size_bytes,
                duration_seconds: body.duration_seconds,
                started_at: body.started_at,
                ended_at: body.ended_at,
                source: body.source,
                source_id: body.source_id,
            });
            return response.status(200).send(new ResponseModel({ success: true, data: { message: "Saved.", result } }));
        } catch (error) { return this.fail(error, response); }
    };

    public list = async (request: Request, response: Response): Promise<any> => {
        try {
            const globalReq = request as GlobalRequest;
            const body = request.body || {};
            const ids: string[] = Array.isArray(body.call_uuids) ? body.call_uuids.map((v: any) => String(v)) : [];
            let result: Record<string, any[]> = ids.length ? await ScreenRecordingRepository.map(globalReq.tenantDbName, ids) : {};
            if (body.extension && body.from && body.to) {
                const from = new Date(body.from); const to = new Date(body.to);
                if (!Number.isNaN(from.getTime()) && !Number.isNaN(to.getTime())) {
                    const rows = await ScreenRecordingRepository.byExtensionWindow(globalReq.tenantDbName, String(body.extension), from, to);
                    result = { ...result, __window__: rows.map((r) => r.get({ plain: true })) };
                }
            }
            return response.status(200).send(new ResponseModel({ success: true, data: { message: "Success.", result } }));
        } catch (error) { return this.fail(error, response); }
    };
}
