import { Request, Response, NextFunction } from "express";
import fs from "fs";
import path from "path";

const Logger = (req: Request, res: Response, next: NextFunction) => {
    const isoDate = new Date().toISOString();
    const ymdDate = isoDate.substring(0, 10);
    const logDir = path.join(__dirname, "../../logs");

    if (!fs.existsSync(logDir)) {
        fs.mkdirSync(logDir, { recursive: true });
    }

    const logFilePath = path.join(logDir, `requests-${ymdDate}.log`);

    const internalRoute = [
        "/api/v1/view-logs",
        "/logs/files",
        `/logs/requests-${ymdDate}.log`,
        `/logs/combined-${ymdDate}.log`,
        `/logs/errors-${ymdDate}.log`
    ];

    const logRequestDetails = () => {
        const requestBodyForLog = { ...req.body };
        if (requestBodyForLog?.password) {
            requestBodyForLog.password = "*****";
        }

        if (!internalRoute.includes(req.url)) {
            const log = `[${new Date().toISOString()}] Request: ${req.method} ${req.headers.host}${req.url} - Body: ${JSON.stringify(requestBodyForLog)}\n`;
            fs.appendFileSync(logFilePath, log);
        }
    };

    const logResponseDetails = (statusCode: number, bodyStr: string) => {
        let parsedBody: any
        try {
            parsedBody = JSON.parse(bodyStr);
        } catch {
            parsedBody = bodyStr;
        }

        const shouldLog = !parsedBody?.data?.result?.rows;

        if (!internalRoute.includes(req.url)) {
            const log = `[${new Date().toISOString()}] Response: ${statusCode} - Body: ${(shouldLog) ? bodyStr : 'Skipped logging response'}\n\n`;
            fs.appendFileSync(logFilePath, log);
        }
    };

    logRequestDetails();

    const chunks: Buffer[] = [];
    const oldWrite = res.write;
    const oldEnd = res.end;

    res.write = function (chunk: any) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        return oldWrite.apply(res, arguments as any);
    };

    res.end = function (chunk: any) {
        if (chunk) {
            chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
        }

        const bodyStr = Buffer.concat(chunks).toString("utf8");

        logResponseDetails(res.statusCode, bodyStr);

        return oldEnd.apply(res, arguments as any);
    };

    next();
};

export default Logger;
