import { HttpException } from "@/exceptions/HttpException";
import { RequestWithUser } from "@/RequestWithUser";
import { NextFunction, Request, Response } from "express";
import { request } from "http";

export const CRMAuth = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<any> => {
  const requestWithUser = req as RequestWithUser;

  const companyUuid = req.headers["x-tenant-company_uuid"] as string;
  const userUuId = req.headers["x-user-uuid"] as string;
  //const roleId = req.headers["x-user-role_id"] as string;
  const userExtension = req.headers["x-user-extension"] as string;
  const userCallerId = req.headers["x-user-caller_id"] as string;
  const siteUuid = req.headers["x-site-uuid"] as string;
  const domain = req.headers["x-user-domain"] as string;


  if (!companyUuid || !userUuId || !domain) {
    return HttpException.showErrorMessage(401, `Missing required headers`, res);
  }

  // Attach the extracted headers to the request object
  requestWithUser.user = {
    companyUuid: companyUuid,
    userUuid: userUuId,
    // roleId: roleId,
    extension: userExtension,
    userCallerId: userCallerId,
    siteUuid: siteUuid,
    domain: domain,
  };

  // If valid, pass to the next middleware
  next();
};
