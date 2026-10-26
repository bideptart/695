"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.runDueScheduledReports = exports.liveDeps = exports.isAgentReportType = exports.REPORT_ENDPOINTS = exports.toCsv = exports.periodFor = exports.computeNextRun = void 0;
const axios_1 = __importDefault(require("axios"));
const database_1 = require("../config/database");
const uuid_1 = require("uuid");
const Company_1 = __importDefault(require("../models/Company"));
const emailHelper_1 = require("../helpers/emailHelper");
const CampaignApiService_1 = require("../services/CampaignApiService");
const mediaHelper_1 = require("../helpers/mediaHelper");
const TenantApiService_1 = require("../services/TenantApiService");
const reportSchedule_1 = require("../helpers/reportSchedule");
Object.defineProperty(exports, "computeNextRun", { enumerable: true, get: function () { return reportSchedule_1.computeNextRun; } });
Object.defineProperty(exports, "periodFor", { enumerable: true, get: function () { return reportSchedule_1.periodFor; } });
Object.defineProperty(exports, "toCsv", { enumerable: true, get: function () { return reportSchedule_1.toCsv; } });
const scheduledReportCore_1 = require("../services/scheduledReportCore");
Object.defineProperty(exports, "REPORT_ENDPOINTS", { enumerable: true, get: function () { return scheduledReportCore_1.REPORT_ENDPOINTS; } });
Object.defineProperty(exports, "isAgentReportType", { enumerable: true, get: function () { return scheduledReportCore_1.isAgentReportType; } });
/**
 * Scheduled reports: the cron entry.
 *
 * A company says "email me the queue report every Monday at 7". This runs from
 * default-api's cron, which is the only service with one, and reads each
 * tenant's own `report_schedules` table.
 *
 * Everything that is DECIDED - which service produces a report type, what the
 * request carries, what the mail says, how a failure is recorded, that one
 * company never stops the next - lives in services/scheduledReportCore.ts
 * behind a `deps` object, and is proven in tests/scheduledReport.test.ts with
 * nothing sent. This file is only the wiring of those deps to the real
 * database, services and mailer.
 */
/* Uploads the CSV and returns a link to it. */
const storeCsv = (companyUuid, filename, csv) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b;
    const presigned = yield (0, mediaHelper_1.sendPreAssignedUrl)({
        uuid: companyUuid,
        type: "reports",
        filename,
        contentType: "text/csv",
    });
    const putUrl = (presigned === null || presigned === void 0 ? void 0 : presigned.url) || ((_a = presigned === null || presigned === void 0 ? void 0 : presigned.data) === null || _a === void 0 ? void 0 : _a.url) || (presigned === null || presigned === void 0 ? void 0 : presigned.preassignedUrl);
    if (!putUrl)
        throw new Error("media-api returned no upload URL");
    yield axios_1.default.put(putUrl, csv, { headers: { "Content-Type": "text/csv" } });
    const read = yield (0, mediaHelper_1.mediaUrl)({ uuid: companyUuid, type: "reports", filename });
    return (read === null || read === void 0 ? void 0 : read.url) || ((_b = read === null || read === void 0 ? void 0 : read.data) === null || _b === void 0 ? void 0 : _b.url) || "";
});
const liveDeps = () => ({
    listCompanies: () => __awaiter(void 0, void 0, void 0, function* () { return (yield Company_1.default.findAll({ attributes: ["uuid", "db_name"], raw: true })); }),
    openTenant: (dbName) => {
        const connection = (0, database_1.tenantDb)(dbName);
        return {
            query: (sql, options) => connection.query(sql, options),
            close: () => connection.close(),
        };
    },
    callCampaignApi: (endpoint, method, body, identity) => CampaignApiService_1.CampaignApiService.callCampaignApi(endpoint, method, body, identity),
    callTenantApi: (dbName, endpoint, method, body, identity) => TenantApiService_1.TenantApiService.callTenantApi(dbName, endpoint, method, body, identity),
    storeCsv,
    /*MCM_REPORT_MAIL_V1 the CSV goes to media-api POST /api/v1/upload/url as type "reports" (private, random name); the answer is the sign-in link */
    storeCsv: (companyUuid, filename, csv) => require("./analytics/McmReportMailV1").storeReportCsv(companyUuid, filename, csv),
    sendEmail: (mail) => (0, emailHelper_1.sendEmail)(mail),
    fileSuffix: () => (0, uuid_1.v4)().slice(0, 8),
    /*MCM_GATEWAY_ANALYTICS_V4 the person filter and the webhook check (services/analytics/ScheduleExtras.js) */
    peopleOf: (companyUuid, uuids) => require("./analytics/ScheduleExtras").peopleOf(companyUuid, uuids),
    webhookAllowed: (url) => require("./analytics/ScheduleExtras").webhookAllowed(url),
});
exports.liveDeps = liveDeps;
const runDueScheduledReports = () => __awaiter(void 0, void 0, void 0, function* () {
    yield (0, scheduledReportCore_1.runDue)((0, exports.liveDeps)());
});
exports.runDueScheduledReports = runDueScheduledReports;
