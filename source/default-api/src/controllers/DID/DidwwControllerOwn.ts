import { Request, Response } from "express";
import BaseController from "../BaseController";
import axios, { AxiosResponse } from "axios";
import API_RESPONSE from "../../responses/globalResponse";
import { findDID, findDidNumber, HTTP_AGENT, placeDidOrder, addTrunk, releaseDidNumber, WW_HEADER2, WW_HEADER, callDidwwGetRequest } from "../../helpers/didHelper";
import { claimFromInventory, returnToInventory } from "@/helpers/didInventory";
import { IBillingDetails, ICity, IDid_WW, IDidPrefix, IDidReservation, IDidReservationQuantity, IOwned } from "@/interfaces/IDID";
import Company from "@/models/Company";
import Country from "@/models/Country";
import { IAuth, IRequest } from "@/interfaces/IRequest";
import Stripe from "stripe";
import DIDNumber from "@/models/DIDNumber";
import { error, info } from "console";
import USER from "@/responses/userResponse";
import { createPaymentIntent } from "@/helpers/stripeHelper";
import { addDays, formatDate } from "@/utils";
import { DID_WW_URL } from "@/config/wwConfig";
import User from "@/models/User";
import CommonHelper from "@/helpers/CommonHelper";
import { getDidTypeRequestData, sleep } from "@/utils/commonUtils";
import Billing from "@/models/Billing";
import moment from "moment";
import WholesaleApiLog from "@/models/WholesaleApiLog";
import path from "path";
import fs from "fs";
import { Logger } from "@/utils/logger";
import Package from "@/models/Package";
import { json, Op, Sequelize } from "sequelize";
import DidCountryPackageCostModel from "@/models/Admin/DidCountryModel";
import { raw } from "mysql2";
import { promises } from "dns";
import { hasHtmlMarkup } from "@/utils/inputSecurity";
interface DIDGroup {
    id: string;
    type: string;
    attributes: {
        country_name: string;
        area_code: string;
        setup_price: string;
        monthly_price: string;
    };
}

interface DIDResponse {
    data: DIDGroup[];
}

export default class DidwwControllerOwn extends BaseController {
    private static async getDialCodeByCountry(country: any): Promise<string> {
        try {
            const normalizedCountry = String(country ?? "").trim();
            if (!normalizedCountry) {
                return "";
            }

            if (normalizedCountry.startsWith("+")) {
                return CommonHelper.addPlusIfNotExist(normalizedCountry);
            }

            const byIso2 = await Country.findOne({
                where: { alpha2code: normalizedCountry.toUpperCase() },
                attributes: ["countryprefix"],
            });
            if (byIso2?.countryprefix) {
                return CommonHelper.addPlusIfNotExist(String(byIso2.countryprefix));
            }

            const byName = await Country.findOne({
                where: { countryname: normalizedCountry },
                attributes: ["countryprefix"],
            });
            if (byName?.countryprefix) {
                return CommonHelper.addPlusIfNotExist(String(byName.countryprefix));
            }

            return "";
        } catch {
            return "";
        }
    }

    private static async normalizeDidIdsWithCountryCode(
        didIds: Array<string | number>,
        country: any,
    ): Promise<string[]> {
        const dialCode = await DidwwControllerOwn.getDialCodeByCountry(country);
        const dialDigits = dialCode.replace(/\D/g, "");

        return (didIds || [])
            .map((value) => {
                const raw = String(value ?? "").trim();
                if (!raw) {
                    return "";
                }

                const isUuid =
                    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
                        raw,
                    );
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
    }

    private static extractProviderErrorMessage(error: any): string {
        const fallback = "Sorry, we are unable to process your request at the moment.";

        if (typeof error === "string") {
            // Some helpers reject with a bare string. A string primitive has no
            // `.message`, so the branch below turned it into the generic
            // fallback and the provider's real reason was discarded here.
            return error.trim() || fallback;
        }
        if (!axios.isAxiosError(error)) {
            return String(error?.message ?? fallback).trim() || fallback;
        }

        const responseData = error.response?.data;
        const candidates = [
            responseData?.data?.[0]?.msg,
            responseData?.data?.[0]?.message,
            responseData?.data?.[0]?.error,
            responseData?.data?.msg,
            responseData?.data?.error,
            responseData?.data?.message,
            responseData?.error,
            responseData?.message,
            responseData?.msg,
        ]
            .map((value) => String(value ?? "").trim())
            .filter(Boolean);

        if (candidates.length > 0) {
            return candidates[0];
        }

        const status = Number(error.response?.status ?? 0);
        return status > 0
            ? `DID provider request failed with status ${status}.`
            : fallback;
    }

    public async viewLogs(request: Request, response: Response): Promise<any> {
        try {
            const securityCode = request.query.securityCode;
            const expectedSecurityCode = String(process.env.LOG_SECURE_CODE || "").trim();

            if (!securityCode) {
                return response.status(422).send("Kindly provide Security code!!");
            } else if (!expectedSecurityCode || securityCode !== expectedSecurityCode) {
                return response.status(403).send("You are not authorized to access this resource");
            }

            const logsDir = path.resolve(process.cwd(), "logs");

            if (!fs.existsSync(logsDir)) {
                return response.status(404).send(`No logs directory found at path ${logsDir}`);
            }

            const fileName = typeof request.query.file === "string" ? request.query.file : "";

            if (fileName) {
                const safeFileName = path.basename(fileName);
                if (safeFileName !== fileName || !safeFileName.endsWith(".log")) {
                    return response.status(400).send("Invalid log file name");
                }

                const logFile = path.join(logsDir, safeFileName);
                if (fs.existsSync(logFile)) {
                    return response.sendFile(logFile);
                } else {
                    return response.status(404).send("Log file not found");
                }
            } else {
                // Show list of log files
                const files = fs.readdirSync(logsDir).filter(f => f.endsWith(".log"));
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
        } catch (error: any) {
            console.error("Error serving logs:", error);
            return response.status(500).send("Unexpected error occurred.");
        }
    }

    /* DIDWW v3 (2026-09): one global `did_group_types` list, so the country is
       not sent. Cached for an hour per process - it changes about never and is
       asked for on every Add Number open. Ported from the running build. */
    private static _groupTypeCache: { rows: any[]; at: number } | null = null;

    public async groupTypes(req: Request, res: Response): Promise<any> {
        try {
            const nowMs = Date.now();
            if (DidwwControllerOwn._groupTypeCache && (nowMs - DidwwControllerOwn._groupTypeCache.at) < 3600000) {
                return super.sendSuccess(res, API_RESPONSE.SUCCESS, { rows: DidwwControllerOwn._groupTypeCache.rows });
            }
            const gtResp: AxiosResponse<any> = await axios.get(`${DID_WW_URL}did_group_types`, {
                headers: WW_HEADER,
                params: { "page[size]": 100 },
            });
            const gtRows = (gtResp.data.data || []).map((g: any) => ({
                id: g.id,
                name: ((g.attributes || {}).name) || "",
            }));
            DidwwControllerOwn._groupTypeCache = { rows: gtRows, at: nowMs };
            return super.sendSuccess(res, API_RESPONSE.SUCCESS, { rows: gtRows });

        } catch (error: any) {
            if (axios.isAxiosError(error)) {
                console.error("Axios Error:", error.response?.status, error.response?.data);
                return super.sendError(res, error.response?.data[0]?.msg);
            } else {
                console.error("Unexpected Error:", error);
                return super.sendError(res, "Unexpected error occurred");
            }
        }
    }


    public async countryList(req: Request, res: Response): Promise<any> {
        if (!DID_WW_URL) {
            return super.sendError(res, "DID_WW_URL is not configured.");
        }
        if (!WW_HEADER2["Api-Key"]) {
            return super.sendError(res, "DID_WW_KEY is not configured.");
        }

        // v3: GET countries, JSON:API. Reshaped to the keys the screens read
        // (iso / country_iso / code / name / prefix). Ported from the running build.
        const url = `${DID_WW_URL}countries`;

        try {
            const response: AxiosResponse<any> = await axios.get(url, {
                headers: WW_HEADER,
                params: { "page[size]": 250 },
            });
            const rows = (response.data.data || []).map((c: any) => {
                const a = c.attributes || {};
                return { id: c.id, iso: a.iso, country_iso: a.iso, country_code_iso2: a.iso, code: a.iso, name: a.name, country_name: a.name, prefix: a.prefix, region_available: true };
            });
            return super.sendSuccess(res, API_RESPONSE.SUCCESS, { rows });
        } catch (error: any) {
            if (axios.isAxiosError(error)) {
                const status = error.response?.status || "No status";
                const data = error.response?.data || error.message || "Unknown Axios error";

                console.error("Axios Error (countryList):", status, data, "URL:", url);

                const message =
                    error.response?.data?.[0]?.msg ||
                    error.response?.data?.message ||
                    error.response?.data?.error ||
                    error.message ||
                    "Unhandled error occurred while fetching country list.";

                return super.sendError(res, message);
            }

            console.error("Unhandled Error (countryList):", error);
            return super.sendError(res, "Unhandled error occurred while fetching country list.");
        }
    }

    //state list
    public async regionList(req: Request, res: Response): Promise<any> {
        try {
            const { country_iso } = req.body as IDid_WW;

            // v3: regions are filtered by the country's id, so the iso is
            // resolved first. Ported from the running build.
            const cresp: AxiosResponse<any> = await axios.get(`${DID_WW_URL}countries`, {
                headers: WW_HEADER,
                params: { "filter[iso]": country_iso },
            });
            const cid = (((cresp.data.data || [])[0]) || {}).id;
            const response: any = cid
                ? await axios.get(`${DID_WW_URL}regions`, {
                    headers: WW_HEADER,
                    params: { "filter[country.id]": cid, "page[size]": 100 },
                })
                : { data: { data: [] } };
            const regions = (response.data.data || []).map((r: any) => ({ id: r.id, name: (r.attributes && r.attributes.name) || "" }));

            return super.sendSuccess(res, API_RESPONSE.SUCCESS, { rows: regions });

        } catch (error: any) {
            if (axios.isAxiosError(error)) {
                const status = error.response?.status || 'No status';
                const data = error.response?.data || error.message || 'Unknown Axios error';

                console.error("Axios Error (regionList):", status, data);

                return super.sendError(res, error.response?.data[0]?.msg);
            }

            console.error("Unhandled Error (regionList):", error);
            return super.sendError(res, "Unhandled error occurred while fetching regions.");
        }
    }
    public async prefixList(req: Request, res: Response): Promise<any> {
        try {
            const { region_id } = req.body as IDidPrefix;

            // v3: nanpa_prefixes filtered by region. As on the running build
            // this reads ONE page of 100; a region with more prefixes than that
            // (California has 4100) is cut short - see
            // backend-patches/default-api/patch_area_code_npanxx.py for the
            // all-pages version, which was never applied to 104.
            const response: AxiosResponse<any> = await axios.get(`${DID_WW_URL}nanpa_prefixes`, {
                headers: WW_HEADER,
                params: Object.assign({ "page[size]": 100 }, region_id ? { "filter[region.id]": region_id } : {}),
            });
            const regions = (response.data.data || []).map((r: any) => {
                const a = r.attributes || {};
                const pfx = "" + (a.npa || "") + (a.nxx || "");
                return { id: r.id, npa: a.npa, nxx: a.nxx, npanxx: pfx, prefix: pfx, name: pfx };
            });

            return super.sendSuccess(res, API_RESPONSE.SUCCESS, { rows: regions });

        } catch (error: any) {
            if (axios.isAxiosError(error)) {
                const status = error.response?.status || 'No status';
                const data = error.response?.data || error.message || 'Unknown Axios error';

                console.error("Axios Error (regionList):", status, data);

                return super.sendError(res, error.response?.data[0]?.msg);
            }

            console.error("Unhandled Error (regionList):", error);
            return super.sendError(res, "Unhandled error occurred while fetching regions.");
        }
    }


    public async cityList(req: Request, res: Response) {
        const { country_id, region_id = null } = req.query as unknown as ICity;

        const params = {
            "filter[country.id]": country_id,
        } as any;

        if (region_id) {
            params["filter[region.id]"] = region_id;
        }
        axios
            .get(`${DID_WW_URL}cities`, {
                headers: WW_HEADER2,
                params,
            })
            .then((_data) => {
                const cities = _data.data.data;
                return super.sendSuccess(res, API_RESPONSE.SUCCESS, { rows: cities });
            })
            .catch((error) => {
                return super.sendSuccess(res, "Unable to retrieve city list");
            });
    }

    public async areaList(req: Request, res: Response) {
        const {
            country_id,
            city_id = null,
            name = null,
        } = req.query as unknown as IOwned;

        const params = {
            "filter[country.id]": country_id,
        } as any;

        if (city_id) {
            params["id"] = city_id;
        }

        if (name) {
            params["name"] = name;
        }

        axios
            .get(`${DID_WW_URL}areas`, {
                headers: WW_HEADER2,
                params,
            })
            .then((_data) => {
                const cities = _data.data.data;
                return super.sendSuccess(res, "Area list retrieved successfully", { rows: cities });
            })
            .catch((error) => {
                return super.sendSuccess(res, "Unable to retrieved area list");
            });
    }

    public async owned(req: Request, res: Response) {
        const {
            country_id,
            city_id,
            region_id,
            group_id,
            number,
            awaiting_registration = "N",
        } = req.query as unknown as IOwned;

        const params = {
            "filter[country.id]": country_id,
        } as any;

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
        const response: AxiosResponse<DIDResponse> = await axios.get(
            `${DID_WW_URL}dids`,
            {
                headers: WW_HEADER2,
                params,
            }
        );

        const ownedNumbers = response.data.data;
        return super.sendSuccess(res, API_RESPONSE.SUCCESS, { rows: ownedNumbers });
    }

    public async groupList(req: Request, res: Response): Promise<any> {
        try {
            const {
                page = 1,
                length = 10,
                search_filters = [],
                global_search = "",
                sort = null,
                country_iso,
                region_id,
                nanpa_prefix_id,
                features = [],
                group_type_id = [],
            } = req.body;

            const payload: any = {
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
                return super.sendError(res, "Country ISO is required for group list.");
            }



            // v3: did_groups filtered by country id (resolved from the iso),
            // region and group type. `payload` above is kept for the log line
            // shape; it is not sent. Ported from the running build.
            void payload;
            const cg: AxiosResponse<any> = await axios.get(`${DID_WW_URL}countries`, {
                headers: WW_HEADER,
                params: { "filter[iso]": country_iso },
            });
            const cgid = (((cg.data.data || [])[0]) || {}).id;
            const gparams: Record<string, any> = { "page[size]": 100 };
            if (cgid) { gparams["filter[country.id]"] = cgid; }
            if (region_id) { gparams["filter[region.id]"] = region_id; }
            const gt = Array.isArray(group_type_id) ? group_type_id[0] : group_type_id;
            if (gt) { gparams["filter[did_group_type.id]"] = gt; }
            const response: AxiosResponse<any> = await axios.get(`${DID_WW_URL}did_groups`, {
                headers: WW_HEADER,
                params: gparams,
            });

            const information = (response.data.data || []).map((g: any) => {
                const a = g.attributes || {};
                return { id: g.id, prefix: a.prefix, area_name: a.area_name, name: a.area_name || a.prefix, features: a.features, is_metered: a.is_metered };
            });

            return super.sendSuccess(res, API_RESPONSE.SUCCESS, { rows: information });

        } catch (error: any) {
            if (axios.isAxiosError(error)) {
                const status = error.response?.status || 'No status';
                const data = error.response?.data || error.message || 'Unknown Axios error';

                console.error("Axios Error (groupList):", status, data);
                return super.sendError(res, error.response?.data[0]?.msg);
            }

            console.error("Unhandled Error (groupList):", error);
            return super.sendError(res, "Unhandled error occurred while fetching available DIDs.");
        }

    }

    public async createOrderNEW(req: Request, res: Response): Promise<any> {
        try {
            const { available_did_id = [] } = req.body;

            const payload: {} = { available_did_id };

            if (!Array.isArray(available_did_id) || available_did_id.length === 0) {
                return super.sendError(res, "No available DID IDs provided for order creation.");
            }


            const response: AxiosResponse<any> = await axios.post(
                `${DID_WW_URL}order`,
                payload,
                {
                    headers: WW_HEADER2,
                }
            );
            const information = response.data.data;
            return super.sendSuccess(res, API_RESPONSE.SUCCESS, { rows: information });

        } catch (error: any) {
            if (axios.isAxiosError(error)) {
                const status = error.response?.status || 'No status';
                const data = error.response?.data || error.message || 'Unknown Axios error';

                console.error("Axios Error (createOrder):", status, data);
                return super.sendError(res, error.response?.data[0]?.msg);
            }
            console.error("Unhandled Error (createOrder):", error);
            return super.sendError(res, "Unhandled error occurred while fetching available DIDs.");
        }

    }

    public async list(req: Request, res: Response): Promise<any> {
        try {
            const {
                page = 1,
                length = 10,
                search_filters = [],
                global_search = "",
                sort = null,
                type = "active"
            } = req.body;

            const payload = {
                page,
                length,
                search_filters,
                global_search,
                sort,
                type
            };

            // Send POST request
            const response: AxiosResponse<DIDResponse> = await axios.post(
                `${DID_WW_URL}number/list`,
                payload,
                {
                    headers: WW_HEADER2,
                }
            );

            const didNumbers = response.data;
            return super.sendSuccess(res, API_RESPONSE.SUCCESS, { rows: didNumbers });

        } catch (error: any) {
            if (axios.isAxiosError(error)) {
                const status = error.response?.status || 'No status';
                const data = error.response?.data || error.message || 'Unknown Axios error';
                console.error("Axios Error (list):", status, data);
                return super.sendError(res, error.response?.data[0]?.msg);
            }

            console.error("Unhandled Error (list):", error);
            return super.sendError(res, "Unhandled error occurred while fetching DID numbers.");
        }
    }


    //old used dude
    public async createOrder(req: IRequest, res: Response) {
        let errorMessage: string = "";
        let errorCount: number = 0;
        let successCount: number = 0;
        const userData: any = req.auth;

        const { email, company_uuid, uuid: user_uuid } = req.auth as IAuth;

        const requestedData = req.body;

        if (hasHtmlMarkup(requestedData?.name)) {
            return super.sendError(res, "DID name cannot contain HTML markup.");
        }

        if (requestedData?.type && requestedData?.type == 'stripe') {
            const didIds = requestedData?.did_ids || [];
            if (!didIds || didIds.length === 0) {
                return super.sendError(res, "No available DID IDs provided for order creation.");
            }

            const normalizedDidIds = await DidwwControllerOwn.normalizeDidIdsWithCountryCode(
                didIds,
                requestedData?.country,
            );

            if (!normalizedDidIds || normalizedDidIds.length === 0) {
                return super.sendError(res, "No valid DID numbers provided for order creation.");
            }

            // Keep raw DID ids for the provider order flow.
            // The normalized list is only for duplicate DID-number checks in our DB.
            const didIdsToProcess = didIds;
            const resolvedDidCity = String(
                requestedData?.did_city ?? requestedData?.city ?? "",
            ).trim();
            const resolvedDidState = String(
                requestedData?.did_state ?? requestedData?.state ?? "",
            ).trim();

            const didNumbersToCheck = normalizedDidIds.filter((item) => item.startsWith("+"));
            if (didNumbersToCheck.length > 0) {
                const existingNumbers: any[] = await DIDNumber.findAll({
                    attributes: ["did_number"],
                    where: {
                        company_uuid,
                        did_number: { [Op.in]: didNumbersToCheck },
                    },
                    raw: true,
                });

                if (existingNumbers.length > 0) {
                    const existingDidNumbers = existingNumbers.map((item: any) => String(item?.did_number ?? "").trim()).filter(Boolean);
                    return super.sendError(res, `Number already exists: ${existingDidNumbers.join(", ")}`);
                }
            }

            const getCompanyDetails: any = await Company.findOne({
                where: { uuid: company_uuid },
                attributes: ["licenses", "plan_uuid", "amount", "plan_duration", "stripe_token", "plan_expiration_date"]
            });

            //find package record

            const didCountryPackageCostModel: any = await DidCountryPackageCostModel.findOne({
                where: { uuid: requestedData?.package_uuid }
            });

            //Filter ONLY MONTHLY record
            let cost = null;

            let packagesCost = didCountryPackageCostModel.packages_cost;

            if (typeof packagesCost === "string") {
                try {
                    packagesCost = JSON.parse(packagesCost);
                } catch (e) {
                    console.error("Invalid JSON:", packagesCost);
                }
            }

            if (Array.isArray(packagesCost)) {
                const pkg = packagesCost.find((p: any) => p.type === requestedData?.package_type);
                if (pkg) cost = pkg.cost;
            }


            //Filter ONLY MONTHLY record
            // const planDays = getCompanyDetails?.plan_duration === 12 ? 360 : getCompanyDetails?.plan_duration * 30;
            // const remainingDays = moment(getCompanyDetails?.plan_expiration_date, 'YYYY-MM-DD').diff(moment(), 'days');
            let { remainingDays, planDays } = await CommonHelper.calculateRemainingAndPlanDays(getCompanyDetails?.plan_expiration_date, getCompanyDetails?.plan_duration);

            const payableCost = await CommonHelper.calculateDeductCost(cost, planDays, remainingDays, 'DID');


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
            const amountToBePaidCents = Math.round(requestedData?.amount * 100);

            const didFeaturesMetadata = (() => {
                try {
                    const serialized = JSON.stringify(requestedData?.features ?? null);
                    return serialized.length <= 450 ? serialized : "";
                } catch {
                    return "";
                }
            })();

            let saveCard: any = await CommonHelper.saveCard(userData, requestedData?.payment_method_id, (requestedData?.save ?? false));
            // AG1.2 (row AG1.2-h) 2026-09-05: saveCard's result was used without
            // ever checking success. On any saveCard failure it returns
            // {success:false, message} with NO customer_id, and the old code fell
            // through to createPaymentIntent with customer: "" - i.e. a GUEST
            // payment using a card that is attached to a Customer. Stripe rejects
            // that with "This PaymentMethod was previously used without being
            // attached to a Customer...". Fail loudly with the real reason instead.
            if (!saveCard?.success || !saveCard?.customer_id) {
                return super.sendError(res, saveCard?.message || "We couldn't use this card. Please re-enter your card details.");
            }
            if (didIdsToProcess?.length > 0 && getCompanyDetails) {
                const placeOrder = await createPaymentIntent(
                    amountToBePaidCents,
                    "usd",
                    saveCard?.customer_id ?? "",
                    requestedData.payment_method_id,
                    {
                        purpose: 'DID Purchase',
                        triggered_by: 'did_purchase',
                        user_uuid: user_uuid,
                        did_ids: didIdsToProcess.join(','),
                        remaining_days: Number(remainingDays),
                        original_price: Number(cost),
                        cost: Number(requestedData?.amount),
                        company_uuid: company_uuid,
                        notification_message: `You've successfully purchased DID.You're all set!`,
                        did_country: String(requestedData?.country ?? "").trim(),
                        did_city: resolvedDidCity,
                        did_state: resolvedDidState,
                        did_name: String(requestedData?.name ?? "").trim(),
                        did_site_uuid: String(requestedData?.site ?? "").trim(),
                        did_type: String(getDidTypeRequestData(requestedData?.did_type) ?? "L"),
                        did_package_uuid: String(requestedData?.package_uuid ?? "").trim(),
                        did_features: didFeaturesMetadata,
                        did_callback_url: String(requestedData?.callback_url ?? "").trim(),
                        ip_address: await CommonHelper.getClientIp(req),
                        user_agent: req?.headers['user-agent'] || 'Unknown',
                    },
                    company_uuid,
                    false,
                    undefined,
                    { manualCapture: true },
                );
                if (placeOrder.success) {
                    let paymentResponse = placeOrder.data as Stripe.PaymentIntent;
                    let responsePayload: any = {
                        success: false,
                        message: "",
                        requires_action: false,
                        payment_intent: null
                    }
                    if (paymentResponse.status === "requires_capture" || paymentResponse.status === 'requires_action') {
                        responsePayload.success = true;
                        responsePayload.message = paymentResponse.status === "requires_action"
                            ? "Payment requires additional action"
                            : "Payment authorized successfully. DID purchase is being processed.";
                        responsePayload.requires_action = (paymentResponse.status === 'requires_action') ? true : false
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
                            return super.sendSuccess(
                                res,
                                responsePayload.message || "DID purchase request accepted.",
                                responsePayload,
                            );
                        } else if (errorCount > 0) {
                            const addCost = 0.0;
                            const companyAmount = await Company.findOne({
                                where: { uuid: company_uuid },
                                attributes: ["amount"],
                            });
                            await Company.update(
                                { amount: (companyAmount?.amount ?? 0) + addCost },
                                { where: { uuid: company_uuid } }
                            );

                            if (successCount > 0) {


                                return super.sendSuccess(res, API_RESPONSE.SUCCESS, {
                                    errorCount,
                                    errorMessage,
                                    successCount,
                                });
                            } else {
                                return super.sendError(res, "Unable to create order", {
                                    errorMessage,
                                    successCount,
                                });
                            }
                        }
                    } else {
                        return super.sendError(res, paymentResponse.last_payment_error?.message || USER.PAYMENT_FAILURE);
                    }
                } else {
                    return super.sendError(res, placeOrder?.message ?? USER.PAYMENT_FAILURE);
                }
                // } else {
                //   return super.sendError(res, USER.PRICE_MISMATCH);
                // }
            }
        }
        return super.sendSuccess(res, API_RESPONSE.SUCCESS);
    }

    public async createOrder2(req: IRequest, res: Response) {
        let errorMessage: string = "";
        let errorCount: number = 0;
        let successCount: number = 0;
        const userData: any = req.auth;

        const { email, company_uuid, uuid: user_uuid } = req.auth as IAuth;

        const requestedData = req.body;

        if (hasHtmlMarkup(requestedData?.name)) {
            return super.sendError(res, "DID name cannot contain HTML markup.");
        }

        if (requestedData?.type && requestedData?.type == 'stripe') {
            const didIds = requestedData?.did_ids || [];
            if (!didIds || didIds.length === 0) {
                return super.sendError(res, "No available DID IDs provided for order creation.");
            }

            const getCompanyDetails: any = await Company.findOne({
                where: { uuid: company_uuid },
                attributes: ["licenses", "plan_uuid", "amount", "plan_duration", "stripe_token", "plan_expiration_date"]
            });



            //now call the other api
            const didw = new DidwwControllerOwn();
            try {
                const information = await didw.createOrderInternal(didIds, userData, requestedData);

                if (information.status === 'success' || information.status === 200) {
                    await CommonHelper.addDidNumber(information.data, requestedData, userData);
                    successCount++;
                } else {
                    errorCount++;
                    errorMessage = "DID order failed after payment";
                }

            } catch (err: any) {
                errorCount++;
                errorMessage = err.message || "DID provisioning failed";

                return super.sendError(res, errorMessage, {
                    payment_status: "failed",
                    did_status: "failed"
                });
            }

            if (successCount > 0 && errorCount === 0) {

                //find package record

                const didCountryPackageCostModel: any = await DidCountryPackageCostModel.findOne({
                    where: { uuid: requestedData?.package_uuid }
                });

                //Filter ONLY MONTHLY record
                let cost = null;

                let packagesCost = didCountryPackageCostModel.packages_cost;

                if (typeof packagesCost === "string") {
                    try {
                        packagesCost = JSON.parse(packagesCost);
                    } catch (e) {
                        console.error("Invalid JSON:", packagesCost);
                    }
                }

                if (Array.isArray(packagesCost)) {
                    const pkg = packagesCost.find((p: any) => p.type === requestedData?.package_type);
                    if (pkg) cost = pkg.cost;
                }


                let { remainingDays, planDays } = await CommonHelper.calculateRemainingAndPlanDays(getCompanyDetails?.plan_expiration_date, getCompanyDetails?.plan_duration);

                const payableCost = await CommonHelper.calculateDeductCost(cost, planDays, remainingDays, 'DID');
                const amountToBePaidCents = Math.round(requestedData?.amount * 100);
                const didFeaturesMetadata = (() => {
                    try {
                        const serialized = JSON.stringify(requestedData?.features ?? null);
                        return serialized.length <= 450 ? serialized : "";
                    } catch {
                        return "";
                    }
                })();

                let saveCard: any = await CommonHelper.saveCard(userData, requestedData?.payment_method_id, (requestedData?.save ?? false));
                if (didIds?.length > 0 && getCompanyDetails) {
                    const placeOrder = await createPaymentIntent(
                        amountToBePaidCents,
                        "usd",
                        saveCard?.customer_id ?? "",
                        requestedData.payment_method_id,
                        {
                            purpose: 'DID Purchase',
                            triggered_by: 'did_purchase',
                            user_uuid: user_uuid,
                            did_ids: didIds.join(','),
                            remaining_days: Number(remainingDays),
                            original_price: Number(cost),
                            cost: Number(requestedData?.amount),
                            company_uuid: company_uuid,
                            notification_message: `You've successfully purchased DID.You're all set!`,
                            did_country: String(requestedData?.country ?? "").trim(),
                            did_city: String(requestedData?.city ?? "").trim(),
                            did_state: String(requestedData?.state ?? "").trim(),
                            did_name: String(requestedData?.name ?? "").trim(),
                            did_site_uuid: String(requestedData?.site ?? "").trim(),
                            did_type: String(getDidTypeRequestData(requestedData?.did_type) ?? "L"),
                            did_package_uuid: String(requestedData?.package_uuid ?? "").trim(),
                            did_features: didFeaturesMetadata,
                            did_callback_url: String(requestedData?.callback_url ?? "").trim(),
                            ip_address: await CommonHelper.getClientIp(req),
                            user_agent: req?.headers['user-agent'] || 'Unknown',
                        },
                        company_uuid,
                        false,
                        undefined,
                        { manualCapture: true },
                    );
                    if (placeOrder.success) {
                        let paymentResponse = placeOrder.data as Stripe.PaymentIntent;
                        let responsePayload: any = {
                            success: false,
                            message: "",
                            requires_action: false,
                            payment_intent: null
                        }
                        if (paymentResponse.status === "requires_capture" || paymentResponse.status === 'requires_action') {
                            responsePayload.success = true;
                            responsePayload.message = paymentResponse.status === "requires_action"
                                ? "Payment requires additional action"
                                : "Payment authorized successfully. DID purchase is being processed.";
                            responsePayload.requires_action = (paymentResponse.status === 'requires_action') ? true : false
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
                                return super.sendSuccess(
                                    res,
                                    responsePayload.message || "DID purchase request accepted.",
                                    responsePayload,
                                );
                            } else if (errorCount > 0) {
                                const addCost = 0.0;
                                const companyAmount = await Company.findOne({
                                    where: { uuid: company_uuid },
                                    attributes: ["amount"],
                                });
                                await Company.update(
                                    { amount: (companyAmount?.amount ?? 0) + addCost },
                                    { where: { uuid: company_uuid } }
                                );

                                if (successCount > 0) {


                                    return super.sendSuccess(res, API_RESPONSE.SUCCESS, {
                                        errorCount,
                                        errorMessage,
                                        successCount,
                                    });
                                } else {
                                    return super.sendError(res, "Unable to create order", {
                                        errorMessage,
                                        successCount,
                                    });
                                }
                            }
                        } else {
                            return super.sendError(res, paymentResponse.last_payment_error?.message || `Unexpected payment intent status: ${paymentResponse.status}`);
                        }
                    } else {
                        return super.sendError(res, placeOrder?.message ?? USER.PAYMENT_FAILURE);
                    }
                    // } else {
                    //   return super.sendError(res, USER.PRICE_MISMATCH);
                    // }
                }
            } else {
                return super.sendError(res, "Unable to create order", {
                    errorMessage,
                    successCount,
                });
            }
        }
        return super.sendSuccess(res, API_RESPONSE.SUCCESS);
    }

    public async createOrderInternal(
        available_did_id: string[] | string,
        userData: any,
        requestedData: any
    ): Promise<any> {
        /* Numbers from our own shelf never reach the carrier. A number we
           already own is not orderable at DIDWW in any case. Claim it and
           answer in the shape the caller expects, so sign-up finishes without
           a carrier round-trip inside the payment. (Ported from the running
           build, 14 Sep 2026.) */
        {
            const ids = Array.isArray(available_did_id) ? available_did_id : [available_did_id];
            const claimed: any[] = [];
            for (const one of ids) {
                const row = await claimFromInventory(one, userData?.company_uuid);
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
                await returnToInventory(c.didNumber);
            }
        }

        const payload = {
            available_did_id,
            callback_url: requestedData?.callback_url || null,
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
                .map((v: any) => String(v || "").trim())
                .filter(Boolean);
            if (!wantedIds.length) {
                throw new Error("No numbers were selected to order.");
            }
            const orderItems: any[] = [];
            // Keep what findDID resolved. It carries the NUMBER, which the v3
            // order response does not return at all, and which the caller needs
            // to write a usable did_numbers row.
            const resolvedDids: any[] = [];
            for (const wantedId of wantedIds) {
                const found = await findDID(wantedId);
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
            const response = await axios.post(`${DID_WW_URL}orders`, v3Payload, { headers: WW_HEADER });

            await WholesaleApiLog.create({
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
            const orderedItems: any[] = Array.isArray(orderAttrs.items) ? orderAttrs.items : [];
            const perDid = resolvedDids.map((resolved: any, idx: number) => {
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
            console.log(`[createOrderInternal] order ${orderId || "(none)"} ref=${orderAttrs.reference || "-"} status=${orderAttrs.status || "-"} numbers=${perDid.map((d: any) => d.didNumber).join(",")}`);
            return { status: 200, data: perDid, order: response.data };

        } catch (error: any) {
            console.error('[createOrderInternal] API call failed', {
                isAxiosError: axios.isAxiosError(error),
                status: error?.response?.status,
                response: error?.response?.data,
            });

            const message = DidwwControllerOwn.extractProviderErrorMessage(error);

            console.error('[createOrderInternal] Error message resolved:', message);

            await WholesaleApiLog.create({
                action: "createOrderInternal",
                request_payload: payload,
                response_payload: error.response?.data ?? null,
                success: false,
                error_message: message,
            });
            console.error('[createOrderInternal] API log saved (failure)');
            throw new Error(message);
        }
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
    public async claimIncludedNumber(req: IRequest, res: Response): Promise<any> {
        try {
            const auth: any = req.auth || {};
            const { user_uuid, available_did_id } = (req.body || {}) as any;
            if (!user_uuid || !available_did_id) {
                return super.sendError(res, "user_uuid and available_did_id are required.");
            }
            // The seat must belong to the caller's company. Without this an
            // admin of one tenant could spend another tenant's entitlement.
            const seat: any = await User.findOne({
                where: { uuid: user_uuid, company_uuid: auth.company_uuid },
            });
            if (!seat) {
                return super.sendError(res, "User not found in this company.");
            }
            const total = Number(seat.did_entitlement_total ?? 0);
            const used = Number(seat.did_entitlement_used ?? 0);
            if (total - used <= 0) {
                return super.sendError(res, "This seat has no included number left to claim. Buy an additional number instead.");
            }
            // Included number: the seat's plan already covers it, so the DID
            // row is recorded at zero incremental cost to the customer.
            const requestedData: any = Object.assign({}, req.body, { amount: 0 });
            const orderResult = await this.createOrderInternal([available_did_id], seat, requestedData);
            if (!orderResult || orderResult.status !== 200 || !Array.isArray(orderResult.data) || orderResult.data.length === 0) {
                return super.sendError(res, "The carrier did not accept the order for this number. Nothing was charged and your included number is still available.");
            }
            // createOrderInternal returns rows whose `id` is the ORDER id.
            // addDidNumber expects DID-shaped entries (provider "didw" =>
            // did_number, plus id / order_id / country). Resolve the order into
            // real DIDs first, then hand those over - otherwise a row with a
            // null number failed the NOT NULL constraint AFTER the order had
            // been placed, i.e. money spent, nothing recorded.
            const orderDoc: any = (orderResult.data || [])[0] || {};
            const placedOrderId = orderDoc.id || null;
            let didEntries: any[] = [];
            if (placedOrderId) {
                const lookup: any = await callDidwwGetRequest(`?filter[order.id]=${placedOrderId}`);
                didEntries = (lookup?.data || []).map((d: any) => ({
                    provider: "didw",
                    did_number: d.attributes?.number,
                    id: d.id,
                    order_id: placedOrderId,
                    country: requestedData.country || requestedData.country_iso || "US",
                    countryISOCode: requestedData.country_iso || "US",
                    state: requestedData.state || null,
                }));
            }
            if (didEntries.length === 0) {
                return super.sendError(res, `The order was placed (${placedOrderId}) but the carrier has not released the number yet. It has NOT been recorded and your included number has not been consumed - support must reconcile order ${placedOrderId}.`);
            }
            // addDidNumber creates the row, persists did_id, and binds the
            // native unified trunk.
            const saved: any = await (CommonHelper as any).addDidNumber(didEntries, requestedData, seat);
            const createdDid = (saved?.created_dids || [])[0];
            if (!saved?.success || !createdDid) {
                return super.sendError(res, saved?.message || "The number was ordered but could not be recorded. Support has been notified; your included number has not been consumed.");
            }
            // Row exists - only now is the entitlement spent, and only now is
            // the number attached to the seat.
            await DIDNumber.update({ user_uuid: seat.uuid, type: "F" } as any, { where: { uuid: createdDid.uuid } });
            // Set the primary number if the seat has none, OR if its current
            // caller_id points at a number the seat no longer holds live -
            // the state the 2026-09-07 cleanup left many seats in.
            if (createdDid.did_number) {
                let callerIdIsStale = !seat.caller_id;
                if (seat.caller_id) {
                    const stillHeld = await DIDNumber.findOne({
                        where: { user_uuid: seat.uuid, did_number: seat.caller_id, deleted_at: null } as any,
                    });
                    callerIdIsStale = !stillHeld;
                }
                if (callerIdIsStale) {
                    await User.update({ caller_id: createdDid.did_number } as any, { where: { uuid: seat.uuid } });
                }
            }
            await User.update({ did_entitlement_used: used + 1 } as any, { where: { uuid: seat.uuid } });
            return super.sendSuccess(res, "Included number assigned successfully.", {
                did_number: createdDid.did_number,
                did_uuid: createdDid.uuid,
                entitlement: { total: total, used: used + 1, remaining: total - (used + 1) },
            });
        } catch (error: any) {
            console.error("[claimIncludedNumber] failed:", error?.message);
            return super.sendError(res, error?.message || "Could not claim the included number.");
        }
    }

    // Read-only: drives the "1 US local number included" pill and decides
    // whether the profile offers Claim or Buy. The frontend must not infer this
    // from the number list.
    public async getNumberEntitlement(req: IRequest, res: Response): Promise<any> {
        try {
            const auth: any = req.auth || {};
            const user_uuid = (req.body && (req.body as any).user_uuid) || auth.uuid;
            const seat: any = await User.findOne({
                where: { uuid: user_uuid, company_uuid: auth.company_uuid },
            });
            if (!seat) {
                return super.sendError(res, "User not found in this company.");
            }
            const total = Number(seat.did_entitlement_total ?? 0);
            const used = Number(seat.did_entitlement_used ?? 0);
            return super.sendSuccess(res, API_RESPONSE.SUCCESS, {
                total: total,
                used: used,
                remaining: Math.max(0, total - used),
                can_claim_included: total - used > 0,
            });
        } catch (error: any) {
            return super.sendError(res, error?.message || "Could not read the number entitlement.");
        }
    }

    public async releaseNumber(did_number: string, userData: any): Promise<any> {
        const normalizedDidNumber = did_number?.startsWith("+") ? did_number.slice(1) : did_number;
        const payload = { did_number: normalizedDidNumber };

        try {
            const response = await axios.post(
                `${DID_WW_URL}release`,
                payload,
                { headers: WW_HEADER2 }
            );



            await WholesaleApiLog.create({
                user_uuid: userData.uuid,
                company_uuid: userData.company_uuid,
                action: "releaseNumber",
                request_payload: payload,
                response_payload: response.data,
                success: true
            });

            return response.data;

        } catch (error: any) {
            let message = "Something went wrong";
            if (axios.isAxiosError(error)) {
                message =
                    error.response?.data?.data?.[0]?.msg ||
                    error.response?.data?.message ||
                    error.response?.data?.error ||
                    "Sorry, we are unable to process your request at the moment.";
            } else {
                message = error.message;
            }

            await WholesaleApiLog.create({
                action: "releaseNumber",
                request_payload: payload,
                response_payload: error.response?.data ?? null,
                success: false,
                error_message: error.response?.data?.error
            });

            throw new Error(message);
        }
    }

    public async buyFreeVirtualNumber(data: any) {
        let responseObj = {};
        let company_uuid = data.company_uuid;
        let didIds = data.didIds;
        let user_uuid = data.user_uuid;
        const getCompanyDetails: any = await Company.findOne({
            where: { uuid: company_uuid },
            attributes: ["licenses", "plan_uuid", "amount", "plan_duration", "stripe_token"]
        });

        if (didIds?.length > 0 && getCompanyDetails) {
            for (const currentDidId of didIds) {
                try {
                    // Check availability
                    const findValue = await findDID(currentDidId);
                    // Place order
                    const orderValue = await placeDidOrder(findValue.id, findValue.sku);
                    await sleep(1000);

                    if (orderValue?.data?.id) {
                        const responseDidFilter = await callDidwwGetRequest(`?filter[order.id]=${orderValue?.data?.id}`);

                        const didUniqueId = responseDidFilter?.data?.[0]?.id;
                        const didNumber = responseDidFilter?.data?.[0]?.attributes.number;

                        if (!didNumber) {
                            // return "We're unable to process the purchase for this DID number"
                            responseObj = {
                                success: false,
                                message: "We're unable to process the purchase for this DID number",
                            }
                        }

                        const addTrunkValue = await addTrunk(didUniqueId);
                    }

                    responseObj = {
                        success: true,
                        message: API_RESPONSE.SUCCESS,
                        data: findValue,
                    }
                    return responseObj;
                } catch (error: any) {
                    // errorCount++;
                    // errorMessage += `\n${error?.message || error}`;
                    console.error("ERROR===========>", error);
                    // AG1.2 P0 2026-09-04: was `success: true`, which reported every
                    // purchase failure to the caller as a success - the mechanism
                    // behind "purchase succeeds but the number never rings". A
                    // failure must surface as a failure.
                    responseObj = {
                        success: false,
                        message: error?.message || "DID purchase failed",
                    }
                    return responseObj
                }
            }
        }
    }




    public async AvailableSingleDid(req: Request, res: Response): Promise<any> {
        const { did_id } = req.query as unknown as IOwned;
        const response = await findDID(did_id ?? "");
        if (response) {
        }
    }

    public async AvailableDidNumbers(req: Request, res: Response): Promise<any> {
        try {
            const {
                country_iso,
                region_id,
                features = [],
                group_type_id = [], //landline, mobile, tollfree
                group_id,
            } = req.body;

            const payload: any = {
                country_iso,
                region_id,
                features,
                group_type_id,
                group_id
            };

            // v3: available_dids filtered by did group. Ported from the running build.
            void payload;
            const aparams: Record<string, any> = { "page[size]": 100 };
            if (group_id) { aparams["filter[did_group.id]"] = group_id; }
            const response: AxiosResponse<any> = await axios.get(`${DID_WW_URL}available_dids`, {
                headers: WW_HEADER,
                params: aparams,
            });
            const information = (response.data.data || []).map((d: any) => ({ id: d.id, number: (d.attributes && d.attributes.number) || "" }));
            const updatedRows = information?.map((item: any) => ({
                ...item,
                number: item?.number?.startsWith('+') ? item?.number : `+${item?.number}`
            }));

            return super.sendSuccess(res, API_RESPONSE.SUCCESS, { rows: updatedRows });

        } catch (error: any) {
            if (axios.isAxiosError(error)) {
                const status = error.response?.status || 'No status';
                const data = error.response?.data || error.message || 'Unknown Axios error';

                console.error("Axios Error (AvailableDidNumbers):", status, data);
                return super.sendError(res, error.response?.data[0]?.msg);
            }

            console.error("Unhandled Error (AvailableDidNumbers):", error);
            return super.sendError(res, "Unhandled error occurred while fetching available DIDs.");
        }
    }


    public async deleteDIDNumber(req: IRequest, res: Response): Promise<any> {
        let { did_number } = req.params as { did_number: string | null | undefined };
        if (did_number) {
            did_number = did_number.replace(/\D/g, "")
            /* Cooling-off (audit row 1.12, 14 Sep 2026). The number is taken out
               of service now - routing and caller ID cleared, hidden from every
               list - but NOT handed back to the carrier yet: it sits soft-deleted
               for 30 days, during which Numbers > Released offers Undo. The
               nightly cleanupDeletedDIDNumbersCron releases it at the carrier and
               archives it once the 30 days are up, as it already did for
               soft-deleted rows. Before this the carrier release happened here
               immediately and the same row was released a second time by the
               cron a month later. */
            await DIDNumber.update({ deleted_at: new Date(), forward_call_actions: null, settings: null, user_uuid: null }, { where: { did_number } });
            await User.update(
                { caller_id: null },  // Setting caller_id to null
                { where: { caller_id: did_number } } // Matching records
            );

            return super.sendSuccess(res, "Number released. It is kept for 30 days in case you need it back, then given back to the carrier.")
        }
        return super.sendError(res, "Invalid request")
    }

    public async reservation(req: Request, res: Response): Promise<any> {
        try {
            // AG1.2 P2 (row B1) 2026-09-04: the NATIVE carrier API. The old call
            // POSTed `${DID_WW_URL}reservation` with WW_HEADER2: `reservation` is
            // not a v3 resource, the body was flat instead of JSON:API and the
            // content type was wrong, so every call 404'd upstream and surfaced
            // as an empty 422. Native resource: did_reservations + JSON:API +
            // WW_HEADER. (Ported from the running build, 14 Sep 2026.)
            const { available_did_id, description } = req.body as IDidReservation & { description?: string };
            const ids: string[] = Array.isArray(available_did_id)
                ? available_did_id
                : (available_did_id ? [available_did_id as any] : []);
            if (!ids.length) {
                return super.sendError(res, "available_did_id is required.");
            }
            // Reserve only what the user is actually buying. Holding large batches
            // risks the carrier's undocumented reservation limits.
            if (ids.length > 10) {
                return super.sendError(res, "At most 10 numbers can be reserved at once.");
            }
            const rows: any[] = [];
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
                const response: AxiosResponse<any> = await axios.post(`${DID_WW_URL}did_reservations`, payload, { headers: WW_HEADER });
                const d = response?.data?.data;
                rows.push({
                    reservation_id: d?.id,
                    available_did_id: id,
                    // Drive the UI countdown from this. Never hardcode a TTL - the
                    // carrier does not document one.
                    expire_at: d?.attributes?.expire_at,
                });
            }
            return super.sendSuccess(res, API_RESPONSE.SUCCESS, { rows: rows });

        } catch (error: any) {
            let msg = "Unable to reserve the selected number.";
            if (axios.isAxiosError(error)) {
                const status = error.response?.status || 'No status';
                const data: any = error.response?.data;
                // The carrier returns JSON:API {"errors":[{title,detail,code}]} - an
                // OBJECT. The old code read data[0]?.msg, which is always undefined,
                // which is how a real 404 became an empty 422 with no message.
                const first = data && Array.isArray(data.errors) ? data.errors[0] : null;
                msg = (first && (first.detail || first.title))
                    || (typeof data === "string" ? data : null)
                    || error.message
                    || msg;
                console.error("Carrier error (did_reservations):", status, JSON.stringify(data));
            } else {
                console.error("Unhandled Error (reservation):", error);
            }
            return super.sendError(res, msg);
        }
    }


    public async reservationQuantity(req: Request, res: Response): Promise<any> {
        try {
            const { sku_id, quantity, did_id: id } = req.body as IDidReservationQuantity;



            const response: AxiosResponse<any> = await axios.post(
                `${DID_WW_URL}reservation/quantity`,
                {
                    sku_id, quantity, id//send in body
                },
                {
                    headers: WW_HEADER2,
                }
            );

            const regions = response.data.data;

            return super.sendSuccess(res, API_RESPONSE.SUCCESS, { rows: regions });

        } catch (error: any) {
            if (axios.isAxiosError(error)) {
                const status = error.response?.status || 'No status';
                const data = error.response?.data || error.message || 'Unknown Axios error';

                console.error("Axios Error (regionList):", status, data);

                //return super.sendError(res, error.response?.data[0]?.msg);
                return super.sendError(res, error.response?.data[0]?.msg);
            }

            console.error("Unhandled Error (reservation Quantity):", error);
            return super.sendError(res, "Unhandled error occurred while fetching reservation quantity.");
        }
    }


    public async callBackOLD(req: Request, res: Response): Promise<any> {
        try {
            const rawBody = req.body;

            // Convert to string (in case it's a buffer or object)
            const logData = `[${new Date().toISOString()}] ${JSON.stringify(rawBody, null, 2)}\n\n`;

            // Define log file path
            const logDir = path.join(__dirname, "../../../callbacks");
            if (!fs.existsSync(logDir)) {
                fs.mkdirSync(logDir, { recursive: true });
            }
            const logFilePath = path.join(logDir, `webhook_log.txt`);
            // Append log entry
            fs.appendFileSync(logFilePath, logData, "utf8");


            await DIDNumber.update(
                { did_number: rawBody?.did_number },
                { where: { did_order_id: String(rawBody?.id ?? "").trim() } }
            );

            await WholesaleApiLog.create({
                action: "Call Back Webhook",
                response_payload: rawBody,
                success: true,
            });



            res.status(200).send("Webhook received");
        } catch (error) {
            console.error("❌ Error processing webhook:", error);
            res.status(500).send("Webhook error");
        }
    }
    public async callBack(req: Request, res: Response): Promise<any> {
        try {
            const rawBody = req.body;
            
            // Log the webhook
            await WholesaleApiLog.create({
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
            const type = rawBody?.type;

            const did_id = String(rawBody?.id ?? "").trim();
            const did_order_id = String(rawBody?.order_id ?? "").trim();
            const did_number =
                CommonHelper.normalizePurchasedDidNumber(rawBody.did_number) ||
                CommonHelper.addPlusIfNotExist(String(rawBody.did_number ?? ""));

            if (type && type == "modify_order_status") {
                const updateResult = await DIDNumber.update(
                    {
                        did_status_response: rawBody,
                    },
                    {
                        where: { did_order_id }
                    }
                );
            } else {
                // ----- UPDATE DB -----
                const updateResult = await DIDNumber.update(
                    {
                        did_number: did_number,
                        did_id: did_id,
                    },
                    {
                        where: { did_order_id }
                    }
                );

            }

            res.status(200).send("Webhook received and processed ✅");

            Logger.info(
                "DidwwControllerOwn",
                `Webhook callback processed. Updated DID: ${did_number}`
            );

        } catch (error: any) {
            console.error("❌ Error processing webhook:", error);

            await WholesaleApiLog.create({
                action: "Call Back Webhook",
                response_payload: req.body,
                success: false,
                error_message: error.message || error.toString(),
            });

            Logger.error("DidwwControllerOwn", `Error processing webhook: ${error.message}`);

            res.status(500).send("Webhook error");
        }
    }

    public async billingDetails(req: IRequest, res: Response): Promise<any> {
        try {
            const { packages_type, country_iso } = req.body as IBillingDetails;

            const { email, company_uuid, uuid: user_uuid } = req.auth as IAuth;

            const getCompanyDetail: any = await Company.findOne({ where: { uuid: company_uuid } });

            // const packageRecord = await Package.findOne({
            //     where: {
            //         packages_type,
            //         status: 1,
            //         [Op.and]: [
            //             Sequelize.literal(`JSON_SEARCH(did_country, 'one', '${country_iso}', NULL, '$[*].country_code_iso2') IS NOT NULL`)
            //         ]
            //     }
            // });

            const didCountryPackageCostModel: any = await DidCountryPackageCostModel.findOne({
                where: {
                    country_code_iso2: country_iso,
                    [Op.and]: Sequelize.literal(`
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
                } catch (e) {
                    console.error("Invalid JSON:", packagesCost);
                }
            }

            if (Array.isArray(packagesCost)) {
                const pkg = packagesCost.find((p: any) => p.type === packages_type);
                if (pkg) cost = pkg.cost;
            }


            // const planDays = getCompanyDetail?.plan_duration === 12 ? 360 : getCompanyDetail?.plan_duration * 30;
            // const remainingDays = moment(getCompanyDetail?.plan_expiration_date, 'YYYY-MM-DD').diff(moment(), 'days');
            let { remainingDays, planDays } = await CommonHelper.calculateRemainingAndPlanDays(getCompanyDetail?.plan_expiration_date, getCompanyDetail?.plan_duration);

            const payableCost = await CommonHelper.calculateDeductCost(cost, planDays, remainingDays, 'DID');

            return super.sendSuccess(res, API_RESPONSE.SUCCESS, {
                rows: {
                    original_price: cost,
                    prorated_cost: payableCost,
                    remaining_days: remainingDays,
                    plan_expiration_date: getCompanyDetail?.plan_expiration_date,
                    package_type: packages_type,
                    package_uuid: didCountryPackageCostModel.uuid
                }
            });

        } catch (error: any) {
            console.error("Unhandled Error (billing details):", error);
            return super.sendError(res, error.message || "Unhandled error occurred while fetching billing details.");
        }
    }

}
