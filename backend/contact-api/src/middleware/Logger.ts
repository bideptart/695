import { ErrorRequestHandler, NextFunction, Request, Response } from "express";
import fs from "fs";
import path from "path";

const LOG_DIR = path.join(__dirname, "../../logs");
const LOG_FILE_PREFIX = "requests-";
const MAX_LOG_LENGTH = 4000;
const SENSITIVE_KEY_PATTERN = /password|authorization|token|secret|cookie|api[-_]?key/i;
type RequestFileInfo = {
    fieldname?: string;
    originalname?: string;
    mimetype?: string;
    size?: number;
};

let activeDate = "";
let activeStream: fs.WriteStream | null = null;

const ensureLogDir = () => {
    if (!fs.existsSync(LOG_DIR)) {
        fs.mkdirSync(LOG_DIR, { recursive: true });
    }
};

const getLogStream = () => {
    const ymdDate = new Date().toISOString().substring(0, 10);
    if (activeStream && activeDate === ymdDate) {
        return activeStream;
    }

    ensureLogDir();

    if (activeStream) {
        activeStream.end();
    }

    activeDate = ymdDate;
    activeStream = fs.createWriteStream(path.join(LOG_DIR, `${LOG_FILE_PREFIX}${ymdDate}.log`), {
        flags: "a",
    });

    activeStream.on("error", (error) => {
        console.error("Request logger stream error:", error);
    });

    return activeStream;
};

const writeLogLine = (message: string) => {
    try {
        getLogStream().write(message);
    } catch (error) {
        console.error("Request logger write error:", error);
    }
};

const truncate = (value: string) => {
    if (value.length <= MAX_LOG_LENGTH) {
        return value;
    }

    return `${value.slice(0, MAX_LOG_LENGTH)}... [truncated ${value.length - MAX_LOG_LENGTH} chars]`;
};

const sanitizeValue = (value: unknown, depth = 0): unknown => {
    if (value === null || value === undefined) {
        return value;
    }

    if (depth > 4) {
        return "[MaxDepth]";
    }

    if (Buffer.isBuffer(value)) {
        return `[Buffer length=${value.length}]`;
    }

    if (Array.isArray(value)) {
        return value.slice(0, 50).map((item) => sanitizeValue(item, depth + 1));
    }

    if (typeof value === "string") {
        return truncate(value);
    }

    if (typeof value !== "object") {
        return value;
    }

    const sanitized: Record<string, unknown> = {};
    for (const [key, nestedValue] of Object.entries(value as Record<string, unknown>)) {
        sanitized[key] = SENSITIVE_KEY_PATTERN.test(key)
            ? "*****"
            : sanitizeValue(nestedValue, depth + 1);
    }

    return sanitized;
};

const safeStringify = (value: unknown) => {
    try {
        return JSON.stringify(sanitizeValue(value));
    } catch (error) {
        return JSON.stringify({
            message: "Unable to serialize log payload",
            error: error instanceof Error ? error.message : String(error),
        });
    }
};

const formatRequestContext = (req: Request) => {
    const requestWithFile = req as Request & { file?: RequestFileInfo };
    const fileInfo = requestWithFile.file
        ? {
            fieldname: requestWithFile.file?.fieldname,
            originalname: requestWithFile.file?.originalname,
            mimetype: requestWithFile.file?.mimetype,
            size: requestWithFile.file?.size,
        }
        : undefined;

    return {
        method: req.method,
        host: req.headers.host,
        url: req.originalUrl || req.url,
        ip: req.ip,
        contentType: req.headers["content-type"],
        companyUuid: req.headers["x-tenant-company_uuid"],
        userUuid: req.headers["x-user-uuid"],
        tenantDbName: req.headers["x-db-name"] ? "*****" : undefined,
        query: req.query,
        params: req.params,
        body: req.body,
        file: fileInfo,
    };
};

const shouldSkipLogging = (req: Request) => req.originalUrl === "/api/v1/view-logs";

const logger = (req: Request, res: Response, next: NextFunction) => {
    if (shouldSkipLogging(req)) {
        return next();
    }

    const startedAt = Date.now();
    let responseBody: unknown;
    let requestCompleted = false;

    const originalJson = res.json.bind(res);
    const originalSend = res.send.bind(res);

    res.json = function (body?: any) {
        responseBody = body;
        return originalJson(body);
    };

    res.send = function (body?: any) {
        if (responseBody === undefined) {
            responseBody = body;
        }
        return originalSend(body);
    };

    const finalizeLog = (eventType: "finish" | "close") => {
        if (requestCompleted) {
            return;
        }

        requestCompleted = true;

        const contentDisposition = `${res.getHeader("Content-Disposition") || ""}`;
        const responsePayload = contentDisposition.includes("attachment")
            ? "Buffer can't logged"
            : responseBody;

        const durationMs = Date.now() - startedAt;
        const requestLog = safeStringify(formatRequestContext(req));
        const responseLog = safeStringify({
            statusCode: res.statusCode,
            durationMs,
            eventType,
            body: responsePayload,
        });

        writeLogLine(`[${new Date().toISOString()}] Request: ${requestLog}\n`);
        writeLogLine(`[${new Date().toISOString()}] Response: ${responseLog}\n\n`);
    };

    res.on("finish", () => finalizeLog("finish"));
    res.on("close", () => finalizeLog("close"));

    next();
};

export const bodyParserErrorLogger: ErrorRequestHandler = (error, req, _res, next) => {
    if (shouldSkipLogging(req)) {
        return next(error);
    }

    const isBodyParseError =
        error instanceof SyntaxError &&
        "body" in error &&
        typeof (error as Error).message === "string";

    if (isBodyParseError) {
        const requestLog = safeStringify({
            method: req.method,
            host: req.headers.host,
            url: req.originalUrl || req.url,
            ip: req.ip,
            contentType: req.headers["content-type"],
        });
        const responseLog = safeStringify({
            statusCode: 400,
            error: (error as Error).message,
        });

        writeLogLine(`[${new Date().toISOString()}] Request: ${requestLog}\n`);
        writeLogLine(`[${new Date().toISOString()}] Response: ${responseLog}\n\n`);
    }

    next(error);
};

export default logger;
