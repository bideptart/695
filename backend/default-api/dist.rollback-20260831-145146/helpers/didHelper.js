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
exports.releaseDidNumber = exports.findDidNumber = exports.callDidwwGetRequest = exports.addTrunk = exports.addTrunkWholesale = exports.placeDidOrder = exports.findDIDNew = exports.findDID = exports.HTTP_AGENT = exports.WW_HEADER2 = exports.WW_HEADER = void 0;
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
        for (let element of included) {
            if (element.type === "stock_keeping_units") {
                resp.sku = element.id;
                break;
            }
        }
        return Promise.resolve(resp);
    }).catch(error => {
        var _a;
        const errorMessage = error.response
            ? `HTTP ${error.response.status}: ${((_a = error.response.data) === null || _a === void 0 ? void 0 : _a.message) || error.message}`
            : error.message;
        return Promise.reject(errorMessage);
    });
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
    const data = {
        data: {
            id: didUniqueId,
            type: 'dids',
            relationships: {
                voice_in_trunk: {
                    data: {
                        type: 'voice_in_trunks',
                        id: process.env.DIDWW_VOICE_TRUNK,
                        //id: 'ab98da32-501f-4647-ab4d-4963404056c6',
                    },
                },
                capacity_pool: {
                    data: {
                        type: 'capacity_pools',
                        id: process.env.DIDWW_CAPACITY_POOLS,
                        //id: '63e445e1-ee0e-4ebb-a3ab-9978cf8536d4',
                    },
                },
                shared_capacity_group: {
                    data: {
                        type: 'shared_capacity_groups',
                        id: process.env.DIDWW_SHARED_CAPACITY_GROUP,
                        //id: '8a5a6bd4-2259-478c-8d73-762b2e27ff0c',
                    },
                },
            },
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
