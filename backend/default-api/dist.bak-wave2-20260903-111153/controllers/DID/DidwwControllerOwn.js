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
                const country_iso = req.query.country_iso;
                const response = yield axios_1.default.get(`${wwConfig_1.DID_WW_URL}did_group_types`, {
                    headers: didHelper_1.WW_HEADER,
                });
                const information = (response.data.data || []).map((t) => ({ id: t.id, name: (t.attributes && t.attributes.name) || "" }));
                const desiredGroups = ['local', 'mobile', 'tollfree'];
                const filteredGroups = information.filter((type) => {
                    const name = (type.name || "")
                        .toLowerCase()
                        .replace(/[\s-]/g, ""); // remove space + hyphen → "toll-free" → "tollfree"
                    return desiredGroups.includes(name);
                });
                return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, { rows: filteredGroups });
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
            const url = `${wwConfig_1.DID_WW_URL}countries`;
            try {
                const response = yield axios_1.default.get(url, {
                    headers: didHelper_1.WW_HEADER,
                    params: { "page[size]": 250 },
                });
                const rows = (response.data.data || []).map((c) => { const a = c.attributes || {}; return { id: c.id, iso: a.iso, country_iso: a.iso, country_code_iso2: a.iso, code: a.iso, name: a.name, country_name: a.name, prefix: a.prefix, region_available: true }; });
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
                const { country_iso, region_id } = req.body;
                // Every NPA-NXX prefix for this region, shown as "(205) 419".
                //
                // DIDWW caps page[size] at 100, and a big region has thousands
                // - California alone has 4100, so 41 requests. The previous
                // version asked for one page and stopped, which is why Alabama
                // only ever offered 205: its first 100 prefixes are all in that
                // area code and the rest sat on pages nothing ever fetched.
                //
                // Pages are fetched 8 at a time rather than one after another,
                // and the finished list is cached per region for five minutes,
                // so reopening the dropdown or reselecting a state costs
                // nothing.
                const cacheKey = String(country_iso || "") + "|" + String(region_id || "");
                const cachedPrefixes = DidwwControllerOwn._prefixCache.get(cacheKey);
                if (cachedPrefixes && (Date.now() - cachedPrefixes.at) < 300000) {
                    return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, { rows: cachedPrefixes.rows });
                }
                const baseParams = Object.assign({ "page[size]": 100 }, region_id ? { "filter[region.id]": region_id } : {});
                const fetchPrefixPage = (pageNo) => axios_1.default
                    .get(wwConfig_1.DID_WW_URL + "nanpa_prefixes", {
                        headers: didHelper_1.WW_HEADER,
                        params: Object.assign({}, baseParams, { "page[number]": pageNo }),
                    })
                    .then((r) => r.data)
                    .catch(() => ({ data: [] }));

                const firstPage = yield fetchPrefixPage(1);
                const totalRecords = Number(((firstPage.meta || {}).total_records) || 0);
                // 200 pages is 20000 prefixes - far above any real region, and a
                // hard stop so a surprising total can never spin forever.
                const totalPages = Math.min(Math.ceil(totalRecords / 100) || 1, 200);

                const collectedPrefixes = (firstPage.data || []).slice();
                const PREFIX_CONCURRENCY = 8;
                for (let nextPage = 2; nextPage <= totalPages; nextPage += PREFIX_CONCURRENCY) {
                    const batchNumbers = [];
                    for (let n = nextPage; n < nextPage + PREFIX_CONCURRENCY && n <= totalPages; n++) {
                        batchNumbers.push(n);
                    }
                    const pages = yield Promise.all(batchNumbers.map(fetchPrefixPage));
                    pages.forEach((pg) => { collectedPrefixes.push.apply(collectedPrefixes, (pg.data || [])); });
                }

                const regions = collectedPrefixes
                    .map((r) => {
                        const a = r.attributes || {};
                        const npa = String(a.npa || "").trim();
                        const nxx = String(a.nxx || "").trim();
                        const digits = npa + nxx;
                        const pretty = (npa && nxx) ? ("(" + npa + ") " + nxx) : digits;
                        return {
                            // The digits, not DIDWW's internal row id: nothing
                            // downstream wants that id, and groupList needs the
                            // area code back out of this value to filter on.
                            id: digits,
                            npa: npa,
                            nxx: nxx,
                            npanxx: pretty,
                            digits: digits,
                            prefix: digits,
                            name: pretty,
                        };
                    })
                    .filter((r) => r.digits)
                    .sort((a, b) => a.digits.localeCompare(b.digits));

                DidwwControllerOwn._prefixCache.set(cacheKey, { rows: regions, at: Date.now() });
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
                const cg = yield axios_1.default.get(`${wwConfig_1.DID_WW_URL}countries`, {
                    headers: didHelper_1.WW_HEADER,
                    params: { "filter[iso]": country_iso },
                });
                const cgid = (((cg.data.data || [])[0]) || {}).id;
                const gparams = { "page[size]": 100 };
                if (cgid) { gparams["filter[country.id]"] = cgid; }
                if (region_id) { gparams["filter[region.id]"] = region_id; }
                const gt = Array.isArray(group_type_id) ? group_type_id[0] : group_type_id;
                if (gt) { gparams["filter[did_group_type.id]"] = gt; }
                // Every page, then filter by the chosen area code.
                //
                // `nanpa_prefix_id` was read off the request and then never
                // used, so picking an area code changed nothing about the list
                // underneath it. It now carries the area code itself (see
                // prefixList above) and is matched against did_groups.prefix.
                // Paging matters for the same reason it did there: a state with
                // more than 100 groups silently lost the rest.
                const collected = [];
                for (let pageNo = 1; pageNo <= 20; pageNo++) {
                    const gp = Object.assign({}, gparams, { "page[number]": pageNo });
                    const gresp = yield axios_1.default.get(`${wwConfig_1.DID_WW_URL}did_groups`, {
                        headers: didHelper_1.WW_HEADER,
                        params: gp,
                    });
                    const batch = gresp.data.data || [];
                    collected.push.apply(collected, batch);
                    if (batch.length < 100) { break; }
                }
                // The dropdown sends 6 digits (NPA + NXX) but did_groups are
                // area-code level, so only the first three can be matched. A
                // caller who picked "(205) 419" gets every 205 group, which is
                // the finest filter this data actually supports.
                const wantedDigits = String(nanpa_prefix_id || "").replace(/[^0-9]/g, "");
                const wantedNpa = wantedDigits.slice(0, 3);
                const matching = wantedNpa
                    ? collected.filter((g) => String(((g.attributes || {}).prefix) || "").trim() === wantedNpa)
                    : collected;
                const information = matching.map((g) => { const a = g.attributes || {}; return { id: g.id, prefix: a.prefix, area_name: a.area_name, name: a.area_name || a.prefix, features: a.features, is_metered: a.is_metered }; });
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
                let saveCard = yield CommonHelper_1.default.saveCard(userData, requestedData === null || requestedData === void 0 ? void 0 : requestedData.payment_method_id, ((_e = requestedData === null || requestedData === void 0 ? void 0 : requestedData.save) !== null && _e !== void 0 ? _e : false));
                if ((didIdsToProcess === null || didIdsToProcess === void 0 ? void 0 : didIdsToProcess.length) > 0 && getCompanyDetails) {
                    const placeOrder = yield (0, stripeHelper_1.createPaymentIntent)(amountToBePaidCents, "usd", (_f = saveCard === null || saveCard === void 0 ? void 0 : saveCard.customer_id) !== null && _f !== void 0 ? _f : "", requestedData.payment_method_id, {
                        purpose: 'DID Purchase',
                        triggered_by: 'did_purchase',
                        user_uuid: user_uuid,
                        did_ids: didIdsToProcess.join(','),
                        remaining_days: Number(remainingDays),
                        original_price: Number(cost),
                        cost: Number(requestedData === null || requestedData === void 0 ? void 0 : requestedData.amount),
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
            const payload = {
                available_did_id,
                callback_url: (requestedData === null || requestedData === void 0 ? void 0 : requestedData.callback_url) || null,
                smsEnabled: true,
                campaignId: "COFWWKW",
                a2p: true,
            };
            try {
                const foundDid = yield didHelper_1.findDID(available_did_id);
                if (!foundDid || !foundDid.sku) { throw new Error("Could not resolve a DIDWW SKU for this number"); }
                const response = { data: yield didHelper_1.placeDidOrder(available_did_id, foundDid.sku) };
                yield WholesaleApiLog_1.default.create({
                    user_uuid: userData.uuid,
                    company_uuid: userData.company_uuid,
                    action: "createOrderInternal",
                    request_payload: payload,
                    response_payload: response.data,
                    success: true,
                });
                return response.data;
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
                        responseObj = {
                            success: true,
                            message: error === null || error === void 0 ? void 0 : error.message,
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
                const aparams = { "page[size]": 100 };
                if (group_id) { aparams["filter[did_group.id]"] = group_id; }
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
                const fetchedId = yield (0, didHelper_1.findDidNumber)(did_number);
                yield (0, didHelper_1.releaseDidNumber)(fetchedId);
                yield DIDNumber_1.default.update({ deleted_at: new Date(), forward_call_actions: null, settings: null }, { where: { did_number } });
                yield User_1.default.update({ caller_id: null }, // Setting caller_id to null
                { where: { caller_id: did_number } } // Matching records
                );
                return _super.sendSuccess.call(this, res, "DID released successfully.");
            }
            return _super.sendError.call(this, res, "Invalid request");
        });
    }
    reservation(req, res) {
        const _super = Object.create(null, {
            sendSuccess: { get: () => super.sendSuccess },
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d;
            try {
                const { available_did_id } = req.body;
                // v3 reserves one available_did per reservation, and the screen
                // sends an array because it lets you tick more than one number.
                const didIds = (Array.isArray(available_did_id)
                    ? available_did_id
                    : (available_did_id ? [available_did_id] : []))
                    .map((v) => String(v || "").trim())
                    .filter(Boolean);
                if (!didIds.length) {
                    return _super.sendError.call(this, res, "No numbers were selected to reserve.");
                }
                const reservations = [];
                for (const didId of didIds) {
                    const body = {
                        data: {
                            type: "did_reservations",
                            relationships: {
                                available_did: { data: { type: "available_dids", id: didId } },
                            },
                        },
                    };
                    // WW_HEADER, not WW_HEADER2: v3 speaks application/vnd.api+json.
                    const rsp = yield axios_1.default.post(`${wwConfig_1.DID_WW_URL}did_reservations`, body, {
                        headers: didHelper_1.WW_HEADER,
                    });
                    const created = (rsp.data && rsp.data.data) || {};
                    const attrs = created.attributes || {};
                    reservations.push({
                        id: created.id,
                        reservation_id: created.id,
                        available_did_id: didId,
                        expire_at: attrs.expire_at,
                        expires_at: attrs.expire_at,
                    });
                }
                return _super.sendSuccess.call(this, res, globalResponse_1.default.SUCCESS, { rows: reservations });
            }
            catch (error) {
                if (axios_1.default.isAxiosError(error)) {
                    const status = ((_a = error.response) === null || _a === void 0 ? void 0 : _a.status) || 'No status';
                    const data = ((_b = error.response) === null || _b === void 0 ? void 0 : _b.data) || error.message || 'Unknown Axios error';
                    console.error("Axios Error (reservation):", status, data);
                    return _super.sendError.call(this, res, (_d = (_c = error.response) === null || _c === void 0 ? void 0 : _c.data[0]) === null || _d === void 0 ? void 0 : _d.msg);
                }
                console.error("Unhandled Error (reservation):", error);
                return _super.sendError.call(this, res, "Unhandled error occurred while fetching reservation.");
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
                // Log the webhook
                yield WholesaleApiLog_1.default.create({
                    action: "Call Back Webhook",
                    response_payload: rawBody,
                    success: true,
                });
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
                if (type && type == "modify_order_status") {
                    const updateResult = yield DIDNumber_1.default.update({
                        did_status_response: rawBody,
                    }, {
                        where: { did_order_id }
                    });
                }
                else {
                    // ----- UPDATE DB -----
                    const updateResult = yield DIDNumber_1.default.update({
                        did_number: did_number,
                        did_id: did_id,
                    }, {
                        where: { did_order_id }
                    });
                }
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
                        [sequelize_1.Op.and]: sequelize_1.Sequelize.literal(`
                    JSON_CONTAINS(
                        packages_cost,
                        JSON_OBJECT('type', '${packages_type}'),
                        '$'
                    )
                    `)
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
DidwwControllerOwn._prefixCache = new Map();
exports.default = DidwwControllerOwn;
