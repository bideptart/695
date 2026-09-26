"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
var _a;
Object.defineProperty(exports, "__esModule", { value: true });
exports.performanceElapsed = exports.performanceNow = exports.instrumentAxiosClient = exports.instrumentSequelizePool = exports.createSequelizeBenchmarkLogger = exports.logPerformanceEvent = exports.performanceTelemetryEnabled = void 0;
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
const telemetryEnabled = !["0", "false", "off"].includes(String((_a = process.env.PERFORMANCE_TELEMETRY_ENABLED) !== null && _a !== void 0 ? _a : "true").trim().toLowerCase());
exports.performanceTelemetryEnabled = telemetryEnabled;
const readPositiveNumber = (name, fallback) => {
    const value = Number(process.env[name]);
    return Number.isFinite(value) && value >= 0 ? value : fallback;
};
const elapsedMilliseconds = (startedAt) => Math.round((performance.now() - startedAt) * 10) / 10;
const logPerformanceEvent = (event, details, level = "info") => {
    if (!telemetryEnabled)
        return;
    const payload = JSON.stringify(Object.assign({ event, timestamp: new Date().toISOString() }, details));
    console[level](payload);
};
exports.logPerformanceEvent = logPerformanceEvent;
const getSqlMetadata = (sql) => {
    var _a, _b, _c, _d;
    const normalizedSql = String(sql !== null && sql !== void 0 ? sql : "")
        .replace(/^Executed \([^)]*\):\s*/i, "")
        .replace(/\s+/g, " ")
        .trim();
    const operation = (_c = (_b = (_a = normalizedSql.match(/^([A-Za-z]+)/)) === null || _a === void 0 ? void 0 : _a[1]) === null || _b === void 0 ? void 0 : _b.toUpperCase()) !== null && _c !== void 0 ? _c : "UNKNOWN";
    const tablePatterns = [
        /\bFROM\s+[`"]?([A-Za-z0-9_]+)[`"]?/i,
        /\bINTO\s+[`"]?([A-Za-z0-9_]+)[`"]?/i,
        /\bUPDATE\s+[`"]?([A-Za-z0-9_]+)[`"]?/i,
        /\bTABLE\s+[`"]?([A-Za-z0-9_]+)[`"]?/i,
    ];
    for (const pattern of tablePatterns) {
        const table = (_d = normalizedSql.match(pattern)) === null || _d === void 0 ? void 0 : _d[1];
        if (table)
            return { operation, table };
    }
    return { operation, table: null };
};
const createSequelizeBenchmarkLogger = (database) => (sql, timing) => {
    const durationMs = Number(timing);
    const slowQueryThresholdMs = readPositiveNumber("MYSQL_SLOW_QUERY_MS", 250);
    if (!Number.isFinite(durationMs) || durationMs < slowQueryThresholdMs)
        return;
    const { operation, table } = getSqlMetadata(sql);
    (0, exports.logPerformanceEvent)("mysql_slow_query", {
        database,
        duration_ms: Math.round(durationMs * 10) / 10,
        operation,
        table,
        threshold_ms: slowQueryThresholdMs,
    }, "warn");
};
exports.createSequelizeBenchmarkLogger = createSequelizeBenchmarkLogger;
const instrumentSequelizePool = (sequelize, database) => {
    if (!telemetryEnabled)
        return;
    const poolAcquireStartedAt = new WeakMap();
    const poolWaitThresholdMs = readPositiveNumber("MYSQL_POOL_WAIT_WARN_MS", 100);
    sequelize.addHook("beforePoolAcquire", (options) => {
        poolAcquireStartedAt.set(options, performance.now());
    });
    sequelize.addHook("afterPoolAcquire", (_connection, options) => {
        const startedAt = poolAcquireStartedAt.get(options);
        if (startedAt === undefined)
            return;
        poolAcquireStartedAt.delete(options);
        const durationMs = elapsedMilliseconds(startedAt);
        if (durationMs < poolWaitThresholdMs)
            return;
        (0, exports.logPerformanceEvent)("mysql_pool_wait", {
            database,
            duration_ms: durationMs,
            threshold_ms: poolWaitThresholdMs,
        }, "warn");
    });
};
exports.instrumentSequelizePool = instrumentSequelizePool;
const getRetryCount = (config) => {
    var _a, _b;
    const retryCount = Number((_b = (_a = config === null || config === void 0 ? void 0 : config["axios-retry"]) === null || _a === void 0 ? void 0 : _a.retryCount) !== null && _b !== void 0 ? _b : 0);
    return Number.isFinite(retryCount) ? retryCount : 0;
};
const getRequestPath = (config) => {
    var _a, _b;
    const url = String((_a = config === null || config === void 0 ? void 0 : config.url) !== null && _a !== void 0 ? _a : "").trim();
    if (!url)
        return null;
    try {
        return new URL(url, String((_b = config === null || config === void 0 ? void 0 : config.baseURL) !== null && _b !== void 0 ? _b : "http://internal")).pathname;
    }
    catch (_c) {
        return url.split("?")[0].slice(0, 200);
    }
};
const instrumentAxiosClient = (client, service) => {
    if (!telemetryEnabled)
        return;
    const slowRequestThresholdMs = readPositiveNumber("INTERNAL_HTTP_SLOW_REQUEST_MS", 1000);
    client.interceptors.request.use((config) => {
        var _a;
        (_a = config.__performanceTelemetry) !== null && _a !== void 0 ? _a : (config.__performanceTelemetry = {
            completed: false,
            startedAt: performance.now(),
        });
        return config;
    });
    client.interceptors.response.use((response) => {
        var _a;
        const config = response.config;
        const telemetry = config.__performanceTelemetry;
        if (!telemetry || telemetry.completed)
            return response;
        telemetry.completed = true;
        const durationMs = elapsedMilliseconds(telemetry.startedAt);
        const retryCount = getRetryCount(config);
        if (durationMs >= slowRequestThresholdMs || retryCount > 0) {
            (0, exports.logPerformanceEvent)("internal_http_request", {
                service,
                method: String((_a = config.method) !== null && _a !== void 0 ? _a : "GET").toUpperCase(),
                path: getRequestPath(config),
                duration_ms: durationMs,
                retries: retryCount,
                status: response.status,
                success: true,
            }, durationMs >= slowRequestThresholdMs ? "warn" : "info");
        }
        return response;
    }, (error) => {
        var _a, _b, _c, _d;
        const config = error.config;
        const telemetry = config === null || config === void 0 ? void 0 : config.__performanceTelemetry;
        if (telemetry && !telemetry.completed) {
            telemetry.completed = true;
            (0, exports.logPerformanceEvent)("internal_http_request", {
                service,
                method: String((_a = config === null || config === void 0 ? void 0 : config.method) !== null && _a !== void 0 ? _a : "GET").toUpperCase(),
                path: getRequestPath(config),
                duration_ms: elapsedMilliseconds(telemetry.startedAt),
                retries: getRetryCount(config),
                status: (_c = (_b = error.response) === null || _b === void 0 ? void 0 : _b.status) !== null && _c !== void 0 ? _c : null,
                error_code: (_d = error.code) !== null && _d !== void 0 ? _d : error.name,
                success: false,
            }, "error");
        }
        return Promise.reject(error);
    });
};
exports.instrumentAxiosClient = instrumentAxiosClient;
const performanceNow = () => performance.now();
exports.performanceNow = performanceNow;
const performanceElapsed = (startedAt) => elapsedMilliseconds(startedAt);
exports.performanceElapsed = performanceElapsed;
