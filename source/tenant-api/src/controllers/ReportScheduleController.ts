/* The scheduled report endpoints.
 *
 *   POST report/schedules/list      everyone signed in
 *   POST report/schedules/get       everyone signed in    { uuid }
 *   POST report/schedules/create    ADMIN only            { name, report_type, ... }
 *   POST report/schedules/update    ADMIN only            { uuid, ... }
 *   POST report/schedules/toggle    ADMIN only            { uuid, enabled, next_run_at }
 *   POST report/schedules/delete    ADMIN only            { uuid }
 *   POST report/schedules/run-now   ADMIN only            { uuid }
 *
 * Responses use this service's usual envelope, `{ success, data: { message,
 * result } }`, and a refusal carries its reason in `error.message`.
 *
 * WHO MAY WRITE
 *
 * The same rule as company settings: TenantAuthMiddleware copies the caller's
 * role string from the `X-User-role` header default-api sends, and ADMIN is the
 * only role that manages the company. Anyone signed in may read the list, since
 * a schedule is not a secret and a manager needs to see whether the report they
 * are waiting for is set up at all.
 */

import express, { Response } from "express";
import { BaseController } from "@/controllers/BaseController";
import { ApiErrors } from "@/constants/ApiErrors";
import { GlobalRequest } from "@/globalRequest";
import { ResponseModel } from "./ResponseModel";
import {
    ReportScheduleError,
    ReportScheduleRepository,
} from "@/repositories/ReportScheduleRepository";

const isAdmin = (roles: unknown): boolean => String(roles || "").trim().toUpperCase() === "ADMIN";

export class ReportScheduleController extends BaseController {
    private fail(error: any, response: Response): void {
        if (error instanceof ReportScheduleError) {
            response
                .status(error.status)
                .send(new ResponseModel({ success: false, error: { message: error.message } }));
            return;
        }
        if (!super.isNull(error?.status)) {
            super.handleError(error, error, response);
        } else {
            super.handleError(ApiErrors.ServerError, error, response);
        }
    }

    private requireAdmin(request: express.Request): GlobalRequest {
        const globalReq = request as GlobalRequest;
        if (!isAdmin(globalReq.user?.roles)) {
            throw new ReportScheduleError("Only an administrator can change scheduled reports", 403);
        }
        return globalReq;
    }

    private requireUuid(request: express.Request): string {
        const uuid = String(request.body?.uuid || "").trim();
        if (!uuid) throw new ReportScheduleError("Which schedule?");
        return uuid;
    }

    private ok(response: Response, result: any): Response {
        return response
            .status(200)
            .send(new ResponseModel({ success: true, data: { message: "Success", result } }));
    }

    public list = async (request: express.Request, response: Response): Promise<any> => {
        try {
            const globalReq = request as GlobalRequest;
            return this.ok(response, await ReportScheduleRepository.list(globalReq.tenantDbName));
        } catch (error) {
            this.fail(error, response);
        }
    };

    public get = async (request: express.Request, response: Response): Promise<any> => {
        try {
            const globalReq = request as GlobalRequest;
            const row = await ReportScheduleRepository.get(
                globalReq.tenantDbName,
                this.requireUuid(request),
            );
            if (!row) throw new ReportScheduleError("That schedule no longer exists", 404);
            return this.ok(response, row);
        } catch (error) {
            this.fail(error, response);
        }
    };

    public create = async (request: express.Request, response: Response): Promise<any> => {
        try {
            const globalReq = this.requireAdmin(request);
            const row = await ReportScheduleRepository.create(
                globalReq.tenantDbName,
                request.body || {},
                {
                    uuid: globalReq.user?.userUuid,
                    /* default-api knows the caller's name; this service only sees
                       identifiers, so it takes the name from the body. */
                    name: String(request.body?.created_by_name || "").trim() || undefined,
                },
            );
            return this.ok(response, row);
        } catch (error) {
            this.fail(error, response);
        }
    };

    public update = async (request: express.Request, response: Response): Promise<any> => {
        try {
            const globalReq = this.requireAdmin(request);
            const row = await ReportScheduleRepository.update(
                globalReq.tenantDbName,
                this.requireUuid(request),
                request.body || {},
            );
            return this.ok(response, row);
        } catch (error) {
            this.fail(error, response);
        }
    };

    public toggle = async (request: express.Request, response: Response): Promise<any> => {
        try {
            const globalReq = this.requireAdmin(request);
            const row = await ReportScheduleRepository.setEnabled(
                globalReq.tenantDbName,
                this.requireUuid(request),
                Boolean(request.body?.enabled),
                request.body?.next_run_at ?? null,
            );
            return this.ok(response, row);
        } catch (error) {
            this.fail(error, response);
        }
    };

    public remove = async (request: express.Request, response: Response): Promise<any> => {
        try {
            const globalReq = this.requireAdmin(request);
            await ReportScheduleRepository.remove(globalReq.tenantDbName, this.requireUuid(request));
            return this.ok(response, { deleted: true });
        } catch (error) {
            this.fail(error, response);
        }
    };

    public runNow = async (request: express.Request, response: Response): Promise<any> => {
        try {
            const globalReq = this.requireAdmin(request);
            const row = await ReportScheduleRepository.runNow(
                globalReq.tenantDbName,
                this.requireUuid(request),
            );
            return this.ok(response, row);
        } catch (error) {
            this.fail(error, response);
        }
    };
}
