import { Response } from "express";
import { sendSuccess } from "../helpers/responseHelper";
import BaseController from "./BaseController";
import Site from "../models/Site";
import Company from "../models/Company";
import DIDNumber from "../models/DIDNumber";
import User from "@/models/User";
import { IAuth, IRequest } from "../interfaces/IRequest";
import insertValidate from "../validators/SiteValidator";
import { Op } from "sequelize";
import API_RESPONSE from "../responses/globalResponse";
import { paginate } from "@/utils/paginate";
import { sequelize } from "../config/database";
import AdminScopeService from "@/services/AdminScopeService";
import { defaultFlag, listSiteUuids, mayManageSite, sitePagination } from "@/helpers/siteIsolation";

const fail = (message: string, statusCode: number): never => {
  throw Object.assign(new Error(message), { statusCode });
};
const authenticate = (req: IRequest): IAuth => {
  if (!req.auth?.uuid || !req.auth?.company_uuid) fail("Sign in to manage locations.", 401);
  return req.auth!;
};
const contextFor = async (auth: IAuth) => {
  try { return await AdminScopeService.callerContext(auth); }
  catch { return fail("Your location permissions could not be checked. Try again.", 403); }
};

export default class SiteController extends BaseController {
  public async list(req: IRequest, res: Response) {
    const auth = authenticate(req);
    const context = await contextFor(auth);
    // Resolve a non-admin's own site from the current row, never a stale session.
    const own = context.callerRole === "ADMIN" || context.callerRole === "MANAGER"
      ? null : await AdminScopeService.person(auth.company_uuid, auth.uuid);
    const ids = listSiteUuids(context, own?.site_uuid ?? undefined);
    const paging = sitePagination(req.body);
    const search = typeof req.body?.search === "string" ? req.body.search.trim().slice(0, 100) : "";
    const sites = await Site.findAndCountAll({
      where: {
        company_uuid: auth.company_uuid,
        ...(ids !== null ? { uuid: { [Op.in]: ids } } : {}),
        ...(search ? { name: { [Op.like]: `%${search}%` } } : {}),
      },
      limit: paging.limit, offset: paging.offset, order: paging.order as any,
      attributes: { exclude: ["company_uuid"] },
    });
    return sendSuccess(res, API_RESPONSE.SUCCESS, await paginate(req, sites, paging));
  }

  public async upsert(req: IRequest, res: Response): Promise<object | null> {
    const auth = authenticate(req);
    const uuid = req.params.uuid || null;
    const { is_default, ...body } = req.body ?? {};
    const requestedDefault = defaultFlag(is_default);
    const context = await contextFor(auth);
    if (!mayManageSite(context, uuid, !uuid || requestedDefault !== undefined)) {
      fail("Only a Company Admin can add locations or change the main location. Location Admins may edit their assigned locations.", 403);
    }
    const { error, value } = insertValidate.validate(body);
    if (error) fail(error.details[0].message, 422);
    const { name, address, state, city, country, caller_id_type, caller_id_name, postal_code, timezone } = value;
    const changes = { name, address, state, city, country, caller_id_type, caller_id_name, postal_code, timezone };
    const site = await sequelize.transaction(async (transaction) => {
      // Lock one stable parent row: serializes creation and default swaps even
      // for companies with no locations. No customer's user assignments change.
      const company = await Company.findOne({ where: { uuid: auth.company_uuid }, transaction, lock: transaction.LOCK.UPDATE });
      if (!company) fail("Company not found.", 404);
      const target = uuid ? await Site.findOne({ where: { uuid, company_uuid: auth.company_uuid }, transaction, lock: transaction.LOCK.UPDATE }) : null;
      if (uuid && !target) fail("Location not found.", 404);
      const duplicate = await Site.findOne({ where: {
        company_uuid: auth.company_uuid, name, address, postal_code: postal_code ?? null,
        ...(uuid ? { uuid: { [Op.ne]: uuid } } : {}),
      }, transaction });
      if (duplicate) fail("A location with the same name, address and postal code already exists in your company.", 422);
      const count = await Site.count({ where: { company_uuid: auth.company_uuid }, transaction });
      const isDefault = requestedDefault === true || (!uuid && count === 0);
      if (requestedDefault === false && target?.is_default) fail("Choose another main location before clearing this one.", 409);
      if (isDefault) {
        await Site.update({ is_default: false }, { where: { company_uuid: auth.company_uuid, is_default: true }, transaction });
      }
      if (target) {
        await target.update({ ...changes, ...(requestedDefault !== undefined ? { is_default: isDefault } : {}) }, { transaction });
        return target;
      }
      return Site.create({ ...changes, company_uuid: auth.company_uuid, is_default: isDefault }, { transaction });
    });
    AdminScopeService.clearCache(auth.company_uuid);
    return sendSuccess(res, uuid ? API_RESPONSE.UPDATE : API_RESPONSE.INSERT, site, uuid ? 200 : 201);
  }

  public async rDelete(req: IRequest, res: Response): Promise<object | null> {
    const auth = authenticate(req);
    const { uuid } = req.params;
    if (!mayManageSite(await contextFor(auth), uuid, true)) fail("Only a Company Admin can remove locations.", 403);
    await sequelize.transaction(async (transaction) => {
      const company = await Company.findOne({ where: { uuid: auth.company_uuid }, transaction, lock: transaction.LOCK.UPDATE });
      if (!company) fail("Company not found.", 404);
      const site = await Site.findOne({ where: { uuid, company_uuid: auth.company_uuid }, transaction, lock: transaction.LOCK.UPDATE });
      if (!site) fail("Location not found.", 404);
      if (site.is_default) fail("Choose another main location before deleting this one.", 409);
      const users = await User.count({ where: { site_uuid: uuid, company_uuid: auth.company_uuid }, paranoid: false, transaction });
      const numbers = await DIDNumber.count({ where: { site_uuid: uuid, company_uuid: auth.company_uuid }, transaction });
      if (users || numbers) fail("Move the people and phone numbers to another location before deleting this one.", 409);
      await Site.destroy({ where: { uuid, company_uuid: auth.company_uuid }, transaction });
    });
    AdminScopeService.clearCache(auth.company_uuid);
    return sendSuccess(res, API_RESPONSE.SUCCESS);
  }

  public async siteUserList(req: IRequest, res: Response) {
    const auth = authenticate(req);
    const uuid = String(req.body?.site_uuid ?? "").trim();
    if (!uuid) fail("Choose a location.", 422);
    if (!mayManageSite(await contextFor(auth), uuid)) fail("You cannot view people at this location.", 403);
    const site = await Site.findOne({ where: { uuid, company_uuid: auth.company_uuid }, attributes: ["uuid"] });
    if (!site) fail("Location not found.", 404);
    const paging = sitePagination(req.body);
    const response = await User.findAndCountAll({
      where: { site_uuid: uuid, company_uuid: auth.company_uuid },
      attributes: ["uuid", "first_name", "last_name", "email", "extension", "site_uuid", "status"],
      limit: paging.limit, offset: paging.offset, order: paging.order as any,
    });
    return sendSuccess(res, API_RESPONSE.SUCCESS, await paginate(req, response, paging));
  }
}
