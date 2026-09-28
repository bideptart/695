import { BaseController } from "@/base/BaseController";
import { dbNameForCompany, helpReplyFrom, readCompanySection, smsAllowedFrom } from "@/lib/companySection";
import {
    START_REPLY,
    STOP_REPLY,
    classifyKeyword,
    isOptedOut,
    recordKeyword,
    regionOf,
    replyAllowedOnce,
    unregisteredUsAllowedFrom,
} from "@/lib/smsMessagingRules";
import { blockFor } from "@/lib/blockedNumbers";
import { ResponseModel } from "@/base/ResponseModel";
import CommonHelper from "@/helpers/CommonHelper";
import { IQuery } from "@/interfaces/IQuery";
import { IAuth, IRequest } from "@/interfaces/IRequest";
import {
    IAddOmniChannelSettingData,
    INormalPushNotificationRequest,
    INotificationRequest,
    ISendVoicemailData,
    ISmsDeleteHistoryRequest,
    ISmsOmniRequest,
    ISmsRequest,
} from "@/interfaces/ISmsRequest";
import WebsiteSettings from "@/models/Admin/Organisation";
import SmsRate from "@/models/Admin/SmsRate";
import Company from "@/models/Company";
import Plan from "@/models/Plan";
import DeviceSecurity from "@/models/DeviceSecurityModel";
import OmniChannel from "@/models/OmniChannel";
import OmniChannelSetting from "@/models/OmniChannelSetting";
import User from "@/models/User";
import Webhook from "@/models/WebhookModel";
import { ContactApiService } from "@/services/ContactApiService";
import { NotificationApiError, NotificationApiService } from "@/services/NotificationApiService";
import { notificationSettingsForSend } from "@/helpers/notificationSettings";
import * as personNotify from "@/helpers/personNotify";
import { SmsApiError, SmsApiService } from "@/services/SmsApiService";
import { AlertService } from "@/services/alerts/AlertService";
import { OtpCountryService } from "@/services/OtpCountryService";
import { SignupIdentityValidationService } from "@/services/SignupIdentityValidationService";
import CompanyUsageBillingHelper from "@/helpers/CompanyUsageBillingHelper";
import * as SmsAllowanceHelper from "@/helpers/SmsAllowanceHelper"; // plan-sms-allowance
import { TenantApiError, TenantApiService } from "@/services/TenantApiService";
import { paginate } from "@/utils/paginate";
import { Request, Response } from "express";
import { PhoneNumberUtil } from "google-libphonenumber";
import moment from "moment";
import { col, fn, Op } from "sequelize";
import AuthController from "./AuthController";
import DidController from "./DID/DidController";

const SMS_SECURITY_SERVICE = "mycountrymobile-api";

const createSmsOtpError = (
    message: string,
    statusCode = 422,
): Error & { statusCode: number } => {
    const error = new Error(message) as Error & { statusCode: number };
    error.statusCode = statusCode;
    return error;
};

const buildSmsOtpBlockedMessage = (retryAfterSeconds?: number | null) =>
    retryAfterSeconds && retryAfterSeconds > 0
        ? `Too many attempts. Please try again after ${retryAfterSeconds} seconds`
        : "Too many attempts. Please try again later";

const buildSmsOtpSecurityError = (result: any) => {
    const retryAfterSeconds =
        Number(result?.retryAfterSeconds || result?.activeBlock?.retry_after_seconds || 0) || null;

    return createSmsOtpError(
        result?.message || buildSmsOtpBlockedMessage(retryAfterSeconds),
        Number(result?.statusCode || result?.status || 429) || 429,
    );
};

const buildSmsOtpAlertContext = (
    clientIp: string,
    phone: string,
    payload?: Record<string, any>,
    user?: any,
    scopeCountry?: string | null,
) => ({
    scopeType: "ip",
    scopeValue: clientIp || phone || "unknown",
    scopeCountry: scopeCountry || null,
    userUuid: user?.uuid || null,
    companyUuid: user?.company_uuid || null,
    payload: {
        ip_address: clientIp,
        phone,
        ...(payload || {}),
    },
});

const checkSmsOtpActionBlock = async (ruleKey: string, context: any) => {
    const result = await AlertService.checkActionBlock(
        ruleKey,
        context,
    );

    if (result?.isBlocked) {
        throw buildSmsOtpSecurityError(result);
    }
};

const evaluateSmsOtpAction = async (ruleKey: string, context: any) => {
    const result = await AlertService.evaluateAction(
        ruleKey,
        context,
        SMS_SECURITY_SERVICE,
    );

    if (result?.actionTriggered) {
        throw buildSmsOtpSecurityError(result);
    }
};

const normalizeSmsOtpPhone = (phone: unknown): string => {
    const normalizedPhone = CommonHelper.sanitizePhoneNumber(String(phone || ""));

    if (!normalizedPhone) {
        throw createSmsOtpError("Invalid phone number");
    }

    return normalizedPhone;
};

const getCountryFromPhone = (phone: string): string | null => {
    try {
        const phoneUtil = PhoneNumberUtil.getInstance();
        const parsedNumber = phoneUtil.parseAndKeepRawInput(phone);
        return phoneUtil.getRegionCodeForNumber(parsedNumber) || null;
    } catch (_error) {
        return null;
    }
};

export class SmsController extends BaseController {
    public sendSms = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            let sms: ISmsRequest = request.body;
            const isMMS = sms?.isMMS === true;
            let formattedPhone: any = CommonHelper.sanitizePhoneNumber(sms?.to, false);
            const getToNumberData: any = await DidController.getToNumberData(formattedPhone);
            let regionCode: string | null = null;

            try {
                const phoneUtil = PhoneNumberUtil.getInstance();
                const number = phoneUtil.parseAndKeepRawInput(formattedPhone);
                regionCode = phoneUtil.getRegionCodeForNumber(number) || null;
            } catch (_) {
                regionCode = null;
            }

            const getCompany: any = await Company.findOne({
                where: { uuid: req?.company_uuid },
                attributes: [
                    "uuid",
                    "credits",
                    "amount",
                    "allow_sms_countries",
                    "free_sms",
                    "free_mms",
                    "db_name",
                    "plan_uuid",
                ],
            });
            if (!getCompany) {
                return response.status(422).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `Company not found`
                        },
                    }),
                );
            }

            /* Company > Messaging > "Allow SMS and MMS". Off means nobody here
               texts anyone outside the company, whatever screen they use. Unset,
               or unreadable, means yes - texting worked before the switch existed. */
            const messagingRule = await readCompanySection(String(getCompany.db_name || ""), getCompany.uuid, "company_messaging", req?.uuid);
            if (!smsAllowedFrom(messagingRule)) {
                return response.status(403).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: "Texting is switched off for your company. An administrator can turn it on under Company > Messaging.",
                        },
                    }),
                );
            }

            /* Somebody who texted STOP to this company gets nothing more, from
               any of its numbers, until they text START. The one exception is
               the STOP confirmation itself, which the inbound webhook sends
               through here with a flag no outside request can carry. */
            if (!(request as any).optoutConfirmation && (await isOptedOut(getCompany.uuid, sms?.to))) {
                return response.status(403).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: "This person has texted STOP to your company, so no more texts can be sent to them. They can text START to opt back in.",
                        },
                    }),
                );
            }

            /* Company > Messaging > "Allow texting from unregistered US numbers".
               Off (the default) means a text from a US number leaves only when
               the company's 10DLC brand is verified. Verified is checked live
               against the registry record the SMS service holds; a lookup that
               fails is logged and lets the text through, because refusing every
               US text over a lookup outage is the worse failure. Campaign-level
               registration is not checked here: no campaign is registered on
               the estate yet, so that test would stop all US texting today. */
            if (!unregisteredUsAllowedFrom(messagingRule) && regionOf(sms?.from) === "US") {
                let verified: boolean | null = null;
                try {
                    const brandResponse = await SmsApiService.callSmsApi("ten-dlc/brand-verified", "POST", {}, req);
                    const result = brandResponse?.data?.data?.result;
                    verified = typeof result?.verified === "boolean" ? result.verified : null;
                } catch (error: any) {
                    console.error("[SMS_10DLC] brand lookup failed, allowing the send:", error?.message || error);
                }
                if (verified === false) {
                    return response.status(403).send(
                        new ResponseModel({
                            success: false,
                            error: {
                                message: "This number is not registered for US business texting (10DLC), so the text was not sent. An administrator can register your brand under 10DLC Compliance, or allow texting from unregistered US numbers under Company > Messaging.",
                            },
                        }),
                    );
                }
            }

            const planRateCards = await Plan.findOne({
                where: { uuid: getCompany.plan_uuid },
                attributes: ["sms_rate_card_uuid", "mms_rate_card_uuid"],
            });
            const selectedRatecardUuid = isMMS ? planRateCards?.mms_rate_card_uuid : planRateCards?.sms_rate_card_uuid;

            if (!selectedRatecardUuid) {
                return response.status(422).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${isMMS ? "MMS" : "SMS"} rate card is not configured for the company plan.`
                        },
                    }),
                );
            }

            let queryOptions: any = {}
            const prefixValueArr = await CommonHelper.advanceNumberFilter(sms?.to)
            if (prefixValueArr.length > 0) {
                queryOptions.where = {
                    dialprefix: { [Op.in]: prefixValueArr }
                }
            }
            if (regionCode) {
                queryOptions.where = {
                    ...queryOptions.where,
                    alpha2code: regionCode,
                };
            }

            const smsRates = await SmsRate.findOne({
                where: {
                    ...queryOptions.where,
                    ratecard_uuid: selectedRatecardUuid,
                    service: isMMS ? "MMS" : "SMS",
                    status: "A",
                },
                attributes: [
                    "dialprefix",
                    "destination",
                    "rate",
                    "type",
                    "alpha2code",
                    "billingblock",
                    "progressiveblock",
                    "description",
                ],
                order: [
                    [fn("CHAR_LENGTH", col("dialprefix")), "DESC"],
                    ["rate", "DESC"],
                ],
            });
            const smsRate = Number(smsRates?.rate);
            if (!Number.isFinite(smsRate) || smsRate <= 0) {
                return response.status(422).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `No active ${isMMS ? "MMS" : "SMS"} rate was found for the destination.`,
                        },
                    }),
                );
            }

            const resolvedRegionCode = regionCode || smsRates?.alpha2code || null;
            const allowedSmsCountries = Array.isArray(getCompany.allow_sms_countries) ? getCompany.allow_sms_countries : [];
            const isSmsCountryAllowed = allowedSmsCountries.some((country: any) =>
                String(country?.country_code_iso2 ?? "").trim().toUpperCase() === String(resolvedRegionCode ?? "").trim().toUpperCase()
            );

            const segmentDetails = CommonHelper.calculateSegments(sms?.text);
            const messageSegments = isMMS ? 1 : Number(segmentDetails.segments || 1);
            const messageCost = CompanyUsageBillingHelper.normalizeCharge(smsRate * messageSegments);
            const hasEnoughCredits = isSmsCountryAllowed && Number(getCompany.credits || 0) >= messageCost;
            const hasEnoughWallet = Number(getCompany.amount || 0) >= messageCost;
            // plan-sms-allowance: free texts on the plan let the message go even with an empty wallet
            const hasAllowance = SmsAllowanceHelper.hasAllowance(getCompany, isMMS, isSmsCountryAllowed);

            if (!hasAllowance && !hasEnoughCredits && !hasEnoughWallet) {
                return response.status(422).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: isSmsCountryAllowed ? "Insufficient credits and wallet balance." : "Insufficient wallet balance.",
                        },
                    }),
                );
            }

            sms = {
                ...sms,
                to_tenant_uuid: getToNumberData?.tenant_uuid,
                to_user_uuid: getToNumberData?.user_uuid,
                sms_rate: smsRate,
                destination_country: resolvedRegionCode,
            };

            let contactResult: any;
            try {
                const contactApiResponse = await ContactApiService.callContactApi(
                    "contact/search",
                    "POST",
                    { phone: formattedPhone, company_uuid: getCompany?.uuid, db_name: getCompany?.db_name, type: "CONTACT" }
                );
                contactResult = contactApiResponse?.data?.data || contactApiResponse?.data?.data?.data || contactApiResponse.data?.data?.data?.result;
            } catch (error) {
                console.error("Error fetching contact data:", error);
            }

            sms.to_contact_name = `${contactResult?.firstName || ''} ${contactResult?.lastName || ''}`;
            sms.to_contact_id = contactResult?.contactUuid ?? null;

            if (sms?.api_key) { delete sms.api_key } // Deleting in case if the hit came from zapier webhook

            const smsApiResponse = await SmsApiService.callSmsApi(
                "sms/send-didww",
                "POST",
                sms,
                req,
            );

            return response.status(200).json(smsApiResponse.data);
        } catch (error: any) {
            if (error instanceof SmsApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    }),
                );
            } else {
                const requestedStatus = Number(error?.statusCode || 500);
                const statusCode = Number.isInteger(requestedStatus)
                    && requestedStatus >= 400
                    && requestedStatus <= 599
                    ? requestedStatus
                    : 500;
                return response.status(statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public sendOtp = async (request: Request, response: Response) => {
        try {
            const clientIp = await CommonHelper.getClientIp(request);
            const scopeCountry = await CommonHelper.getClientIpGeolocation(request, clientIp);
            const phone = normalizeSmsOtpPhone(request.body?.phone);
            const user: any = await User.findOne({
                where: {
                    phone,
                },
                attributes: [
                    "uuid",
                    "company_uuid",
                    "role",
                    "extension",
                    "caller_id",
                    "phone",
                ],
                raw: true,
            });

            if (!user) {
                throw createSmsOtpError("Phone number not registered");
            }

            const company: any = await Company.findOne({
                where: {
                    uuid: user?.company_uuid,
                },
                attributes: ["uuid", "country", "db_name"],
                raw: true,
            });
            const phoneCountry = getCountryFromPhone(phone);
            const securityContext = buildSmsOtpAlertContext(
                clientIp,
                phone,
                {
                    device_id: request.body?.device_id ?? null,
                    country: phoneCountry ?? request.body?.country ?? company?.country,
                    channel: "sms_send_otp",
                },
                user,
                scopeCountry,
            );

            await checkSmsOtpActionBlock(
                "otp_request_ip_velocity",
                securityContext,
            );
            await checkSmsOtpActionBlock(
                "user_login_failure_velocity",
                securityContext,
            );
            await evaluateSmsOtpAction(
                "otp_request_ip_velocity",
                securityContext,
            );
            await OtpCountryService.assertCountryAllowed(
                phoneCountry,
                request.body?.country,
                company?.country,
            );
            await SignupIdentityValidationService.assertOtpDestinationAllowed(phone);

            const otp = Math.floor(100000 + Math.random() * 900000).toString();
            const smsPayload: any = {
                to: phone,
                text: `Your MyCountryMobile OTP is ${otp}. It is valid for 10 minutes.`,
                direction: "OUTBOUND",
            };

            const smsApiResponse = await SmsApiService.callSmsApi(
                "sms/send-otp",
                "POST",
                smsPayload,
                {
                    ...user,
                    db_name: company?.db_name,
                },
            );

            return response.status(200).json(smsApiResponse.data);
        } catch (error: any) {
            const statusCode =
                error instanceof SmsApiError
                    ? error.statusCode
                    : Number(error?.statusCode || error?.status || 500);
            const message =
                statusCode === 500
                    ? `Internal server error: ${error?.message}`
                    : error?.message;

            return response.status(statusCode).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message,
                        ...(error instanceof SmsApiError ? { service: error?.service } : {}),
                    },
                }),
            );
        }
    };

    public sendSmsOmni = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            let sms: ISmsOmniRequest = request.body;
            let getToNumberData: any

            getToNumberData = await DidController.getOmniToNumberData(sms?.from);

            sms = {
                ...sms,
                to_tenant_uuid: getToNumberData?.tenant_uuid,
                to_user_uuid: getToNumberData?.user_uuid,
                token: getToNumberData?.token,
                number_app_id: getToNumberData?.number_app_id,
                tenant_uuid: getToNumberData?.tenant_uuid,
                user_uuid: getToNumberData?.user_uuid,
            };

            const smsApiResponse = await SmsApiService.callSmsApi(
                "sms/send-omni",
                "POST",
                sms, // Data if it's a POST request
                req,
            );

            return response.status(200).json(smsApiResponse.data);
        } catch (error: any) {
            if (error instanceof SmsApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public didSmsList = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            const listSms: any = request.body;
            if (listSms?.search) {
                listSms.search = CommonHelper.removeSpaces(listSms.search);
            }

            const smsApiResponse = await SmsApiService.callSmsApi(
                "sms/did-list",
                "POST",
                listSms, // Data if it's a POST request
                req,
            );

            return response.status(200).json(smsApiResponse.data);
        } catch (error: any) {
            if (error instanceof SmsApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public didOmniSmsList = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            const listSms: any = request.body;

            const smsApiResponse = await SmsApiService.callSmsApi(
                "sms/omni/did-list",
                "POST",
                listSms, // Data if it's a POST request
                req,
            );

            return response.status(200).json(smsApiResponse.data);
        } catch (error: any) {
            if (error instanceof SmsApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public smsList = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            const listSms: any = request.body;

            const smsApiResponse = await SmsApiService.callSmsApi(
                "sms/list",
                "POST",
                listSms, // Data if it's a POST request
                req,
            );

            return response.status(200).json(smsApiResponse.data);
        } catch (error: any) {
            if (error instanceof SmsApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public smsOmniList = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            const listSms: any = request.body;

            const smsApiResponse = await SmsApiService.callSmsApi(
                "sms/omni/list",
                "POST",
                listSms, // Data if it's a POST request
                req,
            );

            const responseData: any = smsApiResponse.data;
            const omniMessages: any[] = responseData?.data?.result;

            if (Array.isArray(omniMessages)) {
                const normalizeOmniNumber = (omniNumber: any): string => omniNumber === undefined || omniNumber === null
                    ? ""
                    : String(omniNumber).trim().replace(/[\s-]+/g, "");

                const getOmniNumbers = (message: any): string[] => {
                    const omniNumbers = [
                        message?.omni_number,
                        message?.omniNumber,
                        message?.omniChatId,
                        message?.response?.customData?.getOmniChannelDetails?.omni_number,
                        message?.response?.entry?.[0]?.changes?.[0]?.value?.metadata?.display_phone_number,
                        message?.response?.businessId,
                        message?.response?.entry?.[0]?.id,
                    ].map(normalizeOmniNumber).filter((omniNumber) => omniNumber.length > 0);

                    return [...new Set(omniNumbers)];
                };

                const omniNumbers = [...new Set(omniMessages.flatMap(getOmniNumbers))];

                const omniChannels = omniNumbers.length
                    ? await OmniChannel.findAll({
                        where: {
                            company_uuid: req.company_uuid,
                            omni_number: { [Op.in]: omniNumbers },
                        },
                        attributes: ["omni_number", "error_code", "error_message"],
                        raw: true,
                    })
                    : [];

                const channelErrors = new Map(
                    omniChannels.map((channel: any) => [
                        normalizeOmniNumber(channel.omni_number),
                        {
                            error_code: channel.error_code,
                            error_message: channel.error_message,
                        },
                    ]),
                );

                responseData.data.result = omniMessages.map((message) => {
                    const channelError = getOmniNumbers(message).map((omniNumber) => channelErrors.get(omniNumber)).find(Boolean);

                    return {
                        ...message,
                        error_code: channelError?.error_code ?? null,
                        error_message: channelError?.error_message ?? null,
                    };
                });
            }

            return response.status(200).json(responseData);
        } catch (error: any) {
            if (error instanceof SmsApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public deleteSMSHistory = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            const requestData: ISmsDeleteHistoryRequest = request.body;

            const smsApiResponse = await SmsApiService.callSmsApi(
                "sms/delete-history",
                "DELETE",
                requestData, // Data if it's a POST request
                req,
            );

            return response.status(200).json(smsApiResponse.data);
        } catch (error: any) {
            if (error instanceof SmsApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public getInboundSms = async (request: Request, response: Response) => {
        try {
            const decodedData: any = request.body;
            decodedData.SMS_ID = await CommonHelper.generateUniqueTimeString();
            const getInboundSmsData: any = await AuthController.getInboundSmsData(decodedData);
            decodedData.customData = getInboundSmsData;
            const source = decodedData?.SMS_SRC_ADDR;
            const getFromNumberData: any = await DidController.getToNumberData(source);
            decodedData.customData.from_tenant_uuid = getFromNumberData?.tenant_uuid;
            decodedData.customData.from_user_uuid = getFromNumberData?.user_uuid;
            decodedData.customData.from_user_profile = getFromNumberData?.user_profile;

            /* STOP / START are recorded before anything else, whatever the
               company's texting switch says: an opt-out is the customer's
               decision, not the company's. */
            const owner: any = decodedData?.customData?.getUser;
            const companyUuid = String(owner?.company_uuid || "");
            const keyword = classifyKeyword(decodedData?.SMS_TEXT);
            if (companyUuid && (keyword === "stop" || keyword === "start")) {
                await recordKeyword(companyUuid, decodedData?.SMS_DST_ADDR, decodedData?.SMS_SRC_ADDR, keyword, decodedData?.SMS_TEXT);
            }

            /* Company > Messaging > "Allow SMS and MMS" off: the text is not
               delivered to anybody's inbox and nothing is sent back. The raw
               payload is already kept in the webhooks table by
               getInboundSmsData, and this log line says what happened to it.
               Unset or unreadable means deliver, as it always did. */
            const dbName = companyUuid ? await dbNameForCompany(companyUuid) : "";
            const messaging = dbName ? await readCompanySection(dbName, companyUuid, "company_messaging", String(owner?.uuid || "")) : null;
            if (!smsAllowedFrom(messaging)) {
                console.warn(`[SMS_OFF] inbound dropped: texting is off for company=${companyUuid} from=${decodedData?.SMS_SRC_ADDR} to=${decodedData?.SMS_DST_ADDR} keyword=${keyword || "none"}`);
                return response.status(200).json({ decodedData: decodedData, dropped: true, reason: "texting_off" });
            }

            /* The SMS service opens the company's own database to store the
               text (X-db-name header, built from user.db_name). The owner
               record from getInboundSmsData carries the domain but not the
               database name, so every inbound was answered 422 "Tenant ID
               missing in user" before this line. */
            if (owner && !owner.db_name && dbName) owner.db_name = dbName;

            /* Directory > Blocked: a text from a blocked sender is not
               delivered. The carrier is answered 200 (a refusal would only
               make it retry), the raw payload stays in the webhooks table,
               and the block's counter goes up so the screen can say so.
               STOP/START above are still honoured first. */
            const block = dbName ? await blockFor(dbName, companyUuid, decodedData?.SMS_SRC_ADDR, String(owner?.uuid || ""), decodedData?.SMS_DST_ADDR) : null;
            if (block) {
                console.warn(`[SMS_BLOCKED] inbound dropped: sender is blocked company=${companyUuid} from=${decodedData?.SMS_SRC_ADDR} to=${decodedData?.SMS_DST_ADDR} block=${block?._id} kind=${block?.kind} line=${block?.line}`);
                return response.status(200).json({ decodedData: decodedData, dropped: true, reason: "blocked" });
            }

            /* MCM_PERSON_NOTIFY_V1: the number owner's own "SMS Notifications"
               choices are delivered by notifyInboundSms below, after the
               carrier has been answered and never in its way. sms-api's own
               attempt reads getUser.settings.notification_settings - the
               pre-3-Sep wrapped shape - so for a flat column it posted
               notification-api an undefined block (400) and for a wrapped one
               an e-mail with no content. It is handed an all-off block here so
               the person is told exactly once. */
            const smsOwnerForNotify: any = owner ? { ...((owner as any).dataValues || owner) } : null;
            if (owner) {
                (owner as any).settings = { notification_settings: { sms: { email: false, socket: false, sms: false, push: false } } };
            }
            const smsApiResponse = await SmsApiService.callSmsApi(
                "webhook/sms/inbound-sms-didww",
                "POST",
                decodedData, // Data if it's a POST request
                decodedData.customData.getUser,
            );
            if (smsOwnerForNotify) {
                SmsController.notifyInboundSms(smsOwnerForNotify, decodedData, dbName).catch((error: any) => {
                    console.error("[SMS_NOTIFY] failed:", error?.message || error);
                });
            }

            /* STOP / START / HELP: answer with the standard line, or with the
               HELP reply the company wrote down under Company > Messaging.
               After the carrier has been answered, and never in its way - a
               failure here is logged and that is all. */
            if (keyword) {
                this.keywordAutoReply(decodedData, keyword, messaging).catch((error: any) => {
                    console.error("[SMS_KEYWORD] auto-reply failed:", error?.message || error);
                });
            }

            return response.status(200).json({ decodedData: decodedData });
        } catch (error: any) {
            if (error instanceof SmsApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    /* A keyword auto-reply is an ordinary outbound text from the number that
       was texted, sent as its owner: same rate card, same credit check, same
       country rule and same 10DLC rule as a text typed in the Inbox, so it is
       billed and logged like any message. One reply per sender per keyword
       per hour. HELP uses the company's saved text and stays silent when
       there is none; STOP and START use the standard confirmation lines. */
    public keywordAutoReply = async (decodedData: any, keyword: "stop" | "start" | "help", messaging: any): Promise<void> => {
        const owner: any = decodedData?.customData?.getUser;
        const companyUuid = String(owner?.company_uuid || "");
        if (!owner?.uuid || !companyUuid) return;
        const from = String(decodedData?.SMS_DST_ADDR || "").trim();
        const to = String(decodedData?.SMS_SRC_ADDR || "").trim();
        if (!from || !to) return;
        const text = keyword === "stop" ? STOP_REPLY : keyword === "start" ? START_REPLY : helpReplyFrom(messaging);
        if (!text) {
            console.warn(`[SMS_KEYWORD] help from ${to} to ${from}: no HELP reply saved under Company > Messaging, nothing sent`);
            return;
        }
        if (!(await replyAllowedOnce(companyUuid, from, to, keyword))) {
            console.warn(`[SMS_KEYWORD] ${keyword} from ${to} to ${from}: already answered within the hour, nothing sent`);
            return;
        }
        const dbName = await dbNameForCompany(companyUuid);
        if (!dbName) return;
        const fakeRequest: any = {
            auth: { ...(owner?.dataValues || owner), company_uuid: companyUuid, db_name: dbName },
            body: { from, to, text, direction: "Outbound" },
            headers: {},
            optoutConfirmation: keyword === "stop",
        };
        let status = 200;
        let body: any = null;
        const fakeResponse: any = {
            status(code: number) { status = code; return this; },
            send(payload: any) { body = payload; return this; },
            json(payload: any) { body = payload; return this; },
        };
        await this.sendSms(fakeRequest, fakeResponse);
        const failed = status >= 400 || body?.success === false;
        console.warn(`[SMS_KEYWORD] ${keyword} ${failed ? "reply refused" : "replied"} from=${from} to=${to} status=${status}${failed ? " reason=" + JSON.stringify(body?.error?.message || body?.message || "") : ""}`);
    };

    public sendVoicemail = async (request: Request, response: Response) => {
        try {
            const requestedData: ISendVoicemailData = request.body;
            const { default: UserController } = await import("./UserController");
            const getSendVoicemailData = await UserController.getSendVoicemailData(requestedData);

            const tenantApiResponse = await TenantApiService.callTenantApi(
                "NO_DB",
                "webhook/send-voicemail",
                "POST",
                { users: getSendVoicemailData, data: requestedData }, // Data if it's a POST request
            );
            const tenantVoicemailResults = tenantApiResponse?.data?.data?.result;
            if (tenantVoicemailResults == null || (Array.isArray(tenantVoicemailResults) && tenantVoicemailResults.length === 0)) {
                return response.status(200).json(tenantApiResponse.data);
            }

            for (const [index, user] of getSendVoicemailData.entries()) {
                const extension = String(user?.extension || "").trim();
                const callHistoryCount = tenantVoicemailResults[index];
                const socketData = {
                    domain: user?.domain || "",
                    type: requestedData?.type || "",
                    value: requestedData?.value || "",
                    from: requestedData?.from?.trim() || "",
                    name: requestedData?.name || "",
                    didNumber: requestedData?.didNumber?.trim() || "",
                    didName: requestedData?.didName || "",
                    time: requestedData?.time || "",
                    duration: requestedData?.duration || "",
                    vmFile: requestedData?.vmfile || "",
                    accountCode: user?.uuid || "",
                    tenant_uuid: user?.company_uuid || "",
                    extension,
                    call_id: requestedData?.callID || "",
                    count: callHistoryCount,
                    persist: true,
                };

                let notificationPayloadData: any = {
                    type: "voicemail",
                    email_notification: null,
                    // email_notification: {
                    //     subject: `New Voicemail`,
                    //     body: "SEND_VOICEMAIL_NOTIFICATION",
                    //     template: true,
                    //     data: {
                    //         name: user?.name,
                    //         number: requestedData?.from?.trim(),
                    //         current_date: moment().format("YYYY-MM-DD"),
                    //         voicemail_url: `${process.env.MAIN_API_URL}/api/media/${user?.company_uuid}/recording/${requestedData?.vmfile}`,
                    //     },
                    // },
                    socket_notification: {
                        service_type: "SOCKET",
                        data: socketData,
                    },
                    sms_notification: null,
                };

                SmsController.sendNotification(
                    notificationPayloadData,
                    user?.email,
                    null,
                    request,
                    user?.company_uuid ?? null,
                ).catch((err: any) => {
                    console.error("SmsController ~ sendVoicemail ~ err:", err);
                });
            }

            return response.status(200).json(tenantApiResponse.data);
        } catch (error: any) {
            if (error instanceof TenantApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public smsLogs = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            let sms: ISmsOmniRequest = request.body;

            const smsApiResponse = await SmsApiService.callSmsApi(
                "sms/logs",
                "POST",
                sms, // Data if it's a POST request
                req,
            );

            return response.status(200).json(smsApiResponse.data);
        } catch (error: any) {
            if (error instanceof SmsApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public smsGraph = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            let sms: any = request.body;

            const smsApiResponse = await SmsApiService.callSmsApi(
                "sms/graph",
                "POST",
                sms, // Data if it's a POST request
                req,
            );

            return response.status(200).json(smsApiResponse.data);
        } catch (error: any) {
            if (error instanceof SmsApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public missedCallNotification = async (request: Request, response: Response) => {
        try {
            const responseData: any[] = [];
            const requestedData: ISendVoicemailData = request.body;
            const { default: UserController } = await import("./UserController");
            const getMissedCallNotificationData = await UserController.getMissedCallNotificationData(requestedData);

            if (getMissedCallNotificationData && getMissedCallNotificationData?.length > 0) {
                for (const user of getMissedCallNotificationData) {
                    const domain = (user?.dataValues?.domain) ? user?.dataValues?.domain : user?.domain;

                    const socketData = {
                        domain: (domain) ? domain : '',
                        type: (requestedData?.type) ? requestedData?.type : '', // missedcall
                        value: (requestedData?.value) ? requestedData?.value : '',
                        from: (requestedData?.from?.trim()) ? requestedData?.from?.trim() : '',
                        name: (requestedData?.name) ? requestedData?.name : '',
                        didNumber: (requestedData?.didNumber?.trim()) ? requestedData?.didNumber?.trim() : '',
                        didName: (requestedData?.didName) ? requestedData?.didName : '',
                        time: (requestedData?.time) ? requestedData?.time : '',
                        duration: (requestedData?.duration) ? requestedData?.duration : '',
                        vmFile: (requestedData?.vmfile) ? requestedData?.vmfile : '',
                        accountCode: (user?.uuid) ? user?.uuid : '',
                        tenant_uuid: (user?.company_uuid) ? user?.company_uuid : '',
                        extension: (user?.extension) ? user?.extension : '',
                        call_id: (requestedData?.callID) ? requestedData?.callID : '',
                        persist: true,
                    };

                    const notificationPayload = {
                        type: "missed",
                        email_notification: {
                            subject: "Missed Call",
                            body: "MISSED_CALL_NOTIFICATION",
                            template: true,
                            data: {
                                subject: `Missed Call from ${requestedData?.from?.trim()}`,
                                name: user?.name,
                                number: requestedData?.from?.trim(),
                                current_date: moment().format("YYYY-MM-DD"),
                            },
                        },
                        socket_notification: {
                            service_type: "SOCKET",
                            data: socketData,
                        },
                        sms_notification: {
                            service_type: "DIDWW",
                            data: {
                                to: user?.phone,
                                body: `You have received a missed call from ${requestedData?.from?.trim()}`,
                            },
                        },
                        device_notification: {
                            service_type: "FIREBASE",
                            data: user,
                        },
                    };

                    SmsController.sendNotification(notificationPayload, user?.email, null, request, user?.company_uuid ?? null).catch((error: any) => {
                        console.error("Background notification failed #missedCallNotification:", error);
                    });
                }
            }

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: "Success",
                        result: responseData
                    },
                }),
            );
        } catch (error: any) {
            if (error instanceof NotificationApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    })
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public saveWebhookResponse = async (request: Request, response: Response) => {
        try {

            const decodedData = request?.body;
            const challenge = request?.query?.["hub.challenge"] || {};
            await Webhook.create({ response: JSON.stringify(decodedData) });

            // return response.status(200).send(decodedData);
            //return response.status(200).send(challenge);

            let smsApiResponse: any = {};
            let serviceType: any = request?.query?.["serviceType"];
            let businessId: any;
            if (serviceType?.includes('telegram')) {
                const [service_type, id] = serviceType.split(':');
                serviceType = service_type;
                businessId = id.trim();
            }
            // let serviceType = request.query.["serviceType"].includes('telegram')
            if (serviceType === "telegram") {
                const type: string = (decodedData?.message?.text) ? 'Inbound' : 'Outbound';
                if (type == 'Inbound') {
                    decodedData.omniChannelType = 'telegram';
                    decodedData.businessId = businessId;
                    const fromNumber: string = businessId;

                    const getOmniInboundSmsData: any = await AuthController.getOmniInboundSmsData(decodedData);
                    decodedData.customData = getOmniInboundSmsData;
                    const getFromNumberData: any = await DidController.getOmniToNumberData(fromNumber);
                    decodedData.customData.from_tenant_uuid = getFromNumberData?.tenant_uuid;
                    decodedData.customData.from_user_uuid = getFromNumberData?.user_uuid;
                    decodedData.customData.type = decodedData.omniChannelType;

                } else {
                    return response.status(200).send(decodedData);
                }
            }

            if (decodedData?.object === "whatsapp_business_account") {
                const fromDidNumber: string = `${CommonHelper.sanitizePhoneNumber(decodedData?.entry?.[0]?.changes?.[0]?.value?.metadata?.display_phone_number, false)}`;
                const type: string = (decodedData?.entry?.[0]?.changes?.[0]?.value?.messages) ? 'Inbound' : 'Outbound';
                if (type == 'Inbound') {
                    decodedData.omniChannelType = 'whatsapp';
                    const fromNumber = `${CommonHelper.sanitizePhoneNumber(decodedData?.entry?.[0]?.changes?.[0]?.value?.metadata?.display_phone_number, false)}`;
                    const getOmniInboundSmsData: any = await AuthController.getOmniInboundSmsData(decodedData);
                    decodedData.customData = getOmniInboundSmsData;
                    const getFromNumberData: any = await DidController.getOmniToNumberData(fromNumber);
                    decodedData.customData.from_tenant_uuid = getFromNumberData?.tenant_uuid;
                    decodedData.customData.from_user_uuid = getFromNumberData?.user_uuid;
                    decodedData.customData.type = decodedData.omniChannelType;
                } else {
                    return response.status(200).send(challenge);
                }
            }
            if (decodedData?.object === "page") {


                const type: string = (decodedData?.entry?.[0].messaging[0].message?.text) ? 'Inbound' : 'Outbound';

                if (type == 'Inbound') {
                    decodedData.omniChannelType = 'facebook';
                    const fromNumber: string = decodedData?.entry?.[0]?.id;//Facebook Page ID
                    const getOmniInboundSmsData: any = await AuthController.getOmniInboundSmsData(decodedData);

                    decodedData.customData = getOmniInboundSmsData;
                    const getFromNumberData: any = await DidController.getOmniToNumberData(fromNumber);
                    decodedData.customData.from_tenant_uuid = getFromNumberData?.tenant_uuid;
                    decodedData.customData.from_user_uuid = getFromNumberData?.user_uuid;
                    decodedData.customData.type = decodedData.omniChannelType;
                } else {
                    return response.status(200).send(decodedData);
                }
            }

            if (decodedData?.object === "instagram") {

                const type: string = (decodedData?.entry?.[0].messaging[0].message?.text) ? 'Inbound' : 'Outbound';

                if (type == 'Inbound') {
                    decodedData.omniChannelType = 'instagram';
                    const fromNumber: string = decodedData?.entry?.[0]?.id;//Facebook Page ID
                    const getOmniInboundSmsData: any = await AuthController.getOmniInboundSmsData(decodedData);

                    decodedData.customData = getOmniInboundSmsData;
                    const getFromNumberData: any = await DidController.getOmniToNumberData(fromNumber);
                    decodedData.customData.from_tenant_uuid = getFromNumberData?.tenant_uuid;
                    decodedData.customData.from_user_uuid = getFromNumberData?.user_uuid;
                    decodedData.customData.type = decodedData.omniChannelType;

                }
            }

            if (decodedData?.customData?.getUser && decodedData?.customData?.from_tenant_uuid && decodedData?.customData?.from_user_uuid) {

                smsApiResponse = await SmsApiService.callSmsApi(
                    "webhook/omni-channel/inbound",
                    "POST",
                    decodedData, // Data if it's a POST request
                    decodedData.customData.getUser,
                );

                return response.status(200).json(smsApiResponse.data);
            } else {
                return response.status(200).json({ message: "No Data found" });
            }

        } catch (error: any) {
            if (error instanceof SmsApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    }

    public webhookFax = async (request: Request, response: Response) => {
        try {
            const decodedData = request?.body;
            await Webhook.create({ response: JSON.stringify(decodedData) });
            return response.status(200).send(decodedData);
        } catch (error: any) {
            console.error("SmsController ~ error ~ webhookFax:", error);
            return response.status(500).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message: `${error?.message}`,
                    }
                }),
            );
        }
    }

    public webhookFaxFailover = async (request: Request, response: Response) => {
        try {
            const decodedData = request?.body;
            await Webhook.create({ response: JSON.stringify(decodedData) });
            return response.status(200).send(decodedData);
        } catch (error: any) {
            console.error("SmsController ~ error ~ webhookFaxFailover:", error);
            return response.status(500).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message: `${error?.message}`,
                    }
                }),
            );
        }
    }

    public addOmniChannelSetting = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            const requestData: IAddOmniChannelSettingData = request.body;

            const omniSettingExist = await OmniChannelSetting.findOne({
                where: {
                    user_uuid: req?.uuid,
                    company_uuid: req?.company_uuid,
                    site_uuid: req?.site_uuid,
                }
            });

            if (omniSettingExist) {
                omniSettingExist.channel_setting = requestData?.channel_setting;
                await omniSettingExist.save();
            } else {
                await OmniChannelSetting.create({
                    company_uuid: req?.company_uuid,
                    site_uuid: req?.site_uuid,
                    user_uuid: req?.uuid,
                    channel_setting: requestData?.channel_setting
                })
            }

            return response.status(200).send(
                new ResponseModel({
                    success: true,
                    data: {
                        message: "Success",
                    },
                }),
            );
        } catch (error: any) {
            if (error instanceof SmsApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public async getOmniSetting(req: IRequest, res: Response) {
        const { company_uuid, uuid, site_uuid } = req.auth as IAuth;
        const {
            length = "25",
            page = "1",
            search = null,
            sort_col = "id",
            sort_dir = "DESC",
        } = req.body as Record<string, string | undefined>;

        const limit = parseInt(length, 25) || 25;
        const offset = (parseInt(page, 25) - 1) * limit;

        // Build query options
        const queryOptions = {
            where: {
                company_uuid,
                ...(search && {
                    name: { [Op.like]: `%${search}%` }, // Assuming `name` is a searchable column
                }),
            },
            limit,
            offset,
            order: sort_col ? [[sort_col, sort_dir]] : [],
            attributes: {
                exclude: ["company_uuid"], // Exclude company_uuid from the result
            },
        } as IQuery;

        // Execute query

        const sites = await OmniChannelSetting.findAndCountAll(queryOptions);

        // Return the result
        return res.status(200).send(
            new ResponseModel({
                success: true,
                ...({
                    message: "Success",
                    data: await paginate(req, sites, { limit, page: parseInt(page) })
                }),
            }),
        );
    }

    public async getOmniList(req: IRequest, res: Response) {
        const { company_uuid, uuid, site_uuid } = req.auth as IAuth;
        const {
            length = "25",
            page = "1",
            search = null,
            sort_col = "id",
            sort_dir = "DESC",
        } = req.body as Record<string, string | undefined>;

        const limit = parseInt(length, 25) || 25;
        const offset = (parseInt(page, 25) - 1) * limit;

        // Build query options
        const queryOptions = {
            where: {
                //company_uuid,
                ...(search && {
                    name: { [Op.like]: `%${search}%` }, // Assuming `name` is a searchable column
                }),
            },
            limit,
            offset,
            order: sort_col ? [[sort_col, sort_dir]] : [],
            attributes: ["uuid", "name", "omni_number", "username", "type", "company_uuid", "site_uuid", "number_app_id", "waba_id", "verified_name"], // Exclude company_uuid from the result

        } as IQuery;

        // Execute query

        const sites = await OmniChannel.findAndCountAll(queryOptions);
        const rows = sites.rows.map((row: any) => {
            const channel = row.toJSON();
            if (String(channel.type || "").toLowerCase() === "whatsapp") {
                channel.number_app_id = channel.waba_id;
            }
            return channel;
        });

        // Return the result
        return res.status(200).send(
            new ResponseModel({
                success: true,
                ...({
                    message: "Success",
                    data: await paginate(
                        req,
                        { count: sites.count, rows },
                        { limit, page: parseInt(page) }
                    )
                }),
            }),
        );
    }

    public static buildOrganisationAssetUrl(storedPath: string | null | undefined): string | null {
        const normalizedPath = String(storedPath ?? "").trim();
        if (!normalizedPath) {
            return null;
        }

        return `${process.env.API_URL}/${normalizedPath}`;
    }

    /* MCM_PERSON_NOTIFY_V1: tell the number's owner a text arrived, by their own
       My Account > Notifications > "SMS Notifications" choices: e-mail (from, to,
       the first 160 characters), in-app, mobile. The page keeps the "text me
       about a text" toggle disabled for this event, so sms is never asked for. */
    public static notifyInboundSms = async (owner: any, decodedData: any, dbName: string): Promise<string> => {
        const from = String(decodedData?.SMS_SRC_ADDR || "").trim();
        const to = String(decodedData?.SMS_DST_ADDR || "").trim();
        const text = String(decodedData?.SMS_TEXT || "");
        const extension = String(owner?.extension || "").trim();
        const companyUuid = String(owner?.company_uuid || "");
        const notes: string[] = [];
        const devices = Array.isArray(owner?.devices)
            ? owner.devices.map((d: any) => (d && d.dataValues) ? d.dataValues : d).filter((d: any) => d && d.device_token) : [];
        const choice = personNotify.personChoice(owner?.notification_settings, "sms");
        const plan = personNotify.deliveryPlan(choice, { email: owner?.email, extension, accountPhone: "", hasDevice: devices.length > 0 });
        plan.sms = false; // never text a person about a text
        let companyName = "";
        try {
            const company: any = await Company.findOne({ where: { uuid: companyUuid }, attributes: ["uuid", "name", "db_name"] });
            companyName = String(company?.name || "");
            if (!dbName) dbName = String(company?.db_name || "");
        } catch (e: any) { notes.push(`company lookup failed: ${e.message}`); }
        const domain = String(owner?.domain || personNotify.tenantDomain(dbName) || "");
        const name = `${owner?.first_name || ""} ${owner?.last_name || ""}`.trim() || "there";
        const portal = String(process.env.PORTAL_URL || "https://unified.mycountrymobile.com").replace(/\/+$/, "");
        const snippet = personNotify.preview(text, 160);
        const html = [
            `<div style="font-family:system-ui,sans-serif;font-size:15px;color:#1B2430">`,
            `<p>Hi ${personNotify.escapeHtml(name)}, you have a new text message.</p>`,
            `<table style="border-collapse:collapse"><tr><td style="padding:2px 12px 2px 0"><b>From</b></td><td>${personNotify.escapeHtml(from || "unknown")}</td></tr>`,
            `<tr><td style="padding:2px 12px 2px 0"><b>To</b></td><td>${personNotify.escapeHtml(to)}</td></tr>`,
            `<tr><td style="padding:2px 12px 2px 0"><b>Received</b></td><td>${personNotify.escapeHtml(new Date().toUTCString())}</td></tr></table>`,
            `<p style="white-space:pre-wrap;border-left:3px solid #1F3A5F;padding:8px 12px;margin:12px 0">${personNotify.escapeHtml(snippet || "(no text)")}</p>`,
            `<p><a href="${portal}/messenger">Reply in the portal</a> (Messages).</p>`,
            `<p style="color:#5A6572;font-size:13px">${personNotify.escapeHtml(companyName)} &middot; My Country Mobile</p>`,
            `</div>`,
        ].join("");
        const sent = await personNotify.sendPersonNotification({
            type: "sms",
            plan,
            to: String(owner?.email || "").trim(),
            companyUuid,
            email: { subject: `New text message from ${from || "unknown"}`, html },
            socket: personNotify.socketData({
                type: "sms", domain, extension, from: from || "unknown", did: to, time: new Date().toISOString(),
                userUuid: owner?.uuid, companyUuid, message: snippet,
            }),
            push: { title: `Text from ${from || "unknown"}`, body: snippet || "(no text)", user: { uuid: owner?.uuid, devices } },
        });
        notes.push(`person's choice: ${choice.saved ? "saved" : "default"}`);
        if (plan.why?.length) notes.push(...plan.why);
        console.log(`[SMS_NOTIFY] inbound to=${to} ext=${extension || "?"} from=${from || "unknown"} ${sent}${notes.length ? " (" + notes.join("; ") + ")" : ""}`);
        return sent;
    };

    public static async sendNotificationByWebsiteUuid(requestedData: any, email: string, website_uuid: string | null | undefined, res: any = null, req: any = null): Promise<any> {
        try {
            const normalizedWebsiteUuid = String(website_uuid ?? "").trim();
            if (!normalizedWebsiteUuid) {
                throw new Error("website_uuid is required to send notification.");
            }

            const websiteSettings: any = await WebsiteSettings.findOne({
                attributes: [
                    "uuid",
                    "domain",
                    "email_provider",
                    "sendgrid_api_key",
                    "username",
                    "password",
                    "sender_email",
                    "no_reply_email",
                    "large_logo",
                    "copyrights",
                    "address",
                    "regards",
                    "invoice_email",
                    "primary_color",
                    "secondary_color",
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
                ],
                where: {
                    uuid: normalizedWebsiteUuid,
                },
            });

            if (!websiteSettings) {
                throw new Error(`Website settings not found for website_uuid ${normalizedWebsiteUuid}.`);
            }

            const company = await Company.findOne({
                attributes: ["uuid", "name"],
                where: {
                    website_uuid: normalizedWebsiteUuid,
                },
            });
            const getWebsiteUrl = company?.uuid ? await CommonHelper.getWebsiteUrl(company.uuid) : "";

            const notification_settings: any = {};
            notification_settings[requestedData.type] = {
                email: requestedData?.email_notification ? true : false,
                socket: requestedData?.socket_notification ? true : false,
                sms: requestedData?.sms_notification ? true : false,
                push: requestedData?.push_notification ? true : false,
            };

            const smtpDetails = {
                username: websiteSettings.username ?? null,
                password: websiteSettings.password ? await CommonHelper.decrypt(websiteSettings.password) : null,
                sender_email: websiteSettings.sender_email ?? null,
                no_reply_email: websiteSettings.no_reply_email ?? null,
            };

            const sendgridDetails = {
                sendgrid_api_key: websiteSettings.sendgrid_api_key ? await CommonHelper.decrypt(websiteSettings.sendgrid_api_key) : null,
                sender_email: websiteSettings.sender_email ?? null,
                no_reply_email: websiteSettings.no_reply_email ?? null,
            };

            const emailProvider = websiteSettings.email_provider === "SMTP" ? "SMTP" : "SENDGRID";

            const defaultLogoUrl = SmsController.buildOrganisationAssetUrl(websiteSettings?.large_logo) ?? "";
            const requestedIp = req ? await CommonHelper.getClientIp(req) : null;
            const ipGeolocation = req ? await CommonHelper.getClientIpGeolocation(req, requestedIp) : null;
            const emailNotificationData = {
                ...(requestedData?.email_notification?.data ?? {}),
                to_email: email,
                logo_url: defaultLogoUrl || "",
                website_url: getWebsiteUrl,
                year: new Date().getFullYear(),
                project_name: websiteSettings?.regards,
                company_name: company?.name ?? null,
                copyrights: websiteSettings?.copyrights,
                address: websiteSettings?.address,
                location: websiteSettings?.location ?? "United States",
                invoice_email: websiteSettings?.invoice_email ?? null,
                // support_email: websiteSettings?.domain == "acepeak.com" ? "support@acepeak.com" : "support@mycountrymobile.com",
                support_email: websiteSettings?.invoice_email,
                primary_color: websiteSettings?.primary_color ?? null,
                secondary_color: websiteSettings?.secondary_color ?? null,
                facebook_link: websiteSettings?.facebook_link ?? null,
                facebook_logo: SmsController.buildOrganisationAssetUrl(websiteSettings?.facebook_logo),
                linkedin_link: websiteSettings?.linkedin_link ?? null,
                linkedin_logo: SmsController.buildOrganisationAssetUrl(websiteSettings?.linkedin_logo),
                twitter_link: websiteSettings?.twitter_link ?? null,
                twitter_logo: SmsController.buildOrganisationAssetUrl(websiteSettings?.twitter_logo),
                youtube_link: websiteSettings?.youtube_link ?? null,
                youtube_logo: SmsController.buildOrganisationAssetUrl(websiteSettings?.youtube_logo),
                app_store_link: websiteSettings?.app_store_link ?? null,
                app_store_logo: SmsController.buildOrganisationAssetUrl(websiteSettings?.app_store_logo),
                google_play_link: websiteSettings?.google_play_link ?? null,
                google_play_logo: SmsController.buildOrganisationAssetUrl(websiteSettings?.google_play_logo),
                requested_ip: requestedIp,
                ip_geolocation: ipGeolocation ?? "Unknown",
            };

            const notificationPayload = {
                type: requestedData?.type,
                email_notification: {
                    service_type: emailProvider,
                    data: {
                        to: email,
                        subject: requestedData?.email_notification?.subject,
                        body: requestedData?.email_notification?.body,
                        template: requestedData?.email_notification?.template,
                        data: emailNotificationData,
                        template_folder: "UCAAS",
                        smtp_details: smtpDetails,
                        sendgrid_details: sendgridDetails,
                    },
                },
                socket_notification: {
                    service_type: "SOCKET",
                    data: requestedData?.socket_notification?.data,
                },
                sms_notification: {
                    service_type: "DIDWW",
                    data: {
                        to: null,
                        body: requestedData?.sms_notification?.data?.body ?? null,
                    },
                },
            };

            const finalNotificationPayload = {
                notification_payload: notificationPayload,
                notification_settings,
            };


            const notificationApiResponse = await NotificationApiService.callNotificationApi(
                "notification/send",
                "POST",
                finalNotificationPayload,
            );

            return notificationApiResponse?.data?.data?.result;
        } catch (error: any) {
            console.error("SmsController.sendNotificationByWebsiteUuid failed:", error);
            if (res) {
                if (error instanceof NotificationApiError) {
                    return res.status(error.statusCode).send(
                        new ResponseModel({
                            success: false,
                            error: {
                                message: error?.message,
                                service: error?.service,
                            },
                        }),
                    );
                }

                return res.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    }

    public static async sendNotification(requestedData: any, email: string, res: any = null, req: any = null, company_uuid: string | null = null): Promise<any> {
        try {
            const normalizedEmail = String(email ?? "").trim();
            const normalizedCompanyUuid = String(company_uuid ?? "").trim();
            const websiteSettingsAttributes = [
                "uuid",
                "domain",
                "email_provider",
                "sendgrid_api_key",
                "username",
                "password",
                "sender_email",
                "no_reply_email",
                "large_logo",
                "copyrights",
                "address",
                "regards",
                "invoice_email",
                "primary_color",
                "secondary_color",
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

            const userWhere: any = {
                email: normalizedEmail,
            };
            if (normalizedCompanyUuid) {
                userWhere.company_uuid = normalizedCompanyUuid;
            }

            let user: any = await User.findOne({
                attributes: [
                    "uuid",
                    "company_uuid",
                    "site_uuid",
                    "role",
                    "role_uuid",
                    "first_name",
                    "last_name",
                    "email",
                    "phone",
                    "caller_id",
                    "extension",
                    "notification_settings",
                    "settings",
                    "status",
                    "holiday_start_date",
                    "holiday_end_date",
                    "created_at",
                ],
                include: [
                    {
                        model: DeviceSecurity,
                        as: "devices",
                        required: false,
                        attributes: [
                            "uuid",
                            "company_uuid",
                            "user_uuid",
                            "extension",
                            "device_id",
                            "device_token",
                            "device_type",
                            "device_token_voip",
                            "created_at",
                        ],
                    },
                    {
                        model: Company,
                        as: "company",
                        required: false,
                        attributes: ["uuid", "website_uuid", "name"],
                        include: [
                            {
                                model: WebsiteSettings,
                                as: "websiteSettings",
                                required: false,
                                attributes: websiteSettingsAttributes,
                            },
                        ],
                    },
                ],
                where: userWhere,
            });

            let resolvedCompany: any = null;
            let notification_settings: any = {};

            if (user) {
                user = user.get({ plain: true });
                resolvedCompany = user?.company ?? null;
                /* The column is flat (`{ voicemail: {...}, ... }`); rows written before
                   3 Sep 2026 carry the old one-level wrapper. Either way this becomes
                   the object notification-api reads, and an event the person never
                   chose gets every channel this payload carries - the rule that was
                   always applied here. */
                user.notification_settings = notificationSettingsForSend(
                    user.notification_settings,
                    requestedData.type,
                    requestedData,
                );
            }

            if (!resolvedCompany && normalizedCompanyUuid) {
                resolvedCompany = await Company.findOne({
                    attributes: ["uuid", "website_uuid", "name"],
                    where: {
                        uuid: normalizedCompanyUuid,
                    },
                    include: [
                        {
                            model: WebsiteSettings,
                            as: "websiteSettings",
                            required: false,
                            attributes: websiteSettingsAttributes,
                        },
                    ],
                });
                resolvedCompany = resolvedCompany ? resolvedCompany.get({ plain: true }) : null;
            }

            if (!user) {
                notification_settings[requestedData.type] = {
                    email: (requestedData?.email_notification) ? true : false,
                    socket: (requestedData?.socket_notification) ? true : false,
                    sms: (requestedData?.sms_notification) ? true : false,
                    push: (requestedData?.push_notification) ? true : false
                }
            }

            if (normalizedCompanyUuid && !resolvedCompany) {
                throw new Error(`Company not found for company_uuid ${normalizedCompanyUuid}.`);
            }

            const resolvedWebsiteSettings = resolvedCompany?.websiteSettings ?? null;
            const getWebsiteUrl = resolvedCompany?.uuid ? await CommonHelper.getWebsiteUrl(resolvedCompany.uuid) : "";

            const smtpDetails = resolvedWebsiteSettings
                ? {
                    username: resolvedWebsiteSettings.username ?? null,
                    password: resolvedWebsiteSettings.password ? await CommonHelper.decrypt(resolvedWebsiteSettings.password) : null,
                    sender_email: resolvedWebsiteSettings.sender_email ?? null,
                    no_reply_email: resolvedWebsiteSettings.no_reply_email ?? null,
                }
                : null;

            const sendgridDetails = resolvedWebsiteSettings
                ? {
                    sendgrid_api_key: resolvedWebsiteSettings.sendgrid_api_key ? await CommonHelper.decrypt(resolvedWebsiteSettings.sendgrid_api_key) : null,
                    sender_email: resolvedWebsiteSettings.sender_email ?? null,
                    no_reply_email: resolvedWebsiteSettings.no_reply_email ?? null,
                }
                : null;

            const emailProvider = resolvedWebsiteSettings?.email_provider === "SMTP" ? "SMTP" : "SENDGRID";

            const defaultLogoUrl = SmsController.buildOrganisationAssetUrl(resolvedWebsiteSettings?.large_logo) ?? "";
            const requestedIp = req ? await CommonHelper.getClientIp(req) : null;
            const ipGeolocation = req ? await CommonHelper.getClientIpGeolocation(req, requestedIp) : null;
            const emailNotificationData = {
                ...(requestedData?.email_notification?.data ?? {}),
                to_email: user?.email ?? normalizedEmail,
                logo_url: defaultLogoUrl || "",
                website_url: getWebsiteUrl,
                year: new Date().getFullYear(),
                project_name: resolvedWebsiteSettings?.regards,
                company_name: resolvedCompany?.name ?? null,
                copyrights: resolvedWebsiteSettings?.copyrights,
                address: resolvedWebsiteSettings?.address,
                location: resolvedWebsiteSettings?.location ?? "United States",
                invoice_email: resolvedWebsiteSettings?.invoice_email ?? null,
                support_email: resolvedWebsiteSettings?.invoice_email,
                primary_color: resolvedWebsiteSettings?.primary_color ?? null,
                secondary_color: resolvedWebsiteSettings?.secondary_color ?? null,
                facebook_link: resolvedWebsiteSettings?.facebook_link ?? null,
                facebook_logo: SmsController.buildOrganisationAssetUrl(resolvedWebsiteSettings?.facebook_logo),
                linkedin_link: resolvedWebsiteSettings?.linkedin_link ?? null,
                linkedin_logo: SmsController.buildOrganisationAssetUrl(resolvedWebsiteSettings?.linkedin_logo),
                twitter_link: resolvedWebsiteSettings?.twitter_link ?? null,
                twitter_logo: SmsController.buildOrganisationAssetUrl(resolvedWebsiteSettings?.twitter_logo),
                youtube_link: resolvedWebsiteSettings?.youtube_link ?? null,
                youtube_logo: SmsController.buildOrganisationAssetUrl(resolvedWebsiteSettings?.youtube_logo),
                app_store_link: resolvedWebsiteSettings?.app_store_link ?? null,
                app_store_logo: SmsController.buildOrganisationAssetUrl(resolvedWebsiteSettings?.app_store_logo),
                google_play_link: resolvedWebsiteSettings?.google_play_link ?? null,
                google_play_logo: SmsController.buildOrganisationAssetUrl(resolvedWebsiteSettings?.google_play_logo),
                requested_ip: requestedIp,
                ip_geolocation: ipGeolocation ?? "Unknown",
            };

            const notificationPayload = {
                type: requestedData?.type,
                email_notification: {
                    service_type: emailProvider,
                    data: {
                        to: user?.email ?? normalizedEmail,
                        subject: requestedData?.email_notification?.subject,
                        body: requestedData?.email_notification?.body,
                        template: requestedData?.email_notification?.template,
                        data: emailNotificationData,
                        template_folder: 'UCAAS',
                        smtp_details: smtpDetails,
                        sendgrid_details: sendgridDetails
                    },
                },
                socket_notification: {
                    service_type: 'SOCKET',
                    data: requestedData?.socket_notification?.data
                },
                sms_notification: {
                    service_type: requestedData?.sms_notification?.service_type || 'DIDWW',
                    data: {
                        to: requestedData?.sms_notification?.data?.to ?? user?.phone,
                        body: requestedData?.sms_notification?.data?.body
                    }
                },
                // device_notification: {
                //     service_type: 'FIREBASE',
                //     data: user
                // },
            };

            const finalNotificationPayload = {
                notification_payload: notificationPayload,
                notification_settings:
                    requestedData?.notification_settings ??
                    user?.notification_settings ??
                    notification_settings,
            };

            const notificationApiResponse = await NotificationApiService.callNotificationApi(
                "notification/send",
                "POST",
                finalNotificationPayload, // Data if it's a POST request
                user,
            );

            const notificationResponse = notificationApiResponse?.data?.data?.result;
            return notificationResponse;
        } catch (error: any) {
            if (res) {
                if (error instanceof NotificationApiError) {
                    return res.status(error.statusCode).send(
                        new ResponseModel({
                            success: false,
                            error: {
                                message: error?.message,
                            },
                        }),
                    );
                } else {
                    return res.status(500).send(
                        new ResponseModel({
                            success: false,
                            error: {
                                message: `${error?.message}`,
                            },
                        }),
                    );
                }
            }

            throw error;
        }
    }

    public deleteUserData = async (request: Request, response: Response) => {
        const userId = request.query["userId"];

        if (!userId) {
            return response.status(200).send('Please provide UserId');

        }
        return response.status(200).send("true");
    }

    public saveInstagramWebhookResponse = async (request: Request, response: Response) => {
        const decodedData = request?.body;
        const challenge = request?.query?.["hub.challenge"] || {};
        await Webhook.create({ response: JSON.stringify(decodedData) });
        return response.status(200).send(challenge);
    }

    public saveFacebookWebhookResponse = async (request: Request, response: Response) => {
        const decodedData = request?.body;
        const challenge = request?.query?.["hub.challenge"] || {};
        await Webhook.create({ response: JSON.stringify(decodedData) });
        return response.status(200).send(challenge);
    }
    public facebookRedirectLink = async (request: Request, response: Response) => {
        const decodedData = request?.body;
        await Webhook.create({ response: JSON.stringify(decodedData) });
        return response.status(200).send(decodedData);
    }

    public saveBrandCampaignWebhookResponse = async (request: Request, response: Response) => {
        const decodedData = request?.body;
        await Webhook.create({ response: JSON.stringify(decodedData) });
        await SmsApiService.callSmsApi(
            "brand/webhook/set-identity-status",
            "POST",
            decodedData, // Data if it's a POST request
        );

        return response.status(200).send("success");
    }

    public createBrand = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            const payload: any = request.body;

            const smsApiResponse = await SmsApiService.callSmsApi(
                "brand/create",
                "POST",
                payload, // Data if it's a POST request
                req,
            );

            return response.status(200).json(smsApiResponse.data);
        } catch (error: any) {
            if (error instanceof SmsApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public creatBrandCampaign = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            const payload: any = request.body;

            const smsApiResponse = await SmsApiService.callSmsApi(
                "brand/campaign-create",
                "POST",
                payload, // Data if it's a POST request
                req,
            );

            return response.status(200).json(smsApiResponse.data);
        } catch (error: any) {
            if (error instanceof SmsApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public getBrandList = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            const requestedData: any = request.body;

            const videoApiResponse = await SmsApiService.callSmsApi(
                "brand/list",
                "POST",
                requestedData, // Data if it's a POST request
                req
            );

            return response.status(200).json(videoApiResponse.data);
        } catch (error: any) {
            if (error instanceof SmsApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    })
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    })
                );
            }
        }
    };

    public getCampaignBrandList = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            const requestedData: any = request.body;

            const videoApiResponse = await SmsApiService.callSmsApi(
                "brand/campaign-list",
                "POST",
                requestedData, // Data if it's a POST request
                req
            );

            return response.status(200).json(videoApiResponse.data);
        } catch (error: any) {
            if (error instanceof SmsApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    })
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    })
                );
            }
        }
    };

    public deleteBrand = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            const payload: any = request.body;

            const smsApiResponse = await SmsApiService.callSmsApi(
                "brand/delete",
                "POST",
                payload, // Data if it's a POST request
                req,
            );

            return response.status(200).json(smsApiResponse.data);
        } catch (error: any) {
            if (error instanceof SmsApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public deleteCampaignBrand = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            const payload: any = request.body;

            const smsApiResponse = await SmsApiService.callSmsApi(
                "brand/campaign-delete",
                "POST",
                payload, // Data if it's a POST request
                req,
            );

            return response.status(200).json(smsApiResponse.data);
        } catch (error: any) {
            if (error instanceof SmsApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public getUsecase = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            const payload: any = request.body;

            const smsApiResponse = await SmsApiService.callSmsApi(
                "get-all-usecase",
                "POST",
                payload, // Data if it's a POST request
                req,
            );

            return response.status(200).json(smsApiResponse.data);
        } catch (error: any) {
            if (error instanceof SmsApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public getMnoBrandQulificationUsecase = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            const payload: any = request.body;

            const smsApiResponse = await SmsApiService.callSmsApi(
                "mno-check-brand-qulification-usecase",
                "POST",
                payload, // Data if it's a POST request
                req,
            );

            return response.status(200).json(smsApiResponse.data);
        } catch (error: any) {
            if (error instanceof SmsApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public tenDlcBrandVerified = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            const payload: any = request.body;

            const smsApiResponse = await SmsApiService.callSmsApi(
                "ten-dlc/brand-verified",
                "POST",
                payload, // Data if it's a POST request
                req,
            );

            return response.status(200).json(smsApiResponse.data);
        } catch (error: any) {
            if (error instanceof SmsApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public getResellerBrandList = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            const requestedData: any = request.body;

            const videoApiResponse = await SmsApiService.callSmsApi(
                "brand/reseller-list",
                "POST",
                requestedData, // Data if it's a POST request
                req
            );

            return response.status(200).json(videoApiResponse.data);
        } catch (error: any) {
            if (error instanceof SmsApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    })
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    })
                );
            }
        }
    };

    public deleteResellerBrand = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            const payload: any = request.body;

            const smsApiResponse = await SmsApiService.callSmsApi(
                "brand/reseller-delete",
                "POST",
                payload, // Data if it's a POST request
                req,
            );

            return response.status(200).json(smsApiResponse.data);
        } catch (error: any) {
            if (error instanceof SmsApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };
    public addResellerBrand = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            const payload: any = request.body;

            const smsApiResponse = await SmsApiService.callSmsApi(
                "brand/reseller-create",
                "POST",
                payload, // Data if it's a POST request
                req,
            );

            return response.status(200).json(smsApiResponse.data);
        } catch (error: any) {
            if (error instanceof SmsApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public getConnectivityPartners = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            const payload: any = request.body;

            const smsApiResponse = await SmsApiService.callSmsApi(
                "get-connectivity-partners",
                "POST",
                payload, // Data if it's a POST request
                req,
            );

            return response.status(200).json(smsApiResponse.data);
        } catch (error: any) {
            if (error instanceof SmsApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };


    public integrateSocialMediaChannel = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            const payload: any = request.body;

            const smsApiResponse = await SmsApiService.callSmsApi(
                "sms/integrate/social-media-channel",
                "POST",
                payload, // Data if it's a POST request
                req,
            );

            return response.status(200).json(smsApiResponse.data);
        } catch (error: any) {
            if (error instanceof SmsApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public omniChannelList = async (request: IRequest, response: Response) => {
        try {
            const req = request.auth as IAuth;
            const payload: any = request.body;

            const smsApiResponse = await SmsApiService.callSmsApi(
                "sms/omni-channel-list",
                "POST",
                payload, // Data if it's a POST request
                req,
            );

            const responseData: any = smsApiResponse.data;
            const channels: any[] = responseData?.data?.result;

            if (Array.isArray(channels)) {
                const normalizeOmniNumber = (value: any): string =>
                    value === undefined || value === null
                        ? ""
                        : String(value).trim().replace(/[\s-]+/g, "");
                const omniNumbers = [
                    ...new Set(
                        channels
                            .map((channel) => normalizeOmniNumber(channel?.omni_number))
                            .filter(Boolean),
                    ),
                ];
                const channelErrors = omniNumbers.length
                    ? await OmniChannel.findAll({
                        where: {
                            company_uuid: req.company_uuid,
                            omni_number: { [Op.in]: omniNumbers },
                        },
                        attributes: ["omni_number", "error_code", "error_message"],
                        raw: true,
                    })
                    : [];
                const errorsByOmniNumber = new Map(
                    channelErrors.map((channel: any) => [
                        normalizeOmniNumber(channel.omni_number),
                        channel,
                    ]),
                );

                responseData.data.result = channels.map((channel) => {
                    const channelError = errorsByOmniNumber.get(
                        normalizeOmniNumber(channel?.omni_number),
                    );

                    return {
                        ...channel,
                        error_code: channelError?.error_code ?? channel?.error_code ?? null,
                        error_message: channelError?.error_message ?? channel?.error_message ?? null,
                    };
                });
            }

            return response.status(200).json(responseData);
        } catch (error: any) {
            if (error instanceof SmsApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public smsWebhook = async (request: IRequest, response: Response) => {
        try {


            const req = request.auth as IAuth;
            const payload: any = request.body;

            await Webhook.create({ response: JSON.stringify(payload) });

            let smsApiResponse;


            smsApiResponse = await SmsApiService.callSmsApi(
                "webhook/sms",
                "POST",
                payload,
                req,
            );

            await Webhook.create({
                response: JSON.stringify(smsApiResponse?.data)
            });


            if (payload?.dlrStatus === 'Delivered') {
                let smsChargeDetail: any = smsApiResponse?.data?.data?.result?.data;
                const companyUuid = String(smsChargeDetail?.companyId || "").trim();
                const undeductedCharge = CompanyUsageBillingHelper.normalizeCharge(smsChargeDetail?.messageCost);
                const destinationCountry = String(
                    smsChargeDetail?.destinationCountry || "",
                ).trim().toUpperCase();
                const messageMime = String(smsChargeDetail?.messageMimeType || "SMS").toUpperCase();
                // plan-sms-allowance: a delivered message takes one of the plan's free texts
                // first; only when none is left does it cost money.
                const coveredByAllowance = companyUuid && undeductedCharge > 0
                    ? await SmsAllowanceHelper.consumeDelivered(companyUuid, messageMime, destinationCountry)
                    : false;
                if (companyUuid && undeductedCharge > 0 && !coveredByAllowance) {
                    const company = await Company.findOne({
                        where: { uuid: companyUuid },
                        attributes: ["allow_sms_countries"],
                    });
                    const allowedSmsCountries = Array.isArray(company?.allow_sms_countries)
                        ? company.allow_sms_countries
                        : [];
                    const allowCredits = allowedSmsCountries.some((country: any) =>
                        String(country?.country_code_iso2 || "").trim().toUpperCase()
                        === destinationCountry
                    );

                    await CompanyUsageBillingHelper.reserve(
                        companyUuid,
                        undeductedCharge,
                        messageMime,
                        allowCredits,
                    );
                }
            }

            return response.status(200).json(smsApiResponse?.data ?? { success: true });
        } catch (error: any) {
            await Webhook.create({
                response: JSON.stringify({ fatalError: error?.message })
            });
            if (error instanceof SmsApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `${error?.message}`,
                        },
                    }),
                );
            }
        }
    };

    public notificationPush = async (request: IRequest, response: Response) => {
        try {
            const requestData: INotificationRequest = request.body;

            const normalizedDomain = String(requestData?.domain ?? "").trim().toLowerCase();
            const normalizedExtension = String(requestData?.extension ?? "").trim();
            const domain = normalizedDomain.replace(/^https?:\/\//i, "").replace(/\/+$/, "").split("/")[0].toLowerCase();
            const dbName = domain
                ? domain.startsWith("mcm_")
                    ? domain
                    : `mcm_${domain.replace(/\.mycountrymobile\.com$/i, "")}`
                : "";

            const company: any = await Company.findOne({
                attributes: ["uuid", "db_name"],
                where: { db_name: dbName },
            });

            if (!company) {
                return response.status(404).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: "Company not found for provided domain",
                        },
                    }),
                );
            }

            const extensionValue = Number(normalizedExtension);
            const extensionCondition = Number.isNaN(extensionValue) ? normalizedExtension : extensionValue;

            const user: any = await User.findOne({
                attributes: ["uuid", "company_uuid", "extension", "caller_id"],
                include: [
                    {
                        model: DeviceSecurity,
                        as: "devices",
                        required: false,
                        attributes: [
                            "uuid",
                            "company_uuid",
                            "user_uuid",
                            "extension",
                            "device_id",
                            "device_token",
                            "device_type",
                            "device_token_voip",
                            "created_at",
                        ],
                        where: {
                            device_type: {
                                [Op.in]: ["A", "I"],
                            },
                        },
                    },
                ],
                where: {
                    extension: extensionCondition,
                    company_uuid: company?.uuid,
                },
            });

            if (!user) {
                return response.status(404).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: "User not found for provided domain and extension",
                        },
                    }),
                );
            }

            requestData.user = user;

            const notificationApiResponse = await NotificationApiService.callNotificationApi(
                "notification/push",
                "POST",
                requestData,
            );

            return response.status(200).json(notificationApiResponse.data);
        } catch (error: any) {
            if (error instanceof NotificationApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                            service: error?.service,
                        },
                    }),
                );
            }

            return response.status(500).send(
                new ResponseModel({
                    success: false,
                    error: {
                        message: `${error?.message}`,
                    },
                }),
            );
        }
    }

    public normalPushNotification = async (request: IRequest, response: Response) => {
        try {
            let requestData: INormalPushNotificationRequest = request.body;
            const source = (requestData?.source) ? requestData?.source : "CONNECT";

            const normalizedDomain = String(requestData?.domain ?? "").trim().toLowerCase();
            const normalizedExtension = String(requestData?.extension ?? "").trim();
            const domain = normalizedDomain.replace(/^https?:\/\//i, "").replace(/\/+$/, "").split("/")[0].toLowerCase();
            const dbName = domain
                ? domain.startsWith("mcm_")
                    ? domain
                    : `mcm_${domain.replace(/\.mycountrymobile\.com$/i, "")}`
                : "";

            const company: any = await Company.findOne({
                attributes: ["uuid", "db_name"],
                where: { db_name: dbName },
            });

            if (!company) {
                return response.status(404).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: "Company not found for provided domain",
                        },
                    }),
                );
            }

            const extensionValue = Number(normalizedExtension);
            const extensionCondition = Number.isNaN(extensionValue) ? normalizedExtension : extensionValue;

            const user: any = await User.findOne({
                attributes: ["uuid", "company_uuid", "extension", "caller_id"],
                include: [
                    {
                        model: DeviceSecurity,
                        as: "devices",
                        required: false,
                        attributes: [
                            "uuid",
                            "company_uuid",
                            "user_uuid",
                            "extension",
                            "device_id",
                            "device_token",
                            "device_type",
                            "device_token_voip",
                            "created_at",
                        ],
                        where: {
                            device_type: {
                                [Op.in]: ["A", "I"],
                            },
                        },
                    },
                ],
                where: {
                    extension: extensionCondition,
                    company_uuid: company?.uuid,
                },
            });

            if (!user) {
                return response.status(404).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: "User not found for provided domain and extension",
                        },
                    }),
                );
            }

            requestData.user = user;

            const settings = user.settings || {};
            settings.notification_settings = settings.notification_settings || {};

            if (!user?.settings?.notification_settings[requestData.type]) {
                settings.notification_settings[requestData.type] = {
                    email: false,
                    socket: false,
                    sms: false,
                    push: (requestData?.title) ? true : false
                }
            }

            user.settings = settings;

            const notificationPayload = {
                type: requestData?.type,
                device_notification: {
                    service_type: 'FIREBASE',
                    data: {
                        user,
                        source: source,
                        chatId: requestData?.chatId,
                        title: requestData?.title,
                        body: requestData?.body
                    }
                }
            };
            const finalNotificationPayload = { notification_payload: notificationPayload, notification_settings: user?.settings?.notification_settings };

            const notificationApiResponse = await NotificationApiService.callNotificationApi(
                "notification/send",
                "POST",
                finalNotificationPayload, // Data if it's a POST request
                user,
            );

            return response.status(200).json(notificationApiResponse.data);
        } catch (error: any) {
            if (error instanceof NotificationApiError) {
                return response.status(error.statusCode).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: error?.message,
                        },
                    }),
                );
            } else {
                return response.status(500).send(
                    new ResponseModel({
                        success: false,
                        error: {
                            message: `Internal server error: ${error?.message}`,
                        },
                    }),
                );
            }
        }
    };
}
