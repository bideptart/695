import { Response } from "express";
import BaseController from "./BaseController";
import { sendSuccess } from "../helpers/responseHelper";
import { IAuth, IRequest } from "../interfaces/IRequest";
import SitePolicyService from "../services/SitePolicyService";
import SettingsHierarchyService from "../services/SettingsHierarchyService";
import PropagationAuditService from "../services/PropagationAuditService";
import {
    POLICY_PRECEDENCE,
    POLICY_REGISTRY_VERSION,
    officePolicySectionCatalog,
    policyRegistryCatalog,
} from "../services/policyRegistry";

export default class SitePolicyController extends BaseController {
    public async catalog(_req: IRequest, res: Response) {
        return sendSuccess(res, "Success", {
            registry_version: POLICY_REGISTRY_VERSION,
            precedence: POLICY_PRECEDENCE,
            policies: policyRegistryCatalog(),
            office_sections: officePolicySectionCatalog(),
        });
    }

    public async propagation(req: IRequest, res: Response) {
        const auth = req.auth as IAuth;
        const dashboard = await PropagationAuditService.dashboard(auth.company_uuid, req.body?.limit);
        return sendSuccess(res, "Success", dashboard);
    }

    public async listCompany(req: IRequest, res: Response) {
        const auth = req.auth as IAuth;
        const sites = await SitePolicyService.listCompany(auth.company_uuid);
        return sendSuccess(res, "Success", { sites });
    }

    public async list(req: IRequest, res: Response) {
        const auth = req.auth as IAuth;
        const sections = await SitePolicyService.list(auth.company_uuid, String(req.params.site_uuid || ""));
        return sendSuccess(res, "Success", { site_uuid: req.params.site_uuid, sections });
    }

    public async get(req: IRequest, res: Response) {
        const auth = req.auth as IAuth;
        const row = await SitePolicyService.get(
            auth.company_uuid,
            String(req.params.site_uuid || ""),
            req.body?.section,
        );
        if (!row) return super.sendError(res, "No office policy has been saved for this section.", null, 404);
        return sendSuccess(res, "Success", row);
    }

    public async history(req: IRequest, res: Response) {
        const auth = req.auth as IAuth;
        const rows = await SitePolicyService.history(
            auth.company_uuid,
            String(req.params.site_uuid || ""),
            req.body?.section,
            req.body?.limit,
        );
        return sendSuccess(res, "Success", {
            site_uuid: req.params.site_uuid,
            section: req.body?.section,
            rows,
        });
    }

    public async save(req: IRequest, res: Response) {
        const auth = req.auth as IAuth;
        const result = await SitePolicyService.save({
            companyUuid: auth.company_uuid,
            siteUuid: String(req.params.site_uuid || ""),
            section: req.body?.section,
            settings: req.body?.settings,
            expectedVersion: req.body?.version,
            actorUuid: auth.uuid,
            actorName: `${auth.first_name || ""} ${auth.last_name || ""}`.trim() || null,
            correlationId: req.header("x-correlation-id"),
        });
        return sendSuccess(res, result.changed ? "Office policy saved." : "Nothing has changed.", result);
    }

    public async bulkSave(req: IRequest, res: Response) {
        const auth = req.auth as IAuth;
        const result = await SitePolicyService.bulkSave({
            companyUuid: auth.company_uuid,
            changes: req.body?.changes,
            actorUuid: auth.uuid,
            actorName: `${auth.first_name || ""} ${auth.last_name || ""}`.trim() || null,
            correlationId: req.header("x-correlation-id"),
        });
        const failed = result.results.filter((item) => !item.ok).length;
        const changed = result.results.filter((item) => item.ok && item.changed).length;
        return sendSuccess(
            res,
            failed
                ? `${changed} office policy updates saved; ${failed} require review.`
                : `${changed} office policy updates saved.`,
            result,
        );
    }

    public async bulkPreview(req: IRequest, res: Response) {
        const auth = req.auth as IAuth;
        const result = await SitePolicyService.bulkPreview({
            companyUuid: auth.company_uuid,
            changes: req.body?.changes,
            correlationId: req.header("x-correlation-id"),
        });
        const ready = result.results.filter((item) => item.ok).length;
        const blocked = result.results.length - ready;
        return sendSuccess(
            res,
            blocked ? `${ready} updates are ready; ${blocked} require review.` : `${ready} updates are ready.`,
            result,
        );
    }

    public async effective(req: IRequest, res: Response) {
        const auth = req.auth as IAuth;
        const targetUuid = String(req.params.uuid || auth.uuid || "");
        const result = await SettingsHierarchyService.resolveForUser(auth, targetUuid);
        if (!result) return super.sendError(res, "User could not be found in your company.", null, 404);
        return sendSuccess(res, "Success", result);
    }
}
