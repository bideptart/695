/* Desk phones (Yealink, Poly) for the admin's own company.
 *
 *   POST /api/desk-phones/list          { search?, page?, limit? }
 *   POST /api/desk-phones/add           { mac_address, vendor, model, serial_number?, owner?, label? }
 *   POST /api/desk-phones/bulk-add      { text }  or  { rows: [...] }
 *   POST /api/desk-phones/update        { uuid, label?, owner?, model?, serial_number? }
 *   POST /api/desk-phones/credentials   { uuid }   -> what to type into the phone
 *   POST /api/desk-phones/rotate-secret { uuid }
 *   POST /api/desk-phones/remove        { uuid }
 *   GET  /api/desk-phones/template.csv
 *   GET  /api/desk-phones/catalogue     -> vendors and models the screen offers
 *   POST /api/desk-phones/mine          -> the signed-in person's own phones
 *   POST /api/desk-phones/mine/credentials { uuid }  -> own phone only
 *
 * The company always comes from the session. */

import { Response } from "express";
import BaseController from "./BaseController";
import { sendSuccess } from "../helpers/responseHelper";
import { IAuth, IRequest } from "../interfaces/IRequest";
import SipDeviceService, { SipDeviceError } from "../services/SipDeviceService";
import { BULK_TEMPLATE_CSV, SUPPORTED_VENDORS, VENDOR_MODELS } from "../lib/sipDeviceLogic";

export default class SipDeviceController extends BaseController {
    private fail(res: Response, error: any) {
        if (error instanceof SipDeviceError) {
            return this.sendError(res, error.message, (error.details as any) ?? null, error.status);
        }
        throw error;
    }

    public list = async (req: IRequest, res: Response) => {
        const { company_uuid } = req.auth as IAuth;
        const data = await SipDeviceService.list(company_uuid, req.body ?? {});
        return sendSuccess(res, "Success", data);
    };

    public mine = async (req: IRequest, res: Response) => {
        const { company_uuid, uuid } = req.auth as IAuth;
        const result = await SipDeviceService.listMine(company_uuid, String(uuid));
        return sendSuccess(res, "Success", { result, total: result.length });
    };

    public mineCredentials = async (req: IRequest, res: Response) => {
        const { company_uuid, uuid: me } = req.auth as IAuth;
        const uuid = String(req.body?.uuid ?? "");
        if (!uuid) return this.sendError(res, "Which phone? uuid is required.", null, 422);
        try {
            return sendSuccess(res, "Success", await SipDeviceService.credentials(company_uuid, uuid, { user_uuid: String(me) }));
        } catch (error) {
            return this.fail(res, error);
        }
    };

    public catalogue = async (_req: IRequest, res: Response) => {
        return sendSuccess(res, "Success", { vendors: SUPPORTED_VENDORS, models: VENDOR_MODELS });
    };

    public template = async (_req: IRequest, res: Response) => {
        res.setHeader("Content-Type", "text/csv; charset=utf-8");
        res.setHeader("Content-Disposition", 'attachment; filename="desk-phones-template.csv"');
        return res.status(200).send(BULK_TEMPLATE_CSV);
    };

    public add = async (req: IRequest, res: Response) => {
        const { company_uuid, uuid } = req.auth as IAuth;
        try {
            const device = await SipDeviceService.add(company_uuid, req.body ?? {}, uuid ?? null);
            return sendSuccess(res, "Desk phone added.", device, 201);
        } catch (error) {
            return this.fail(res, error);
        }
    };

    public bulkAdd = async (req: IRequest, res: Response) => {
        const { company_uuid, uuid } = req.auth as IAuth;
        try {
            const outcome = await SipDeviceService.bulkAdd(company_uuid, req.body ?? {}, uuid ?? null);
            const n = outcome.added.length;
            const message =
                outcome.rejected.length === 0
                    ? `${n} desk phone${n === 1 ? "" : "s"} added.`
                    : `${n} added, ${outcome.rejected.length} row${outcome.rejected.length === 1 ? "" : "s"} need attention.`;
            return sendSuccess(res, message, outcome);
        } catch (error) {
            return this.fail(res, error);
        }
    };

    public update = async (req: IRequest, res: Response) => {
        const { company_uuid } = req.auth as IAuth;
        const { uuid, ...patch } = req.body ?? {};
        if (!uuid) return this.sendError(res, "Which phone? uuid is required.", null, 422);
        try {
            const device = await SipDeviceService.update(company_uuid, String(uuid), patch);
            return sendSuccess(res, "Desk phone updated.", device);
        } catch (error) {
            return this.fail(res, error);
        }
    };

    public credentials = async (req: IRequest, res: Response) => {
        const { company_uuid } = req.auth as IAuth;
        const uuid = String(req.body?.uuid ?? "");
        if (!uuid) return this.sendError(res, "Which phone? uuid is required.", null, 422);
        try {
            return sendSuccess(res, "Success", await SipDeviceService.credentials(company_uuid, uuid));
        } catch (error) {
            return this.fail(res, error);
        }
    };

    public rotateSecret = async (req: IRequest, res: Response) => {
        const { company_uuid } = req.auth as IAuth;
        const uuid = String(req.body?.uuid ?? "");
        if (!uuid) return this.sendError(res, "Which phone? uuid is required.", null, 422);
        try {
            await SipDeviceService.rotateSecret(company_uuid, uuid);
            return sendSuccess(res, "New SIP password issued. The phone needs the new details.", { uuid });
        } catch (error) {
            return this.fail(res, error);
        }
    };

    public remove = async (req: IRequest, res: Response) => {
        const { company_uuid } = req.auth as IAuth;
        const uuid = String(req.body?.uuid ?? "");
        if (!uuid) return this.sendError(res, "Which phone? uuid is required.", null, 422);
        try {
            const gone = await SipDeviceService.remove(company_uuid, uuid);
            return sendSuccess(res, "Desk phone removed.", gone);
        } catch (error) {
            return this.fail(res, error);
        }
    };
}
