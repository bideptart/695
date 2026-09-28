import { NextFunction, Request, Response } from "express";
import secret from "@/config/secret";

export const SecureCode = (
  req: Request,
  res: Response,
  next: NextFunction,
) => {
  const secureCode = String(req.headers["x-secure-code"] || "").trim();
  const expectedCode = String(secret.PRIVATE_CALL_SECRET || "").trim();
  
  if (!expectedCode || secureCode !== expectedCode) {
    res.status(401).json({
      success: false,
      data: {
        message: "Unauthorized",
      },
    });
    return;
  }

  next();
};
