import { GlobalRequest } from "@/globalRequest";
import express, { NextFunction, Response } from "express";

export const TenantAuthMiddleware = async (
  req: express.Request,
  res: Response,
  next: NextFunction,
): Promise<any> => {
  const globalReq = req as GlobalRequest;
  const tenantDbName = req.headers["x-db-name"] as string;
  const userUuid = req.headers["x-user-uuid"] as string;
  const companyUuid = req.headers["x-user-company_uuid"] as string;
  const userExtension = req.headers["x-user-extension"] as string;
  const roles = req.headers["x-user-role"] as string;
  const userCallerId = req.headers["x-user-caller_id"] as string;

  if (!tenantDbName || !companyUuid || !userUuid || !roles) {
    return res
      .status(400)
      .json({ message: "Tenant and User headers are required" });
  }

  // Attach the extracted headers to the request object
  globalReq.tenantDbName = tenantDbName;
  globalReq.user = {
    companyUuid: companyUuid,
    userUuid: userUuid,
    roles: roles,
    extension: userExtension,
    userCallerId: userCallerId,
  };

  // If valid, pass to the next middleware
  next();
};
