import { Request, Response, NextFunction } from "express";
import fs from "fs";
import path from "path";
/* MCM_FAX_LOG_V1: what this file may write is decided in helpers/requestLogRedaction -
   field names it never knew (otp, the carrier's credentials, a document's address),
   values that are secret whatever they are called, and the address line. Only the text
   written to the log changes: not the request, not the response. */
import { redactLogText, requestBodyForLog as bodyAsLogged, responseBodyForLog as answerAsLogged } from "@/helpers/requestLogRedaction";

const Logger = (req: Request, res: Response, next: NextFunction) => {
    const isoDate = new Date().toISOString();
    const ymdDate = isoDate.substring(0, 10);
    const logDir = path.join(__dirname, "../../logs");
    if (!fs.existsSync(logDir)) {
        fs.mkdirSync(logDir, { recursive: true });
    }
    const logFilePath = path.join(logDir, `requests-${ymdDate}.log`);

    // Log request details
    const logRequestDetails = () => {
        const requestBodyForLog: any = bodyAsLogged(req.body);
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
            fs.appendFileSync(logFilePath, redactLogText(log));
        }
    };

    // Log response details
    const logResponseDetails = (statusCode: number, responseBody: string) => {
        if (req.url !== "/api/v1/view-logs") {
            const log = `[${new Date().toISOString()}] Response: ${statusCode} - Body: ${answerAsLogged(responseBody)}\n\n`;
            fs.appendFileSync(logFilePath, redactLogText(log));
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
