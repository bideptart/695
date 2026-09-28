import { HttpException } from "@/exceptions/HttpException";
import { RequestWithUser } from "@/RequestWithUser";
import { NextFunction, Request, Response } from "express";
import { hasValidSecurityAlertBarrier } from "./SecurityAlertBarrier";

export const SmsAuth = async (
  req: Request,
  res: Response,
  next: NextFunction,
): Promise<any> => {
  const requestWithUser = req as RequestWithUser;
  const companyUuid = req.headers["x-tenant-company_uuid"] as string;
  const userUuId = req.headers["x-user-uuid"] as string;
  const role = req.headers["x-user-role_id"] as string;
  const userExtension = req.headers["x-user-extension"] as string;
  const userCallerId = req.headers["x-user-caller_id"] as string;
  const userFromName = req.headers["x-user-from_name"] as string;

  if (!hasValidSecurityAlertBarrier(req)) {
    return HttpException.showErrorMessage(
      401,
      `Unauthorized internal request`,
      res,
    );
  }

  if (!companyUuid || !userUuId) {
    return HttpException.showErrorMessage(401, `Missing required headers`, res);
  }

  // console.log(`Authenticated request from user ${userUuId} of company ${companyUuid}`);

  // Attach the extracted headers to the request object
  requestWithUser.user = {
    companyUuid: companyUuid,
    userUuid: userUuId,
    role: role,
    extension: userExtension,
    userCallerId: userCallerId,
    userFromName: userFromName,
  };

  // If valid, pass to the next middleware
  next();
};
