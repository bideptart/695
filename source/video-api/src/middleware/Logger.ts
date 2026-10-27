import { Request, Response, NextFunction } from "express";
import fs from "fs";
import path from "path";

const appendLogAsync = (logFilePath: string, log: string) => {
    fs.appendFile(logFilePath, log, (error) => {
        if (error) {
            console.error("Logger write error:", error?.message || error);
        }
    });
};

const Logger = (req: Request, res: Response, next: NextFunction) => {
    const isoDate = new Date().toISOString();
    const ymdDate = isoDate.substring(0, 10);
    const logDir = path.join(__dirname, "../../logs");
    if (!fs.existsSync(logDir)) {
        fs.mkdirSync(logDir, { recursive: true });
    }
    const logFilePath = path.join(logDir, `requests-${ymdDate}.log`);
    /*MCM_VIDEO_LOG_REDACT_V1 the request log never holds a password, hash, token, PIN or key, and holds addresses masked and bodies as their length; a new file is created 0640 (McmServiceLogRedactV1) */
    return require("@/helpers/McmServiceLogRedactV1").middleware(req, res, next, logFilePath, { async: true });

    // Log request details
    const logRequestDetails = () => {
        const requestBodyForLog = { ...req.body };
        // const requestHeaderForLog = { ...req.headers };

        if (requestBodyForLog?.password) {
            requestBodyForLog.password = "*****";
        }

        /*
        if (requestHeaderForLog?.authorization) { requestHeaderForLog.authorization = '*****'; }
        const log = `[${new Date().toISOString()}] Request: ${req.method} ${req.headers.host}${req.url} - Body: ${JSON.stringify(requestBodyForLog)} - Headers: ${JSON.stringify(requestHeaderForLog)}\n`;
        */

        if (req.url !== "/api/v1/view-logs") {
            const log = `[${new Date().toISOString()}] Request: ${req.method} ${req.headers.host}${req.url} - Body: ${JSON.stringify(requestBodyForLog)}\n`;
            // Problematic: sync disk write blocks the event loop during each request.
            // fs.appendFileSync(logFilePath, log);
            appendLogAsync(logFilePath, log);
        }
    };

    // Log response details
    const logResponseDetails = (statusCode: number, responseBody: string) => {
        if (req.url !== "/api/v1/view-logs") {
            const log = `[${new Date().toISOString()}] Response: ${statusCode} - Body: ${responseBody}\n\n`;
            // Problematic: sync disk write blocks the event loop during each response.
            // fs.appendFileSync(logFilePath, log);
            appendLogAsync(logFilePath, log);
        }
    };

    logRequestDetails();

    let oldEnd = res.end;
    res.end = function (body: any) {
        logResponseDetails(res.statusCode, body);
        return oldEnd.apply(res, arguments as any);
    };

    /*
    const originalSend = res.send;    
    res.send = function (body: any) {
        console.log("originalSend==>", body);
        logResponseDetails(res.statusCode, body);
        
        return originalSend.apply(this, arguments as any);
    };
    */

    next();
};

export default Logger;
