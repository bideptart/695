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
const BaseController_1 = __importDefault(require("../BaseController"));
const axios_1 = __importDefault(require("axios"));
const globalResponse_1 = __importDefault(require("../../responses/globalResponse"));
const didHelper_1 = require("../../helpers/didHelper");
const didInventory_1 = require("../../helpers/didInventory");
const Company_1 = __importDefault(require("../../models/Company"));
const Country_1 = __importDefault(require("../../models/Country"));
const DIDNumber_1 = __importDefault(require("../../models/DIDNumber"));
const userResponse_1 = __importDefault(require("../../responses/userResponse"));
const stripeHelper_1 = require("../../helpers/stripeHelper");
const wwConfig_1 = require("../../config/wwConfig");
const User_1 = __importDefault(require("../../models/User"));
const CommonHelper_1 = __importDefault(require("../../helpers/CommonHelper"));
const commonUtils_1 = require("../../utils/commonUtils");
const WholesaleApiLog_1 = __importDefault(require("../../models/WholesaleApiLog"));
const path_1 = __importDefault(require("path"));
const fs_1 = __importDefault(require("fs"));
const logger_1 = require("../../utils/logger");
const sequelize_1 = require("sequelize");
const DidCountryModel_1 = __importDefault(require("../../models/Admin/DidCountryModel"));
const inputSecurity_1 = require("../../utils/inputSecurity");
/*MCM_FAX_RELEASE_V1*/
const faxSettlement = require("../../helpers/faxSettlement");
/*MCM_NUMBERS_ROUND3_V1*/
const numbersRound3 = require("../../helpers/numbersRound3");
class DidwwControllerOwn extends BaseController_1.default {
    static getDialCodeByCountry(country) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const normalizedCountry = String(country !== null && country !== void 0 ? country : "").trim();
                if (!normalizedCountry) {
                    return "";
                }
                if (normalizedCountry.startsWith("+")) {
                    return CommonHelper_1.default.addPlusIfNotExist(normalizedCountry);
                }
                const byIso2 = yield Country_1.default.findOne({
                    where: { alpha2code: normalizedCountry.toUpperCase() },
                    attributes: ["countryprefix"],
                });
                if (byIso2 === null || byIso2 === void 0 ? void 0 : byIso2.countryprefix) {
                    return CommonHelper_1.default.addPlusIfNotExist(String(byIso2.countryprefix));
                }
                const byName = yield Country_1.default.findOne({
                    where: { countryname: normalizedCountry },
                    attributes: ["countryprefix"],
                });
                if (byName === null || byName === void 0 ? void 0 : byName.countryprefix) {
                    return CommonHelper_1.default.addPlusIfNotExist(String(byName.countryprefix));
                }
                return "";
            }
            catch (_a) {
                return "";
            }
        });
    }
    static normalizeDidIdsWithCountryCode(didIds, country) {
        return __awaiter(this, void 0, void 0, function* () {
            const dialCode = yield DidwwControllerOwn.getDialCodeByCountry(country);
            const dialDigits = dialCode.replace(/\D/g, "");
            return (didIds || [])
                .map((value) => {
                const raw = String(value !== null && value !== void 0 ? value : "").trim();
                if (!raw) {
                    return "";
                }
                const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(raw);
                if (isUuid) {
                    return raw;
                }
                const numericLike = /^[+]?[\d\s().-]+$/.test(raw);
                if (!numericLike) {
                    return raw;
                }
                const digitsOnly = raw.replace(/\D/g, "");
                if (!digitsOnly) {
                    return raw;
                }
                if (raw.startsWith("+")) {
                    return `+${digitsOnly}`;
                }
                if (!dialDigits) {
                    return `+${digitsOnly}`;
                }
                const withCountryCode = digitsOnly.startsWith(dialDigits)
                    ? digitsOnly
                    : `${dialDigits}${digitsOnly}`;
                return `+${withCountryCode}`;
            })
                .filter(Boolean);
        });
    }
    static extractProviderErrorMessage(error) {
        var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o;
        const fallback = "Sorry, we are unable to process your request at the moment.";
        if (typeof error === "string") {
            // Some helpers reject with a bare string. A string primitive has no
            // `.message`, so the branch below turned it into the generic
            // fallback and the provider's real reason was discarded here.
            return error.trim() || fallback;
        }
        if (!axios_1.default.isAxiosError(error)) {
            return String((_a = error === null || error === void 0 ? void 0 : error.message) !== null && _a !== void 0 ? _a : fallback).trim() || fallback;
        }
        const responseData = (_b = error.response) === null || _b === void 0 ? void 0 : _b.data;
        const candidates = [
            (_d = (_c = responseData === null || responseData === void 0 ? void 0 : responseData.data) === null || _c === void 0 ? void 0 : _c[0]) === null || _d === void 0 ? void 0 : _d.msg,
            (_f = (_e = responseData === null || responseData === void 0 ? void 0 : responseData.data) === null || _e === void 0 ? void 0 : _e[0]) === null || _f === void 0 ? void 0 : _f.message,
            (_h = (_g = responseData === null || responseData === void 0 ? void 0 : responseData.data) === null || _g === void 0 ? void 0 : _g[0]) === null || _h === void 0 ? void 0 : _h.error,
            (_j = responseData === null || responseData === void 0 ? void 0 : responseData.data) === null || _j === void 0 ? void 0 : _j.msg,
            (_k = responseData === null || responseData === void 0 ? void 0 : responseData.data) === null || _k === void 0 ? void 0 : _k.error,
            (_l = responseData === null || responseData === void 0 ? void 0 : responseData.data) === null || _l === void 0 ? void 0 : _l.message,
            responseData === null || responseData === void 0 ? void 0 : responseData.error,
            responseData === null || responseData === void 0 ? void 0 : responseData.message,
            responseData === null || responseData === void 0 ? void 0 : responseData.msg,
        ]
            .map((value) => String(value !== null && value !== void 0 ? value : "").trim())
            .filter(Boolean);
        if (candidates.length > 0) {
            return candidates[0];
        }
        const status = Number((_o = (_m = error.response) === null || _m === void 0 ? void 0 : _m.status) !== null && _o !== void 0 ? _o : 0);
        return status > 0
            ? `DID provider request failed with status ${status}.`
            : fallback;
    }
    viewLogs(request, response) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const securityCode = request.query.securityCode;
                const expectedSecurityCode = String(process.env.LOG_SECURE_CODE || "").trim();
                if (!securityCode) {
                    return response.status(422).send("Kindly provide Security code!!");
                }
                else if (!expectedSecurityCode || securityCode !== expectedSecurityCode) {
                    return response.status(403).send("You are not authorized to access this resource");
                }
                const logsDir = path_1.default.resolve(process.cwd(), "logs");
                if (!fs_1.default.existsSync(logsDir)) {
                    return response.status(404).send(`No logs directory found at path ${logsDir}`);
                }
                const fileName = typeof request.query.file === "string" ? request.query.file : "";
                if (fileName) {
                    const safeFileName = path_1.default.basename(fileName);
                    if (safeFileName !== fileName || !safeFileName.endsWith(".log")) {
                        return response.status(400).send("Invalid log file name");
                    }
                    const logFile = path_1.default.join(logsDir, safeFileName);
                    if (fs_1.default.existsSync(logFile)) {
                        return response.sendFile(logFile);
                    }
                    else {
                        return response.status(404).send("Log file not found");
                    }
                }
                else {
                    // Show list of log files
                    const files = fs_1.default.readdirSync(logsDir).filter(f => f.endsWith(".log"));
                    if (files.length === 0) {
                        return response.status(404).send("No log files available");
                    }
                    // Create a simple HTML page with clickable links
                    const fileLinks = files
                        .map((file) => {
                        const encodedFile = encodeURIComponent(file);
                        const encodedSecurityCode = encodeURIComponent(String(securityCode));
                        return `<li><a href="/api/didw/logs?securityCode=${encodedSecurityCode}&file=${encodedFile}">${file}</a></li>`;
                    })
                        .join("");
                    return response.send(`
                <h2>Available Log Files</h2>
                <ul>${fileLinks}</ul>
            `);
                }
            }
            catch (error) {
                console.error("Error serving logs:", error);
                return response.status(500).send("Unexpected error occurred.");
            }
        });
    }
    groupTypes(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            try {
                const nowMs = Date.now();
                if (DidwwControllerOwn._groupTypeCache && (nowMs - DidwwControllerOwn._groupTypeCache.at) < 3600000) {
                    return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, { rows: DidwwControllerOwn._groupTypeCache.rows });
                }
                const gtResp = yield axios_1.default.get(`${wwConfig_1.DID_WW_URL}did_group_types`, {
                    headers: didHelper_1.WW_HEADER,
                    params: { "page[size]": 100 },
                });
                const gtRows = (gtResp.data.data || []).map((g) => ({
                    id: g.id,
                    name: ((g.attributes || {}).name) || "",
                }));
                DidwwControllerOwn._groupTypeCache = { rows: gtRows, at: nowMs };
                return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, { rows: gtRows });
            }
            catch (error) {
                if (axios_1.default.isAxiosError(error)) {
                    console.error("Axios Error:", (_a = error.response) === null || _a === void 0 ? void 0 : _a.status, (_b = error.response) === null || _b === void 0 ? void 0 : _b.data);
                    return _super.sendError.call(this, res, (_d = (_c = error.response) === null || _c === void 0 ? void 0 : _c.data[0]) === null || _d === void 0 ? void 0 : _d.msg);
                }
                else {
                    console.error("Unexpected Error:", error);
                    return _super.sendError.call(this, res, "Unexpected error occurred");
                }
            }
        });
    }
    countryList(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j;
            if (!wwConfig_1.DID_WW_URL) {
                return _super.sendError.call(this, res, "DID_WW_URL is not configured.");
            }
            if (!didHelper_1.WW_HEADER2["Api-Key"]) {
                return _super.sendError.call(this, res, "DID_WW_KEY is not configured.");
            }
            // v3: GET countries, JSON:API. Reshaped to the keys the screens read
            // (iso / country_iso / code / name / prefix). Ported from the running build.
            const url = `${wwConfig_1.DID_WW_URL}countries`;
            try {
                const response = yield axios_1.default.get(url, {
                    headers: didHelper_1.WW_HEADER,
                    params: { "page[size]": 250 },
                });
                const rows = (response.data.data || []).map((c) => {
                    const a = c.attributes || {};
                    return { id: c.id, iso: a.iso, country_iso: a.iso, country_code_iso2: a.iso, code: a.iso, name: a.name, country_name: a.name, prefix: a.prefix, region_available: true };
                });
                return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, { rows });
            }
            catch (error) {
                if (axios_1.default.isAxiosError(error)) {
                    const status = ((_a = error.response) === null || _a === void 0 ? void 0 : _a.status) || "No status";
                    const data = ((_b = error.response) === null || _b === void 0 ? void 0 : _b.data) || error.message || "Unknown Axios error";
                    console.error("Axios Error (countryList):", status, data, "URL:", url);
                    const message = ((_e = (_d = (_c = error.response) === null || _c === void 0 ? void 0 : _c.data) === null || _d === void 0 ? void 0 : _d[0]) === null || _e === void 0 ? void 0 : _e.msg) ||
                        ((_g = (_f = error.response) === null || _f === void 0 ? void 0 : _f.data) === null || _g === void 0 ? void 0 : _g.message) ||
                        ((_j = (_h = error.response) === null || _h === void 0 ? void 0 : _h.data) === null || _j === void 0 ? void 0 : _j.error) ||
                        error.message ||
                        "Unhandled error occurred while fetching country list.";
                    return _super.sendError.call(this, res, message);
                }
                console.error("Unhandled Error (countryList):", error);
                return _super.sendError.call(this, res, "Unhandled error occurred while fetching country list.");
            }
        });
    }
    //state list
    regionList(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            try {
                const { country_iso } = req.body;
                // v3: regions are filtered by the country's id, so the iso is
                // resolved first. Ported from the running build.
                const cresp = yield axios_1.default.get(`${wwConfig_1.DID_WW_URL}countries`, {
                    headers: didHelper_1.WW_HEADER,
                    params: { "filter[iso]": country_iso },
                });
                const cid = (((cresp.data.data || [])[0]) || {}).id;
                const response = cid
                    ? yield axios_1.default.get(`${wwConfig_1.DID_WW_URL}regions`, {
                        headers: didHelper_1.WW_HEADER,
                        params: { "filter[country.id]": cid, "page[size]": 100 },
                    })
                    : { data: { data: [] } };
                const regions = (response.data.data || []).map((r) => ({ id: r.id, name: (r.attributes && r.attributes.name) || "" }));
                return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, { rows: regions });
            }
            catch (error) {
                if (axios_1.default.isAxiosError(error)) {
                    const status = ((_a = error.response) === null || _a === void 0 ? void 0 : _a.status) || 'No status';
                    const data = ((_b = error.response) === null || _b === void 0 ? void 0 : _b.data) || error.message || 'Unknown Axios error';
                    console.error("Axios Error (regionList):", status, data);
                    return _super.sendError.call(this, res, (_d = (_c = error.response) === null || _c === void 0 ? void 0 : _c.data[0]) === null || _d === void 0 ? void 0 : _d.msg);
                }
                console.error("Unhandled Error (regionList):", error);
                return _super.sendError.call(this, res, "Unhandled error occurred while fetching regions.");
            }
        });
    }
    prefixList(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            try {
                const { region_id } = req.body;
                // v3: nanpa_prefixes filtered by region. As on the running build
                // this reads ONE page of 100; a region with more prefixes than that
                // (California has 4100) is cut short - see
                // backend-patches/default-api/patch_area_code_npanxx.py for the
                // all-pages version, which was never applied to 104.
                const response = yield axios_1.default.get(`${wwConfig_1.DID_WW_URL}nanpa_prefixes`, {
                    headers: didHelper_1.WW_HEADER,
                    params: Object.assign({ "page[size]": 100 }, region_id ? { "filter[region.id]": region_id } : {}),
                });
                const regions = (response.data.data || []).map((r) => {
                    const a = r.attributes || {};
                    const pfx = "" + (a.npa || "") + (a.nxx || "");
                    return { id: r.id, npa: a.npa, nxx: a.nxx, npanxx: pfx, prefix: pfx, name: pfx };
                });
                return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, { rows: regions });
            }
            catch (error) {
                if (axios_1.default.isAxiosError(error)) {
                    const status = ((_a = error.response) === null || _a === void 0 ? void 0 : _a.status) || 'No status';
                    const data = ((_b = error.response) === null || _b === void 0 ? void 0 : _b.data) || error.message || 'Unknown Axios error';
                    console.error("Axios Error (regionList):", status, data);
                    return _super.sendError.call(this, res, (_d = (_c = error.response) === null || _c === void 0 ? void 0 : _c.data[0]) === null || _d === void 0 ? void 0 : _d.msg);
                }
                console.error("Unhandled Error (regionList):", error);
                return _super.sendError.call(this, res, "Unhandled error occurred while fetching regions.");
            }
        });
    }
    cityList(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { country_id, region_id = null } = req.query;
            const params = {
                "filter[country.id]": country_id,
            };
            if (region_id) {
                params["filter[region.id]"] = region_id;
            }
            axios_1.default
                .get(`${wwConfig_1.DID_WW_URL}cities`, {
                headers: didHelper_1.WW_HEADER2,
                params,
            })
                .then((_data) => {
                const cities = _data.data.data;
                return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, { rows: cities });
            })
                .catch((error) => {
                return _super.sendSuccess.call(this, res, "Unable to retrieve city list");
            });
        });
    }
    areaList(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { country_id, city_id = null, name = null, } = req.query;
            const params = {
                "filter[country.id]": country_id,
            };
            if (city_id) {
                params["id"] = city_id;
            }
            if (name) {
                params["name"] = name;
            }
            axios_1.default
                .get(`${wwConfig_1.DID_WW_URL}areas`, {
                headers: didHelper_1.WW_HEADER2,
                params,
            })
                .then((_data) => {
                const cities = _data.data.data;
                return _super.sendSuccess.call(this, res, "Area list retrieved successfully", { rows: cities });
            })
                .catch((error) => {
                return _super.sendSuccess.call(this, res, "Unable to retrieved area list");
            });
        });
    }
    owned(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            const { country_id, city_id, region_id, group_id, number, awaiting_registration = "N", } = req.query;
            const params = {
                "filter[country.id]": country_id,
            };
            if (region_id) {
                params["filter[region.id]"] = region_id;
            }
            if (city_id) {
                params["filter[city.id]"] = city_id;
            }
            if (group_id) {
                params["filter[did_group.id]"] = group_id;
            }
            if (number) {
                params["number"] = number;
            }
            //awaiting_registration,pending_removal
            const response = yield axios_1.default.get(`${wwConfig_1.DID_WW_URL}dids`, {
                headers: didHelper_1.WW_HEADER2,
                params,
            });
            const ownedNumbers = response.data.data;
            return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, { rows: ownedNumbers });
        });
    }
    groupList(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            try {
                const { page = 1, length = 10, search_filters = [], global_search = "", sort = null, country_iso, region_id, nanpa_prefix_id, features = [], group_type_id = [], } = req.body;
                const payload = {
                    page,
                    length,
                    search_filters,
                    global_search,
                    sort,
                    country_iso,
                    region_id,
                    nanpa_prefix_id,
                    features,
                    group_type_id,
                };
                // Validate the payload 
                if (!country_iso) {
                    return _super.sendError.call(this, res, "Country ISO is required for group list.");
                }
                // v3: did_groups filtered by country id (resolved from the iso),
                // region and group type. `payload` above is kept for the log line
                // shape; it is not sent. Ported from the running build.
                void payload;
                const cg = yield axios_1.default.get(`${wwConfig_1.DID_WW_URL}countries`, {
                    headers: didHelper_1.WW_HEADER,
                    params: { "filter[iso]": country_iso },
                });
                const cgid = (((cg.data.data || [])[0]) || {}).id;
                const gparams = { "page[size]": 100 };
                if (cgid) {
                    gparams["filter[country.id]"] = cgid;
                }
                if (region_id) {
                    gparams["filter[region.id]"] = region_id;
                }
                const gt = Array.isArray(group_type_id) ? group_type_id[0] : group_type_id;
                if (gt) {
                    gparams["filter[did_group_type.id]"] = gt;
                }
                const response = yield axios_1.default.get(`${wwConfig_1.DID_WW_URL}did_groups`, {
                    headers: didHelper_1.WW_HEADER,
                    params: gparams,
                });
                const information = (response.data.data || []).map((g) => {
                    const a = g.attributes || {};
                    return { id: g.id, prefix: a.prefix, area_name: a.area_name, name: a.area_name || a.prefix, features: a.features, is_metered: a.is_metered };
                });
                return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, { rows: information });
            }
            catch (error) {
                if (axios_1.default.isAxiosError(error)) {
                    const status = ((_a = error.response) === null || _a === void 0 ? void 0 : _a.status) || 'No status';
                    const data = ((_b = error.response) === null || _b === void 0 ? void 0 : _b.data) || error.message || 'Unknown Axios error';
                    console.error("Axios Error (groupList):", status, data);
                    return _super.sendError.call(this, res, (_d = (_c = error.response) === null || _c === void 0 ? void 0 : _c.data[0]) === null || _d === void 0 ? void 0 : _d.msg);
                }
                console.error("Unhandled Error (groupList):", error);
                return _super.sendError.call(this, res, "Unhandled error occurred while fetching available DIDs.");
            }
        });
    }
    createOrderNEW(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            try {
                const { available_did_id = [] } = req.body;
                const payload = { available_did_id };
                if (!Array.isArray(available_did_id) || available_did_id.length === 0) {
                    return _super.sendError.call(this, res, "No available DID IDs provided for order creation.");
                }
                const response = yield axios_1.default.post(`${wwConfig_1.DID_WW_URL}order`, payload, {
                    headers: didHelper_1.WW_HEADER2,
                });
                const information = response.data.data;
                return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, { rows: information });
            }
            catch (error) {
                if (axios_1.default.isAxiosError(error)) {
                    const status = ((_a = error.response) === null || _a === void 0 ? void 0 : _a.status) || 'No status';
                    const data = ((_b = error.response) === null || _b === void 0 ? void 0 : _b.data) || error.message || 'Unknown Axios error';
                    console.error("Axios Error (createOrder):", status, data);
                    return _super.sendError.call(this, res, (_d = (_c = error.response) === null || _c === void 0 ? void 0 : _c.data[0]) === null || _d === void 0 ? void 0 : _d.msg);
                }
                console.error("Unhandled Error (createOrder):", error);
                return _super.sendError.call(this, res, "Unhandled error occurred while fetching available DIDs.");
            }
        });
    }
    list(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            try {
                const { page = 1, length = 10, search_filters = [], global_search = "", sort = null, type = "active" } = req.body;
                const payload = {
                    page,
                    length,
                    search_filters,
                    global_search,
                    sort,
                    type
                };
                // Send POST request
                const response = yield axios_1.default.post(`${wwConfig_1.DID_WW_URL}number/list`, payload, {
                    headers: didHelper_1.WW_HEADER2,
                });
                const didNumbers = response.data;
                return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, { rows: didNumbers });
            }
            catch (error) {
                if (axios_1.default.isAxiosError(error)) {
                    const status = ((_a = error.response) === null || _a === void 0 ? void 0 : _a.status) || 'No status';
                    const data = ((_b = error.response) === null || _b === void 0 ? void 0 : _b.data) || error.message || 'Unknown Axios error';
                    console.error("Axios Error (list):", status, data);
                    return _super.sendError.call(this, res, (_d = (_c = error.response) === null || _c === void 0 ? void 0 : _c.data[0]) === null || _d === void 0 ? void 0 : _d.msg);
                }
                console.error("Unhandled Error (list):", error);
                return _super.sendError.call(this, res, "Unhandled error occurred while fetching DID numbers.");
            }
        });
    }
    //old used dude
    createOrder(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o, _p, _q;
            let errorMessage = "";
            let errorCount = 0;
            let successCount = 0;
            const userData = req.auth;
            const { email, company_uuid, uuid: user_uuid } = req.auth;
            const requestedData = req.body;
            if ((0, inputSecurity_1.hasHtmlMarkup)(requestedData === null || requestedData === void 0 ? void 0 : requestedData.name)) {
                return _super.sendError.call(this, res, "DID name cannot contain HTML markup.");
            }
            if ((requestedData === null || requestedData === void 0 ? void 0 : requestedData.type) && (requestedData === null || requestedData === void 0 ? void 0 : requestedData.type) == 'stripe') {
                const didIds = (requestedData === null || requestedData === void 0 ? void 0 : requestedData.did_ids) || [];
                if (!didIds || didIds.length === 0) {
                    return _super.sendError.call(this, res, "No available DID IDs provided for order creation.");
                }
                const normalizedDidIds = yield DidwwControllerOwn.normalizeDidIdsWithCountryCode(didIds, requestedData === null || requestedData === void 0 ? void 0 : requestedData.country);
                if (!normalizedDidIds || normalizedDidIds.length === 0) {
                    return _super.sendError.call(this, res, "No valid DID numbers provided for order creation.");
                }
                // Keep raw DID ids for the provider order flow.
                // The normalized list is only for duplicate DID-number checks in our DB.
                const didIdsToProcess = didIds;
                const resolvedDidCity = String((_b = (_a = requestedData === null || requestedData === void 0 ? void 0 : requestedData.did_city) !== null && _a !== void 0 ? _a : requestedData === null || requestedData === void 0 ? void 0 : requestedData.city) !== null && _b !== void 0 ? _b : "").trim();
                const resolvedDidState = String((_d = (_c = requestedData === null || requestedData === void 0 ? void 0 : requestedData.did_state) !== null && _c !== void 0 ? _c : requestedData === null || requestedData === void 0 ? void 0 : requestedData.state) !== null && _d !== void 0 ? _d : "").trim();
                const didNumbersToCheck = normalizedDidIds.filter((item) => item.startsWith("+"));
                if (didNumbersToCheck.length > 0) {
                    const existingNumbers = yield DIDNumber_1.default.findAll({
                        attributes: ["did_number"],
                        where: {
                            company_uuid,
                            did_number: { [sequelize_1.Op.in]: didNumbersToCheck },
                        },
                        raw: true,
                    });
                    if (existingNumbers.length > 0) {
                        const existingDidNumbers = existingNumbers.map((item) => { var _a; return String((_a = item === null || item === void 0 ? void 0 : item.did_number) !== null && _a !== void 0 ? _a : "").trim(); }).filter(Boolean);
                        return _super.sendError.call(this, res, `Number already exists: ${existingDidNumbers.join(", ")}`);
                    }
                }
                const getCompanyDetails = yield Company_1.default.findOne({
                    where: { uuid: company_uuid },
                    attributes: ["licenses", "plan_uuid", "amount", "plan_duration", "stripe_token", "plan_expiration_date"]
                });
                //find package record
                const didCountryPackageCostModel = yield DidCountryModel_1.default.findOne({
                    where: { uuid: requestedData === null || requestedData === void 0 ? void 0 : requestedData.package_uuid }
                });
                //Filter ONLY MONTHLY record
                let cost = null;
                let packagesCost = didCountryPackageCostModel.packages_cost;
                if (typeof packagesCost === "string") {
                    try {
                        packagesCost = JSON.parse(packagesCost);
                    }
                    catch (e) {
                        console.error("Invalid JSON:", packagesCost);
                    }
                }
                if (Array.isArray(packagesCost)) {
                    const pkg = packagesCost.find((p) => p.type === (requestedData === null || requestedData === void 0 ? void 0 : requestedData.package_type));
                    if (pkg)
                        cost = pkg.cost;
                }
                //Filter ONLY MONTHLY record
                // const planDays = getCompanyDetails?.plan_duration === 12 ? 360 : getCompanyDetails?.plan_duration * 30;
                // const remainingDays = moment(getCompanyDetails?.plan_expiration_date, 'YYYY-MM-DD').diff(moment(), 'days');
                let { remainingDays, planDays } = yield CommonHelper_1.default.calculateRemainingAndPlanDays(getCompanyDetails === null || getCompanyDetails === void 0 ? void 0 : getCompanyDetails.plan_expiration_date, getCompanyDetails === null || getCompanyDetails === void 0 ? void 0 : getCompanyDetails.plan_duration);
                const payableCost = yield CommonHelper_1.default.calculateDeductCost(cost, planDays, remainingDays, 'DID');
                // const amountToBePaid = Number(
                //     (
                //         Number(payableCost || 0) * Number(didIds?.length) +
                //         Number(monthly?.tax || 0) * Number(didIds.length)
                //     ).toFixed(2)
                // );
                // if (payableCost !== Number(requestedData?.amount)) {
                //     return super.sendError(res, `Amount mismatch. Expected: ${payableCost}, Received: ${requestedData?.amount}`);
                // }
                // const amountToBePaidCents = Math.round(payableCost * 100);
                /*MCM_NUMBERS_ROUND3_V1*/
                /* What is charged is what was worked out just above - the
                   package's monthly price in proportion to the days left, for
                   each number - and not the amount the browser sent, which is
                   what was charged until now. An amount from the browser is
                   only checked: more than a cent away from ours, the purchase
                   is refused with ours in the sentence and nothing is
                   authorised. A request that sends no amount is charged ours.
                   A number whose price cannot be worked out is not sold. */
                const purchaseCharge = numbersRound3.voicePurchaseCharge({
                    monthlyPrice: cost,
                    payablePerNumber: payableCost,
                    count: didIdsToProcess.length,
                    browserAmount: requestedData === null || requestedData === void 0 ? void 0 : requestedData.amount,
                });
                if (!purchaseCharge.ok) {
                    return _super.sendError.call(this, res, purchaseCharge.message, null, purchaseCharge.status);
                }
                const amountToBePaidCents = purchaseCharge.cents;
                const didFeaturesMetadata = (() => {
                    var _a;
                    try {
                        const serialized = JSON.stringify((_a = requestedData === null || requestedData === void 0 ? void 0 : requestedData.features) !== null && _a !== void 0 ? _a : null);
                        return serialized.length <= 450 ? serialized : "";
                    }
                    catch (_b) {
                        return "";
                    }
                })();
                let saveCard = yield CommonHelper_1.default.saveCard(userData, requestedData === null || requestedData === void 0 ? void 0 : requestedData.payment_method_id, ((_e = requestedData === null || requestedData === void 0 ? void 0 : requestedData.save) !== null && _e !== void 0 ? _e : false));
                // AG1.2 (row AG1.2-h) 2026-09-05: saveCard's result was used without
                // ever checking success. On any saveCard failure it returns
                // {success:false, message} with NO customer_id, and the old code fell
                // through to createPaymentIntent with customer: "" - i.e. a GUEST
                // payment using a card that is attached to a Customer. Stripe rejects
                // that with "This PaymentMethod was previously used without being
                // attached to a Customer...". Fail loudly with the real reason instead.
                if (!(saveCard === null || saveCard === void 0 ? void 0 : saveCard.success) || !(saveCard === null || saveCard === void 0 ? void 0 : saveCard.customer_id)) {
                    return _super.sendError.call(this, res, (saveCard === null || saveCard === void 0 ? void 0 : saveCard.message) || "We couldn't use this card. Please re-enter your card details.");
                }
                if ((didIdsToProcess === null || didIdsToProcess === void 0 ? void 0 : didIdsToProcess.length) > 0 && getCompanyDetails) {
                    const placeOrder = yield (0, stripeHelper_1.createPaymentIntent)(amountToBePaidCents, "usd", (_f = saveCard === null || saveCard === void 0 ? void 0 : saveCard.customer_id) !== null && _f !== void 0 ? _f : "", requestedData.payment_method_id, {
                        purpose: 'DID Purchase',
                        triggered_by: 'did_purchase',
                        user_uuid: user_uuid,
                        did_ids: didIdsToProcess.join(','),
                        remaining_days: Number(remainingDays),
                        original_price: Number(cost),
                        /*MCM_NUMBERS_ROUND3_V1*/
                        /* What was charged, as worked out here; and the
                           package's monthly price, which is what each number's
                           row keeps and every renewal charges. */
                        cost: purchaseCharge.amount,
                        did_monthly_cost: purchaseCharge.monthlyPrice,
                        company_uuid: company_uuid,
                        notification_message: `You've successfully purchased DID.You're all set!`,
                        did_country: String((_g = requestedData === null || requestedData === void 0 ? void 0 : requestedData.country) !== null && _g !== void 0 ? _g : "").trim(),
                        did_city: resolvedDidCity,
                        did_state: resolvedDidState,
                        did_name: String((_h = requestedData === null || requestedData === void 0 ? void 0 : requestedData.name) !== null && _h !== void 0 ? _h : "").trim(),
                        did_site_uuid: String((_j = requestedData === null || requestedData === void 0 ? void 0 : requestedData.site) !== null && _j !== void 0 ? _j : "").trim(),
                        did_type: String((_k = (0, commonUtils_1.getDidTypeRequestData)(requestedData === null || requestedData === void 0 ? void 0 : requestedData.did_type)) !== null && _k !== void 0 ? _k : "L"),
                        did_package_uuid: String((_l = requestedData === null || requestedData === void 0 ? void 0 : requestedData.package_uuid) !== null && _l !== void 0 ? _l : "").trim(),
                        did_features: didFeaturesMetadata,
                        did_callback_url: String((_m = requestedData === null || requestedData === void 0 ? void 0 : requestedData.callback_url) !== null && _m !== void 0 ? _m : "").trim(),
                        ip_address: yield CommonHelper_1.default.getClientIp(req),
                        user_agent: (req === null || req === void 0 ? void 0 : req.headers['user-agent']) || 'Unknown',
                    }, company_uuid, false, undefined, { manualCapture: true });
                    if (placeOrder.success) {
                        let paymentResponse = placeOrder.data;
                        let responsePayload = {
                            success: false,
                            message: "",
                            requires_action: false,
                            payment_intent: null
                        };
                        if (paymentResponse.status === "requires_capture" || paymentResponse.status === 'requires_action') {
                            responsePayload.success = true;
                            responsePayload.message = paymentResponse.status === "requires_action"
                                ? "Payment requires additional action"
                                : "Payment authorized successfully. DID purchase is being processed.";
                            responsePayload.requires_action = (paymentResponse.status === 'requires_action') ? true : false;
                            responsePayload.payment_intent = paymentResponse.client_secret;
                            responsePayload.payment_status = paymentResponse.status === "requires_action"
                                ? "action_required"
                                : "authorized";
                            responsePayload.did_status = "processing";
                            /*MCM_NUMBERS_ROUND3_V1*/
                            /* What was authorised, so the portal can show the
                               server's figure rather than its own. */
                            responsePayload.amount = purchaseCharge.amount;
                            responsePayload.monthly_price = purchaseCharge.monthlyPrice;
                            responsePayload.numbers = purchaseCharge.count;
                            successCount++;
                            // for (const currentDidId of didIds) {
                            //   try {
                            //     // Check availability
                            //     const findValue = await findDID(currentDidId);
                            //     // Place order
                            //     const orderValue = await placeDidOrder(findValue.id, findValue.sku);
                            //     await sleep(1000);
                            //     if (orderValue?.data?.id) {
                            //       const responseDidFilter = await callDidwwGetRequest(`?filter[order.id]=${orderValue?.data?.id}`);
                            //       const didUniqueId = responseDidFilter?.data?.[0]?.id;
                            //       const didNumber = responseDidFilter?.data?.[0]?.attributes.number;
                            //       if (!didNumber) {
                            //         return super.sendError(res, "We're unable to process the purchase for this DID number")
                            //       }
                            //       // const addTrunkValue = await addTrunk(didUniqueId); //commented APR-P
                            //     }
                            //     // Create DIDNumber
                            //     const didNumber = {
                            //       company_uuid,
                            //       created_by: user_uuid,
                            //       //did_number: `${CommonHelper.sanitizePhoneNumber(findValue?.number)}`,
                            //       did_number: findValue?.number,
                            //       did_country: requestedData.country,
                            //       did_city: requestedData.city ?? "",
                            //       did_state: requestedData.state ?? "",
                            //       did_name: requestedData?.name ?? findValue?.number,
                            //       site_uuid: requestedData?.site ?? "",
                            //       buy_date: formatDate(),
                            //       renewal_date: addDays(
                            //         formatDate(),
                            //         30
                            //       ),
                            //       monthly_cost: 0.0,
                            //       setup_cost: 0.0,
                            //       did_type: requestedData.did_type,
                            //       type: "P",
                            //       status: "N",
                            //     };
                            //     await DIDNumber.create(didNumber);
                            //     successCount++;
                            //   } catch (error: any) {
                            //     // errorCount++;
                            //     // errorMessage += `\n${error?.message || error}`;
                            //     return super.sendSuccess(res, API_RESPONSE.FAILURE);
                            //   }
                            // }
                            // Process after all operations
                            if (successCount > 0 && errorCount === 0) {
                                //send notification
                                // CommonHelper.sendNotification(
                                //     company_uuid,
                                //     user_uuid,
                                //     `You've successfully purchased DID. You're all set!`,
                                //     'DID Purchase Successful',
                                //     'info'
                                // );
                                return _super.sendSuccess.call(this, res, responsePayload.message || "DID purchase request accepted.", responsePayload);
                            }
                            else if (errorCount > 0) {
                                const addCost = 0.0;
                                const companyAmount = yield Company_1.default.findOne({
                                    where: { uuid: company_uuid },
                                    attributes: ["amount"],
                                });
                                yield Company_1.default.update({ amount: ((_o = companyAmount === null || companyAmount === void 0 ? void 0 : companyAmount.amount) !== null && _o !== void 0 ? _o : 0) + addCost }, { where: { uuid: company_uuid } });
                                if (successCount > 0) {
                                    return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, {
                                        errorCount,
                                        errorMessage,
                                        successCount,
                                    });
                                }
                                else {
                                    return _super.sendError.call(this, res, "Unable to create order", {
                                        errorMessage,
                                        successCount,
                                    });
                                }
                            }
                        }
                        else {
                            return _super.sendError.call(this, res, ((_p = paymentResponse.last_payment_error) === null || _p === void 0 ? void 0 : _p.message) || userResponse_1.default.PAYMENT_FAILURE);
                        }
                    }
                    else {
                        return _super.sendError.call(this, res, (_q = placeOrder === null || placeOrder === void 0 ? void 0 : placeOrder.message) !== null && _q !== void 0 ? _q : userResponse_1.default.PAYMENT_FAILURE);
                    }
                    // } else {
                    //   return super.sendError(res, USER.PRICE_MISMATCH);
                    // }
                }
            }
            return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS);
        });
    }
    createOrder2(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m, _o;
            let errorMessage = "";
            let errorCount = 0;
            let successCount = 0;
            const userData = req.auth;
            const { email, company_uuid, uuid: user_uuid } = req.auth;
            const requestedData = req.body;
            if ((0, inputSecurity_1.hasHtmlMarkup)(requestedData === null || requestedData === void 0 ? void 0 : requestedData.name)) {
                return _super.sendError.call(this, res, "DID name cannot contain HTML markup.");
            }
            if ((requestedData === null || requestedData === void 0 ? void 0 : requestedData.type) && (requestedData === null || requestedData === void 0 ? void 0 : requestedData.type) == 'stripe') {
                const didIds = (requestedData === null || requestedData === void 0 ? void 0 : requestedData.did_ids) || [];
                if (!didIds || didIds.length === 0) {
                    return _super.sendError.call(this, res, "No available DID IDs provided for order creation.");
                }
                const getCompanyDetails = yield Company_1.default.findOne({
                    where: { uuid: company_uuid },
                    attributes: ["licenses", "plan_uuid", "amount", "plan_duration", "stripe_token", "plan_expiration_date"]
                });
                //now call the other api
                const didw = new DidwwControllerOwn();
                try {
                    const information = yield didw.createOrderInternal(didIds, userData, requestedData);
                    if (information.status === 'success' || information.status === 200) {
                        yield CommonHelper_1.default.addDidNumber(information.data, requestedData, userData);
                        successCount++;
                    }
                    else {
                        errorCount++;
                        errorMessage = "DID order failed after payment";
                    }
                }
                catch (err) {
                    errorCount++;
                    errorMessage = err.message || "DID provisioning failed";
                    return _super.sendError.call(this, res, errorMessage, {
                        payment_status: "failed",
                        did_status: "failed"
                    });
                }
                if (successCount > 0 && errorCount === 0) {
                    //find package record
                    const didCountryPackageCostModel = yield DidCountryModel_1.default.findOne({
                        where: { uuid: requestedData === null || requestedData === void 0 ? void 0 : requestedData.package_uuid }
                    });
                    //Filter ONLY MONTHLY record
                    let cost = null;
                    let packagesCost = didCountryPackageCostModel.packages_cost;
                    if (typeof packagesCost === "string") {
                        try {
                            packagesCost = JSON.parse(packagesCost);
                        }
                        catch (e) {
                            console.error("Invalid JSON:", packagesCost);
                        }
                    }
                    if (Array.isArray(packagesCost)) {
                        const pkg = packagesCost.find((p) => p.type === (requestedData === null || requestedData === void 0 ? void 0 : requestedData.package_type));
                        if (pkg)
                            cost = pkg.cost;
                    }
                    let { remainingDays, planDays } = yield CommonHelper_1.default.calculateRemainingAndPlanDays(getCompanyDetails === null || getCompanyDetails === void 0 ? void 0 : getCompanyDetails.plan_expiration_date, getCompanyDetails === null || getCompanyDetails === void 0 ? void 0 : getCompanyDetails.plan_duration);
                    const payableCost = yield CommonHelper_1.default.calculateDeductCost(cost, planDays, remainingDays, 'DID');
                    const amountToBePaidCents = Math.round((requestedData === null || requestedData === void 0 ? void 0 : requestedData.amount) * 100);
                    const didFeaturesMetadata = (() => {
                        var _a;
                        try {
                            const serialized = JSON.stringify((_a = requestedData === null || requestedData === void 0 ? void 0 : requestedData.features) !== null && _a !== void 0 ? _a : null);
                            return serialized.length <= 450 ? serialized : "";
                        }
                        catch (_b) {
                            return "";
                        }
                    })();
                    let saveCard = yield CommonHelper_1.default.saveCard(userData, requestedData === null || requestedData === void 0 ? void 0 : requestedData.payment_method_id, ((_a = requestedData === null || requestedData === void 0 ? void 0 : requestedData.save) !== null && _a !== void 0 ? _a : false));
                    if ((didIds === null || didIds === void 0 ? void 0 : didIds.length) > 0 && getCompanyDetails) {
                        const placeOrder = yield (0, stripeHelper_1.createPaymentIntent)(amountToBePaidCents, "usd", (_b = saveCard === null || saveCard === void 0 ? void 0 : saveCard.customer_id) !== null && _b !== void 0 ? _b : "", requestedData.payment_method_id, {
                            purpose: 'DID Purchase',
                            triggered_by: 'did_purchase',
                            user_uuid: user_uuid,
                            did_ids: didIds.join(','),
                            remaining_days: Number(remainingDays),
                            original_price: Number(cost),
                            cost: Number(requestedData === null || requestedData === void 0 ? void 0 : requestedData.amount),
                            company_uuid: company_uuid,
                            notification_message: `You've successfully purchased DID.You're all set!`,
                            did_country: String((_c = requestedData === null || requestedData === void 0 ? void 0 : requestedData.country) !== null && _c !== void 0 ? _c : "").trim(),
                            did_city: String((_d = requestedData === null || requestedData === void 0 ? void 0 : requestedData.city) !== null && _d !== void 0 ? _d : "").trim(),
                            did_state: String((_e = requestedData === null || requestedData === void 0 ? void 0 : requestedData.state) !== null && _e !== void 0 ? _e : "").trim(),
                            did_name: String((_f = requestedData === null || requestedData === void 0 ? void 0 : requestedData.name) !== null && _f !== void 0 ? _f : "").trim(),
                            did_site_uuid: String((_g = requestedData === null || requestedData === void 0 ? void 0 : requestedData.site) !== null && _g !== void 0 ? _g : "").trim(),
                            did_type: String((_h = (0, commonUtils_1.getDidTypeRequestData)(requestedData === null || requestedData === void 0 ? void 0 : requestedData.did_type)) !== null && _h !== void 0 ? _h : "L"),
                            did_package_uuid: String((_j = requestedData === null || requestedData === void 0 ? void 0 : requestedData.package_uuid) !== null && _j !== void 0 ? _j : "").trim(),
                            did_features: didFeaturesMetadata,
                            did_callback_url: String((_k = requestedData === null || requestedData === void 0 ? void 0 : requestedData.callback_url) !== null && _k !== void 0 ? _k : "").trim(),
                            ip_address: yield CommonHelper_1.default.getClientIp(req),
                            user_agent: (req === null || req === void 0 ? void 0 : req.headers['user-agent']) || 'Unknown',
                        }, company_uuid, false, undefined, { manualCapture: true });
                        if (placeOrder.success) {
                            let paymentResponse = placeOrder.data;
                            let responsePayload = {
                                success: false,
                                message: "",
                                requires_action: false,
                                payment_intent: null
                            };
                            if (paymentResponse.status === "requires_capture" || paymentResponse.status === 'requires_action') {
                                responsePayload.success = true;
                                responsePayload.message = paymentResponse.status === "requires_action"
                                    ? "Payment requires additional action"
                                    : "Payment authorized successfully. DID purchase is being processed.";
                                responsePayload.requires_action = (paymentResponse.status === 'requires_action') ? true : false;
                                responsePayload.payment_intent = paymentResponse.client_secret;
                                responsePayload.payment_status = paymentResponse.status === "requires_action"
                                    ? "action_required"
                                    : "authorized";
                                responsePayload.did_status = "processing";
                                successCount++;
                                // Process after all operations
                                if (successCount > 0 && errorCount === 0) {
                                    //send notification
                                    // CommonHelper.sendNotification(
                                    //     company_uuid,
                                    //     user_uuid,
                                    //     `You've successfully purchased DID. You're all set!`,
                                    //     'DID Purchase Successful',
                                    //     'info'
                                    // );
                                    return _super.sendSuccess.call(this, res, responsePayload.message || "DID purchase request accepted.", responsePayload);
                                }
                                else if (errorCount > 0) {
                                    const addCost = 0.0;
                                    const companyAmount = yield Company_1.default.findOne({
                                        where: { uuid: company_uuid },
                                        attributes: ["amount"],
                                    });
                                    yield Company_1.default.update({ amount: ((_l = companyAmount === null || companyAmount === void 0 ? void 0 : companyAmount.amount) !== null && _l !== void 0 ? _l : 0) + addCost }, { where: { uuid: company_uuid } });
                                    if (successCount > 0) {
                                        return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, {
                                            errorCount,
                                            errorMessage,
                                            successCount,
                                        });
                                    }
                                    else {
                                        return _super.sendError.call(this, res, "Unable to create order", {
                                            errorMessage,
                                            successCount,
                                        });
                                    }
                                }
                            }
                            else {
                                return _super.sendError.call(this, res, ((_m = paymentResponse.last_payment_error) === null || _m === void 0 ? void 0 : _m.message) || `Unexpected payment intent status: ${paymentResponse.status}`);
                            }
                        }
                        else {
                            return _super.sendError.call(this, res, (_o = placeOrder === null || placeOrder === void 0 ? void 0 : placeOrder.message) !== null && _o !== void 0 ? _o : userResponse_1.default.PAYMENT_FAILURE);
                        }
                        // } else {
                        //   return super.sendError(res, USER.PRICE_MISMATCH);
                        // }
                    }
                }
                else {
                    return _super.sendError.call(this, res, "Unable to create order", {
                        errorMessage,
                        successCount,
                    });
                }
            }
            return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS);
        });
    }
    createOrderInternal(available_did_id, userData, requestedData) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            /* Numbers from our own shelf never reach the carrier. A number we
               already own is not orderable at DIDWW in any case. Claim it and
               answer in the shape the caller expects, so sign-up finishes without
               a carrier round-trip inside the payment. (Ported from the running
               build, 14 Sep 2026.) */
            {
                const ids = Array.isArray(available_did_id) ? available_did_id : [available_did_id];
                const claimed = [];
                /*MCM_NUMBERS_ROUND3_V1*/
                /* Which of them THIS order took from the shelf - as against a
                   number the company already had, whose row also says sold. */
                const takenNow = new Set();
                for (const one of ids) {
                    const row = yield (0, didInventory_1.claimFromInventory)(one, userData === null || userData === void 0 ? void 0 : userData.company_uuid);
                    if (row && row.taken_now === true)
                        takenNow.add(row.did_number);
                    if (row) {
                        claimed.push({
                            didNumber: row.did_number,
                            country: row.country_iso,
                            state: row.region_name || "",
                            city: row.area_name || "",
                            order_id: null,
                            from_inventory: true,
                        });
                    }
                }
                if (claimed.length === ids.length && claimed.length > 0) {
                    return { status: 200, data: claimed };
                }
                /* A partial match would mean mixing stock and carrier numbers in
                   one order; put back what was claimed and let the carrier path
                   handle the whole request rather than half-succeeding. */
                for (const c of claimed) {
                    /*MCM_NUMBERS_ROUND3_V1*/ /* only what this order took, and only for this company */
                    yield (0, didInventory_1.returnToInventory)(c.didNumber, { company: userData === null || userData === void 0 ? void 0 : userData.company_uuid, takenNow: takenNow.has(c.didNumber) });
                }
            }
            const payload = {
                available_did_id,
                callback_url: (requestedData === null || requestedData === void 0 ? void 0 : requestedData.callback_url) || null,
                smsEnabled: true,
                campaignId: "COFWWKW",
                a2p: true,
            };
            try {
                // v3 orders, not the old in-house `order` path (which does not exist
                // on v3). Each number needs its SKU, which only findDID knows.
                // (Ported from patch_create_order_v3.py, patch_did_order_return_contract.py,
                // patch_did_order_id_compat.py and patch_did_order_by_reservation.py.)
                const wantedIds = (Array.isArray(available_did_id) ? available_did_id : [available_did_id])
                    .map((v) => String(v || "").trim())
                    .filter(Boolean);
                if (!wantedIds.length) {
                    throw new Error("No numbers were selected to order.");
                }
                const orderItems = [];
                // Keep what findDID resolved. It carries the NUMBER, which the v3
                // order response does not return at all, and which the caller needs
                // to write a usable did_numbers row.
                const resolvedDids = [];
                for (const wantedId of wantedIds) {
                    const found = yield (0, didHelper_1.findDID)(wantedId);
                    if (!found || !found.sku) {
                        throw new Error("That number is no longer available. Please choose another.");
                    }
                    resolvedDids.push(found);
                    orderItems.push({
                        type: "did_order_items",
                        // DIDWW v3 did_order_items: {available_did_id, sku_id} for a free
                        // number, {did_reservation_id, sku_id} for a reserved one.
                        attributes: found.reservation_id
                            ? { did_reservation_id: found.reservation_id, sku_id: found.sku }
                            : { available_did_id: wantedId, sku_id: found.sku },
                    });
                }
                const v3Payload = {
                    data: {
                        type: "orders",
                        attributes: { allow_back_ordering: false, items: orderItems },
                    },
                };
                // WW_HEADER, not WW_HEADER2: v3 speaks application/vnd.api+json.
                const response = yield axios_1.default.post(`${wwConfig_1.DID_WW_URL}orders`, v3Payload, { headers: didHelper_1.WW_HEADER });
                yield WholesaleApiLog_1.default.create({
                    user_uuid: userData.uuid,
                    company_uuid: userData.company_uuid,
                    action: "createOrderInternal",
                    // The original payload is kept in the audit row so the log
                    // still shows what the product asked for, including the
                    // in-house extras v3 has no place for.
                    request_payload: Object.assign({}, payload, { v3: v3Payload }),
                    response_payload: response.data,
                    success: true,
                });
                // The caller checks `information.status === 200` and
                // `information.data.length`, and reads PER-DID fields off each
                // element of `data` (didNumber, order_id, ...). v3 answers with a
                // single order document, so `data` is rebuilt from the DIDs findDID
                // already resolved. `id` stays the ORDER id: claimIncludedNumber
                // filters DIDs by order.id and reads `.id` for it.
                const created = (response.data && response.data.data) || null;
                const orderId = created && created.id ? created.id : null;
                const orderAttrs = (created && created.attributes) || {};
                const orderedItems = Array.isArray(orderAttrs.items) ? orderAttrs.items : [];
                const perDid = resolvedDids.map((resolved, idx) => {
                    const itemAttrs = (orderedItems[idx] && orderedItems[idx].attributes) || {};
                    const mrc = itemAttrs.mrc !== undefined && itemAttrs.mrc !== null ? itemAttrs.mrc : itemAttrs.monthly_price;
                    const nrc = itemAttrs.nrc !== undefined && itemAttrs.nrc !== null ? itemAttrs.nrc : itemAttrs.setup_price;
                    return {
                        id: orderId,
                        available_did_id: resolved.id,
                        didNumber: resolved.number,
                        did_number: resolved.number,
                        sku_id: resolved.sku,
                        order_id: orderId,
                        // Not read by the caller yet - carried for the billing fix.
                        order_reference: orderAttrs.reference || null,
                        order_status: orderAttrs.status || null,
                        monthly_price: mrc !== undefined ? mrc : null,
                        setup_price: nrc !== undefined ? nrc : null,
                    };
                });
                console.log(`[createOrderInternal] order ${orderId || "(none)"} ref=${orderAttrs.reference || "-"} status=${orderAttrs.status || "-"} numbers=${perDid.map((d) => d.didNumber).join(",")}`);
                return { status: 200, data: perDid, order: response.data };
            }
            catch (error) {
                console.error('[createOrderInternal] API call failed', {
                    isAxiosError: axios_1.default.isAxiosError(error),
                    status: (_a = error === null || error === void 0 ? void 0 : error.response) === null || _a === void 0 ? void 0 : _a.status,
                    response: (_b = error === null || error === void 0 ? void 0 : error.response) === null || _b === void 0 ? void 0 : _b.data,
                });
                const message = DidwwControllerOwn.extractProviderErrorMessage(error);
                console.error('[createOrderInternal] Error message resolved:', message);
                yield WholesaleApiLog_1.default.create({
                    action: "createOrderInternal",
                    request_payload: payload,
                    response_payload: (_d = (_c = error.response) === null || _c === void 0 ? void 0 : _c.data) !== null && _d !== void 0 ? _d : null,
                    success: false,
                    error_message: message,
                });
                console.error('[createOrderInternal] API log saved (failure)');
                throw new Error(message);
            }
        });
    }
    // ========================================================================
    // AG1.2 - Step 1: claim the seat's included DID number.
    // Ruling (owner, 2026-09-07): per-seat entitlement, claimed ON DEMAND after
    // the user exists. Never auto-provisioned at creation.
    //
    // Deliberately reuses the NATIVE path that B2 fixed:
    //   createOrderInternal  -> POST {DID_WW_URL}orders (allow_back_ordering:false)
    //   CommonHelper.addDidNumber -> native ?filter[order.id]= resolve,
    //                                persists did_id, binds addTrunk -> unified
    // so a successful claim also exercises and proves B2.
    //
    // ORDER OF OPERATIONS MATTERS: the entitlement counter is incremented ONLY
    // after a did_numbers row exists. A carrier or network failure must never
    // consume a customer's included number without delivering one.
    // (Ported from the running build on 14 Sep 2026; it had no source.)
    // ========================================================================
    claimIncludedNumber(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            try {
                const auth = req.auth || {};
                const { user_uuid, available_did_id } = (req.body || {});
                if (!user_uuid || !available_did_id) {
                    return _super.sendError.call(this, res, "user_uuid and available_did_id are required.");
                }
                // The seat must belong to the caller's company. Without this an
                // admin of one tenant could spend another tenant's entitlement.
                const seat = yield User_1.default.findOne({
                    where: { uuid: user_uuid, company_uuid: auth.company_uuid },
                });
                if (!seat) {
                    return _super.sendError.call(this, res, "User not found in this company.");
                }
                const total = Number((_a = seat.did_entitlement_total) !== null && _a !== void 0 ? _a : 0);
                const used = Number((_b = seat.did_entitlement_used) !== null && _b !== void 0 ? _b : 0);
                if (total - used <= 0) {
                    return _super.sendError.call(this, res, "This seat has no included number left to claim. Buy an additional number instead.");
                }
                // Included number: the seat's plan already covers it, so the DID
                // row is recorded at zero incremental cost to the customer.
                /*MCM_NUMBERS_ROUND3_V1*/
                /* An included number costs nothing a month, whatever the
                   request says: the row's monthly cost is stated here, now that
                   a stated one is what the row keeps. */
                const requestedData = Object.assign({}, req.body, { amount: 0, monthly_cost: 0 });
                const orderResult = yield this.createOrderInternal([available_did_id], seat, requestedData);
                if (!orderResult || orderResult.status !== 200 || !Array.isArray(orderResult.data) || orderResult.data.length === 0) {
                    return _super.sendError.call(this, res, "The carrier did not accept the order for this number. Nothing was charged and your included number is still available.");
                }
                // createOrderInternal returns rows whose `id` is the ORDER id.
                // addDidNumber expects DID-shaped entries (provider "didw" =>
                // did_number, plus id / order_id / country). Resolve the order into
                // real DIDs first, then hand those over - otherwise a row with a
                // null number failed the NOT NULL constraint AFTER the order had
                // been placed, i.e. money spent, nothing recorded.
                const orderDoc = (orderResult.data || [])[0] || {};
                const placedOrderId = orderDoc.id || null;
                let didEntries = [];
                if (placedOrderId) {
                    const lookup = yield (0, didHelper_1.callDidwwGetRequest)(`?filter[order.id]=${placedOrderId}`);
                    didEntries = ((lookup === null || lookup === void 0 ? void 0 : lookup.data) || []).map((d) => {
                        var _a;
                        return ({
                            provider: "didw",
                            did_number: (_a = d.attributes) === null || _a === void 0 ? void 0 : _a.number,
                            id: d.id,
                            order_id: placedOrderId,
                            country: requestedData.country || requestedData.country_iso || "US",
                            countryISOCode: requestedData.country_iso || "US",
                            state: requestedData.state || null,
                        });
                    });
                }
                if (didEntries.length === 0) {
                    return _super.sendError.call(this, res, `The order was placed (${placedOrderId}) but the carrier has not released the number yet. It has NOT been recorded and your included number has not been consumed - support must reconcile order ${placedOrderId}.`);
                }
                // addDidNumber creates the row, persists did_id, and binds the
                // native unified trunk.
                const saved = yield CommonHelper_1.default.addDidNumber(didEntries, requestedData, seat);
                const createdDid = ((saved === null || saved === void 0 ? void 0 : saved.created_dids) || [])[0];
                if (!(saved === null || saved === void 0 ? void 0 : saved.success) || !createdDid) {
                    return _super.sendError.call(this, res, (saved === null || saved === void 0 ? void 0 : saved.message) || "The number was ordered but could not be recorded. Support has been notified; your included number has not been consumed.");
                }
                // Row exists - only now is the entitlement spent, and only now is
                // the number attached to the seat.
                yield DIDNumber_1.default.update({ user_uuid: seat.uuid, type: "F" }, { where: { uuid: createdDid.uuid } });
                // Set the primary number if the seat has none, OR if its current
                // caller_id points at a number the seat no longer holds live -
                // the state the 2026-09-07 cleanup left many seats in.
                if (createdDid.did_number) {
                    let callerIdIsStale = !seat.caller_id;
                    if (seat.caller_id) {
                        const stillHeld = yield DIDNumber_1.default.findOne({
                            where: { user_uuid: seat.uuid, did_number: seat.caller_id, deleted_at: null },
                        });
                        callerIdIsStale = !stillHeld;
                    }
                    if (callerIdIsStale) {
                        yield User_1.default.update({ caller_id: createdDid.did_number }, { where: { uuid: seat.uuid } });
                    }
                }
                yield User_1.default.update({ did_entitlement_used: used + 1 }, { where: { uuid: seat.uuid } });
                return _super.sendSuccess.call(this, res, "Included number assigned successfully.", {
                    did_number: createdDid.did_number,
                    did_uuid: createdDid.uuid,
                    entitlement: { total: total, used: used + 1, remaining: total - (used + 1) },
                });
            }
            catch (error) {
                console.error("[claimIncludedNumber] failed:", error === null || error === void 0 ? void 0 : error.message);
                return _super.sendError.call(this, res, (error === null || error === void 0 ? void 0 : error.message) || "Could not claim the included number.");
            }
        });
    }
    // Read-only: drives the "1 US local number included" pill and decides
    // whether the profile offers Claim or Buy. The frontend must not infer this
    // from the number list.
    getNumberEntitlement(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            try {
                const auth = req.auth || {};
                const user_uuid = (req.body && req.body.user_uuid) || auth.uuid;
                const seat = yield User_1.default.findOne({
                    where: { uuid: user_uuid, company_uuid: auth.company_uuid },
                });
                if (!seat) {
                    return _super.sendError.call(this, res, "User not found in this company.");
                }
                const total = Number((_a = seat.did_entitlement_total) !== null && _a !== void 0 ? _a : 0);
                const used = Number((_b = seat.did_entitlement_used) !== null && _b !== void 0 ? _b : 0);
                return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, {
                    total: total,
                    used: used,
                    remaining: Math.max(0, total - used),
                    can_claim_included: total - used > 0,
                });
            }
            catch (error) {
                return _super.sendError.call(this, res, (error === null || error === void 0 ? void 0 : error.message) || "Could not read the number entitlement.");
            }
        });
    }
    releaseNumber(did_number, userData) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g, _h, _j, _k, _l, _m;
            const normalizedDidNumber = (did_number === null || did_number === void 0 ? void 0 : did_number.startsWith("+")) ? did_number.slice(1) : did_number;
            const payload = { did_number: normalizedDidNumber };
            try {
                const response = yield axios_1.default.post(`${wwConfig_1.DID_WW_URL}release`, payload, { headers: didHelper_1.WW_HEADER2 });
                yield WholesaleApiLog_1.default.create({
                    user_uuid: userData.uuid,
                    company_uuid: userData.company_uuid,
                    action: "releaseNumber",
                    request_payload: payload,
                    response_payload: response.data,
                    success: true
                });
                return response.data;
            }
            catch (error) {
                let message = "Something went wrong";
                if (axios_1.default.isAxiosError(error)) {
                    message =
                        ((_d = (_c = (_b = (_a = error.response) === null || _a === void 0 ? void 0 : _a.data) === null || _b === void 0 ? void 0 : _b.data) === null || _c === void 0 ? void 0 : _c[0]) === null || _d === void 0 ? void 0 : _d.msg) ||
                            ((_f = (_e = error.response) === null || _e === void 0 ? void 0 : _e.data) === null || _f === void 0 ? void 0 : _f.message) ||
                            ((_h = (_g = error.response) === null || _g === void 0 ? void 0 : _g.data) === null || _h === void 0 ? void 0 : _h.error) ||
                            "Sorry, we are unable to process your request at the moment.";
                }
                else {
                    message = error.message;
                }
                yield WholesaleApiLog_1.default.create({
                    action: "releaseNumber",
                    request_payload: payload,
                    response_payload: (_k = (_j = error.response) === null || _j === void 0 ? void 0 : _j.data) !== null && _k !== void 0 ? _k : null,
                    success: false,
                    error_message: (_m = (_l = error.response) === null || _l === void 0 ? void 0 : _l.data) === null || _m === void 0 ? void 0 : _m.error
                });
                throw new Error(message);
            }
        });
    }
    buyFreeVirtualNumber(data) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f;
            let responseObj = {};
            let company_uuid = data.company_uuid;
            let didIds = data.didIds;
            let user_uuid = data.user_uuid;
            const getCompanyDetails = yield Company_1.default.findOne({
                where: { uuid: company_uuid },
                attributes: ["licenses", "plan_uuid", "amount", "plan_duration", "stripe_token"]
            });
            if ((didIds === null || didIds === void 0 ? void 0 : didIds.length) > 0 && getCompanyDetails) {
                for (const currentDidId of didIds) {
                    try {
                        // Check availability
                        const findValue = yield (0, didHelper_1.findDID)(currentDidId);
                        // Place order
                        const orderValue = yield (0, didHelper_1.placeDidOrder)(findValue.id, findValue.sku);
                        yield (0, commonUtils_1.sleep)(1000);
                        if ((_a = orderValue === null || orderValue === void 0 ? void 0 : orderValue.data) === null || _a === void 0 ? void 0 : _a.id) {
                            const responseDidFilter = yield (0, didHelper_1.callDidwwGetRequest)(`?filter[order.id]=${(_b = orderValue === null || orderValue === void 0 ? void 0 : orderValue.data) === null || _b === void 0 ? void 0 : _b.id}`);
                            const didUniqueId = (_d = (_c = responseDidFilter === null || responseDidFilter === void 0 ? void 0 : responseDidFilter.data) === null || _c === void 0 ? void 0 : _c[0]) === null || _d === void 0 ? void 0 : _d.id;
                            const didNumber = (_f = (_e = responseDidFilter === null || responseDidFilter === void 0 ? void 0 : responseDidFilter.data) === null || _e === void 0 ? void 0 : _e[0]) === null || _f === void 0 ? void 0 : _f.attributes.number;
                            if (!didNumber) {
                                // return "We're unable to process the purchase for this DID number"
                                responseObj = {
                                    success: false,
                                    message: "We're unable to process the purchase for this DID number",
                                };
                            }
                            const addTrunkValue = yield (0, didHelper_1.addTrunk)(didUniqueId);
                        }
                        responseObj = {
                            success: true,
                            message: globalResponse_1.default.SUCCESS,
                            data: findValue,
                        };
                        return responseObj;
                    }
                    catch (error) {
                        // errorCount++;
                        // errorMessage += `\n${error?.message || error}`;
                        console.error("ERROR===========>", error);
                        // AG1.2 P0 2026-09-04: was `success: true`, which reported every
                        // purchase failure to the caller as a success - the mechanism
                        // behind "purchase succeeds but the number never rings". A
                        // failure must surface as a failure.
                        responseObj = {
                            success: false,
                            message: (error === null || error === void 0 ? void 0 : error.message) || "DID purchase failed",
                        };
                        return responseObj;
                    }
                }
            }
        });
    }
    AvailableSingleDid(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { did_id } = req.query;
            const response = yield (0, didHelper_1.findDID)(did_id !== null && did_id !== void 0 ? did_id : "");
            if (response) {
            }
        });
    }
    AvailableDidNumbers(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            try {
                const { country_iso, region_id, features = [], group_type_id = [], //landline, mobile, tollfree
                group_id, } = req.body;
                const payload = {
                    country_iso,
                    region_id,
                    features,
                    group_type_id,
                    group_id
                };
                // v3: available_dids filtered by did group. Ported from the running build.
                void payload;
                const aparams = { "page[size]": 100 };
                if (group_id) {
                    aparams["filter[did_group.id]"] = group_id;
                }
                const response = yield axios_1.default.get(`${wwConfig_1.DID_WW_URL}available_dids`, {
                    headers: didHelper_1.WW_HEADER,
                    params: aparams,
                });
                const information = (response.data.data || []).map((d) => ({ id: d.id, number: (d.attributes && d.attributes.number) || "" }));
                const updatedRows = information === null || information === void 0 ? void 0 : information.map((item) => {
                    var _a;
                    return (Object.assign(Object.assign({}, item), { number: ((_a = item === null || item === void 0 ? void 0 : item.number) === null || _a === void 0 ? void 0 : _a.startsWith('+')) ? item === null || item === void 0 ? void 0 : item.number : `+${item === null || item === void 0 ? void 0 : item.number}` }));
                });
                return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, { rows: updatedRows });
            }
            catch (error) {
                if (axios_1.default.isAxiosError(error)) {
                    const status = ((_a = error.response) === null || _a === void 0 ? void 0 : _a.status) || 'No status';
                    const data = ((_b = error.response) === null || _b === void 0 ? void 0 : _b.data) || error.message || 'Unknown Axios error';
                    console.error("Axios Error (AvailableDidNumbers):", status, data);
                    return _super.sendError.call(this, res, (_d = (_c = error.response) === null || _c === void 0 ? void 0 : _c.data[0]) === null || _d === void 0 ? void 0 : _d.msg);
                }
                console.error("Unhandled Error (AvailableDidNumbers):", error);
                return _super.sendError.call(this, res, "Unhandled error occurred while fetching available DIDs.");
            }
        });
    }
    deleteDIDNumber(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            let { did_number } = req.params;
            if (did_number) {
                did_number = did_number.replace(/\D/g, "");
                /*MCM_FAX_RELEASE_V1*/
                /* Whose number is it? This marked any company's number as
                   released for anybody signed in who named it. It is looked
                   up on the caller's own account first; nothing else here
                   has changed. */
                const releaseCompany = String((req.auth && req.auth.company_uuid) || "").trim();
                const releaseForms = faxSettlement.storedNumberForms(did_number);
                const ownedNumber = releaseCompany && releaseForms.length
                    ? yield DIDNumber_1.default.findOne({
                        where: { company_uuid: releaseCompany, did_number: releaseForms, deleted_at: null },
                        attributes: ["uuid", "did_number", "is_fax_enabled"],
                    })
                    : null;
                if (!ownedNumber) {
                    return _super.sendError.call(this, res, faxSettlement.NUMBER_NOT_ON_ACCOUNT, null, 404);
                }
                /* Cooling-off (audit row 1.12, 14 Sep 2026). The number is taken out
                   of service now - routing and caller ID cleared, hidden from every
                   list - but NOT handed back to the carrier yet: it sits soft-deleted
                   for 30 days, during which Numbers > Released offers Undo. The
                   nightly cleanupDeletedDIDNumbersCron releases it at the carrier and
                   archives it once the 30 days are up, as it already did for
                   soft-deleted rows. Before this the carrier release happened here
                   immediately and the same row was released a second time by the
                   cron a month later. */
                /*MCM_NUMBERS_ROUND3_V1*/
                /* The row that was found on the caller's own account is the
                   row that is marked - by its id, on that account. It was
                   marked by its bare digits, which a number stored with a "+"
                   never matched (so nothing was released, and the answer said
                   it had been), and which would have matched another
                   company's number stored without one. The caller IDs cleared
                   are this company's, in both forms the number is written. */
                yield DIDNumber_1.default.update({ deleted_at: new Date(), forward_call_actions: null, settings: null, user_uuid: null }, { where: { uuid: ownedNumber.uuid, company_uuid: releaseCompany } });
                yield User_1.default.update({ caller_id: null }, { where: { company_uuid: releaseCompany, caller_id: releaseForms } });
                /* What the person is told is true whatever the nightly job is
                   set to do: a fax line is given back to its carrier; of a
                   call number only what is certain is said. */
                return _super.sendSuccess.call(this, res, numbersRound3.releasedSentence(faxSettlement.isFaxNumber(ownedNumber), faxSettlement.FAX_NUMBER_RELEASED));
            }
            return _super.sendError.call(this, res, "Invalid request");
        });
    }
    reservation(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            try {
                // AG1.2 P2 (row B1) 2026-09-04: the NATIVE carrier API. The old call
                // POSTed `${DID_WW_URL}reservation` with WW_HEADER2: `reservation` is
                // not a v3 resource, the body was flat instead of JSON:API and the
                // content type was wrong, so every call 404'd upstream and surfaced
                // as an empty 422. Native resource: did_reservations + JSON:API +
                // WW_HEADER. (Ported from the running build, 14 Sep 2026.)
                const { available_did_id, description } = req.body;
                const ids = Array.isArray(available_did_id)
                    ? available_did_id
                    : (available_did_id ? [available_did_id] : []);
                if (!ids.length) {
                    return _super.sendError.call(this, res, "available_did_id is required.");
                }
                // Reserve only what the user is actually buying. Holding large batches
                // risks the carrier's undocumented reservation limits.
                if (ids.length > 10) {
                    return _super.sendError.call(this, res, "At most 10 numbers can be reserved at once.");
                }
                const rows = [];
                for (const id of ids) {
                    const payload = {
                        data: {
                            type: "did_reservations",
                            attributes: { description: description || "unified purchase" },
                            relationships: {
                                available_did: { data: { type: "available_dids", id: id } },
                            },
                        },
                    };
                    const response = yield axios_1.default.post(`${wwConfig_1.DID_WW_URL}did_reservations`, payload, { headers: didHelper_1.WW_HEADER });
                    const d = (_a = response === null || response === void 0 ? void 0 : response.data) === null || _a === void 0 ? void 0 : _a.data;
                    rows.push({
                        reservation_id: d === null || d === void 0 ? void 0 : d.id,
                        available_did_id: id,
                        // Drive the UI countdown from this. Never hardcode a TTL - the
                        // carrier does not document one.
                        expire_at: (_b = d === null || d === void 0 ? void 0 : d.attributes) === null || _b === void 0 ? void 0 : _b.expire_at,
                    });
                }
                return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, { rows: rows });
            }
            catch (error) {
                let msg = "Unable to reserve the selected number.";
                if (axios_1.default.isAxiosError(error)) {
                    const status = ((_c = error.response) === null || _c === void 0 ? void 0 : _c.status) || 'No status';
                    const data = (_d = error.response) === null || _d === void 0 ? void 0 : _d.data;
                    // The carrier returns JSON:API {"errors":[{title,detail,code}]} - an
                    // OBJECT. The old code read data[0]?.msg, which is always undefined,
                    // which is how a real 404 became an empty 422 with no message.
                    const first = data && Array.isArray(data.errors) ? data.errors[0] : null;
                    msg = (first && (first.detail || first.title))
                        || (typeof data === "string" ? data : null)
                        || error.message
                        || msg;
                    console.error("Carrier error (did_reservations):", status, JSON.stringify(data));
                }
                else {
                    console.error("Unhandled Error (reservation):", error);
                }
                return _super.sendError.call(this, res, msg);
            }
        });
    }
    reservationQuantity(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            try {
                const { sku_id, quantity, did_id: id } = req.body;
                const response = yield axios_1.default.post(`${wwConfig_1.DID_WW_URL}reservation/quantity`, {
                    sku_id, quantity, id //send in body
                }, {
                    headers: didHelper_1.WW_HEADER2,
                });
                const regions = response.data.data;
                return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, { rows: regions });
            }
            catch (error) {
                if (axios_1.default.isAxiosError(error)) {
                    const status = ((_a = error.response) === null || _a === void 0 ? void 0 : _a.status) || 'No status';
                    const data = ((_b = error.response) === null || _b === void 0 ? void 0 : _b.data) || error.message || 'Unknown Axios error';
                    console.error("Axios Error (regionList):", status, data);
                    //return super.sendError(res, error.response?.data[0]?.msg);
                    return _super.sendError.call(this, res, (_d = (_c = error.response) === null || _c === void 0 ? void 0 : _c.data[0]) === null || _d === void 0 ? void 0 : _d.msg);
                }
                console.error("Unhandled Error (reservation Quantity):", error);
                return _super.sendError.call(this, res, "Unhandled error occurred while fetching reservation quantity.");
            }
        });
    }
    callBackOLD(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            try {
                const rawBody = req.body;
                // Convert to string (in case it's a buffer or object)
                const logData = `[${new Date().toISOString()}] ${JSON.stringify(rawBody, null, 2)}\n\n`;
                // Define log file path
                const logDir = path_1.default.join(__dirname, "../../../callbacks");
                if (!fs_1.default.existsSync(logDir)) {
                    fs_1.default.mkdirSync(logDir, { recursive: true });
                }
                const logFilePath = path_1.default.join(logDir, `webhook_log.txt`);
                // Append log entry
                fs_1.default.appendFileSync(logFilePath, logData, "utf8");
                yield DIDNumber_1.default.update({ did_number: rawBody === null || rawBody === void 0 ? void 0 : rawBody.did_number }, { where: { did_order_id: String((_a = rawBody === null || rawBody === void 0 ? void 0 : rawBody.id) !== null && _a !== void 0 ? _a : "").trim() } });
                yield WholesaleApiLog_1.default.create({
                    action: "Call Back Webhook",
                    response_payload: rawBody,
                    success: true,
                });
                res.status(200).send("Webhook received");
            }
            catch (error) {
                console.error("❌ Error processing webhook:", error);
                res.status(500).send("Webhook error");
            }
        });
    }
    callBack(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            try {
                const rawBody = req.body;
                /*MCM_NUMBERS_ROUND3_V1*/
                /* A CARRIER'S CALLBACK, WITH NO SIGN-IN. It kept a copy of
                   whatever anybody posted and then rewrote `did_numbers` rows
                   by the order id in the body - and a body with no order id
                   matched every row that has none. Nothing registers this
                   address with the carrier any more (an order's number is
                   known when the order is placed), so what is left is the
                   least it must do safely (helpers/exposureStore:
                   applyOrderCallback): act only on an order this platform
                   placed, fill in a number only on a row that is still
                   waiting for one - never rewrite a row that holds a number -
                   and keep a copy only of a callback that is about an order of
                   ours. The answer is the same whatever was done. */
                const orderCallback = yield require("../../helpers/exposureStore").applyOrderCallback(rawBody, (given) => CommonHelper_1.default.normalizePurchasedDidNumber(given) || CommonHelper_1.default.addPlusIfNotExist(String(given !== null && given !== void 0 ? given : "")));
                if (!orderCallback.ours) {
                    res.status(200).send(require("../../helpers/exposure").CALLBACK_ANSWER);
                    return;
                }
                // ----- SAFE VALIDATION -----
                // if (!rawBody || !rawBody.id || !rawBody.order_id || !rawBody.did_number) {
                //     console.error("❌ Webhook missing required fields:", rawBody);
                //     return res.status(422).send("Invalid webhook format");
                // }
                // Extract values
                const type = rawBody === null || rawBody === void 0 ? void 0 : rawBody.type;
                const did_id = String((_a = rawBody === null || rawBody === void 0 ? void 0 : rawBody.id) !== null && _a !== void 0 ? _a : "").trim();
                const did_order_id = String((_b = rawBody === null || rawBody === void 0 ? void 0 : rawBody.order_id) !== null && _b !== void 0 ? _b : "").trim();
                const did_number = CommonHelper_1.default.normalizePurchasedDidNumber(rawBody.did_number) ||
                    CommonHelper_1.default.addPlusIfNotExist(String((_c = rawBody.did_number) !== null && _c !== void 0 ? _c : ""));
                /* (What was written here - by the order id alone, onto rows
                   that already held a number - is now applyOrderCallback's,
                   above.) */
                res.status(200).send("Webhook received and processed ✅");
                logger_1.Logger.info("DidwwControllerOwn", `Webhook callback processed. Updated DID: ${did_number}`);
            }
            catch (error) {
                console.error("❌ Error processing webhook:", error);
                yield WholesaleApiLog_1.default.create({
                    action: "Call Back Webhook",
                    response_payload: req.body,
                    success: false,
                    error_message: error.message || error.toString(),
                });
                logger_1.Logger.error("DidwwControllerOwn", `Error processing webhook: ${error.message}`);
                res.status(500).send("Webhook error");
            }
        });
    }
    billingDetails(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const { packages_type, country_iso } = req.body;
                const { email, company_uuid, uuid: user_uuid } = req.auth;
                /*MCM_NUMBERS_ROUND3_V1*/
                /* `packages_type` was written into the statement below as
                   text. It is held to the shape a number type has - letters,
                   digits, "_" and "-" - and anything else is refused before
                   any statement is made; and what is left is handed to the
                   statement as a value (below), not pasted into it. */
                if (require("../../helpers/exposure").packageType(packages_type) === null) {
                    return _super.sendError.call(this, res, require("../../helpers/exposure").UNKNOWN_NUMBER_TYPE, null, 422);
                }
                const getCompanyDetail = yield Company_1.default.findOne({ where: { uuid: company_uuid } });
                // const packageRecord = await Package.findOne({
                //     where: {
                //         packages_type,
                //         status: 1,
                //         [Op.and]: [
                //             Sequelize.literal(`JSON_SEARCH(did_country, 'one', '${country_iso}', NULL, '$[*].country_code_iso2') IS NOT NULL`)
                //         ]
                //     }
                // });
                const didCountryPackageCostModel = yield DidCountryModel_1.default.findOne({
                    where: {
                        country_code_iso2: country_iso,
                        /*MCM_NUMBERS_ROUND3_V1*/
                        /* The same test, with the type handed to the
                           statement as a VALUE - it is no longer part of the
                           statement's text at all. (The path '$' - the whole
                           document, which is what JSON_CONTAINS looks in when
                           it is given no path - is left out: this library
                           writes a "$" in a function's argument as "$$".) */
                        [sequelize_1.Op.and]: sequelize_1.Sequelize.where(sequelize_1.Sequelize.fn("JSON_CONTAINS", sequelize_1.Sequelize.col("packages_cost"), sequelize_1.Sequelize.fn("JSON_OBJECT", "type", String(packages_type))), 1)
                    }
                });
                //Filter ONLY MONTHLY record
                let cost = null;
                let packagesCost = didCountryPackageCostModel.packages_cost;
                if (typeof packagesCost === "string") {
                    try {
                        packagesCost = JSON.parse(packagesCost);
                    }
                    catch (e) {
                        console.error("Invalid JSON:", packagesCost);
                    }
                }
                if (Array.isArray(packagesCost)) {
                    const pkg = packagesCost.find((p) => p.type === packages_type);
                    if (pkg)
                        cost = pkg.cost;
                }
                // const planDays = getCompanyDetail?.plan_duration === 12 ? 360 : getCompanyDetail?.plan_duration * 30;
                // const remainingDays = moment(getCompanyDetail?.plan_expiration_date, 'YYYY-MM-DD').diff(moment(), 'days');
                let { remainingDays, planDays } = yield CommonHelper_1.default.calculateRemainingAndPlanDays(getCompanyDetail === null || getCompanyDetail === void 0 ? void 0 : getCompanyDetail.plan_expiration_date, getCompanyDetail === null || getCompanyDetail === void 0 ? void 0 : getCompanyDetail.plan_duration);
                const payableCost = yield CommonHelper_1.default.calculateDeductCost(cost, planDays, remainingDays, 'DID');
                return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, {
                    rows: {
                        original_price: cost,
                        prorated_cost: payableCost,
                        remaining_days: remainingDays,
                        plan_expiration_date: getCompanyDetail === null || getCompanyDetail === void 0 ? void 0 : getCompanyDetail.plan_expiration_date,
                        package_type: packages_type,
                        package_uuid: didCountryPackageCostModel.uuid
                    }
                });
            }
            catch (error) {
                console.error("Unhandled Error (billing details):", error);
                return _super.sendError.call(this, res, error.message || "Unhandled error occurred while fetching billing details.");
            }
        });
    }
}
/* DIDWW v3 (2026-09): one global `did_group_types` list, so the country is
   not sent. Cached for an hour per process - it changes about never and is
   asked for on every Add Number open. Ported from the running build. */
DidwwControllerOwn._groupTypeCache = null;
exports.default = DidwwControllerOwn;
/*MCM_NUMBERS_ROUND3_CUT ddf3913f18a2*/
