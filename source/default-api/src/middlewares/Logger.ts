import { Request, Response, NextFunction } from "express";
import fs from "fs";
import path from "path";
import CommonHelper from "@/helpers/CommonHelper";

const sensitiveLogKeys = [
    "password",
    "token",
    "authorization",
    "secret",
    "api_key",
    "apikey",
    "access_token",
    "accesstoken",
    "refresh_token",
    "refreshtoken",
    "client_secret",
    "clientsecret",
    "private_key",
    "privatekey",
];

const maskSensitiveLogData = (
    value: any,
): any => {
    if (Array.isArray(value)) {
        return value.map((item) => maskSensitiveLogData(item));
    }

    if (!value || typeof value !== "object") {
        return value;
    }

    return Object.entries(value).reduce((result: any, [key, item]) => {
        const normalizedKey = key.toLowerCase();
        const isSensitive = sensitiveLogKeys.some((sensitiveKey) =>
            normalizedKey.includes(sensitiveKey),
        );

        result[key] = isSensitive ? "*****" : maskSensitiveLogData(item);
        return result;
    }, {});
};

const omitRowsArrayForLog = (value: any): any => {
    if (Array.isArray(value)) {
        return value.map((item) => omitRowsArrayForLog(item));
    }

    if (!value || typeof value !== "object") {
        return value;
    }

    return Object.entries(value).reduce((result: any, [key, item]) => {
        if (key === "rows" && Array.isArray(item)) {
            return result;
        }

        result[key] = omitRowsArrayForLog(item);

        return result;
    }, {});
};

const Logger = async (req: Request, res: Response, next: NextFunction) => {
    const isoDate = new Date().toISOString();
    const ymdDate = isoDate.substring(0, 10);
    const logDir = path.join(__dirname, "../../logs");
    if (!fs.existsSync(logDir)) {
        fs.mkdirSync(logDir, { recursive: true });
    }
    const logFilePath = path.join(logDir, `requests-${ymdDate}.log`);

    const internalRoute = [
        "/api/logs",
        "/api/logs/file",
        `/api/logs/requests-${ymdDate}.log`,
        `/logs/combined-${ymdDate}.log`,
        `/logs/errors-${ymdDate}.log`,
    ];

    const isInternalRoute = internalRoute.some((route) => req.url.includes(route));
    const shouldOmitRowsFromResponseLog = Boolean(
        req.body &&
        typeof req.body === "object" &&
        !Buffer.isBuffer(req.body) &&
        ("page" in req.body || "limit" in req.body),
    );

    const logRequestDetails = () => {
        const requestBodyForLog = maskSensitiveLogData(req.body);
        return `[${new Date().toISOString()}] Request: ${req.method} IP: ${clientIp} URL: ${req.headers.host}${req.url} - Body: ${JSON.stringify(requestBodyForLog)}`;
    };

    const formatResponseBodyForLog = (responseBody: any) => {
        const contentType = String(res.getHeader("content-type") || "").toLowerCase();
        const isFileResponse = Boolean(res.getHeader("content-disposition"));
        const isHtmlResponse = contentType.includes("text/html");
        const isTextResponse = !contentType || /^(text\/)|json|xml|javascript|x-www-form-urlencoded/.test(contentType);
        const isBufferBody = Buffer.isBuffer(responseBody);
        const isBinaryBody = responseBody instanceof Uint8Array && !isBufferBody;

        if (isFileResponse || isHtmlResponse || !isTextResponse || isBinaryBody) {
            const responseSize = responseBody instanceof Uint8Array
                ? responseBody.byteLength
                : typeof responseBody === "string"
                    ? Buffer.byteLength(responseBody, "utf8")
                    : res.getHeader("content-length");

            return `[response body omitted${responseSize ? `, size=${responseSize}` : ""}${contentType ? `, content-type=${contentType}` : ""}]`;
        }

        const responseText = isBufferBody ? responseBody.toString("utf8") : responseBody;

        if (typeof responseText === "string") {
            if (contentType.includes("json")) {
                try {
                    const responseLogData = maskSensitiveLogData(JSON.parse(responseText));
                    return JSON.stringify(
                        shouldOmitRowsFromResponseLog
                            ? omitRowsArrayForLog(responseLogData)
                            : responseLogData,
                    );
                } catch (error) {
                    return responseText;
                }
            }

            return responseText;
        }

        try {
            const responseLogData = maskSensitiveLogData(responseText);
            return JSON.stringify(
                shouldOmitRowsFromResponseLog
                    ? omitRowsArrayForLog(responseLogData)
                    : responseLogData,
            );
        } catch (error) {
            return String(responseText);
        }
    };

    const logResponseDetails = (statusCode: number, responseBody: any) => {
        if (isInternalRoute) {
            return;
        }

        const log = `\n${requestLog}\n[${new Date().toISOString()}] Response: ${statusCode} - Body: ${formatResponseBodyForLog(responseBody)}\n`;
        fs.appendFile(logFilePath, log, (error) => {
            if (error) {
                console.error("Unable to append request log:", error);
            }
        });
    };

    const clientIp = await CommonHelper.getClientIp(req);
    const requestLog = logRequestDetails();

    const oldEnd = res.end;
    res.end = function (body: any) {
        logResponseDetails(res.statusCode, body);
        return oldEnd.apply(res, arguments as any);
    };

    next();
};

export default Logger;
