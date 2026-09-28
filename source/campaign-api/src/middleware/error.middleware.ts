import { Request, Response, NextFunction } from "express";
import { HttpException } from "@/utils/HttpException";

export function globalErrorHandler(
  err: unknown,
  req: Request,
  res: Response,
  next: NextFunction
): void {
  // Normalize error
  const error =
    err instanceof HttpException
      ? err
      : err instanceof Error
      ? new HttpException(500, err.message)
      : new HttpException(500, "Unknown error occurred");

  res.status(error.status).json({
    success: false,
    message: error.message,
    errors: error.errors ?? null,
  });
}