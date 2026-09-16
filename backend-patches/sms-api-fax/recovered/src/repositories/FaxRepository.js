{
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.FaxRepository = void 0;
const DatabaseManager_1 = __importDefault(__webpack_require__(/*! @/config/DatabaseManager */ "./src/config/DatabaseManager.ts"));
const HttpException_1 = __webpack_require__(/*! @/exceptions/HttpException */ "./src/exceptions/HttpException.ts");
const FaxContactHistoryModel_1 = __webpack_require__(/*! @/models/FaxContactHistoryModel */ "./src/models/FaxContactHistoryModel.ts");
const FaxHistoryModel_1 = __webpack_require__(/*! @/models/FaxHistoryModel */ "./src/models/FaxHistoryModel.ts");
const FaxLogHistoryModel_1 = __webpack_require__(/*! @/models/FaxLogHistoryModel */ "./src/models/FaxLogHistoryModel.ts");
const telnyx_1 = __importDefault(__webpack_require__(/*! telnyx */ "telnyx"));
const getTelnyxClient = (apiKey) => (0, telnyx_1.default)(apiKey);
const getErrorMessage = (error) => {
    var _a, _b, _c, _d, _e, _f;
    if (error instanceof Error && error.message) {
        return error.message;
    }
    if (typeof error === "string" && error.trim()) {
        return error;
    }
    if (typeof error === "object" && error !== null) {
        const maybeError = error;
        const telnyxMessage = ((_c = (_b = (_a = maybeError.raw) === null || _a === void 0 ? void 0 : _a.errors) === null || _b === void 0 ? void 0 : _b[0]) === null || _c === void 0 ? void 0 : _c.detail) ||
            ((_f = (_e = (_d = maybeError.raw) === null || _d === void 0 ? void 0 : _d.errors) === null || _e === void 0 ? void 0 : _e[0]) === null || _f === void 0 ? void 0 : _f.title);
        if (telnyxMessage) {
            return telnyxMessage;
        }
        if (maybeError.message) {
            return maybeError.message;
        }
    }
    return "Internal Server Error";
};
const getErrorStatus = (error, fallbackStatus = 422) => {
    if (typeof error === "object" && error !== null) {
        const maybeError = error;
        if (typeof maybeError.status === "number") {
            return maybeError.status;
        }
        if (typeof maybeError.statusCode === "number") {
            return maybeError.statusCode;
        }
    }
    return fallbackStatus;
};
const buildClientState = (requestData, userData) => {
    const currentState = {
        dbName: userData.connectionTenant,
        companyId: userData.companyUuid,
        userId: userData.userUuid,
        receiverUuid: requestData.receiver_uuid,
        receiverCompanyId: requestData.receiver_companyId,
        fileName: requestData.filename,
    };
    return Buffer.from(JSON.stringify(currentState)).toString("base64");
};
const sanitizeForBson = (value) => {
    const seen = new WeakSet();
    const sanitizeValue = (input) => {
        if (input === null) {
            return null;
        }
        if (typeof input === "string" ||
            typeof input === "number" ||
            typeof input === "boolean") {
            return input;
        }
        if (typeof input === "bigint") {
            return input.toString();
        }
        if (typeof input === "undefined" ||
            typeof input === "function" ||
            typeof input === "symbol") {
            return undefined;
        }
        if (input instanceof Date) {
            return input;
        }
        if (Array.isArray(input)) {
            return input
                .map((item) => sanitizeValue(item))
                .filter((item) => typeof item !== "undefined");
        }
        if (typeof input === "object") {
            const source = input;
            if (seen.has(source)) {
                return "[Circular]";
            }
            seen.add(source);
            const result = {};
            Object.entries(source).forEach(([key, val]) => {
                const sanitized = sanitizeValue(val);
                if (typeof sanitized !== "undefined") {
                    result[key] = sanitized;
                }
            });
            return result;
        }
        return String(input);
    };
    return sanitizeValue(value);
};
class FaxRepository {
    static async getTenantDBFromUser(userData) {
        if (!(userData === null || userData === void 0 ? void 0 : userData.connectionTenant)) {
            throw new HttpException_1.HttpException(422, "Tenant ID missing in user");
        }
        return DatabaseManager_1.default.getInstance().getTenantDB(userData.connectionTenant);
    }
    static async sendFaxByTelnyx(requestData, userData) {
        var _a, _b, _c, _d, _e, _f;
        try {
            const { from, to, mediaUrl, receiver_uuid } = requestData;
            if (!from || !to || !mediaUrl) {
                throw new HttpException_1.HttpException(422, "Missing required fax fields");
            }
            const telnyxApiKey = String((_b = (_a = requestData.telnyx_details) === null || _a === void 0 ? void 0 : _a.telnyx_api_key) !== null && _b !== void 0 ? _b : "").trim();
            const connectionId = String((_d = (_c = requestData.telnyx_details) === null || _c === void 0 ? void 0 : _c.telnyx_fax_connection_id) !== null && _d !== void 0 ? _d : "").trim();
            if (!telnyxApiKey || !connectionId) {
                throw new HttpException_1.HttpException(422, "Missing required Telnyx fax configuration");
            }
            const clientState = buildClientState(requestData, userData);
            const phoneChatId = FaxRepository.createPrivateChatId([from, to]);
            const faxMessageId = `${phoneChatId}_${userData.userUuid}`;
            const faxOptions = {
                connection_id: connectionId,
                from,
                to,
                media_url: mediaUrl,
                store_media: (_e = requestData.storeMedia) !== null && _e !== void 0 ? _e : true,
                store_preview: (_f = requestData.storePreview) !== null && _f !== void 0 ? _f : false,
            };
            if (requestData.previewFormat) {
                faxOptions.preview_format = requestData.previewFormat;
            }
            if (requestData.quality) {
                faxOptions.quality = requestData.quality;
            }
            const telnyxResponse = await getTelnyxClient(telnyxApiKey).faxes.create(faxOptions);
            const faxData = telnyxResponse === null || telnyxResponse === void 0 ? void 0 : telnyxResponse.data;
            const sanitizedFaxPayload = sanitizeForBson(faxData);
            const faxRate = Number(requestData.fax_rate);
            const faxCost = Number(requestData.fax_cost);
            const tenantDB = await FaxRepository.getTenantDBFromUser(userData);
            const FaxContactHistory = (0, FaxContactHistoryModel_1.getFaxContactHistoryModel)(tenantDB);
            const contactSetPayload = sanitizeForBson({
                to,
                from,
                company_uuid: userData.companyUuid,
                site_uuid: null,
                faxMessageId,
                users: [userData.userUuid, receiver_uuid].filter(Boolean),
                metaData: {
                    lastMessage: "",
                    direction: "outbound",
                    messageType: "FAX",
                    pageCount: requestData.pageCount,
                    status: (faxData === null || faxData === void 0 ? void 0 : faxData.status) || "queued",
                    timestamp: new Date().toISOString(),
                },
            });
            await FaxContactHistory.findOneAndUpdate({ faxMessageId }, {
                $set: contactSetPayload,
                $setOnInsert: { unreadCount: 0 },
            }, { upsert: true, new: true });
            const FaxHistory = (0, FaxHistoryModel_1.getFaxHistoryModel)(tenantDB);
            const historyPayload = sanitizeForBson({
                faxId: (faxData === null || faxData === void 0 ? void 0 : faxData.id) || null,
                faxMessageId,
                direction: (faxData === null || faxData === void 0 ? void 0 : faxData.direction) || "outbound",
                status: (faxData === null || faxData === void 0 ? void 0 : faxData.status) || "queued",
                eventType: "fax.queued",
                from,
                to,
                pageCount: requestData.pageCount,
                mediaUrl: (faxData === null || faxData === void 0 ? void 0 : faxData.media_url) || mediaUrl,
                originalMediaUrl: (faxData === null || faxData === void 0 ? void 0 : faxData.original_media_url) || mediaUrl,
                storedMediaUrl: (faxData === null || faxData === void 0 ? void 0 : faxData.stored_media_url) || null,
                previewUrl: (faxData === null || faxData === void 0 ? void 0 : faxData.preview_url) || null,
                fileName: requestData.filename || null,
                connectionId: (faxData === null || faxData === void 0 ? void 0 : faxData.connection_id) || connectionId,
                company_uuid: userData.companyUuid,
                user_uuid: userData.userUuid,
                senderId: userData.userUuid,
                receiver_uuid: receiver_uuid || null,
                receiver_company_uuid: requestData.receiver_companyId || null,
                provider: "telnyx",
                faxCost,
                fax_rate: faxRate,
                usage_charge_deducted: requestData.usage_charge_deducted === true,
                usage_deducted_amount: requestData.usage_deducted_amount,
                usage_credits_deducted: requestData.usage_credits_deducted || 0,
                usage_wallet_deducted: requestData.usage_wallet_deducted || 0,
                usage_webhook_fulfilled: requestData.usage_webhook_fulfilled === true,
                clientState,
                rawPayload: sanitizedFaxPayload || null,
            });
            return FaxHistory.create(historyPayload);
        }
        catch (error) {
            console.error("outbound fax failed:", error);
            throw new HttpException_1.HttpException(getErrorStatus(error), getErrorMessage(error));
        }
    }
    static async faxToNumberList(requestData, userData) {
        var _a;
        try {
            const tenantDB = await FaxRepository.getTenantDBFromUser(userData);
            const FaxContactHistory = (0, FaxContactHistoryModel_1.getFaxContactHistoryModel)(tenantDB);
            const page = Math.max(1, Number(requestData.page) || 1);
            const limit = Math.max(1, Number(requestData.limit) || 25);
            const search = ((_a = requestData.search) === null || _a === void 0 ? void 0 : _a.trim()) || "";
            const skip = (page - 1) * limit;
            const matchStage = {
                users: { $in: [userData.userUuid] },
                $or: [
                    { from: requestData.fromVirtualNumber },
                    { to: requestData.fromVirtualNumber },
                ],
            };
            if (search) {
                const digitsOnly = search.replace(/\D/g, "");
                const escapedSearch = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
                const searchConditions = [
                    { text: { $regex: escapedSearch, $options: "i" } },
                    { from: { $regex: escapedSearch, $options: "i" } },
                    { to: { $regex: escapedSearch, $options: "i" } },
                ];
                if (digitsOnly.length > 0) {
                    searchConditions.push({
                        from: { $regex: digitsOnly, $options: "i" },
                    });
                    searchConditions.push({
                        to: { $regex: digitsOnly, $options: "i" },
                    });
                }
                matchStage.$and = [{ $or: searchConditions }];
            }
            const pipeline = [
                { $match: matchStage },
                {
                    $facet: {
                        rows: [
                            {
                                $addFields: {
                                    sortTimestamp: {
                                        $convert: {
                                            input: "$metaData.timestamp",
                                            to: "date",
                                            onError: "$updatedAt",
                                            onNull: "$updatedAt",
                                        },
                                    },
                                },
                            },
                            { $sort: { sortTimestamp: -1, _id: -1 } },
                            { $skip: skip },
                            { $limit: limit },
                            {
                                $project: {
                                    _id: 1,
                                    from: 1,
                                    to: 1,
                                    faxMessageId: 1,
                                    unreadCount: 1,
                                    metaData: 1,
                                },
                            },
                        ],
                        totalCount: [{ $count: "count" }],
                    },
                },
                {
                    $project: {
                        rows: 1,
                        total: {
                            $ifNull: [{ $arrayElemAt: ["$totalCount.count", 0] }, 0],
                        },
                    },
                },
            ];
            const [result] = await FaxContactHistory.aggregate(pipeline).allowDiskUse(true);
            const rows = (result === null || result === void 0 ? void 0 : result.rows) || [];
            const total = (result === null || result === void 0 ? void 0 : result.total) || 0;
            return {
                rows,
                total,
                page,
                limit,
                totalPages: Math.ceil(total / limit),
            };
        }
        catch (error) {
            console.error("faxToNumberList Error:", error);
            throw new HttpException_1.HttpException(422, getErrorMessage(error));
        }
    }
    static async faxList(requestData, userData) {
        var _a, _b;
        try {
            const tenantDB = await FaxRepository.getTenantDBFromUser(userData);
            const FaxHistory = (0, FaxHistoryModel_1.getFaxHistoryModel)(tenantDB);
            const page = Math.max(1, requestData.page || 1);
            const limit = Math.max(1, requestData.limit || 25);
            const skip = (page - 1) * limit;
            const sortKey = ((_a = requestData.sort) === null || _a === void 0 ? void 0 : _a.key) || "createdAt";
            const sortOrder = ((_b = requestData.sort) === null || _b === void 0 ? void 0 : _b.desc) === false ? 1 : -1;
            const sort = { [sortKey]: sortOrder };
            const pipeline = [
                { $match: { faxMessageId: requestData.filters.faxMessageId } },
                {
                    $facet: {
                        rows: [
                            { $sort: sort },
                            { $skip: skip },
                            { $limit: limit },
                            {
                                $lookup: {
                                    from: "fax_log_histories",
                                    let: {
                                        faxMessageId: "$faxMessageId",
                                        faxId: "$faxId",
                                    },
                                    pipeline: [
                                        {
                                            $match: {
                                                $expr: {
                                                    $and: [
                                                        { $eq: ["$faxMessageId", "$$faxMessageId"] },
                                                        { $eq: ["$faxId", "$$faxId"] },
                                                    ],
                                                },
                                            },
                                        },
                                        { $sort: { createdAt: -1, _id: -1 } },
                                        { $limit: 1 },
                                        {
                                            $project: {
                                                _id: 0,
                                                direction: 1,
                                                pageCount: 1,
                                                callDurationSecs: 1,
                                                partialContent: 1,
                                                failureReason: 1,
                                            },
                                        },
                                    ],
                                    as: "faxLogHistory",
                                },
                            },
                            {
                                $addFields: {
                                    direction: {
                                        $ifNull: [
                                            { $arrayElemAt: ["$faxLogHistory.direction", 0] },
                                            "$direction",
                                        ],
                                    },
                                    pageCount: {
                                        $ifNull: [
                                            { $arrayElemAt: ["$faxLogHistory.pageCount", 0] },
                                            "$pageCount",
                                        ],
                                    },
                                    callDurationSecs: {
                                        $ifNull: [
                                            {
                                                $arrayElemAt: [
                                                    "$faxLogHistory.callDurationSecs",
                                                    0,
                                                ],
                                            },
                                            "$callDurationSecs",
                                        ],
                                    },
                                    partialContent: {
                                        $ifNull: [
                                            {
                                                $arrayElemAt: ["$faxLogHistory.partialContent", 0],
                                            },
                                            "$partialContent",
                                        ],
                                    },
                                    failureReason: {
                                        $ifNull: [
                                            {
                                                $arrayElemAt: ["$faxLogHistory.failureReason", 0],
                                            },
                                            "$failureReason",
                                        ],
                                    },
                                },
                            },
                            {
                                $project: {
                                    __v: 0,
                                    company_uuid: 0,
                                    user_uuid: 0,
                                    senderId: 0,
                                    messageId: 0,
                                    from: 0,
                                    provider: 0,
                                    rawPayload: 0,
                                    receiver_company_uuid: 0,
                                    receiver_uuid: 0,
                                    to: 0,
                                    webhookId: 0,
                                    connectionId: 0,
                                    clientState: 0,
                                    faxLogHistory: 0,
                                },
                            },
                        ],
                        totalCount: [{ $count: "count" }],
                    },
                },
                {
                    $project: {
                        rows: 1,
                        total: {
                            $ifNull: [{ $arrayElemAt: ["$totalCount.count", 0] }, 0],
                        },
                    },
                },
            ];
            const [result] = await FaxHistory.aggregate(pipeline).allowDiskUse(true);
            const total = (result === null || result === void 0 ? void 0 : result.total) || 0;
            return {
                rows: (result === null || result === void 0 ? void 0 : result.rows) || [],
                total,
                page,
                limit,
                totalPages: Math.ceil(total / limit),
            };
        }
        catch (error) {
            throw new HttpException_1.HttpException(422, getErrorMessage(error));
        }
    }
    static async handleFaxWebhook(requestData, userData) {
        var _a, _b, _c;
        try {
            const senderNumber = requestData === null || requestData === void 0 ? void 0 : requestData.fromNumber;
            const receiverNumber = requestData === null || requestData === void 0 ? void 0 : requestData.toNumber;
            const payload = ((_a = requestData === null || requestData === void 0 ? void 0 : requestData.data) === null || _a === void 0 ? void 0 : _a.payload) || {};
            const direction = (requestData === null || requestData === void 0 ? void 0 : requestData.direction) || payload.direction;
            const faxWebhookId = (_b = requestData === null || requestData === void 0 ? void 0 : requestData.data) === null || _b === void 0 ? void 0 : _b.id;
            const faxId = payload.fax_id;
            const faxEventType = (_c = requestData === null || requestData === void 0 ? void 0 : requestData.data) === null || _c === void 0 ? void 0 : _c.event_type;
            const faxStatus = payload.status;
            const faxPageCount = payload.page_count;
            const failureReason = payload.failure_reason;
            if (!senderNumber || !receiverNumber) {
                throw new HttpException_1.HttpException(422, `Invalid ${direction} FAX payload`);
            }
            const receiverUserUuid = requestData === null || requestData === void 0 ? void 0 : requestData.receiver_user_uuid;
            const receiverCompanyUuid = requestData === null || requestData === void 0 ? void 0 : requestData.receiver_company_uuid;
            const senderUserUuid = userData.userUuid;
            const phoneChatId = FaxRepository.createPrivateChatId([senderNumber, receiverNumber]);
            const faxMessageId = `${phoneChatId}_${senderUserUuid}`;
            const tenantDB = await FaxRepository.getTenantDBFromUser(userData);
            const FaxContactHistory = (0, FaxContactHistoryModel_1.getFaxContactHistoryModel)(tenantDB);
            const FaxHistory = (0, FaxHistoryModel_1.getFaxHistoryModel)(tenantDB);
            const FaxLogHistory = (0, FaxLogHistoryModel_1.getFaxLogHistoryModel)(tenantDB);
            await FaxContactHistory.findOneAndUpdate({ faxMessageId }, {
                $set: {
                    to: receiverNumber,
                    from: senderNumber,
                    company_uuid: userData.companyUuid,
                    site_uuid: null,
                    faxMessageId,
                    users: [senderUserUuid, receiverUserUuid].filter(Boolean),
                    metaData: {
                        lastMessage: faxStatus,
                        direction,
                        pageCount: typeof payload.page_count === "number"
                            ? payload.page_count
                            : null,
                        status: payload.status || null,
                        messageType: "FAX",
                        timestamp: new Date().toISOString(),
                    },
                },
                $setOnInsert: { unreadCount: 0 },
            }, { upsert: true, new: true });
            const faxResult = await FaxHistory.findOneAndUpdate({ faxId }, {
                $set: {
                    faxMessageId,
                    direction: direction || null,
                    status: payload.status || null,
                    eventType: faxEventType,
                    from: senderNumber,
                    to: receiverNumber,
                    mediaUrl: payload.media_url || payload.original_media_url || null,
                    originalMediaUrl: payload.original_media_url || null,
                    storedMediaUrl: payload.stored_media_url || null,
                    previewUrl: payload.preview_url || null,
                    connectionId: payload.connection_id || null,
                    company_uuid: userData.companyUuid,
                    user_uuid: userData.userUuid,
                    senderId: userData.userUuid,
                    receiver_uuid: receiverUserUuid || null,
                    receiver_company_uuid: receiverCompanyUuid || null,
                    pageCount: typeof payload.page_count === "number"
                        ? payload.page_count
                        : null,
                    callDurationSecs: typeof payload.call_duration_secs === "number"
                        ? payload.call_duration_secs
                        : null,
                    partialContent: typeof payload.partial_content === "boolean"
                        ? payload.partial_content
                        : null,
                    failureReason: failureReason || null,
                    provider: "telnyx",
                    webhookId: faxWebhookId || null,
                    rawPayload: sanitizeForBson(requestData),
                },
            }, { upsert: true, new: true });
            const normalizedEventType = String(faxEventType || "").toLowerCase();
            const normalizedStatus = String(faxStatus || "").toLowerCase();
            const isFailed = normalizedEventType === "fax.failed" ||
                normalizedStatus === "failed";
            const isDelivered = normalizedEventType === "fax.delivered" ||
                normalizedStatus === "delivered";
            let billing = null;
            if (isFailed || isDelivered) {
                const chargedFax = await FaxHistory.findOneAndUpdate({
                    faxId,
                    usage_charge_deducted: true,
                    usage_webhook_fulfilled: { $ne: true },
                }, {
                    $set: {
                        usage_webhook_fulfilled: true,
                    },
                }, { new: false }).lean();
                if (isFailed && chargedFax) {
                    billing = {
                        action: "refund",
                        credits_deducted: Number(chargedFax.usage_credits_deducted || 0),
                        wallet_deducted: Number(chargedFax.usage_wallet_deducted || 0),
                    };
                }
            }
            await FaxLogHistory.create({
                faxId,
                faxMessageId,
                direction: direction || null,
                status: faxStatus || null,
                company_uuid: userData.companyUuid,
                pageCount: typeof faxPageCount === "number" ? faxPageCount : null,
                callDurationSecs: typeof payload.call_duration_secs === "number"
                    ? payload.call_duration_secs
                    : null,
                partialContent: typeof payload.partial_content === "boolean"
                    ? payload.partial_content
                    : null,
                failureReason: failureReason || null,
                webhookId: faxWebhookId || null,
            });
            return { success: true, faxResult, billing };
        }
        catch (error) {
            console.error("Fax webhook handling failed:", error);
            throw new HttpException_1.HttpException(getErrorStatus(error), getErrorMessage(error));
        }
    }
    static createPrivateChatId(values) {
        const sortAlphaNum = (a, b) => a.localeCompare(b, "en", { numeric: true });
        return values.map(String).sort(sortAlphaNum).join("_");
    }
}
exports.FaxRepository = FaxRepository;


//# sourceURL=webpack://callmama-sms-api/./src/repositories/FaxRepository.ts?
}