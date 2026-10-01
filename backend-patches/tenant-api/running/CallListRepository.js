"use strict";
// records-lane-installed 20260915-103648
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
var _a;
Object.defineProperty(exports, "__esModule", { value: true });
exports.CallListRepository = void 0;
const database_1 = __importDefault(require("../config/database"));
const CallHistoryModel_1 = require("../models/CallHistoryModel");
const CallHistoryOld_1 = require("../models/CallHistoryOld");
const sequelize_1 = require("sequelize");
const HttpException_1 = require("../exceptions/HttpException");
const NotificationApiService_1 = require("../services/NotificationApiService");
const notificationSettings_1 = require("../helpers/notificationSettings");
// import moment from "moment";
const callHistoryFilter_1 = require("../utils/callHistoryFilter");
const filterHelper_1 = require("../helpers/filterHelper");
const CommonHelper_1 = __importDefault(require("../helpers/CommonHelper"));
const CallHistoryLogsService_1 = require("../services/CallHistoryLogsService");
const DepartmentModel_1 = __importDefault(require("../models/DepartmentModel"));
const moment_timezone_1 = __importDefault(require("moment-timezone"));
// The viewer's calendar day as a UTC window. filter_date.timezone is the IANA
// zone the phone runs in; without it the bare dates are read in the database
// clock, which is what every caller got before 5 Sep 2026.
const __dayWindow = (filterDate) => {
    const tz = String((filterDate && filterDate.timezone) || "").trim();
    const fmt = "YYYY-MM-DD HH:mm:ss";
    if (tz && moment_timezone_1.default.tz.zone(tz)) {
        const from = moment_timezone_1.default.tz(String(filterDate.from), "YYYY-MM-DD", tz);
        const to = moment_timezone_1.default.tz(String(filterDate.to), "YYYY-MM-DD", tz);
        if (from.isValid() && to.isValid()) {
            return [from.startOf("day").utc().format(fmt), to.endOf("day").utc().format(fmt)];
        }
    }
    return [`${filterDate.from} 00:00:00`, `${filterDate.to} 23:59:59`];
};
const IvrModel_1 = require("../models/IvrModel");
const queueSeries_1 = require("../helpers/queueSeries");
class CallListRepository {
    static async getLocalCallList(tenantDbName, request, authUser) {
        try {
            const page = Math.max(Number(request === null || request === void 0 ? void 0 : request.page) || 1, 1);
            const limit = Math.min(Math.max(Number(request === null || request === void 0 ? void 0 : request.limit) || 10, 1), 200);
            const sort = (request === null || request === void 0 ? void 0 : request.sort) || { key: "start_stamp", desc: true };
            const sortOrder = (sort === null || sort === void 0 ? void 0 : sort.desc) === undefined ? "DESC" : (sort === null || sort === void 0 ? void 0 : sort.desc) ? "DESC" : "ASC";
            const filterDate = request.filter_date || {};
            const sequelizeInstance = (0, database_1.default)(tenantDbName);
            const allowedSortColumns = {
                start_stamp: "`start_stamp`",
                caller_id_number: "`caller_id_number`",
                destination_number: "`destination_number`",
                extension: "`extension`",
                status: "`status`",
                duration: "`duration`",
                waitsec: "`waitsec`",
                charge: "`charge`",
                billsec: "`billsectotal`",
                billsectotal: "`billsectotal`",
                chargeTotal: "`chargeTotal`",
                count: "`count`",
            };
            const orderBy = allowedSortColumns[String(sort.key || "start_stamp")] || "`start_stamp`";
            const whereSql = ["direction = :direction", "is_deleted = :isDeleted"];
            const replacements = {
                direction: "local",
                isDeleted: "N",
                limit,
                offset: (page - 1) * limit,
            };
            if ((filterDate === null || filterDate === void 0 ? void 0 : filterDate.from) && (filterDate === null || filterDate === void 0 ? void 0 : filterDate.to)) {
                whereSql.push("start_stamp BETWEEN :fromDate AND :toDate");
                [replacements.fromDate, replacements.toDate] = __dayWindow(filterDate);
            }
            const whereClause = whereSql.join(" AND ");
            const [rows, statsRows] = await Promise.all([
                sequelizeInstance.query(`
                    SELECT
                        id,
                        xml_cdr_uuid,
                        sipcall_id,
                        accountcode,
                        contact_uuid,
                        contact_name,
                        domain_name,
                        recording_file,
                        extension,
                        is_voicemail,
                        did_name,
                        keywords,
                        contact_type,
                        SEC_TO_TIME(COALESCE(billsec, 0)) AS billsec,
                        duration,
                        SUM(COALESCE(billsec, 0)) AS billsectotal,
                        start_stamp,
                        caller_id_number,
                        display_caller_number,
                        caller_destination,
                        destination_number,
                        forward_type,
                        forward_value,
                        forward_name,
                        bridge_uuid,
                        charge,
                        waitsec,
                        call_flow,
                        mos,
                        quality_percentage,
                        jitter_ms,
                        packet_loss_pct,
                        rtp_packets,
                        SUM(COALESCE(charge, 0)) AS chargeTotal,
                        direction,
                        status,
                        transcript_file,
                        members,
                        digits_dialed,
                        seen_at,
                        ai_session_id,
                        ai_agent_id,
                        COUNT(sipcall_id) AS \`count\`
                    FROM call_history
                    WHERE ${whereClause}
                    GROUP BY sipcall_id
                    ORDER BY ${orderBy} ${sortOrder}, id DESC
                    LIMIT :limit OFFSET :offset
                    `, {
                    replacements,
                    type: sequelize_1.QueryTypes.SELECT,
                }),
                sequelizeInstance.query(`
                    SELECT
                        COUNT(*) AS totalItems,
                        COALESCE(SUM(billsectotal), 0) AS totalDuration,
                        COALESCE(SUM(chargeTotal), 0) AS totalCharge
                    FROM (
                        SELECT
                            sipcall_id,
                            SUM(CASE WHEN billsec > 0 THEN COALESCE(billsec, 0) ELSE 0 END) AS billsectotal,
                            SUM(CASE WHEN billsec > 0 THEN COALESCE(charge, 0) ELSE 0 END) AS chargeTotal
                        FROM call_history
                        WHERE ${whereClause}
                        GROUP BY sipcall_id
                    ) AS grouped_calls
                    `, {
                    replacements,
                    type: sequelize_1.QueryTypes.SELECT,
                }),
            ]);
            const stats = (statsRows === null || statsRows === void 0 ? void 0 : statsRows[0]) || {};
            const totalCount = Number(stats.totalItems || 0);
            const totalPages = Math.ceil(totalCount / limit);
            rows.forEach((dataVal) => {
                dataVal.start_stamp_format = dataVal.start_stamp ? new Date(dataVal.start_stamp).toISOString().split("T")[0] : null;
                if (dataVal.recording_file) {
                    dataVal.recording_file_url = `${dataVal.recording_file}`;
                    if (dataVal.transcript_file) {
                        dataVal.transcript_file_url = `${dataVal.transcript_file}`;
                    }
                }
            });
            const data = {
                total_calls: totalCount,
                missed_calls: 0,
                inbound_calls: 0,
                voicemail: 0,
                outbound_calls: 0,
                total_duration: stats.totalDuration || 0,
                total_charge: stats.totalCharge || 0,
            };
            return {
                limit,
                currentPage: page,
                totalItems: totalCount,
                totalPages,
                call_stats: data,
                rows,
            };
        }
        catch (error) {
            console.error("Error fetching local call history: ", error);
            throw new HttpException_1.HttpException(422, `Error fetching local call history: ${error === null || error === void 0 ? void 0 : error.message}`);
        }
    }
    static async getCallListNew(tenantDbName, request, authUser) {
        var _b, _c, _d, _e;
        try {
            const page = (request === null || request === void 0 ? void 0 : request.page) || 1;
            const limit = (request === null || request === void 0 ? void 0 : request.limit) || 10;
            const sort = (request === null || request === void 0 ? void 0 : request.sort) || { key: "start_stamp", desc: true };
            const sortBy = sort.key || "start_stamp";
            const sortOrder = (sort === null || sort === void 0 ? void 0 : sort.desc) === undefined ? "DESC" : (sort === null || sort === void 0 ? void 0 : sort.desc) ? "DESC" : "ASC";
            const search = typeof (request === null || request === void 0 ? void 0 : request.search) === "string" ? request.search.trim() : "";
            const filters = request.filter || [];
            const filterDate = request.filter_date || {};
            const type = request.type || "";
            let direction;
            let typeVoicemail = undefined;
            let extension = undefined;
            const customFilterKeys = ["search", "phone", "contact_name"];
            let parsedPermission = typeof (request === null || request === void 0 ? void 0 : request.permission) === 'string'
                ? JSON.parse(request.permission)
                : typeof (request === null || request === void 0 ? void 0 : request.permission) === 'object'
                    ? request.permission
                    : null;
            let reportCallLogPermission = (_e = (_d = (_c = (_b = parsedPermission === null || parsedPermission === void 0 ? void 0 : parsedPermission.plan_features) === null || _b === void 0 ? void 0 : _b.reports) === null || _c === void 0 ? void 0 : _c.access) === null || _d === void 0 ? void 0 : _d.CALL_LOG) === null || _e === void 0 ? void 0 : _e.call_report_permission;
            const sequelizeInstance = (0, database_1.default)(tenantDbName);
            const CallsHistory = (0, CallHistoryModel_1.initCallsHistoryModel)(sequelizeInstance);
            // Build where conditions
            /* Transfer legs are internal plumbing, not calls anybody made.
               When a live call is transferred the switch dials the target's
               BROWSER, whose SIP contact is a random id like "2mhmb6g9", and
               that leg is written to call_history with context "xfer". Shown
               in the call list it reads as an outbound call to a nonsense
               number - which is exactly what customers were seeing. The real
               call is already logged separately, so hiding these loses
               nothing. */
            /* Hide the switch's internal legs from the call list.
               *
               * When a call rings a person, the switch dials their BROWSER,
               * whose SIP contact is a random id like "2mhmb6g9". Those legs
               * get written to call_history as outbound calls to that id, so
               * the customer saw a list of nonsense "numbers" they never
               * dialled. They appear under several contexts (xfer, public,
               * internal) and several hangup causes (LOSE_RACE,
               * ALLOTTED_TIMEOUT, NO_USER_RESPONSE...), so neither of those
               * is the right thing to filter on.
               *
               * What every one of them has in common is a destination that
               * contains LETTERS. A dialled destination - phone number or
               * extension - is always digits, so anything with a letter in it
               * is machinery, not a call anybody made. The real call is
               * logged separately, so nothing is lost.
               *
               * Null-safe on purpose: a NULL destination fails a REGEXP test
               * in SQL, which would have hidden legitimate rows too. */
            let where = {
                direction: { [sequelize_1.Op.ne]: "local" },
                is_deleted: "N",
                context: { [sequelize_1.Op.ne]: "xfer" },
                [sequelize_1.Op.or]: [
                    { destination_number: { [sequelize_1.Op.notRegexp]: "[a-zA-Z]" } },
                    { destination_number: { [sequelize_1.Op.is]: null } },
                ],
            };
            // Parse filters for direction, typeVoicemail, extension
            filters.forEach(filter => {
                if (filter.key === "direction") {
                    if (filter.value === "Inbound")
                        direction = "Inbound";
                    if (filter.value === "Outbound" || filter.value === "Missed")
                        direction = filter.value;
                    if (filter.value === "Voicemail") {
                        direction = "Inbound";
                        typeVoicemail = 1;
                    }
                }
                else if (filter.key === "status" && filter.value) {
                    if (filter.value === "ANSWERED" || filter.value === "SUCCESS") {
                        where.status = { [sequelize_1.Op.in]: ["ANSWERED", "SUCCESS"] };
                    }
                    else {
                        where.status = filter.value;
                    }
                    if (filter.value === "Voicemail") {
                        typeVoicemail = 1;
                    }
                }
                else if (filter.key === "extension" && filter.value && Array.isArray(filter.value)) {
                    extension = filter.value.map(Number);
                }
                else if (filter.key &&
                    !customFilterKeys.includes(filter.key) &&
                    filter.value !== undefined &&
                    filter.value !== null &&
                    filter.value !== "") {
                    where[filter.key] = filter.value;
                }
            });
            /* resolveCallLogScope reads call_report_permission from BOTH the
               built-in and the custom-role path, and falls back to "own" when
               it finds neither. The role-name tests that used to be here
               ("Agent" / "InvitedAgent" / "AgencyStaff") never matched: role
               names are upper-case. Between them, a custom-role holder hit no
               branch and the query ran unfiltered over the whole tenant. */
            if ((0, callHistoryFilter_1.resolveCallLogScope)(parsedPermission, authUser) === "own") {
                where = Object.assign(Object.assign({}, where), { [sequelize_1.Op.or]: (0, callHistoryFilter_1.ownCallsOnly)(authUser === null || authUser === void 0 ? void 0 : authUser.extension) });
            }
            /*MCM_RECORDING_SCOPE_V1*/
            /* The queue tier the two-value scope above cannot express: a
               supervisor reaches their contact centres' calls AND their own.
               Applied to the WHERE, not to the page that comes back. */
            {
                const mcmScope = require("../utils/tenantRecordingScope");
                const mcmCaller = mcmScope.callerFromUser(authUser);
                const mcmReach = (authUser && authUser.queueReach) || { unresolved: true, queues: [] };
                const mcmWhere = mcmScope.listWhereFor(mcmCaller, mcmReach, sequelize_1);
                const mcmEnforcing = mcmScope.scope.scopeMode(process.env) === "enforce";
                if (mcmWhere !== null) {
                    if (!mcmEnforcing) {
                        console.warn("recordingScope: report mode, would have narrowed " + JSON.stringify(mcmScope.listScopeSummary(mcmCaller, mcmReach)));
                    }
                    else if (mcmWhere === "none") {
                        where = { [sequelize_1.Op.and]: [where, (0, sequelize_1.literal)("1 = 0")] };
                    }
                    else {
                        where = { [sequelize_1.Op.and]: [where, { [sequelize_1.Op.or]: mcmWhere }] };
                    }
                }
            }
            if (search) {
                where = {
                    [sequelize_1.Op.and]: [
                        where,
                        {
                            [sequelize_1.Op.or]: [
                                { contact_name: { [sequelize_1.Op.like]: `%${search}%` } },
                                { caller_id_number: { [sequelize_1.Op.like]: `%${search}%` } },
                                { caller_destination: { [sequelize_1.Op.like]: `%${search}%` } },
                                { destination_number: { [sequelize_1.Op.like]: `%${search}%` } },
                                { extension: { [sequelize_1.Op.like]: `%${search}%` } },
                            ],
                        },
                    ],
                };
            }
            const phoneFilter = filters.find(f => f.key === "phone" && f.value);
            if (phoneFilter) {
                const rawValue = String(phoneFilter.value);
                const clean = rawValue.replace(/\D/g, "");
                if (!clean)
                    return null;
                const searchFormats = [clean, `+${clean}`];
                where = {
                    [sequelize_1.Op.and]: [
                        where,
                        {
                            [sequelize_1.Op.or]: [
                                { caller_id_number: { [sequelize_1.Op.in]: searchFormats } },
                                { caller_destination: { [sequelize_1.Op.in]: searchFormats } },
                                { destination_number: { [sequelize_1.Op.in]: searchFormats } },
                                { extension: { [sequelize_1.Op.in]: searchFormats } },
                            ],
                        },
                    ],
                };
            }
            const contactNameFilter = filters.find(f => f.key === "contact_name" && f.value);
            if (contactNameFilter) {
                const contactName = String(contactNameFilter.value).trim();
                if (contactName) {
                    where.contact_name = { [sequelize_1.Op.like]: `%${contactName}%` };
                }
            }
            // Direction / Voicemail / Missed filter
            const directionFilter = filters.find(f => f.key === "direction");
            if ((directionFilter === null || directionFilter === void 0 ? void 0 : directionFilter.value) === "Missed") {
                where = {
                    [sequelize_1.Op.and]: [
                        where,
                        sequelize_1.Sequelize.where((0, sequelize_1.literal)(`IF(status IN ('BLOCKED','SPAM'), 'Blocked', IF(billsec=0 AND direction='Inbound' AND is_voicemail=0 AND UPPER(COALESCE(status,'')) IN ('NO_ANSWER','CANCEL','ORIGINATOR_CANCEL'), 'Missed', direction))`), "Missed"),
                    ],
                };
            }
            else if ((directionFilter === null || directionFilter === void 0 ? void 0 : directionFilter.value) === "Blocked") {
                /* Directory > Blocked stopped these; the loader files them as BLOCKED / SPAM. */
                where = { [sequelize_1.Op.and]: [where, { status: { [sequelize_1.Op.in]: ["BLOCKED", "SPAM"] } }] };
            }
            else if ((directionFilter === null || directionFilter === void 0 ? void 0 : directionFilter.value) === "Voicemail") {
                where.is_voicemail = 1;
                where.direction = "Inbound";
            }
            else if ((directionFilter === null || directionFilter === void 0 ? void 0 : directionFilter.value) === "Outbound") {
                where.direction = "Outbound";
            }
            else if ((directionFilter === null || directionFilter === void 0 ? void 0 : directionFilter.value) === "Inbound") {
                where.direction = "Inbound";
            }
            // Type filters
            if (type !== "total") {
                if (typeVoicemail === 0)
                    where.is_voicemail = 0;
                if (type === "voicemail") {
                    // is_voicemail is the whole test. Requiring direction
                    // "Inbound" as well hid every voicemail left by a
                    // colleague, because an internal call is logged Outbound.
                    where.is_voicemail = 1;
                }
                if (type === "recording") {
                    where.is_voicemail = 0;
                    where.recording_file = { [sequelize_1.Op.and]: [{ [sequelize_1.Op.ne]: null }, { [sequelize_1.Op.ne]: "" }] };
                }
            }
            // Extension filter
            if (extension === null || extension === void 0 ? void 0 : extension.length)
                where.extension = { [sequelize_1.Op.in]: extension };
            // Date filter
            if ((filterDate === null || filterDate === void 0 ? void 0 : filterDate.from) && (filterDate === null || filterDate === void 0 ? void 0 : filterDate.to)) {
                where.start_stamp = { [sequelize_1.Op.between]: __dayWindow(filterDate) };
            }
            const callHistoryQuery = {
                attributes: [
                    "id", "xml_cdr_uuid", "sipcall_id", "accountcode", "contact_uuid", "contact_name",
                    "domain_name", "recording_file", "extension", "is_voicemail", "did_name", "crm",
                    "keywords", "contact_type",
                    [(0, sequelize_1.fn)("SEC_TO_TIME", (0, sequelize_1.col)("billsec")), "billsec"],
                    "duration",
                    [(0, sequelize_1.literal)(`SUM(billsec)`), "billsectotal"],
                    [(0, sequelize_1.literal)("MAX(CASE WHEN waitsec REGEXP '^[0-9]+$' THEN CAST(waitsec AS UNSIGNED) END)"), "waitsec"],
                    [(0, sequelize_1.literal)("MAX(is_missed)"), "is_missed"],
                    "start_stamp", "answer_stamp", "end_stamp", "hangup_cause",
                    "caller_id_number", "display_caller_number", "caller_destination", "destination_number",
                    "forward_type", "forward_value", "forward_name", "sipcall_id", "bridge_uuid",
                    "charge",
                    [(0, sequelize_1.literal)(`SUM(charge)`), "chargeTotal"],
                    [(0, sequelize_1.literal)(`if(status IN ('BLOCKED','SPAM'), 'Blocked', if(billsec=0 AND direction='Inbound' AND is_voicemail=0, 'Missed', direction))`), "direction"],
                    "status", "campaign_type", "campaign_number_uuid",
                    "transcript_file", "members", "digits_dialed", "seen_at",
                    "ai_session_id", "ai_agent_id",
                    /*MCM_CALL_QUALITY_COLS*/ /* worst leg in the group, the ingest's own merge rule */
                    [(0, sequelize_1.literal)(`MIN(mos)`), "mos"],
                    [(0, sequelize_1.literal)(`MIN(quality_percentage)`), "quality_percentage"],
                    [(0, sequelize_1.literal)(`MAX(jitter_ms)`), "jitter_ms"],
                    [(0, sequelize_1.literal)(`MAX(packet_loss_pct)`), "packet_loss_pct"],
                    "sentiment", "sentiment_score",
                    [(0, sequelize_1.literal)(`COUNT(sipcall_id)`), "count"],
                ],
                where,
                limit,
                offset: (page - 1) * limit,
                order: [[sortBy, sortOrder]],
                group: ["sipcall_id"],
                distinct: true,
            };
            /*MCM_VOICEMAIL_SCOPE_V1*/
            /* Voicemail lists are narrowed to the mailboxes this caller may
               hear. In the WHERE, before the query runs - a page filtered
               afterwards counts wrong and has already been sent. */
            try {
                const mcmVm = require("../utils/tenantVoicemailScope");
                const mcmVmWhere = callHistoryQuery && callHistoryQuery.where;
                const mcmIsVm = mcmVmWhere && String(mcmVmWhere.is_voicemail) === "1";
                if (mcmIsVm) {
                    const mcmVmCaller = mcmVm.callerFrom(authUser);
                    const mcmVmGroups = await sequelizeInstance.query("SELECT uuid, extension, members, manager FROM ring_groups", { type: sequelize_1.QueryTypes.SELECT }).catch(() => null);
                    const mcmVmReach = mcmVm.reachFromGroups(mcmVmGroups, mcmVmCaller);
                    const mcmVmNarrow = mcmVm.listWhereFor(mcmVmCaller, mcmVmReach, sequelize_1.Op);
                    const mcmVmEnforce = String(process.env.VOICEMAIL_SCOPE_ENFORCE || "").trim().toLowerCase() === "enforce";
                    if (mcmVmNarrow !== null) {
                        if (!mcmVmEnforce) {
                            console.warn("voicemailScope: report mode, would have narrowed " + JSON.stringify({ user: mcmVmCaller.uuid, reach: mcmVmReach.unresolved ? "unresolved" : mcmVmReach.mailboxes.length }));
                        }
                        else if (mcmVmNarrow === "none") {
                            callHistoryQuery.where = { [sequelize_1.Op.and]: [mcmVmWhere, (0, sequelize_1.literal)("1 = 0")] };
                        }
                        else {
                            callHistoryQuery.where = { [sequelize_1.Op.and]: [mcmVmWhere, mcmVmNarrow] };
                        }
                    }
                }
            }
            catch (mcmVmError) {
                /* A narrowing that cannot be built must not widen the list. In
                   report mode it is only written down, exactly as above. */
                if (String(process.env.VOICEMAIL_SCOPE_ENFORCE || "").trim().toLowerCase() === "enforce") {
                    callHistoryQuery.where = { [sequelize_1.Op.and]: [callHistoryQuery.where, (0, sequelize_1.literal)("1 = 0")] };
                }
                console.warn("voicemailScope: narrowing failed: " + (mcmVmError && mcmVmError.message));
            }
            const { rows, count } = await CallsHistory.findAndCountAll(callHistoryQuery);
            delete callHistoryQuery.limit;
            delete callHistoryQuery.offset;
            const queryGenerator = sequelizeInstance.getQueryInterface().queryGenerator;
            // Generate WHERE clause using Sequelize's query generator
            // This method properly escapes and parameterizes values from the where object
            const whereSQL = queryGenerator.getWhereConditions(callHistoryQuery.where, 'call_history');
            // Build query with proper WHERE clause handling
            // Note: getWhereConditions() returns SQL that's already properly escaped by Sequelize
            // However, to be extra safe, we ensure the whereSQL is not empty and use it directly
            // since it's generated from a Sequelize where object (not user input directly)
            const whereClause = whereSQL || '1=1';
            const [counts] = await sequelizeInstance.query(`SELECT
                COUNT(*) AS total,
                SUM(CASE
                    WHEN direction = 'Inbound' AND is_voicemail = 0 AND billsec = 0 AND status NOT IN ('BLOCKED','SPAM')
                    THEN 1 ELSE 0
                END) AS missed,
                SUM(CASE
                    WHEN status IN ('BLOCKED','SPAM')
                    THEN 1 ELSE 0
                END) AS blocked,
                SUM(CASE
                    WHEN direction = 'Inbound' AND is_voicemail = 0 AND billsec > 0
                    THEN 1 ELSE 0
                END) AS inbound,
                SUM(CASE
                    WHEN direction = 'Inbound' AND is_voicemail = 1
                    THEN 1 ELSE 0
                END) AS voicemail,
                SUM(CASE
                    WHEN direction = 'Outbound'
                    THEN 1 ELSE 0
                END) AS outbound
                FROM (
                SELECT
            sipcall_id,
            direction,
            billsec,
            is_voicemail,
            status
            FROM call_history
            WHERE ${whereClause}
            GROUP BY sipcall_id
            ) AS grouped_calls`, {
                type: sequelize_1.QueryTypes.SELECT,
                // Security Note: whereSQL is generated by Sequelize's query generator from a Sequelize where object
                // The where object is built using Sequelize operators (Op.like, Op.eq, etc.) which properly escape values
                // This is safe because user input goes through Sequelize's ORM methods, not direct SQL construction
            });
            const totalResult = await CallsHistory.findOne({
                attributes: [
                    [(0, sequelize_1.fn)("SUM", (0, sequelize_1.col)("billsec")), "totalDuration"],
                    [(0, sequelize_1.fn)("SUM", (0, sequelize_1.col)("charge")), "totalCharge"],
                ],
                where: Object.assign(Object.assign({}, where), { billsec: { [sequelize_1.Op.gt]: 0 } }),
            });
            const totalDuration = (totalResult === null || totalResult === void 0 ? void 0 : totalResult.get("totalDuration")) || 0;
            const totalCharge = (totalResult === null || totalResult === void 0 ? void 0 : totalResult.get("totalCharge")) || 0;
            const data = {
                total_calls: parseInt(counts.total),
                missed_calls: parseInt(counts.missed),
                blocked_calls: parseInt(counts.blocked || 0),
                inbound_calls: parseInt(counts.inbound),
                voicemail: parseInt(counts.voicemail),
                outbound_calls: parseInt(counts.outbound),
                total_duration: totalDuration,
                total_charge: totalCharge
            };
            // const [counts] = await CallsHistory.findAll({
            //     attributes: [
            //         [Sequelize.literal(`COUNT(DISTINCT sipcall_id)`), 'total'],
            //         [Sequelize.literal(`COUNT(DISTINCT CASE WHEN (bridge_uuid IS NULL OR bridge_uuid = '') AND direction = 'Inbound' AND is_voicemail = 0 THEN sipcall_id END)`), 'missed'],
            //         [Sequelize.literal(`COUNT(DISTINCT CASE WHEN direction = 'Inbound' AND is_voicemail = 0 AND bridge_uuid IS NOT NULL AND bridge_uuid != '' THEN sipcall_id END)`), 'inbound'],
            //         [Sequelize.literal(`COUNT(DISTINCT CASE WHEN direction = 'Inbound' AND is_voicemail = 1 THEN sipcall_id END)`), 'voicemail'],
            //         [Sequelize.literal(`COUNT(DISTINCT CASE WHEN direction = 'Outbound' THEN sipcall_id END)`), 'outbound']
            //     ],
            //     where: callHistoryQuery.where,
            //     raw: true
            // }) as unknown as [{
            //     total: string,
            //     missed: string,
            //     inbound: string,
            //     voicemail: string,
            //     outbound: string
            // }];
            let totalCount = 0;
            if (Array.isArray(count)) {
                totalCount = (count === null || count === void 0 ? void 0 : count.length) ? count === null || count === void 0 ? void 0 : count.length : 0;
            }
            const totalPages = Math.ceil(totalCount / limit);
            rows.forEach((dataVal) => {
                dataVal.setDataValue("via_did", dataVal.direction === "Inbound" || dataVal.direction === "Missed" ? dataVal.caller_destination : dataVal.caller_id_number);
                dataVal.caller_id_number = dataVal.direction === "Outbound" ? dataVal.extension : dataVal.caller_id_number;
                dataVal.setDataValue("start_stamp_format", dataVal.start_stamp ? new Date(dataVal.start_stamp).toISOString().split("T")[0] : null);
                dataVal.setDataValue("crm_key", dataVal.crm || null);
                if (dataVal.recording_file) {
                    dataVal.setDataValue("recording_file_url", `${dataVal.recording_file}`);
                    if (dataVal.transcript_file) {
                        dataVal.setDataValue("transcript_file_url", `${dataVal.transcript_file}`);
                    }
                }
            });
            return {
                limit,
                currentPage: page,
                totalItems: totalCount,
                totalPages,
                call_stats: data,
                rows,
            };
        }
        catch (error) {
            console.error("Error fetching call history: ", error);
            throw new HttpException_1.HttpException(422, `Error fetching call history: ${error === null || error === void 0 ? void 0 : error.message}`);
        }
    }
    static async lookupExtensionName(companyUuid, extension) {
        // The other party's name for a Local (extension-to-extension) row.
        // `users` lives only in the shared main database, keyed by
        // company_uuid + extension - never in the tenant's own database - so
        // this always queries process.env.DB_NAME, not tenantDbName.
        if (!extension || !companyUuid)
            return null;
        try {
            const mainDb = (0, database_1.default)(process.env.DB_NAME);
            const rows = await mainDb.query("SELECT CONCAT(first_name, ' ', last_name) AS name FROM users WHERE company_uuid = :companyUuid AND extension = :extension AND status = 'ACTIVE' AND deleted_at IS NULL LIMIT 1", { replacements: { companyUuid, extension: String(extension) }, type: sequelize_1.QueryTypes.SELECT });
            const name = rows && rows[0] && rows[0].name;
            return name ? String(name).trim() : null;
        }
        catch (e) {
            console.error("extension name lookup error", extension, e);
            return null;
        }
    }
    static async formatPhoneCallRow(dataVal, authUser) {
        const formattedRow = typeof (dataVal === null || dataVal === void 0 ? void 0 : dataVal.get) === "function" ? dataVal.get({ plain: true }) : Object.assign({}, dataVal);
        formattedRow.via_did = formattedRow.direction === "Inbound" || formattedRow.direction === "Missed"
            ? formattedRow.caller_destination
            : formattedRow.caller_id_number;
        formattedRow.caller_id_number = formattedRow.direction === "Outbound"
            ? formattedRow.extension
            : formattedRow.caller_id_number;
        formattedRow.start_stamp_format = formattedRow.start_stamp
            ? new Date(formattedRow.start_stamp).toISOString().split("T")[0]
            : null;
        formattedRow.crm_key = formattedRow.crm || null;
        if (formattedRow.recording_file) {
            formattedRow.recording_file_url = `${formattedRow.recording_file}`;
            if (formattedRow.transcript_file) {
                formattedRow.transcript_file_url = `${formattedRow.transcript_file}`;
            }
        }
        // A Local row is one shared record for both parties on the call - the
        // stored direction/contact_name describe whoever PLACED it, which is
        // right for the receiving viewer but backwards for the caller viewing
        // their own outbound history. Recompute both relative to whoever is
        // actually asking, instead of forwarding the same stored values to
        // both sides of the same call.
        if (formattedRow.direction === "Local" && (authUser === null || authUser === void 0 ? void 0 : authUser.extension)) {
            const isCallerView = String(formattedRow.extension) === String(authUser.extension);
            formattedRow.direction = isCallerView ? "Outbound" : "Inbound";
            if (isCallerView) {
                const calleeName = await _a.lookupExtensionName(authUser.companyUuid, formattedRow.destination_number);
                if (calleeName)
                    formattedRow.contact_name = calleeName;
            }
            // else: the viewer received the call - contact_name already holds
            // the caller's real name from ingest, nothing to recompute.
        }
        return formattedRow;
    }
    static async getPhoneCallList(tenantDbName, request, authUser) {
        var _b, _c, _d, _e;
        try {
            const page = (request === null || request === void 0 ? void 0 : request.page) || 1;
            const limit = (request === null || request === void 0 ? void 0 : request.limit) || 10;
            const sort = (request === null || request === void 0 ? void 0 : request.sort) || { key: "start_stamp", desc: true };
            const sortBy = sort.key || "start_stamp";
            const sortOrder = (sort === null || sort === void 0 ? void 0 : sort.desc) === undefined ? "DESC" : (sort === null || sort === void 0 ? void 0 : sort.desc) ? "DESC" : "ASC";
            const search = typeof (request === null || request === void 0 ? void 0 : request.search) === "string" ? request.search.trim() : "";
            const filters = request.filter || [];
            const filterDate = request.filter_date || {};
            const type = request.type || "";
            let direction;
            let typeVoicemail = undefined;
            let extension = undefined;
            const customFilterKeys = ["search", "phone", "contact_name"];
            let parsedPermission = typeof (request === null || request === void 0 ? void 0 : request.permission) === 'string'
                ? JSON.parse(request.permission)
                : typeof (request === null || request === void 0 ? void 0 : request.permission) === 'object'
                    ? request.permission
                    : null;
            let reportCallLogPermission = (_e = (_d = (_c = (_b = parsedPermission === null || parsedPermission === void 0 ? void 0 : parsedPermission.plan_features) === null || _b === void 0 ? void 0 : _b.reports) === null || _c === void 0 ? void 0 : _c.access) === null || _d === void 0 ? void 0 : _d.CALL_LOG) === null || _e === void 0 ? void 0 : _e.call_report_permission;
            const sequelizeInstance = (0, database_1.default)(tenantDbName);
            const CallsHistory = (0, CallHistoryModel_1.initCallsHistoryModel)(sequelizeInstance);
            /* Activity -> Phone -> Call History shows internal
               (extension-to-extension) calls alongside external ones. They were
               excluded here, which is why extension calls appeared to be missing
               from the screen entirely - they are only reachable through
               report/local-call-list. getCallListNew (the CDR report) still
               excludes them; change that separately if the same is wanted there. */
            let where = { is_deleted: "N" };
            filters.forEach(filter => {
                if (filter.key === "direction") {
                    if (filter.value === "Inbound")
                        direction = "Inbound";
                    if (filter.value === "Outbound" || filter.value === "Missed")
                        direction = filter.value;
                    if (filter.value === "Voicemail") {
                        direction = "Inbound";
                        typeVoicemail = 1;
                    }
                }
                else if (filter.key === "status" && filter.value) {
                    if (filter.value === "ANSWERED" || filter.value === "SUCCESS") {
                        where.status = { [sequelize_1.Op.in]: ["ANSWERED", "SUCCESS"] };
                    }
                    else {
                        where.status = filter.value;
                    }
                    if (filter.value === "Voicemail") {
                        typeVoicemail = 1;
                    }
                }
                else if (filter.key === "extension" && filter.value && Array.isArray(filter.value)) {
                    extension = filter.value.map(Number);
                }
                else if (filter.key &&
                    !customFilterKeys.includes(filter.key) &&
                    filter.value !== undefined &&
                    filter.value !== null &&
                    filter.value !== "") {
                    where[filter.key] = filter.value;
                }
            });
            /* resolveCallLogScope reads call_report_permission from BOTH the
               built-in and the custom-role path, and falls back to "own" when
               it finds neither. The role-name tests that used to be here
               ("Agent" / "InvitedAgent" / "AgencyStaff") never matched: role
               names are upper-case. Between them, a custom-role holder hit no
               branch and the query ran unfiltered over the whole tenant. */
            if ((request && request.self_only === true) || (0, callHistoryFilter_1.resolveCallLogScope)(parsedPermission, authUser) === "own") {
                where = Object.assign(Object.assign({}, where), { [sequelize_1.Op.or]: (0, callHistoryFilter_1.ownCallsOnly)(authUser === null || authUser === void 0 ? void 0 : authUser.extension) });
            }
            /*MCM_RECORDING_SCOPE_V1*/
            /* The queue tier the two-value scope above cannot express: a
               supervisor reaches their contact centres' calls AND their own.
               Applied to the WHERE, not to the page that comes back. */
            {
                const mcmScope = require("../utils/tenantRecordingScope");
                const mcmCaller = mcmScope.callerFromUser(authUser);
                const mcmReach = (authUser && authUser.queueReach) || { unresolved: true, queues: [] };
                const mcmWhere = mcmScope.listWhereFor(mcmCaller, mcmReach, sequelize_1);
                const mcmEnforcing = mcmScope.scope.scopeMode(process.env) === "enforce";
                if (mcmWhere !== null) {
                    if (!mcmEnforcing) {
                        console.warn("recordingScope: report mode, would have narrowed " + JSON.stringify(mcmScope.listScopeSummary(mcmCaller, mcmReach)));
                    }
                    else if (mcmWhere === "none") {
                        where = { [sequelize_1.Op.and]: [where, (0, sequelize_1.literal)("1 = 0")] };
                    }
                    else {
                        where = { [sequelize_1.Op.and]: [where, { [sequelize_1.Op.or]: mcmWhere }] };
                    }
                }
            }
            if (search) {
                where = {
                    [sequelize_1.Op.and]: [
                        where,
                        {
                            [sequelize_1.Op.or]: [
                                { contact_name: { [sequelize_1.Op.like]: `%${search}%` } },
                                { caller_id_number: { [sequelize_1.Op.like]: `%${search}%` } },
                                { caller_destination: { [sequelize_1.Op.like]: `%${search}%` } },
                                { destination_number: { [sequelize_1.Op.like]: `%${search}%` } },
                                { extension: { [sequelize_1.Op.like]: `%${search}%` } },
                            ],
                        },
                    ],
                };
            }
            const phoneFilter = filters.find(f => f.key === "phone" && f.value);
            if (phoneFilter) {
                const rawValue = String(phoneFilter.value);
                const clean = rawValue.replace(/\D/g, "");
                if (!clean)
                    return null;
                const searchFormats = [clean, `+${clean}`];
                where = {
                    [sequelize_1.Op.and]: [
                        where,
                        {
                            [sequelize_1.Op.or]: [
                                { caller_id_number: { [sequelize_1.Op.in]: searchFormats } },
                                { caller_destination: { [sequelize_1.Op.in]: searchFormats } },
                                { destination_number: { [sequelize_1.Op.in]: searchFormats } },
                                { extension: { [sequelize_1.Op.in]: searchFormats } },
                            ],
                        },
                    ],
                };
            }
            const contactNameFilter = filters.find(f => f.key === "contact_name" && f.value);
            if (contactNameFilter) {
                const contactName = String(contactNameFilter.value).trim();
                if (contactName) {
                    where.contact_name = { [sequelize_1.Op.like]: `%${contactName}%` };
                }
            }
            const directionFilter = filters.find(f => f.key === "direction");
            if ((directionFilter === null || directionFilter === void 0 ? void 0 : directionFilter.value) === "Missed") {
                where = {
                    [sequelize_1.Op.and]: [
                        where,
                        sequelize_1.Sequelize.where((0, sequelize_1.literal)(`IF(status IN ('BLOCKED','SPAM'), 'Blocked', IF(billsec=0 AND direction='Inbound' AND is_voicemail=0 AND UPPER(COALESCE(status,'')) IN ('NO_ANSWER','CANCEL','ORIGINATOR_CANCEL'), 'Missed', direction))`), "Missed"),
                    ],
                };
            }
            else if ((directionFilter === null || directionFilter === void 0 ? void 0 : directionFilter.value) === "Blocked") {
                /* Directory > Blocked stopped these; the loader files them as BLOCKED / SPAM. */
                where = { [sequelize_1.Op.and]: [where, { status: { [sequelize_1.Op.in]: ["BLOCKED", "SPAM"] } }] };
            }
            else if ((directionFilter === null || directionFilter === void 0 ? void 0 : directionFilter.value) === "Voicemail") {
                where.is_voicemail = 1;
                where.direction = "Inbound";
            }
            else if ((directionFilter === null || directionFilter === void 0 ? void 0 : directionFilter.value) === "Outbound") {
                where.direction = "Outbound";
            }
            else if ((directionFilter === null || directionFilter === void 0 ? void 0 : directionFilter.value) === "Inbound") {
                where.direction = "Inbound";
            }
            if (type !== "total") {
                if (typeVoicemail === 0)
                    where.is_voicemail = 0;
                if (type === "voicemail") {
                    // is_voicemail is the whole test. Requiring direction
                    // "Inbound" as well hid every voicemail left by a
                    // colleague, because an internal call is logged Outbound.
                    where.is_voicemail = 1;
                }
                if (type === "recording") {
                    where.is_voicemail = 0;
                    where.recording_file = { [sequelize_1.Op.and]: [{ [sequelize_1.Op.ne]: null }, { [sequelize_1.Op.ne]: "" }] };
                }
            }
            if (extension === null || extension === void 0 ? void 0 : extension.length)
                where.extension = { [sequelize_1.Op.in]: extension };
            if ((filterDate === null || filterDate === void 0 ? void 0 : filterDate.from) && (filterDate === null || filterDate === void 0 ? void 0 : filterDate.to)) {
                where.start_stamp = { [sequelize_1.Op.between]: __dayWindow(filterDate) };
            }
            else {
                const utcToday = new Date().toISOString().slice(0, 10);
                where.start_stamp = { [sequelize_1.Op.between]: [`${utcToday} 00:00:00`, `${utcToday} 23:59:59`] };
            }
            /* Call History threads a conversation by "the other party". For an
               external call that is display_caller_number. An internal
               (extension-to-extension) call has no single other party on the row -
               which extension is "the other one" depends on who is looking - so
               those thread on the normalised PAIR instead, putting 8284 -> 2000
               and 2000 -> 8284 into the same thread. Grouping them on
               display_caller_number alone collapsed every call a person placed,
               to whomever, into one row. */
            const threadKeyExpr = "CASE WHEN direction = 'Local' THEN CONCAT_WS('|', "
                + "LEAST(COALESCE(caller_id_number,''), COALESCE(destination_number,'')), "
                + "GREATEST(COALESCE(caller_id_number,''), COALESCE(destination_number,''))) "
                + "ELSE display_caller_number END";
            const missedDirectionExpr = "if(status IN ('BLOCKED','SPAM'), 'Blocked', "
                + "if(billsec=0 AND direction='Inbound' AND is_voicemail=0 "
                + "AND UPPER(COALESCE(status,'')) IN ('NO_ANSWER','CANCEL','ORIGINATOR_CANCEL'), "
                + "'Missed', direction))";
            const callHistoryQuery = {
                attributes: [
                    "id", "xml_cdr_uuid", "sipcall_id", "accountcode", "contact_uuid", "contact_name",
                    "domain_name", "recording_file", "extension", "is_voicemail", "did_name", "crm",
                    "keywords", "contact_type",
                    [(0, sequelize_1.fn)("SEC_TO_TIME", (0, sequelize_1.col)("billsec")), "billsec"],
                    "duration",
                    [(0, sequelize_1.literal)(`SUM(billsec)`), "billsectotal"],
                    "start_stamp", "answer_stamp", "end_stamp", "hangup_cause",
                    "caller_id_number", "display_caller_number", "caller_destination", "destination_number",
                    "forward_type", "forward_value", "forward_name", "sipcall_id", "bridge_uuid",
                    "charge",
                    [(0, sequelize_1.literal)(`SUM(charge)`), "chargeTotal"],
                    [(0, sequelize_1.literal)(missedDirectionExpr), "direction"],
                    "status", "campaign_type", "campaign_number_uuid",
                    "transcript_file", "members", "digits_dialed", "seen_at",
                    "ai_session_id", "ai_agent_id",
                    /*MCM_CALL_QUALITY_COLS*/ /* worst leg in the group, the ingest's own merge rule */
                    [(0, sequelize_1.literal)(`MIN(mos)`), "mos"],
                    [(0, sequelize_1.literal)(`MIN(quality_percentage)`), "quality_percentage"],
                    [(0, sequelize_1.literal)(`MAX(jitter_ms)`), "jitter_ms"],
                    [(0, sequelize_1.literal)(`MAX(packet_loss_pct)`), "packet_loss_pct"],
                    "sentiment", "sentiment_score",
                    [(0, sequelize_1.literal)(`COUNT(display_caller_number)`), "count"],
                    [(0, sequelize_1.literal)(threadKeyExpr), "thread_key"],
                ],
                where,
                limit,
                offset: (page - 1) * limit,
                order: sortBy === "start_stamp"
                    ? [[(0, sequelize_1.literal)("MAX(start_stamp)"), sortOrder]]
                    : [[sortBy, sortOrder]],
                group: [(0, sequelize_1.literal)(threadKeyExpr)],
                distinct: true,
            };
            /* Preserve the detail predicate before findAndCountAll mutates the
               grouped Sequelize where tree. */
            const phoneQueryGenerator = sequelizeInstance.getQueryInterface().queryGenerator;
            /*MCM_VOICEMAIL_SCOPE_V1*/
            /* Voicemail lists are narrowed to the mailboxes this caller may
               hear. In the WHERE, before the query runs - a page filtered
               afterwards counts wrong and has already been sent. */
            try {
                const mcmVm = require("../utils/tenantVoicemailScope");
                const mcmVmWhere = callHistoryQuery && callHistoryQuery.where;
                const mcmIsVm = mcmVmWhere && String(mcmVmWhere.is_voicemail) === "1";
                if (mcmIsVm) {
                    const mcmVmCaller = mcmVm.callerFrom(authUser);
                    const mcmVmGroups = await sequelizeInstance.query("SELECT uuid, extension, members, manager FROM ring_groups", { type: sequelize_1.QueryTypes.SELECT }).catch(() => null);
                    const mcmVmReach = mcmVm.reachFromGroups(mcmVmGroups, mcmVmCaller);
                    const mcmVmNarrow = mcmVm.listWhereFor(mcmVmCaller, mcmVmReach, sequelize_1.Op);
                    const mcmVmEnforce = String(process.env.VOICEMAIL_SCOPE_ENFORCE || "").trim().toLowerCase() === "enforce";
                    if (mcmVmNarrow !== null) {
                        if (!mcmVmEnforce) {
                            console.warn("voicemailScope: report mode, would have narrowed " + JSON.stringify({ user: mcmVmCaller.uuid, reach: mcmVmReach.unresolved ? "unresolved" : mcmVmReach.mailboxes.length }));
                        }
                        else if (mcmVmNarrow === "none") {
                            callHistoryQuery.where = { [sequelize_1.Op.and]: [mcmVmWhere, (0, sequelize_1.literal)("1 = 0")] };
                        }
                        else {
                            callHistoryQuery.where = { [sequelize_1.Op.and]: [mcmVmWhere, mcmVmNarrow] };
                        }
                    }
                }
            }
            catch (mcmVmError) {
                /* A narrowing that cannot be built must not widen the list. In
                   report mode it is only written down, exactly as above. */
                if (String(process.env.VOICEMAIL_SCOPE_ENFORCE || "").trim().toLowerCase() === "enforce") {
                    callHistoryQuery.where = { [sequelize_1.Op.and]: [callHistoryQuery.where, (0, sequelize_1.literal)("1 = 0")] };
                }
                console.warn("voicemailScope: narrowing failed: " + (mcmVmError && mcmVmError.message));
            }
            const callDetailWhereSql = phoneQueryGenerator.getWhereConditions(where) || "1=1";
            const { rows, count } = await CallsHistory.findAndCountAll(callHistoryQuery);
            let totalCount = 0;
            if (Array.isArray(count)) {
                totalCount = (count === null || count === void 0 ? void 0 : count.length) ? count === null || count === void 0 ? void 0 : count.length : 0;
            }
            const totalPages = Math.ceil(totalCount / limit);
            const formattedRows = await Promise.all(rows.map((row) => _a.formatPhoneCallRow(row, authUser)));
            const multiCallNumbers = [...new Set(formattedRows.filter((row) => Number(row.count) > 1 && row.thread_key)
                    .map((row) => row.thread_key))];
            let callLogsByDisplayNumber = {};
            if (multiCallNumbers.length) {
                const callLogSortBy = ["count", "billsectotal", "chargeTotal"].includes(sortBy) ? "start_stamp" : sortBy;
                const externalThreadKeys = multiCallNumbers.filter((value) => !String(value).includes("|"));
                const localThreadKeys = multiCallNumbers.filter((value) => String(value).includes("|"));
                const threadConditions = [];
                if (externalThreadKeys.length) {
                    threadConditions.push({
                        display_caller_number: { [sequelize_1.Op.in]: externalThreadKeys },
                    });
                }
                if (localThreadKeys.length) {
                    threadConditions.push((0, sequelize_1.literal)(`(${threadKeyExpr}) IN (${localThreadKeys
                        .map((v) => sequelizeInstance.escape(String(v)))
                        .join(", ")})`));
                }
                const callLogs = await CallsHistory.findAll({
                    attributes: [
                        "id", "xml_cdr_uuid", "sipcall_id", "accountcode", "contact_uuid", "contact_name",
                        "domain_name", "recording_file", "extension", "is_voicemail", "did_name", "crm",
                        "keywords", "contact_type",
                        [(0, sequelize_1.fn)("SEC_TO_TIME", (0, sequelize_1.col)("billsec")), "billsec"],
                        "duration",
                        [(0, sequelize_1.literal)("billsec"), "billsectotal"],
                        "start_stamp", "answer_stamp", "end_stamp", "hangup_cause",
                        "caller_id_number", "display_caller_number", "caller_destination", "destination_number",
                        "forward_type", "forward_value", "forward_name", "sipcall_id", "bridge_uuid",
                        "charge",
                        [(0, sequelize_1.literal)("charge"), "chargeTotal"],
                        [(0, sequelize_1.literal)(missedDirectionExpr), "direction"],
                        "status", "campaign_type", "campaign_number_uuid",
                        "transcript_file", "members", "digits_dialed", "seen_at",
                        "ai_session_id", "ai_agent_id",
                        /* One detail row is one call, so these must not be
                           aggregate functions. Without GROUP BY, MIN/MAX
                           collapsed every person's detail history to one row. */
                        "mos", "quality_percentage", "jitter_ms", "packet_loss_pct",
                        [(0, sequelize_1.literal)(threadKeyExpr), "thread_key"],
                    ],
                    where: {
                        [sequelize_1.Op.and]: [
                            (0, sequelize_1.literal)(callDetailWhereSql),
                            { [sequelize_1.Op.or]: threadConditions },
                        ],
                    },
                    order: [[callLogSortBy, sortOrder]],
                    raw: true,
                });
                const formattedCallLogs = await Promise.all(callLogs.map((callLog) => _a.formatPhoneCallRow(callLog, authUser)));
                callLogsByDisplayNumber = formattedCallLogs
                    .reduce((acc, callLog) => {
                    const key = callLog.thread_key;
                    if (!acc[key]) {
                        acc[key] = [];
                    }
                    acc[key].push(callLog);
                    return acc;
                }, {});
            }
            formattedRows.forEach((row) => {
                /* Captured up front: Object.assign below overwrites the row with
                   the latest leg, and that leg's display_caller_number is not
                   necessarily the thread's own key. */
                const threadKey = row.thread_key;
                row.call_logs = Number(row.count) > 1
                    ? (callLogsByDisplayNumber[threadKey] || [])
                    : [];
                /* For latest call log in left side (start) */
                if (row.call_logs.length > 0) {
                    const totalBillsec = row.billsectotal;
                    const totalCharge = row.chargeTotal;
                    const groupedCount = row.count;
                    const latestCallLog = row.call_logs.reduce((latest, current) => {
                        return new Date(current.start_stamp).getTime() > new Date(latest.start_stamp).getTime()
                            ? current
                            : latest;
                    }, row.call_logs[0]);
                    Object.assign(row, latestCallLog);
                    row.billsectotal = totalBillsec;
                    row.chargeTotal = totalCharge;
                    row.count = groupedCount;
                    row.thread_key = threadKey;
                    row.call_logs = callLogsByDisplayNumber[threadKey] || [];
                }
                /* For latest call log in left side (end) */
            });
            return {
                limit,
                currentPage: page,
                totalItems: totalCount,
                totalPages,
                rows: formattedRows,
            };
        }
        catch (error) {
            console.error("Error fetching phone call history: ", error);
            throw new HttpException_1.HttpException(422, `Error fetching phone call history: ${error === null || error === void 0 ? void 0 : error.message}`);
        }
    }
    static async callAnalytics(tenantDbName, request) {
        try {
            const sequelizeInstance = (0, database_1.default)(tenantDbName);
            let startDate;
            let endDate;
            let groupFormat;
            let labelFormat;
            const now = new Date();
            switch (request.type) {
                // =========================
                // YEAR → GROUP BY MONTH
                // =========================
                case "year":
                    const year = request.year || now.getFullYear();
                    startDate = `${year}-01-01 00:00:00`;
                    endDate = `${year}-12-31 23:59:59`;
                    groupFormat = "MONTH(start_stamp)";
                    labelFormat = "DATE_FORMAT(start_stamp, '%b')";
                    break;
                // =========================
                // MONTH → GROUP BY DAY
                // =========================
                case "month":
                    const mYear = request.year || now.getFullYear();
                    const month = request.month || now.getMonth() + 1;
                    startDate = `${mYear}-${String(month).padStart(2, "0")}-01 00:00:00`;
                    endDate = `${mYear}-${String(month).padStart(2, "0")}-31 23:59:59`;
                    groupFormat = "DAY(start_stamp)";
                    labelFormat = "DATE_FORMAT(start_stamp, '%d')";
                    break;
                // =========================
                // WEEK → LAST 7 DAYS
                // =========================
                case "week":
                    const weekStart = new Date();
                    weekStart.setDate(now.getDate() - 6);
                    startDate = weekStart.toISOString().slice(0, 19).replace("T", " ");
                    endDate = now.toISOString().slice(0, 19).replace("T", " ");
                    groupFormat = "DATE(start_stamp)";
                    labelFormat = "DATE_FORMAT(start_stamp, '%a')";
                    break;
                // =========================
                // DAY → GROUP BY HOUR
                // =========================
                case "day":
                    const date = request.date || now.toISOString().slice(0, 10);
                    startDate = `${date} 00:00:00`;
                    endDate = `${date} 23:59:59`;
                    groupFormat = "HOUR(start_stamp)";
                    labelFormat = "DATE_FORMAT(start_stamp, '%H:00')";
                    break;
                // =========================
                // CUSTOM RANGE
                // =========================
                case "custom":
                    startDate = `${request.from} 00:00:00`;
                    endDate = `${request.to} 23:59:59`;
                    groupFormat = "DATE(start_stamp)";
                    labelFormat = "DATE_FORMAT(start_stamp, '%Y-%m-%d')";
                    break;
                default:
                    throw new Error("Invalid analytics type");
            }
            // =========================
            // 1️⃣ CHART QUERY (UNCHANGED)
            // =========================
            const results = await sequelizeInstance.query(`
            SELECT
                ${labelFormat} as name,

                SUM(CASE 
                    WHEN direction = 'Inbound'
                    AND is_voicemail = 0
                    AND billsec > 0
                    THEN 1 ELSE 0 END) AS Incoming,

                SUM(CASE 
                    WHEN direction = 'Outbound'
                    THEN 1 ELSE 0 END) AS Outgoing,

                SUM(CASE 
                    WHEN direction = 'Inbound'
                    AND is_voicemail = 0
                    AND billsec = 0
                    THEN 1 ELSE 0 END) AS Missed

            FROM call_history
            WHERE start_stamp BETWEEN :startDate AND :endDate
            AND is_deleted = 'N'
            GROUP BY ${groupFormat}
            ORDER BY ${groupFormat}
            `, {
                replacements: { startDate, endDate },
                type: sequelize_1.QueryTypes.SELECT,
            });
            const chartData = results.map((r) => ({
                name: r.name,
                Incoming: Number(r.Incoming) || 0,
                Outgoing: Number(r.Outgoing) || 0,
                Missed: Number(r.Missed) || 0,
            }));
            // =========================
            // 2️⃣ SUMMARY QUERY (NEW)
            // =========================
            // =========================
            // 2️⃣ SUMMARY (TIME BASED)
            // =========================
            const summaryResult = await sequelizeInstance.query(`
            SELECT

                COUNT(*) as TotalCalls,

                SUM(CASE 
                    WHEN direction = 'Inbound'
                    AND is_voicemail = 0
                    THEN 1 ELSE 0 END) AS TotalInbound,

                SUM(CASE 
                    WHEN direction = 'Inbound'
                    AND is_voicemail = 0
                    AND billsec > 0
                    THEN 1 ELSE 0 END) AS AnsweredInbound,

                AVG(CASE 
                    WHEN direction = 'Inbound'
                    AND billsec > 0
                    THEN billsec
                END) AS IncomingACD,

                AVG(CASE 
                    WHEN direction = 'Outbound'
                    THEN billsec
                END) AS OutgoingACD,

                AVG(billsec) AS AvgProcessingTime,

                SUM(billsec) as TotalDuration

            FROM call_history
            WHERE start_stamp BETWEEN :startDate AND :endDate
            AND is_deleted = 'N'
            `, {
                replacements: { startDate, endDate },
                type: sequelize_1.QueryTypes.SELECT,
            });
            const s = summaryResult[0];
            const formatTime = (seconds) => {
                if (!seconds || seconds <= 0)
                    return "0s";
                const h = Math.floor(seconds / 3600);
                const m = Math.floor((seconds % 3600) / 60);
                const sec = Math.floor(seconds % 60);
                return `${h > 0 ? h + "h " : ""}${m > 0 ? m + "m " : ""}${sec}s`;
            };
            const totalInbound = Number(s.TotalInbound) || 0;
            const answered = Number(s.AnsweredInbound) || 0;
            const serviceLevel = totalInbound > 0
                ? Math.round((answered / totalInbound) * 100)
                : 0;
            const summary = {
                serviceLevel, // 80%
                incomingACD: formatTime(Number(s.IncomingACD)),
                outgoingACD: formatTime(Number(s.OutgoingACD)),
                avgProcessingTime: formatTime(Number(s.AvgProcessingTime)),
                totalDuration: formatTime(Number(s.TotalDuration)),
                totalCalls: Number(s.TotalCalls) || 0
            };
            // =========================
            // FINAL RESPONSE
            // =========================
            return {
                chartData,
                summary
            };
        }
        catch (error) {
            console.error("Analytics Error:", error);
            throw new HttpException_1.HttpException(422, error === null || error === void 0 ? void 0 : error.message);
        }
    }
    static async cdrRoleBaseFilter(whereCallHistoryQuery, userData) {
        if ((userData === null || userData === void 0 ? void 0 : userData.roles) == 'Agency' || (userData === null || userData === void 0 ? void 0 : userData.roles) == 'InvitedAgency') {
            whereCallHistoryQuery = Object.assign({}, whereCallHistoryQuery);
        }
        if ((userData === null || userData === void 0 ? void 0 : userData.roles) == 'Agent') {
            whereCallHistoryQuery = Object.assign(Object.assign({}, whereCallHistoryQuery), { [sequelize_1.Op.or]: [
                    { extension: userData === null || userData === void 0 ? void 0 : userData.extension },
                    { destination_number: userData === null || userData === void 0 ? void 0 : userData.extension }
                ] });
        }
        if ((userData === null || userData === void 0 ? void 0 : userData.roles) == 'InvitedAgent' || (userData === null || userData === void 0 ? void 0 : userData.roles) == 'AgencyStaff') {
            whereCallHistoryQuery = Object.assign(Object.assign({}, whereCallHistoryQuery), { [sequelize_1.Op.or]: [
                    // Use Sequelize.fn() instead of literal() to safely parameterize the value
                    (0, sequelize_1.fn)('FIND_IN_SET', userData === null || userData === void 0 ? void 0 : userData.extension, (0, sequelize_1.col)('members')),
                    { extension: userData === null || userData === void 0 ? void 0 : userData.extension },
                    { destination_number: userData === null || userData === void 0 ? void 0 : userData.extension },
                    { forward_value: userData === null || userData === void 0 ? void 0 : userData.extension },
                ] });
        }
        return whereCallHistoryQuery;
    }
    ;
    static formatCallVolumeDuration(seconds) {
        if (seconds == null || seconds <= 0)
            return "-";
        const sec = Math.floor(Number(seconds));
        const m = Math.floor(sec / 60);
        const s = sec % 60;
        if (m === 0) {
            return `${s}s`;
        }
        return `${m}m ${s}s`;
    }
    static async cdrRoleBaseFilterRaw(userData) {
        let roleBasedFilter = '';
        if ((userData === null || userData === void 0 ? void 0 : userData.roles) === 'Agency' || (userData === null || userData === void 0 ? void 0 : userData.roles) === 'InvitedAgency') {
            roleBasedFilter = `AND agency_id = :agencyId`;
        }
        else if ((userData === null || userData === void 0 ? void 0 : userData.roles) === 'Agent') {
            roleBasedFilter = `
                AND (
                    extension = :extension
                    OR destination_number = :extension
                )
            `;
        }
        else if (['InvitedAgent', 'AgencyStaff'].includes(userData === null || userData === void 0 ? void 0 : userData.roles)) {
            roleBasedFilter = `
                AND (
                    FIND_IN_SET(:extension, members) > 0
                    OR extension = :extension
                    OR destination_number = :extension
                    OR forward_value = :extension
                )
            `;
        }
        else {
            roleBasedFilter = '';
        }
        return roleBasedFilter;
    }
    ;
}
exports.CallListRepository = CallListRepository;
_a = CallListRepository;
CallListRepository.callHistory = async (tenantDbName, request, authUser) => {
    try {
        const sequelizeInstance = (0, database_1.default)(tenantDbName);
        // Initialize the CallsHistory model
        const CallsHistory = (0, CallHistoryOld_1.CallHistoryModel)(sequelizeInstance);
        const { limit = 100, page = 1, type = null, order_by = "start_stamp", order_dir = "DESC" } = request;
        const offset = (page - 1) * limit;
        const where = {
            accountcode: authUser.userUuid
        };
        // if (from && to) {
        //     where["start_stamp"] = {
        //         [Op.between]: [from, to]
        //     }
        // }
        // if (search) {
        //     where[Op.or] = [
        //         { caller_id_number: { [Op.like]: `${search}%` } },
        //         { caller_destination: { [Op.like]: `${search}%` } },
        //         { destination_number: { [Op.like]: `${search}%` } },
        //     ];
        // }
        if (type === "recording") {
            where["recording_file"] = {
                [sequelize_1.Op.ne]: "", // Not equal to an empty string
            };
        }
        if (type === "voicemail") {
            where["is_voicemail"] = 1;
        }
        const queryObject = { where, limit, offset, order: [[order_by, order_dir]] };
        const { count, rows } = await CallsHistory.findAndCountAll(queryObject);
        const totalPages = Math.ceil(count / limit);
        return {
            limit,
            currentPage: page,
            totalItems: count,
            totalPages,
            rows,
        };
    }
    catch (error) {
        console.error("Error fetching users:", error);
        throw new Error(`Failed to fetch call history. ${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
CallListRepository.inboundCalls = async (tenantDbName, request, authUser) => {
    try {
        const page = (request === null || request === void 0 ? void 0 : request.page) || 1;
        const limit = (request === null || request === void 0 ? void 0 : request.limit) || 10;
        const offset = (page - 1) * limit;
        const sort = (request === null || request === void 0 ? void 0 : request.sort) ? request === null || request === void 0 ? void 0 : request.sort : { key: "start_stamp", desc: true };
        const sortBy = sort.key || "start_stamp";
        const sortOrder = (sort === null || sort === void 0 ? void 0 : sort.desc) === undefined ? "DESC" : (sort === null || sort === void 0 ? void 0 : sort.desc) ? "DESC" : "ASC";
        const filters = request.filter || [];
        const filterDate = request.filter_date || {};
        let direction;
        let typeVoicemail = undefined;
        let extension = undefined;
        let hasDirectionFilter = false;
        const sequelizeInstance = (0, database_1.default)(tenantDbName);
        const CallsHistory = (0, CallHistoryModel_1.initCallsHistoryModel)(sequelizeInstance);
        // const CallNote = initCallNoteModel(sequelizeInstance);
        // const CallScreenshotLog = initCallScreenshotLogModel(sequelizeInstance);
        // CallsHistory.associate({ CallNote, CallScreenshotLog: CallScreenshotLog });
        // CallNote.associate({ CallsHistory });
        // CallScreenshotLog.associate({ CallsHistory });
        filters.forEach((filter) => {
            if (filter.key === "direction") {
                hasDirectionFilter = true;
                if (!['Inbound', 'Missed', 'Voicemail'].includes(filter.value)) {
                    throw new HttpException_1.HttpException(422, `Invalid direction filter`);
                }
                if (filter.value === "Inbound") {
                    direction = filter.value;
                    typeVoicemail = 0;
                }
                if (filter.value === "Missed") {
                    direction = filter.value;
                }
                if (filter.value === "Voicemail") {
                    direction = 'Inbound';
                    typeVoicemail = 1;
                }
            }
            else if (filter.key === "status") {
                if (filter.value === "Voicemail") {
                    typeVoicemail = 1;
                }
            }
            else if (filter.key === "extension" && filter.value) {
                if (Array.isArray(filter.value)) {
                    extension = filter.value.map(Number);
                }
            }
        });
        let whereCallHistoryQuery = { direction: { [sequelize_1.Op.ne]: "local" }, is_deleted: "N" };
        if ((authUser === null || authUser === void 0 ? void 0 : authUser.roles) == "Agency" || (authUser === null || authUser === void 0 ? void 0 : authUser.roles) == "InvitedAgency") {
            whereCallHistoryQuery = {
                direction: { [sequelize_1.Op.ne]: "local" },
                is_deleted: "N",
            };
        }
        if ((authUser === null || authUser === void 0 ? void 0 : authUser.roles) == "InvitedAgent" || (authUser === null || authUser === void 0 ? void 0 : authUser.roles) == "AgencyStaff") {
            whereCallHistoryQuery = {
                direction: {
                    [sequelize_1.Op.ne]: "local"
                },
                is_deleted: "N",
                [sequelize_1.Op.or]: [
                    (0, sequelize_1.fn)('FIND_IN_SET', authUser === null || authUser === void 0 ? void 0 : authUser.extension, (0, sequelize_1.col)('members')),
                    {
                        extension: authUser === null || authUser === void 0 ? void 0 : authUser.extension
                    },
                    {
                        destination_number: authUser === null || authUser === void 0 ? void 0 : authUser.extension
                    },
                    {
                        forward_value: authUser === null || authUser === void 0 ? void 0 : authUser.extension
                    }
                ],
            };
        }
        if ((authUser === null || authUser === void 0 ? void 0 : authUser.roles) == "Agent") {
            whereCallHistoryQuery = {
                direction: {
                    [sequelize_1.Op.ne]: "local"
                },
                is_deleted: "N",
                [sequelize_1.Op.or]: [
                    {
                        extension: authUser === null || authUser === void 0 ? void 0 : authUser.extension
                    },
                    {
                        destination_number: authUser === null || authUser === void 0 ? void 0 : authUser.extension
                    }
                ],
            };
        }
        // Default: only Inbound when no explicit direction filter is provided
        if (!hasDirectionFilter) {
            whereCallHistoryQuery.direction = "Inbound";
        }
        let callHistoryQuery = {
            attributes: [
                "id",
                "xml_cdr_uuid",
                "accountcode",
                "contact_uuid",
                "contact_name",
                "domain_name",
                "recording_file",
                "extension",
                "is_voicemail",
                "did_name",
                [(0, sequelize_1.fn)("SEC_TO_TIME", (0, sequelize_1.col)("billsec")), "billsec"],
                "start_stamp",
                "caller_id_number",
                "caller_destination",
                "destination_number",
                "forward_type",
                "forward_value",
                "forward_name",
                "sipcall_id",
                "bridge_uuid",
                "charge",
                [
                    (0, sequelize_1.literal)(`if(status IN ('BLOCKED','SPAM'), 'Blocked', if(billsec=0 AND direction='Inbound' AND is_voicemail=0, 'Missed', direction))`),
                    "direction",
                ],
                "status",
                "transcript_file",
                "members",
                "seen_at",
                [(0, sequelize_1.literal)(`COUNT(sipcall_id)`), "count"],
            ],
            where: Object.assign({}, whereCallHistoryQuery),
            // include: [{
            //     model: CallNote,
            //     as: "call_notes",
            //     required: false,
            //     attributes: [
            //         "uuid",
            //         "note",
            //         "created_at",
            //         "updated_at",
            //     ],
            // }, {
            //     model: CallScreenshotLog,
            //     as: "call_screenshot_logs",
            //     required: false,
            // }],
            limit,
            offset,
            order: [
                [sortBy, sortOrder]
            ],
            group: ["sipcall_id"],
            distinct: true,
        };
        if (filters.some((filter) => filter.key === "direction")) {
            const directionFilter = filters.find((filter) => filter.key === "direction");
            if ((directionFilter === null || directionFilter === void 0 ? void 0 : directionFilter.value) === "Missed") {
                // Include only "Missed"
                callHistoryQuery.where = Object.assign(Object.assign({}, callHistoryQuery.where), { [sequelize_1.Op.and]: sequelize_1.Sequelize.where((0, sequelize_1.literal)(`IF(status IN ('BLOCKED','SPAM'), 'Blocked', IF(billsec=0 AND direction='Inbound' AND is_voicemail=0, 'Missed', direction))`), "Missed") });
            }
            else if ((directionFilter === null || directionFilter === void 0 ? void 0 : directionFilter.value) === "Voicemail") {
                callHistoryQuery.where = Object.assign(Object.assign({}, callHistoryQuery.where), { direction: "Inbound", is_voicemail: 1 });
            }
            else {
                // Exclude "Missed", "Outbound"
                callHistoryQuery.where = Object.assign(Object.assign({}, callHistoryQuery.where), { [sequelize_1.Op.and]: sequelize_1.Sequelize.where((0, sequelize_1.literal)(`IF(billsec=0 AND direction='Inbound', 'Missed', direction)`), {
                        [sequelize_1.Op.notIn]: ["Missed", "Outbound"],
                    }) });
            }
        }
        const filterConditions = await (0, callHistoryFilter_1.filterCallHistory)(filters, '');
        let filterDateWhere = {};
        if (filterDate && typeof filterDate === 'object') {
            if ('from' in filterDate && 'to' in filterDate) {
                const [fromDate, toDate] = __dayWindow(filterDate);
                filterDateWhere.start_stamp = { [sequelize_1.Op.between]: [fromDate, toDate] };
            }
        }
        callHistoryQuery.where = Object.assign(Object.assign(Object.assign({}, callHistoryQuery.where), filterConditions), filterDateWhere);
        const { rows, count } = await CallsHistory.findAndCountAll(callHistoryQuery);
        delete callHistoryQuery.limit;
        delete callHistoryQuery.offset;
        const queryGenerator = sequelizeInstance.getQueryInterface().queryGenerator;
        // Generate WHERE clause using Sequelize's query generator
        // This method properly escapes and parameterizes values from the where object
        const whereSQL = queryGenerator.getWhereConditions(callHistoryQuery.where, 'call_history');
        // Build query with proper WHERE clause handling
        // Note: getWhereConditions() returns SQL that's already properly escaped by Sequelize
        // However, to be extra safe, we ensure the whereSQL is not empty and use it directly
        // since it's generated from a Sequelize where object (not user input directly)
        const whereClause = whereSQL || '1=1';
        const [counts] = await sequelizeInstance.query(`SELECT
                COUNT(*) AS total,
                SUM(CASE
                    WHEN direction = 'Inbound' AND is_voicemail = 0 AND billsec = 0 AND status NOT IN ('BLOCKED','SPAM')
                    THEN 1 ELSE 0
                END) AS missed,
                SUM(CASE
                    WHEN status IN ('BLOCKED','SPAM')
                    THEN 1 ELSE 0
                END) AS blocked,
                SUM(CASE
                    WHEN direction = 'Inbound' AND is_voicemail = 0 AND billsec > 0
                    THEN 1 ELSE 0
                END) AS inbound,
                SUM(CASE
                    WHEN direction = 'Inbound' AND is_voicemail = 1
                    THEN 1 ELSE 0
                END) AS voicemail
                FROM (
                    SELECT
                        xml_cdr_uuid,
                        sipcall_id,
                        direction,
                        billsec,
                        is_voicemail,
                        status
                    FROM call_history
                    WHERE ${whereClause}
                    GROUP BY sipcall_id
                ) AS grouped_calls`, {
            type: sequelize_1.QueryTypes.SELECT,
            // Security Note: whereSQL is generated by Sequelize's query generator from a Sequelize where object
            // The where object is built using Sequelize operators (Op.like, Op.eq, etc.) which properly escape values
            // This is safe because user input goes through Sequelize's ORM methods, not direct SQL construction
        });
        let totalCount = 0;
        if (Array.isArray(count)) {
            totalCount = (count === null || count === void 0 ? void 0 : count.length) ? count === null || count === void 0 ? void 0 : count.length : 0;
        }
        const totalPages = Math.ceil(totalCount / limit);
        rows.forEach((dataVal) => {
            dataVal.setDataValue("via_did", dataVal.direction === "Inbound" || dataVal.direction === "Missed" ? dataVal.caller_destination : dataVal.caller_id_number);
            dataVal.setDataValue("start_stamp_format", dataVal.start_stamp ? new Date(dataVal.start_stamp).toISOString().split("T")[0] : null);
            if (dataVal.recording_file) {
                dataVal.setDataValue("recording_file_url", `${dataVal.recording_file}`);
                if (dataVal.transcript_file) {
                    dataVal.setDataValue("transcript_file_url", `${dataVal.transcript_file}`);
                }
            }
        });
        // Fetch total duration of calls
        const totalDurationResult = await CallsHistory.findOne({
            attributes: [
                [(0, sequelize_1.fn)("SUM", (0, sequelize_1.col)("billsec")), "billsec"]
            ],
            where: Object.assign(Object.assign(Object.assign(Object.assign({}, whereCallHistoryQuery), filterConditions), filterDateWhere), { billsec: { [sequelize_1.Op.gt]: 0 } })
        });
        const totalDuration = totalDurationResult ? totalDurationResult.get("billsec") : 0;
        const data = {
            total_calls: parseInt(counts.total),
            missed_calls: parseInt(counts.missed),
            inbound_calls: parseInt(counts.inbound),
            voicemail: parseInt(counts.voicemail),
            total_duration: totalDuration,
        };
        return {
            totalItems: totalCount,
            currentPage: page,
            totalPages: totalPages,
            limit: limit,
            data: {
                call_stats: data,
                data: rows,
            },
        };
    }
    catch (error) {
        console.error("Error fetching call history: ", error);
        throw new HttpException_1.HttpException(422, `Error fetching inbound call history: ${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
CallListRepository.callVolume = async (tenantDbName, request, authUser) => {
    try {
        const sequelizeInstance = (0, database_1.default)(tenantDbName);
        const CallsHistory = (0, CallHistoryModel_1.initCallsHistoryModel)(sequelizeInstance);
        let timezone = (request === null || request === void 0 ? void 0 : request.timezone) || "Asia/Kolkata"; // TODO: Change to America/New_York, America/Chicago
        if (timezone === "Asia/Calcutta")
            timezone = "Asia/Kolkata";
        const now = timezone ? moment_timezone_1.default.tz(timezone) : (0, moment_timezone_1.default)();
        const numDays = 7;
        const startOfPeriod = now.clone().startOf("day").subtract(numDays - 1, "days");
        const endOfPeriod = now.clone().endOf("day");
        const utcStart = (0, moment_timezone_1.default)(startOfPeriod).utc().format("YYYY-MM-DD HH:mm:ss");
        const utcEnd = (0, moment_timezone_1.default)(endOfPeriod).utc().format("YYYY-MM-DD HH:mm:ss");
        const baseWhere = {
            direction: { [sequelize_1.Op.ne]: "local" },
            is_deleted: "N",
            start_stamp: { [sequelize_1.Op.between]: [utcStart, utcEnd] },
        };
        const where = await _a.cdrRoleBaseFilter(Object.assign({}, baseWhere), authUser);
        const rows = await CallsHistory.findAll({
            where,
            attributes: ["start_stamp", "billsec"],
            raw: true,
        });
        const dayNames = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
        const dateToDayIndex = {};
        const dayLabels = [];
        for (let d = 0; d < numDays; d++) {
            const dDate = startOfPeriod.clone().add(d, "days");
            const key = dDate.format("YYYY-MM-DD");
            dateToDayIndex[key] = d;
            const dayName = dayNames[dDate.day()];
            const dateStr = dDate.format("DD-MM-YYYY");
            dayLabels.push(`${dayName} ${dateStr}`);
        }
        const grid = {};
        for (let h = 0; h < 24; h++) {
            for (let d = 0; d < numDays; d++) {
                grid[`${h}_${d}`] = 0;
            }
        }
        for (const row of rows) {
            const start = row.start_stamp ? (0, moment_timezone_1.default)(row.start_stamp).tz(timezone) : null;
            if (!start)
                continue;
            const dateKey = start.format("YYYY-MM-DD");
            const dayIndex = dateToDayIndex[dateKey];
            if (dayIndex === undefined)
                continue;
            const hour = start.hour();
            const key = `${hour}_${dayIndex}`;
            const billSec = row.billsec != null ? Number(row.billsec) : 0;
            grid[key] = (grid[key] || 0) + billSec;
        }
        // Most Busy Hour (sum of seconds across 7 days for each hour)
        let mostBusyHourIndex = 0;
        let mostBusyHourSeconds = 0;
        for (let h = 0; h < 24; h++) {
            let total = 0;
            for (let d = 0; d < numDays; d++) {
                total += grid[`${h}_${d}`] || 0;
            }
            if (total > mostBusyHourSeconds) {
                mostBusyHourSeconds = total;
                mostBusyHourIndex = h;
            }
        }
        // Most Busy Day (sum of seconds across 24 hours for each day)
        let mostBusyDayIndex = 0;
        let mostBusyDaySeconds = 0;
        for (let d = 0; d < numDays; d++) {
            let total = 0;
            for (let h = 0; h < 24; h++) {
                total += grid[`${h}_${d}`] || 0;
            }
            if (total > mostBusyDaySeconds) {
                mostBusyDaySeconds = total;
                mostBusyDayIndex = d;
            }
        }
        const tableRows = [];
        for (let hour = 0; hour < 24; hour++) {
            const timeLabel = `${String(hour).padStart(2, "0")}:00`;
            const row = { time: timeLabel };
            for (let d = 0; d < numDays; d++) {
                const totalSec = grid[`${hour}_${d}`] || 0;
                row[dayLabels[d]] = _a.formatCallVolumeDuration(totalSec);
            }
            tableRows.push(row);
        }
        return {
            headers: { time: "Time", days: dayLabels },
            rows: tableRows,
            most_busy_hours: {
                hour: `${String(mostBusyHourIndex).padStart(2, "0")}:00`,
                total_seconds: mostBusyHourSeconds,
                duration: _a.formatCallVolumeDuration(mostBusyHourSeconds),
            },
            most_busy_day: {
                day: dayLabels[mostBusyDayIndex],
                total_seconds: mostBusyDaySeconds,
                duration: _a.formatCallVolumeDuration(mostBusyDaySeconds),
            },
            period: {
                from: startOfPeriod.format("DD-MM-YYYY"),
                to: endOfPeriod.format("DD-MM-YYYY"),
                timezone,
            },
        };
    }
    catch (error) {
        console.error("Error fetching call volume: ", error);
        throw new HttpException_1.HttpException(422, `Error fetching call volume: ${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
CallListRepository.reportAgents = async (tenantDbName, request, userData) => {
    try {
        const sequelizeInstance = (0, database_1.default)(tenantDbName);
        const CallsHistory = (0, CallHistoryModel_1.initCallsHistoryModel)(sequelizeInstance);
        const extensions = (request === null || request === void 0 ? void 0 : request.extensions) || [];
        const filterDate = (request === null || request === void 0 ? void 0 : request.filter_date) || {};
        let timezone = (request === null || request === void 0 ? void 0 : request.timezone) || "Asia/Kolkata";
        if (timezone === "Asia/Calcutta") {
            timezone = "Asia/Kolkata";
        }
        const baseWhere = {
            direction: { [sequelize_1.Op.ne]: "local" },
            is_deleted: "N",
        };
        let filterDateWhere = {};
        if (filterDate && typeof filterDate === "object" && "from" in filterDate && "to" in filterDate) {
            const fromDate = moment_timezone_1.default.tz(filterDate.from, timezone).startOf("day").utc().format("YYYY-MM-DD HH:mm:ss");
            const toDate = moment_timezone_1.default.tz(filterDate.to, timezone).endOf("day").utc().format("YYYY-MM-DD HH:mm:ss");
            filterDateWhere.start_stamp = { [sequelize_1.Op.between]: [fromDate, toDate] };
        }
        const rows = [];
        for (const extension of extensions) {
            if (!extension)
                continue;
            const extensionWhere = {
                [sequelize_1.Op.or]: [
                    (0, sequelize_1.fn)("FIND_IN_SET", extension, (0, sequelize_1.col)("members")),
                    { extension: extension },
                    { destination_number: extension },
                    { forward_value: extension },
                ],
            };
            const where = Object.assign(Object.assign(Object.assign({}, baseWhere), filterDateWhere), extensionWhere);
            const row = await CallsHistory.findOne({
                attributes: [
                    [(0, sequelize_1.literal)("COUNT(DISTINCT sipcall_id)"), "total_calls"],
                    [(0, sequelize_1.literal)("COUNT(DISTINCT CASE WHEN direction = 'Outbound' THEN sipcall_id END)"), "outgoing_calls"],
                    [(0, sequelize_1.literal)("COUNT(DISTINCT CASE WHEN (bridge_uuid IS NOT NULL AND bridge_uuid != '') THEN sipcall_id END)"), "answered_calls"],
                    [(0, sequelize_1.literal)("COALESCE(SUM(CASE WHEN (bridge_uuid IS NOT NULL AND bridge_uuid != '') THEN billsec ELSE 0 END), 0)"), "time_on_calls"],
                    [(0, sequelize_1.literal)("COUNT(DISTINCT CASE WHEN direction = 'Inbound' THEN sipcall_id END)"), "incoming_calls"],
                    [(0, sequelize_1.literal)("COUNT(DISTINCT CASE WHEN direction = 'Inbound' AND bridge_uuid IS NOT NULL AND bridge_uuid != '' THEN sipcall_id END)"), "incoming_answered_calls"],
                    [(0, sequelize_1.literal)("COALESCE(SUM(CASE WHEN direction = 'Inbound' AND (bridge_uuid IS NOT NULL AND bridge_uuid != '') THEN billsec ELSE 0 END), 0)"), "time_on_incoming_calls"],
                ],
                where,
                raw: true,
            });
            const timeOnCallsSec = Number((row === null || row === void 0 ? void 0 : row.time_on_calls) || 0);
            const timeOnIncomingCallsSec = Number((row === null || row === void 0 ? void 0 : row.time_on_incoming_calls) || 0);
            rows.push({
                extension: extension,
                total_calls: Number((row === null || row === void 0 ? void 0 : row.total_calls) || 0),
                outgoing_calls: Number((row === null || row === void 0 ? void 0 : row.outgoing_calls) || 0),
                answered_calls: Number((row === null || row === void 0 ? void 0 : row.answered_calls) || 0),
                time_on_calls_raw: timeOnCallsSec,
                time_on_calls_minutes: Math.floor(timeOnCallsSec / 60),
                time_on_calls_seconds: Math.floor(timeOnCallsSec % 60),
                incoming_calls: Number((row === null || row === void 0 ? void 0 : row.incoming_calls) || 0),
                incoming_answered_calls: Number((row === null || row === void 0 ? void 0 : row.incoming_answered_calls) || 0),
                time_on_incoming_calls_raw: timeOnIncomingCallsSec,
                time_on_incoming_calls_minutes: Math.floor(timeOnIncomingCallsSec / 60),
                time_on_incoming_calls_seconds: Math.floor(timeOnIncomingCallsSec % 60),
            });
        }
        return { rows };
    }
    catch (error) {
        console.error("Error fetching report agents: ", error);
        throw new HttpException_1.HttpException(422, `Error fetching report agents: ${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
CallListRepository.callQueueList = async (tenantDbName, request, userData) => {
    var _b, _c, _d, _e, _f;
    try {
        const sequelize = (0, database_1.default)(tenantDbName);
        const CallsHistory = (0, CallHistoryModel_1.initCallsHistoryModel)(sequelize);
        const page = (_b = request.page) !== null && _b !== void 0 ? _b : 1;
        const limit = (_c = request.limit) !== null && _c !== void 0 ? _c : 50;
        const offset = (page - 1) * limit;
        let timezone = request.timezone || "Asia/Kolkata";
        if (timezone === "Asia/Calcutta") {
            timezone = "Asia/Kolkata";
        }
        const queueUuids = request.queue_uuids || [];
        if (!queueUuids.length) {
            return { limit, rows: [] };
        }
        const where = {
            forward_type: "QUEUE",
            forward_value: { [sequelize_1.Op.in]: queueUuids },
            direction: { [sequelize_1.Op.ne]: "local" },
            is_deleted: "N",
            // bridge_uuid: { [Op.ne]: "", [Op.not]: null },
            // destination_number: { [Op.ne]: "", [Op.not]: null },
        };
        if (((_d = request.filter_date) === null || _d === void 0 ? void 0 : _d.from) && ((_e = request.filter_date) === null || _e === void 0 ? void 0 : _e.to)) {
            const startUtc = moment_timezone_1.default.tz(request.filter_date.from, timezone).startOf("day").utc().format("YYYY-MM-DD HH:mm:ss");
            const endUtc = moment_timezone_1.default.tz(request.filter_date.to, timezone).endOf("day").utc().format("YYYY-MM-DD HH:mm:ss");
            where.start_stamp = { [sequelize_1.Op.between]: [startUtc, endUtc] };
        }
        /* Each queue's own answering target, as the gateway sent it: a CASE on
           the queue id, so one grouped query measures every queue against its own
           number. Anything not sent, or out of range, keeps the platform's long
           standing 20 seconds. */
        const serviceLevels = (request).service_levels || {};
        const slPairs = Object.entries(serviceLevels)
            .map(([uuid, seconds]) => [String(uuid).replace(/[^A-Za-z0-9_-]/g, ""), Number(seconds) || 0])
            /* A target of zero means the queue never set one, and that must fall back
               to the platform's 20 seconds - not to one second, which would read as a
               collapsed service level. */
            .filter(([uuid, seconds]) => uuid && seconds > 0)
            .map(([uuid, seconds]) => [uuid, Math.max(1, Math.min(600, seconds))]);
        const slCase = slPairs.length
            ? "CASE forward_value " + slPairs.map(([uuid, seconds]) => `WHEN '${uuid}' THEN ${seconds}`).join(" ") + " ELSE 20 END"
            : "20";
        /* The seconds under which a hang-up is a misdial rather than an abandon,
           per queue, from the gateway. Zero is a real choice ("count everything") and
           is kept; anything missing keeps the platform's five seconds. */
        const shortAbandons = (request).short_abandons || {};
        const saPairs = Object.entries(shortAbandons)
            .map(([uuid, seconds]) => [String(uuid).replace(/[^A-Za-z0-9_-]/g, ""), Number(seconds)])
            .filter(([uuid, seconds]) => uuid && Number.isFinite(seconds) && seconds >= 0)
            .map(([uuid, seconds]) => [uuid, Math.min(60, Math.round(seconds))]);
        const saCase = saPairs.length
            ? "CASE forward_value " + saPairs.map(([uuid, seconds]) => `WHEN '${uuid}' THEN ${seconds}`).join(" ") + " ELSE 5 END"
            : "5";
        /* A caller the queue sent on - to voicemail, a menu, an extension, or
           whose wait it ended itself - marked as such in the routing record. Not
           an abandon and not a misdial: its own class, still offered. Rows from
           before the mark carry none and read as they always did. */
        const flowOutSql = `direction = 'Inbound' AND is_voicemail = 0 AND COALESCE(billsec, 0) = 0 AND ${queueSeries_1.FLOW_OUT_MARK}`;
        // A queue call nobody answered, hung up inside the floor.
        const shortAbandonSql = `direction = 'Inbound' AND is_voicemail = 0 AND COALESCE(billsec, 0) = 0 AND NOT (${queueSeries_1.FLOW_OUT_MARK}) AND CAST(COALESCE(NULLIF(waitsec, ''), '0') AS UNSIGNED) < (${saCase})`;
        // Step 1: Get rows grouped by queue + destination (agent)
        const rows = await CallsHistory.findAll({
            attributes: [
                [(0, sequelize_1.col)("forward_value"), "queue_uuid"],
                [(0, sequelize_1.col)("destination_number"), "agent"],
                [(0, sequelize_1.literal)("COUNT(DISTINCT sipcall_id)"), "total_calls"],
                [(0, sequelize_1.literal)(`COUNT(DISTINCT CASE WHEN billsec = 0 AND direction = 'Inbound' AND is_voicemail = 0 AND NOT (${queueSeries_1.FLOW_OUT_MARK}) AND NOT (${shortAbandonSql}) THEN sipcall_id END)`), "missed_calls"],
                /* A hang-up inside the queue's own floor is a misdial, not an abandon. */
                [(0, sequelize_1.literal)(`COUNT(DISTINCT CASE WHEN ${shortAbandonSql} THEN sipcall_id END)`), "short_abandons"],
                /* Sent on by the queue: out of missed, still in total. */
                [(0, sequelize_1.literal)(`COUNT(DISTINCT CASE WHEN ${flowOutSql} THEN sipcall_id END)`), "flow_outs"],
                [(0, sequelize_1.literal)("COUNT(DISTINCT CASE WHEN direction = 'Inbound' AND is_voicemail = 0 AND billsec > 0 THEN sipcall_id END)"), "answered_calls"],
                [(0, sequelize_1.literal)("COUNT(DISTINCT CASE WHEN direction = 'Inbound' AND is_voicemail = 1 THEN sipcall_id END)"), "voicemail"],
                [(0, sequelize_1.literal)("AVG(CASE WHEN bridge_uuid IS NOT NULL AND bridge_uuid != '' AND waitsec IS NOT NULL AND waitsec != '' THEN CAST(waitsec AS UNSIGNED) END)"), "avg_waiting_time"],
                [(0, sequelize_1.literal)("AVG(CASE WHEN bridge_uuid IS NOT NULL AND bridge_uuid != '' AND waitsec IS NOT NULL AND waitsec != '' THEN (duration - CAST(waitsec AS UNSIGNED)) END)"), "avg_engage_time"],
                /* How the queue routed its calls (call_flow JSON, written by cdr-ingest from the picker's stamps). */
                [(0, sequelize_1.literal)("COUNT(DISTINCT CASE WHEN call_flow IS NOT NULL AND call_flow != '' AND JSON_VALID(call_flow) THEN sipcall_id END)"), "routed_calls"],
                [(0, sequelize_1.literal)("COUNT(DISTINCT CASE WHEN call_flow IS NOT NULL AND call_flow != '' AND JSON_VALID(call_flow) AND bridge_uuid IS NOT NULL AND bridge_uuid != '' AND CAST(JSON_EXTRACT(call_flow, '$.round') AS UNSIGNED) = 1 THEN sipcall_id END)"), "answered_first_round"],
                [(0, sequelize_1.literal)("COUNT(DISTINCT CASE WHEN call_flow IS NOT NULL AND call_flow != '' AND JSON_VALID(call_flow) AND JSON_EXTRACT(call_flow, '$.dropped') = true THEN sipcall_id END)"), "skill_dropped"],
                [(0, sequelize_1.literal)("COUNT(DISTINCT CASE WHEN call_flow IS NOT NULL AND call_flow != '' AND JSON_VALID(call_flow) AND CAST(JSON_EXTRACT(call_flow, '$.held') AS UNSIGNED) > 0 THEN sipcall_id END)"), "held_for_priority"],
                /* Measured against the queue's own target rather than a fixed 20 seconds. */
                [(0, sequelize_1.literal)(`MAX(${slCase})`), "service_level_seconds"],
                [(0, sequelize_1.literal)(`COUNT(DISTINCT CASE WHEN COALESCE(billsec, 0) > 0 AND waitsec IS NOT NULL AND waitsec != '' AND CAST(waitsec AS UNSIGNED) <= (${slCase}) THEN sipcall_id END)`), "answered_within_target"]
            ],
            where,
            group: ["forward_value", "destination_number"],
            raw: true,
        });
        // Step 2: Aggregate into queue_uuid objects
        const queueMap = {};
        rows.forEach((r) => {
            if (!queueMap[r.queue_uuid]) {
                queueMap[r.queue_uuid] = {
                    queue_uuid: r.queue_uuid,
                    total_calls: 0,
                    missed_calls: 0,
                    answered_calls: 0,
                    voicemail: 0,
                    avg_waiting_time_sum: 0,
                    avg_engage_time_sum: 0,
                    routed_calls: 0,
                    answered_first_round: 0,
                    skill_dropped: 0,
                    held_for_priority: 0,
                    answered_within_target: 0,
                    service_level_seconds: 20,
                    short_abandons: 0,
                    flow_outs: 0,
                    destinations: [],
                    count: 0
                };
            }
            // Push destination (agent) metrics
            const agentData = {
                agent: r.agent,
                total_calls: Number(r.total_calls || 0),
                missed_calls: Number(r.missed_calls || 0),
                answered_calls: Number(r.answered_calls || 0),
                voicemail: Number(r.voicemail || 0),
                avg_waiting_time: Math.round(Number(r.avg_waiting_time || 0)),
                avg_engage_time: Math.round(Number(r.avg_engage_time || 0)),
                routed_calls: Number(r.routed_calls || 0),
                answered_first_round: Number(r.answered_first_round || 0),
                skill_dropped: Number(r.skill_dropped || 0),
                held_for_priority: Number(r.held_for_priority || 0),
                answered_within_target: Number(r.answered_within_target || 0),
                service_level_seconds: Number(r.service_level_seconds || 20),
                short_abandons: Number(r.short_abandons || 0),
                flow_outs: Number(r.flow_outs || 0)
            };
            queueMap[r.queue_uuid].destinations.push(agentData);
            // Aggregate for queue level
            queueMap[r.queue_uuid].total_calls += agentData.total_calls;
            queueMap[r.queue_uuid].missed_calls += agentData.missed_calls;
            queueMap[r.queue_uuid].answered_calls += agentData.answered_calls;
            queueMap[r.queue_uuid].voicemail += agentData.voicemail;
            queueMap[r.queue_uuid].avg_waiting_time_sum += Number(r.avg_waiting_time || 0);
            queueMap[r.queue_uuid].avg_engage_time_sum += Number(r.avg_engage_time || 0);
            queueMap[r.queue_uuid].routed_calls += agentData.routed_calls;
            queueMap[r.queue_uuid].answered_first_round += agentData.answered_first_round;
            queueMap[r.queue_uuid].skill_dropped += agentData.skill_dropped;
            queueMap[r.queue_uuid].held_for_priority += agentData.held_for_priority;
            queueMap[r.queue_uuid].answered_within_target += agentData.answered_within_target;
            queueMap[r.queue_uuid].service_level_seconds = agentData.service_level_seconds;
            queueMap[r.queue_uuid].short_abandons += agentData.short_abandons;
            queueMap[r.queue_uuid].flow_outs += agentData.flow_outs;
            queueMap[r.queue_uuid].count += 1;
        });
        // Step 3: Compute final avg waiting/engage time for queue level
        const result = Object.values(queueMap).map(q => ({
            queue_uuid: q.queue_uuid,
            total_calls: q.total_calls,
            missed_calls: q.missed_calls,
            answered_calls: q.answered_calls,
            voicemail: q.voicemail,
            avg_waiting_time: Math.round(q.avg_waiting_time_sum / q.count) || 0,
            avg_engage_time: Math.round(q.avg_engage_time_sum / q.count) || 0,
            routed_calls: q.routed_calls,
            answered_first_round: q.answered_first_round,
            skill_dropped: q.skill_dropped,
            held_for_priority: q.held_for_priority,
            answered_within_target: q.answered_within_target,
            service_level_seconds: q.service_level_seconds,
            /* Out of the calls that were answered: a queue that answered nothing has no
               service level, which is not the same as a service level of zero. */
            short_abandons: q.short_abandons,
            flow_outs: q.flow_outs,
            /* Out of the calls genuinely offered - answered plus abandoned after the
               floor - which is how Performance measures it, so one queue reads one number
               on every screen. A flow-out was neither, so it is out of this denominator.
               A queue with nothing to measure has no service level, which is not the
               same as zero. */
            counted_calls: q.answered_calls + q.missed_calls,
            service_level_percent: q.answered_calls + q.missed_calls
                ? Math.round((q.answered_within_target / (q.answered_calls + q.missed_calls)) * 1000) / 10
                : null,
            /* Abandon rate is over everything a caller could have abandoned: answered,
               abandoned and sent on. */
            abandon_rate_percent: q.answered_calls + q.missed_calls + q.flow_outs
                ? Math.round((q.missed_calls / (q.answered_calls + q.missed_calls + q.flow_outs)) * 1000) / 10
                : null,
            destinations: q.destinations
        }));
        return { limit: (_f = request.limit) !== null && _f !== void 0 ? _f : 50, rows: result };
    }
    catch (error) {
        console.error("Error fetching call Queue:", error);
        throw new HttpException_1.HttpException(422, `Error fetching call queue: ${error.message}`);
    }
};
/**
 * Service level by hour or by day, per queue and summed, from totals.
 *
 * The existing queue report gives one figure per queue over the range;
 * this gives the same figures per calendar hour or day in the caller's
 * timezone, so a bad afternoon is visible as one. All the arithmetic and
 * the SQL text live in helpers/queueSeries so they can be tested without
 * a database; this method only runs the query.
 */
CallListRepository.queueSeries = async (tenantDbName, request, userData) => {
    try {
        const plan = (0, queueSeries_1.planQueueSeries)(request);
        const sequelizeInstance = (0, database_1.default)(tenantDbName);
        const rows = (await sequelizeInstance.query(plan.sql, {
            replacements: plan.replacements,
            type: sequelize_1.QueryTypes.SELECT,
        }));
        return (0, queueSeries_1.assembleQueueSeries)(rows, plan);
    }
    catch (error) {
        if (error instanceof queueSeries_1.QueueSeriesInputError) {
            throw new HttpException_1.HttpException(422, error.message);
        }
        console.error("Error fetching queue series:", error);
        throw new HttpException_1.HttpException(422, `Error fetching queue series: ${error.message}`);
    }
};
CallListRepository.callQueue = async (tenantDbName, request, authUser) => {
    try {
        const sequelizeInstance = (0, database_1.default)(tenantDbName);
        const CallsHistory = (0, CallHistoryModel_1.initCallsHistoryModel)(sequelizeInstance);
        const page = (request === null || request === void 0 ? void 0 : request.page) || 1;
        const limit = (request === null || request === void 0 ? void 0 : request.limit) || 10;
        const offset = (page - 1) * limit;
        const filterDate = (request === null || request === void 0 ? void 0 : request.filter_date) || {};
        let timezone = (request === null || request === void 0 ? void 0 : request.timezone) || "Asia/Kolkata";
        if (timezone === "Asia/Calcutta") {
            timezone = "Asia/Kolkata";
        }
        const baseWhere = {
            forward_type: "QUEUE",
            forward_value: request === null || request === void 0 ? void 0 : request.queue_uuid,
            direction: { [sequelize_1.Op.ne]: "local" },
            is_deleted: "N",
        };
        if ((filterDate === null || filterDate === void 0 ? void 0 : filterDate.from) && (filterDate === null || filterDate === void 0 ? void 0 : filterDate.to)) {
            const start = moment_timezone_1.default.tz(filterDate.from, timezone).startOf("day");
            const end = moment_timezone_1.default.tz(filterDate.to, timezone).endOf("day");
            baseWhere.start_stamp = {
                [sequelize_1.Op.between]: [
                    start.utc().format("YYYY-MM-DD HH:mm:ss"),
                    end.utc().format("YYYY-MM-DD HH:mm:ss"),
                ],
            };
        }
        const where = Object.assign({}, baseWhere);
        /* For agent stats, consider only answered calls with a non-empty destination_number (agent) */
        const agentWhere = Object.assign(Object.assign({}, where), { bridge_uuid: {
                [sequelize_1.Op.ne]: "",
                [sequelize_1.Op.not]: null,
            }, destination_number: {
                [sequelize_1.Op.ne]: "",
                [sequelize_1.Op.not]: null,
            } });
        const { rows, count } = await CallsHistory.findAndCountAll({
            attributes: [
                [(0, sequelize_1.col)("destination_number"), "agent"],
                [(0, sequelize_1.literal)("COUNT(DISTINCT sipcall_id)"), "total_calls"],
                [(0, sequelize_1.literal)("SUM(COALESCE(billsec, 0))"), "billsec"],
                /* Waiting Time = Agent Answer Time − Call Start Time (use waitsec; answered calls only) */
                [(0, sequelize_1.literal)("AVG(CASE WHEN bridge_uuid IS NOT NULL AND bridge_uuid != '' AND waitsec IS NOT NULL AND waitsec != '' THEN CAST(waitsec AS UNSIGNED) END)"), "avg_waiting_time"],
                /* Engage Time = Call End Time − Agent Answer Time (use duration - waitsec; answered calls only) */
                [(0, sequelize_1.literal)("AVG(CASE WHEN bridge_uuid IS NOT NULL AND bridge_uuid != '' AND waitsec IS NOT NULL AND waitsec != '' THEN (duration - CAST(waitsec AS UNSIGNED)) END)"), "avg_engage_time"],
            ],
            where: agentWhere,
            group: ["destination_number"],
            limit,
            offset,
            raw: true,
        });
        let totalCount = 0;
        if (Array.isArray(count)) {
            totalCount = (count === null || count === void 0 ? void 0 : count.length) ? count === null || count === void 0 ? void 0 : count.length : 0;
        }
        const totalPages = Math.ceil(totalCount / limit);
        const callAgentStats = rows.map((row) => ({
            agent: (row === null || row === void 0 ? void 0 : row.agent) || "",
            total_calls: Number((row === null || row === void 0 ? void 0 : row.total_calls) || 0),
            duration: Number((row === null || row === void 0 ? void 0 : row.billsec) || 0),
            avg_waiting_time: Math.round(Number((row === null || row === void 0 ? void 0 : row.avg_waiting_time) || 0)),
            avg_engage_time: Math.round(Number((row === null || row === void 0 ? void 0 : row.avg_engage_time) || 0)),
        }));
        // const queueStats = await CallsHistory.findOne({
        //     attributes: [
        //         [literal("COUNT(DISTINCT sipcall_id)"), "total_calls"],
        //         [literal("COUNT(DISTINCT CASE WHEN (bridge_uuid IS NULL OR bridge_uuid = '') AND direction = 'Inbound' AND is_voicemail = 0 THEN sipcall_id END)"), "missed_calls"],
        //         [literal("COUNT(DISTINCT CASE WHEN direction = 'Inbound' AND is_voicemail = 0 AND bridge_uuid IS NOT NULL AND bridge_uuid != '' THEN sipcall_id END)"), "inbound_calls"],
        //         [literal("COUNT(DISTINCT CASE WHEN direction = 'Inbound' AND is_voicemail = 1 THEN sipcall_id END)"), "voicemail"],
        //         /* Waiting Time = Agent Answer Time − Call Start Time (use waitsec; answered calls only) */
        //         [literal("AVG(CASE WHEN bridge_uuid IS NOT NULL AND bridge_uuid != '' AND waitsec IS NOT NULL AND waitsec != '' THEN CAST(waitsec AS UNSIGNED) END)"), "avg_waiting_time"],
        //         /* Engage Time = Call End Time − Agent Answer Time (use duration - waitsec; answered calls only) */
        //         [literal("AVG(CASE WHEN bridge_uuid IS NOT NULL AND bridge_uuid != '' AND waitsec IS NOT NULL AND waitsec != '' THEN (duration - CAST(waitsec AS UNSIGNED)) END)"), "avg_engage_time"],
        //     ],
        //     where,
        //     raw: true,
        // }) as unknown as {
        //     total_calls?: string | number | null;
        //     missed_calls?: string | number | null;
        //     inbound_calls?: string | number | null;
        //     voicemail?: string | number | null;
        //     avg_waiting_time?: string | number | null;
        //     avg_engage_time?: string | number | null;
        // } | null;
        // const callStats = {
        //     total_calls: Number(queueStats?.total_calls || 0),
        //     missed_calls: Number(queueStats?.missed_calls || 0),
        //     answered_calls: Number(queueStats?.inbound_calls || 0),
        //     voicemail: Number(queueStats?.voicemail || 0),
        //     avg_waiting_time: Math.round(Number(queueStats?.avg_waiting_time || 0)),
        //     avg_engage_time: Math.round(Number(queueStats?.avg_engage_time || 0)),
        // };
        return {
            limit,
            currentPage: page,
            totalItems: totalCount,
            totalPages,
            // data: {
            //     call_stats: callStats,
            //     rows: callAgentStats
            // },
            rows: callAgentStats
        };
    }
    catch (error) {
        console.error("Error fetching call Queue: ", error);
        throw new HttpException_1.HttpException(422, `Error fetching call queue: ${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
// static getCallListNew = async (tenantDbName: string, request: CallListRequest, userData: User): Promise<CallListResponse | any> => {
//     try {
//         const page = request?.page || 1;
//         const limit = request?.limit || 10;
//         const sort = request?.sort ? request?.sort : { key: "start_stamp", desc: true };
//         const sortBy = sort.key || "start_stamp";
//         const search: string = request?.search
//         const sortOrder = sort?.desc === undefined ? "DESC" : sort?.desc ? "DESC" : "ASC";
//         const filters = request?.filter || [];
//         const filterDate = request?.filter_date || {};
//         const type = request?.type || "total"; // total, voicemail, "recording"
//         let direction: string | undefined;
//         let typeVoicemail: number | undefined = undefined;
//         let extension: number[] | undefined = undefined;
//         const sequelizeInstance = getSequelizeInstance(tenantDbName);
//         const CallsHistory = initCallsHistoryModel(sequelizeInstance);
//         filters.forEach((filter) => {
//             if (filter.key === "direction") {
//                 if (filter.value === "Inbound") {
//                     direction = filter.value;
//                     typeVoicemail = 0;
//                 }
//                 if (filter.value === "Outbound" || filter.value === "Missed") {
//                     direction = filter.value;
//                 }
//             } else if (filter.key === "status") {
//                 if (filter.value === "Voicemail") {
//                     typeVoicemail = 1;
//                 }
//             } else if (filter.key === "extension" && filter.value) {
//                 if (Array.isArray(filter.value)) {
//                     extension = filter.value.map(Number);
//                 }
//             }
//         });
//         let whereCallHistoryQuery: object = { direction: { [Op.ne]: "local" }, is_deleted: "N" };
//         let parsedPermission: any;
//         if (typeof request?.permission === 'string') {
//             parsedPermission = JSON.parse(request.permission);
//         } else if (typeof request?.permission === 'object') {
//             parsedPermission = request.permission;
//         } else {
//             parsedPermission = null;
//         }
//         let reportCallLogPermission = parsedPermission?.plan_features?.reports?.access?.CALL_LOG?.call_report_permission;
//         if (reportCallLogPermission?.himself == true) {
//             whereCallHistoryQuery = {
//                 ...whereCallHistoryQuery,
//                 [Op.or]: [
//                     literal(`FIND_IN_SET(${userData?.extension}, members)`),
//                     { extension: userData?.extension },
//                     { destination_number: userData?.extension },
//                     { forward_value: userData?.extension },
//                 ],
//             };
//         } else if (reportCallLogPermission?.team == true) {
//             // const DepartmentModel = Department(sequelizeInstance);
//             // const getDepartments = await DepartmentModel.findAll({
//             //     where: literal(`JSON_EXTRACT(manager, '$.user_uuid') = '${userData?.userUuid}'`)
//             // });
//             // let memberExtension: any = [];
//             // for (const dept of getDepartments) {
//             //     let parsedMembers = (dept.members) ? JSON.parse(dept.members) : null;
//             //     if (parsedMembers) {
//             //         for (let member of parsedMembers) {
//             //             memberExtension.push(member?.value);
//             //         }
//             //     }
//             // }
//             // const extensions = memberExtension ?? [];
//             // const extensionConditions = extensions.map(ext => `FIND_IN_SET('${ext}', members)`).join(' OR ');
//             // whereCallHistoryQuery = {
//             //     ...whereCallHistoryQuery,
//             //     [Op.or]: [
//             //         literal(`(${extensionConditions})`),
//             //         { extension: { [Op.in]: memberExtension } },
//             //         { destination_number: { [Op.in]: memberExtension } },
//             //         { forward_value: { [Op.in]: memberExtension } },
//             //     ],
//             // }
//         }
//         let callHistoryQuery: any = {
//             attributes: [
//                 "id",
//                 "xml_cdr_uuid",
//                 "accountcode",
//                 "contact_uuid",
//                 "contact_name",
//                 "domain_name",
//                 "recording_file",
//                 "extension",
//                 "is_voicemail",
//                 "did_name",
//                 [fn("SEC_TO_TIME", col("billsec")), "billsec"] as unknown as [
//                     string,
//                     string,
//                 ],
//                 "start_stamp",
//                 "caller_id_number",
//                 "caller_destination",
//                 "destination_number",
//                 "forward_type",
//                 "forward_value",
//                 "forward_name",
//                 "sipcall_id",
//                 "bridge_uuid",
//                 "charge",
//                 [
//                     literal(`if(bridge_uuid='' AND direction='Inbound' AND is_voicemail=0, 'Missed', direction)`) as unknown as string,
//                     "direction",
//                 ] as [string, string],
//                 "status",
//                 "transcript_file",
//                 "members",
//                 "seen_at",
//                 [literal(`COUNT(sipcall_id)`), "count"]
//                 // [literal(`COUNT(sipcall_id)`), "count"] as unknown as [
//                 //     string,
//                 //     string,
//                 // ],
//             ],
//             where: { ...whereCallHistoryQuery },
//             limit,
//             offset: (page - 1) * limit,
//             order: [[sortBy, sortOrder] as [string, "ASC" | "DESC"]],
//             group: ["sipcall_id"],
//             // distinct: true,
//             logging: true
//         };
//         if (filters.some((filter) => filter.key === "direction")) {
//             const directionFilter = filters.find(
//                 (filter) => filter.key === "direction",
//             );
//             if (directionFilter?.value === "Missed") {
//                 // Include only "Missed"
//                 callHistoryQuery.where = {
//                     ...callHistoryQuery.where,
//                     [Op.and]: Sequelize.where(literal(`IF(bridge_uuid='' AND direction='Inbound' AND is_voicemail=0, 'Missed', direction)`), "Missed"),
//                 };
//             } else if (directionFilter?.value === "Outbound") {
//                 callHistoryQuery.where = {
//                     ...callHistoryQuery.where,
//                     direction: "Outbound",
//                 };
//             } else {
//                 // // Exclude "Missed"
//                 // callHistoryQuery.where = {
//                 //     ...callHistoryQuery.where,
//                 //     [Op.and]: Sequelize.where(
//                 //         literal(`IF(bridge_uuid='' AND direction='Inbound', 'Missed', direction)`),
//                 //         { [Op.ne]: "Missed" },
//                 //     ),
//                 // };
//                 // Exclude "Missed" and "Outbound"
//                 callHistoryQuery.where = {
//                     ...callHistoryQuery.where,
//                     [Op.and]: Sequelize.where(
//                         literal(`IF(bridge_uuid='' AND direction='Inbound', 'Missed', direction)`),
//                         {
//                             [Op.notIn]: ["Missed", "Outbound"],
//                         }
//                     ),
//                 };
//             }
//         }
//         // Additional filtering based on type and voicemail
//         if (type !== "total") {
//             if (typeVoicemail === 0) {
//                 callHistoryQuery.where["is_voicemail"] = 0;
//             }
//             if (type === "voicemail") {
//                 callHistoryQuery.where["is_voicemail"] = 1;
//                 callHistoryQuery.where["direction"] = { [Op.eq]: "Inbound" } as any;
//             }
//             if (direction) {
//                 if (direction != 'Missed') {
//                     callHistoryQuery.where["direction"] = { [Op.eq]: direction } as any;
//                 }
//             }
//             if (type === "recording") {
//                 callHistoryQuery.where["is_voicemail"] = 0;
//                 callHistoryQuery.where["recording_file"] = {
//                     [Op.and]: [
//                         { [Op.ne]: null }, // Check recording_file is not null
//                         { [Op.ne]: "" }, // Check recording_file is not an empty string
//                     ],
//                 };
//             }
//         }
//         if (extension && extension?.length > 0) {
//             callHistoryQuery.where["extension"] = { [Op.in]: extension };
//         }
//         const filterConditions = await filterCallHistory(filters, type);
//         let filterDateWhere: any = {};
//         if (filterDate && typeof filterDate === 'object') {
//             if ('from' in filterDate && 'to' in filterDate) {
//                 const fromDate = `${filterDate.from} 00:00:00`;
//                 const toDate = `${filterDate.to} 23:59:59`;
//                 filterDateWhere.start_stamp = { [Op.between]: [fromDate, toDate] };
//             }
//         }
//         if (search) {
//             callHistoryQuery.where[Op.or as any] = [
//                 'status',
//                 'direction',
//                 'caller_id_number',
//                 'caller_destination',
//                 'destination_number',
//             ].map((field) => ({
//                 [field]: { [Op.like]: `%${search}%` },
//             }));
//         }
//         callHistoryQuery.where = {
//             ...callHistoryQuery.where, // Existing `where` conditions
//             ...filterConditions,
//             ...filterDateWhere
//         };
//         const { count, rows }: any = await CallsHistory.findAndCountAll(callHistoryQuery);
//         let totalCount = 0;
//         if (Array.isArray(count)) {
//             totalCount = count?.length ? count?.length : 0;
//         }
//         const totalPages = Math.ceil(totalCount / limit);
//         rows.forEach((dataVal: any) => {
//             dataVal.setDataValue("via_did", dataVal.direction === "Inbound" || dataVal.direction === "Missed" ? dataVal.caller_destination : dataVal.caller_id_number);
//             dataVal.caller_id_number = dataVal.direction === "Outbound" ? dataVal.extension : dataVal.caller_id_number;
//             dataVal.setDataValue("start_stamp_format", dataVal.start_stamp ? new Date(dataVal.start_stamp).toISOString().split("T")[0] : null);
//             if (dataVal.recording_file) {
//                 dataVal.setDataValue("recording_file_url", `${dataVal.recording_file}`);
//                 if (dataVal.transcript_file) {
//                     dataVal.setDataValue("transcript_file_url", `${dataVal.transcript_file}`);
//                 }
//             }
//         });
//         // const missedCount = await CallsHistory.count({
//         //     where: {
//         //         ...whereCallHistoryQuery,
//         //         direction: "Inbound",
//         //         is_voicemail: 0,
//         //         bridge_uuid: "",
//         //     },
//         //     group: ["sipcall_id"],
//         // });
//         // const inboundCount = await CallsHistory.count({
//         //     where: {
//         //         ...whereCallHistoryQuery,
//         //         direction: { [Op.like]: "Inbound" },
//         //         is_voicemail: 0,
//         //         bridge_uuid: { [Op.ne]: "" },
//         //     },
//         //     group: ["sipcall_id"],
//         // });
//         // const voicemailCount = await CallsHistory.count({
//         //     where: {
//         //         ...whereCallHistoryQuery,
//         //         direction: "Inbound",
//         //         is_voicemail: 1,
//         //     },
//         //     group: ["sipcall_id"],
//         // });
//         // const outboundCount = await CallsHistory.count({
//         //     where: {
//         //         ...whereCallHistoryQuery,
//         //         direction: { [Op.like]: "Outbound" },
//         //     },
//         //     group: ["sipcall_id"],
//         // });
//         // const totalHistoryCount = await CallsHistory.count({
//         //     where: {
//         //         ...whereCallHistoryQuery,
//         //         direction: { [Op.in]: ["Inbound", "Outbound"] },
//         //     },
//         //     group: ["sipcall_id"],
//         // });
//         // const total = totalHistoryCount?.length;
//         // const inbound = inboundCount?.length;
//         // const missed = missedCount?.length;
//         // const voicemail = voicemailCount?.length;
//         // const outbound = outboundCount?.length;
//         // // Fetch total duration of calls
//         // const totalDurationResult = await CallsHistory.findOne({
//         //     attributes: [[fn("SUM", col("billsec")), "billsec"]],
//         //     where: {
//         //         ...whereCallHistoryQuery,
//         //         bridge_uuid: { [Op.ne]: "" }
//         //     }
//         // });
//         // const totalDuration = totalDurationResult ? totalDurationResult.get("billsec") : 0;
//         let missed = 0;
//         let inbound = 0;
//         let voicemail = 0;
//         let outbound = 0;
//         let total = totalCount;
//         let totalDuration = 0;
//         for (const rowVal of rows) {
//             if (rowVal?.direction == 'Missed' && rowVal?.is_voicemail == false && rowVal?.bridge_uuid == '') {
//                 missed = missed + 1;
//             }
//             if (rowVal?.direction == 'Inbound' && rowVal?.is_voicemail == false && rowVal?.bridge_uuid != '') {
//                 inbound = inbound + 1;
//             }
//             if (rowVal?.direction == 'Inbound' && rowVal?.is_voicemail == true) {
//                 voicemail = voicemail + 1;
//             }
//             if (rowVal?.direction == 'Outbound') {
//                 outbound = outbound + 1;
//             }
//             if (rowVal?.bridge_uuid != '') {
//                 totalDuration = await CommonHelper.parseTimeToSeconds(rowVal?.billsec) + totalDuration;
//             }
//         }
//         const data = {
//             total_calls: total,
//             inbound_calls: inbound,
//             outbound_calls: outbound,
//             missed_calls: missed,
//             voicemail: voicemail,
//             total_duration: totalDuration,
//         };
//         return {
//             limit: limit,
//             currentPage: page,
//             totalItems: totalCount,
//             totalPages: totalPages,
//             call_stats: data,
//             rows: type !== "stats" ? rows : [],
//         };
//     } catch (error) {
//         console.error("Error fetching call history: ", error);
//         throw new HttpException(422, `${error?.message}`);
//     }
// };
CallListRepository.getCallListStats = async (tenantDbName, request, authUser) => {
    const sequelizeInstance = (0, database_1.default)(tenantDbName);
    // Initialize the CallsHistory model
    const CallsHistory = (0, CallHistoryModel_1.initCallsHistoryModel)(sequelizeInstance);
    try {
        let whereCallHistoryQuery = {
            direction: { [sequelize_1.Op.ne]: "local" },
            is_deleted: "N",
        };
        const missedCount = await CallsHistory.count({
            where: Object.assign(Object.assign({}, whereCallHistoryQuery), { direction: "Inbound", is_voicemail: 0, billsec: 0 }),
            group: ["sipcall_id"],
        });
        const inboundCount = await CallsHistory.count({
            where: Object.assign(Object.assign({}, whereCallHistoryQuery), { direction: "Inbound", is_voicemail: 0, billsec: { [sequelize_1.Op.gt]: 0 } }),
            group: ["sipcall_id"],
        });
        const voicemailCount = await CallsHistory.count({
            where: Object.assign(Object.assign({}, whereCallHistoryQuery), { direction: "Inbound", is_voicemail: 1 }),
            group: ["sipcall_id"],
        });
        const outboundCount = await CallsHistory.count({
            where: Object.assign(Object.assign({}, whereCallHistoryQuery), { direction: "Outbound" }),
            group: ["sipcall_id"],
        });
        const totalHistoryCount = await CallsHistory.count({
            where: Object.assign(Object.assign({}, whereCallHistoryQuery), { direction: {
                    [sequelize_1.Op.in]: ["Inbound", "Outbound"],
                } }),
            group: ["sipcall_id"],
        });
        const total = totalHistoryCount === null || totalHistoryCount === void 0 ? void 0 : totalHistoryCount.length;
        const inbound = inboundCount === null || inboundCount === void 0 ? void 0 : inboundCount.length;
        const missed = missedCount === null || missedCount === void 0 ? void 0 : missedCount.length;
        const voicemail = voicemailCount === null || voicemailCount === void 0 ? void 0 : voicemailCount.length;
        const outbound = outboundCount === null || outboundCount === void 0 ? void 0 : outboundCount.length;
        // Fetch total duration of calls
        const totalResult = await CallsHistory.findOne({
            attributes: [
                [(0, sequelize_1.fn)("SUM", (0, sequelize_1.col)("billsec")), "totalDuration"],
                [(0, sequelize_1.fn)("SUM", (0, sequelize_1.col)("charge")), "totalCharge"],
            ],
            where: Object.assign(Object.assign({}, whereCallHistoryQuery), { billsec: { [sequelize_1.Op.gt]: 0 } })
        });
        const totalDuration = (totalResult === null || totalResult === void 0 ? void 0 : totalResult.get("totalDuration")) || 0;
        const totalCharge = (totalResult === null || totalResult === void 0 ? void 0 : totalResult.get("totalCharge")) || 0;
        const data = {
            total_calls: total,
            inbound_calls: inbound,
            outbound_calls: outbound,
            missed_calls: missed,
            voicemail: voicemail,
            total_duration: totalDuration,
            total_charge: totalCharge,
        };
        return Object.assign({}, data);
    }
    catch (error) {
        console.error("Error fetching call history: ", error);
        throw new Error(`Failed to fetch call history. ${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
CallListRepository.callGraph = async (tenantDbName, request, authUser) => {
    var _b, _c, _d, _e, _f, _g, _h;
    const sequelizeInstance = (0, database_1.default)(tenantDbName);
    const CallsHistory = (0, CallHistoryModel_1.initCallsHistoryModel)(sequelizeInstance);
    const dataAr = [];
    const now = (0, moment_timezone_1.default)();
    const weekStartDate = now.clone().startOf("week").format("YYYY-MM-DD 00:00:00");
    const weekEndDate = now.clone().startOf("week").add(6, "days").format("YYYY-MM-DD 23:59:59");
    let whereCallGraphQuery = {
        direction: {
            [sequelize_1.Op.ne]: "local",
            [sequelize_1.Op.in]: ["Inbound", "Outbound"],
        },
        is_deleted: "N",
        start_stamp: {
            [sequelize_1.Op.between]: [weekStartDate, weekEndDate],
        },
    };
    let parsedPermission;
    if (typeof (request === null || request === void 0 ? void 0 : request.permission) === 'string') {
        parsedPermission = JSON.parse(request.permission);
    }
    else if (typeof (request === null || request === void 0 ? void 0 : request.permission) === 'object') {
        parsedPermission = request.permission;
    }
    else {
        parsedPermission = null;
    }
    let reportCallLogPermission = (_e = (_d = (_c = (_b = parsedPermission === null || parsedPermission === void 0 ? void 0 : parsedPermission.plan_features) === null || _b === void 0 ? void 0 : _b.reports) === null || _c === void 0 ? void 0 : _c.access) === null || _d === void 0 ? void 0 : _d.CALL_LOG) === null || _e === void 0 ? void 0 : _e.call_report_permission;
    /* Same scope resolution as the report lists above. The `team` branch
       below has always been entirely commented out, so a team-only role
       produced no filter here either. */
    if ((0, callHistoryFilter_1.resolveCallLogScope)(parsedPermission, authUser) === "own") {
        whereCallGraphQuery = Object.assign(Object.assign({}, whereCallGraphQuery), { [sequelize_1.Op.or]: (0, callHistoryFilter_1.ownCallsOnly)(authUser === null || authUser === void 0 ? void 0 : authUser.extension) });
    }
    else if ((reportCallLogPermission === null || reportCallLogPermission === void 0 ? void 0 : reportCallLogPermission.team) == true) {
        // const CallsHistory = initCallsHistoryModel(sequelizeInstance);
        // const getAllCallHistory = await CallsHistory.findAll({ where: {forward_type: } });
        // const DepartmentModel = Department(sequelizeInstance);
        // const getDepartments = await DepartmentModel.findAll({
        //     where: literal(`JSON_EXTRACT(manager, '$.user_uuid') = '${authUser?.userUuid}'`)
        // });
        // let memberExtension: any = [];
        // for (const dept of getDepartments) {
        //     let parsedMembers = (dept.members) ? JSON.parse(dept.members) : null;
        //     if (parsedMembers) {
        //         for (let member of parsedMembers) {
        //             memberExtension.push(member?.value);
        //         }
        //     }
        // }
        // const extensions = memberExtension ?? [];
        // const extensionConditions = extensions.map(ext => `FIND_IN_SET('${ext}', members)`).join(' OR ');
        // whereCallGraphQuery = {
        //     ...whereCallGraphQuery,
        //     [Op.or]: [
        //         literal(`(${extensionConditions})`),
        //         { extension: { [Op.in]: memberExtension } },
        //         { destination_number: { [Op.in]: memberExtension } },
        //         { forward_value: { [Op.in]: memberExtension } },
        //     ],
        // }
    }
    let callHistoryQuery = await CallsHistory.findAll({
        where: Object.assign({}, whereCallGraphQuery),
        attributes: [
            "xml_cdr_uuid",
            "sipcall_id",
            "bridge_uuid",
            "direction",
            "start_stamp",
            "is_voicemail",
            "billsec",
            [sequelize_1.Sequelize.fn("DAYNAME", sequelize_1.Sequelize.col("start_stamp")), "day"],
        ],
        group: ["sipcall_id"],
        order: [["start_stamp", "ASC"]],
    });
    callHistoryQuery = await (0, callHistoryFilter_1.filterCallHistoryByRole)(callHistoryQuery, authUser, true);
    const callHistory = callHistoryQuery;
    const totalCalls = callHistory.length;
    let incomingCalls = 0;
    let missedCalls = 0;
    let voicemail = 0;
    let outgoingCalls = 0;
    if (totalCalls > 0) {
        for (const callHistoryVal of callHistory) {
            const weekDayIndex = await _a.checkDayIndex(callHistoryVal.get("day").toLowerCase());
            if (!dataAr[weekDayIndex]) {
                dataAr[weekDayIndex] = {
                    inbound: [],
                    outbound: [],
                    missed: [],
                    voicemail: [],
                    all: [],
                };
            }
            if (callHistoryVal.direction === "Inbound") {
                const billsec = Number((_h = (_g = (_f = callHistoryVal.get) === null || _f === void 0 ? void 0 : _f.call(callHistoryVal, "billsec")) !== null && _g !== void 0 ? _g : callHistoryVal.billsec) !== null && _h !== void 0 ? _h : 0);
                if (billsec > 0 &&
                    callHistoryVal.is_voicemail === false) {
                    dataAr[weekDayIndex].inbound.push(callHistoryVal);
                }
                else if (billsec === 0 &&
                    callHistoryVal.is_voicemail === false) {
                    dataAr[weekDayIndex].missed.push(callHistoryVal);
                }
                else if (callHistoryVal.is_voicemail === true) {
                    dataAr[weekDayIndex].voicemail.push(callHistoryVal);
                }
            }
            if (callHistoryVal.direction === "Outbound") {
                dataAr[weekDayIndex].outbound.push(callHistoryVal);
            }
            dataAr[weekDayIndex].all.push(callHistoryVal);
        }
    }
    const weekData = {};
    for (const dayIndex in dataAr) {
        weekData[dayIndex] = {
            inbound: dataAr[dayIndex]["inbound"] ? dataAr[dayIndex]["inbound"].length : 0,
            outbound: dataAr[dayIndex]["outbound"] ? dataAr[dayIndex]["outbound"].length : 0,
            missed: dataAr[dayIndex]["missed"] ? dataAr[dayIndex]["missed"].length : 0,
            voicemail: dataAr[dayIndex]["voicemail"] ? dataAr[dayIndex]["voicemail"].length : 0,
            all: dataAr[dayIndex]["all"] ? dataAr[dayIndex]["all"].length : 0,
            day_index: parseInt(dayIndex),
        };
    }
    const finalWeekDataAr = [];
    for (let i = 0; i < 7; i++) {
        finalWeekDataAr[i] = weekData[i] || {
            inbound: 0,
            outbound: 0,
            missed: 0,
            voicemail: 0,
            all: 0,
            day_index: i,
        };
        incomingCalls += finalWeekDataAr[i].inbound;
        missedCalls += finalWeekDataAr[i].missed;
        voicemail += finalWeekDataAr[i].voicemail;
        outgoingCalls += finalWeekDataAr[i].outbound;
    }
    const dayLabels = [];
    for (let i = 0; i < 7; i++) {
        dayLabels.push(now.clone().startOf("week").add(i, "days").format("ddd, DD"));
    }
    const call_stats = await _a.getCallListStats(tenantDbName, request, authUser);
    return {
        success: true,
        message: "Call history retrieved successfully.",
        data: {
            call_stats,
            graph_data: {
                labels: dayLabels,
                datasets: [
                    {
                        label: "Answered Calls",
                        data: finalWeekDataAr.map((day) => day.inbound),
                        backgroundColor: "#26C3F6",
                    },
                    {
                        label: "Outgoing Calls",
                        data: finalWeekDataAr.map((day) => day.outbound),
                        backgroundColor: "#015023",
                    },
                    {
                        label: "Missed Calls",
                        data: finalWeekDataAr.map((day) => day.missed),
                        backgroundColor: "#FF4E43",
                    },
                    {
                        label: "Voicemail",
                        data: finalWeekDataAr.map((day) => day.voicemail),
                        backgroundColor: "#b98077",
                    },
                ],
            },
            //data: type !== "stats" ? rows : [],
        },
    };
};
// static reportLiveDashboard = async (tenantDbName: string, request: any, authUser: User): Promise<CallListResponse | any> => {
//     try {
//         const sequelizeInstance = getSequelizeInstance(tenantDbName);
//         initCallsHistoryModel(sequelizeInstance);
//         let timezone = request?.timezone || "Asia/Kolkata";
//         if (timezone === "Asia/Calcutta") timezone = "Asia/Kolkata";
//         const now = timezone ? moment.tz(timezone) : moment();
//         const startDate = now.clone().startOf("day").format("YYYY-MM-DD HH:mm:ss");
//         const endDate = now.clone().endOf("day").format("YYYY-MM-DD HH:mm:ss");
//         let whereCallGraphQuery: any = {
//             direction: {
//                 [Op.ne]: "local",
//                 [Op.in]: ["Inbound", "Outbound"],
//             },
//             is_deleted: "N",
//             start_stamp: {
//                 [Op.between]: [startDate, endDate],
//             },
//         };
//         let parsedPermission: any;
//         if (typeof request?.permission === "string") {
//             parsedPermission = JSON.parse(request.permission);
//         } else if (typeof request?.permission === "object") {
//             parsedPermission = request.permission;
//         } else {
//             parsedPermission = null;
//         }
//         const reportCallLogPermission =
//             parsedPermission?.plan_features?.reports?.access?.CALL_LOG?.call_report_permission;
//         if (reportCallLogPermission?.himself === true && authUser?.extension) {
//             whereCallGraphQuery = {
//                 ...whereCallGraphQuery,
//                 [Op.or]: [
//                     literal(`FIND_IN_SET(${authUser?.extension}, members)`),
//                     { extension: authUser?.extension },
//                     { destination_number: authUser?.extension },
//                     { forward_value: authUser?.extension },
//                 ],
//             };
//         }
//         // Role-based filter (Agent/InvitedAgent/AgencyStaff)
//         whereCallGraphQuery = await this.cdrRoleBaseFilter(
//             { ...whereCallGraphQuery },
//             authUser,
//         );
//         const queryGenerator = sequelizeInstance.getQueryInterface().queryGenerator as any;
//         const whereSQL = queryGenerator.getWhereConditions(
//             whereCallGraphQuery,
//             "call_history",
//         );
//         const whereClause = whereSQL || "1=1";
//         const serviceLevelThreshold = 20;
//         const statsRows = (await sequelizeInstance.query(
//             `
//             SELECT
//                 COUNT(DISTINCT sipcall_id) AS total_today,
//                 COUNT(DISTINCT CASE WHEN direction = 'Inbound' THEN sipcall_id END) AS inbound,
//                 COUNT(DISTINCT CASE WHEN direction = 'Outbound' THEN sipcall_id END) AS outbound,
//                 COUNT(DISTINCT CASE
//                     WHEN direction = 'Inbound'
//                     AND is_voicemail = 0
//                     AND (bridge_uuid IS NULL OR bridge_uuid = '')
//                     AND (forward_type IS NULL OR forward_type != 'QUEUE')
//                     THEN sipcall_id END) AS missed,
//                 COUNT(DISTINCT CASE
//                     WHEN direction = 'Inbound'
//                     AND is_voicemail = 0
//                     AND forward_type = 'QUEUE'
//                     AND (bridge_uuid IS NULL OR bridge_uuid = '')
//                     AND end_stamp IS NOT NULL
//                     THEN sipcall_id END) AS abandoned,
//                 COUNT(DISTINCT CASE
//                     WHEN end_stamp IS NULL
//                     AND bridge_uuid IS NOT NULL
//                     AND bridge_uuid != ''
//                     THEN sipcall_id END) AS active_calls,
//                 COUNT(DISTINCT CASE
//                     WHEN end_stamp IS NULL
//                     AND direction = 'Inbound'
//                     AND is_voicemail = 0
//                     AND (bridge_uuid IS NULL OR bridge_uuid = '')
//                     AND forward_type = 'QUEUE'
//                     THEN sipcall_id END) AS calls_waiting,
//                 COUNT(DISTINCT CASE
//                     WHEN end_stamp IS NULL
//                     AND forward_type = 'IVR'
//                     THEN sipcall_id END) AS in_ivr,
//                 COUNT(DISTINCT CASE
//                     WHEN status IN ('CALLBACK', 'Callback', 'callback')
//                     THEN sipcall_id END) AS callbacks,
//                 COUNT(DISTINCT CASE
//                     WHEN direction = 'Inbound'
//                     AND is_voicemail = 0
//                     THEN sipcall_id END) AS total_inbound_non_voicemail,
//                 COUNT(DISTINCT CASE
//                     WHEN direction = 'Inbound'
//                     AND is_voicemail = 0
//                     AND bridge_uuid IS NOT NULL
//                     AND bridge_uuid != ''
//                     THEN sipcall_id END) AS answered_inbound,
//                 COUNT(DISTINCT CASE
//                     WHEN direction = 'Inbound'
//                     AND is_voicemail = 0
//                     AND bridge_uuid IS NOT NULL
//                     AND bridge_uuid != ''
//                     AND waitsec IS NOT NULL
//                     AND waitsec != ''
//                     AND CAST(waitsec AS UNSIGNED) <= ${serviceLevelThreshold}
//                     THEN sipcall_id END) AS answered_within_sl,
//                 AVG(CASE
//                     WHEN direction = 'Inbound'
//                     AND is_voicemail = 0
//                     AND bridge_uuid IS NOT NULL
//                     AND bridge_uuid != ''
//                     AND waitsec IS NOT NULL
//                     AND waitsec != ''
//                     THEN CAST(waitsec AS UNSIGNED) END) AS avg_speed_answer,
//                 MAX(CASE
//                     WHEN direction = 'Inbound'
//                     AND is_voicemail = 0
//                     AND bridge_uuid IS NOT NULL
//                     AND bridge_uuid != ''
//                     AND waitsec IS NOT NULL
//                     AND waitsec != ''
//                     THEN CAST(waitsec AS UNSIGNED) END) AS max_wait_time,
//                 AVG(CASE
//                     WHEN bridge_uuid IS NOT NULL
//                     AND bridge_uuid != ''
//                     THEN (
//                         CASE
//                             WHEN waitsec IS NOT NULL AND waitsec != ''
//                             THEN (duration - CAST(waitsec AS UNSIGNED))
//                             ELSE duration
//                         END
//                     ) END) AS avg_handle_time,
//                 AVG(CASE
//                     WHEN bridge_uuid IS NOT NULL
//                     AND bridge_uuid != ''
//                     THEN billsec END) AS avg_talk_time,
//                 AVG(CASE
//                     WHEN bridge_uuid IS NOT NULL
//                     AND bridge_uuid != ''
//                     THEN GREATEST(
//                         (
//                             CASE
//                                 WHEN waitsec IS NOT NULL AND waitsec != ''
//                                 THEN (duration - CAST(waitsec AS UNSIGNED))
//                                 ELSE duration
//                             END
//                         ) - COALESCE(billsec, 0),
//                         0
//                     ) END) AS avg_hold_time,
//                 MAX(CASE
//                     WHEN end_stamp IS NULL
//                     AND bridge_uuid IS NOT NULL
//                     AND bridge_uuid != ''
//                     THEN TIMESTAMPDIFF(SECOND, start_stamp, NOW())
//                     END) AS longest_active
//             FROM call_history
//             WHERE ${whereClause}
//             `,
//             { type: QueryTypes.SELECT },
//         )) as unknown as Array<any>;
//         const stats = statsRows?.[0] || {};
//         const totalToday = Number(stats.total_today || 0);
//         const inbound = Number(stats.inbound || 0);
//         const outbound = Number(stats.outbound || 0);
//         const missed = Number(stats.missed || 0);
//         const abandoned = Number(stats.abandoned || 0);
//         const activeCalls = Number(stats.active_calls || 0);
//         const callsWaiting = Number(stats.calls_waiting || 0);
//         const inIvr = Number(stats.in_ivr || 0);
//         const callbacks = Number(stats.callbacks || 0);
//         const totalInboundNonVm = Number(stats.total_inbound_non_voicemail || 0);
//         const answeredWithinSl = Number(stats.answered_within_sl || 0);
//         const serviceLevel = (totalInboundNonVm > 0) ? Math.round((answeredWithinSl / totalInboundNonVm) * 100) : 0;
//         const avgSpeedAnswer = Math.round(Number(stats.avg_speed_answer || 0));
//         const maxWaitTime = Math.round(Number(stats.max_wait_time || 0));
//         const avgHandleTime = Math.round(Number(stats.avg_handle_time || 0));
//         const avgTalkTime = Math.round(Number(stats.avg_talk_time || 0));
//         const avgHoldTime = Math.round(Number(stats.avg_hold_time || 0));
//         const longestActive = Math.round(Number(stats.longest_active || 0));
//         const call_stats = {
//             total_today: totalToday,
//             inbound,
//             outbound,
//             active_calls: activeCalls,
//             calls_waiting: callsWaiting,
//             in_ivr: inIvr,
//             abandoned,
//             missed,
//             callbacks,
//             service_level: serviceLevel,
//             avg_speed_answer: avgSpeedAnswer,
//             avg_handle_time: avgHandleTime,
//             avg_talk_time: avgTalkTime,
//             avg_hold_time: avgHoldTime,
//             avg_wrap_up: 0,
//             max_wait_time: maxWaitTime,
//             longest_active: longestActive,
//         };
//         return {
//             success: true,
//             message: "Live dashboard states",
//             data: {
//                 call_stats,
//             },
//         };
//     } catch (error) {
//         console.error("Error fetching live dashboard stats: ", error);
//         throw new HttpException(422, `Error fetching live dashboard stats: ${error?.message}`);
//     }
// }
CallListRepository.callHistoryById = async (tenantDbName, authUser, uuid, request) => {
    const page = (request === null || request === void 0 ? void 0 : request.page) || 1;
    const limit = (request === null || request === void 0 ? void 0 : request.limit) || 10;
    const sort = (request === null || request === void 0 ? void 0 : request.sort) || { key: "start_stamp", desc: true };
    const sortBy = sort.key || "start_stamp";
    const sortOrder = sort.desc ? "DESC" : "ASC";
    const requestType = request === null || request === void 0 ? void 0 : request.request_type;
    const sequelizeInstance = (0, database_1.default)(tenantDbName);
    // Initialize the CallsHistory model
    const CallsHistory = (0, CallHistoryModel_1.initCallsHistoryModel)(sequelizeInstance);
    const data = await CallsHistory.findAll({
        where: {
            sipcall_id: uuid,
            is_deleted: "N",
        },
        attributes: [
            "xml_cdr_uuid",
            "sipcall_id",
            "accountcode",
            "contact_name",
            "domain_name",
            "recording_file",
            "extension",
            "is_voicemail",
            "did_name",
            [(0, sequelize_1.fn)("SEC_TO_TIME", (0, sequelize_1.col)("billsec")), "billsec"],
            [(0, sequelize_1.fn)("SEC_TO_TIME", (0, sequelize_1.col)("recording_duration")), "recording_duration"],
            "start_stamp",
            "caller_id_number",
            "display_caller_number",
            "caller_destination",
            "destination_number",
            "forward_type",
            "forward_value",
            "forward_name",
            "sipcall_id",
            "bridge_uuid",
            "charge",
            "duration",
            [
                (0, sequelize_1.literal)(`IF(billsec=0 AND direction='Inbound', 'Missed', direction)`),
                "direction",
            ],
            "status",
            "transcript_file",
            "members",
            "seen_at",
            /*MCM_CALL_QUALITY_COLS*/ "mos", "quality_percentage", "jitter_ms", "packet_loss_pct", "rtp_packets",
        ],
        order: [["start_stamp", "DESC"]],
        limit: limit,
    });
    /*MCM_RECORDING_SCOPE_V1*/
    /* The row is fetched by sipcall_id alone, so before this any signed-in
       person could read any colleague's call - recording file name included -
       by putting its id in the path. Re-checked per row, not per page. */
    {
        const mcmScope = require("../utils/tenantRecordingScope");
        const mcmCaller = mcmScope.callerFromUser(authUser);
        const mcmReach = (authUser && authUser.queueReach) || { unresolved: true, queues: [] };
        for (const mcmRow of (data || [])) {
            const mcmValues = mcmRow.dataValues || mcmRow;
            const mcmDecision = mcmScope.guardRow(mcmCaller, mcmReach, mcmValues, "play");
            const mcmOutcome = mcmScope.applyMode(mcmDecision, {
                user: mcmCaller.uuid, company: mcmCaller.company_uuid,
                action: "recordings.detail", route: "report/history/" + uuid,
                call_uuid: mcmValues.sipcall_id,
            });
            if (mcmOutcome.refuse) {
                const mcmError = new Error(mcmDecision.message);
                mcmError.status = 403;
                throw mcmError;
            }
        }
    }
    // const transformedData = [];
    data.forEach((dataVal) => {
        dataVal.setDataValue("via_did", dataVal.direction === "Inbound" || dataVal.direction === "Missed" ? dataVal.caller_destination : dataVal.caller_id_number);
        dataVal.caller_id_number = dataVal.direction === "Outbound" ? dataVal.extension : dataVal.caller_id_number;
        dataVal.setDataValue("start_stamp_format", dataVal.start_stamp ? new Date(dataVal.start_stamp).toISOString().split("T")[0] : null);
        if (dataVal.recording_file) {
            dataVal.setDataValue("recording_file_url", `${dataVal.recording_file}`);
            if (dataVal.transcript_file) {
                dataVal.setDataValue("transcript_file_url", `${dataVal.transcript_file}`);
            }
        }
    });
    return {
        success: true,
        message: "Call history retrieved successfully.",
        data,
    };
};
CallListRepository.liveCallTodaySummary = async (tenantDbName, request) => {
    try {
        const sequelizeInstance = (0, database_1.default)(tenantDbName);
        const timezone = (request === null || request === void 0 ? void 0 : request.timezone) || "UTC";
        const now = moment_timezone_1.default.tz(timezone);
        const startDate = now.clone().startOf("day").utc().format("YYYY-MM-DD HH:mm:ss");
        const endDate = now.clone().endOf("day").utc().format("YYYY-MM-DD HH:mm:ss");
        const summaryRows = await sequelizeInstance.query(`
                SELECT
                    COUNT(*) AS total_call,
                    COALESCE(SUM(CASE
                        WHEN LOWER(COALESCE(direction, '')) = 'inbound'
                        THEN 1 ELSE 0 END), 0) AS inbound_call,
                    COALESCE(SUM(CASE
                        WHEN LOWER(COALESCE(direction, '')) = 'outbound'
                        THEN 1 ELSE 0 END), 0) AS outbound_call,
                    COALESCE(SUM(CASE
                        WHEN LOWER(COALESCE(direction, '')) = 'inbound'
                            AND COALESCE(is_voicemail, 0) = 0
                            AND COALESCE(billsec, 0) = 0
                        THEN 1 ELSE 0 END), 0) AS missed_call,
                    COALESCE(SUM(CASE
                        WHEN UPPER(COALESCE(forward_type, '')) = 'IVR'
                        THEN 1 ELSE 0 END), 0) AS ivr_call,
                    COALESCE(SUM(CASE
                        WHEN COALESCE(billsec, 0) > 0
                        THEN 1 ELSE 0 END), 0) AS answered_call_count,
                    COALESCE(SUM(CASE
                        WHEN LOWER(COALESCE(status, '')) IN ('ringing', 'ring')
                        THEN 1 ELSE 0 END), 0) AS ringing_call_count,
                    COALESCE(SUM(CASE
                        WHEN COALESCE(waitsec, '') <> ''
                            AND CAST(COALESCE(NULLIF(waitsec, ''), '0') AS UNSIGNED) > 0
                        THEN 1 ELSE 0 END), 0) AS hold_call_count,
                    COALESCE(SUM(CASE
                        WHEN UPPER(COALESCE(forward_type, '')) = 'QUEUE'
                        THEN 1 ELSE 0 END), 0) AS queue_call,
                    COALESCE(SUM(CASE
                        WHEN (
                            UPPER(COALESCE(forward_type, '')) = 'QUEUE'
                            AND LOWER(COALESCE(hangup_cause, '')) = 'abandoned'
                        ) OR LOWER(COALESCE(status, '')) = 'abandoned'
                        THEN 1 ELSE 0 END), 0) AS abandoned_call,
                    COALESCE(SUM(CASE
                        WHEN COALESCE(billsec, 0) > 0
                        THEN COALESCE(billsec, 0) ELSE 0 END), 0) AS total_talk_time,
                    COALESCE(SUM(
                        CAST(COALESCE(NULLIF(waitsec, ''), '0') AS UNSIGNED)
                    ), 0) AS total_wait_time,
                    COALESCE(SUM(CASE
                        WHEN COALESCE(billsec, 0) > 0
                            AND CAST(COALESCE(NULLIF(waitsec, ''), '0') AS UNSIGNED) <= 20
                        THEN 1 ELSE 0 END), 0) AS answered_within_20_sec,
                    COALESCE(SUM(CASE
                        WHEN COALESCE(billsec, 0) > 0
                        THEN CAST(COALESCE(NULLIF(waitsec, ''), '0') AS UNSIGNED)
                        ELSE 0 END), 0) AS answered_wait_time,
                    COALESCE(AVG(CAST(NULLIF(TRIM(hold_time), '') AS DECIMAL(15, 4))), 0) AS avg_hold_time,
                    COALESCE(MAX(
                        CAST(COALESCE(NULLIF(waitsec, ''), '0') AS UNSIGNED)
                    ), 0) AS max_wait_time,
                    COALESCE(AVG(CASE
                        WHEN NULLIF(TRIM(wrap_up_start_time), '') IS NOT NULL
                            AND NULLIF(TRIM(wrap_up_end_time), '') IS NOT NULL
                        THEN GREATEST(
                            TIMESTAMPDIFF(SECOND, wrap_up_start_time, wrap_up_end_time),
                            0
                        )
                        ELSE NULL END), 0) AS avg_wrap_time_sec,
                    COALESCE(MAX(COALESCE(billsec, 0)), 0) AS longest_active
                FROM call_history
                WHERE start_stamp BETWEEN :startDate AND :endDate
                    AND is_deleted = 'N'
                    AND LOWER(COALESCE(direction, '')) <> 'local'
                    AND NOT (
                        COALESCE(caller_id_number, '') REGEXP '^[0-9]{4}$'
                        AND COALESCE(destination_number, '') REGEXP '^[0-9]{4}$'
                    )
                    AND (
                        sipcall_id IS NULL
                        OR id IN (
                            SELECT MAX(deduplicated.id)
                            FROM call_history AS deduplicated
                            WHERE deduplicated.start_stamp BETWEEN :startDate AND :endDate
                                AND deduplicated.is_deleted = 'N'
                                AND LOWER(COALESCE(deduplicated.direction, '')) <> 'local'
                                AND NOT (
                                    COALESCE(deduplicated.caller_id_number, '') REGEXP '^[0-9]{4}$'
                                    AND COALESCE(deduplicated.destination_number, '') REGEXP '^[0-9]{4}$'
                                )
                            GROUP BY deduplicated.sipcall_id
                        )
                    )
                `, {
            replacements: { startDate, endDate },
            type: sequelize_1.QueryTypes.SELECT,
        });
        const row = (summaryRows === null || summaryRows === void 0 ? void 0 : summaryRows[0]) || {};
        const toNumber = (value) => {
            const numberValue = Number(value !== null && value !== void 0 ? value : 0);
            return Number.isFinite(numberValue) ? numberValue : 0;
        };
        const toFixed2 = (value) => toNumber(value).toFixed(2);
        const totalCall = toNumber(row.total_call);
        const answeredCall = toNumber(row.answered_call_count);
        const queueCall = toNumber(row.queue_call);
        const holdCall = toNumber(row.hold_call_count);
        const totalTalkTime = toNumber(row.total_talk_time);
        const totalWaitTime = toNumber(row.total_wait_time);
        const answeredWaitTime = toNumber(row.answered_wait_time);
        const answeredWithin20Sec = toNumber(row.answered_within_20_sec);
        const avgHandleTime = totalCall
            ? (totalTalkTime + totalWaitTime) / totalCall
            : 0;
        const serviceLevelPercent = totalCall
            ? (answeredWithin20Sec / totalCall) * 100
            : 0;
        const abandonedPercent = queueCall
            ? (toNumber(row.abandoned_call) / queueCall) * 100
            : 0;
        return {
            total_call: totalCall,
            inbound_call: toNumber(row.inbound_call),
            outbound_call: toNumber(row.outbound_call),
            missed_call: toNumber(row.missed_call),
            ivr_call: toNumber(row.ivr_call),
            hold_call_count: holdCall,
            ringing_call_count: toNumber(row.ringing_call_count),
            answered_call_count: answeredCall,
            avg_speed_answer: toFixed2(answeredCall ? answeredWaitTime / answeredCall : 0),
            avg_handle_time: toFixed2(avgHandleTime),
            avg_talk_time: toFixed2(totalCall ? totalTalkTime / totalCall : 0),
            avg_wrap_time_sec: toFixed2(row.avg_wrap_time_sec),
            avg_hold_time: toFixed2(row.avg_hold_time),
            max_wait_time: toNumber(row.max_wait_time),
            answered_within_20_sec: answeredWithin20Sec,
            service_level_percent: toFixed2(serviceLevelPercent),
            abandoned_in_call_percent: toFixed2(abandonedPercent),
            longest_active: toNumber(row.longest_active),
        };
    }
    catch (error) {
        console.error("Error fetching live call today summary:", error);
        throw new HttpException_1.HttpException(422, `Error fetching live call today summary: ${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
//for admin dashboard
CallListRepository.callHistorylist = async (tenantDbName, req) => {
    try {
        const sequelizeInstance = (0, database_1.default)(tenantDbName);
        if (!sequelizeInstance) {
            throw new Error(`Database connection not initialized.`);
            // return res.status(500).json({ message: "Database connection not initialized" });
        }
        const CallHistory = (0, CallHistoryModel_1.initCallsHistoryModel)(sequelizeInstance);
        const { uuid: company_uuid, limit = 100, page = 1, search = null, filter, type = null, order_by = "start_stamp", order_dir = "DESC", log_key } = req;
        const offset = (+page - 1) * +limit;
        const where = {};
        const include = [];
        where.accountcode = company_uuid;
        if (Array.isArray(filter) && filter.length) {
            (0, filterHelper_1.applyCommonFilter)(where, include, filter);
        }
        if (search) {
            where[sequelize_1.Op.or] = [
                'status',
                'direction',
                'caller_id_number',
                'caller_destination',
                'destination_number',
            ].map((field) => ({
                [field]: { [sequelize_1.Op.like]: `%${search}%` },
            }));
        }
        //summery logs
        const { logs, specs } = await (0, CallHistoryLogsService_1.summaryLogs)(CallHistory, company_uuid);
        const finalQuery = Object.assign(Object.assign({}, (where !== null && where !== void 0 ? where : {})), (log_key && specs[log_key] ? specs[log_key] : {}));
        const queryObject = {
            where: finalQuery,
            attributes: {
                exclude: ["call_flow"],
                include: [
                    [(0, sequelize_1.fn)("SEC_TO_TIME", (0, sequelize_1.col)("billsec")), "billsec"],
                    [(0, sequelize_1.literal)("cost - charge"), "profit"]
                ]
            },
            limit: Number(limit),
            offset: (page - 1) * limit,
            order: [[order_by, order_dir]],
        };
        const { count, rows } = await CallHistory.findAndCountAll(Object.assign(Object.assign({}, queryObject), { attributes: {
                exclude: ["campaign_number_uuid", "campaign_type"],
            } }));
        return {
            page,
            pageSize: limit,
            total: count,
            totalPages: Math.ceil(count / limit || 100),
            logs,
            rows,
        };
    }
    catch (error) {
        console.error("Error fetching call history:", error);
        throw new Error(`Failed to fetch calls. ${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
CallListRepository.callHistoryGraph = async (tenantDbName, req) => {
    try {
        const sequelizeInstance = (0, database_1.default)(tenantDbName);
        if (!sequelizeInstance) {
            throw new Error(`Database connection not initialized.`);
            // return res.status(500).json({ message: "Database connection not initialized" });
        }
        const CallHistory = (0, CallHistoryModel_1.initCallsHistoryModel)(sequelizeInstance);
        const { company_uuid } = req;
        const year = new Date().getFullYear();
        const startOfYear = new Date(year, 0, 1);
        const endOfYear = new Date(year, 11, 31, 23, 59, 59);
        const call_history = await CallHistory.findAll({
            where: {
                start_stamp: {
                    [sequelize_1.Op.between]: [startOfYear, endOfYear]
                },
                accountcode: company_uuid
            },
            attributes: ['start_stamp', 'xml_cdr_uuid', 'sipcall_id', 'domain_name', 'accountcode']
        });
        const monthNames = ["Jan", "Feb", "Mar", "Apr", "May", "Jun",
            "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
        const monthlyData = Array.from({ length: 12 }, (_, i) => ({
            label: monthNames[i],
            total: 0,
            inbound: 0,
            outbound: 0,
        }));
        call_history.forEach(call => {
            const month = new Date(call.start_stamp).getMonth(); // 0-11
            monthlyData[month].total += 1;
            if (call.direction == 'Inbound') {
                monthlyData[month]["expireInboundd"] += 1;
            }
            else if (call.direction == 'Outbound') {
                monthlyData[month]["Outbound"] += 1;
            }
        });
        const result = {
            callGraph: {
                title: `Yearly Call Summary for ${year}`,
                data: monthlyData,
            },
        };
        return result;
    }
    catch (error) {
        console.error("Error fetching users:", error);
        throw new Error(`Failed to fetch calls. ${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
CallListRepository.callHistoryDeleteById = async (tenantDbName, authUser, uuid) => {
    const sequelizeInstance = (0, database_1.default)(tenantDbName);
    // Initialize the CallsHistory model
    const CallsHistory = (0, CallHistoryModel_1.initCallsHistoryModel)(sequelizeInstance);
    const data = await CallsHistory.findOne({ where: { sipcall_id: uuid } });
    /*MCM_VOICEMAIL_SCOPE_V1*/
    /* The live delete reads the row and destroys it without ever looking at
       authUser. A voicemail message is only this caller's to delete if the
       mailbox is one they may hear. */
    if (data && Number(data.is_voicemail) === 1) {
        const mcmVm = require("../utils/tenantVoicemailScope");
        const mcmVmCaller = mcmVm.callerFrom(authUser);
        const mcmVmGroups = await sequelizeInstance.query("SELECT uuid, extension, members, manager FROM ring_groups", { type: sequelize_1.QueryTypes.SELECT }).catch(() => null);
        const mcmVmAllowed = mcmVm.rowAllowed({ caller: mcmVmCaller, row: data.get ? data.get({ plain: true }) : data, reach: mcmVm.reachFromGroups(mcmVmGroups, mcmVmCaller) });
        if (!mcmVmAllowed.ok) {
            const mcmVmLine = JSON.stringify({ guard: "voicemailScope", outcome: "failure", user: mcmVmCaller.uuid, action: "voicemail.delete", reason: mcmVmAllowed.reason, call_uuid: uuid });
            if (String(process.env.VOICEMAIL_SCOPE_ENFORCE || "").trim().toLowerCase() !== "enforce") {
                console.warn("voicemailScope: report mode, would have refused " + mcmVmLine);
            }
            else {
                console.error("voicemailScope: " + mcmVmLine);
                const mcmVmError = new Error("You can only delete messages in a mailbox you are named on.");
                mcmVmError.status = 403;
                throw mcmVmError;
            }
        }
    }
    /*MCM_RECORDING_SCOPE_V1*/
    /* Destroying a call record is account-owner or company-administrator only,
       and the refusal is written down. A person who may not hear a call may
       certainly not delete it. */
    {
        const mcmScope = require("../utils/tenantRecordingScope");
        const mcmCaller = mcmScope.callerFromUser(authUser);
        const mcmReach = (authUser && authUser.queueReach) || { unresolved: true, queues: [] };
        const mcmValues = data ? (data.dataValues || data) : null;
        const mcmDecision = mcmScope.guardRow(mcmCaller, mcmReach, mcmValues, "delete");
        const mcmOutcome = mcmScope.applyMode(mcmDecision, {
            user: mcmCaller.uuid, company: mcmCaller.company_uuid,
            action: "recordings.delete", route: "report/history/delete/" + uuid,
            call_uuid: mcmValues ? mcmValues.sipcall_id : null,
        });
        if (mcmOutcome.refuse) {
            const mcmError = new Error(mcmDecision.message);
            mcmError.status = 403;
            throw mcmError;
        }
    }
    if (data) {
        await data.update({ is_deleted: 'Y' });
    }
    return {
        success: true,
        message: "Call history deleted successfully."
    };
};
CallListRepository.sendVoicemail = async (request) => {
    var _b, _c, _d, _e, _f, _g, _h, _j, _k, _l;
    try {
        const responseData = [];
        if ((request === null || request === void 0 ? void 0 : request.users) && ((_b = request === null || request === void 0 ? void 0 : request.users) === null || _b === void 0 ? void 0 : _b.length) > 0) {
            for (const user of request === null || request === void 0 ? void 0 : request.users) {
                /* One person's failure must not stop the others: the caller
                   (default-api SmsController.sendVoicemail) reads this array by
                   index, so a failed person gets a null in their slot. */
                try {
                    const postedData = request === null || request === void 0 ? void 0 : request.data;
                    const sequelizeInstance = (0, database_1.default)(user === null || user === void 0 ? void 0 : user.db_name);
                    const CallsHistory = (0, CallHistoryModel_1.initCallsHistoryModel)(sequelizeInstance);
                    const callHistoryCount = await CallsHistory.count({
                        where: {
                            is_voicemail: 1,
                            recording_file: { [sequelize_1.Op.ne]: "" },
                            [sequelize_1.Op.or]: [
                                sequelize_1.Sequelize.literal(`FIND_IN_SET(${user === null || user === void 0 ? void 0 : user.extension}, members)`),
                                { forward_value: user === null || user === void 0 ? void 0 : user.extension },
                            ],
                            seen_at: null,
                        },
                    });
                    // user.voicemail_count = callHistoryCount
                    /* Where this person's notification choices are on this call.
                       See helpers/notificationSettings.ts. */
                    const storedChoices = (_c = user === null || user === void 0 ? void 0 : user.notification_settings) !== null && _c !== void 0 ? _c : user === null || user === void 0 ? void 0 : user.settings;
                    /*
                    const data = {
                      Type: postedData?.type,
                      Name: postedData?.name,
                      DID: postedData?.didNumber,
                      DIDName: postedData?.didName,
                      From: postedData?.from,
                      Time: postedData?.time,
                    };
          
                    const socketData = {
                      extension: user?.extension,
                      domain: user?.domain,
                      persist: true,
                      count: callHistoryCount,
                      data,
                    };
                    */
                    const socketData = {
                        domain: (user === null || user === void 0 ? void 0 : user.domain) ? user === null || user === void 0 ? void 0 : user.domain : '',
                        type: (postedData === null || postedData === void 0 ? void 0 : postedData.type) ? postedData === null || postedData === void 0 ? void 0 : postedData.type : '', // voicemail, voicemailgroup
                        value: (postedData === null || postedData === void 0 ? void 0 : postedData.value) ? postedData === null || postedData === void 0 ? void 0 : postedData.value : '',
                        from: ((_d = postedData === null || postedData === void 0 ? void 0 : postedData.from) === null || _d === void 0 ? void 0 : _d.trim()) ? (_e = postedData === null || postedData === void 0 ? void 0 : postedData.from) === null || _e === void 0 ? void 0 : _e.trim() : '',
                        name: (postedData === null || postedData === void 0 ? void 0 : postedData.name) ? postedData === null || postedData === void 0 ? void 0 : postedData.name : '',
                        didNumber: ((_f = postedData === null || postedData === void 0 ? void 0 : postedData.didNumber) === null || _f === void 0 ? void 0 : _f.trim()) ? (_g = postedData === null || postedData === void 0 ? void 0 : postedData.didNumber) === null || _g === void 0 ? void 0 : _g.trim() : '',
                        didName: (postedData === null || postedData === void 0 ? void 0 : postedData.didName) ? postedData === null || postedData === void 0 ? void 0 : postedData.didName : '',
                        time: (postedData === null || postedData === void 0 ? void 0 : postedData.time) ? postedData === null || postedData === void 0 ? void 0 : postedData.time : '',
                        duration: (postedData === null || postedData === void 0 ? void 0 : postedData.duration) ? postedData === null || postedData === void 0 ? void 0 : postedData.duration : '',
                        vmFile: (postedData === null || postedData === void 0 ? void 0 : postedData.vmfile) ? postedData === null || postedData === void 0 ? void 0 : postedData.vmfile : '',
                        accountCode: (user === null || user === void 0 ? void 0 : user.uuid) ? user === null || user === void 0 ? void 0 : user.uuid : '',
                        tenant_uuid: (user === null || user === void 0 ? void 0 : user.company_uuid) ? user === null || user === void 0 ? void 0 : user.company_uuid : '',
                        extension: (user === null || user === void 0 ? void 0 : user.extension) ? user === null || user === void 0 ? void 0 : user.extension : '',
                        call_id: (postedData === null || postedData === void 0 ? void 0 : postedData.callID) ? postedData === null || postedData === void 0 ? void 0 : postedData.callID : '',
                        count: callHistoryCount,
                        persist: true,
                    };
                    /*
                    const socketApiResponse = await SocketApiService.callSocketApi(
                      "push-voicemail-notification", // Socket API endpoint
                      "POST",
                      socketData,
                    );
                    */
                    // const socketApiResponse = await SocketApiService.callSocketApi(
                    //     "notification-send",
                    //     "POST",
                    //     socketData,
                    // );
                    const notificationPayload = {
                        type: "voicemail",
                        email_notification: {
                            service_type: 'SENDGRID',
                            data: {
                                to: user === null || user === void 0 ? void 0 : user.email,
                                subject: 'Voicemail',
                                body: 'SEND_VOICEMAIL',
                                template: true,
                                data: {
                                    name: user === null || user === void 0 ? void 0 : user.name,
                                    number: (_h = postedData === null || postedData === void 0 ? void 0 : postedData.from) === null || _h === void 0 ? void 0 : _h.trim(),
                                    current_date: (0, moment_timezone_1.default)().format("YYYY-MM-DD"),
                                    voicemail_url: `${process.env.MAIN_API_URL}/media/${user === null || user === void 0 ? void 0 : user.uuid}/recording/${postedData === null || postedData === void 0 ? void 0 : postedData.vmfile}`,
                                }
                            }
                        },
                        socket_notification: {
                            service_type: 'SOCKET',
                            data: socketData
                        },
                        sms_notification: {
                            service_type: 'TELNYX',
                            data: {
                                /* The number typed for voicemail alerts on the
                                   Notifications page, else the account phone. */
                                to: (0, notificationSettings_1.smsRecipientFor)(storedChoices, "voicemail", user === null || user === void 0 ? void 0 : user.phone),
                                body: `You have received ${callHistoryCount} voicemail from ${(_j = postedData === null || postedData === void 0 ? void 0 : postedData.from) === null || _j === void 0 ? void 0 : _j.trim()}`
                            }
                        },
                        device_notification: {
                            service_type: 'FIREBASE',
                            data: user
                        }
                    };
                    /* notification-api wants `{ voicemail: { email, socket, sms, push } }`
                       and answers 400 without it. The person's choices come from the
                       flat `users.notification_settings` column (default-api copies it
                       onto `settings` for this call; some callers send the column
                       itself). The old one-level wrapper is still understood. A person
                       who never chose gets every channel this payload carries. */
                    const finalNotificationPayload = {
                        notification_payload: notificationPayload,
                        notification_settings: (0, notificationSettings_1.notificationSettingsForSend)(storedChoices, "voicemail", notificationPayload),
                    };
                    const notificationApiResponse = await NotificationApiService_1.NotificationApiService.callNotificationApi("notification/send", "POST", finalNotificationPayload, // Data if it's a POST request
                    user);
                    const notificationResponse = (_l = (_k = notificationApiResponse === null || notificationApiResponse === void 0 ? void 0 : notificationApiResponse.data) === null || _k === void 0 ? void 0 : _k.data) === null || _l === void 0 ? void 0 : _l.result;
                    responseData.push(notificationResponse);
                }
                catch (userError) {
                    console.error(`sendVoicemail: could not notify ${(user === null || user === void 0 ? void 0 : user.email) || (user === null || user === void 0 ? void 0 : user.uuid) || "unknown user"}:`, (userError === null || userError === void 0 ? void 0 : userError.message) || userError);
                    responseData.push(null);
                }
            }
        }
        return responseData;
    }
    catch (error) {
        throw new HttpException_1.HttpException(422, `${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
CallListRepository.sendEmailWebhook = async (request) => {
    try {
        const sequelizeInstance = (0, database_1.default)(request === null || request === void 0 ? void 0 : request.dbName);
        if (!sequelizeInstance) {
            throw new Error(`Database connection not initialized.`);
            // return res.status(500).json({ message: "Database connection not initialized" });
        }
        const CallsHistory = (0, CallHistoryModel_1.initCallsHistoryModel)(sequelizeInstance);
        const getCallHistory = await CallsHistory.findOne({ where: { sipcall_id: request === null || request === void 0 ? void 0 : request.callId }, attributes: ['recording_file', 'transcript_file'] });
        if ((request === null || request === void 0 ? void 0 : request.type) === 'DEPARTMENT') {
            // for department
        }
        else if ((request === null || request === void 0 ? void 0 : request.type) === 'IVR') {
            // for IVR
        }
        return getCallHistory;
    }
    catch (error) {
        throw new HttpException_1.HttpException(422, `${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
CallListRepository.callContactActivity = async (tenantDbName, request) => {
    try {
        const sequelizeInstance = (0, database_1.default)(tenantDbName);
        const CallsHistory = (0, CallHistoryModel_1.initCallsHistoryModel)(sequelizeInstance);
        const page = (request === null || request === void 0 ? void 0 : request.page) || 1;
        const limit = (request === null || request === void 0 ? void 0 : request.limit) || 10;
        const sort = (request === null || request === void 0 ? void 0 : request.sort) ? request === null || request === void 0 ? void 0 : request.sort : { key: "start_stamp", desc: true };
        const sortBy = sort.key || "start_stamp";
        const sortOrder = (sort === null || sort === void 0 ? void 0 : sort.desc) === undefined ? "DESC" : (sort === null || sort === void 0 ? void 0 : sort.desc) ? "DESC" : "ASC";
        const filterDate = request === null || request === void 0 ? void 0 : request.filter_date;
        const fromDate = `${filterDate === null || filterDate === void 0 ? void 0 : filterDate.from} 00:00:00`;
        const toDate = `${filterDate === null || filterDate === void 0 ? void 0 : filterDate.to} 23:59:00`;
        const number = await CommonHelper_1.default.addPlusIfNotExist(request === null || request === void 0 ? void 0 : request.number);
        const { count, rows } = await CallsHistory.findAndCountAll({
            attributes: [
                "xml_cdr_uuid",
                "sipcall_id",
                "accountcode",
                "contact_uuid",
                "contact_name",
                "domain_name",
                "recording_file",
                "extension",
                "is_voicemail",
                "did_name",
                [(0, sequelize_1.fn)("SEC_TO_TIME", (0, sequelize_1.col)("billsec")), "billsec"],
                "start_stamp",
                "caller_id_number",
                "caller_destination",
                "destination_number",
                "forward_type",
                "forward_value",
                "forward_name",
                "sipcall_id",
                "bridge_uuid",
                "charge",
                [
                    (0, sequelize_1.literal)(`if(status IN ('BLOCKED','SPAM'), 'Blocked', if(billsec=0 AND direction='Inbound' AND is_voicemail=0, 'Missed', direction))`),
                    "direction",
                ],
                "status",
                "transcript_file",
                "members",
                "seen_at",
                [(0, sequelize_1.literal)(`COUNT(sipcall_id)`), "count"],
            ],
            where: {
                direction: { [sequelize_1.Op.ne]: "local", [sequelize_1.Op.in]: ["Inbound", "Outbound"] },
                is_deleted: "N",
                start_stamp: { [sequelize_1.Op.between]: [fromDate, toDate] },
                [sequelize_1.Op.or]: [{
                        caller_id_number: number
                    },
                    {
                        caller_destination: number
                    },
                    {
                        destination_number: number
                    }],
            },
            limit,
            offset: (page - 1) * limit,
            order: [
                [sortBy, sortOrder]
            ],
            group: ["sipcall_id"],
            distinct: true,
        });
        let totalCount = 0;
        if (Array.isArray(count)) {
            totalCount = (count === null || count === void 0 ? void 0 : count.length) ? count === null || count === void 0 ? void 0 : count.length : 0;
        }
        const totalPages = Math.ceil(totalCount / limit);
        return {
            limit,
            currentPage: page,
            totalItems: totalCount,
            totalPages,
            calls: rows,
        };
    }
    catch (error) {
        throw new HttpException_1.HttpException(422, `${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
CallListRepository.xmlBasedCallLogs = async (tenantDbName, request) => {
    try {
        const sequelizeInstance = (0, database_1.default)(tenantDbName);
        if (!sequelizeInstance) {
            throw new Error(`Database connection not initialized.`);
            // return res.status(500).json({ message: "Database connection not initialized" });
        }
        const call_id = request === null || request === void 0 ? void 0 : request.call_id;
        const type = request === null || request === void 0 ? void 0 : request.type;
        const page = (request === null || request === void 0 ? void 0 : request.page) || 1;
        const limit = (request === null || request === void 0 ? void 0 : request.limit) || 10;
        const sort = (request === null || request === void 0 ? void 0 : request.sort) ? request === null || request === void 0 ? void 0 : request.sort : { key: "start_stamp", desc: true };
        const sortBy = sort.key || "start_stamp";
        const sortOrder = (sort === null || sort === void 0 ? void 0 : sort.desc) === undefined ? "DESC" : (sort === null || sort === void 0 ? void 0 : sort.desc) ? "DESC" : "ASC";
        const CallHistory = (0, CallHistoryModel_1.initCallsHistoryModel)(sequelizeInstance);
        const { count, rows } = await CallHistory.findAndCountAll({
            where: {
                sipcall_id: call_id
            },
            limit,
            offset: (page - 1) * limit,
            order: [
                [sortBy, sortOrder]
            ],
        });
        if (count > 0) {
            let totalCount = 0;
            if (Array.isArray(count)) {
                totalCount = (count === null || count === void 0 ? void 0 : count.length) ? count === null || count === void 0 ? void 0 : count.length : 0;
            }
            const totalPages = Math.ceil(totalCount / limit);
            let departmentId = null;
            let ivrId = null;
            let result;
            for (let callHistory of rows) {
                if (type === 'DEPARTMENT' && (callHistory === null || callHistory === void 0 ? void 0 : callHistory.forward_type) === type) {
                    departmentId = callHistory === null || callHistory === void 0 ? void 0 : callHistory.forward_value;
                    break;
                }
                else if (type === 'IVR' && (callHistory === null || callHistory === void 0 ? void 0 : callHistory.forward_type) === type) {
                    ivrId = callHistory === null || callHistory === void 0 ? void 0 : callHistory.forward_value;
                    break;
                }
            }
            if (departmentId) {
                const DepartmentModel = (0, DepartmentModel_1.default)(sequelizeInstance);
                result = await DepartmentModel.findOne({ where: { uuid: departmentId } });
            }
            else if (ivrId) {
                const Ivr = (0, IvrModel_1.initIvrModel)(sequelizeInstance);
                result = await Ivr.findOne({ where: { uuid: ivrId } });
            }
            return {
                limit,
                currentPage: page,
                totalItems: totalCount,
                totalPages,
                calls: rows,
                result: result !== null && result !== void 0 ? result : []
            };
        }
        else {
            return [];
        }
    }
    catch (error) {
        console.error("Error fetching users:", error);
        throw new Error(`Failed to fetch calls. ${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
CallListRepository.updateContactDataInCallHistory = async (tenantDbName, request) => {
    try {
        const sequelizeInstance = (0, database_1.default)(tenantDbName);
        if (!sequelizeInstance) {
            throw new Error(`Database connection not initialized.`);
        }
        const phone = request === null || request === void 0 ? void 0 : request.phone;
        const name = request === null || request === void 0 ? void 0 : request.name;
        const contact_uuid = request === null || request === void 0 ? void 0 : request.contact_uuid;
        const deleted = (request === null || request === void 0 ? void 0 : request.deleted) === true || (request === null || request === void 0 ? void 0 : request.deleted) === 'true';
        const CallHistory = (0, CallHistoryModel_1.initCallsHistoryModel)(sequelizeInstance);
        const contactData = deleted
            ? { contact_name: null, contact_uuid: null, contact_type: null }
            : { contact_name: name, contact_uuid: contact_uuid, contact_type: 'CONTACT' };
        await CallHistory.update(contactData, {
            where: {
                [sequelize_1.Op.or]: [
                    { destination_number: phone },
                    { caller_id_number: phone },
                ]
            }
        });
        return true;
    }
    catch (error) {
        console.error("Error fetching users:", error);
        throw new Error(`Failed to fetch calls. ${error === null || error === void 0 ? void 0 : error.message}`);
    }
};
CallListRepository.checkDayIndex = async (day) => {
    const days = [
        "sunday",
        "monday",
        "tuesday",
        "wednesday",
        "thursday",
        "friday",
        "saturday",
    ];
    return days.indexOf(day);
};
//# sourceMappingURL=CallListRepository.js.map
