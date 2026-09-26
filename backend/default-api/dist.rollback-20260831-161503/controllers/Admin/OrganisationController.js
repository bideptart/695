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
const sequelize_1 = require("sequelize");
const promises_1 = __importDefault(require("fs/promises"));
const path_1 = __importDefault(require("path"));
const BaseController_1 = __importDefault(require("../BaseController"));
const Organisation_1 = __importDefault(require("../../models/Admin/Organisation"));
// import { delCache, getCachedData, setCache, ensureRedisConnection } from "../../helpers/redisHelper";
const CommonHelper_1 = __importDefault(require("../../helpers/CommonHelper"));
const tldts_1 = require("tldts");
const ORGANISATION_UPLOAD_FIELDS = [
    "login_image",
    "large_logo",
    "small_logo",
    "facebook_logo",
    "linkedin_logo",
    "twitter_logo",
    "youtube_logo",
    "app_store_logo",
    "google_play_logo",
    "fav_icon",
];
const ORGANISATION_METADATA_ATTRIBUTES = [
    "uuid",
    "secondary_color",
    "primary_color",
    "fav_title",
    "fav_icon",
    "small_logo",
    "large_logo",
    "login_image",
    "domain",
    "sub_domain",
    "api_url",
    "source_name",
    "stripe_publish_key",
    "status",
    "active_sidebar_color",
    "active_sidebar_bg_color",
    "login_page_bg_color",
    "address",
    "invoice_email",
    "facebook_link",
    "facebook_logo",
    "linkedin_link",
    "linkedin_logo",
    "twitter_link",
    "twitter_logo",
    "youtube_link",
    "youtube_logo",
    "app_store_link",
    "app_store_logo",
    "google_play_link",
    "google_play_logo",
];
const ORGANISATION_METADATA_CACHE_TTL_SECONDS = 3600;
const allowedOrganisationFilterFields = new Set([
    "uuid",
    "source_name",
    "domain",
    "sub_domain",
    "username",
    "sender_email",
    "no_reply_email",
    "invoice_email",
    "regards",
    "fav_title",
    "primary_color",
    "secondary_color",
    "address",
    "copyrights",
    "status",
]);
class OrganisationController extends BaseController_1.default {
    constructor() {
        super();
        this.getUploadedOrganisationFiles = (files) => {
            if (!files)
                return [];
            const uploaded = [];
            for (const field of ORGANISATION_UPLOAD_FIELDS) {
                const fieldFiles = files[field];
                if (fieldFiles && fieldFiles.length > 0) {
                    uploaded.push(...fieldFiles);
                }
            }
            return uploaded;
        };
        this.buildOrganisationFileUpdates = (files) => {
            var _a;
            if (!files)
                return {};
            const updates = {};
            for (const field of ORGANISATION_UPLOAD_FIELDS) {
                const file = (_a = files[field]) === null || _a === void 0 ? void 0 : _a[0];
                if (file === null || file === void 0 ? void 0 : file.filename) {
                    updates[field] = path_1.default.posix.join("Organisations", file.filename);
                }
            }
            return updates;
        };
        this.getCurrentOrganisationFileValues = (organisation) => {
            const currentValues = {};
            for (const field of ORGANISATION_UPLOAD_FIELDS) {
                const value = organisation.getDataValue(field);
                currentValues[field] = typeof value === "string" ? value : null;
            }
            return currentValues;
        };
        this.getReplacedOrganisationFiles = (previous, updatePayload) => {
            const stalePaths = [];
            for (const field of ORGANISATION_UPLOAD_FIELDS) {
                if (!Object.prototype.hasOwnProperty.call(updatePayload, field)) {
                    continue;
                }
                const previousValue = previous[field];
                const newValue = updatePayload[field];
                if (typeof previousValue === "string" &&
                    previousValue.trim() !== "" &&
                    previousValue !== newValue) {
                    stalePaths.push(previousValue);
                }
            }
            return stalePaths;
        };
        this.resolveStoredOrganisationFilePath = (storedPath) => {
            const normalizedRelative = storedPath.replace(/\\/g, "/").replace(/^\/+/, "");
            if (!normalizedRelative.startsWith("Organisations/")) {
                return null;
            }
            const baseDir = path_1.default.resolve(process.cwd(), "public", "Organisations");
            const absolutePath = path_1.default.resolve(process.cwd(), "public", normalizedRelative);
            const protectedPrefix = `${baseDir}${path_1.default.sep}`;
            if (absolutePath !== baseDir && !absolutePath.startsWith(protectedPrefix)) {
                return null;
            }
            return absolutePath;
        };
        this.deleteStoredOrganisationFiles = (storedPaths) => __awaiter(this, void 0, void 0, function* () {
            const absolutePaths = storedPaths
                .map((storedPath) => this.resolveStoredOrganisationFilePath(storedPath))
                .filter((filePath) => Boolean(filePath));
            yield this.deleteFilesSafely(absolutePaths);
        });
        this.deleteFilesSafely = (filePaths) => __awaiter(this, void 0, void 0, function* () {
            if (filePaths.length === 0)
                return;
            yield Promise.all(filePaths.map((filePath) => __awaiter(this, void 0, void 0, function* () {
                try {
                    yield promises_1.default.unlink(filePath);
                }
                catch (err) {
                    if ((err === null || err === void 0 ? void 0 : err.code) !== "ENOENT") {
                        console.error(`Failed to delete file ${filePath}:`, err);
                    }
                }
            })));
        });
        this.canonicalDomain = (raw) => {
            const input = raw.trim();
            if (!input)
                throw new Error("Domain is required");
            const u = new URL(input);
            if (u.protocol !== "https:")
                throw new Error("Domain must start with https://");
            if (!u.hostname)
                throw new Error("Invalid domain");
            if (u.username || u.password)
                throw new Error("Domain must not contain credentials");
            const host = u.hostname.toLowerCase().replace(/\.$/, "");
            if (!host.includes(".") || host.length > 253)
                throw new Error("Invalid hostname");
            const labels = host.split(".");
            const invalidLabel = labels.some((label) => !label ||
                label.length > 63 ||
                !/^[a-z0-9-]+$/i.test(label) ||
                label.startsWith("-") ||
                label.endsWith("-"));
            if (invalidLabel)
                throw new Error("Invalid hostname");
            const canonical = `https://${host}`;
            if (canonical.length > 100) {
                throw new Error("Domain is too long.");
            }
            return canonical; // ignores path/query/hash/port
        };
        this.canonicalDomainFromAnyInput = (raw) => {
            if (!raw)
                return null;
            const input = raw.trim();
            if (!input)
                return null;
            try {
                return this.canonicalDomain(input);
            }
            catch (_a) {
                try {
                    return this.canonicalDomain(`https://${input.replace(/^\/+/, "")}`);
                }
                catch (_b) {
                    return null;
                }
            }
        };
        this.extractHostnameFromDomainInput = (raw) => {
            if (!raw)
                return null;
            try {
                const parsed = new URL(raw.trim());
                return parsed.hostname.toLowerCase().replace(/\.$/, "");
            }
            catch (_a) {
                return null;
            }
        };
        this.getUniqueColumns = () => {
            const modelAttributes = Organisation_1.default.getAttributes();
            return Object.entries(modelAttributes)
                .filter(([, attribute]) => Boolean(attribute.unique))
                .map(([column]) => column);
        };
        this.getDuplicateFieldsFromUniqueError = (err) => {
            const uniqueColumns = this.getUniqueColumns();
            const uniqueColumnSet = new Set(uniqueColumns);
            const duplicateFields = new Set();
            const errFields = err.fields ?
                Array.isArray(err.fields) ?
                    err.fields :
                    Object.keys(err.fields) : [];
            for (const field of errFields) {
                if (typeof field === "string" && uniqueColumnSet.has(field)) {
                    duplicateFields.add(field);
                }
            }
            for (const item of err.errors) {
                if (item.path && uniqueColumnSet.has(item.path)) {
                    duplicateFields.add(item.path);
                }
            }
            if (duplicateFields.size === 0) {
                const messageBlob = err.errors
                    .map((item) => { var _a, _b; return `${(_a = item.path) !== null && _a !== void 0 ? _a : ""} ${(_b = item.message) !== null && _b !== void 0 ? _b : ""}`.toLowerCase(); })
                    .join(" ");
                for (const column of uniqueColumns) {
                    if (messageBlob.includes(column.toLowerCase())) {
                        duplicateFields.add(column);
                    }
                }
            }
            return [...duplicateFields];
        };
        this.getOrganisationMetaDataCacheKey = (domain) => {
            return `organisation:metadata:${domain}`;
        };
        this.getCachedOrganisationMetaData = (domain) => __awaiter(this, void 0, void 0, function* () {
            try {
                // await ensureRedisConnection();
                const cachedValue = null; //await getCachedData(this.getOrganisationMetaDataCacheKey(domain))
                if (!cachedValue) {
                    return null;
                }
                return JSON.parse(cachedValue);
            }
            catch (error) {
                console.error(`Failed to read organisation metadata cache for ${domain}:`, error);
                return null;
            }
        });
        this.setCachedOrganisationMetaData = (domain, metadata) => __awaiter(this, void 0, void 0, function* () {
            try {
                // await ensureRedisConnection();
                // await setCache(this.getOrganisationMetaDataCacheKey(domain), JSON.stringify(metadata), ORGANISATION_METADATA_CACHE_TTL_SECONDS)
            }
            catch (error) {
                console.error(`Failed to write organisation metadata cache for ${domain}:`, error);
            }
        });
        // private invalidateOrganisationMetaDataCache = async (
        //   domains: Array<string | null | undefined>
        // ): Promise<void> => {
        //   const cacheKeys = [...new Set(
        //     domains
        //       .map((domain) => this.canonicalDomainFromAnyInput(domain))
        //       .filter((domain): domain is string => Boolean(domain))
        //       .map((domain) => this.getOrganisationMetaDataCacheKey(domain))
        //   )];
        //   if (cacheKeys.length === 0) {
        //     return;
        //   }
        //   try {
        //     // await ensureRedisConnection();
        //     // await delCache(cacheKeys)
        //   } catch (error) {
        //
        //   }
        // };
        this.getOrganisationMetaDataFromDb = (domain) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c;
            try {
                const parsedDomain = (0, tldts_1.parse)(domain);
                const registrableDomain = String((_a = parsedDomain === null || parsedDomain === void 0 ? void 0 : parsedDomain.domain) !== null && _a !== void 0 ? _a : "").trim().toLowerCase();
                const parsedHostname = String((_b = parsedDomain === null || parsedDomain === void 0 ? void 0 : parsedDomain.hostname) !== null && _b !== void 0 ? _b : "").trim().toLowerCase();
                const hostname = parsedHostname || this.extractHostnameFromDomainInput(domain);
                const whereCandidates = new Map();
                if (registrableDomain) {
                    whereCandidates.set(`domain:${registrableDomain}`, { domain: registrableDomain });
                }
                if (hostname) {
                    whereCandidates.set(`sub_domain:${hostname}`, { sub_domain: hostname });
                    // Backward compatibility in case some rows have domain saved as full hostname.
                    whereCandidates.set(`domain:${hostname}`, { domain: hostname });
                }
                const whereConditions = Array.from(whereCandidates.values());
                const where = whereConditions.length > 1
                    ? { [sequelize_1.Op.or]: whereConditions }
                    : (_c = whereConditions[0]) !== null && _c !== void 0 ? _c : { domain };
                const organisation = yield Organisation_1.default.findOne({
                    where,
                    attributes: [...ORGANISATION_METADATA_ATTRIBUTES],
                    raw: true,
                });
                if (!organisation) {
                    return null;
                }
                return organisation;
            }
            catch (error) {
                console.error("Error fetching organisation metadata:", error);
                return null;
            }
        });
        this.sendDuplicateFieldError = (res, fields) => {
            if (fields.length === 1) {
                return this === null || this === void 0 ? void 0 : this.sendError(res, `${fields[0]} already exists.`, null, 409);
            }
            if (fields.length > 1) {
                return this === null || this === void 0 ? void 0 : this.sendError(res, `Duplicate value already exists for unique field(s): ${fields.join(", ")}.`, null, 409);
            }
            return this === null || this === void 0 ? void 0 : this.sendError(res, "Duplicate value already exists.", null, 409);
        };
        this.addDomainAndSourceName = this.addDomainAndSourceName.bind(this);
        this.updateDomainAndSourceName = this.updateDomainAndSourceName.bind(this);
        this.updateOrganisation = this.updateOrganisation.bind(this);
        this.listAllOrganisations = this.listAllOrganisations.bind(this);
        this.toggleOrganisationStatus = this.toggleOrganisationStatus.bind(this);
        this.getOrganisation = this.getOrganisation.bind(this);
        this.addEmailPreferences = this.addEmailPreferences.bind(this);
        this.getMetaData = this.getMetaData.bind(this);
        this.addStripeDetails = this.addStripeDetails.bind(this);
        this.addAIDetails = this.addAIDetails.bind(this);
        this.addOmniDetails = this.addOmniDetails.bind(this);
        this.addGoogleDetails = this.addGoogleDetails.bind(this);
        this.addAzureDetails = this.addAzureDetails.bind(this);
        this.addTelnyxDetails = this.addTelnyxDetails.bind(this);
        this.addHubspotDetails = this.addHubspotDetails.bind(this);
        this.addZohoDetails = this.addZohoDetails.bind(this);
        this.addMondayDetails = this.addMondayDetails.bind(this);
        this.addPipedriveDetails = this.addPipedriveDetails.bind(this);
        this.addZenddeskDetails = this.addZenddeskDetails.bind(this);
        this.addSalesforceDetails = this.addSalesforceDetails.bind(this);
    }
    addDomainAndSourceName(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            try {
                const value = req.body;
                const parsedDomain = (0, tldts_1.parse)(value === null || value === void 0 ? void 0 : value.domain);
                const normalizedDomain = String((_a = parsedDomain === null || parsedDomain === void 0 ? void 0 : parsedDomain.domain) !== null && _a !== void 0 ? _a : "").trim();
                if (!(parsedDomain === null || parsedDomain === void 0 ? void 0 : parsedDomain.hostname) || !normalizedDomain) {
                    return this === null || this === void 0 ? void 0 : this.sendError(res, "Invalid domain");
                }
                const existingWebsiteSettings = yield Organisation_1.default.findOne({
                    where: {
                        domain: normalizedDomain,
                    },
                });
                if (existingWebsiteSettings) {
                    yield existingWebsiteSettings.update({
                        source_name: value.source_name,
                        domain: normalizedDomain,
                        sub_domain: parsedDomain.hostname,
                        api_url: value.api_url,
                    });
                    return this.sendSuccess(res, "Domain already exists. Website settings updated successfully.", existingWebsiteSettings);
                }
                const websiteSettings = yield Organisation_1.default.create({
                    source_name: value.source_name,
                    domain: normalizedDomain,
                    sub_domain: parsedDomain.hostname,
                    api_url: value.api_url,
                });
                return this.sendSuccess(res, "Domain and source name added successfully.", websiteSettings);
            }
            catch (err) {
                if (err instanceof sequelize_1.UniqueConstraintError) {
                    return this.sendDuplicateFieldError(res, this.getDuplicateFieldsFromUniqueError(err));
                }
                throw err;
            }
        });
    }
    updateDomainAndSourceName(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const paramsValue = req.params;
            const value = req.body;
            const organisation = yield Organisation_1.default.findOne({
                where: {
                    uuid: paramsValue.uuid
                },
            });
            if (!organisation) {
                return this === null || this === void 0 ? void 0 : this.sendError(res, "Website settings not found.");
            }
            const parsedDomain = (0, tldts_1.parse)(value === null || value === void 0 ? void 0 : value.domain);
            const normalizedDomain = String((_a = parsedDomain === null || parsedDomain === void 0 ? void 0 : parsedDomain.domain) !== null && _a !== void 0 ? _a : "").trim();
            if (!(parsedDomain === null || parsedDomain === void 0 ? void 0 : parsedDomain.hostname) || !normalizedDomain) {
                return this === null || this === void 0 ? void 0 : this.sendError(res, "Invalid domain");
            }
            try {
                yield organisation.update(Object.assign(Object.assign({}, value), { domain: normalizedDomain, sub_domain: parsedDomain.hostname, api_url: value.api_url }));
            }
            catch (err) {
                if (err instanceof sequelize_1.UniqueConstraintError) {
                    return this.sendDuplicateFieldError(res, this.getDuplicateFieldsFromUniqueError(err));
                }
                throw err;
            }
            // await this.invalidateOrganisationMetaDataCache([previousDomain, value.domain]);
            return this.sendSuccess(res, "Domain and source name updated successfully.", organisation);
        });
    }
    updateOrganisation(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const requestWithFiles = req;
            const uploadedFiles = this.getUploadedOrganisationFiles(requestWithFiles.files);
            const uploadedAbsolutePaths = uploadedFiles.map((file) => file.path);
            const cleanupNewUploads = () => __awaiter(this, void 0, void 0, function* () {
                yield this.deleteFilesSafely(uploadedAbsolutePaths);
            });
            const value = req.body;
            const paramsValue = req.params;
            const fileUpdates = this.buildOrganisationFileUpdates(requestWithFiles.files);
            const updatePayload = Object.assign(Object.assign({}, value), fileUpdates);
            if (Object.keys(updatePayload).length === 0) {
                yield cleanupNewUploads();
                return this === null || this === void 0 ? void 0 : this.sendError(res, "At least one updatable field is required.");
            }
            const organisation = yield Organisation_1.default.findOne({
                where: {
                    uuid: paramsValue.uuid
                },
            });
            if (!organisation) {
                yield cleanupNewUploads();
                return this === null || this === void 0 ? void 0 : this.sendError(res, "Website settings not found.");
            }
            const previousFileValues = this.getCurrentOrganisationFileValues(organisation);
            try {
                yield organisation.update(updatePayload);
            }
            catch (err) {
                yield cleanupNewUploads();
                throw err;
            }
            const staleStoredPaths = this.getReplacedOrganisationFiles(previousFileValues, updatePayload);
            try {
                yield this.deleteStoredOrganisationFiles(staleStoredPaths);
            }
            catch (cleanupErr) {
                console.error("Failed to delete stale organisation files:", cleanupErr);
            }
            // await this.invalidateOrganisationMetaDataCache([organisation.domain]);
            return this.sendSuccess(res, "Website settings updated successfully.");
        });
    }
    getOrganisation(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const value = req.params;
            try {
                const organisation = yield Organisation_1.default.findOne({
                    where: {
                        uuid: value.uuid
                    },
                });
                if (!organisation) {
                    return this === null || this === void 0 ? void 0 : this.sendError(res, "Website settings not found.");
                }
                if (organisation.password) {
                    organisation.password = yield CommonHelper_1.default.decrypt(organisation.password);
                }
                if (organisation.sendgrid_api_key) {
                    const decryptedSendgridApiKey = yield CommonHelper_1.default.decrypt(organisation.sendgrid_api_key);
                    organisation.sendgrid_api_key = String(decryptedSendgridApiKey).slice(-8);
                }
                if (organisation.stripe_secret_key) {
                    const decryptedStripeSecretKey = yield CommonHelper_1.default.decrypt(organisation.stripe_secret_key);
                    organisation.stripe_secret_key = String(decryptedStripeSecretKey).slice(-8);
                }
                if (organisation.stripe_webhook_secret) {
                    const decryptedStripeWebhookSecret = yield CommonHelper_1.default.decrypt(organisation.stripe_webhook_secret);
                    organisation.stripe_webhook_secret = String(decryptedStripeWebhookSecret).slice(-8);
                }
                if (organisation.stripe_publish_key) {
                    organisation.stripe_publish_key = String(organisation.stripe_publish_key).slice(-8);
                }
                if (organisation.ai_details) {
                    organisation.setDataValue("ai_details", yield this.getMaskedAiDetails(organisation.ai_details));
                }
                if (organisation.azure_details) {
                    organisation.setDataValue("azure_details", yield this.getMaskedAzureDetails(organisation.azure_details));
                }
                if (organisation.telnyx_details) {
                    organisation.setDataValue("telnyx_details", yield this.getMaskedTelnyxDetails(organisation.telnyx_details));
                }
                if (organisation.hubspot_details) {
                    organisation.setDataValue("hubspot_details", yield this.getMaskedHubspotDetails(organisation.hubspot_details));
                }
                if (organisation.zoho_details) {
                    organisation.setDataValue("zoho_details", yield this.getMaskedZohoDetails(organisation.zoho_details));
                }
                if (organisation.monday_details) {
                    organisation.setDataValue("monday_details", yield this.getMaskedMondayDetails(organisation.monday_details));
                }
                if (organisation.pipedrive_details) {
                    organisation.setDataValue("pipedrive_details", yield this.getMaskedPipedriveDetails(organisation.pipedrive_details));
                }
                if (organisation.zenddesk_details) {
                    organisation.setDataValue("zenddesk_details", yield this.getMaskedZenddeskDetails(organisation.zenddesk_details));
                }
                if (organisation.salesforce_details) {
                    organisation.setDataValue("salesforce_details", yield this.getMaskedSalesforceDetails(organisation.salesforce_details));
                }
                if (organisation.omni_details) {
                    organisation.setDataValue("omni_details", yield this.getMaskedOmniDetails(organisation.omni_details));
                }
                return this.sendSuccess(res, "Website settings fetched successfully.", organisation);
            }
            catch (error) {
                console.error("Error fetching website settings:", error);
                return this === null || this === void 0 ? void 0 : this.sendError(res, "Something went wrong while fetching website settings.");
            }
        });
    }
    listAllOrganisations(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const value = req.body;
                const where = {};
                if (Array.isArray(value.filters) && value.filters.length > 0) {
                    where[sequelize_1.Op.and] = [];
                    for (const { key, value: rawFilterValue } of value.filters) {
                        if (!allowedOrganisationFilterFields.has(key)) {
                            return this === null || this === void 0 ? void 0 : this.sendError(res, `Invalid filter key: ${key}`);
                        }
                        let filterValue = rawFilterValue;
                        if (filterValue &&
                            typeof filterValue === "object" &&
                            !Array.isArray(filterValue) &&
                            Object.prototype.hasOwnProperty.call(filterValue, "value")) {
                            filterValue = filterValue.value;
                        }
                        if (Array.isArray(filterValue)) {
                            where[sequelize_1.Op.and].push({
                                [key]: {
                                    [sequelize_1.Op.in]: filterValue
                                }
                            });
                        }
                        else if (filterValue === null) {
                            where[sequelize_1.Op.and].push({
                                [key]: null
                            });
                        }
                        else if (typeof filterValue === "string") {
                            where[sequelize_1.Op.and].push({
                                [key]: {
                                    [sequelize_1.Op.like]: `%${filterValue.trim()}%`
                                }
                            });
                        }
                        else {
                            where[sequelize_1.Op.and].push({
                                [key]: filterValue
                            });
                        }
                    }
                }
                const page = Number(value.page) || 1;
                const limit = Number(value.limit) || 10;
                const offset = (page - 1) * limit;
                const organisations = yield Organisation_1.default.findAndCountAll({
                    where,
                    order: [
                        ["id", "DESC"]
                    ],
                    limit,
                    offset,
                });
                const total = organisations.count;
                const totalPages = Math.ceil(total / limit);
                yield Promise.all(organisations.rows.map((element) => __awaiter(this, void 0, void 0, function* () {
                    if (element.password) {
                        element.password = yield CommonHelper_1.default.decrypt(element.password);
                    }
                    if (element.sendgrid_api_key) {
                        const decryptedSendgridApiKey = yield CommonHelper_1.default.decrypt(element.sendgrid_api_key);
                        element.sendgrid_api_key = String(decryptedSendgridApiKey).slice(-8);
                    }
                    if (element.stripe_secret_key) {
                        const decryptedStripeSecretKey = yield CommonHelper_1.default.decrypt(element.stripe_secret_key);
                        element.stripe_secret_key = String(decryptedStripeSecretKey).slice(-8);
                    }
                    if (element.stripe_webhook_secret) {
                        const decryptedStripeWebhookSecret = yield CommonHelper_1.default.decrypt(element.stripe_webhook_secret);
                        element.stripe_webhook_secret = String(decryptedStripeWebhookSecret).slice(-8);
                    }
                    if (element.stripe_publish_key) {
                        element.stripe_publish_key = String(element.stripe_publish_key).slice(-8);
                    }
                    if (element.ai_details) {
                        element.setDataValue("ai_details", yield this.getMaskedAiDetails(element.ai_details));
                    }
                    if (element.azure_details) {
                        element.setDataValue("azure_details", yield this.getMaskedAzureDetails(element.azure_details));
                    }
                    if (element.telnyx_details) {
                        element.setDataValue("telnyx_details", yield this.getMaskedTelnyxDetails(element.telnyx_details));
                    }
                    if (element.hubspot_details) {
                        element.setDataValue("hubspot_details", yield this.getMaskedHubspotDetails(element.hubspot_details));
                    }
                    if (element.zoho_details) {
                        element.setDataValue("zoho_details", yield this.getMaskedZohoDetails(element.zoho_details));
                    }
                    if (element.monday_details) {
                        element.setDataValue("monday_details", yield this.getMaskedMondayDetails(element.monday_details));
                    }
                    if (element.pipedrive_details) {
                        element.setDataValue("pipedrive_details", yield this.getMaskedPipedriveDetails(element.pipedrive_details));
                    }
                    if (element.zenddesk_details) {
                        element.setDataValue("zenddesk_details", yield this.getMaskedZenddeskDetails(element.zenddesk_details));
                    }
                    if (element.salesforce_details) {
                        element.setDataValue("salesforce_details", yield this.getMaskedSalesforceDetails(element.salesforce_details));
                    }
                    if (element.omni_details) {
                        element.setDataValue("omni_details", yield this.getMaskedOmniDetails(element.omni_details));
                    }
                })));
                return this.sendSuccess(res, "success", {
                    page,
                    limit,
                    total,
                    totalPages,
                    rows: organisations.rows,
                });
            }
            catch (error) {
                console.error("Error listing organisations:", error);
                return this === null || this === void 0 ? void 0 : this.sendError(res, `Something went wrong while fetching organisations: ${error === null || error === void 0 ? void 0 : error.message}`);
            }
        });
    }
    toggleOrganisationStatus(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const value = req.body;
            try {
                const organisation = yield Organisation_1.default.findOne({
                    where: {
                        uuid: value.uuid
                    },
                });
                if (!organisation) {
                    return this === null || this === void 0 ? void 0 : this.sendError(res, "Website settings not found.");
                }
                yield organisation.update({
                    status: value.status
                });
                // await this.invalidateOrganisationMetaDataCache([organisation.domain]);
                return this.sendSuccess(res, "success", {
                    uuid: value.uuid,
                    status: value.status,
                    status_label: value.status === 1 ? "active" : "inactive",
                });
            }
            catch (error) {
                console.error("Error toggling organisation status:", error);
                return this === null || this === void 0 ? void 0 : this.sendError(res, "Something went wrong while updating organisation status.");
            }
        });
    }
    addEmailPreferences(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            try {
                const requestWithFiles = req;
                const uploadedFiles = this.getUploadedOrganisationFiles(requestWithFiles.files);
                const uploadedAbsolutePaths = uploadedFiles.map((file) => file.path);
                const cleanupNewUploads = () => __awaiter(this, void 0, void 0, function* () {
                    yield this.deleteFilesSafely(uploadedAbsolutePaths);
                });
                const value = req.body;
                const paramsValue = req.params;
                const fileUpdates = this.buildOrganisationFileUpdates(requestWithFiles.files);
                const updatePayload = Object.assign(Object.assign({}, value), fileUpdates);
                if ((_a = value === null || value === void 0 ? void 0 : value.sendgrid_api_key) === null || _a === void 0 ? void 0 : _a.trim()) {
                    updatePayload.sendgrid_api_key = yield CommonHelper_1.default.encrypt(value.sendgrid_api_key.trim());
                }
                else {
                    delete updatePayload.sendgrid_api_key;
                }
                if ((_b = value === null || value === void 0 ? void 0 : value.password) === null || _b === void 0 ? void 0 : _b.trim()) {
                    updatePayload.password = yield CommonHelper_1.default.encrypt(value.password.trim());
                }
                else {
                    delete updatePayload.password;
                }
                if (Object.keys(updatePayload).length === 0) {
                    yield cleanupNewUploads();
                    return this === null || this === void 0 ? void 0 : this.sendError(res, "At least one updatable field is required.");
                }
                const organisation = yield Organisation_1.default.findOne({
                    where: {
                        uuid: paramsValue.uuid
                    },
                });
                if (!organisation) {
                    yield cleanupNewUploads();
                    return this === null || this === void 0 ? void 0 : this.sendError(res, "Website settings not found.");
                }
                const previousFileValues = this.getCurrentOrganisationFileValues(organisation);
                try {
                    yield organisation.update(updatePayload);
                }
                catch (err) {
                    yield cleanupNewUploads();
                    throw err;
                }
                const staleStoredPaths = this.getReplacedOrganisationFiles(previousFileValues, updatePayload);
                try {
                    yield this.deleteStoredOrganisationFiles(staleStoredPaths);
                }
                catch (cleanupErr) {
                    console.error("Failed to delete stale organisation files:", cleanupErr);
                }
                return this.sendSuccess(res, "Email preferences added successfully.");
            }
            catch (error) {
                console.error("Error adding email preferences:", error);
                return this === null || this === void 0 ? void 0 : this.sendError(res, "Something went wrong while adding email preferences.");
            }
        });
    }
    addStripeDetails(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const { uuid, stripe_account_name, stripe_publish_key, stripe_secret_key, stripe_webhook_secret, } = req.body;
                const organisation = yield Organisation_1.default.findOne({
                    where: {
                        uuid
                    }
                });
                if (!organisation) {
                    return this === null || this === void 0 ? void 0 : this.sendError(res, "Website settings not found.");
                }
                const encryptedStripeSecretKey = (stripe_secret_key === null || stripe_secret_key === void 0 ? void 0 : stripe_secret_key.trim()) ? yield CommonHelper_1.default.encrypt(stripe_secret_key.trim()) : stripe_secret_key;
                const encryptedStripeWebhookSecret = (stripe_webhook_secret === null || stripe_webhook_secret === void 0 ? void 0 : stripe_webhook_secret.trim()) ? yield CommonHelper_1.default.encrypt(stripe_webhook_secret.trim()) : stripe_webhook_secret;
                yield organisation.update({
                    stripe_account_name: (stripe_account_name === null || stripe_account_name === void 0 ? void 0 : stripe_account_name.trim()) || null,
                    stripe_publish_key,
                    stripe_secret_key: encryptedStripeSecretKey,
                    stripe_webhook_secret: encryptedStripeWebhookSecret
                });
                return this.sendSuccess(res, "Stripe details added successfully.");
            }
            catch (error) {
                console.error("Error adding stripe details:", error);
                return this === null || this === void 0 ? void 0 : this.sendError(res, `Something went wrong while adding stripe details. ${error === null || error === void 0 ? void 0 : error.message}`);
            }
        });
    }
    addAIDetails(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const { uuid, ai_details } = req.body;
                const organisation = yield Organisation_1.default.findOne({ where: { uuid } });
                if (!organisation) {
                    return this === null || this === void 0 ? void 0 : this.sendError(res, "Website settings not found.");
                }
                const aiDetails = yield this.buildAiDetailsPayload(ai_details, organisation.ai_details);
                yield organisation.update({
                    ai_details: aiDetails,
                });
                organisation.setDataValue("ai_details", yield this.getMaskedAiDetails(aiDetails));
                return this.sendSuccess(res, "AI details added successfully.");
            }
            catch (error) {
                console.error("Error adding AI details:", error);
                return this === null || this === void 0 ? void 0 : this.sendError(res, `Something went wrong while adding AI details. ${error === null || error === void 0 ? void 0 : error.message}`);
            }
        });
    }
    addOmniDetails(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const { uuid, omni_details } = req.body;
                const organisation = yield Organisation_1.default.findOne({ where: { uuid } });
                if (!organisation) {
                    return this === null || this === void 0 ? void 0 : this.sendError(res, "Website settings not found.");
                }
                const omniDetails = yield this.buildOmniDetailsPayload(omni_details);
                yield organisation.update({
                    omni_details: omniDetails,
                });
                organisation.setDataValue("omni_details", yield this.getMaskedOmniDetails(omniDetails));
                return this.sendSuccess(res, "Omni details added successfully.");
            }
            catch (error) {
                console.error("Error adding omni details:", error);
                return this === null || this === void 0 ? void 0 : this.sendError(res, `Something went wrong while adding omni details. ${error === null || error === void 0 ? void 0 : error.message}`);
            }
        });
    }
    addGoogleDetails(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const { uuid, google_details } = req.body;
                const organisation = yield Organisation_1.default.findOne({ where: { uuid } });
                if (!organisation) {
                    return this === null || this === void 0 ? void 0 : this.sendError(res, "Website settings not found.");
                }
                yield organisation.update({
                    google_details,
                });
                return this.sendSuccess(res, "Google details added successfully.");
            }
            catch (error) {
                console.error("Error adding Google details:", error);
                return this === null || this === void 0 ? void 0 : this.sendError(res, `Something went wrong while adding Google details. ${error === null || error === void 0 ? void 0 : error.message}`);
            }
        });
    }
    addAzureDetails(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const { uuid, azure_details } = req.body;
                const organisation = yield Organisation_1.default.findOne({ where: { uuid } });
                if (!organisation) {
                    return this === null || this === void 0 ? void 0 : this.sendError(res, "Website settings not found.");
                }
                const azureDetails = yield this.buildAzureDetailsPayload(azure_details);
                yield organisation.update({
                    azure_details: azureDetails,
                });
                return this.sendSuccess(res, "Azure details added successfully.");
            }
            catch (error) {
                console.error("Error adding Azure details:", error);
                return this === null || this === void 0 ? void 0 : this.sendError(res, `Something went wrong while adding Azure details. ${error === null || error === void 0 ? void 0 : error.message}`);
            }
        });
    }
    addTelnyxDetails(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const { uuid, telnyx_details } = req.body;
                const organisation = yield Organisation_1.default.findOne({ where: { uuid } });
                if (!organisation) {
                    return this === null || this === void 0 ? void 0 : this.sendError(res, "Website settings not found.");
                }
                const telnyxDetails = yield this.buildTelnyxDetailsPayload(telnyx_details);
                yield organisation.update({
                    telnyx_details: telnyxDetails,
                });
                return this.sendSuccess(res, "Telnyx details added successfully.");
            }
            catch (error) {
                console.error("Error adding Telnyx details:", error);
                return this === null || this === void 0 ? void 0 : this.sendError(res, `Something went wrong while adding Telnyx details. ${error === null || error === void 0 ? void 0 : error.message}`);
            }
        });
    }
    addHubspotDetails(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const { uuid, hubspot_details } = req.body;
                const organisation = yield Organisation_1.default.findOne({ where: { uuid } });
                if (!organisation) {
                    return this === null || this === void 0 ? void 0 : this.sendError(res, "Website settings not found.");
                }
                const hubspotDetails = yield this.buildHubspotDetailsPayload(hubspot_details);
                yield organisation.update({
                    hubspot_details: hubspotDetails,
                });
                return this.sendSuccess(res, "HubSpot details added successfully.");
            }
            catch (error) {
                console.error("Error adding HubSpot details:", error);
                return this === null || this === void 0 ? void 0 : this.sendError(res, `Something went wrong while adding HubSpot details. ${error === null || error === void 0 ? void 0 : error.message}`);
            }
        });
    }
    addZohoDetails(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const { uuid, zoho_details } = req.body;
                const organisation = yield Organisation_1.default.findOne({ where: { uuid } });
                if (!organisation) {
                    return this === null || this === void 0 ? void 0 : this.sendError(res, "Website settings not found.");
                }
                const zohoDetails = yield this.buildZohoDetailsPayload(zoho_details);
                yield organisation.update({
                    zoho_details: zohoDetails,
                });
                return this.sendSuccess(res, "Zoho details added successfully.");
            }
            catch (error) {
                console.error("Error adding Zoho details:", error);
                return this === null || this === void 0 ? void 0 : this.sendError(res, `Something went wrong while adding Zoho details. ${error === null || error === void 0 ? void 0 : error.message}`);
            }
        });
    }
    addMondayDetails(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const { uuid, monday_details } = req.body;
                const organisation = yield Organisation_1.default.findOne({ where: { uuid } });
                if (!organisation) {
                    return this === null || this === void 0 ? void 0 : this.sendError(res, "Website settings not found.");
                }
                const mondayDetails = yield this.buildMondayDetailsPayload(monday_details);
                yield organisation.update({
                    monday_details: mondayDetails,
                });
                return this.sendSuccess(res, "Monday details added successfully.");
            }
            catch (error) {
                console.error("Error adding Monday details:", error);
                return this === null || this === void 0 ? void 0 : this.sendError(res, `Something went wrong while adding Monday details. ${error === null || error === void 0 ? void 0 : error.message}`);
            }
        });
    }
    addPipedriveDetails(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const { uuid, pipedrive_details } = req.body;
                const organisation = yield Organisation_1.default.findOne({ where: { uuid } });
                if (!organisation) {
                    return this === null || this === void 0 ? void 0 : this.sendError(res, "Website settings not found.");
                }
                const pipedriveDetails = yield this.buildPipedriveDetailsPayload(pipedrive_details);
                yield organisation.update({
                    pipedrive_details: pipedriveDetails,
                });
                return this.sendSuccess(res, "Pipedrive details added successfully.");
            }
            catch (error) {
                console.error("Error adding Pipedrive details:", error);
                return this === null || this === void 0 ? void 0 : this.sendError(res, `Something went wrong while adding Pipedrive details. ${error === null || error === void 0 ? void 0 : error.message}`);
            }
        });
    }
    addZenddeskDetails(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const { uuid, zenddesk_details } = req.body;
                const organisation = yield Organisation_1.default.findOne({ where: { uuid } });
                if (!organisation) {
                    return this === null || this === void 0 ? void 0 : this.sendError(res, "Website settings not found.");
                }
                const zenddeskDetails = yield this.buildZenddeskDetailsPayload(zenddesk_details);
                yield organisation.update({
                    zenddesk_details: zenddeskDetails,
                });
                return this.sendSuccess(res, "Zenddesk details added successfully.");
            }
            catch (error) {
                console.error("Error adding Zenddesk details:", error);
                return this === null || this === void 0 ? void 0 : this.sendError(res, `Something went wrong while adding Zenddesk details. ${error === null || error === void 0 ? void 0 : error.message}`);
            }
        });
    }
    addSalesforceDetails(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const { uuid, salesforce_details } = req.body;
                const organisation = yield Organisation_1.default.findOne({ where: { uuid } });
                if (!organisation) {
                    return this === null || this === void 0 ? void 0 : this.sendError(res, "Website settings not found.");
                }
                const salesforceDetails = yield this.buildSalesforceDetailsPayload(salesforce_details);
                yield organisation.update({
                    salesforce_details: salesforceDetails,
                });
                return this.sendSuccess(res, "Salesforce details added successfully.");
            }
            catch (error) {
                console.error("Error adding Salesforce details:", error);
                return this === null || this === void 0 ? void 0 : this.sendError(res, `Something went wrong while adding Salesforce details. ${error === null || error === void 0 ? void 0 : error.message}`);
            }
        });
    }
    encryptOrKeepSecret(incomingValue, existingValue) {
        return __awaiter(this, void 0, void 0, function* () {
            const incoming = this.trimValue(incomingValue);
            if (incoming) {
                return CommonHelper_1.default.encrypt(incoming);
            }
            return this.trimValue(existingValue);
        });
    }
    buildAiDetailsPayload(aiDetails_1) {
        return __awaiter(this, arguments, void 0, function* (aiDetails, existingAiDetails = null) {
            return {
                llm_provider: this.trimValue(aiDetails.llm_provider),
                chat_model: this.trimValue(aiDetails.chat_model),
                embedding_model: this.trimValue(aiDetails.embedding_model),
                stt_provider: this.trimValue(aiDetails.stt_provider),
                stt_model: this.trimValue(aiDetails.stt_model),
                tts_provider: this.trimValue(aiDetails.tts_provider),
                tts_model: this.trimValue(aiDetails.tts_model),
                llm_azure_endpoint: this.trimValue(aiDetails.llm_azure_endpoint),
                llm_azure_api_version: this.trimValue(aiDetails.llm_azure_api_version),
                llm_azure_key: yield this.encryptOrKeepSecret(aiDetails.llm_azure_key, existingAiDetails === null || existingAiDetails === void 0 ? void 0 : existingAiDetails.llm_azure_key),
                llm_gemini_key: yield this.encryptOrKeepSecret(aiDetails.llm_gemini_key, existingAiDetails === null || existingAiDetails === void 0 ? void 0 : existingAiDetails.llm_gemini_key),
                stt_azure_region: this.trimValue(aiDetails.stt_azure_region),
                stt_azure_key: yield this.encryptOrKeepSecret(aiDetails.stt_azure_key, existingAiDetails === null || existingAiDetails === void 0 ? void 0 : existingAiDetails.stt_azure_key),
                stt_google_credentials: yield this.encryptOrKeepSecret(aiDetails.stt_google_credentials, existingAiDetails === null || existingAiDetails === void 0 ? void 0 : existingAiDetails.stt_google_credentials),
                stt_deepgram_key: yield this.encryptOrKeepSecret(aiDetails.stt_deepgram_key, existingAiDetails === null || existingAiDetails === void 0 ? void 0 : existingAiDetails.stt_deepgram_key),
                tts_azure_region: this.trimValue(aiDetails.tts_azure_region),
                tts_azure_key: yield this.encryptOrKeepSecret(aiDetails.tts_azure_key, existingAiDetails === null || existingAiDetails === void 0 ? void 0 : existingAiDetails.tts_azure_key),
                tts_google_credentials: yield this.encryptOrKeepSecret(aiDetails.tts_google_credentials, existingAiDetails === null || existingAiDetails === void 0 ? void 0 : existingAiDetails.tts_google_credentials),
            };
        });
    }
    ;
    getMaskedAiDetails(aiDetails) {
        return __awaiter(this, void 0, void 0, function* () {
            if (!aiDetails) {
                return null;
            }
            const llmAzureKey = this.trimValue(aiDetails.llm_azure_key);
            const llmGeminiKey = this.trimValue(aiDetails.llm_gemini_key);
            const sttAzureKey = this.trimValue(aiDetails.stt_azure_key);
            const sttGoogleCredentials = this.trimValue(aiDetails.stt_google_credentials);
            const sttDeepgramKey = this.trimValue(aiDetails.stt_deepgram_key);
            const ttsAzureKey = this.trimValue(aiDetails.tts_azure_key);
            const ttsGoogleCredentials = this.trimValue(aiDetails.tts_google_credentials);
            return Object.assign(Object.assign({}, aiDetails), { llm_azure_key: llmAzureKey ? yield this.getMaskedEncryptedValue(llmAzureKey) : "", llm_gemini_key: llmGeminiKey ? yield this.getMaskedEncryptedValue(llmGeminiKey) : "", stt_azure_key: sttAzureKey ? yield this.getMaskedEncryptedValue(sttAzureKey) : "", stt_google_credentials: sttGoogleCredentials ? yield this.getMaskedEncryptedValue(sttGoogleCredentials) : "", stt_deepgram_key: sttDeepgramKey ? yield this.getMaskedEncryptedValue(sttDeepgramKey) : "", tts_azure_key: ttsAzureKey ? yield this.getMaskedEncryptedValue(ttsAzureKey) : "", tts_google_credentials: ttsGoogleCredentials ? yield this.getMaskedEncryptedValue(ttsGoogleCredentials) : "" });
        });
    }
    ;
    getMaskedEncryptedValue(encryptedValue) {
        return __awaiter(this, void 0, void 0, function* () {
            try {
                const decryptedValue = yield CommonHelper_1.default.decrypt(encryptedValue);
                return String(decryptedValue).slice(-8);
            }
            catch (_a) {
                return encryptedValue.slice(-8);
            }
        });
    }
    ;
    trimValue(value) {
        return String(value !== null && value !== void 0 ? value : "").trim();
    }
    ;
    buildOmniDetailsPayload(omniDetails) {
        return __awaiter(this, void 0, void 0, function* () {
            const metaAppSecret = this.trimValue(omniDetails.meta_app_secret);
            const webhookVerifyToken = this.trimValue(omniDetails.webhook_verify_token);
            const systemToken = this.trimValue(omniDetails.system_token);
            return {
                meta_app_id: this.trimValue(omniDetails.meta_app_id),
                meta_app_secret: metaAppSecret ? yield CommonHelper_1.default.encrypt(metaAppSecret) : "",
                meta_graph_url: this.trimValue(omniDetails.meta_graph_url),
                webhook_verify_token: webhookVerifyToken ? yield CommonHelper_1.default.encrypt(webhookVerifyToken) : "",
                system_token: systemToken ? yield CommonHelper_1.default.encrypt(systemToken) : "",
                meta_oauth_version: this.trimValue(omniDetails.meta_oauth_version),
                meta_business_id: this.trimValue(omniDetails.meta_business_id),
                meta_config_id_whatsapp: this.trimValue(omniDetails.meta_config_id_whatsapp),
                meta_config_id_instagram: this.trimValue(omniDetails.meta_config_id_instagram),
                meta_config_id_messenger: this.trimValue(omniDetails.meta_config_id_messenger),
            };
        });
    }
    ;
    getMaskedOmniDetails(omniDetails) {
        return __awaiter(this, void 0, void 0, function* () {
            if (!omniDetails) {
                return null;
            }
            const metaAppSecret = this.trimValue(omniDetails.meta_app_secret);
            const webhookVerifyToken = this.trimValue(omniDetails.webhook_verify_token);
            const systemToken = this.trimValue(omniDetails.system_token);
            return {
                meta_app_id: this.trimValue(omniDetails.meta_app_id),
                meta_app_secret: metaAppSecret ? yield this.getMaskedEncryptedValue(metaAppSecret) : "",
                meta_graph_url: this.trimValue(omniDetails.meta_graph_url),
                webhook_verify_token: webhookVerifyToken ? yield this.getMaskedEncryptedValue(webhookVerifyToken) : "",
                system_token: systemToken ? yield this.getMaskedEncryptedValue(systemToken) : "",
                meta_oauth_version: this.trimValue(omniDetails.meta_oauth_version),
                meta_business_id: this.trimValue(omniDetails.meta_business_id),
                meta_config_id_whatsapp: this.trimValue(omniDetails.meta_config_id_whatsapp),
                meta_config_id_instagram: this.trimValue(omniDetails.meta_config_id_instagram),
                meta_config_id_messenger: this.trimValue(omniDetails.meta_config_id_messenger),
            };
        });
    }
    ;
    buildAzureDetailsPayload(azureDetails) {
        return __awaiter(this, void 0, void 0, function* () {
            const clientSecret = this.trimValue(azureDetails.clientSecret);
            return {
                clientId: this.trimValue(azureDetails.clientId),
                authority: this.trimValue(azureDetails.authority),
                clientSecret: clientSecret ? yield CommonHelper_1.default.encrypt(clientSecret) : "",
            };
        });
    }
    ;
    getMaskedAzureDetails(azureDetails) {
        return __awaiter(this, void 0, void 0, function* () {
            if (!azureDetails) {
                return null;
            }
            const encryptedClientSecret = this.trimValue(azureDetails.clientSecret);
            return {
                clientId: this.trimValue(azureDetails.clientId),
                authority: this.trimValue(azureDetails.authority),
                clientSecret: encryptedClientSecret ? yield this.getMaskedEncryptedValue(encryptedClientSecret) : "",
            };
        });
    }
    ;
    buildTelnyxDetailsPayload(telnyxDetails) {
        return __awaiter(this, void 0, void 0, function* () {
            const telnyxApiKey = this.trimValue(telnyxDetails.telnyx_api_key);
            return {
                telnyx_api_key: telnyxApiKey ? yield CommonHelper_1.default.encrypt(telnyxApiKey) : "",
                telnyx_fax_connection_id: this.trimValue(telnyxDetails.telnyx_fax_connection_id),
            };
        });
    }
    ;
    getMaskedTelnyxDetails(telnyxDetails) {
        return __awaiter(this, void 0, void 0, function* () {
            if (!telnyxDetails) {
                return null;
            }
            const encryptedTelnyxApiKey = this.trimValue(telnyxDetails.telnyx_api_key);
            return {
                telnyx_api_key: encryptedTelnyxApiKey ? yield this.getMaskedEncryptedValue(encryptedTelnyxApiKey) : "",
                telnyx_fax_connection_id: this.trimValue(telnyxDetails.telnyx_fax_connection_id),
            };
        });
    }
    ;
    buildHubspotDetailsPayload(hubspotDetails) {
        return __awaiter(this, void 0, void 0, function* () {
            const clientSecret = this.trimValue(hubspotDetails.client_secret);
            const developerApiKey = this.trimValue(hubspotDetails.developer_api_key);
            return {
                app_id: this.trimValue(hubspotDetails.app_id),
                client_id: this.trimValue(hubspotDetails.client_id),
                client_secret: clientSecret ? yield CommonHelper_1.default.encrypt(clientSecret) : "",
                developer_api_key: developerApiKey ? yield CommonHelper_1.default.encrypt(developerApiKey) : "",
            };
        });
    }
    ;
    getMaskedHubspotDetails(hubspotDetails) {
        return __awaiter(this, void 0, void 0, function* () {
            if (!hubspotDetails) {
                return null;
            }
            const encryptedClientSecret = this.trimValue(hubspotDetails.client_secret);
            const encryptedDeveloperApiKey = this.trimValue(hubspotDetails.developer_api_key);
            return {
                app_id: this.trimValue(hubspotDetails.app_id),
                client_id: this.trimValue(hubspotDetails.client_id),
                client_secret: encryptedClientSecret ? yield this.getMaskedEncryptedValue(encryptedClientSecret) : "",
                developer_api_key: encryptedDeveloperApiKey ? yield this.getMaskedEncryptedValue(encryptedDeveloperApiKey) : "",
            };
        });
    }
    ;
    buildZohoDetailsPayload(zohoDetails) {
        return __awaiter(this, void 0, void 0, function* () {
            const clientSecret = this.trimValue(zohoDetails.client_secret);
            return {
                client_id: this.trimValue(zohoDetails.client_id),
                client_secret: clientSecret ? yield CommonHelper_1.default.encrypt(clientSecret) : "",
            };
        });
    }
    ;
    buildMondayDetailsPayload(mondayDetails) {
        return __awaiter(this, void 0, void 0, function* () {
            const clientSecret = this.trimValue(mondayDetails.client_secret);
            const signingSecret = this.trimValue(mondayDetails.signing_secret);
            return {
                client_id: this.trimValue(mondayDetails.client_id),
                client_secret: clientSecret ? yield CommonHelper_1.default.encrypt(clientSecret) : "",
                signing_secret: signingSecret ? yield CommonHelper_1.default.encrypt(signingSecret) : "",
                app_id: this.trimValue(mondayDetails.app_id),
                app_slug: this.trimValue(mondayDetails.app_slug),
            };
        });
    }
    ;
    buildPipedriveDetailsPayload(pipedriveDetails) {
        return __awaiter(this, void 0, void 0, function* () {
            const clientSecret = this.trimValue(pipedriveDetails.client_secret);
            return {
                client_id: this.trimValue(pipedriveDetails.client_id),
                client_secret: clientSecret ? yield CommonHelper_1.default.encrypt(clientSecret) : "",
            };
        });
    }
    ;
    buildZenddeskDetailsPayload(zenddeskDetails) {
        return __awaiter(this, void 0, void 0, function* () {
            const clientSecret = this.trimValue(zenddeskDetails.client_secret);
            return {
                domain: this.trimValue(zenddeskDetails.domain).replace(/\/+$/, ""),
                client_id: this.trimValue(zenddeskDetails.client_id),
                client_secret: clientSecret ? yield CommonHelper_1.default.encrypt(clientSecret) : "",
            };
        });
    }
    ;
    buildSalesforceDetailsPayload(salesforceDetails) {
        return __awaiter(this, void 0, void 0, function* () {
            const clientSecret = this.trimValue(salesforceDetails.client_secret);
            return {
                client_id: this.trimValue(salesforceDetails.client_id),
                client_secret: clientSecret ? yield CommonHelper_1.default.encrypt(clientSecret) : "",
            };
        });
    }
    ;
    getMaskedZohoDetails(zohoDetails) {
        return __awaiter(this, void 0, void 0, function* () {
            if (!zohoDetails) {
                return null;
            }
            const encryptedClientSecret = this.trimValue(zohoDetails.client_secret);
            return {
                client_id: this.trimValue(zohoDetails.client_id),
                client_secret: encryptedClientSecret ? yield this.getMaskedEncryptedValue(encryptedClientSecret) : "",
            };
        });
    }
    ;
    getMaskedMondayDetails(mondayDetails) {
        return __awaiter(this, void 0, void 0, function* () {
            if (!mondayDetails) {
                return null;
            }
            const encryptedClientSecret = this.trimValue(mondayDetails.client_secret);
            const encryptedSigningSecret = this.trimValue(mondayDetails.signing_secret);
            return {
                client_id: this.trimValue(mondayDetails.client_id),
                client_secret: encryptedClientSecret ? yield this.getMaskedEncryptedValue(encryptedClientSecret) : "",
                signing_secret: encryptedSigningSecret ? yield this.getMaskedEncryptedValue(encryptedSigningSecret) : "",
                app_id: this.trimValue(mondayDetails.app_id),
                app_slug: this.trimValue(mondayDetails.app_slug),
            };
        });
    }
    ;
    getMaskedPipedriveDetails(pipedriveDetails) {
        return __awaiter(this, void 0, void 0, function* () {
            if (!pipedriveDetails) {
                return null;
            }
            const encryptedClientSecret = this.trimValue(pipedriveDetails.client_secret);
            return {
                client_id: this.trimValue(pipedriveDetails.client_id),
                client_secret: encryptedClientSecret ? yield this.getMaskedEncryptedValue(encryptedClientSecret) : "",
            };
        });
    }
    ;
    getMaskedZenddeskDetails(zenddeskDetails) {
        return __awaiter(this, void 0, void 0, function* () {
            if (!zenddeskDetails) {
                return null;
            }
            const encryptedClientSecret = this.trimValue(zenddeskDetails.client_secret);
            return {
                domain: this.trimValue(zenddeskDetails.domain).replace(/\/+$/, ""),
                client_id: this.trimValue(zenddeskDetails.client_id),
                client_secret: encryptedClientSecret ? yield this.getMaskedEncryptedValue(encryptedClientSecret) : "",
            };
        });
    }
    ;
    getMaskedSalesforceDetails(salesforceDetails) {
        return __awaiter(this, void 0, void 0, function* () {
            if (!salesforceDetails) {
                return null;
            }
            const encryptedClientSecret = this.trimValue(salesforceDetails.client_secret);
            return {
                client_id: this.trimValue(salesforceDetails.client_id),
                client_secret: encryptedClientSecret ? yield this.getMaskedEncryptedValue(encryptedClientSecret) : "",
            };
        });
    }
    ;
    getMetaData(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const value = req.body;
            try {
                // const cachedOrganisation = await this.getCachedOrganisationMetaData(value.domain);
                // if (cachedOrganisation) {
                //   return this.sendSuccess(
                //     res,
                //     "Website settings fetched successfully.",
                //     cachedOrganisation
                //   );
                // }
                const organisation = yield this.getOrganisationMetaDataFromDb(value === null || value === void 0 ? void 0 : value.domain);
                if (!organisation) {
                    return this === null || this === void 0 ? void 0 : this.sendError(res, "Website settings not found.");
                }
                // await this.setCachedOrganisationMetaData(value.domain, organisation);
                return this.sendSuccess(res, "Website settings fetched successfully.", organisation);
            }
            catch (error) {
                console.error("Error fetching organisation metadata:", error);
                return this === null || this === void 0 ? void 0 : this.sendError(res, `Something went wrong while fetching website settings: ${error === null || error === void 0 ? void 0 : error.message}`);
            }
        });
    }
}
exports.default = OrganisationController;
