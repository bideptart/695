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
exports.releaseDidNumber = exports.findDidNumber = exports.callDidwwGetRequest = exports.bindPurchasedDidToTrunk = exports.addTrunk = exports.addTrunkWholesale = exports.placeDidOrder = exports.findDIDNew = exports.findDID = exports.HTTP_AGENT = exports.WW_HEADER2 = exports.WW_HEADER = void 0;
exports.buildDidPayload = buildDidPayload;
const wwConfig_1 = require("../config/wwConfig");
const axios_1 = __importDefault(require("axios"));
const https_1 = __importDefault(require("https"));
const DidwwHelper_1 = require("./DidwwHelper");
const utils_1 = require("../utils");
exports.WW_HEADER = {
    "Accept": "application/vnd.api+json",
    "Content-Type": "application/vnd.api+json",
    "Api-Key": wwConfig_1.DID_WW_KEY,
};
exports.WW_HEADER2 = {
    "Accept": "application/json",
    "Content-Type": "application/json",
    "Api-Key": wwConfig_1.DID_WW_KEY,
};
exports.HTTP_AGENT = new https_1.default.Agent({
    rejectUnauthorized: false, // Disable SSL verification (only for debugging!)
});
const findDID = (_id) => __awaiter(void 0, void 0, void 0, function* () {
    let url = `${wwConfig_1.DID_WW_URL}available_dids/${_id}?include=did_group.stock_keeping_units`;
    return axios_1.default.get(url, { headers: exports.WW_HEADER, }).then((response) => {
        var _a, _b, _c, _d, _e, _f, _g;
        let resp = { id: '', sku: '', number: '' };
        let id = (_c = (_b = (_a = response === null || response === void 0 ? void 0 : response.data) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.id) !== null && _c !== void 0 ? _c : "";
        let number = (_g = (_f = (_e = (_d = response === null || response === void 0 ? void 0 : response.data) === null || _d === void 0 ? void 0 : _d.data) === null || _e === void 0 ? void 0 : _e.attributes) === null || _f === void 0 ? void 0 : _f.number) !== null && _g !== void 0 ? _g : "";
        let included = response.data.included;
        resp.id = id;
        resp.number = number;
        // A 200 with no `included` array means the SKU expansion did not come
        // back, so the order cannot be composed. Name that case, instead of
        // letting `for...of` throw a bare TypeError that gets relabelled later.
        if (!Array.isArray(included)) {
            const missingInclude = new Error(`DIDWW GET available_dids/${_id} returned 200 but no 'included' array - cannot resolve SKU`);
            missingInclude.name = "DidLookupError";
            missingInclude.didId = _id;
            throw missingInclude;
        }
        for (let element of included) {
            if (element.type === "stock_keeping_units") {
                resp.sku = element.id;
                break;
            }
        }
        return Promise.resolve(resp);
    }).catch((error) => __awaiter(void 0, void 0, void 0, function* () {
        // Reject with a real Error, never a bare string. A string primitive has
        // no `.message`, so every caller reading `error.message` silently got
        // undefined and fell back to a generic phrase - which is how the real
        // provider reason was being lost before it could be logged.
        // (Ported from the dist patches patch_did_error_unmask.py and
        // patch_did_reserved_fallback.py on 14 Sep 2026.)
        if (error instanceof Error && error.name === "DidLookupError") {
            return Promise.reject(error);
        }
        const status = error && error.response ? error.response.status : undefined;
        // reserved-DID fallback: a 404 here almost always means the DID is
        // currently reserved - DIDWW removes a reserved DID from available_dids.
        // The reservation carries the same SKU, so resolve it from there rather
        // than failing the order. Verified live 2026-09-07.
        if (status === 404) {
            try {
                const resUrl = `${wwConfig_1.DID_WW_URL}did_reservations?filter[available_did.id]=${_id}&include=available_did.did_group.stock_keeping_units`;
                const resRsp = yield axios_1.default.get(resUrl, { headers: exports.WW_HEADER });
                const resRows = (resRsp.data && resRsp.data.data) || [];
                const resInc = (resRsp.data && resRsp.data.included) || [];
                if (resRows.length) {
                    const skuObj = resInc.find((x) => x && x.type === "stock_keeping_units");
                    const didObj = resInc.find((x) => x && x.type === "available_dids" && x.id === _id);
                    if (skuObj && skuObj.id) {
                        console.log(`[findDID] ${_id} is reserved; SKU resolved from reservation ${resRows[0].id}`);
                        return Promise.resolve({
                            id: _id,
                            sku: skuObj.id,
                            number: (didObj && didObj.attributes && didObj.attributes.number) || "",
                            // A reserved DID is gone from available_dids, so DIDWW rejects
                            // available_did_id for it (422 "is invalid", 08-Sep, 10-Sep x2).
                            // The order must name the reservation instead.
                            // (Ported from patch_did_order_by_reservation.py.)
                            reservation_id: resRows[0].id,
                        });
                    }
                }
                console.error(`[findDID] ${_id} not in available_dids and no usable reservation found (rows=${resRows.length})`);
            }
            catch (resErr) {
                // Fall through to the error below - the 404 is still the real
                // story, and the unmasked message will now say so.
                console.error(`[findDID] reservation fallback failed for ${_id}: ${(resErr && resErr.message) ? resErr.message : String(resErr)}`);
            }
        }
        let body = "";
        try {
            if (error && error.response && error.response.data !== undefined) {
                body = JSON.stringify(error.response.data);
                if (body && body.length > 500) {
                    body = body.slice(0, 500) + "...";
                }
            }
        }
        catch (jsonErr) {
            body = "";
        }
        const detail = status
            ? `DIDWW GET available_dids/${_id} -> HTTP ${status}${body ? " " + body : ""}`
            : `DIDWW GET available_dids/${_id} -> ${(error && error.message) ? error.message : String(error)}`;
        const wrapped = new Error(detail);
        wrapped.name = "DidLookupError";
        wrapped.didId = _id;
        wrapped.didwwStatus = status;
        wrapped.didwwBody = body;
        return Promise.reject(wrapped);
    }));
});
exports.findDID = findDID;
const findDIDNew = (_id) => __awaiter(void 0, void 0, void 0, function* () {
    let url = `${wwConfig_1.DID_WW_URL}number/list`;
    const payload = {
        search_filters: [
            { id: _id }
        ],
        type: "active"
    };
    return axios_1.default.post(url, payload, { headers: exports.WW_HEADER, }).then((response) => {
        var _a, _b, _c, _d, _e, _f, _g, _h;
        let resp = { id: '', sku: '', number: '', setup_price: '', monthly_price: '' };
        let id = (_b = (_a = response === null || response === void 0 ? void 0 : response.data) === null || _a === void 0 ? void 0 : _a.id) !== null && _b !== void 0 ? _b : "";
        let number = (_d = (_c = response === null || response === void 0 ? void 0 : response.data) === null || _c === void 0 ? void 0 : _c.did_number) !== null && _d !== void 0 ? _d : "";
        let setup_price = (_f = (_e = response === null || response === void 0 ? void 0 : response.data) === null || _e === void 0 ? void 0 : _e.setup_price) !== null && _f !== void 0 ? _f : "";
        let monthly_price = (_h = (_g = response === null || response === void 0 ? void 0 : response.data) === null || _g === void 0 ? void 0 : _g.monthly_price) !== null && _h !== void 0 ? _h : "";
        resp.id = id;
        resp.number = number;
        resp.setup_price = setup_price;
        resp.monthly_price = monthly_price;
        return Promise.resolve(resp);
    }).catch(error => {
        var _a;
        const errorMessage = error.response
            ? `HTTP ${error.response.status}: ${((_a = error.response.data) === null || _a === void 0 ? void 0 : _a.message) || error.message}`
            : error.message;
        return Promise.reject(errorMessage);
    });
});
exports.findDIDNew = findDIDNew;
const placeDidOrder = (available_did_id, sku_id) => __awaiter(void 0, void 0, void 0, function* () {
    const payload = {
        data: {
            type: "orders",
            attributes: {
                allow_back_ordering: false,
                items: [
                    {
                        type: "did_order_items",
                        attributes: {
                            available_did_id,
                            sku_id,
                        },
                    },
                ],
            },
        },
    };
    return axios_1.default.post(`${wwConfig_1.DID_WW_URL}orders`, payload, { headers: exports.WW_HEADER }).then((response) => {
        return Promise.resolve(response.data);
    }).catch(error => {
        var _a;
        const errorMessage = error.response
            ? `HTTP ${error.response.status}: ${((_a = error.response.data) === null || _a === void 0 ? void 0 : _a.message) || error.message}`
            : error.message;
        return Promise.reject(errorMessage);
    });
});
exports.placeDidOrder = placeDidOrder;
const addTrunkWholesale = (didUniqueId) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const postData = { "did_trunk_id": process.env.DIDWW_VOICE_TRUNK_WHOLESALE, "sms_trunk_id": process.env.DIDWW_SMS_TRUNK_WHOLESALE, "capacity_limit": null, "description": null, "did_id": didUniqueId };
        const responseUpdateTrunk = yield (0, DidwwHelper_1.callDidwwRequestWholeSaleApi)(`did/manageDid`, postData);
        return responseUpdateTrunk === null || responseUpdateTrunk === void 0 ? void 0 : responseUpdateTrunk.data;
    }
    catch (error) {
        console.error(`DIDWW Wholesale add trunk error: ${error}`);
    }
});
exports.addTrunkWholesale = addTrunkWholesale;
const addTrunk = (didUniqueId) => __awaiter(void 0, void 0, void 0, function* () {
    // AG1.2 (row B2) 2026-09-07: relationships are built conditionally.
    // Previously capacity_pool and shared_capacity_group were always sent, so if
    // either env var were unset the payload carried `id: undefined` and the
    // carrier rejected the whole PATCH - losing the trunk binding too.
    // voice_in_trunk is the one that must always be present; it is the reason
    // this call exists. If DIDWW_VOICE_TRUNK is missing we fail loudly rather
    // than silently PATCHing nothing. (Ported from patch_did_bind_trunk_v3.py.)
    const voiceTrunkId = process.env.DIDWW_VOICE_TRUNK;
    if (!voiceTrunkId) {
        return Promise.reject("DIDWW_VOICE_TRUNK is not configured - refusing to bind a trunk.");
    }
    const relationships = {
        voice_in_trunk: {
            data: { type: 'voice_in_trunks', id: voiceTrunkId },
        },
    };
    if (process.env.DIDWW_CAPACITY_POOLS) {
        relationships.capacity_pool = {
            data: { type: 'capacity_pools', id: process.env.DIDWW_CAPACITY_POOLS },
        };
    }
    if (process.env.DIDWW_SHARED_CAPACITY_GROUP) {
        relationships.shared_capacity_group = {
            data: { type: 'shared_capacity_groups', id: process.env.DIDWW_SHARED_CAPACITY_GROUP },
        };
    }
    const data = {
        data: {
            id: didUniqueId,
            type: 'dids',
            relationships: relationships,
        },
    };
    return yield axios_1.default.patch(`${wwConfig_1.DID_WW_URL}dids/${didUniqueId}`, data, { headers: exports.WW_HEADER }).then((response) => {
        return Promise.resolve(response.data);
    }).catch(error => {
        var _a;
        const errorMessage = error.response
            ? `HTTP ${error.response.status}: ${((_a = error.response.data) === null || _a === void 0 ? void 0 : _a.message) || error.message}`
            : error.message;
        return Promise.reject(errorMessage);
    });
});
exports.addTrunk = addTrunk;
/**
 * Bind a freshly purchased number to OUR inbound trunk.
 *
 * addTrunk needs the DIDWW `did` id, which is neither the available_did id we
 * ordered nor present in the order response - so it is resolved from the number.
 * The order may still be Pending for a moment, hence the short retry: losing the
 * binding to that race leaves the number on the carrier's default trunk, where
 * inbound calls never reach us. (Ported from patch_did_bind_trunk_v3.py.)
 */
const bindPurchasedDidToTrunk = (purchasedNumber) => __awaiter(void 0, void 0, void 0, function* () {
    const digits = String(purchasedNumber !== null && purchasedNumber !== void 0 ? purchasedNumber : "").replace(/\D/g, "");
    if (!digits) {
        console.error("[trunk-bind] no number supplied; cannot bind a trunk");
        return null;
    }
    let didUniqueId = null;
    for (let attempt = 1; attempt <= 5 && !didUniqueId; attempt++) {
        try {
            // Digits only: filter[number]=%2B1... returns zero rows.
            const lookup = yield axios_1.default.get(`${wwConfig_1.DID_WW_URL}dids?filter[number]=${digits}`, { headers: exports.WW_HEADER });
            const rows = (lookup.data && lookup.data.data) || [];
            if (rows.length && rows[0].id) {
                didUniqueId = rows[0].id;
                break;
            }
        }
        catch (lookupError) {
            console.error(`[trunk-bind] lookup attempt ${attempt} failed for ${digits}: ${(lookupError && lookupError.message) ? lookupError.message : String(lookupError)}`);
        }
        if (!didUniqueId && attempt < 5) {
            yield new Promise((resolve) => setTimeout(resolve, 2000));
        }
    }
    if (!didUniqueId) {
        console.error(`[trunk-bind] FAILED: ${digits} could not be resolved to a DIDWW did after 5 attempts. The number stays on the carrier default trunk and will NOT receive inbound calls.`);
        return null;
    }
    try {
        yield (0, exports.addTrunk)(didUniqueId);
        console.log(`[trunk-bind] ${digits} -> did ${didUniqueId} bound to voice_in_trunk ${process.env.DIDWW_VOICE_TRUNK}`);
        return didUniqueId;
    }
    catch (bindError) {
        console.error(`[trunk-bind] FAILED to bind ${digits} (did ${didUniqueId}): ${bindError}. The number will NOT receive inbound calls.`);
        return null;
    }
});
exports.bindPurchasedDidToTrunk = bindPurchasedDidToTrunk;
const callDidwwGetRequest = (url) => __awaiter(void 0, void 0, void 0, function* () {
    return yield axios_1.default.get(`${wwConfig_1.DID_WW_URL}dids/${url}`, { headers: exports.WW_HEADER }).then((response) => {
        return Promise.resolve(response.data);
    }).catch(error => {
        var _a;
        const errorMessage = error.response
            ? `HTTP ${error.response.status}: ${((_a = error.response.data) === null || _a === void 0 ? void 0 : _a.message) || error.message}`
            : error.message;
        return Promise.reject(errorMessage);
    });
});
exports.callDidwwGetRequest = callDidwwGetRequest;
const findDidNumber = (number) => __awaiter(void 0, void 0, void 0, function* () {
    let url = `${wwConfig_1.DID_WW_URL}dids`;
    const params = {
        "filter[number]": number,
    };
    return axios_1.default.get(url, { headers: exports.WW_HEADER, params }).then((response) => {
        var _a, _b, _c;
        return Promise.resolve((_c = (_b = (_a = response.data) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b[0]) === null || _c === void 0 ? void 0 : _c.id);
    }).catch(error => {
        var _a;
        const errorMessage = error.response
            ? `HTTP ${error.response.status}: ${((_a = error.response.data) === null || _a === void 0 ? void 0 : _a.message) || error.message}`
            : error.message;
        return Promise.reject(errorMessage);
    });
});
exports.findDidNumber = findDidNumber;
const releaseDidNumber = (did_id) => __awaiter(void 0, void 0, void 0, function* () {
    let url = `${wwConfig_1.DID_WW_URL}dids/${did_id}`;
    const params = {
        data: {
            attributes: {
                terminated: true
            },
            id: did_id,
            type: "dids"
        }
    };
    return axios_1.default.patch(url, params, { headers: exports.WW_HEADER }).then((response) => {
        return Promise.resolve(true);
    }).catch(error => {
        var _a;
        const errorMessage = error.response
            ? `HTTP ${error.response.status}: ${((_a = error.response.data) === null || _a === void 0 ? void 0 : _a.message) || error.message}`
            : error.message;
        return Promise.reject(errorMessage);
    });
});
exports.releaseDidNumber = releaseDidNumber;
function buildDidPayload(input) {
    var _a, _b;
    const { company_uuid, site_uuid, auth_user_uuid, currentDid, data, didNumber, } = input;
    return {
        company_uuid,
        user_uuid: currentDid.user_uuid,
        created_by: auth_user_uuid,
        site_uuid,
        did_name: currentDid.id,
        did_number: didNumber,
        did_country: "US", // ALWAYS ISO
        did_city: (_a = data === null || data === void 0 ? void 0 : data.city) !== null && _a !== void 0 ? _a : "",
        did_state: (_b = data === null || data === void 0 ? void 0 : data.state) !== null && _b !== void 0 ? _b : "",
        buy_date: (0, utils_1.formatDate)(),
        renewal_date: (0, utils_1.addDays)((0, utils_1.formatDate)(), 30),
        did_type: "L",
        type: "F",
        did_order_id: data === null || data === void 0 ? void 0 : data.order_id,
        forward_call_actions: JSON.stringify(buildDefaultForwardActions(currentDid))
    };
}
function buildDefaultForwardActions(currentDid) {
    return {
        condition: {
            operational_hours: {
                regional: {
                    timezone: {
                        label: "America/Adak",
                        value: "America/Adak"
                    },
                    time_format: "24",
                    country_code: {
                        label: "United States (+1)",
                        value: "US",
                        name: "United States"
                    },
                    country: {
                        label: "United States",
                        value: "United States",
                        name: "United States"
                    }
                },
                type: "24_hours",
                value: buildWeeklyHours(),
                holidays: []
            },
            recording: buildRecordingConfig(),
            display_number: {
                incoming: { label: "Yes", value: true },
                masking: { type: "N", label: "None", value: "" }
            },
            caller_id: [""]
        },
        call_handling: {
            business_hours: {
                type: "EXTENSION",
                value: currentDid.extension,
                label: currentDid.name
            }
        },
        media: {
            welcome: { enabled: false, value: "" },
            hold: { enabled: false, value: "" },
            voicemail: { enabled: true, value: "" }
        }
    };
}
function buildWeeklyHours() {
    const openDay = { open: true, start: "10:00", end: "23:00", is_checked: false };
    const closedDay = { open: false, start: "", end: "", is_checked: false };
    return {
        monday: openDay,
        tuesday: openDay,
        wednesday: openDay,
        thursday: openDay,
        friday: openDay,
        saturday: closedDay,
        sunday: closedDay
    };
}
function buildRecordingConfig() {
    return {
        on_demand: {
            enabled: true,
            recording_on: "ad98d65d-fcf8-4d4d-bc77-ee1426c34331.mp3",
            recording_Off: "ad98d65d-fcf8-4d4d-bc77-ee1426c34332.mp3"
        },
        automatic: {
            enabled: true,
            value: "all",
            label: "All",
            recording_on: "ad98d65d-fcf8-4d4d-bc77-ee1426c34333.mp3"
        }
    };
}
