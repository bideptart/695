import fs from "fs";
import path from "path";
import { NextFunction, Request, Response } from "express";

const logger = (req: Request, res: Response, next: NextFunction) => {
  const isoDate = new Date().toISOString();
  const ymdDate = isoDate.substring(0, 10);
  const logDir = path.join(__dirname, "../../logs");

  if (!fs.existsSync(logDir)) {
    fs.mkdirSync(logDir, { recursive: true });
  }

  const logFilePath = path.join(logDir, `requests-${ymdDate}.log`);
  const requestBodyForLog = { ...req.body };

  const requestLog = `[${new Date().toISOString()}] Request: ${req.method} ${req.headers.host}${req.url} - Body: ${JSON.stringify(requestBodyForLog)}\n`;
  fs.appendFileSync(logFilePath, requestLog);

  const oldEnd = res.end;
  res.end = function (body: any) {
    const responseLog = `[${new Date().toISOString()}] Response: ${res.statusCode} - Body: ${body}\n\n`;
    fs.appendFileSync(logFilePath, responseLog);
    return oldEnd.apply(res, arguments as any);
  };

  next();
};

export default logger;
