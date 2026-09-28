import { HttpException } from "@/exceptions/HttpException";
import { RequestWithUser } from "@/RequestWithUser";
import { NextFunction, Request, Response } from "express";

export const VideoAuth = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<any> => {
  const requestWithUser = req as RequestWithUser;
  const companyUuid = req.headers["x-tenant-company_uuid"] as string;
  const userUuId = req.headers["x-user-uuid"] as string;
  //const roleId = req.headers["x-user-role_id"] as string;
  const role = req.headers["x-user-role"] as string;
  const userExtension = req.headers["x-user-extension"] as string;
  const userCallerId = req.headers["x-user-caller_id"] as string;
  const userName = req.headers["x-user-name"] as string;
  const userEmail = req.headers["x-user-email"] as string;
  const siteUuid = req.headers["x-user-site_id"] as string;

  // console.log("VideoAuth ~ route:", {
  //   method: req.method,
  //   route: (req as any)?.route?.path ?? req.path,
  //   originalUrl: req.originalUrl,
  //   companyUuid,
  //   userUuId,
  // });

  if (!companyUuid || !userUuId) {
    return HttpException.showErrorMessage(401, `Missing required headers`, res);
  }

  // Attach the extracted headers to the request object
  requestWithUser.user = {
    companyUuid: companyUuid,
    userUuid: userUuId,
    userName: userName,
    userEmail: userEmail,
    // roleId: roleId,
    role: role,
    extension: userExtension,
    userCallerId: userCallerId,
    siteUuid: siteUuid,
  };

  // If valid, pass to the next middleware
  next();
};
