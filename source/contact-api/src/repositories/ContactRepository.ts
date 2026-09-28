import { NatsController } from "../controllers/NatsController";
import { HttpException } from "@/exceptions/HttpException";
import CommonHelper from "@/helpers/CommonHelper";
import { ContactSearchRequest, IAddAIContactRequest, IContactActivityListRequest, IContactActivityNoteSaveRequest, IContactGroupAddRequest, IContactGroupContactLeadListRequest, IContactGroupDeleteRequest, IContactGroupExportRequest, IContactListRequest, IContactRequest, IContactSyncRequest, IContactTagUpdateRequest, IContactUuId, IContactWebhookRequest, IDeleteContactRequest, IPaginatedContactList, IPaginationQuery, IPhoneInfoRequest } from "@/interfaces/IContactRequest";
import { CallNote } from "@/models/tenant/CallNotesModel";
import { Campaign } from "@/models/CampaignModel";
import { statusEnum } from "@/models/request/tenant/ICampaignNumberAssignmentAttributes";
import { IGroupNewMeta } from "@/models/request/tenant/IContact";
import { UserSession } from "@/models/UserSessionModel";
import { IHook, IUser } from "@/RequestWithUser";
import { CRMApiService } from "@/services/CRMApiService";
import moment from "moment";
import mongoose, { PipelineStage, Types } from "mongoose";
import { PhoneNumberFormat, PhoneNumberUtil } from 'google-libphonenumber';
import { BaseTenantRepository } from "./BaseTenantRepository";
import { PassThrough, Readable } from "stream";
import csv from 'csv-parser';
import * as XLSX from "xlsx";
import path from "path"
import fs from "fs"
import { Queues } from "@/queues";
import { defaultJobOptions } from "@/queues/jobOptions";

const phoneUtil = PhoneNumberUtil.getInstance();
type ContactTagValue = "STANDARD" | "VIP" | "BLOCK" | "DNC";
type ContactFlagsValue = {
    is_vip: boolean;
    is_blocked: boolean;
    is_dnc: boolean;
    tag: ContactTagValue;
};

export class ContactRepository extends BaseTenantRepository {
    private static escapeCsvValue(value: unknown): string {
        const normalized = `${value ?? ""}`;
        if (/[",\r\n]/.test(normalized)) {
            return `"${normalized.replace(/"/g, '""')}"`;
        }

        return normalized;
    }

    private static getTagFromFlags(flags: Pick<ContactFlagsValue, "is_vip" | "is_blocked" | "is_dnc">): ContactTagValue {
        if (flags.is_dnc) return "DNC";
        if (flags.is_vip) return "VIP";
        if (flags.is_blocked) return "BLOCK";
        return "STANDARD";
    }

    private static normalizeTag(tag: string | null | undefined): ContactTagValue | null {
        const normalizedTag = `${tag || ""}`.trim().toUpperCase();
        if (!normalizedTag) {
            return null;
        }

        if (["STANDARD", "VIP", "BLOCK", "DNC"].includes(normalizedTag)) {
            return normalizedTag as ContactTagValue;
        }

        return null;
    }

    private static applyTagToFlags(tag: ContactTagValue): ContactFlagsValue {
        switch (tag) {
            case "DNC":
                return { is_vip: false, is_blocked: false, is_dnc: true, tag: "DNC" };
            case "VIP":
                return { is_vip: true, is_blocked: false, is_dnc: false, tag: "VIP" };
            case "BLOCK":
                return { is_vip: false, is_blocked: true, is_dnc: false, tag: "BLOCK" };
            default:
                return { is_vip: false, is_blocked: false, is_dnc: false, tag: "STANDARD" };
        }
    }

    private static getCrmDetailsPayload(targetCrm: string, crmDetails: any): Record<string, any> {
        const normalizedTargetCrm = `${targetCrm || ""}`.trim().toLowerCase().replace(/\s+/g, "_");
        const details = crmDetails?.crm_details || crmDetails || {};
        const detailsKeyMap: Record<string, string> = {
            ms_teams: "azure_details",
            zendesk: details?.zendesk_details ? "zendesk_details" : "zenddesk_details",
        };
        const detailsKey = detailsKeyMap[normalizedTargetCrm] || `${normalizedTargetCrm}_details`;
        const selectedDetails = details?.[detailsKey];

        return selectedDetails ? { [detailsKey]: selectedDetails } : {};
    }

    private static isIntegrationWebhook(requestData: any): boolean {
        const events = Array.isArray(requestData?.events) ? requestData.events : [];
        const event = requestData?.event && typeof requestData.event === "object" ? requestData.event : {};

        return [
            requestData?.changeSource,
            event?.changeSource,
            ...events.map((item: any) => item?.changeSource),
        ].some((source) => `${source || ""}`.trim().toUpperCase() === "INTEGRATION");
    }

    private static resolveContactFlags({
        existingContact,
        isVip,
        isBlocked,
        isDnc,
        tag,
    }: {
        existingContact?: any;
        isVip?: boolean | null;
        isBlocked?: boolean | null;
        isDnc?: boolean | null;
        tag?: string | null;
    }): ContactFlagsValue {
        const legacyFlags = existingContact?.flags || {};
        let resolved: ContactFlagsValue = {
            is_vip: Boolean(existingContact?.is_vip ?? legacyFlags?.is_vip),
            is_blocked: Boolean(existingContact?.is_blocked ?? legacyFlags?.is_blocked),
            is_dnc: Boolean(existingContact?.is_dnc ?? legacyFlags?.is_dnc),
            tag: "STANDARD",
        };

        const normalizedExistingTag = this.normalizeTag(existingContact?.tag ?? legacyFlags?.tag);
        if (normalizedExistingTag) {
            resolved = this.applyTagToFlags(normalizedExistingTag);
        }

        const normalizedInputTag = this.normalizeTag(tag);
        if (normalizedInputTag) {
            resolved = this.applyTagToFlags(normalizedInputTag);
        }

        if (typeof isVip === "boolean") resolved.is_vip = isVip;
        if (typeof isBlocked === "boolean") resolved.is_blocked = isBlocked;
        if (typeof isDnc === "boolean") resolved.is_dnc = isDnc;

        resolved.tag = this.getTagFromFlags(resolved);

        return resolved;
    }

    public static async list(
        requestData: IPaginationQuery,
        userData: IUser | null | undefined
    ): Promise<IPaginatedContactList> {
        try {
            const page = Number(requestData?.page) || 1;
            const limit = Number(requestData?.limit) || 25;
            const search = requestData?.search?.toString()?.trim() || "";
            const filters = requestData?.filters;
            const isLeadList = requestData?.isLeadList;
            const groupId = requestData?.groupId;
            const requestedSortKey = `${requestData?.sort?.key || "createdAt"}`;
            const requestedSortDirection = requestData?.sort?.desc === false ? 1 : -1;

            const skip = (page - 1) * limit;

            const tenantDB = await this.getTenantDBFromUser(userData);
            const ContactModel = tenantDB.models.contact;

            // ================= BASE MATCH =================
            const matchQuery: Record<string, any> = {
                companyId: userData?.companyUuid,
                type: isLeadList ? "LEAD" : "CONTACT",
                ...(requestData?.client_uuid && { client_uuid: requestData.client_uuid })
            };

            if (groupId) {
                matchQuery["groupMeta"] = new mongoose.Types.ObjectId(groupId);
            }

            // ================= FILTERS =================
            if (Array.isArray(filters)) {
                const tagFilterMap: Record<string, any> = {
                    VIP: { "is_vip": true },
                    STANDARD: {
                        "is_vip": false,
                        "is_blocked": false,
                        "is_dnc": false,
                    },
                    DNC: { "is_dnc": true },
                    BLOCK: { "is_blocked": true },
                };

                for (const filter of filters) {
                    if (filter?.key === "gender") {
                        const gender = filter?.value?.toString()?.trim().toUpperCase();
                        if (gender) matchQuery["profile.gender"] = gender;
                    }

                    if (filter?.key === "tag") {
                        const tag = filter?.value?.toString()?.trim().toUpperCase();
                        if (tag && tagFilterMap[tag]) {
                            Object.assign(matchQuery, tagFilterMap[tag]);
                        }
                    }

                    if (filter?.key === "id") {
                        matchQuery["_id"] = new mongoose.Types.ObjectId(filter?.value);
                    }

                    if (filter?.key === "client_uuid") {
                        matchQuery["client_uuid"] = filter?.value;
                    }
                }
            }

            // ================= SEARCH =================
            const escapeRegex = (str: string) =>
                str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

            let orConditions: any[] = [];
            const allowedSortKeys = new Set(["createdAt", "updatedAt", "name.first", "name.last"]);
            const sortKey = allowedSortKeys.has(requestedSortKey) ? requestedSortKey : "createdAt";
            const sortStage: Record<string, 1 | -1> = {
                [sortKey]: requestedSortDirection,
            };

            if (search) {
                const safeSearch = escapeRegex(search);
                const nameSearchTerms = search
                    .split(/\s+/)
                    .map((term) => escapeRegex(term))
                    .filter(Boolean);
                const phoneSearch = search.replace(/\D/g, "");

                orConditions = [
                    { "name.first": { $regex: safeSearch, $options: "i" } },
                    { "name.last": { $regex: safeSearch, $options: "i" } },
                    { "contact.email": { $regex: safeSearch, $options: "i" } },
                    // { "profile.gender": { $regex: safeSearch, $options: "i" } },
                    // { "address.city": { $regex: safeSearch, $options: "i" } },
                    // { "address.state": { $regex: safeSearch, $options: "i" } },
                    // { "address.country": { $regex: safeSearch, $options: "i" } },
                    // { "address.street": { $regex: safeSearch, $options: "i" } },
                    // { "system.extension": { $regex: safeSearch, $options: "i" } },
                ];

                if (nameSearchTerms.length > 1) {
                    orConditions.push({
                        $and: nameSearchTerms.map((term) => ({
                            $or: [
                                { "name.first": { $regex: term, $options: "i" } },
                                { "name.last": { $regex: term, $options: "i" } },
                            ],
                        })),
                    });
                }

                if (phoneSearch) {
                    orConditions.push({
                        "contact.phone": { $regex: phoneSearch },
                    });
                }
            }

            // Count only the matched documents and enrich groups for the paged rows only.
            const countPromise = ContactModel.countDocuments({
                ...matchQuery,
                ...(orConditions.length ? { $or: orConditions } : {}),
            });

            // ================= PIPELINE =================
            const rowsPipeline: PipelineStage[] = [
                {
                    $match: {
                        ...matchQuery,
                        ...(orConditions.length ? { $or: orConditions } : {}),
                    },
                },
                { $sort: sortStage },
                { $skip: skip },
                { $limit: limit },
                {
                    $lookup: {
                        from: "contact_groups",
                        let: { groupIds: { $ifNull: ["$groupMeta", []] } },
                        pipeline: [
                            {
                                $match: {
                                    $expr: {
                                        $in: ["$_id", "$$groupIds"]
                                    }
                                }
                            },
                            {
                                $project: {
                                    _id: 1,
                                    groupName: 1,
                                    generatedBy: 1
                                }
                            }
                        ],
                        as: "groupMetaData",
                    },
                },
                {
                    $addFields: {
                        groupMeta: {
                            $map: {
                                input: { $ifNull: ["$groupMeta", []] },
                                as: "gm",
                                in: {
                                    $arrayElemAt: [
                                        {
                                            $filter: {
                                                input: "$groupMetaData",
                                                as: "g",
                                                cond: { $eq: ["$$g._id", "$$gm"] },
                                            },
                                        },
                                        0,
                                    ],
                                },
                            },
                        },
                    },
                },
                {
                    $project: {
                        groupMetaData: 0,
                    },
                },
            ];

            const [rows, total] = await Promise.all([
                ContactModel.aggregate(rowsPipeline),
                countPromise,
            ]);

            return {
                rows,
                total,
                page,
                limit,
                totalPages: total > 0 ? Math.ceil(total / limit) : 0,
            };

        } catch (error: unknown) {
            console.error(error);

            if (error instanceof HttpException) throw error;

            if (error instanceof Error) {
                throw new HttpException(422, error.message);
            }

            throw new HttpException(500, "Internal Server Error");
        }
    }

    public static async bulkUpsert(
        requestData: IContactRequest,
        userData: IUser | null | undefined
    ): Promise<object | void> {
        try {
            const contacts = Array.isArray((requestData as any)?.contacts)
                ? (requestData as any)?.contacts
                : Array.isArray((requestData as any)?.contact)
                    ? (requestData as any)?.contact
                    : null;

            if (!contacts) {
                return await this.upsert({ ...(requestData as any), skipCrmSync: true } as IContactRequest, userData);
            }

            if (!contacts?.length) {
                throw new HttpException(422, "Contacts array is required.");
            }

            const baseRequest: any = { ...(requestData as any) };
            delete baseRequest.contacts;
            delete baseRequest.contact;

            const queuePayload = {
                requestData: baseRequest,
                contacts,
                userData,
            };

            setImmediate(() => {
                this.processBulkUpsertContacts(queuePayload).catch((processingError: any) => {
                    console.error(
                        "Bulk contact background processing failed:",
                        processingError?.message || processingError
                    );
                });
            });

            return {
                message: "Your contacts have been synced successfully and are currently being processed.",
            };

        } catch (error: any) {
            if (error instanceof HttpException) throw error;

            throw new HttpException(422, error?.message || "Something went wrong");
        }
    }

    public static async processBulkUpsertContacts({
        requestData,
        contacts,
        userData,
    }: {
        requestData: IContactRequest;
        contacts: any[];
        userData: IUser | null | undefined;
    }): Promise<{ total: number; success: number; failed: number }> {
        const stats = {
            total: Array.isArray(contacts) ? contacts.length : 0,
            success: 0,
            failed: 0,
        };

        try {
            if (!Array.isArray(contacts) || !contacts.length) {
                return stats;
            }

            if (!requestData?.belongsTo) {
                const tenantDB = await this.getTenantDBFromUser(userData);
                const ContactGroupModel = tenantDB.models.contact_group;
                const googleGroup: any = await ContactGroupModel.findOne({
                    companyId: userData?.companyUuid,
                    generatedBy: "SYSTEM",
                    type: "CONTACT",
                    slug: "google",
                })
                    .select("_id")
                    .lean();

                if (googleGroup?._id) {
                    requestData.belongsTo = googleGroup._id.toString();
                }
            }

            for (let index = 0; index < contacts.length; index++) {
                const row = contacts[index];
                try {
                    if (!row?.contact?.phone) {
                        stats.failed++;
                        continue;
                    }

                    const normalizedRequest: any = {
                        ...requestData,
                        ...row,
                        contact_uuid: row?.contact_uuid || requestData?.contact_uuid,
                        name: {
                            first: row?.name?.first || "",
                            last: row?.name?.last || "",
                        },
                        contact: {
                            email: row?.contact?.email || null,
                            phone: row?.contact?.phone,
                        },
                        profile: row?.profile || requestData?.profile || {},
                        address: row?.address || requestData?.address || {},
                        social: row?.social || requestData?.social || {},
                        system: row?.system || requestData?.system || {},
                        crm: row?.crm || requestData?.crm || {},
                        mode: row?.mode || requestData?.mode || null,
                        modeUuid: row?.modeUuid || requestData?.modeUuid || null,
                        agencyId: row?.agencyId || requestData?.agencyId || null,
                        belongsTo: row?.belongsTo || requestData?.belongsTo || null,
                        type: row?.type || requestData?.type || "CONTACT",
                        skipCrmSync: true,
                    };

                    await this.upsert(normalizedRequest, userData);
                    stats.success++;
                } catch (_error: any) {
                    stats.failed++;
                    // console.error(
                    //     `Bulk contact processing failed at index ${index}:`,
                    //     error?.message || error
                    // );
                }
            }

            return stats;
        } catch (_error: any) {
            // console.error("processBulkUpsertContacts failed:", error?.message || error);
            return stats;
        } finally {
            const allSuccessful = stats.total > 0 && stats.failed === 0;
            const payload = {
                total: stats.total,
                success: stats.success,
                failed: stats.failed,
                allSuccessful,
                message: allSuccessful
                    ? "All contacts processed successfully."
                    : "Contact sync processing completed.",
                userUuid: (userData as any)?.UserUuid || userData?.userUuid || (userData as any)?.user_uuid || null,
            };

            try {
                const socketId = (userData as any)?.UserUuid || userData?.userUuid || (userData as any)?.user_uuid;
                if (!socketId) return;

                await NatsController.requestEvent("socket.emitSocketId", {
                    socketId,
                    emitter: "contact-process-response",
                    payload,
                });
            } catch (error: any) {
                console.error("Bulk upsert completion notification failed:", error?.message || error);
            }
        }
    }

    public static async upsertLegacy(
        requestData: IContactRequest,
        userData: IUser | null | undefined
    ): Promise<object | void> {
        try {
            const tenantDB = await this.getTenantDBFromUser(userData);
            const ContactModel = tenantDB.models.contact;
            const ContactGroupModel = tenantDB.models.contact_group;
            const DncNumberModel = tenantDB.models.dnc_number;

            const contactId = requestData?.contact_uuid;
            const rawPhone = requestData?.contact?.phone;
            const phone = rawPhone ? this.formatToE164(rawPhone) : undefined;

            const type = requestData?.type;

            if (contactId && !Types.ObjectId.isValid(contactId)) {
                throw new HttpException(422, "Invalid Contact ID.");
            }

            // ================= EXISTING CONTACT =================
            let existingContact: any = null;

            if (contactId) {
                existingContact = await ContactModel.findOne({
                    _id: contactId,
                    companyId: userData?.companyUuid,
                }).lean();

                if (!existingContact) {
                    throw new HttpException(404, "Contact not found.");
                }
            }

            // ================= PHONE DUPLICATE CHECK =================
            const phoneVariants = phone
                ? Array.from(
                    new Set(
                        [
                            phone,
                            CommonHelper.removePlusPrefix(phone),
                            CommonHelper.ensurePlusPrefix(CommonHelper.removePlusPrefix(phone)),
                        ].filter((value): value is string => Boolean(value))
                    )
                )
                : [];

            if (phone) {
                const duplicate = await ContactModel.findOne({
                    companyId: userData?.companyUuid,
                    "contact.phone": { $in: phoneVariants },
                    _id: { $ne: contactId },
                    type: type
                });

                if (duplicate) {
                    throw new HttpException(422, "Phone already exists.");
                }
            }

            const belongsToObjectIds: Types.ObjectId[] = requestData?.belongsTo
                ? requestData.belongsTo
                    .split(",")
                    .map((id: string) => id.trim())
                    .filter((id: string) => Types.ObjectId.isValid(id))
                    .map((id: string) => new Types.ObjectId(id))
                : [];

            // ================= FETCH GROUPS =================
            const groups = belongsToObjectIds.length
                ? await ContactGroupModel.find({
                    _id: { $in: belongsToObjectIds },
                    companyId: userData?.companyUuid,
                }).lean()
                : [];

            // ================= CRM =================
            let crmResults: any = [];
            const CRM_PROVIDERS = new Set(["HUBSPOT", "ZOHO", "PIPEDRIVE", "SALESFORCE", "MONDAY", "MS_TEAMS"]);
            let contactPusedCrmDetails: any = null
            if (type === "CONTACT" && groups.length) {
                for (const group of groups) {
                    const groupName: any = `${group?.groupName || ""}`.trim().toUpperCase().replace(/\s+/g, "_");

                    // if (!CRM_PROVIDERS.has(groupName)) continue;
                    if (!CRM_PROVIDERS.has(groupName) && !CRM_PROVIDERS.has(groupName?.replace(/\s+/g, "_"))) {
                        continue;
                    }

                    try {
                        const targetCrm = groupName.toLowerCase().replace(/\s+/g, "_");
                        const existingCrmDetails = [
                            ...(existingContact?.crm?.hubSpotCrmDetails || []),
                            existingContact?.crm?.pushContactWhichCrm,
                        ].filter(Boolean);
                        const existingCrmContactId =
                            existingCrmDetails.find((detail: any) => `${detail?.type || ""}`.trim().toUpperCase().replace(/\s+/g, "_") === groupName)?.contactId ||
                            (`${existingContact?.crm?.pushContactWhichCrm?.type || ""}`.trim().toUpperCase().replace(/\s+/g, "_") === groupName
                                ? existingContact?.crm?.crmContactId
                                : null);
                        const shouldUpdateCrmContact = ["MS_TEAMS", "MONDAY", "ZOHO", "HUBSPOT"].includes(groupName) && Boolean(existingCrmContactId);
                        const url = `${targetCrm}/${shouldUpdateCrmContact ? "update-contact" : "create-contact"}`
                        const checkSettings = `${targetCrm}/is-connected`
                        const settingsResponse = await CRMApiService.callCRMApi(
                            checkSettings,
                            "POST",
                            {},
                            userData
                        );


                        if (settingsResponse?.data?.data?.result && settingsResponse?.data?.data?.result.createNewContacts) {

                            const response = await CRMApiService.callCRMApi(
                                url,
                                "POST",
                                {
                                    contactId: existingCrmContactId,
                                    crmContactId: existingCrmContactId,
                                    email: requestData?.contact?.email,
                                    firstName: requestData?.name?.first,
                                    lastName: requestData?.name?.last,
                                    phone,
                                    company: requestData?.profile?.company,
                                    belongsTo: groupName,
                                },
                                userData
                            );

                            const result = response?.data?.data?.result;


                            crmResults.push({
                                type: groupName,
                                contactId: result?.id || existingCrmContactId,
                                createdAt: result?.createdAt || new Date(),
                                groupUpdateType: shouldUpdateCrmContact ? "update" : "push"
                            });
                            contactPusedCrmDetails = {
                                type: groupName,
                                contactId: result?.id || existingCrmContactId,
                                createdAt: result?.createdAt || new Date()
                            }
                        }
                    } catch (err: any) {
                        crmResults = []
                        crmResults.push({
                            error: true,
                            crm: groupName,
                            message: err?.message || "CRM API failed",
                        });
                    }
                }
            }

            // ================= DNC CHECK =================
            let isDnc = false;

            if (phone) {
                const dncExist = await DncNumberModel.findOne({
                    company_uuid: userData?.companyUuid,
                    phone: phone,
                });

                isDnc = !!dncExist;
            }

            // ================= GROUP META =================
            const groupMeta = groups.map((group: any) => group._id);
            const inputIsVip = requestData?.is_vip;
            const inputIsBlocked = requestData?.is_blocked;
            const inputIsDnc = requestData?.is_dnc;

            const resolvedFlags = this.resolveContactFlags({
                existingContact,
                isVip: inputIsVip,
                isBlocked: inputIsBlocked,
                isDnc: inputIsDnc,
            });

            if (inputIsDnc === true) {
                Object.assign(resolvedFlags, this.applyTagToFlags("DNC"));
            } else if (inputIsVip === true) {
                Object.assign(resolvedFlags, this.applyTagToFlags("VIP"));
            } else if (inputIsBlocked === true) {
                Object.assign(resolvedFlags, this.applyTagToFlags("BLOCK"));
            }

            if (isDnc) {
                Object.assign(resolvedFlags, this.applyTagToFlags("DNC"));
            }

            const fetchContactWhichCrmValue = requestData?.crm?.fetchContactWhichCrm;
            let fetchContactWhichCrm: string | null = null;
            if (Array.isArray(fetchContactWhichCrmValue)) {
                const sources = fetchContactWhichCrmValue
                    .map((value) => String(value).trim())
                    .filter(Boolean);
                fetchContactWhichCrm = sources.length ? sources.join(",") : null;
            } else if (typeof fetchContactWhichCrmValue === "string") {
                fetchContactWhichCrm = fetchContactWhichCrmValue.trim() || null;
            } else if (fetchContactWhichCrmValue && typeof fetchContactWhichCrmValue === "object") {
                try {
                    fetchContactWhichCrm = JSON.stringify(fetchContactWhichCrmValue);
                } catch {
                    fetchContactWhichCrm = null;
                }
            }

            const pushedCrmType = contactPusedCrmDetails?.type
                ? `${contactPusedCrmDetails.type}`.trim().toUpperCase().replace(/\s+/g, "_")
                : contactPusedCrmDetails?.type;
            const modeSource = contactPusedCrmDetails?.type || requestData?.mode;
            const crmMode = modeSource
                ? `${modeSource}`.trim().toLowerCase().replace(/\s+/g, "_")
                : null;

            // ================= BUILD UPDATE OBJECT =================
            const updateFields: Record<string, any> = {
                companyId: userData?.companyUuid,

                name: {
                    first: requestData?.name?.first || null,
                    last: requestData?.name?.last || null,
                },

                contact: {
                    email: requestData?.contact?.email || null,
                    phone,
                },

                profile: {
                    gender: requestData?.profile?.gender || null,
                    dob: requestData?.profile?.dob || null,
                    title: requestData?.profile?.title || null,
                    company: requestData?.profile?.company || null,
                    webpage: requestData?.profile?.webpage || null,
                    contactPic: requestData?.profile?.contactPic || null,
                },

                address: requestData?.address || {},
                social: requestData?.social || {},

                system: {
                    domain: requestData?.system?.domain || null,
                    extension: existingContact?.system?.extension || null,
                },

                is_vip: resolvedFlags.is_vip,
                is_blocked: resolvedFlags.is_blocked,
                is_dnc: resolvedFlags.is_dnc,
                tag: resolvedFlags.tag,

                crm: {
                    crmId: existingContact?.crm?.crmId || null,
                    crmContactId: contactPusedCrmDetails?.contactId || null,
                    fetchContactWhichCrm,
                    pushContactWhichCrm: contactPusedCrmDetails
                        ? {
                            ...contactPusedCrmDetails,
                            type: pushedCrmType,
                        }
                        : null,
                    hubSpotCrmDetails: this.mergeCrmDetails(
                        existingContact?.crm?.hubSpotCrmDetails,
                        crmResults
                    ),
                },
                type: type,
                mode: crmMode,
                modeUuid: requestData?.modeUuid || null,
                agencyId: existingContact?.agencyId || null,
            };

            // ================= UPSERT =================
            let contact;

            if (contactId) {
                const updateQuery: any = {
                    $set: {
                        ...updateFields,
                        groupMeta: groupMeta,
                    },
                    $addToSet: {
                        "meta.updatedBy": userData?.userUuid,
                    },
                    $setOnInsert: {
                        "meta.createdBy": userData?.userUuid,
                        "meta.createdByName": userData?.userName
                    },
                };



                contact = await ContactModel.findOneAndUpdate(
                    { _id: contactId, companyId: userData?.companyUuid },
                    updateQuery,
                    { returnDocument: "after", runValidators: true }
                );

            } else {
                const uniqueGroupMeta = [
                    ...new Map(groupMeta.map(id => [id.toString(), id])).values()
                ];

                contact = await ContactModel.create({
                    ...updateFields,
                    groupMeta: uniqueGroupMeta,
                    meta: {
                        createdBy: userData?.userUuid || null,
                        updatedBy: userData?.userUuid ? [userData.userUuid] : [],
                        createdByName: userData?.userName
                    },
                });
            }

            return { message: type === "CONTACT" ? "Contact saved successfully." : "Lead saved successfully.", data: contact };

        } catch (error: any) {
            console.error("ContactRepository ~ upsert ~ error:", error)
            if (error instanceof HttpException) throw error;
            throw new HttpException(422, error?.message || "Something went wrong");
        }
    }

    public static async upsert(
        requestData: IContactRequest,
        userData: IUser | null | undefined
    ): Promise<object | void> {
        console.log("ContactRepository ~ upsert ~ requestData:", requestData)
        try {
            const tenantDB = await this.getTenantDBFromUser(userData);
            const ContactModel = tenantDB.models.contact;
            const ContactGroupModel = tenantDB.models.contact_group;
            const DncNumberModel = tenantDB.models.dnc_number;

            const contactId = requestData?.contact_uuid;
            const rawPhone = requestData?.contact?.phone;
            const phone = rawPhone ? this.formatToE164(rawPhone) : undefined;

            const type = requestData?.type;
            const skipCrmSync = Boolean((requestData as any)?.skipCrmSync);

            if (contactId && !Types.ObjectId.isValid(contactId)) {
                throw new HttpException(422, "Invalid Contact ID.");
            }

            // ================= EXISTING CONTACT =================
            let existingContact: any = null;

            if (contactId) {
                existingContact = await ContactModel.findOne({
                    _id: contactId,
                    companyId: userData?.companyUuid,
                }).lean();

                if (!existingContact) {
                    throw new HttpException(404, "Contact not found.");
                }
            }

            // ================= PHONE DUPLICATE CHECK =================
            const phoneVariants = phone
                ? Array.from(
                    new Set(
                        [
                            phone,
                            CommonHelper.removePlusPrefix(phone),
                            CommonHelper.ensurePlusPrefix(CommonHelper.removePlusPrefix(phone)),
                        ].filter((value): value is string => Boolean(value))
                    )
                )
                : [];

            if (phone) {
                const duplicate = await ContactModel.findOne({
                    companyId: userData?.companyUuid,
                    "contact.phone": { $in: phoneVariants },
                    _id: { $ne: contactId },
                    type: type
                });

                if (duplicate) {
                    throw new HttpException(422, "Phone already exists.");
                }
            }

            const belongsToObjectIds: Types.ObjectId[] = requestData?.belongsTo
                ? requestData.belongsTo
                    .split(",")
                    .map((id: string) => id.trim())
                    .filter((id: string) => Types.ObjectId.isValid(id))
                    .map((id: string) => new Types.ObjectId(id))
                : [];

            // ================= FETCH GROUPS =================
            const groups = belongsToObjectIds.length
                ? await ContactGroupModel.find({
                    _id: { $in: belongsToObjectIds },
                    companyId: userData?.companyUuid,
                }).lean()
                : [];

            // ================= CRM CHECK =================
            const crmResults: any[] = Array.isArray(existingContact?.crm)
                ? [...existingContact.crm]
                : [];
            console.log("ContactRepository ~ upsert ~ crmResults:", crmResults)

            // ================= DNC CHECK =================
            let isDnc = false;

            if (phone) {
                const dncExist = await DncNumberModel.findOne({
                    company_uuid: userData?.companyUuid,
                    phone: phone,
                });

                isDnc = !!dncExist;
            }

            // ================= GROUP META =================
            const groupMeta = groups.map((group: any) => group._id);
            const inputIsVip = requestData?.is_vip;
            const inputIsBlocked = requestData?.is_blocked;
            const inputIsDnc = requestData?.is_dnc;

            const resolvedFlags = this.resolveContactFlags({
                existingContact,
                isVip: inputIsVip,
                isBlocked: inputIsBlocked,
                isDnc: inputIsDnc,
            });

            if (inputIsDnc === true) {
                Object.assign(resolvedFlags, this.applyTagToFlags("DNC"));
            } else if (inputIsVip === true) {
                Object.assign(resolvedFlags, this.applyTagToFlags("VIP"));
            } else if (inputIsBlocked === true) {
                Object.assign(resolvedFlags, this.applyTagToFlags("BLOCK"));
            }

            if (isDnc) {
                Object.assign(resolvedFlags, this.applyTagToFlags("DNC"));
            }

            // ================= BUILD UPDATE OBJECT =================
            const updateFields: Record<string, any> = {
                companyId: userData?.companyUuid,
                name: {
                    first: requestData?.name?.first || null,
                    last: requestData?.name?.last || null,
                },
                contact: {
                    email: requestData?.contact?.email || null,
                    phone,
                    phones: this.normalizeExtraPhones((requestData?.contact as any)?.phones, phone, (existingContact?.contact as any)?.phones),
                },
                profile: {
                    gender: requestData?.profile?.gender || null,
                    dob: requestData?.profile?.dob || null,
                    title: requestData?.profile?.title || null,
                    company: requestData?.profile?.company || null,
                    webpage: requestData?.profile?.webpage || null,
                    contactPic: requestData?.profile?.contactPic || null,
                },
                address: requestData?.address || {},
                social: requestData?.social || {},
                system: {
                    domain: requestData?.system?.domain || null,
                    extension: existingContact?.system?.extension || null,
                },
                is_vip: resolvedFlags.is_vip,
                is_blocked: resolvedFlags.is_blocked,
                is_dnc: resolvedFlags.is_dnc,
                tag: resolvedFlags.tag,
                crm: crmResults,
                type: type,
                mode: '',
                modeUuid: requestData?.modeUuid || null,
                agencyId: existingContact?.agencyId || null,
            };

            if (Object.prototype.hasOwnProperty.call(requestData || {}, "client_uuid")) {
                updateFields.client_uuid = requestData?.client_uuid || null;
            }

            // ================= UPSERT =================
            let contact;

            if (contactId) {
                const updateQuery: any = {
                    $set: {
                        ...updateFields,
                        groupMeta: groupMeta,
                    },
                    $addToSet: {
                        "meta.updatedBy": userData?.userUuid,
                    },
                    $setOnInsert: {
                        "meta.createdBy": userData?.userUuid,
                        "meta.createdByName": userData?.userName
                    },
                };

                contact = await ContactModel.findOneAndUpdate(
                    { _id: contactId, companyId: userData?.companyUuid },
                    updateQuery,
                    { returnDocument: "after", runValidators: true }
                );
            } else {
                const uniqueGroupMeta = [
                    ...new Map(groupMeta.map(id => [id.toString(), id])).values()
                ];

                contact = await ContactModel.create({
                    ...updateFields,
                    groupMeta: uniqueGroupMeta,
                    meta: {
                        createdBy: userData?.userUuid || null,
                        updatedBy: userData?.userUuid ? [userData.userUuid] : [],
                        createdByName: userData?.userName
                    },
                });
            }

            if (!skipCrmSync && contact?._id) try {
                const crmSettingsResponse = await CRMApiService.callCRMApi(
                    'get-settings-all',
                    "GET",
                    {},
                    userData
                );

                const settingsList = Array.isArray(crmSettingsResponse?.data?.data?.result)
                    ? crmSettingsResponse.data.data.result
                    : crmSettingsResponse?.data?.data?.result
                        ? [crmSettingsResponse.data.data.result]
                        : [];

                const syncedCrmResults: any[] = Array.isArray(contact?.crm)
                    ? [...contact.crm]
                    : [];

                for (const setting of settingsList) {
                    const crmType = setting?.type;
                    if (!crmType) {
                        continue;
                    }

                    const normalizedType = `${crmType}`.trim().toUpperCase().replace(/\s+/g, "_");
                    const existingCrm = syncedCrmResults.find((item: any) =>
                        `${item?.type || ""}`.trim().toUpperCase().replace(/\s+/g, "_") === normalizedType
                    );
                    if (existingCrm?.deleted === true) {
                        continue;
                    }

                    const existingCrmId = existingCrm?.id || null;
                    const shouldUpdateCrmContact = Boolean(existingCrmId);

                    if (!shouldUpdateCrmContact && setting?.settings?.createNewContacts !== true) {
                        continue;
                    }

                    try {
                        const targetCrm = `${crmType}`.toLowerCase().replace(/\s+/g, "_");
                        const crmDetailsPayload = this.getCrmDetailsPayload(targetCrm, (requestData as any)?.crm_details);
                        const url = `${targetCrm}/${shouldUpdateCrmContact ? "update-contact" : "create-contact"}`;
                        const crmSyncResponse = await CRMApiService.callCRMApi(
                            url,
                            "POST",
                            {
                                contactId: existingCrmId,
                                crmContactId: existingCrmId,
                                email: requestData?.contact?.email,
                                firstName: requestData?.name?.first,
                                lastName: requestData?.name?.last,
                                phone,
                                company: requestData?.profile?.company,
                                belongsTo: crmType,
                                ...crmDetailsPayload,
                            },
                            userData
                        );

                        const result = crmSyncResponse?.data?.data?.result;
                        const syncedCrmId = result?.id || existingCrmId;

                        if (syncedCrmId && existingCrm) {
                            existingCrm.id = syncedCrmId;
                            existingCrm.origin = existingCrm.origin || "SYSTEM";
                            existingCrm.deleted = existingCrm.deleted ?? false;
                        } else if (syncedCrmId) {
                            syncedCrmResults.push({ type: crmType, id: syncedCrmId, origin: "SYSTEM", deleted: false });
                        }
                    } catch (err: any) {
                        console.error("ContactRepository ~ upsert ~ crmSettingsResponse ~ err:", err)
                    }
                }

                contact = await ContactModel.findOneAndUpdate(
                    { _id: contact._id, companyId: userData?.companyUuid },
                    { $set: { crm: syncedCrmResults } },
                    { returnDocument: "after" }
                );
            } catch (err: any) {
                console.error("ContactRepository ~ upsert ~ settingsResponse ~ err:", err)
            }

            return { message: type === "CONTACT" ? "Contact saved successfully." : "Lead saved successfully.", data: contact };

        } catch (error: any) {
            console.error("ContactRepository ~ upsert ~ error:", error)
            if (error instanceof HttpException) throw error;
            throw new HttpException(422, error?.message || "Something went wrong");
        }
    }

    /* The extra numbers a contact carries, cleaned: E.164, no duplicates, never
       the primary number. `undefined` from the form keeps what is stored. */
    private static normalizeExtraPhones(
        input: unknown,
        primary: string | undefined,
        stored: unknown
    ): { label: string; number: string }[] {
        const source = Array.isArray(input) ? input : Array.isArray(stored) ? stored : [];
        const seen = new Set<string>(primary ? [primary] : []);
        const out: { label: string; number: string }[] = [];
        for (const item of source) {
            const raw = typeof item === "string" ? item : item?.number;
            const number = raw ? this.safeE164(raw) : "";
            if (!number || seen.has(number)) continue;
            seen.add(number);
            const label = String((typeof item === "object" && item?.label) || "other").trim().toLowerCase() || "other";
            out.push({ label, number });
        }
        return out;
    }

    /* E.164 or "" — the formatter throws on numbers it cannot parse (a
       16-digit test number, say), and a thrown plain Error used to crash the
       reply instead of becoming a 422. */
    private static safeE164(raw: unknown): string {
        try {
            return this.formatToE164(String(raw || "")) || "";
        } catch {
            return "";
        }
    }

    /* "Add to existing contact": one more number on a saved contact. */
    public static async addPhone(
        requestData: { contact_id: string; phone: string; label?: string },
        userData: IUser | undefined
    ): Promise<object | null> {
        const tenantDB = await this.getTenantDBFromUser(userData);
        const ContactModel = tenantDB.models.contact;
        const number = this.safeE164(requestData.phone);
        if (!number) throw new HttpException(422, "Please enter valid phone number.");
        const variants = this.buildPhoneVariants(number.replace(/\D/g, ""));
        const owner = await ContactModel.findOne({
            companyId: userData?.companyUuid,
            _id: { $ne: requestData.contact_id },
            $or: [
                { "contact.phone": { $in: variants } },
                { "contact.phones.number": { $in: variants } },
            ],
        }).select({ _id: 1, name: 1 }).lean();
        if (owner) {
            const name = `${(owner as any)?.name?.first || ""} ${(owner as any)?.name?.last || ""}`.trim();
            throw new HttpException(422, `That number is already saved${name ? ` under ${name}` : ""}.`);
        }
        const contact: any = await ContactModel.findOne({ _id: requestData.contact_id, companyId: userData?.companyUuid });
        if (!contact) throw new HttpException(404, "Contact not found.");
        if (contact?.contact?.phone === number) return contact.toObject();
        const phones = this.normalizeExtraPhones(
            [...(contact?.contact?.phones || []), { label: requestData.label, number }],
            contact?.contact?.phone,
            undefined
        );
        contact.set("contact.phones", phones);
        contact.markModified("contact");
        await contact.save();
        return contact.toObject();
    }

    public static async removePhone(
        requestData: { contact_id: string; phone: string },
        userData: IUser | undefined
    ): Promise<object | null> {
        const tenantDB = await this.getTenantDBFromUser(userData);
        const ContactModel = tenantDB.models.contact;
        const number = this.safeE164(requestData.phone) || String(requestData.phone || "").trim();
        const contact: any = await ContactModel.findOne({ _id: requestData.contact_id, companyId: userData?.companyUuid });
        if (!contact) throw new HttpException(404, "Contact not found.");
        const phones = (contact?.contact?.phones || []).filter((p: any) => p?.number !== number);
        contact.set("contact.phones", phones);
        contact.markModified("contact");
        await contact.save();
        return contact.toObject();
    }

    private static buildPhoneVariants(phone: string): string[] {
        const rawPhone = (phone || "").trim();
        const normalizedPhone = CommonHelper.removePlusPrefix(rawPhone);

        return Array.from(
            new Set(
                [
                    rawPhone,
                    normalizedPhone,
                    CommonHelper.ensurePlusPrefix(normalizedPhone as unknown as string),
                ].filter((value): value is string => Boolean(value))
            )
        );
    }

    private static buildPhoneDuplicateRegex(phone: string): RegExp | null {
        const phoneDedupKey = CommonHelper.normalizePhoneForDuplicateCheck(phone);

        if (!phoneDedupKey) {
            return null;
        }

        return new RegExp(`${CommonHelper.escapeRegex(phoneDedupKey)}$`);
    }

    private static buildWebhookContactLookupFilters({
        sourceCrmType,
        sourceCrmId,
    }: {
        sourceCrmType: string;
        sourceCrmId?: string | null;
        phone?: string | null;
        email?: string | null;
    }): any[] {
        const crmIdAsString = sourceCrmId ? `${sourceCrmId}` : "";
        const crmIdAsNumber = Number(crmIdAsString);
        const crmIdVariants = crmIdAsString
            ? Array.from(new Set([
                sourceCrmId,
                crmIdAsString,
                Number.isNaN(crmIdAsNumber) ? null : crmIdAsNumber,
            ].filter((value) => value !== null && value !== undefined && value !== "")))
            : [];
        const filters = [
            ...(crmIdVariants.length
                ? [
                    { crm: { $elemMatch: { type: sourceCrmType, id: { $in: crmIdVariants } } } },
                ]
                : []),
        ];

        return filters.length ? filters : [{ _id: null }];
    }

    private static async findWebhookContactFallback(
        ContactModel: any,
        companyId: string | undefined,
        phone?: string | null,
        email?: string | null,
    ): Promise<any | null> {
        const fallbackFilters = [
            ...(phone ? [{ "contact.phone": { $in: this.buildPhoneVariants(phone) } }] : []),
            ...(email ? [{ "contact.email": email }] : []),
        ];

        if (!companyId || !fallbackFilters.length) {
            return null;
        }

        return ContactModel.findOne({
            companyId,
            $or: fallbackFilters,
        });
    }

    private static buildMondayWebhookContactLookupFilters({
        sourceCrmType,
        sourceCrmId,
        phone,
        email,
    }: {
        sourceCrmType: string;
        sourceCrmId?: string | null;
        phone?: string | null;
        email?: string | null;
    }): any[] {
        const filters = this.buildWebhookContactLookupFilters({
            sourceCrmType,
            sourceCrmId,
        });

        if (phone) {
            const phoneVariants = this.buildPhoneVariants(phone);
            const phoneRegex = this.buildPhoneDuplicateRegex(phone);

            filters.push(
                ...(
                    phoneVariants.length
                        ? [{ "contact.phone": { $in: phoneVariants } }]
                        : []
                ),
                ...(
                    phoneRegex
                        ? [{ "contact.phone": { $regex: phoneRegex } }]
                        : []
                )
            );
        }

        if (email) {
            filters.push(
                { "contact.email": email },
                { "contact.email": { $regex: new RegExp(`^${CommonHelper.escapeRegex(email)}$`, "i") } }
            );
        }

        return filters.length ? filters : [{ _id: null }];
    }

    private static async syncWebhookCrmContacts({
        sourceCrmType,
        sourceCrmId,
        existingContact,
        userData,
        contactPayload,
        crmDetails,
        sourceOrigin = "CRM",
        skipTargetCrmSync = false,
        logContext,
    }: {
        sourceCrmType: string;
        sourceCrmId?: string | null;
        existingContact?: any;
        userData: IUser | null | undefined;
        contactPayload: {
            email?: string | null;
            firstName?: string | null;
            lastName?: string | null;
            phone?: string | null;
            company?: string | null;
        };
        crmDetails?: Record<string, any> | null;
        sourceOrigin?: "SYSTEM" | "CRM";
        skipTargetCrmSync?: boolean;
        logContext: string;
    }): Promise<any[]> {
        const crmResults: any[] = Array.isArray(existingContact?.crm)
            ? [...existingContact.crm]
            : [];

        const normalizedSourceCrmType = `${sourceCrmType}`.trim().toUpperCase().replace(/\s+/g, "_");
        const existingSourceCrm = crmResults.find((item: any) =>
            `${item?.type || ""}`.trim().toUpperCase().replace(/\s+/g, "_") === normalizedSourceCrmType
        );
        const existingSourceCrmOrigin = `${existingSourceCrm?.origin || ""}`.trim().toUpperCase();
        if (sourceCrmId && existingSourceCrm) {
            existingSourceCrm.id = sourceCrmId;
            existingSourceCrm.origin = existingSourceCrm.origin || sourceOrigin;
            existingSourceCrm.deleted = existingSourceCrm.deleted ?? false;
        } else if (sourceCrmId) {
            crmResults.push({ type: sourceCrmType, id: sourceCrmId, origin: sourceOrigin, deleted: false });
        }

        if (skipTargetCrmSync || existingSourceCrmOrigin === "SYSTEM") {
            return crmResults;
        }

        try {
            const crmSettingsResponse = await CRMApiService.callCRMApi(
                'get-settings-all',
                "GET",
                {},
                userData
            );

            const settingsList = Array.isArray(crmSettingsResponse?.data?.data?.result)
                ? crmSettingsResponse.data.data.result
                : crmSettingsResponse?.data?.data?.result
                    ? [crmSettingsResponse.data.data.result]
                    : [];

            for (const setting of settingsList) {
                const type = setting?.type;
                if (!type || type === sourceCrmType) {
                    continue;
                }

                const normalizedType = `${type}`.trim().toUpperCase().replace(/\s+/g, "_");
                const existingCrm = crmResults.find((item: any) =>
                    `${item?.type || ""}`.trim().toUpperCase().replace(/\s+/g, "_") === normalizedType
                );
                if (existingCrm?.deleted === true) {
                    continue;
                }

                const existingCrmId = existingCrm?.id || null;
                const shouldUpdateCrmContact = Boolean(existingCrmId);

                if (!shouldUpdateCrmContact && setting?.settings?.createNewContacts !== true) {
                    continue;
                }

                try {
                    const targetCrm = `${type}`.toLowerCase().replace(/\s+/g, "_");
                    const crmDetailsPayload = this.getCrmDetailsPayload(targetCrm, crmDetails);
                    const url = `${targetCrm}/${shouldUpdateCrmContact ? "update-contact" : "create-contact"}`;
                    const crmSyncResponse = await CRMApiService.callCRMApi(
                        url,
                        "POST",
                        {
                            contactId: existingCrmId,
                            crmContactId: existingCrmId,
                            ...contactPayload,
                            ...crmDetailsPayload,
                        },
                        userData
                    );

                    const result = crmSyncResponse?.data?.data?.result;
                    const syncedCrmId = result?.id || existingCrmId;

                    if (syncedCrmId && existingCrm) {
                        existingCrm.id = syncedCrmId;
                        existingCrm.deleted = existingCrm.deleted ?? false;
                    } else if (syncedCrmId) {
                        crmResults.push({ type, id: syncedCrmId, origin: "CRM", deleted: false });
                    }
                } catch (err: any) {
                    console.error(`ContactRepository ~ ${logContext} ~ crmSyncResponse ~ err:`, err)
                }
            }
        } catch (err: any) {
            console.error(`ContactRepository ~ ${logContext} ~ crmSettingsResponse ~ err:`, err)
        }

        return crmResults;
    }

    private static async saveWebhookContact({
        ContactModel,
        existingContact,
        transformedData,
        userData,
        sourceCrmType,
        sourceCrmId,
        allowContactFallback,
    }: {
        ContactModel: any;
        existingContact?: any;
        transformedData: Record<string, any>;
        userData: IUser | null | undefined;
        sourceCrmType?: string | null;
        sourceCrmId?: string | null;
        allowContactFallback?: boolean;
    }): Promise<any> {
        const updateContact = (contactId: any, data: Record<string, any> = transformedData) => ContactModel.findOneAndUpdate(
            { _id: contactId },
            {
                $set: data,
                $addToSet: {
                    "meta.updatedBy": userData?.userUuid
                }
            },
            { returnDocument: "after" }
        );

        if (existingContact) {
            return updateContact(existingContact._id);
        }

        const crmIdAsString = sourceCrmId ? `${sourceCrmId}` : "";
        const crmIdAsNumber = Number(crmIdAsString);
        const crmIdVariants = crmIdAsString
            ? Array.from(new Set([
                sourceCrmId,
                crmIdAsString,
                Number.isNaN(crmIdAsNumber) ? null : crmIdAsNumber,
            ].filter((value) => value !== null && value !== undefined && value !== "")))
            : [];
        const normalizedCrmType = sourceCrmType
            ? `${sourceCrmType}`.trim().toUpperCase().replace(/\s+/g, "_")
            : "";
        const companyId = transformedData?.companyId;
        const crmIdQuery = companyId && normalizedCrmType && crmIdVariants.length
            ? {
                companyId,
                "crm.type": normalizedCrmType,
                "crm.id": { $in: crmIdVariants },
            }
            : null;

        if (crmIdQuery) {
            const contactByCrmId = await ContactModel.findOne(crmIdQuery);

            if (contactByCrmId) {
                return updateContact(contactByCrmId._id);
            }

            if (allowContactFallback) {
                const fallbackFilters = [
                    ...(transformedData?.contact?.phone ? [{ "contact.phone": transformedData.contact.phone }] : []),
                    ...(transformedData?.contact?.email ? [{ "contact.email": transformedData.contact.email }] : []),
                ];

                if (fallbackFilters.length) {
                    const contactByDetails = await ContactModel.findOne({
                        companyId,
                        $or: fallbackFilters,
                    });

                    if (contactByDetails) {
                        const existingCrmItems = Array.isArray(contactByDetails?.crm)
                            ? [...contactByDetails.crm]
                            : [];
                        const incomingCrmItems = Array.isArray(transformedData?.crm)
                            ? transformedData.crm
                            : [];
                        const mergedCrmMap = new Map<string, any>();

                        for (const crmItem of existingCrmItems) {
                            const crmType = `${crmItem?.type || ""}`.trim().toUpperCase().replace(/\s+/g, "_");
                            if (crmType) {
                                mergedCrmMap.set(crmType, crmItem);
                            }
                        }

                        for (const crmItem of incomingCrmItems) {
                            const crmType = `${crmItem?.type || ""}`.trim().toUpperCase().replace(/\s+/g, "_");
                            if (!crmType) {
                                continue;
                            }

                            const existingCrmItem = mergedCrmMap.get(crmType) || {};
                            mergedCrmMap.set(crmType, {
                                ...existingCrmItem,
                                ...crmItem,
                                type: crmType,
                                origin: crmType === normalizedCrmType ? "SYSTEM" : (existingCrmItem?.origin || crmItem?.origin),
                                deleted: crmItem?.deleted ?? existingCrmItem?.deleted ?? false,
                            });
                        }

                        const existingCrmMeta = contactByDetails?.crmMeta && typeof contactByDetails.crmMeta === "object" && !Array.isArray(contactByDetails.crmMeta)
                            ? contactByDetails.crmMeta
                            : {};
                        const fallbackCrmMeta = existingCrmMeta?.sourceCrm
                            ? {
                                ...existingCrmMeta,
                                lastSyncedCrm: normalizedCrmType,
                                lastSyncedAt: new Date(),
                            }
                            : {
                                ...existingCrmMeta,
                                lastSyncedCrm: normalizedCrmType,
                                lastSyncedAt: new Date(),
                            };

                        return updateContact(contactByDetails._id, {
                            ...transformedData,
                            system: {
                                ...transformedData?.system,
                                extension: contactByDetails?.system?.extension || transformedData?.system?.extension || null,
                            },
                            crm: Array.from(mergedCrmMap.values()),
                            crmMeta: fallbackCrmMeta,
                            agencyId: contactByDetails?.agencyId || transformedData?.agencyId || null,
                        });
                    }
                }
            }
        }

        return ContactModel.create({
            ...transformedData,
            meta: {
                createdBy: userData?.userUuid || null,
                updatedBy: userData?.userUuid ? [userData.userUuid] : [],
            }
        });
    }

    private static buildWebhookCrmMeta(existingContact: any, sourceCrmType: string, crmResults?: any[]): Record<string, any> {
        const existingCrmMeta = existingContact?.crmMeta && typeof existingContact.crmMeta === "object" && !Array.isArray(existingContact.crmMeta)
            ? existingContact.crmMeta
            : {};
        const normalizedSourceCrmType = `${sourceCrmType}`.trim().toUpperCase().replace(/\s+/g, "_");
        const crmItems = Array.isArray(crmResults)
            ? crmResults
            : Array.isArray(existingContact?.crm)
                ? existingContact.crm
                : [];
        const existingSourceCrm = crmItems.find((item: any) =>
            `${item?.type || ""}`.trim().toUpperCase().replace(/\s+/g, "_") === normalizedSourceCrmType
        );
        const isSystemOriginCrm = `${existingSourceCrm?.origin || ""}`.trim().toUpperCase() === "SYSTEM";

        if (isSystemOriginCrm && !existingCrmMeta?.sourceCrm) {
            return {
                ...existingCrmMeta,
                lastSyncedCrm: sourceCrmType,
                lastSyncedAt: new Date(),
            };
        }

        return {
            ...existingCrmMeta,
            sourceCrm: existingCrmMeta?.sourceCrm || sourceCrmType,
            lastSyncedCrm: sourceCrmType,
            lastSyncedAt: new Date(),
        };
    }

    private static splitWebhookName(fullName: string | null | undefined): { firstName: string | null; lastName: string | null } {
        const normalizedName = `${fullName || ""}`.trim();
        if (!normalizedName) {
            return { firstName: null, lastName: null };
        }

        const parts = normalizedName.split(/\s+/).filter(Boolean);
        if (!parts.length) {
            return { firstName: null, lastName: null };
        }

        return {
            firstName: parts[0] || null,
            lastName: parts.length > 1 ? parts.slice(1).join(" ") : null,
        };
    }

    private static tryFormatWebhookPhone(
        rawPhone: string | null | undefined,
        countryCode?: string | null
    ): string | null {
        const normalizedPhone = `${rawPhone || ""}`.trim();
        if (!normalizedPhone) {
            return null;
        }

        try {
            return this.formatToE164(normalizedPhone);
        } catch {
            const normalizedCountryCode = `${countryCode || ""}`.trim().toUpperCase();
            if (!normalizedCountryCode) {
                return null;
            }

            try {
                const parsed = phoneUtil.parseAndKeepRawInput(normalizedPhone, normalizedCountryCode);

                if (!phoneUtil.isValidNumber(parsed)) {
                    return null;
                }

                return phoneUtil.format(parsed, PhoneNumberFormat.E164);
            } catch {
                return null;
            }
        }
    }

    private static extractMondayColumnValue(columnValue: any): { phone?: string | null; email?: string | null; text?: string | null } {
        if (!columnValue || typeof columnValue !== "object") {
            return {};
        }

        const rawValue = columnValue?.value && typeof columnValue.value === "object" && !Array.isArray(columnValue.value)
            ? columnValue.value
            : {};
        const phone = rawValue?.phone || columnValue?.phone || null;
        const email = rawValue?.email || columnValue?.email || null;
        const text = columnValue?.text || rawValue?.text || rawValue?.label || null;

        return {
            phone: phone ? `${phone}`.trim() : null,
            email: email ? `${email}`.trim() : null,
            text: text ? `${text}`.trim() : null,
        };
    }

    private static normalizeMondayWebhook(requestData: any): {
        eventType: string;
        sourceCrmId: string | null;
        itemName: string | null;
        firstName: string | null;
        lastName: string | null;
        phone: string | null;
        email: string | null;
        isDeletion: boolean;
        boardId: string | null;
        columnId: string | null;
        columnTitle: string | null;
        columnType: string | null;
        countryShortName: string | null;
        rawPhone: string | null;
        metadata: Record<string, any>;
    } {
        const eventPayload = requestData?.event && typeof requestData.event === "object"
            ? requestData.event
            : requestData?.payload && typeof requestData.payload === "object"
                ? requestData.payload
                : requestData?.data && typeof requestData.data === "object"
                    ? requestData.data
                    : requestData;
        const eventType = `${requestData?.type || requestData?.eventType || requestData?.subscriptionType || eventPayload?.type || eventPayload?.event || ""}`.trim().toLowerCase();
        const itemName = (
            eventPayload?.pulseName ||
            eventPayload?.itemName ||
            requestData?.pulseName ||
            requestData?.itemName ||
            requestData?.item_name ||
            eventPayload?.pulse_name ||
            eventPayload?.item_name ||
            null
        );
        const sourceCrmIdRaw = (
            eventPayload?.pulseId ||
            eventPayload?.itemId ||
            eventPayload?.item_id ||
            requestData?.pulseId ||
            requestData?.itemId ||
            requestData?.item_id ||
            eventPayload?.pulse_id ||
            eventPayload?.item_id ||
            eventPayload?.id ||
            null
        );
        const columnValues = Array.isArray(eventPayload?.columnValues)
            ? eventPayload.columnValues
            : Array.isArray(requestData?.columnValues)
                ? requestData.columnValues
                : [];
        const rawColumns = [
            ...columnValues,
            eventPayload?.column && typeof eventPayload.column === "object" ? eventPayload.column : null,
            eventPayload?.value && typeof eventPayload.value === "object" ? {
                value: eventPayload.value,
                text: eventPayload?.text || null,
                type: eventPayload?.columnType,
                title: eventPayload?.columnTitle,
                id: eventPayload?.columnId,
            } : null,
        ].filter(Boolean);

        let extractedPhone: string | null = null;
        let extractedEmail: string | null = null;

        for (const rawColumn of rawColumns) {
            const columnType = `${rawColumn?.type || rawColumn?.columnType || ""}`.trim().toLowerCase();
            const columnTitle = `${rawColumn?.title || rawColumn?.columnTitle || ""}`.trim().toLowerCase();
            const extracted = this.extractMondayColumnValue(rawColumn);

            if (!extractedPhone && (columnType === "phone" || columnTitle === "phone" || columnTitle.includes("phone"))) {
                extractedPhone = extracted.phone || extracted.text || null;
            }

            if (!extractedEmail && (columnType === "email" || columnTitle === "email" || columnTitle.includes("email"))) {
                extractedEmail = extracted.email || extracted.text || null;
            }
        }

        const countryShortName = (
            eventPayload?.value?.countryShortName ||
            eventPayload?.value?.country_short_name ||
            requestData?.value?.countryShortName ||
            requestData?.value?.country_short_name ||
            null
        );
        const rawPhone = (
            eventPayload?.value?.phone ||
            requestData?.value?.phone ||
            extractedPhone ||
            eventPayload?.phone ||
            requestData?.phone ||
            null
        );
        const phone = this.tryFormatWebhookPhone(rawPhone, countryShortName);
        const email = (
            eventPayload?.value?.email ||
            requestData?.value?.email ||
            extractedEmail ||
            eventPayload?.email ||
            requestData?.email ||
            null
        );
        const { firstName, lastName } = this.splitWebhookName(itemName);
        const boardId = (
            eventPayload?.boardId ||
            eventPayload?.board_id ||
            requestData?.boardId ||
            requestData?.board_id ||
            eventPayload?.board_id ||
            null
        );
        const columnId = (
            eventPayload?.columnId ||
            eventPayload?.column_id ||
            requestData?.columnId ||
            requestData?.column_id ||
            eventPayload?.column_id ||
            null
        );
        const columnTitle = (
            eventPayload?.columnTitle ||
            eventPayload?.column_title ||
            requestData?.columnTitle ||
            requestData?.column_title ||
            eventPayload?.column_title ||
            null
        );
        const columnType = (
            eventPayload?.columnType ||
            eventPayload?.column_type ||
            requestData?.columnType ||
            requestData?.column_type ||
            eventPayload?.column_type ||
            null
        );

        return {
            eventType,
            sourceCrmId: sourceCrmIdRaw !== null && sourceCrmIdRaw !== undefined && sourceCrmIdRaw !== ""
                ? `${sourceCrmIdRaw}`
                : null,
            itemName: itemName ? `${itemName}`.trim() : null,
            firstName,
            lastName,
            phone,
            email: email ? `${email}`.trim() : null,
            isDeletion: eventType === "delete_pulse",
            boardId: boardId ? `${boardId}` : null,
            columnId: columnId ? `${columnId}` : null,
            columnTitle: columnTitle ? `${columnTitle}` : null,
            columnType: columnType ? `${columnType}` : null,
            countryShortName: countryShortName ? `${countryShortName}`.trim().toUpperCase() : null,
            rawPhone: rawPhone ? `${rawPhone}`.trim() : null,
            metadata: {
                eventType,
                itemId: sourceCrmIdRaw,
                itemName: itemName ? `${itemName}`.trim() : null,
                boardId: boardId ? `${boardId}` : null,
                columnId: columnId ? `${columnId}` : null,
                columnTitle: columnTitle ? `${columnTitle}` : null,
                columnType: columnType ? `${columnType}` : null,
                countryShortName: countryShortName ? `${countryShortName}`.trim().toUpperCase() : null,
                rawPhone: rawPhone ? `${rawPhone}`.trim() : null,
                rawEmail: email ? `${email}`.trim() : null,
                rawEvent: eventPayload,
                receivedAt: new Date(),
            },
        };
    }

    private static mergeCrmDetails(existingValue: unknown, incomingValue: unknown[]): unknown[] {
        const existingItems = Array.isArray(existingValue)
            ? existingValue
            : existingValue
                ? [existingValue]
                : [];

        const mergedMap = new Map<string, Record<string, unknown>>();

        for (const rawEntry of [...existingItems, ...incomingValue]) {
            if (!rawEntry || typeof rawEntry !== "object" || Array.isArray(rawEntry)) {
                continue;
            }

            const entry = rawEntry as Record<string, unknown>;
            const type = typeof entry.type === "string" ? entry.type.trim() : "";

            if (!type) {
                continue;
            }

            mergedMap.set(type.toLowerCase(), {
                ...entry,
                type,
            });
        }

        return Array.from(mergedMap.values()).map((detail: any) => ({
            ...detail,
            type: detail?.type
                ? `${detail.type}`.trim().toUpperCase().replace(/\s+/g, "_")
                : detail?.type,
        }));
    }

    private static async resolveGroupMeta(
        ContactGroupModel: any,
        belongsTo: IContactRequest["belongsTo"],
        companyId: string | undefined,
    ): Promise<IGroupNewMeta[] | undefined> {
        try {
            if (!belongsTo) {
                belongsTo = "DEFAULT";
            }

            const groupValue = `${belongsTo}`.trim();

            if (!groupValue) {
                return [];
            }

            const escapedGroupValue = CommonHelper.escapeRegex(groupValue);

            const normalizedSlug = groupValue
                .toLowerCase()
                .replace(/\s+/g, "_")
                .replace(/[^a-z0-9_]+/g, "_")
                .replace(/^_+|_+$/g, "");
            const legacyNormalizedSlug = groupValue
                .toLowerCase()
                .replace(/[^a-z0-9]+/g, "-")
                .replace(/^-+|-+$/g, "");

            const group = await ContactGroupModel.findOne({
                companyId,
                $or: [
                    ...(Types.ObjectId.isValid(groupValue) ? [{ _id: groupValue }] : []),
                    { groupName: { $regex: escapedGroupValue, $options: "i" } },
                    { slug: normalizedSlug },
                    { slug: legacyNormalizedSlug },
                ],
            })
                .select("_id")
                .lean();

            if (!group?._id) {
                throw new HttpException(422, "Contact group does not exist.");
            }

            return [group._id];
        } catch (error: unknown) {
            if (error instanceof HttpException) throw error;

            if (error instanceof Error) {
                throw new HttpException(422, error.message);
            }

            throw new HttpException(500, "Internal Server Error");
        }
    }

    private static async resolveGoogleBulkGroupMeta(ContactGroupModel: any, companyId: string | undefined): Promise<IGroupNewMeta[]> {
        if (!companyId) {
            return [];
        }

        const googleGroup = await ContactGroupModel.findOne({
            companyId,
            generatedBy: "SYSTEM",
            type: "CONTACT",
            slug: "google",
        })
            .select("_id")
            .lean();

        return googleGroup?._id ? [googleGroup._id] : [];
    }

    public static async delete(
        requestData: IContactUuId,
        userData: IUser | null | undefined
    ): Promise<object> {
        try {
            if (!requestData) {
                throw new HttpException(422, `No data received.`);
            }

            if (
                !Array.isArray(requestData.contact_uuid) ||
                requestData.contact_uuid.length === 0
            ) {
                throw new HttpException(422, `At least one Contact ID is required.`);
            }

            const invalidIds = requestData.contact_uuid.filter(
                (id) => !Types.ObjectId.isValid(id)
            );

            if (invalidIds.length > 0) {
                throw new HttpException(422, `One or more contact IDs are invalid.`);
            }

            const tenantDB = await this.getTenantDBFromUser(userData);
            const ContactModal = tenantDB.models.contact;

            const objectIds = requestData.contact_uuid.map(
                (id) => new Types.ObjectId(String(id))
            );

            const contacts = await ContactModal.find(
                {
                    _id: { $in: objectIds },
                    companyId: String(userData?.companyUuid),
                }
            ).lean();

            if (!contacts.length) {
                throw new HttpException(404, `No matching contacts found.`);
            }

            const foundIds = contacts.map((contact: any) => contact._id.toString());
            const users = contacts.map((contact: any) => ({ _id: contact?._id, phone: contact?.contact?.phone?.toString() }));

            const missingIds = requestData.contact_uuid.filter(
                (id) => !foundIds.includes(id)
            );

            if (missingIds.length > 0) {
                throw new HttpException(
                    404,
                    `Some Contact IDs do not exist or do not belong to this company.`
                );
            }

            for (const user of contacts) {
                if (!Array.isArray(user?.crm)) {
                    continue;
                }

                for (const crmDetail of user.crm) {
                    const type = `${crmDetail?.type || ""}`.trim().toUpperCase().replace(/\s+/g, "_");
                    const crmContactId = crmDetail?.id;
                    const crmOrigin = `${crmDetail?.origin || ""}`.trim().toUpperCase();

                    if (!type || !crmContactId || crmOrigin !== "SYSTEM" || crmDetail?.deleted === true) {
                        continue;
                    }

                    try {
                        const targetCrm = `${type}`.toLowerCase().replace(/\s+/g, "_");
                        console.log("ContactRepository ~ delete ~ targetCrm:", targetCrm)
                        const crmDetailsPayload = this.getCrmDetailsPayload(targetCrm, (requestData as any)?.crm_details);
                        console.log("ContactRepository ~ delete ~ crmDetailsPayload:", crmDetailsPayload)

                        const crmPayload = {
                            contactId: crmContactId,
                            crmContactId,
                            ...crmDetailsPayload,
                        }
                        console.log("ContactRepository ~ delete ~ crmPayload:", crmPayload);

                        await CRMApiService.callCRMApi(
                            `${targetCrm}/delete-contact`,
                            "DELETE",
                            crmPayload,
                            userData
                        );
                    } catch (crmError: any) {
                        console.error("CRM DELETE FAILED:", crmError?.message);
                    }
                }
            }

            const deleted = await ContactModal.deleteMany({
                _id: { $in: objectIds },
                companyId: String(userData?.companyUuid),
            });

            if (!deleted.deletedCount) {
                throw new HttpException(404, "No contacts were deleted.");
            }

            return {
                messages: "Contacts deleted successfully.",
                deleted_count: deleted.deletedCount,
                deleted_users: users
            };
        } catch (error: any) {
            throw new HttpException(422, error.message);
        }
    }

    public static async contactSearch(request: ContactSearchRequest, hookData: IHook | null | undefined): Promise<object | boolean | null> {
        try {
            const clean = request.phone.replace(/\D/g, "");

            if (!clean) return null;

            const searchFormats = this.buildPhoneVariants(clean);

            const tenantDB = await this.getTenantDBForWebhook(hookData);
            const ContactModal = tenantDB.models.contact;
            const query: Record<string, any> = {
                companyId: String(request.company_uuid),
                $or: [
                    { "contact.phone": { $in: searchFormats } },
                    { "contact.phones.number": { $in: searchFormats } },
                ],
            };

            if (request.type) {
                query.type = request.type;
            }

            const contact: any = await ContactModal.findOne(query)
                .select({
                    _id: 1,
                    "name.first": 1,
                    "name.last": 1,
                    "contact.email": 1,
                    "contact.phone": 1,
                    "profile.gender": 1,
                    "profile.dob": 1,
                    address: 1,
                    crm: 1,
                    is_vip: 1,
                    is_blocked: 1,
                    is_dnc: 1,
                    tag: 1,
                    type: 1,
                })
                .lean();

            if (!contact) return null;

            let response: any = {
                contactUuid: contact._id.toString(),  // safer
                firstName: contact?.name?.first ?? null,
                lastName: contact?.name?.last ?? null,
                email: contact?.contact?.email ?? null,
                phone: contact?.contact?.phone ?? null,
                gender: contact?.profile?.gender ?? null,
                dob: contact?.profile?.dob ?? null,
                address: contact?.address ?? null,
                is_vip: Boolean(contact?.is_vip),
                is_blocked: Boolean(contact?.is_blocked),
                is_dnc: Boolean(contact?.is_dnc),
                tag: contact?.tag ?? "STANDARD",
                type: contact?.type ?? null,
            };

            const sourceCRM = [...new Set(contact.crm?.hubSpotCrmDetails?.filter(x => !x.error)?.map(x => x.type))].join(',');;

            if (sourceCRM) {
                response = { ...response, sourceCRM }
            }

            return response;
        } catch (error: any) {
            console.error("ContactRepository ~ contactSearch ~ error:", error);
            throw new HttpException(422, error?.message);
        }
    }

    public static async contactInfo(request: ContactSearchRequest, userData: IUser | null | undefined): Promise<object | boolean | null> {
        try {
            const clean = `${request.phone || ""}`.replace(/\+/g, "").replace(/\D/g, "");
            if (!clean) return null;

            const searchFormats = this.buildPhoneVariants(clean);            

            const tenantDB = await this.getTenantDBFromUser(userData);
            const ContactModel = tenantDB.models.contact;
            const phoneFilter = {
                $or: [
                    { "contact.phone": { $in: searchFormats } },
                    { "contact.phones.number": { $in: searchFormats } },
                    {
                        $expr: {
                            $eq: [
                                {
                                    $replaceAll: {
                                        input: "$contact.phone",
                                        find: "+",
                                        replacement: "",
                                    },
                                },
                                clean,
                            ],
                        },
                    },
                ],
            };

            const requestedType = `${request?.type || ""}`.trim().toUpperCase();
            const searchOrder: Array<"CONTACT" | "LEAD"> = requestedType === "CONTACT" || requestedType === "LEAD" ? [requestedType] : ["CONTACT", "LEAD"];

            for (const type of searchOrder) {
                const typeFilter = type === "CONTACT"
                    ? {
                        $or: [
                            { type: "CONTACT" },
                            { type: { $exists: false } },
                        ],
                    }
                    : { type: "LEAD" };

                const getDetail = await ContactModel.findOne({
                    companyId: String(userData?.companyUuid),
                    $and: [phoneFilter, typeFilter],
                }).lean();

                if (getDetail) {
                    return getDetail;
                }
            }

            return null;
        } catch (error: any) {
            throw new HttpException(422, `${error?.message} `);
        }
    }

    public static async hubspotWebhook(
        requestData: IContactWebhookRequest,
        userData: IUser | null | undefined
    ): Promise<object | void> {
        console.log("ContactRepository ~ hubspotWebhook ~ requestData:", requestData)

        try {
            const rawPhone = requestData?.contact?.properties?.phone?.toString()?.trim();
            const phone = rawPhone ? (rawPhone.startsWith("+") ? rawPhone : `+${rawPhone}`) : undefined;

            const email = requestData?.contact?.properties?.email;
            const sourceCrmType = "HUBSPOT";
            const hubspotEvents = Array.isArray((requestData as any)?.events)
                ? (requestData as any).events
                : [];
            const hubspotEvent = (requestData as any)?.event || hubspotEvents[0] || {};
            const sourceCrmId = requestData?.contact?.id
                ? `${requestData.contact.id}`
                : hubspotEvent?.objectId
                    ? `${hubspotEvent.objectId}`
                    : null;
            const hubspotDeletionIds = Array.from(new Set([
                requestData?.contact?.id,
                hubspotEvent?.objectId,
                ...hubspotEvents.map((event: any) => event?.objectId),
                ...((Array.isArray((requestData as any)?.contacts) ? (requestData as any).contacts : [])
                    .map((contact: any) => contact?.id || contact?.objectId || contact?.contact_id)),
                ...((Array.isArray((requestData as any)?.contactIds) ? (requestData as any).contactIds : [])),
                ...((Array.isArray((requestData as any)?.objectIds) ? (requestData as any).objectIds : [])),
                ...((Array.isArray((requestData as any)?.ids) ? (requestData as any).ids : [])),
            ].filter((value) => value !== null && value !== undefined && value !== "")));
            const hasBulkHubspotDeletionEvent = hubspotEvents.some((event: any) =>
                event?.subscriptionType == 'contact.deletion' ||
                event?.subscriptionType == 'object.deletion' ||
                event?.changeFlag == 'DELETED'
            );
            const isHubspotDeletion =
                requestData.subscriptionType == 'object.deletion' ||
                requestData.subscriptionType == 'contact.deletion' ||
                hubspotEvent?.subscriptionType == 'contact.deletion' ||
                hubspotEvent?.changeFlag == 'DELETED' ||
                hasBulkHubspotDeletionEvent;

            if (!isHubspotDeletion && !phone) {
                return { message: "Phone number is missing. Contact was not saved." };
            }

            const tenantDB = await this.getTenantDBFromUser(userData);
            const ContactModel = tenantDB.models.contact;
            const ContactGroupModel = tenantDB.models.contact_group;

            // ================= EXISTING CONTACT =================
            if (isHubspotDeletion) {
                const crmIdVariants = hubspotDeletionIds.flatMap((id: any) => {
                    const idAsString = `${id}`;
                    const idAsNumber = Number(idAsString);
                    return [
                        id,
                        idAsString,
                        Number.isNaN(idAsNumber) ? null : idAsNumber,
                    ];
                }).filter((value) => value !== null && value !== undefined && value !== "");
                const deleteLookupFilters = crmIdVariants.length
                    ? [{ crm: { $elemMatch: { type: sourceCrmType, id: { $in: crmIdVariants } } } }]
                    : [];

                if (deleteLookupFilters.length) {
                    const crmArrayFilter: any = { "crmItem.type": sourceCrmType };
                    if (crmIdVariants.length) {
                        crmArrayFilter["crmItem.id"] = { $in: crmIdVariants };
                    }

                    await ContactModel.updateMany(
                        {
                            companyId: userData?.companyUuid,
                            crm: { $type: "array" },
                            $or: deleteLookupFilters,
                        },
                        {
                            $set: {
                                "crm.$[crmItem].deleted": true,
                                "crmMeta.lastSyncedCrm": sourceCrmType,
                                "crmMeta.lastSyncedAt": new Date(),
                            },
                        },
                        { arrayFilters: [crmArrayFilter] }
                    );
                }

                return { message: "Contact deleted successfully." };
            }

            const contactLookupFilters = this.buildWebhookContactLookupFilters({
                sourceCrmType,
                sourceCrmId,
                phone,
                email,
            });

            let existingContact = await ContactModel.findOne({
                companyId: userData?.companyUuid,
                $or: contactLookupFilters
            });
            const webhookFallbackContact = !existingContact
                ? await this.findWebhookContactFallback(ContactModel, userData?.companyUuid, phone, email)
                : null;
            if (webhookFallbackContact) {
                existingContact = webhookFallbackContact;
            }
            const shouldTreatWebhookAsSystem = this.isIntegrationWebhook(requestData) || Boolean(webhookFallbackContact);

            let crmResults = Array.isArray(existingContact?.crm) ? [...existingContact.crm] : [];
            if (!isHubspotDeletion) {
                crmResults = await this.syncWebhookCrmContacts({
                    sourceCrmType,
                    sourceCrmId,
                    existingContact,
                    userData,
                    contactPayload: {
                        email,
                        firstName: requestData?.contact?.properties?.firstname,
                        lastName: requestData?.contact?.properties?.lastname,
                        phone,
                        company: null,
                    },
                    crmDetails: requestData as any,
                    sourceOrigin: shouldTreatWebhookAsSystem ? "SYSTEM" : "CRM",
                    skipTargetCrmSync: shouldTreatWebhookAsSystem,
                    logContext: "hubspotWebhook",
                });
            }

            // ================= TRANSFORM =================
            const transformedData: any = {
                companyId: userData?.companyUuid,
                name: {
                    first: requestData?.contact?.properties?.firstname || null,
                    last: requestData?.contact?.properties?.lastname || null,
                },
                contact: {
                    phone,
                    email: email || null,
                },
                profile: {
                    gender: null,
                    dob: null,
                    title: null,
                    company: null,
                    webpage: null,
                    contactPic: null,
                },
                system: {
                    domain: null,
                    extension: existingContact?.system?.extension || null,
                },
                ...this.resolveContactFlags({
                    existingContact,
                }),
                crm: crmResults,
                crmMeta: this.buildWebhookCrmMeta(existingContact, sourceCrmType, crmResults),
                mode: "hubspot",
                agencyId: existingContact?.agencyId || null,
            };

            const contactDetail = await this.saveWebhookContact({
                ContactModel,
                existingContact,
                transformedData,
                userData,
                sourceCrmType,
                sourceCrmId,
                allowContactFallback: shouldTreatWebhookAsSystem,
            });


            return { message: "Contact saved successfully.", data: contactDetail };

        } catch (error: unknown) {
            if (error instanceof HttpException) throw error;

            if (error instanceof Error) {
                throw new HttpException(422, error.message);
            }

            throw new HttpException(500, "Internal Server Error");
        }
    }

    public static async hubspotWebhookLegacy(
        requestData: IContactWebhookRequest,
        userData: IUser | null | undefined
    ): Promise<object | void> {

        try {
            const rawPhone = requestData?.contact?.properties?.phone?.toString()?.trim();
            const phone = rawPhone ? (rawPhone.startsWith("+") ? rawPhone : `+${rawPhone}`) : undefined;

            const email = requestData?.contact?.properties?.email;

            if (requestData.subscriptionType != 'object.deletion' && !phone) {
                return { message: "Phone number is missing. Contact was not saved." };
            }

            const tenantDB = await this.getTenantDBFromUser(userData);
            const ContactModel = tenantDB.models.contact;
            const ContactGroupModel = tenantDB.models.contact_group;

            // ================= EXISTING CONTACT =================
            if (requestData.subscriptionType == 'object.deletion') {
                const existingContact: any = await ContactModel.findOne({
                    companyId: userData?.companyUuid,
                    "crm.crmContactId": requestData?.contact?.id
                }).lean();

                if (existingContact?._id) {
                    const existingCrmDetails = Array.isArray(existingContact?.crm?.hubSpotCrmDetails)
                        ? existingContact.crm.hubSpotCrmDetails
                        : [];

                    const updatedCrmDetails = existingCrmDetails.map((detail: any) => {
                        const detailType = `${detail?.type || ""}`.trim().toUpperCase();

                        if (detailType === "HUBSPOT") {
                            return {
                                ...detail,
                                is_deleted: true,
                            };
                        }

                        return detail;
                    });

                    await ContactModel.findOneAndUpdate(
                        { _id: existingContact._id },
                        {
                            $set: {
                                is_deleted_on_crm: true,
                                "crm.hubSpotCrmDetails": updatedCrmDetails,
                            },
                        }
                    );
                }

                return { message: "Contact deleted successfully." };
            }

            const existingContact = await ContactModel.findOne({
                companyId: userData?.companyUuid,
                $or: [
                    { "contact.phone": phone },
                    { "contact.email": email }
                ]
            });

            const hubspotCRMObject = {
                type: "HUBSPOT",
                contactId: requestData?.contact?.id,
            };

            // ================= TRANSFORM =================
            const transformedData: any = {
                companyId: userData?.companyUuid,
                name: {
                    first: requestData?.contact?.properties?.firstname || null,
                    last: requestData?.contact?.properties?.lastname || null,
                },
                contact: {
                    phone,
                    email: email || null,
                },
                profile: {
                    gender: null,
                    dob: null,
                    title: null,
                    company: null,
                    webpage: null,
                    contactPic: null,
                },
                system: {
                    domain: null,
                    extension: existingContact?.system?.extension || null,
                },
                ...this.resolveContactFlags({
                    existingContact,
                }),
                crm: {
                    crmId: existingContact?.crm?.crmId || null,
                    crmContactId: existingContact?.crm?.crmContactId || null,
                    fetchContactWhichCrm: "HUBSPOT",
                    hubSpotCrmDetails: this.mergeCrmDetails(
                        existingContact?.crm?.hubSpotCrmDetails,
                        [hubspotCRMObject]
                    ),
                },
                mode: "hubspot",
                agencyId: existingContact?.agencyId || null,
            };

            // ================= GROUP META =================
            const groupMeta = await this.resolveGroupMeta(
                ContactGroupModel,
                requestData?.belongsTo,
                userData?.companyUuid,
            );

            let contactDetail: any;

            // ================= UPSERT =================
            if (existingContact) {
                contactDetail = await ContactModel.findOneAndUpdate(
                    { _id: existingContact._id },
                    {
                        $set: transformedData,

                        ...(groupMeta?.length
                            ? {
                                $addToSet: {
                                    groupMeta: { $each: groupMeta },
                                    "meta.updatedBy": userData?.userUuid
                                }
                            }
                            : {
                                $addToSet: {
                                    "meta.updatedBy": userData?.userUuid
                                }
                            })
                    },
                    { returnDocument: "after" }
                );
            } else {
                contactDetail = await ContactModel.create({
                    ...transformedData,
                    groupMeta: groupMeta || [],
                    meta: {
                        createdBy: userData?.userUuid || null,
                        updatedBy: userData?.userUuid ? [userData.userUuid] : [],
                    }
                });
            }


            return { message: "Contact saved successfully.", data: contactDetail };

        } catch (error: unknown) {
            if (error instanceof HttpException) throw error;

            if (error instanceof Error) {
                throw new HttpException(422, error.message);
            }

            throw new HttpException(500, "Internal Server Error");
        }
    }

    public static async zohoWebhookLegacy(requestData: any, userData: IUser | null | undefined): Promise<object | void> {

        try {
            const phone = requestData?.contact?.phone?.toString()?.trim();
            const email = requestData?.contact?.email;

            if (!phone) {
                return { message: "Phone number is missing. Contact was not saved." };
            }

            const tenantDB = await this.getTenantDBFromUser(userData);
            const ContactModel = tenantDB.models.contact;
            const ContactGroupModel = tenantDB.models.contact_group;

            // ================= EXISTING CONTACT =================
            // if (requestData.subscriptionType == 'object.deletion') {
            //     const contact = await ContactModel.findOneAndDelete({
            //         companyId: userData?.companyUuid,
            //         "crm.crmContactId": requestData?.contact?.id
            //     });

            //     return { message: "Contact deleted successfully." };
            // }
            const existingContact = await ContactModel.findOne({
                companyId: userData?.companyUuid,
                $or: [
                    { "contact.phone": phone },
                    { "contact.email": email }
                ]
            });

            const hubspotCRMObject = {
                type: "ZOHO",
                contactId: requestData?.contact?.contact_id,
            };

            // ================= TRANSFORM =================
            const transformedData: any = {
                companyId: userData?.companyUuid,
                name: {
                    first: requestData?.contact?.first_name || null,
                    last: requestData?.contact?.last_name || null,
                },
                contact: {
                    phone,
                    email: email || null,
                },
                profile: {
                    gender: null,
                    dob: null,
                    title: null,
                    company: null,
                    webpage: null,
                    contactPic: null,
                },
                system: {
                    domain: null,
                    extension: existingContact?.system?.extension || null,
                },
                ...this.resolveContactFlags({
                    existingContact,
                }),
                crm: {
                    crmId: existingContact?.crm?.crmId || null,
                    crmContactId: requestData?.contact?.contact_id || null,
                    fetchContactWhichCrm: "HUBSPOT",
                    hubSpotCrmDetails: this.mergeCrmDetails(
                        existingContact?.crm?.hubSpotCrmDetails,
                        [hubspotCRMObject]
                    ),
                },

                mode: "zoho",
                agencyId: existingContact?.agencyId || null,
            };

            // ================= GROUP META =================
            const groupMeta = await this.resolveGroupMeta(
                ContactGroupModel,
                requestData?.belongsTo,
                userData?.companyUuid,
            );

            let contactDetail: any;

            // ================= UPSERT =================
            if (existingContact) {
                contactDetail = await ContactModel.findOneAndUpdate(
                    { _id: existingContact._id },
                    {
                        $set: transformedData,

                        ...(groupMeta?.length
                            ? {
                                $addToSet: {
                                    groupMeta: { $each: groupMeta },
                                    "meta.updatedBy": userData?.userUuid
                                }
                            }
                            : {
                                $addToSet: {
                                    "meta.updatedBy": userData?.userUuid
                                }
                            })
                    },
                    { returnDocument: "after" }
                );
            } else {
                contactDetail = await ContactModel.create({
                    ...transformedData,
                    groupMeta: groupMeta || [],
                    meta: {
                        createdBy: userData?.userUuid || null,
                        updatedBy: userData?.userUuid ? [userData.userUuid] : [],
                    }
                });
            }

            return { message: "Contact saved successfully.", data: contactDetail };

        } catch (error: unknown) {
            if (error instanceof HttpException) throw error;

            if (error instanceof Error) {
                throw new HttpException(422, error.message);
            }

            throw new HttpException(500, "Internal Server Error");
        }
    }

    public static async zohoWebhook(requestData: any, userData: IUser | null | undefined): Promise<object | void> {
        console.log("ContactRepository ~ zohoWebhook ~ requestData:", requestData)
        try {
            const rawPhone = (
                requestData?.contact?.phone ||
                requestData?.contact?.Phone ||
                requestData?.contact?.mobile ||
                requestData?.contact?.Mobile
            )?.toString()?.trim();
            const phone = rawPhone ? (rawPhone.startsWith("+") ? rawPhone : `+${rawPhone}`) : undefined;
            const email = requestData?.contact?.email || requestData?.contact?.Email;
            const firstName = requestData?.contact?.first_name || requestData?.contact?.First_Name;
            const lastName = requestData?.contact?.last_name || requestData?.contact?.Last_Name;
            const sourceCrmType = "ZOHO";
            const sourceCrmId = requestData?.contact?.contact_id || requestData?.contact?.id
                ? `${requestData?.contact?.contact_id || requestData?.contact?.id}`
                : null;
            const zohoEvents = Array.isArray(requestData?.events) ? requestData.events : [];
            const zohoEvent = requestData?.event && typeof requestData.event === "object"
                ? requestData.event
                : {};
            const zohoEventName = `${requestData?.event || requestData?.subscriptionType || requestData?.contact?.event || ""}`.toLowerCase();
            const zohoDeletionIds = Array.from(new Set([
                requestData?.contact?.contact_id,
                requestData?.contact?.id,
                requestData?.contact?.contactId,
                zohoEvent?.contact_id,
                zohoEvent?.id,
                zohoEvent?.objectId,
                ...zohoEvents.map((event: any) => event?.contact_id || event?.id || event?.objectId),
                ...((Array.isArray(requestData?.contacts) ? requestData.contacts : [])
                    .map((contact: any) => contact?.contact_id || contact?.id || contact?.contactId)),
                ...((Array.isArray(requestData?.contactIds) ? requestData.contactIds : [])),
                ...((Array.isArray(requestData?.contact_ids) ? requestData.contact_ids : [])),
                ...((Array.isArray(requestData?.ids) ? requestData.ids : [])),
            ].filter((value) => value !== null && value !== undefined && value !== "")));
            const hasBulkZohoDeletionEvent = zohoEvents.some((event: any) =>
                `${event?.event || event?.subscriptionType || event?.changeFlag || ""}`.toLowerCase().includes("delete")
            );
            const isZohoDeletion =
                zohoEventName.includes("delete") ||
                hasBulkZohoDeletionEvent;

            if (!isZohoDeletion && !phone) {
                return { message: "Phone number is missing. Contact was not saved." };
            }

            const tenantDB = await this.getTenantDBFromUser(userData);
            const ContactModel = tenantDB.models.contact;
            const ContactGroupModel = tenantDB.models.contact_group;

            // ================= EXISTING CONTACT =================
            if (isZohoDeletion) {
                const crmIdVariants = zohoDeletionIds.flatMap((id: any) => {
                    const idAsString = `${id}`;
                    const idAsNumber = Number(idAsString);
                    return [
                        id,
                        idAsString,
                        Number.isNaN(idAsNumber) ? null : idAsNumber,
                    ];
                }).filter((value) => value !== null && value !== undefined && value !== "");
                const deleteLookupFilters = crmIdVariants.length
                    ? [{ crm: { $elemMatch: { type: sourceCrmType, id: { $in: crmIdVariants } } } }]
                    : [];

                if (deleteLookupFilters.length) {
                    const crmArrayFilter: any = { "crmItem.type": sourceCrmType };
                    if (crmIdVariants.length) {
                        crmArrayFilter["crmItem.id"] = { $in: crmIdVariants };
                    }

                    await ContactModel.updateMany(
                        {
                            companyId: userData?.companyUuid,
                            crm: { $type: "array" },
                            $or: deleteLookupFilters,
                        },
                        {
                            $set: {
                                "crm.$[crmItem].deleted": true,
                                "crmMeta.lastSyncedCrm": sourceCrmType,
                                "crmMeta.lastSyncedAt": new Date(),
                            },
                        },
                        { arrayFilters: [crmArrayFilter] }
                    );
                }

                return { message: "Contact deleted successfully." };
            }

            const contactLookupFilters = this.buildWebhookContactLookupFilters({
                sourceCrmType,
                sourceCrmId,
                phone,
                email,
            });

            let existingContact = await ContactModel.findOne({
                companyId: userData?.companyUuid,
                $or: contactLookupFilters
            });
            const webhookFallbackContact = !existingContact
                ? await this.findWebhookContactFallback(ContactModel, userData?.companyUuid, phone, email)
                : null;
            if (webhookFallbackContact) {
                existingContact = webhookFallbackContact;
            }
            const shouldTreatWebhookAsSystem = this.isIntegrationWebhook(requestData) || Boolean(webhookFallbackContact);

            let crmResults = Array.isArray(existingContact?.crm) ? [...existingContact.crm] : [];
            if (!isZohoDeletion) {
                crmResults = await this.syncWebhookCrmContacts({
                    sourceCrmType,
                    sourceCrmId,
                    existingContact,
                    userData,
                    contactPayload: {
                        email,
                        firstName,
                        lastName,
                        phone,
                        company: null,
                    },
                    crmDetails: requestData as any,
                    sourceOrigin: shouldTreatWebhookAsSystem ? "SYSTEM" : "CRM",
                    skipTargetCrmSync: shouldTreatWebhookAsSystem,
                    logContext: "zohoWebhook",
                });
            }

            // ================= TRANSFORM =================
            const transformedData: any = {
                companyId: userData?.companyUuid,
                name: {
                    first: firstName || null,
                    last: lastName || null,
                },
                contact: {
                    phone,
                    email: email || null,
                },
                profile: {
                    gender: null,
                    dob: null,
                    title: null,
                    company: null,
                    webpage: null,
                    contactPic: null,
                },
                system: {
                    domain: null,
                    extension: existingContact?.system?.extension || null,
                },
                ...this.resolveContactFlags({
                    existingContact,
                }),
                crm: crmResults,
                crmMeta: this.buildWebhookCrmMeta(existingContact, sourceCrmType, crmResults),
                mode: "zoho",
                agencyId: existingContact?.agencyId || null,
            };

            const contactDetail = await this.saveWebhookContact({
                ContactModel,
                existingContact,
                transformedData,
                userData,
                sourceCrmType,
                sourceCrmId,
                allowContactFallback: shouldTreatWebhookAsSystem,
            });

            return { message: "Contact saved successfully.", data: contactDetail };

        } catch (error: unknown) {
            if (error instanceof HttpException) throw error;

            if (error instanceof Error) {
                throw new HttpException(422, error.message);
            }

            throw new HttpException(500, "Internal Server Error");
        }
    }

    public static async pipedriveWebhookLegacy(
        requestData: IContactWebhookRequest,
        userData: IUser | null | undefined
    ): Promise<object | void> {
        try {

            const tenantDB = await this.getTenantDBFromUser(userData);
            const ContactModel = tenantDB.models.contact;
            const ContactGroupModel = tenantDB.models.contact_group;

            const rawPhone = requestData?.contact?.phones?.[0]?.value?.toString()?.trim();
            const phone = rawPhone ? (rawPhone.startsWith("+") ? rawPhone : `+${rawPhone}`) : undefined;
            const email = requestData?.contact?.emails?.[0]?.value;

            if (requestData.subscriptionType != 'person.delete' && !phone) {
                return { message: "Phone number is missing. Contact was not saved." };
            }

            if (requestData.subscriptionType == 'person.delete') {
                const existingContact: any = await ContactModel.findOne({
                    companyId: userData?.companyUuid,
                    $or: [
                        { "contact.phone": phone },
                        { "contact.email": email }
                    ]
                }).lean();

                if (existingContact?._id) {
                    const existingCrmDetails = Array.isArray(existingContact?.crm?.hubSpotCrmDetails)
                        ? existingContact.crm.hubSpotCrmDetails
                        : [];

                    const updatedCrmDetails = existingCrmDetails.map((detail: any) => {
                        const detailType = `${detail?.type || ""}`.trim().toUpperCase();

                        if (detailType === "PIPEDRIVE") {
                            return {
                                ...detail,
                                is_deleted: true,
                            };
                        }

                        return detail;
                    });

                    await ContactModel.findOneAndUpdate(
                        { _id: existingContact._id },
                        {
                            $set: {
                                is_deleted_on_crm: true,
                                "crm.hubSpotCrmDetails": updatedCrmDetails,
                            },
                        }
                    );
                }

                return { message: "Contact deleted successfully." };

            }

            // ================= EXISTING CONTACT =================
            const existingContact = await ContactModel.findOne({
                companyId: userData?.companyUuid,
                $or: [
                    { "contact.phone": phone },
                    { "contact.email": email }
                ]
            });

            // ================= GROUP META =================
            const groupMeta = await this.resolveGroupMeta(
                ContactGroupModel,
                requestData?.belongsTo,
                userData?.companyUuid,
            );

            // ================= CRM OBJECT =================
            const pipedriveCRMObject = {
                type: "PIPEDRIVE",
                contactId: requestData?.contact?.id,
            };

            // ================= TRANSFORM =================
            const transformedData: any = {
                companyId: userData?.companyUuid,

                name: {
                    first: requestData?.contact?.first_name || null,
                    last: requestData?.contact?.last_name || null,
                },

                contact: {
                    phone,
                    email: email || null,
                },

                profile: {
                    gender: null,
                    dob: null,
                    title: null,
                    company: null,
                    webpage: null,
                    contactPic: null,
                },

                system: {
                    domain: requestData?.hubspotAccount?.domain || null,
                    extension: existingContact?.system?.extension || null,
                },

                ...this.resolveContactFlags({
                    existingContact,
                }),

                crm: {
                    crmId: existingContact?.crm?.crmId || null,
                    crmContactId: requestData?.contact?.id || null,
                    fetchContactWhichCrm: "PIPEDRIVE",
                    hubSpotCrmDetails: this.mergeCrmDetails(
                        existingContact?.crm?.hubSpotCrmDetails,
                        [pipedriveCRMObject]
                    ),
                },

                mode: "pipedrive",
                agencyId: existingContact?.agencyId || null,
            };

            let contactDetail: any;

            // ================= UPSERT =================
            if (existingContact) {
                contactDetail = await ContactModel.findOneAndUpdate(
                    { _id: existingContact._id },
                    {
                        $set: transformedData,

                        ...(groupMeta?.length
                            ? {
                                $addToSet: {
                                    groupMeta: { $each: groupMeta },
                                    "meta.updatedBy": userData?.userUuid
                                }
                            }
                            : {
                                $addToSet: {
                                    "meta.updatedBy": userData?.userUuid
                                }
                            })
                    },
                    { returnDocument: "after" }
                );
            } else {
                contactDetail = await ContactModel.create({
                    ...transformedData,
                    groupMeta: groupMeta || [],
                    meta: {
                        createdBy: userData?.userUuid || null,
                        updatedBy: userData?.userUuid ? [userData.userUuid] : [],
                    }
                });
            }


            return { message: "Contact saved successfully.", data: contactDetail };

        } catch (error: unknown) {
            console.error("❌ PipeDrive Webhook Error:", error);

            if (error instanceof HttpException) throw error;

            if (error instanceof Error) {
                throw new HttpException(422, error.message);
            }

            throw new HttpException(500, "Internal Server Error");
        }
    }

    public static async pipedriveWebhook(
        requestData: IContactWebhookRequest,
        userData: IUser | null | undefined
    ): Promise<object | void> {
        try {

            const tenantDB = await this.getTenantDBFromUser(userData);
            const ContactModel = tenantDB.models.contact;
            const companyId = userData?.companyUuid || (requestData as any)?.account?.companyId;

            const rawPhone = requestData?.contact?.phones?.[0]?.value?.toString()?.trim();
            const phone = rawPhone ? (rawPhone.startsWith("+") ? rawPhone : `+${rawPhone}`) : undefined;
            const email = requestData?.contact?.emails?.[0]?.value;
            const sourceCrmType = "PIPEDRIVE";
            const sourceCrmId = requestData?.contact?.id
                ? `${requestData.contact.id}`
                : null;
            const isPipedriveDeletion = requestData.subscriptionType == 'person.delete';

            if (!isPipedriveDeletion && !phone) {
                return { message: "Phone number is missing. Contact was not saved." };
            }

            if (isPipedriveDeletion) {
                const pipedriveEvents = Array.isArray((requestData as any)?.events)
                    ? (requestData as any).events
                    : [];
                const deletionIds = Array.from(new Set([
                    sourceCrmId,
                    ...pipedriveEvents.map((event: any) => event?.id || event?.person_id),
                ].filter(Boolean)));

                const crmIdVariants = deletionIds.flatMap((id: any) => {
                    const idAsString = `${id}`;
                    const idAsNumber = Number(idAsString);
                    return [
                        id,
                        idAsString,
                        Number.isNaN(idAsNumber) ? null : idAsNumber,
                    ];
                }).filter((value) => value !== null && value !== undefined && value !== "");
                const deleteLookupFilters = crmIdVariants.length
                    ? [{ crm: { $elemMatch: { type: sourceCrmType, id: { $in: crmIdVariants } } } }]
                    : [];

                if (deleteLookupFilters.length) {
                    const crmArrayFilter: any = { "crmItem.type": sourceCrmType };
                    if (crmIdVariants.length) {
                        crmArrayFilter["crmItem.id"] = { $in: crmIdVariants };
                    }

                    await ContactModel.updateMany(
                        {
                            companyId,
                            crm: { $type: "array" },
                            $or: deleteLookupFilters,
                        },
                        {
                            $set: {
                                "crm.$[crmItem].deleted": true,
                                "crmMeta.lastSyncedCrm": sourceCrmType,
                                "crmMeta.lastSyncedAt": new Date(),
                            },
                        },
                        { arrayFilters: [crmArrayFilter] }
                    );
                }

                return { message: "Contact deleted successfully." };
            }

            const contactLookupFilters = this.buildWebhookContactLookupFilters({
                sourceCrmType,
                sourceCrmId,
                phone,
                email,
            });

            let existingContact = await ContactModel.findOne({
                companyId,
                $or: contactLookupFilters
            });
            const webhookFallbackContact = !existingContact
                ? await this.findWebhookContactFallback(ContactModel, companyId, phone, email)
                : null;
            if (webhookFallbackContact) {
                existingContact = webhookFallbackContact;
            }
            const shouldTreatWebhookAsSystem = this.isIntegrationWebhook(requestData) || Boolean(webhookFallbackContact);

            const crmResults = await this.syncWebhookCrmContacts({
                sourceCrmType,
                sourceCrmId,
                existingContact,
                userData,
                contactPayload: {
                    email,
                    firstName: requestData?.contact?.first_name,
                    lastName: requestData?.contact?.last_name,
                    phone,
                    company: null,
                },
                crmDetails: requestData as any,
                sourceOrigin: shouldTreatWebhookAsSystem ? "SYSTEM" : "CRM",
                skipTargetCrmSync: shouldTreatWebhookAsSystem,
                logContext: "pipedriveWebhook",
            });

            const transformedData: any = {
                companyId,
                name: {
                    first: requestData?.contact?.first_name || null,
                    last: requestData?.contact?.last_name || null,
                },
                contact: {
                    phone,
                    email: email || null,
                },
                profile: {
                    gender: null,
                    dob: null,
                    title: null,
                    company: null,
                    webpage: null,
                    contactPic: null,
                },
                system: {
                    domain: (requestData as any)?.account?.domain || null,
                    extension: existingContact?.system?.extension || null,
                },
                ...this.resolveContactFlags({
                    existingContact,
                }),
                crm: crmResults,
                crmMeta: this.buildWebhookCrmMeta(existingContact, sourceCrmType, crmResults),
                mode: "pipedrive",
                agencyId: existingContact?.agencyId || null,
            };

            const contactDetail = await this.saveWebhookContact({
                ContactModel,
                existingContact,
                transformedData,
                userData,
                sourceCrmType,
                sourceCrmId,
                allowContactFallback: shouldTreatWebhookAsSystem,
            });

            return { message: "Contact saved successfully.", data: contactDetail };

        } catch (error: unknown) {
            console.error("ContactRepository ~ pipedriveWebhook ~ error:", error);

            if (error instanceof HttpException) throw error;

            if (error instanceof Error) {
                throw new HttpException(422, error.message);
            }

            throw new HttpException(500, "Internal Server Error");
        }
    }

    public static async msTeamsWebhookLegacy(requestData: any, userData: IUser | null | undefined): Promise<object | void> {
        let contactDetail: any;

        try {
            const tenantDB = await this.getTenantDBFromUser(userData);
            const ContactModel = tenantDB.models.contact;
            const ContactGroupModel = tenantDB.models.contact_group;

            // if (requestData.subscriptionType == 'deleted') {
            //     const contact = await ContactModel.findOneAndUpdate({
            //         companyId: userData?.companyUuid,
            //         "crm.crmContactId": requestData?.contact?.id
            //     }, { is_deleted_on_crm: true });

            //     return { message: "Contact deleted successfully." };
            // }

            if (requestData.subscriptionType == 'deleted') {
                const existingContact: any = await ContactModel.findOne({
                    companyId: userData?.companyUuid,
                    "crm.crmContactId": requestData?.contact?.id
                }).lean();

                if (existingContact?._id) {
                    const existingCrmDetails = Array.isArray(existingContact?.crm?.hubSpotCrmDetails)
                        ? existingContact.crm.hubSpotCrmDetails
                        : [];

                    const updatedCrmDetails = existingCrmDetails.map((detail: any) => {
                        const detailType = `${detail?.type || ""}`.trim().toUpperCase();

                        if (detailType === "MS_TEAMS") {
                            return {
                                ...detail,
                                is_deleted: true,
                            };
                        }

                        return detail;
                    });

                    await ContactModel.findOneAndUpdate(
                        { _id: existingContact._id },
                        {
                            $set: {
                                is_deleted_on_crm: true,
                                "crm.hubSpotCrmDetails": updatedCrmDetails,
                            },
                        }
                    );
                }

                return { message: "Contact deleted successfully." };
            }

            if (requestData) {
                requestData.belongsTo = `${requestData?.belongsTo || "MS_TEAMS"}`.trim().toUpperCase().replace(/\s+/g, "_") || "MS_TEAMS";
            }

            const rawPhone = (
                requestData?.contact?.mobilePhone ||
                requestData?.contact?.businessPhones?.[0]
            )?.toString()?.trim();
            const phone = rawPhone ? (rawPhone.startsWith("+") ? rawPhone : `+${rawPhone}`) : undefined;
            const email = requestData?.contact?.emailAddresses?.[0]?.address;

            if (requestData.subscriptionType != 'deleted' && !phone) {
                return { message: "Phone number is missing. Contact was not saved." };
            }


            // ================= EXISTING CONTACT =================
            const existingContact = await ContactModel.findOne({
                companyId: userData?.companyUuid,
                $or: [
                    { "contact.phone": phone },
                    { "contact.email": email }
                ]
            });

            // ================= GROUP META =================
            const groupMeta = await this.resolveGroupMeta(
                ContactGroupModel,
                requestData?.belongsTo,
                userData?.companyUuid,
            );

            // ================= CRM OBJECT =================
            const pipedriveCRMObject = {
                type: "MS_TEAMS",
                contactId: requestData?.contact?.id,
            };

            // ================= TRANSFORM =================
            const transformedData: any = {
                companyId: userData?.companyUuid,

                name: {
                    first: requestData?.contact?.givenName || null,
                    last: requestData?.contact?.surname || null,
                },

                contact: {
                    phone,
                    email: email || null,
                },

                profile: {
                    gender: null,
                    dob: null,
                    title: null,
                    company: null,
                    webpage: null,
                    contactPic: null,
                },

                system: {
                    domain: requestData?.account?.domain || null,
                    extension: existingContact?.system?.extension || null,
                },

                ...this.resolveContactFlags({
                    existingContact,
                }),

                crm: {
                    crmId: requestData?.account?.tokenInfo?.id || null,
                    crmContactId: requestData?.contact?.id || null,
                    fetchContactWhichCrm: "MS_TEAMS",
                    hubSpotCrmDetails: this.mergeCrmDetails(
                        existingContact?.crm?.hubSpotCrmDetails,
                        [pipedriveCRMObject]
                    ),
                },

                mode: "ms_teams",
                agencyId: existingContact?.agencyId || null,
            };



            // ================= UPSERT =================
            if (existingContact) {
                contactDetail = await ContactModel.findOneAndUpdate(
                    { _id: existingContact._id },
                    {
                        $set: transformedData,

                        ...(groupMeta?.length
                            ? {
                                $addToSet: {
                                    groupMeta: { $each: groupMeta },
                                    "meta.updatedBy": userData?.userUuid
                                }
                            }
                            : {
                                $addToSet: {
                                    "meta.updatedBy": userData?.userUuid
                                }
                            })
                    },
                    { returnDocument: "after" }
                );
            } else {
                contactDetail = await ContactModel.create({
                    ...transformedData,
                    groupMeta: groupMeta || [],
                    meta: {
                        createdBy: userData?.userUuid || null,
                        updatedBy: userData?.userUuid ? [userData.userUuid] : [],
                    }
                });
            }
        } catch (error: unknown) {
            console.error("ContactRepository ~ msTeamsWebhook ~ error:", error)
        } finally {
            return { message: "Contact saved successfully.", data: contactDetail };
        }
    }

    public static async msTeamsWebhook(requestData: any, userData: IUser | null | undefined): Promise<object | void> {
        let contactDetail: any;
        console.log("ContactRepository ~ msTeamsWebhook ~ requestData:", requestData)

        try {
            const tenantDB = await this.getTenantDBFromUser(userData);
            const ContactModel = tenantDB.models.contact;

            const sourceCrmType = "MS_TEAMS";
            const sourceCrmId = requestData?.contact?.id
                ? `${requestData.contact.id}`
                : null;
            const rawPhone = (
                requestData?.contact?.mobilePhone ||
                requestData?.contact?.businessPhones?.[0]
            )?.toString()?.trim();
            const phone = rawPhone ? (rawPhone.startsWith("+") ? rawPhone : `+${rawPhone}`) : undefined;
            const email = requestData?.contact?.emailAddresses?.[0]?.address;
            const isMsTeamsDeletion = requestData.subscriptionType == 'deleted';

            if (isMsTeamsDeletion) {
                const contactLookupFilters = this.buildWebhookContactLookupFilters({
                    sourceCrmType,
                    sourceCrmId,
                    phone,
                    email,
                });
                const existingContact: any = await ContactModel.findOne({
                    companyId: userData?.companyUuid,
                    $or: contactLookupFilters,
                }).lean();

                if (existingContact?._id) {
                    const crmIdAsString = sourceCrmId ? `${sourceCrmId}` : "";
                    const crmIdAsNumber = Number(crmIdAsString);
                    const crmIdVariants = crmIdAsString
                        ? Array.from(new Set([
                            sourceCrmId,
                            crmIdAsString,
                            Number.isNaN(crmIdAsNumber) ? null : crmIdAsNumber,
                        ].filter((value) => value !== null && value !== undefined && value !== "")))
                        : [];
                    const crmArrayFilter: any = { "crmItem.type": sourceCrmType };
                    if (crmIdVariants.length) {
                        crmArrayFilter["crmItem.id"] = { $in: crmIdVariants };
                    }

                    await ContactModel.findOneAndUpdate(
                        { _id: existingContact._id },
                        {
                            $set: {
                                "crm.$[crmItem].deleted": true,
                                "crmMeta.lastSyncedCrm": sourceCrmType,
                                "crmMeta.lastSyncedAt": new Date(),
                            },
                        },
                        { arrayFilters: [crmArrayFilter] }
                    );
                }

                return { message: "Contact deleted successfully." };
            }

            if (!isMsTeamsDeletion && !phone) {
                return { message: "Phone number is missing. Contact was not saved." };
            }

            const contactLookupFilters = this.buildWebhookContactLookupFilters({
                sourceCrmType,
                sourceCrmId,
                phone,
                email,
            });

            let existingContact = await ContactModel.findOne({
                companyId: userData?.companyUuid,
                $or: contactLookupFilters
            });
            const webhookFallbackContact = !existingContact
                ? await this.findWebhookContactFallback(ContactModel, userData?.companyUuid, phone, email)
                : null;
            if (webhookFallbackContact) {
                existingContact = webhookFallbackContact;
            }
            const shouldTreatWebhookAsSystem = this.isIntegrationWebhook(requestData) || Boolean(webhookFallbackContact);

            let crmResults = Array.isArray(existingContact?.crm) ? [...existingContact.crm] : [];
            if (!isMsTeamsDeletion) {
                crmResults = await this.syncWebhookCrmContacts({
                    sourceCrmType,
                    sourceCrmId,
                    existingContact,
                    userData,
                    contactPayload: {
                        email,
                        firstName: requestData?.contact?.givenName,
                        lastName: requestData?.contact?.surname,
                        phone,
                        company: null,
                    },
                    crmDetails: requestData as any,
                    sourceOrigin: shouldTreatWebhookAsSystem ? "SYSTEM" : "CRM",
                    skipTargetCrmSync: shouldTreatWebhookAsSystem,
                    logContext: "msTeamsWebhook",
                });
            }

            const transformedData: any = {
                companyId: userData?.companyUuid,
                name: {
                    first: requestData?.contact?.givenName || null,
                    last: requestData?.contact?.surname || null,
                },
                contact: {
                    phone,
                    email: email || null,
                },
                profile: {
                    gender: null,
                    dob: null,
                    title: null,
                    company: null,
                    webpage: null,
                    contactPic: null,
                },
                system: {
                    domain: requestData?.account?.domain || null,
                    extension: existingContact?.system?.extension || null,
                },
                ...this.resolveContactFlags({
                    existingContact,
                }),
                crm: crmResults,
                crmMeta: this.buildWebhookCrmMeta(existingContact, sourceCrmType, crmResults),
                mode: "ms_teams",
                agencyId: existingContact?.agencyId || null,
            };

            contactDetail = await this.saveWebhookContact({
                ContactModel,
                existingContact,
                transformedData,
                userData,
                sourceCrmType,
                sourceCrmId,
                allowContactFallback: shouldTreatWebhookAsSystem,
            });
        } catch (error: unknown) {
            console.error("ContactRepository ~ msTeamsWebhook ~ error:", error)
        } finally {
            return { message: "Contact saved successfully.", data: contactDetail };
        }
    }

    public static async salesforceWebhookLegacy(requestData: any, userData: IUser | null | undefined): Promise<object | void> {
        try {
            const tenantDB = await this.getTenantDBFromUser(userData);
            const ContactModel = tenantDB.models.contact;
            const ContactGroupModel = tenantDB.models.contact_group;

            if (requestData.subscriptionType == 'contact_deleted') {
                const existingContact: any = await ContactModel.findOne({
                    companyId: userData?.companyUuid,
                    "crm.crmContactId": requestData?.contact?.id
                }).lean();

                if (existingContact?._id) {
                    const existingCrmDetails = Array.isArray(existingContact?.crm?.hubSpotCrmDetails)
                        ? existingContact.crm.hubSpotCrmDetails
                        : [];

                    const updatedCrmDetails = existingCrmDetails.map((detail: any) => {
                        const detailType = `${detail?.type || ""}`.trim().toUpperCase();

                        if (detailType === "SALESFORCE") {
                            return {
                                ...detail,
                                is_deleted: true,
                            };
                        }

                        return detail;
                    });

                    await ContactModel.findOneAndUpdate(
                        { _id: existingContact._id },
                        {
                            $set: {
                                is_deleted_on_crm: true,
                                "crm.hubSpotCrmDetails": updatedCrmDetails,
                            },
                        }
                    );
                }

                return { message: "Contact deleted successfully." };
            }

            const rawPhone = requestData?.contact?.phone?.toString()?.trim();
            const phone = rawPhone ? (rawPhone.startsWith("+") ? rawPhone : `+${rawPhone}`) : undefined;
            const email = requestData?.contact?.email;

            if (requestData.subscriptionType != 'deleted' && !phone) {
                return { message: "Phone number is missing. Contact was not saved." };
            }


            // ================= EXISTING CONTACT =================
            const existingContact = await ContactModel.findOne({
                companyId: userData?.companyUuid,
                $or: [
                    { "contact.phone": phone },
                    { "contact.email": email }
                ]
            });

            // ================= GROUP META =================
            const groupMeta = await this.resolveGroupMeta(
                ContactGroupModel,
                requestData?.belongsTo,
                userData?.companyUuid,
            );

            // ================= CRM OBJECT =================
            const salesforceCRMObject = {
                type: `${requestData?.belongsTo || ""}`.trim().toUpperCase().replace(/\s+/g, "_"),
                contactId: requestData?.contact?.id,
            };

            // ================= TRANSFORM =================
            const transformedData: any = {
                companyId: userData?.companyUuid,

                name: {
                    first: requestData?.contact?.first_name || null,
                    last: requestData?.contact?.last_name || null,
                },

                contact: {
                    phone,
                    email: email || null,
                },

                profile: {
                    gender: null,
                    dob: null,
                    title: null,
                    company: null,
                    webpage: null,
                    contactPic: null,
                },

                system: {
                    domain: requestData?.account?.domain || null,
                    extension: existingContact?.system?.extension || null,
                },

                ...this.resolveContactFlags({
                    existingContact,
                }),

                crm: {
                    crmId: requestData?.account?.tokenInfo?.id || null,
                    crmContactId: requestData?.contact?.id || null,
                    fetchContactWhichCrm: requestData?.belongsTo,
                    hubSpotCrmDetails: this.mergeCrmDetails(
                        existingContact?.crm?.hubSpotCrmDetails,
                        [salesforceCRMObject]
                    ),
                },

                mode: "salesforce",
                agencyId: existingContact?.agencyId || null,
            };

            let contactDetail: any;

            // ================= UPSERT =================
            if (existingContact) {
                contactDetail = await ContactModel.findOneAndUpdate(
                    { _id: existingContact._id },
                    {
                        $set: transformedData,

                        ...(groupMeta?.length
                            ? {
                                $addToSet: {
                                    groupMeta: { $each: groupMeta },
                                    "meta.updatedBy": userData?.userUuid
                                }
                            }
                            : {
                                $addToSet: {
                                    "meta.updatedBy": userData?.userUuid
                                }
                            })
                    },
                    { returnDocument: "after" }
                );
            } else {
                contactDetail = await ContactModel.create({
                    ...transformedData,
                    groupMeta: groupMeta || [],
                    meta: {
                        createdBy: userData?.userUuid || null,
                        updatedBy: userData?.userUuid ? [userData.userUuid] : [],
                    }
                });
            }

            return { message: "Contact saved successfully.", data: contactDetail };

        } catch (error: unknown) {
            console.error("ContactRepository ~ salesforceWebhook ~ error:", error)
            if (error instanceof HttpException) throw error;

            if (error instanceof Error) {
                throw new HttpException(422, error.message);
            }

            throw new HttpException(500, "Internal Server Error");
        }
    }

    public static async salesforceWebhook(requestData: any, userData: IUser | null | undefined): Promise<object | void> {
        try {
            const tenantDB = await this.getTenantDBFromUser(userData);
            const ContactModel = tenantDB.models.contact;

            const sourceCrmType = "SALESFORCE";
            const sourceCrmId = requestData?.contact?.id
                ? `${requestData.contact.id}`
                : null;
            const rawPhone = requestData?.contact?.phone?.toString()?.trim();
            const phone = rawPhone ? (rawPhone.startsWith("+") ? rawPhone : `+${rawPhone}`) : undefined;
            const email = requestData?.contact?.email;

            if (requestData.subscriptionType == 'contact_deleted') {
                const contactLookupFilters = this.buildWebhookContactLookupFilters({
                    sourceCrmType,
                    sourceCrmId,
                    phone,
                    email,
                });
                const existingContact: any = await ContactModel.findOne({
                    companyId: userData?.companyUuid,
                    $or: contactLookupFilters,
                }).lean();

                if (existingContact?._id) {
                    const crmIdAsString = sourceCrmId ? `${sourceCrmId}` : "";
                    const crmIdAsNumber = Number(crmIdAsString);
                    const crmIdVariants = crmIdAsString
                        ? Array.from(new Set([
                            sourceCrmId,
                            crmIdAsString,
                            Number.isNaN(crmIdAsNumber) ? null : crmIdAsNumber,
                        ].filter((value) => value !== null && value !== undefined && value !== "")))
                        : [];
                    const crmArrayFilter: any = { "crmItem.type": sourceCrmType };
                    if (crmIdVariants.length) {
                        crmArrayFilter["crmItem.id"] = { $in: crmIdVariants };
                    }

                    await ContactModel.findOneAndUpdate(
                        { _id: existingContact._id },
                        {
                            $set: {
                                "crm.$[crmItem].deleted": true,
                                "crmMeta.lastSyncedCrm": sourceCrmType,
                                "crmMeta.lastSyncedAt": new Date(),
                            },
                        },
                        { arrayFilters: [crmArrayFilter] }
                    );
                }

                return { message: "Contact deleted successfully." };
            }

            if (requestData.subscriptionType != 'deleted' && !phone) {
                return { message: "Phone number is missing. Contact was not saved." };
            }

            const contactLookupFilters = this.buildWebhookContactLookupFilters({
                sourceCrmType,
                sourceCrmId,
                phone,
                email,
            });

            let existingContact = await ContactModel.findOne({
                companyId: userData?.companyUuid,
                $or: contactLookupFilters
            });
            const webhookFallbackContact = !existingContact
                ? await this.findWebhookContactFallback(ContactModel, userData?.companyUuid, phone, email)
                : null;
            if (webhookFallbackContact) {
                existingContact = webhookFallbackContact;
            }
            const shouldTreatWebhookAsSystem = this.isIntegrationWebhook(requestData) || Boolean(webhookFallbackContact);

            const crmResults = await this.syncWebhookCrmContacts({
                sourceCrmType,
                sourceCrmId,
                existingContact,
                userData,
                contactPayload: {
                    email,
                    firstName: requestData?.contact?.first_name,
                    lastName: requestData?.contact?.last_name,
                    phone,
                    company: null,
                },
                crmDetails: requestData as any,
                sourceOrigin: shouldTreatWebhookAsSystem ? "SYSTEM" : "CRM",
                skipTargetCrmSync: shouldTreatWebhookAsSystem,
                logContext: "salesforceWebhook",
            });

            const transformedData: any = {
                companyId: userData?.companyUuid,
                name: {
                    first: requestData?.contact?.first_name || null,
                    last: requestData?.contact?.last_name || null,
                },
                contact: {
                    phone,
                    email: email || null,
                },
                profile: {
                    gender: null,
                    dob: null,
                    title: null,
                    company: null,
                    webpage: null,
                    contactPic: null,
                },
                system: {
                    domain: requestData?.account?.domain || null,
                    extension: existingContact?.system?.extension || null,
                },
                ...this.resolveContactFlags({
                    existingContact,
                }),
                crm: crmResults,
                crmMeta: this.buildWebhookCrmMeta(existingContact, sourceCrmType, crmResults),
                mode: "salesforce",
                agencyId: existingContact?.agencyId || null,
            };

            const contactDetail = await this.saveWebhookContact({
                ContactModel,
                existingContact,
                transformedData,
                userData,
                sourceCrmType,
                sourceCrmId,
                allowContactFallback: shouldTreatWebhookAsSystem,
            });

            return { message: "Contact saved successfully.", data: contactDetail };

        } catch (error: unknown) {
            console.error("ContactRepository ~ salesforceWebhook ~ error:", error)
            if (error instanceof HttpException) throw error;

            if (error instanceof Error) {
                throw new HttpException(422, error.message);
            }

            throw new HttpException(500, "Internal Server Error");
        }
    }

    public static async mondayWebhook(requestData: any, userData: IUser | null | undefined): Promise<object | void> {
        try {
            const tenantDB = await this.getTenantDBFromUser(userData);
            const ContactModel = tenantDB.models.contact;
            const sourceCrmType = "MONDAY";
            const normalizedEvent = this.normalizeMondayWebhook(requestData);
            const {
                eventType,
                sourceCrmId,
                itemName,
                firstName,
                lastName,
                phone,
                email,
                isDeletion,
                boardId,
                columnId,
                columnTitle,
                columnType,
                countryShortName,
                rawPhone,
                metadata,
            } = normalizedEvent;

            console.info("ContactRepository ~ mondayWebhook ~ webhook received", {
                eventType,
                sourceCrmId,
                boardId,
                columnId,
            });

            if (!eventType) {
                console.info("ContactRepository ~ mondayWebhook ~ skip", {
                    reason: "event_type_missing",
                });
                return { message: "Invalid monday webhook payload. Event type is required." };
            }

            if (!sourceCrmId) {
                console.info("ContactRepository ~ mondayWebhook ~ skip", {
                    reason: "item_id_missing",
                    eventType,
                });
                return { message: "Monday item id is missing. Contact was not saved." };
            }

            console.info("ContactRepository ~ mondayWebhook ~ extracted fields", {
                eventType,
                sourceCrmId,
                phone,
                rawPhone,
                email,
                itemName,
                columnType,
                columnTitle,
                countryShortName,
            });

            if (rawPhone && !phone) {
                console.info("ContactRepository ~ mondayWebhook ~ invalid phone ignored", {
                    eventType,
                    sourceCrmId,
                    rawPhone,
                });
            }

            if (isDeletion) {
                const contactLookupFilters = this.buildMondayWebhookContactLookupFilters({
                    sourceCrmType,
                    sourceCrmId,
                    phone,
                    email,
                });
                const existingContact: any = await ContactModel.findOne({
                    companyId: userData?.companyUuid,
                    $or: contactLookupFilters,
                }).lean();

                if (existingContact?._id) {
                    const crmIdAsString = `${sourceCrmId}`;
                    const crmIdAsNumber = Number(crmIdAsString);
                    const crmIdVariants = Array.from(new Set([
                        sourceCrmId,
                        crmIdAsString,
                        Number.isNaN(crmIdAsNumber) ? null : crmIdAsNumber,
                    ].filter((value) => value !== null && value !== undefined && value !== "")));
                    const crmArrayFilter: any = { "crmItem.type": sourceCrmType };
                    if (crmIdVariants.length) {
                        crmArrayFilter["crmItem.id"] = { $in: crmIdVariants };
                    }

                    await ContactModel.findOneAndUpdate(
                        { _id: existingContact._id },
                        {
                            $set: {
                                "crm.$[crmItem].deleted": true,
                                "crmMeta.lastSyncedCrm": sourceCrmType,
                                "crmMeta.lastSyncedAt": new Date(),
                            },
                            $addToSet: {
                                "meta.updatedBy": userData?.userUuid,
                            },
                        },
                        { arrayFilters: [crmArrayFilter] }
                    );
                }

                console.info("ContactRepository ~ mondayWebhook ~ contact deleted", {
                    sourceCrmId,
                    foundContact: Boolean(existingContact?._id),
                });

                return { message: "Contact deleted successfully." };
            }

            const contactLookupFilters = this.buildMondayWebhookContactLookupFilters({
                sourceCrmType,
                sourceCrmId,
                phone,
                email,
            });

            let existingContact = await ContactModel.findOne({
                companyId: userData?.companyUuid,
                $or: contactLookupFilters,
            });
            const webhookFallbackContact = !existingContact
                ? await this.findWebhookContactFallback(ContactModel, userData?.companyUuid, phone, email)
                : null;
            if (webhookFallbackContact) {
                existingContact = webhookFallbackContact;
            }
            const shouldTreatWebhookAsSystem = this.isIntegrationWebhook(requestData) || Boolean(webhookFallbackContact);

            const hasMeaningfulContactData = Boolean(phone || email);
            if (!existingContact && !hasMeaningfulContactData) {
                console.info("ContactRepository ~ mondayWebhook ~ skip", {
                    reason: "insufficient_contact_data",
                    eventType,
                    sourceCrmId,
                    itemName,
                });
                return {
                    message: "Insufficient contact data. Contact was not saved.",
                    skipReason: "Phone or email is required to create a new monday contact.",
                };
            }

            const crmResults = await this.syncWebhookCrmContacts({
                sourceCrmType,
                sourceCrmId,
                existingContact,
                userData,
                contactPayload: {
                    email,
                    firstName,
                    lastName,
                    phone,
                    company: null,
                },
                crmDetails: requestData as any,
                sourceOrigin: shouldTreatWebhookAsSystem ? "SYSTEM" : "CRM",
                skipTargetCrmSync: shouldTreatWebhookAsSystem,
                logContext: "mondayWebhook",
            });

            const transformedData: any = {
                companyId: userData?.companyUuid,
                name: {
                    first: firstName || existingContact?.name?.first || null,
                    last: lastName || existingContact?.name?.last || null,
                },
                contact: {
                    phone: phone || existingContact?.contact?.phone || null,
                    email: email || existingContact?.contact?.email || null,
                },
                profile: {
                    gender: existingContact?.profile?.gender || null,
                    dob: existingContact?.profile?.dob || null,
                    title: existingContact?.profile?.title || null,
                    company: existingContact?.profile?.company || null,
                    webpage: existingContact?.profile?.webpage || null,
                    contactPic: existingContact?.profile?.contactPic || null,
                },
                system: {
                    domain: existingContact?.system?.domain || null,
                    extension: existingContact?.system?.extension || null,
                },
                ...this.resolveContactFlags({
                    existingContact,
                }),
                crm: crmResults,
                crmMeta: {
                    ...this.buildWebhookCrmMeta(existingContact, sourceCrmType, crmResults),
                    monday: {
                        ...(existingContact?.crmMeta?.monday && typeof existingContact.crmMeta.monday === "object"
                            ? existingContact.crmMeta.monday
                            : {}),
                        itemId: sourceCrmId,
                        boardId,
                        lastEventType: eventType,
                        lastColumnId: columnId,
                        lastColumnTitle: columnTitle,
                        lastColumnType: columnType,
                        lastItemName: itemName,
                        lastWebhook: metadata,
                    },
                },
                mode: "monday",
                agencyId: existingContact?.agencyId || null,
            };

            const contactDetail = await this.saveWebhookContact({
                ContactModel,
                existingContact,
                transformedData,
                userData,
                sourceCrmType,
                sourceCrmId,
                allowContactFallback: shouldTreatWebhookAsSystem,
            });

            console.info(`ContactRepository ~ mondayWebhook ~ contact ${existingContact?._id ? "updated" : "created"}`, {
                sourceCrmId,
                contactId: contactDetail?._id,
                phone: transformedData?.contact?.phone,
                email: transformedData?.contact?.email,
            });

            return { message: "Contact saved successfully.", data: contactDetail };
        } catch (error: unknown) {
            console.error("ContactRepository ~ mondayWebhook ~ error:", error);
            if (error instanceof HttpException) throw error;

            if (error instanceof Error) {
                throw new HttpException(422, error.message);
            }

            throw new HttpException(500, "Internal Server Error");
        }
    }

    public static async zenddeskWebhook(requestData: any, userData: IUser | null | undefined): Promise<object | void> {
        console.log("ContactRepository ~ zenddeskWebhook ~ requestData:", requestData);
        try {
            const tenantDB = await this.getTenantDBFromUser(userData);
            const ContactModel = tenantDB.models.contact;
            const sourceCrmType = "ZENDDESK";

            return { message: "Contact saved successfully.", data: [] };
        } catch (error: unknown) {
            console.error("ContactRepository ~ zenddeskWebhook ~ error:", error);
            if (error instanceof HttpException) throw error;

            if (error instanceof Error) {
                throw new HttpException(422, error.message);
            }

            throw new HttpException(500, "Internal Server Error");
        }
    }

    private static formatToE164(phone: string): string {
        if (!phone || typeof phone !== "string") {
            throw new Error("Phone number is required");
        }

        let cleaned = phone.trim().replace(/[^\d+]/g, "");
        cleaned = cleaned.replace(/(?!^)\+/g, "");

        if (!cleaned.startsWith("+")) {
            cleaned = `+${cleaned}`;
        }

        try {
            const parsed = phoneUtil.parseAndKeepRawInput(cleaned);

            if (!phoneUtil.isValidNumber(parsed)) {
                throw new Error("Invalid phone number");
            }

            return phoneUtil.format(parsed, PhoneNumberFormat.E164);
        } catch {
            throw new Error("Invalid phone number. Please include a valid country code.");
        }
    }

    public static async sync(requestDataArray: IContactSyncRequest[], userData: IUser | undefined): Promise<object | void> {
        try {
            const tenantDB = await this.getTenantDBFromUser(userData);
            const ContactModel = tenantDB.models.contact;
            const ContactGroupModel = tenantDB.models.contact_group;
            const CallHistoryModel = tenantDB.models.call_history;

            const googleGroupMeta = await this.resolveGoogleBulkGroupMeta(
                ContactGroupModel,
                userData?.companyUuid,
            );

            const CHUNK_SIZE = 200;

            for (let i = 0; i < requestDataArray.length; i += CHUNK_SIZE) {
                const chunk = requestDataArray.slice(i, i + CHUNK_SIZE);

                // --- PHASE 1: Format & Prep Contact Bulk Operations ---
                const contactOps = chunk.map(contact => {
                    const normalizedPhone = this.formatToE164(contact.phone);

                    return {
                        updateOne: {
                            filter: {
                                "contact.phone": normalizedPhone,
                                companyId: userData?.companyUuid,
                                type: "CONTACT"
                            },
                            update: {
                                $set: {
                                    "name.first": contact.name,
                                    "contact.phone": normalizedPhone,
                                    "contact.email": contact.email || null,
                                    companyId: userData?.companyUuid,
                                    type: "CONTACT",
                                },
                                $setOnInsert: {
                                    "name.last": null,
                                    "profile.gender": "M",
                                    "meta.createdBy": userData?.userUuid || null,
                                    crm: [
                                        {
                                            crmId: null,
                                            fetchContactWhichCrm: "GMAIL",
                                            pushContactWhichCrm: null,
                                            hubSpotCrmDetails: []
                                        }
                                    ]
                                }
                            },
                            upsert: true
                        }
                    };
                });

                await ContactModel.bulkWrite(contactOps);

                // --- PHASE 2: Fetch Saved Contacts for ID linking ---
                const sanitizedPhones = contactOps.map(op => op.updateOne.filter["contact.phone"]);
                const savedContacts = await ContactModel.find({
                    "contact.phone": { $in: sanitizedPhones },
                    companyId: userData?.companyUuid
                }).select('_id contact name').lean();

                // --- PHASE 3: Bulk Update Call History ---
                const historyOps = savedContacts.map(contact => {
                    const e164 = contact?.contact?.phone; // e.g., "+15551234567"
                    const plain = e164.startsWith('+') ? e164.substring(1) : e164; // e.g., "15551234567"

                    return {
                        updateMany: {
                            filter: {
                                $or: [
                                    { destination_number: { $in: [e164, plain] } },
                                    { caller_id_number: { $in: [e164, plain] } }
                                ],
                                // Only update if not already assigned to this contact
                                contact_uuid: { $ne: contact._id }
                            },
                            update: {
                                $set: {
                                    contact_uuid: contact._id,
                                    contact_name: (contact.firstName || "").trim(),
                                }
                            }
                        }
                    };
                });

                if (historyOps.length > 0) {
                    await CallHistoryModel.bulkWrite(historyOps);
                }
            }

            return { messages: `${requestDataArray.length} contacts processed and call history linked.` };
        } catch (error: unknown) {
            const message = error instanceof Error ? error.message : "Internal Server Error";
            throw new HttpException(422, message);
        }
    }

    public static async updateTag(
        requestData: IContactTagUpdateRequest,
        userData: IUser | null | undefined
    ): Promise<object> {
        try {
            if (!requestData) {
                throw new HttpException(422, `No data received.`);
            }

            if (
                !Array.isArray(requestData.contact_uuid) ||
                requestData.contact_uuid.length === 0
            ) {
                throw new HttpException(422, `At least one Contact ID is required.`);
            }

            const invalidIds = requestData.contact_uuid.filter(
                (id) => !Types.ObjectId.isValid(id)
            );

            if (invalidIds.length > 0) {
                throw new HttpException(422, `One or more Contact IDs are invalid.`);
            }

            const tenantDB = await this.getTenantDBFromUser(userData);
            const ContactModal = tenantDB.models.contact;
            const DncNumberModel = tenantDB.models.dnc_number;

            const objectIds = requestData.contact_uuid.map(
                (id) => new mongoose.Types.ObjectId(id)
            );

            const contacts = await ContactModal.find(
                {
                    _id: { $in: objectIds },
                    companyId: userData?.companyUuid,
                },
                {
                    _id: 1,
                    "name.first": 1,
                    "name.last": 1,
                    "contact.email": 1,
                    "contact.phone": 1,
                }
            );

            if (!contacts.length) {
                throw new HttpException(404, `No matching contacts found.`);
            }

            const foundIds = contacts.map((contact) => contact._id.toString());

            const missingIds = requestData.contact_uuid.filter(
                (id) => !foundIds.includes(id)
            );

            if (missingIds.length > 0) {
                throw new HttpException(
                    404,
                    `Some Contact IDs do not exist or do not belong to this company.`
                );
            }

            const contactCond: Record<string, any> = {};
            const normalizedTag = this.normalizeTag(requestData.tag) || "STANDARD";
            const tagFlags = this.applyTagToFlags(normalizedTag);

            const phones = contacts
                .map((contact) => CommonHelper.removePlusPrefix(contact?.contact?.phone))
                .filter(Boolean);

            contactCond["is_vip"] = tagFlags.is_vip;
            contactCond["is_blocked"] = tagFlags.is_blocked;
            contactCond["is_dnc"] = tagFlags.is_dnc;
            contactCond["tag"] = tagFlags.tag;

            if (normalizedTag === "DNC") {

                const bulkOps = contacts
                    .filter((contact) => contact?.contact?.phone)
                    .map((contact) => {
                        const phone = CommonHelper.removePlusPrefix(contact?.contact?.phone);
                        const fullName = `${contact?.name?.first || ""} ${contact?.name?.last || ""}`.trim();

                        return {
                            updateOne: {
                                filter: {
                                    company_uuid: userData?.companyUuid,
                                    phone: { $regex: `${CommonHelper.escapeRegex(phone as unknown as string)}$` }
                                },
                                update: {
                                    $set: {
                                        name: fullName,
                                        email: contact?.contact?.email || null,
                                        phone,
                                        type: "PERSONAL",
                                        createdById: userData?.userUuid
                                    }
                                },
                                upsert: true
                            }
                        };
                    });

                if (bulkOps.length > 0) {
                    await DncNumberModel.bulkWrite(bulkOps);
                }
            }

            if (normalizedTag !== "DNC" && phones.length > 0) {
                await DncNumberModel.deleteMany({
                    company_uuid: userData?.companyUuid,
                    $or: phones.map((phone) => ({
                        phone: { $regex: `${CommonHelper.escapeRegex(phone as unknown as string)}$` }
                    }))
                });
            }

            const contactUpdate: Record<string, any> = {
                $set: contactCond,
            };

            if (userData?.userUuid) {
                contactUpdate.$addToSet = {
                    "meta.updatedBy": userData.userUuid,
                };
            }

            await ContactModal.updateMany(
                {
                    _id: { $in: objectIds },
                    companyId: userData?.companyUuid,
                },
                contactUpdate
            );

            return {
                message: "Contact tags updated successfully.",
                updated_count: contacts.length,
            };
        } catch (error: unknown) {
            if (error instanceof HttpException) throw error;

            if (error instanceof Error) {
                throw new HttpException(422, `${error.message}`);
            }

            throw new HttpException(500, "Internal Server Error");
        }
    }

    public static async sourceUpdate(
        requestData: {
            contact_uuid: string;
            source: "LEAD" | "CONTACT";
        },
        userData: IUser | null | undefined
    ): Promise<object> {
        try {
            if (!requestData?.contact_uuid) {
                throw new HttpException(422, `Contact ID is required.`);
            }

            const { contact_uuid, source } = requestData;

            if (!Types.ObjectId.isValid(contact_uuid)) {
                throw new HttpException(422, `Invalid contact ID.`);
            }

            const tenantDB = await this.getTenantDBFromUser(userData);
            const ContactModel = tenantDB.models.contact;
            const ContactGroupModel = tenantDB.models.contact_group;

            const objectId = new Types.ObjectId(contact_uuid);

            const contact = await ContactModel.findOne({
                _id: objectId,
                companyId: userData?.companyUuid,
            });

            if (!contact) {
                throw new HttpException(404, `Contact not found.`);
            }

            if (contact.type === source) {
                return {
                    message: `Source '${source}' already exists. No update needed.`,
                };
            }

            const defaultGroup = await ContactGroupModel.findOne({
                groupName: "DEFAULT",
                generatedBy: "SYSTEM",
                companyId: userData?.companyUuid,
            });

            if (!defaultGroup) {
                throw new HttpException(404, `Default group not found for ${source}`);
            }

            await ContactModel.updateOne(
                { _id: objectId },
                {
                    $set: {
                        source: source,
                    },
                    $addToSet: {
                        groupMeta: defaultGroup._id,
                        "meta.updatedBy": userData?.userUuid,
                    },
                }
            );

            return {
                message: "Source updated successfully.",
            };

        } catch (error: any) {
            throw new HttpException(422, error.message);
        }
    }

    static async addContactCsvXlsx(requestData: any, userData: any) {
        try {
            const file = requestData.file;
            const type = requestData?.type
            const belongsTo = requestData?.belongsTo
            if (!file) throw new HttpException(422, "File is required");

            const requiredColumns = [
                "firstName", "lastName", "phone"
            ];

            const optionalColumns = ["email", "tag", "gender", "dob", "street", "city",
                "state", "zipcode", "country", "consent", "consentDate", "consentSource"];

            const headerMap: Record<string, string> = {
                "firstname": "firstName",
                "lastname": "lastName",
                "email": "email",
                "phone": "phone",
                "gender": "gender",
                "dob": "dob",
                "street": "street",
                "city": "city",
                "state": "state",
                "zipcode": "zipcode",
                "country": "country",
                "tag": "tag",
                // Consent to be called: yes/no/given/refused, the date, and where it was recorded.
                "consent": "consent",
                "consentdate": "consentDate",
                "consentsource": "consentSource",
            };

            const normalizeHeader = (header: string) =>
                header?.toLowerCase().replace(/\s+/g, "").trim();

            const mapHeaders = (headers: string[]) =>
                headers.map(h => headerMap[normalizeHeader(h)]);

            const isValidHeaders = (mappedHeaders: string[]) => {
                const validHeaders = mappedHeaders.filter(Boolean);

                const hasAllRequired = requiredColumns.every(col =>
                    validHeaders.includes(col)
                );

                const allAllowed = validHeaders.every(col =>
                    [...requiredColumns, ...optionalColumns].includes(col)
                );

                return hasAllRequired && allAllowed;
            };

            const name = file.originalname.toLowerCase();
            const isCSV = name.endsWith(".csv");
            const isXLSX = name.endsWith(".xlsx") || name.endsWith(".xls");

            if (!isCSV && !isXLSX) {
                throw new HttpException(422, "Only CSV and XLSX formats are supported");
            }

            const buffer = file.buffer?.data
                ? Buffer.from(file.buffer.data)
                : Buffer.from(file.buffer);

            // ---------------- CSV VALIDATION ----------------
            if (isCSV) {
                await new Promise((resolve, reject) => {
                    const stream = Readable.from(buffer);

                    stream
                        .pipe(csv())
                        .on("headers", (headers) => {
                            const mappedHeaders = mapHeaders(headers);
                            if (!isValidHeaders(mappedHeaders)) {
                                return reject(new HttpException(
                                    422,
                                    `The file needs a phone column (phone, mobile, telephone or number). Optional: ${optionalColumns.join(", ")}`
                                ));
                            }

                            resolve(true);
                        })
                        .on("error", () =>
                            reject(new HttpException(422, "CSV Parsing Error"))
                        );
                });
            }

            // ---------------- XLSX VALIDATION ----------------
            if (isXLSX) {
                try {
                    const workbook = XLSX.read(buffer, { type: "buffer" });
                    const sheetName = workbook.SheetNames?.[0];

                    if (!sheetName) {
                        throw new HttpException(422, "XLSX file has no sheets");
                    }

                    const sheet = workbook.Sheets[sheetName];
                    const rows: any = XLSX.utils.sheet_to_json(sheet, { defval: "" });

                    if (!rows.length) {
                        throw new HttpException(422, "XLSX file contains no data");
                    }

                    const headers = Object.keys(rows[0]);
                    const mappedHeaders = mapHeaders(headers);

                    if (!isValidHeaders(mappedHeaders)) {
                        throw new HttpException(
                            422,
                            `The file needs a phone column (phone, mobile, telephone or number). Optional: ${optionalColumns.join(", ")}`
                        );
                    }

                } catch (err) {
                    throw new HttpException(422, "XLSX Parsing Error");
                }
            }

            // ---------------- SAVE TMP FILE ----------------
            const tmpDir = path.join(__dirname, "../tmp");
            if (!fs.existsSync(tmpDir)) {
                fs.mkdirSync(tmpDir, { recursive: true });
            }

            const tempPath = path.join(tmpDir, `${Date.now()}_${file.originalname}`);
            fs.writeFileSync(tempPath, buffer);

            // ---------------- ADD TO QUEUE ----------------
            const queueData = {
                filePath: tempPath,
                userData: userData,
                type: type,
                belongsTo: belongsTo
            };

            Queues.CONTACT.add("process", queueData, defaultJobOptions);

            return {
                message: "File is being processed in background",
            };
        } catch (error) {
            console.error(error)
            return null
        }
    }

    static async processContactFile({ filePath, userData, type, belongsTo }: any) {
        try {
            const tenantDB = await this.getTenantDBFromUser(userData);
            const ContactModel = tenantDB.models.contact;
            const ContactGroupModel = tenantDB.models.contact_group;
            const headerMap: Record<string, string> = {
                "firstname": "firstName",
                "lastname": "lastName",
                "email": "email",
                "phone": "phone",
                "gender": "gender",
                "dob": "dob",
                "street": "street",
                "city": "city",
                "state": "state",
                "zipcode": "zipcode",
                "country": "country",
                "tag": "tag",
                // Consent to be called: yes/no/given/refused, the date, and where it was recorded.
                "consent": "consent",
                "consentdate": "consentDate",
                "consentsource": "consentSource",
            };

            const normalizeHeader = (header: string) =>
                header?.toLowerCase().replace(/\s+/g, "").trim();

            let buffer: any;

            try {
                buffer = fs.readFileSync(filePath);
            } catch (e) {
                console.error("Failed to read file:", filePath);
                return { success: 0, fail: 0, duplicate: 0 };
            }

            const BATCH_SIZE = 500;
            const CHUNK_SIZE = 10;
            const DELAY_MS = 200;

            const stats = { success: 0, fail: 0, duplicate: 0 };

            const sleep = (ms: number) => new Promise(res => setTimeout(res, ms));

            const fileName = filePath.toLowerCase();
            const isCSV = fileName.endsWith(".csv");

            // ================= TRANSFORM =================
            const transformToNewSchema = (row: any) => ({
                companyId: userData?.company_uuid,

                name: {
                    first: row.firstName || null,
                    last: row.lastName || null,
                },

                contact: {
                    phone: row.phone, // already E.164
                    email: row.email || null,
                },

                profile: {
                    gender: row.gender || null,
                    dob: row.dob ? new Date(row.dob) : null,
                },

                address: {
                    street: row.address?.street || null,
                    city: row.address?.city || null,
                    state: row.address?.state || null,
                    zipcode: row.address?.zipcode || null,
                    country: {
                        label: row.address?.country || null,
                        value: row.address?.country || null
                    },
                },

                social: {},
                system: {
                    domain: null,
                    extension: null,
                },

                ...this.resolveContactFlags({}),

                consent: ContactRepository.consentFromUpload(row),

                crm: {
                    crmId: null,
                    fetchContactWhichCrm: null,
                    pushContactWhichCrm: null,
                    hubSpotCrmDetails: [],
                },

                meta: {
                    createdBy: userData?.user_uuid || null,
                    updatedBy: userData?.user_uuid ? [userData.user_uuid] : [],
                }
            });

            // ================= CSV PARSER =================
            const parseCSV = () =>
                new Promise<any[]>((resolve, reject) => {
                    const rows: any[] = [];

                    Readable.from(buffer)
                        .pipe(csv())
                        .on("data", (data) => {
                            const normalizedData: any = {};

                            Object.keys(data).forEach((key) => {
                                const mappedKey = headerMap[normalizeHeader(key)];
                                if (mappedKey) {
                                    normalizedData[mappedKey] = data[key];
                                }
                            });

                            rows.push({
                                firstName: this.sanitizeUploadName(normalizedData.firstName),
                                lastName: this.sanitizeUploadName(normalizedData.lastName),
                                email: this.sanitizeUploadEmail(normalizedData.email),
                                phone: normalizedData.phone?.toString().trim() || "",
                                gender: normalizedData.gender?.trim() || "",
                                dob: normalizedData?.dob?.trim() || "",
                                address: {
                                    street: normalizedData.street?.trim() || "",
                                    city: normalizedData.city?.trim() || "",
                                    state: normalizedData.state?.trim() || "",
                                    zipcode: normalizedData.zipcode?.toString().trim() || "",
                                    country: normalizedData.country?.trim() || ""
                                }
                            });
                        })
                        .on("end", () => resolve(rows))
                        .on("error", () =>
                            reject(new HttpException(422, "CSV Parsing Error"))
                        );
                });

            // ================= XLSX PARSER =================
            const parseXLSX = () =>
                new Promise<any[]>((resolve, reject) => {
                    try {
                        const workbook = XLSX.read(buffer, { type: "buffer" });
                        const sheet = workbook.Sheets[workbook.SheetNames[0]];
                        const rows: any[] = XLSX.utils.sheet_to_json(sheet, { defval: "" });

                        const parsed = rows.map((r) => {
                            const normalizedData: any = {};

                            Object.keys(r).forEach((key) => {
                                const mappedKey = headerMap[normalizeHeader(key)];
                                if (mappedKey) {
                                    normalizedData[mappedKey] = r[key];
                                }
                            });

                            return {
                                firstName: this.sanitizeUploadName(normalizedData.firstName),
                                lastName: this.sanitizeUploadName(normalizedData.lastName),
                                email: this.sanitizeUploadEmail(normalizedData.email),
                                phone: normalizedData.phone?.toString().trim(),
                                gender: normalizedData.gender?.toString().trim(),
                                dob: normalizedData?.dob?.toString().trim(),
                                address: {
                                    street: normalizedData.street?.trim() || "",
                                    city: normalizedData.city?.trim() || "",
                                    state: normalizedData.state?.trim() || "",
                                    zipcode: normalizedData.zipcode?.toString().trim() || "",
                                    country: normalizedData.country?.trim() || ""
                                }
                            };
                        });

                        resolve(parsed);
                    } catch (error) {
                        console.error(error)
                        reject(new HttpException(422, "XLSX Parsing Error"));
                    }
                });

            // ================= PARSE FILE =================
            let parsedRows: any[] = [];

            try {
                parsedRows = isCSV ? await parseCSV() : await parseXLSX();
            } catch (err: any) {
                console.error("ContactRepository ~ processContactFile ~ err:", err)
                fs.unlinkSync(filePath);
                return stats;
            }

            // ================= PROCESS ROW =================
            const processRow = async (row: any) => {
                try {
                    const rawPhone = row.phone;
                    const phone = rawPhone ? this.formatToE164(rawPhone) : null;

                    if (!phone || !phone.startsWith("+")) {
                        throw new Error("INVALID_PHONE");
                    }

                    // duplicate check
                    const existing = await ContactModel.findOne({
                        companyId: userData?.company_uuid,
                        "contact.phone": phone
                    }).lean();

                    if (existing) {
                        stats.duplicate++;
                        return null;
                    }

                    const transformed: any = transformToNewSchema({
                        ...row,
                        phone
                    });

                    const belongsToObjectIds: Types.ObjectId[] = belongsTo
                        ? belongsTo
                            .split(",")
                            .map((id: string) => id.trim())
                            .filter((id: string) => Types.ObjectId.isValid(id))
                            .map((id: string) => new Types.ObjectId(id))
                        : [];

                    // ================= FETCH GROUPS =================
                    const groups = belongsToObjectIds.length
                        ? await ContactGroupModel.find({
                            _id: { $in: belongsToObjectIds },
                            companyId: userData?.companyUuid,
                        }).lean()
                        : [];

                    const groupMeta = groups.map((group: any) => ({
                        id: group._id,
                        source: type || "CONTACT",
                    }));



                    if (groupMeta?.length) {
                        transformed.groupMeta = groupMeta;
                    }

                    stats.success++;
                    return transformed;

                } catch {
                    stats.fail++;
                    return null;
                }
            };

            // ================= BATCH PROCESS =================
            const processBatch = async (batch: any[]) => {
                const validRecords: any[] = [];

                for (let i = 0; i < batch.length; i += CHUNK_SIZE) {
                    const chunk = batch.slice(i, i + CHUNK_SIZE);

                    const results = await Promise.all(chunk.map(processRow));
                    validRecords.push(...results.filter(Boolean));

                    await sleep(DELAY_MS);
                }

                if (validRecords.length) {
                    await ContactModel.insertMany(validRecords, { ordered: false });
                }
            };


            for (let i = 0; i < parsedRows.length; i += BATCH_SIZE) {
                await processBatch(parsedRows.slice(i, i + BATCH_SIZE));
            }

            fs.unlinkSync(filePath);

            return stats;
        } catch (error) {
            console.error(error)
            return null
        }
    }

    static async addContactCsvXlsxOptimized(requestData: any, userData: IUser) {
        try {
            const file = requestData?.file;
            if (!file) {
                throw new HttpException(422, "File is required");
            }

            const payload = this.parseUploadPayload(requestData);
            const type = payload?.type;
            const belongsTo = payload?.belongsTo;
            const countryPrefix = payload?.countryPrefix;
            const strictCountryCode = payload?.strictCountryCode;

            const fileName = `${file?.originalname || ""}`.toLowerCase();
            const isCSV = fileName.endsWith(".csv");
            const isXLSX = fileName.endsWith(".xlsx") || fileName.endsWith(".xls");

            if (!isCSV && !isXLSX) {
                throw new HttpException(422, "Only CSV and XLSX formats are supported");
            }

            const buffer = this.getFileBuffer(file);
            await this.validateUploadHeaders(buffer, isCSV, isXLSX);

            const tmpDir = path.join(__dirname, "../tmp");
            await fs.promises.mkdir(tmpDir, { recursive: true });

            const safeFileName = file?.originalname?.replace(/[^\w.\-]/g, "_") || "upload.csv";
            const tempPath = path.join(tmpDir, `${Date.now()}_${safeFileName}`);
            await fs.promises.writeFile(tempPath, buffer);

            await Queues.CONTACT.add(
                "process_v2",
                {
                    filePath: tempPath,
                    userData,
                    type,
                    belongsTo,
                    countryPrefix,
                    strictCountryCode
                },
                defaultJobOptions,
            );

            return {
                message: "File is being processed in background",
            };
        } catch (error: any) {
            if (error instanceof HttpException) {
                throw error;
            }

            throw new HttpException(422, error?.message || "File upload failed");
        }
    }

    private static normalizePhoneWithCountryCode(
        phone?: unknown,
        countryPrefix?: unknown,
        strictCountryCode: boolean = false,
    ): {
        isValid: boolean;
        phone: string;
    } {
        if (phone === null || phone === undefined) {
            return { isValid: false, phone: "" };
        }

        let trimmedPhone = String(phone).trim();
        if (!trimmedPhone) {
            return { isValid: false, phone: "" };
        }

        if (!countryPrefix) {
            return { isValid: true, phone: trimmedPhone };
        }

        const normalizedCountryPrefix = String(countryPrefix).trim().startsWith("+")
            ? String(countryPrefix).trim()
            : `+${String(countryPrefix).trim()}`;
        const cleanCountryPrefix = normalizedCountryPrefix.replace(/[^\d]/g, "");

        if (!cleanCountryPrefix) {
            return { isValid: false, phone: "" };
        }

        const digitsBeforePrefixNormalization = trimmedPhone.replace(/\D/g, "");
        const isTenDigitLocalInput = digitsBeforePrefixNormalization.length === 10;

        if (
            !trimmedPhone.startsWith("+") &&
            !isTenDigitLocalInput &&
            trimmedPhone.startsWith(cleanCountryPrefix)
        ) {
            trimmedPhone = `+${trimmedPhone}`;
        }

        const normalizedPhone = trimmedPhone.replace(/[^\d+]/g, "").replace(/(?!^)\+/g, "");
        if (!normalizedPhone) {
            return { isValid: false, phone: "" };
        }

        const normalizedCountryDigits = normalizedCountryPrefix.slice(1);
        const digitsOnlyPhone = normalizedPhone.replace(/\D/g, "");
        const isTenDigitLocalNumber =
            !normalizedPhone.startsWith("+") && digitsOnlyPhone.length === 10;
        const hasSameCountryPrefix =
            normalizedPhone.startsWith(normalizedCountryPrefix) ||
            (!isTenDigitLocalNumber &&
                !normalizedPhone.startsWith("+") &&
                normalizedPhone.startsWith(normalizedCountryDigits));

        if (strictCountryCode) {
            return {
                isValid: hasSameCountryPrefix,
                phone: hasSameCountryPrefix
                    ? (normalizedPhone.startsWith("+") ? normalizedPhone : `+${normalizedPhone}`)
                    : "",
            };
        }

        if (normalizedPhone.startsWith("+")) {
            if (hasSameCountryPrefix) {
                return { isValid: true, phone: normalizedPhone };
            }

            return { isValid: false, phone: "" };
        }

        if (!isTenDigitLocalNumber && normalizedPhone.startsWith(normalizedCountryDigits)) {
            return { isValid: true, phone: `+${normalizedPhone}` };
        }

        return {
            isValid: true,
            phone: `${normalizedCountryPrefix}${normalizedPhone}`,
        };
    }

    private static parseUploadDob(value: unknown): {
        isValid: boolean;
        date: Date | null;
    } {
        if (value === null || value === undefined) {
            return { isValid: true, date: null };
        }

        const rawValue = String(value).trim();
        if (!rawValue) {
            return { isValid: true, date: null };
        }

        const parsed = new Date(rawValue);
        if (Number.isNaN(parsed.getTime())) {
            return { isValid: true, date: null };
        }

        return { isValid: true, date: parsed };
    }

    static async processContactFileOptimized({
        filePath,
        userData,
        type,
        belongsTo,
        strictCountryCode,
        countryPrefix,
    }: any) {
        const stats = { success: 0, fail: 0, duplicate: 0 };
        let totalParsedRows = 0;
        const mainDB = await this.getMainDB();
        const userSessionDb = mainDB?.models.user_session
        const reconcileUploadStats = () => {
            const accountedRows = stats.success + stats.fail + stats.duplicate;

            if (totalParsedRows > accountedRows) {
                stats.fail += totalParsedRows - accountedRows;
            }
        };
        const notifyLeadProcessCompletion = async () => {
            try {
                reconcileUploadStats();
                const userUuid = userData?.userUuid || userData?.user_uuid;

                const userSession: any = await userSessionDb.findOne({
                    userUuid,
                    extension: userData?.extension,
                }).lean();

                const socketIdArr = Array.isArray(userSession?.socketId)
                    ? userSession.socketId
                    : userSession?.socketId
                        ? [userSession.socketId]
                        : [];

                if (!socketIdArr.length) {
                    console.warn("Lead process notification skipped: no socket id found", {
                        userUuid,
                        extension: userData?.extension,
                    });
                    return;
                }

                await NatsController.requestEvent("socket.emitSocketId", {
                    socketId: socketIdArr,
                    emitter: "contact-process-response",
                    payload: stats,
                });
            } catch (error: any) {
                console.error("Lead process notification failed:", error?.message || error);
            }
        };

        try {
            const tenantDB = await this.getTenantDBFromUser(userData);
            const ContactModel = tenantDB.models.contact;
            const ContactGroupModel = tenantDB.models.contact_group;

            const buffer = await fs.promises.readFile(filePath);
            const rows = await this.parseUploadRows(buffer, `${filePath}`.toLowerCase());
            totalParsedRows = rows.length;

            const belongsToObjectIds: Types.ObjectId[] = belongsTo
                ? belongsTo
                    .split(",")
                    .map((id: string) => id.trim())
                    .filter((id: string) => Types.ObjectId.isValid(id))
                    .map((id: string) => new Types.ObjectId(id))
                : [];

            const groups = belongsToObjectIds.length
                ? await ContactGroupModel.find({
                    _id: { $in: belongsToObjectIds },
                    companyId: userData?.companyUuid,
                }).lean()
                : [];

            const groupMeta = groups.map((group: any) => group._id);

            const BATCH_SIZE = 500;
            const companyId = userData?.companyUuid;
            const createdBy = userData?.userUuid || userData?.user_uuid || null;

            const transformToNewSchema = (row: any, phone: string, groupMeta: any) => ({
                companyId,
                name: {
                    first: row.firstName || null,
                    last: row.lastName || null,
                },
                contact: {
                    phone,
                    email: row.email || null,
                },
                profile: {
                    gender: row.gender || null,
                    dob: row.parsedDob ?? null,
                },
                address: {
                    street: row.address?.street || null,
                    city: row.address?.city || null,
                    state: row.address?.state || null,
                    zipcode: row.address?.zipcode || null,
                    country: {
                        label: row.address?.country || null,
                        value: row.address?.country || null,
                    },
                },
                social: {},
                system: {
                    domain: null,
                    extension: null,
                },
                ...this.resolveContactFlags({}),
                consent: ContactRepository.consentFromUpload(row),
                crm: {
                    crmId: null,
                    fetchContactWhichCrm: null,
                    pushContactWhichCrm: null,
                    hubSpotCrmDetails: [],
                },
                meta: {
                    createdBy,
                    updatedBy: createdBy ? [createdBy] : [],
                    createdByName: userData?.userName,
                },
                type,
                groupMeta: groupMeta?.length > 0 ? groupMeta : [],
            });

            for (let i = 0; i < rows.length; i += BATCH_SIZE) {
                const batch = rows.slice(i, i + BATCH_SIZE);
                const candidates: Array<{ phone: string; row: any }> = [];
                const seenBatchPhones = new Set<string>();

                for (const row of batch) {
                    let rawPhone = row?.phone;

                    try {
                        if (!rawPhone || typeof rawPhone !== "string") {
                            stats.fail++;
                            continue;
                        }

                        const parsedDob = this.parseUploadDob(row?.dob);
                        if (!parsedDob.isValid) {
                            stats.fail++;
                            continue;
                        }

                        if (countryPrefix && strictCountryCode !== undefined) {
                            const validate = this.normalizePhoneWithCountryCode(
                                rawPhone,
                                countryPrefix,
                                strictCountryCode
                            );

                            if (!validate.isValid) {
                                stats.fail++;
                                continue;
                            }

                            rawPhone = validate.phone;
                        }

                        const phone = this.formatToE164(rawPhone);

                        if (!phone || !phone.startsWith("+")) {
                            stats.fail++;
                            continue;
                        }

                        const phoneDedupKey = CommonHelper.normalizePhoneForDuplicateCheck(phone);

                        if (!phoneDedupKey) {
                            stats.fail++;
                            continue;
                        }

                        if (seenBatchPhones.has(phoneDedupKey)) {
                            stats.duplicate++;
                            continue;
                        }

                        seenBatchPhones.add(phoneDedupKey);
                        candidates.push({
                            phone,
                            row: {
                                ...row,
                                parsedDob: parsedDob.date,
                            }
                        });

                    } catch (error: unknown) {
                        if (error instanceof Error) {
                            stats.fail++;
                            console.error("Invalid phone skipped:", {
                                rawPhone,
                                reason: error?.message || "Invalid phone number",
                            });

                            continue;
                        }
                    }
                }

                if (!candidates.length) {
                    continue;
                }

                const existingRecords = await ContactModel.find({
                    companyId,
                    type,
                    $or: candidates
                        .map((candidate) => this.buildPhoneDuplicateRegex(candidate.phone))
                        .filter(Boolean)
                        .map((phoneDuplicateRegex) => ({
                            "contact.phone": { $regex: phoneDuplicateRegex }
                        })),
                })
                    .select({ "contact.phone": 1 })
                    .lean();

                const existingPhones = new Set(
                    existingRecords
                        .map((doc: any) => doc?.contact?.phone)
                        .map((existingPhone: string) => CommonHelper.normalizePhoneForDuplicateCheck(existingPhone))
                        .filter(Boolean)
                );

                const toInsert = candidates
                    .filter((c) => {
                        const phoneDedupKey = CommonHelper.normalizePhoneForDuplicateCheck(c.phone);

                        if (phoneDedupKey && existingPhones.has(phoneDedupKey)) {
                            stats.duplicate++;
                            return false;
                        }

                        return true;
                    })
                    .map((c) => transformToNewSchema(c.row, c.phone, groupMeta));

                if (!toInsert.length) {
                    continue;
                }

                try {
                    const inserted = await ContactModel.insertMany(toInsert, {
                        ordered: false,
                    });

                    stats.success += inserted.length;
                } catch (err: any) {
                    const writeErrors = Array.isArray(err?.writeErrors)
                        ? err.writeErrors
                        : [];

                    if (!writeErrors.length) {
                        throw err;
                    }

                    const duplicateCount = writeErrors.filter(
                        (w: any) => w?.code === 11000
                    ).length;

                    const failedCount = writeErrors.length - duplicateCount;
                    const insertedCount = Math.max(0, toInsert.length - writeErrors.length);

                    stats.duplicate += duplicateCount;
                    stats.fail += failedCount;
                    stats.success += insertedCount;
                }
            }

            reconcileUploadStats();
            return stats;
        } catch (error) {
            console.error("processContactFileOptimized failed:", error);
            reconcileUploadStats();
            return stats;
        } finally {
            await notifyLeadProcessCompletion();
            await fs.promises.unlink(filePath).catch(() => null);
        }
    }

    private static parseUploadPayload(requestData: any): Record<string, any> {
        const body = requestData?.body;
        if (!body) {
            return {};
        }

        const normalizePayload = (payload: Record<string, any>) => {
            if (Object.prototype.hasOwnProperty.call(payload, "strictCountryCode")) {
                payload.strictCountryCode = this.parseBooleanUploadOption(payload.strictCountryCode);
            }

            return payload;
        };

        if (typeof body === "string") {
            try {
                return normalizePayload(JSON.parse(body));
            } catch {
                return {};
            }
        }

        return normalizePayload(body);
    }

    private static parseBooleanUploadOption(value: unknown): boolean | undefined {
        if (typeof value === "boolean") {
            return value;
        }

        if (typeof value === "string") {
            const normalized = value.trim().toLowerCase();
            if (normalized === "true") {
                return true;
            }
            if (normalized === "false") {
                return false;
            }
        }

        return undefined;
    }

    private static getFileBuffer(file: any): Buffer {
        if (file?.buffer?.data) {
            return Buffer.from(file.buffer.data);
        }
        return Buffer.from(file?.buffer || []);
    }

    private static normalizeUploadHeader(header: string): string {
        return `${header || ""}`.toLowerCase().replace(/\s+/g, "").trim();
    }

    private static sanitizeUploadName(value: unknown): string {
        return `${value ?? ""}`.trim().slice(0, 50);
    }

    private static sanitizeUploadEmail(value: unknown): string {
        const normalized = `${value ?? ""}`.trim();
        if (!normalized) {
            return "";
        }

        const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        return emailPattern.test(normalized) ? normalized : "";
    }

    /** The consent columns of an uploaded row as the stored object. */
    private static consentFromUpload(row: any): { status: string; date: Date | null; source: string | null } {
        const raw = String(row?.consent ?? "").trim().toLowerCase();
        const status = ["yes", "y", "true", "1", "given", "granted", "opt-in", "optin"].includes(raw)
            ? "GIVEN"
            : ["no", "n", "false", "0", "refused", "declined", "opt-out", "optout"].includes(raw)
                ? "REFUSED"
                : "UNKNOWN";
        const dateRaw = String(row?.consentDate ?? "").trim();
        const date = dateRaw && !Number.isNaN(new Date(dateRaw).getTime()) ? new Date(dateRaw) : null;
        const source = String(row?.consentSource ?? "").trim() || null;
        return { status, date: status === "GIVEN" ? date : null, source };
    }

    /* Column names people actually use, mapped to ours. Spaces, case and
       punctuation are ignored ("Phone Number", "phone_number", "PHONE" all
       match). "name" is a full name and is split on save. */
    private static readonly UPLOAD_HEADER_ALIASES: Record<string, string> = {
        firstname: "firstName", first: "firstName", givenname: "firstName", forename: "firstName",
        lastname: "lastName", last: "lastName", surname: "lastName", familyname: "lastName",
        name: "fullName", fullname: "fullName", contactname: "fullName", contact: "fullName",
        email: "email", emailaddress: "email", mail: "email",
        phone: "phone", phonenumber: "phone", mobile: "phone", mobilenumber: "phone", cell: "phone",
        cellphone: "phone", telephone: "phone", tel: "phone", number: "phone", contactnumber: "phone",
        gender: "gender", dob: "dob", dateofbirth: "dob", birthday: "dob",
        street: "street", address: "street", city: "city", state: "state", zipcode: "zipcode", zip: "zipcode",
        postcode: "zipcode", postalcode: "zipcode", country: "country", tag: "tag",
        consent: "consent", consentgiven: "consent", optin: "consent",
        consentdate: "consentDate", consentsource: "consentSource",
    };
    private static uploadKeyOf(header: string): string | undefined {
        return this.UPLOAD_HEADER_ALIASES[this.normalizeUploadHeader(header).replace(/[^a-z0-9]/g, "")];
    }
    private static mapUploadHeaders(headers: string[]): string[] {
        return headers.map((h) => this.uploadKeyOf(h)).filter(Boolean) as string[];
    }

    private static async validateUploadHeaders(buffer: Buffer, isCSV: boolean, isXLSX: boolean): Promise<void> {
        /* A list with nothing but numbers is still a list. Only the phone
           column is required; unknown columns are ignored rather than
           refused, so an export from another tool uploads as it is. */
        const requiredColumns = ["phone"];
        const optionalColumns = ["firstName", "lastName", "name", "email", "tag", "gender", "dob", "street", "city", "state", "zipcode", "country", "consent", "consentDate", "consentSource"];
        const isValidHeaders = (mappedHeaders: string[]) => {
            const unique = [...new Set(mappedHeaders)];
            return requiredColumns.every((col) => unique.includes(col));
        };

        if (isCSV) {
            await new Promise<void>((resolve, reject) => {
                Readable.from(buffer)
                    .pipe(csv())
                    .on("headers", (headers: string[]) => {
                        const mapped = this.mapUploadHeaders(headers);
                        if (!isValidHeaders(mapped)) {
                            reject(
                                new HttpException(
                                    422,
                                    `The file needs a phone column (phone, mobile, telephone or number). Optional: ${optionalColumns.join(", ")}`
                                )
                            );
                            return;
                        }
                        resolve();
                    })
                    .on("error", () => reject(new HttpException(422, "CSV Parsing Error")));
            });
            return;
        }

        if (isXLSX) {
            try {
                const workbook = XLSX.read(buffer, { type: "buffer" });
                const sheetName = workbook.SheetNames?.[0];
                if (!sheetName) {
                    throw new HttpException(422, "XLSX file has no sheets");
                }

                const sheet = workbook.Sheets[sheetName];
                const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: "" }) as any[][];
                const headers = Array.isArray(rows?.[0]) ? rows[0].map((h) => `${h}`) : [];
                if (!headers.length) {
                    throw new HttpException(422, "XLSX file headers not found");
                }

                const mapped = this.mapUploadHeaders(headers);
                if (!isValidHeaders(mapped)) {
                    throw new HttpException(
                        422,
                        `The file needs a phone column (phone, mobile, telephone or number). Optional: ${optionalColumns.join(", ")}`
                    );
                }
            } catch (error: any) {
                if (error instanceof HttpException) {
                    throw error;
                }
                throw new HttpException(422, "XLSX Parsing Error");
            }
        }
    }

    private static async parseUploadRows(buffer: Buffer, lowerFilePath: string): Promise<any[]> {
        const isCSV = lowerFilePath.endsWith(".csv");
        const headerMap: Record<string, string> = {
            firstname: "firstName",
            lastname: "lastName",
            email: "email",
            phone: "phone",
            gender: "gender",
            dob: "dob",
            street: "street",
            city: "city",
            state: "state",
            zipcode: "zipcode",
            country: "country",
            tag: "tag",
        };

        const mapRow = (source: Record<string, any>) => {
            const normalizedData: Record<string, any> = {};
            Object.keys(source).forEach((key) => {
                const mappedKey = this.uploadKeyOf(key) || headerMap[this.normalizeUploadHeader(key)];
                if (mappedKey && (normalizedData[mappedKey] === undefined || normalizedData[mappedKey] === "")) {
                    normalizedData[mappedKey] = source[key];
                }
            });

            // A "name" column is a full name: first word first name, the rest last.
            if (!normalizedData.firstName && !normalizedData.lastName && normalizedData.fullName) {
                const parts = `${normalizedData.fullName}`.trim().split(/\s+/);
                normalizedData.firstName = parts.shift() || "";
                normalizedData.lastName = parts.join(" ");
            }
            return {
                firstName: this.sanitizeUploadName(normalizedData.firstName),
                lastName: this.sanitizeUploadName(normalizedData.lastName),
                consent: `${normalizedData.consent ?? ""}`.trim(),
                consentDate: `${normalizedData.consentDate ?? ""}`.trim(),
                consentSource: `${normalizedData.consentSource ?? ""}`.trim(),
                email: this.sanitizeUploadEmail(normalizedData.email),
                phone: `${normalizedData.phone || ""}`.trim(),
                gender: `${normalizedData.gender || ""}`.trim(),
                dob: `${normalizedData.dob || ""}`.trim(),
                address: {
                    street: `${normalizedData.street || ""}`.trim(),
                    city: `${normalizedData.city || ""}`.trim(),
                    state: `${normalizedData.state || ""}`.trim(),
                    zipcode: `${normalizedData.zipcode || ""}`.trim(),
                    country: `${normalizedData.country || ""}`.trim(),
                },
            };
        };

        if (isCSV) {
            return new Promise<any[]>((resolve, reject) => {
                const rows: any[] = [];
                Readable.from(buffer)
                    .pipe(csv())
                    .on("data", (data) => rows.push(mapRow(data)))
                    .on("end", () => resolve(rows))
                    .on("error", () => reject(new HttpException(422, "CSV Parsing Error")));
            });
        }

        try {
            const workbook = XLSX.read(buffer, { type: "buffer" });
            const sheetName = workbook.SheetNames?.[0];
            if (!sheetName) {
                throw new HttpException(422, "XLSX file has no sheets");
            }

            const sheet = workbook.Sheets[sheetName];
            const rows = XLSX.utils.sheet_to_json(sheet, { defval: "" }) as Record<string, any>[];
            return rows.map(mapRow);
        } catch (error: any) {
            if (error instanceof HttpException) {
                throw error;
            }
            throw new HttpException(422, "XLSX Parsing Error");
        }
    }

    public static async addAiContact(
        request: IAddAIContactRequest,
    ): Promise<object> {
        try {
            const tenantDB = await this.getTenantDBFromUser({
                connectionTenant: request?.db_name,
                companyUuid: null,
                agencyUuid: null,
                userUuid: null,
                siteUuid: null,
                roleId: null,
                extension: null,
                userCallerId: null,
                domain: null,
                userFromName: null,
                userName: null
            });

            const ContactModel = tenantDB.models.contact;
            const ContactActivityModel = tenantDB.models.contact_activitys;
            const LiveCallModel = tenantDB.models.live_calls;
            const ContactGroupModel = tenantDB.models.contact_group;

            const validatePhone = await CommonHelper.sanitizePhoneNumber(request?.phone, 1);

            if (validatePhone.message !== "Valid") {
                throw new HttpException(422, "Invalid phone number");
            }

            const phone = this.formatToE164(validatePhone.phoneNumber);

            const phoneVariants = Array.from(
                new Set(
                    [
                        phone,
                        CommonHelper.removePlusPrefix(phone),
                        CommonHelper.ensurePlusPrefix(CommonHelper.removePlusPrefix(phone)),
                    ].filter((value): value is string => Boolean(value))
                )
            );

            const duplicate = await ContactModel.findOne({
                companyId: request?.company_uuid,
                "contact.phone": { $in: phoneVariants },
            });

            if (duplicate) {
                throw new HttpException(422, "Phone already exists");
            }


            const groupMeta = await this.resolveGroupMeta(
                ContactGroupModel,
                "AI",
                request?.company_uuid,
            );


            const contactPayload: any = {
                companyId: request?.company_uuid,

                name: {
                    first: request?.first_name || null,
                    last: request?.last_name || null,
                },

                contact: {
                    email: request?.email || null,
                    phone: phone,
                },

                profile: {
                    gender: request?.gender || null,
                    dob: request?.dob || null,
                    title: request?.title || null,
                    company: request?.company || null,
                    webpage: request?.webpage || null,
                    contactPic: request?.contact_pic || null,
                },
                address: {
                    street: request?.address || null,
                    city: null,
                    state: null,
                    zipcode: null,
                    country: null,
                },

                social: null,

                system: {
                    domain: request?.domain || null,
                    extension: null,
                },

                ...this.resolveContactFlags({}),

                crm: {
                    crmId: null,
                    fetchContactWhichCrm: "AI",
                    pushContactWhichCrm: request?.pushContactWhichCrm || null,
                    hubSpotCrmDetails: [],
                },
                groupMeta: [],
                type: "CONTACT",
                meta: {
                    createdBy: null,
                    updatedBy: [],
                },
            };


            if (groupMeta) {
                contactPayload.groupMeta = groupMeta
            }
            const createdContact = await ContactModel.create(contactPayload);

            const checkActivity = await ContactActivityModel.findOne({
                phone: phone,
                domain: request?.domain,
            });

            if (checkActivity) {
                await ContactActivityModel.updateOne(
                    { phone: phone },
                    { $set: { contactId: createdContact?._id } }
                );
            }

            await LiveCallModel.updateOne(
                { call_uuid: request?.call_uuid },
                { $set: { lead_captured: true } }
            );

            return createdContact;

        } catch (error: any) {
            console.error(error)
            throw new HttpException(422, error?.message || "Something went wrong");
        }
    }

    public static async contactActivityNoteSave(request: IContactActivityNoteSaveRequest, userData: IUser): Promise<object | boolean> {
        try {
            let setContactId = (request?.ContactUUID) ? request?.ContactUUID : request?.contact_uuid;
            let setSipcallId = (request?.sipcallID) ? request?.sipcallID : request?.sipcall_id;

            const tenantDB = await this.getTenantDBFromUser(userData);
            const ContactModel = tenantDB.models.contact;
            const CallNoteModel = tenantDB.models.call_notes;
            const CampaignNumberModel = tenantDB.models.campaign_numbers;
            const CampaignNumberAssignmentModel = tenantDB.models.campaign_number_assignments;

            const getContact = await ContactModel.findOne({ _id: new mongoose.Types.ObjectId(setContactId) });
            if ((setContactId && getContact) || setSipcallId) {
                let response: any = {};
                let campaignNumberId: string = request?.campaign_detail?.campaignNumberId;
                let source = (campaignNumberId) ? 'Lead' : 'Contact';
                let findNote: { sipcallId?: string; contactId?: string } = (setContactId) ? { contactId: setContactId } : { sipcallId: setSipcallId };

                const checkNoteExit = await CallNoteModel.findOne(findNote);

                let callNotePayload: any = {
                    companyId: userData?.companyUuid,
                    campaignNumberId: request?.campaign_detail?.campaignNumberId,
                    campaignDetail: request?.campaign_detail,
                    siteId: userData?.siteUuid,
                    contactId: setContactId,
                    sipcallId: setSipcallId,
                    source: source,
                    notes: [
                        ...(checkNoteExit?.notes || []),
                        ...(Array.isArray(request?.note)
                            ? request.note
                            : request?.note
                                ? [request.note]
                                : [])
                    ]
                }

                let callNoteUpdatePayload: { sipcallId?: string; contactId?: string } = {};

                if (setContactId) {
                    callNoteUpdatePayload.contactId = request.contact_uuid;
                } else if (request?.sipcall_id) {
                    callNoteUpdatePayload.sipcallId = request.sipcall_id;
                }

                if (checkNoteExit) {
                    await CallNoteModel.updateOne(
                        callNoteUpdatePayload,
                        { $set: callNotePayload }
                    );
                } else {
                    await CallNoteModel.create(callNotePayload);
                }

                if (campaignNumberId) {
                    const campaignNumber: any = await CampaignNumberModel.findOne({
                        _id: new mongoose.Types.ObjectId(campaignNumberId)
                    });
                    if (campaignNumber) {
                        campaignNumber.disposition = request?.disposition
                        // campaignNumber.disposition =
                        //     [
                        //         ...(Array.isArray(campaignNumber.disposition) ? campaignNumber.disposition : []),
                        //         request?.disposition
                        //     ];
                        if (request?.callback_scheduled_date) {
                            campaignNumber.startExecutionDate = request?.callback_scheduled_date;
                            campaignNumber.requestStatus = 'CALLBACK_SCHEDULED';

                            // Update Assignment status to 
                            await CampaignNumberAssignmentModel.updateOne(
                                {
                                    // campaignId: new mongoose.Types.ObjectId(campaignNumber?.campaignId),
                                    campaignNumberId: new mongoose.Types.ObjectId(campaignNumberId),
                                    // companyId: userData?.companyUuid
                                },
                                {
                                    status: statusEnum.DIALED || 'DIALED'
                                }
                            );
                        }
                        response = {
                            ...response,
                            campaignNumber: await campaignNumber.save()
                        }
                    } else {
                        throw new HttpException(422, `Campaign number not found`);
                    }
                }

                return response;

            } else {
                throw new HttpException(422, `Contact not found`);
            }
        } catch (error) {
            throw new HttpException(422, `${error?.message}`);
        }
    }

    public static async contactActivityList(request: IContactActivityListRequest, userData: IUser): Promise<object | boolean> {
        try {
            const page = request?.page || 1;
            const limit = request?.limit || 25;
            const skip = (page - 1) * limit;

            const tenantDB = await this.getTenantDBFromUser(userData);
            const ContactActivityModel = tenantDB?.models.contact_activitys

            const whereFilter: any = { accountcode: userData?.companyUuid };

            if (request?.contact_id) {
                whereFilter.contactId = request?.contact_id;
            }
            if (request?.phone) {
                const validatePhone = await CommonHelper.sanitizePhoneNumber(request?.phone, 1);
                if (validatePhone.message !== "Valid") {
                    throw new HttpException(422, `Invalid phone number`);
                }
                whereFilter.phone = await CommonHelper.ensurePlusPrefix(request?.phone);
            }

            const contactActivityAgg = await ContactActivityModel.aggregate([
                { $match: whereFilter },
                {
                    $lookup: {
                        from: "campaign_numbers",
                        localField: "campaignNumberId",
                        foreignField: "_id",
                        as: "campaignNumber"
                    }
                },
                { $unwind: { path: "$campaignNumber", preserveNullAndEmptyArrays: true } },
                {
                    $lookup: {
                        from: "call_notes",
                        localField: "campaignNumberId",
                        foreignField: "campaignNumberId",
                        as: "callNote"
                    }
                },
                // { $unwind: { path: "$callNote", preserveNullAndEmptyArrays: true } },
                { $sort: { createdAt: -1 } },
                {
                    $facet: {
                        metadata: [
                            { $count: "totalItems" },
                            { $addFields: { currentPage: page, limit: limit } }
                        ],
                        data: [
                            { $skip: skip },
                            { $limit: limit }
                        ]
                    }
                },
                {
                    $project: {
                        data: 1,
                        metadata: {
                            $arrayElemAt: ["$metadata", 0] // flatten metadata array
                        }
                    }
                },
                {
                    $addFields: {
                        "metadata.totalPages": {
                            $ceil: { $divide: ["$metadata.totalItems", limit] }
                        }
                    }
                }
            ]);

            const response = {
                limit,
                currentPage: page,
                totalItems: contactActivityAgg[0]?.metadata?.totalItems || 0,
                totalPages: contactActivityAgg[0]?.metadata?.totalPages || 0,
                rows: contactActivityAgg[0]?.data || []
            };

            return response;
        } catch (error) {
            throw new HttpException(422, `${error?.message}`);
        }
    }

    public static async contactActivityCallSave(request: any, userData: IUser): Promise<object | boolean> {
        try {
            const tenantDB = await this.getTenantDBFromUser(userData);
            const ContactActivityModel = tenantDB?.models.contact_activitys
            const ContactModel = tenantDB.models.contact;
            const CampaignNumberAssignmentModel = tenantDB.models.campaign_number_assignments;
            const CampaignNumberModel = tenantDB.models.campaign_numbers;

            const getContact = await ContactModel.findOne({ "system.domain": request?.domain, "contact.phone": request?.phone });

            const contactActivity: any = await ContactActivityModel.findOne({
                $or: [{ callID: request?.callID }, { sipcallID: request?.sipcallID }]
            });

            request.callReceivers = Array.isArray(request.callReceivers)
                ? request.callReceivers
                : [];


            const contactActivityData: any = {
                domain: request?.domain,
                type: request?.type,
                value: request?.value,
                name: request?.name,
                phone: request?.phone,
                direction: request?.direction,
                didNumber: request?.didNumber,
                didName: request?.didName,
                time: request?.time,
                status: request?.status,
                duration: request?.duration,
                isVoicemail: request?.isVoicemail,
                recordfile: request?.recordfile,
                accountcode: request?.accountcode,
                extension: request?.extension,
                sipcallID: request?.sipcallID,
                callID: request?.callID,
                category: request?.category,
                contactType: request?.contactType,
                campaignType: request?.CampaignType,
                contactId: request?.ContactUUID,
                campaignNumberId: request?.CampaignNumberUuid,
                source: (request?.CampaignNumberUuid) ? "Lead" : "Contact"
            };

            // Contact handling
            if (getContact && !request?.CampaignNumberUuid) {
                contactActivityData.contactId = getContact._id;
            } else if (!getContact && !request?.CampaignNumberUuid) {
                let createContact = await ContactModel.create({
                    companyId: userData?.companyUuid,
                    "meta.createdBy": userData?.userUuid,
                    agencyId: userData?.agencyUuid,
                    siteId: userData?.siteUuid
                });
                contactActivityData.contactId = createContact._id;
            }

            contactActivityData.callInitiatorOrReceivers =
                Array.isArray(request.callReceivers) && request.callReceivers.length > 0
                    ? request.callReceivers
                    : [];

            contactActivityData.members = request;

            if (request?.CampaignNumberUuid) {

                const result: any = await CampaignNumberModel.aggregate([
                    {
                        $match: { _id: new mongoose.Types.ObjectId(request?.CampaignNumberUuid) }
                    },
                    {
                        $lookup: {
                            from: "campaigns",
                            localField: "campaignId",
                            foreignField: "_id",
                            as: "campaign"
                        }
                    },
                    { $unwind: "$campaign" },
                    {
                        $project: {
                            _id: 1,
                            number: 1,
                            remainingAttempts: 1,
                            totalAttempts: 1,
                            startExecutionDate: 1,
                            callAgent: 1,
                            sipcallDetail: 1,
                            "campaign.dialMethod": 1,
                            "campaign.dialerSetting": 1
                        }
                    }
                ]);

                let getCampaignNumber = result[0] || null;

                let maxAttempts: any;
                let retryPeriod: any;

                if (["PREVIEW", "PROGRESSIVE", "PREDICTIVE"].includes(getCampaignNumber?.campaign?.dialMethod)) {
                    maxAttempts = getCampaignNumber?.campaign?.dialerSetting?.max_attempt_per_record;
                    retryPeriod = getCampaignNumber?.campaign?.dialerSetting?.default_retry_period;
                }

                let campaignNumberPayload: any = {};
                campaignNumberPayload.requestStatus = (request.duration > 0) ? "COMPLETED" : "SCHEDULED";
                campaignNumberPayload.systemDisposition = request?.status;

                if (maxAttempts > 0) {
                    if (getCampaignNumber?.remainingAttempts > 0) {
                        campaignNumberPayload.remainingAttempts = getCampaignNumber.remainingAttempts - 1;
                        campaignNumberPayload.totalAttempts = (getCampaignNumber.totalAttempts || 0) + 1;
                        campaignNumberPayload.sipcallDetail = [
                            ...(Array.isArray(getCampaignNumber?.sipcallDetail) ? getCampaignNumber.sipcallDetail : []),
                            ...(request?.sipcallID && request?.callReceivers
                                ? [{
                                    sipcallId: request.sipcallID,
                                    retryDate: (request.duration > 0 && getCampaignNumber?.remainingAttempts > 0)
                                        ? null
                                        : campaignNumberPayload.startExecutionDate,
                                    assignedUser: Array.isArray(request?.callReceivers) ? request?.callReceivers[0] : request?.callReceivers
                                }]
                                : [])
                        ];
                        if (campaignNumberPayload.remainingAttempts === 0)
                            campaignNumberPayload.requestStatus = "ATTEMPT_LIMIT_EXHAUSTED";
                    }

                    campaignNumberPayload.callStatus = (request.duration > 0) ? "ANSWER" : "NO ANSWER";

                    if ((request.duration && request.duration > 0) || getCampaignNumber?.remainingAttempts == 0) {
                        try {
                            await CampaignNumberAssignmentModel.findOneAndDelete({
                                campaignNumberId: new mongoose.Types.ObjectId(request?.CampaignNumberUuid),
                                campaignId: new mongoose.Types.ObjectId(request?.value),
                                companyId: request?.accountcode
                            });
                        } catch (err: any) {
                            console.error(err?.message, 'error message');

                        }
                    }

                    campaignNumberPayload.startExecutionDate = moment().add(Number(retryPeriod), "minutes").toDate();

                    if (request.callReceivers.length) {
                        request.callReceivers[0].agentCallStatus = (request.duration > 0 && getCampaignNumber?.remainingAttempts > 0)
                            ? "ANSWER"
                            : request?.status;

                        request.callReceivers[0].executionDate = new Date();
                    }

                    campaignNumberPayload.callAgent = [
                        ...(Array.isArray(getCampaignNumber?.callAgent) ? getCampaignNumber.callAgent : []),
                        ...(Array.isArray(request?.callReceivers) ? request.callReceivers : [])
                    ];

                    await CampaignNumberModel.updateOne(
                        { _id: new mongoose.Types.ObjectId(request.CampaignNumberUuid) },
                        campaignNumberPayload
                    );

                    // Update Assignment status to 
                    await CampaignNumberAssignmentModel.updateOne(
                        {

                            campaignNumberId: new mongoose.Types.ObjectId(request.CampaignNumberUuid),

                        },
                        {
                            status: statusEnum.DIALED || 'DIALED'
                        }
                    );
                }

                const checkCompletedNumberCampaign: number = await CampaignNumberModel.countDocuments({
                    campaignId: new mongoose.Types.ObjectId(request?.value),
                    is_dnc: false,
                    companyId: request?.accountcode,
                    requestStatus: { $eq: "SCHEDULED" }
                });


                if (checkCompletedNumberCampaign === 0) {
                    await Campaign.findOneAndUpdate(
                        { _id: new mongoose.Types.ObjectId(request?.value), companyId: request?.accountcode },
                        { $set: { campaignStatus: "COMPLETED" } },
                        { returnDocument: "after" }
                    );
                }
            }


            const saveCallActivity = new ContactActivityModel(contactActivityData);
            const saved = await saveCallActivity.save();

            // if (request?.direction === 'Outbound' && request?.duration > 0) {

            let socketIdArr: any = [];

            const userSession: any = await UserSession.findOne({
                userUuid: contactActivityData?.callInitiatorOrReceivers?.user_uuid,
                extension: contactActivityData?.callInitiatorOrReceivers?.value,
            });

            if (userSession) {
            }

            socketIdArr = socketIdArr.concat(userSession?.socketId || []);


            await NatsController.publishEvent("socket.emitSocketId", {
                socketId: socketIdArr,
                emitter: "walletUpdated",
            });
            return saved;

        } catch (error) {
            console.error("Error in contactActivityCallSave:", error);
            throw new HttpException(422, `${error?.message}`);
        }
    }

    public static async callNotesBySipCallId(request: any, userData: IUser): Promise<any> {
        try {
            const { sipcall_id } = request;
            const page = request?.page || 1;
            const limit = request?.limit || 25;
            const skip = (page - 1) * limit;

            const whereFilter: any = { sipcallId: sipcall_id };

            const totalCount = await CallNote.countDocuments(whereFilter);
            const totalPages = Math.ceil(totalCount / limit);

            const getCallNote = await CallNote.find(whereFilter).sort({ createdAt: -1 }).skip(skip).limit(limit);
            //if (!getCallNote.length) { throw new HttpException(422, `Call note not found!`); }

            return {
                limit: limit,
                currentPage: page,
                totalItems: totalCount,
                totalPages: totalPages,
                rows: getCallNote,
            };
        } catch (error) {
            throw new HttpException(422, `${error?.message}`);
        }
    }

    public static async getCallNotes(request: any, userData: IUser): Promise<any> {
        try {
            const tenantDB = await this.getTenantDBFromUser(userData);
            const CallNoteModel = tenantDB.models.call_notes;

            const { contactId, sipCallId } = request;
            const page = request?.page || 1;
            const limit = request?.limit || 25;
            const skip = (page - 1) * limit;

            const whereFilter: any = {
                companyId: userData?.companyUuid,
                siteId: userData?.siteUuid
            };

            if (contactId) {
                whereFilter.contactId = contactId;
            } else if (sipCallId) {
                whereFilter.sipcallId = sipCallId;
            }


            const totalCount = await CallNoteModel.countDocuments(whereFilter);
            const totalPages = Math.ceil(totalCount / limit);

            const getCallNote = await CallNoteModel.find(whereFilter).sort({ createdAt: -1 }).skip(skip).limit(limit);
            //if (!getCallNote.length) { throw new HttpException(422, `Call note not found!`); }

            return {
                limit: limit,
                currentPage: page,
                totalItems: totalCount,
                totalPages: totalPages,
                rows: getCallNote
            };
        } catch (error) {
            throw new HttpException(422, `${error?.message}`);
        }
    }

    public static async upsertContactGroup(requestData: IContactGroupAddRequest, userData: IUser | null | undefined): Promise<object> {
        try {
            if (!userData?.companyUuid) {
                throw new HttpException(422, "Company context is required.");
            }

            const tenantDB = await this.getTenantDBFromUser(userData);
            const ContactGroupModel = tenantDB.models.contact_group;
            const ContactModel = tenantDB.models.contact;

            const groupName = `${requestData?.groupName || ""}`.trim();

            if (!groupName) {
                throw new HttpException(422, "Group name is required.");
            }

            const slug = this.buildContactGroupSlug(groupName);

            if (!slug) {
                throw new HttpException(422, "Invalid group name.");
            }
            let contactIds: Array<Types.ObjectId | string> = [];
            let leadIds: Array<Types.ObjectId | string> = [];
            let idsToBeRemoved: Array<Types.ObjectId | string> = []
            if (requestData?.contactIds?.length) {
                contactIds = Array.from(
                    new Set(
                        (requestData?.contactIds || []).map((contactId) => new Types.ObjectId(contactId)).filter(Boolean)
                    )
                );
            }
            if (requestData?.leadIds?.length) {
                leadIds = Array.from(
                    new Set(
                        (requestData?.leadIds || []).map((leadId) => new Types.ObjectId(leadId)).filter(Boolean)
                    )
                );
            }

            if (requestData?.idsToBeRemoved?.length) {
                idsToBeRemoved = Array.from(
                    new Set(
                        (requestData?.idsToBeRemoved || []).map((id) => new Types.ObjectId(id)).filter(Boolean)
                    )
                );
            }

            if (idsToBeRemoved.length) {
                const idsToBeRemovedSet = new Set(idsToBeRemoved.map((id) => id.toString()));
                contactIds = contactIds.filter((contactId) => !idsToBeRemovedSet.has(contactId.toString()));
                leadIds = leadIds.filter((leadId) => !idsToBeRemovedSet.has(leadId.toString()));
            }

            const normalizedType = `${requestData?.type || "CONTACT"}`.trim().toUpperCase() === "LEAD"
                ? "LEAD"
                : "CONTACT";


            const sortOrder =
                typeof requestData?.sortOrder === "number"
                    ? requestData.sortOrder
                    : await this.getNextContactGroupSortOrder(
                        ContactGroupModel,
                        userData.companyUuid
                    );

            let filter: any;

            if (requestData?.groupId && Types.ObjectId.isValid(requestData.groupId)) {
                filter = {
                    _id: requestData.groupId,
                    companyId: userData.companyUuid,
                };
            } else {
                filter = {
                    companyId: userData.companyUuid,
                    slug,
                    type: normalizedType,
                };

                if (requestData?.client_uuid) {
                    filter.client_uuid = requestData.client_uuid;
                }
            }

            const existingGroup: any = await ContactGroupModel.findOne(filter)
                .select("_id")
                .lean();

            if (!requestData?.groupId && existingGroup?._id) {
                throw new HttpException(
                    422,
                    normalizedType === "CONTACT" ? "Contact group already exists." : "Lead group already exists."
                );
            }

            const payload: Record<string, any> = {
                groupName,
                slug,
                type: normalizedType,
                description: requestData?.description?.trim() || null,
                companyId: userData.companyUuid,
                siteId: requestData?.siteId?.trim() || null,
                generatedBy: "COMPANY",
                groupMode: requestData?.groupMode || "STATIC",
                isDefault: false,
                isActive: requestData?.isActive ?? true,
                sortOrder,
                contactIds,
                leadIds,
                contactCount: contactIds.length,
                filterCriteria: requestData?.filterCriteria ?? null,
            };

            if (Object.prototype.hasOwnProperty.call(requestData || {}, "client_uuid")) {
                payload.client_uuid = requestData?.client_uuid || null;
            }

            const result: any = await ContactGroupModel.findOneAndUpdate(
                filter,
                {
                    $set: {
                        ...payload,
                        updatedBy: userData?.userUuid ? [userData.userUuid] : [],
                    },
                    $setOnInsert: {
                        createdBy: userData?.userUuid || null,
                    },
                },
                {
                    upsert: true,
                    returnDocument: "after",
                    lean: true
                }
            );

            const targetContactIds = [...contactIds, ...leadIds];

            if (result?._id && targetContactIds.length) {
                const addToSetPayload: Record<string, any> = {
                    groupMeta: result._id,
                };

                if (userData?.userUuid) {
                    addToSetPayload["meta.updatedBy"] = userData?.userUuid;
                }

                await ContactModel.updateMany(
                    {
                        _id: { $in: targetContactIds },
                    },
                    {
                        $addToSet: addToSetPayload,
                    }
                );
            }

            if (result?._id && idsToBeRemoved.length) {
                const removeFromGroupPayload: Record<string, any> = {
                    $pull: {
                        groupMeta: result._id,
                    },
                };

                if (userData?.userUuid) {
                    removeFromGroupPayload.$addToSet = {
                        "meta.updatedBy": userData.userUuid,
                    };
                }

                await ContactModel.updateMany(
                    {
                        companyId: userData.companyUuid,
                        _id: { $in: idsToBeRemoved },
                        groupMeta: result._id,
                    },
                    removeFromGroupPayload
                );
            }

            return {
                message: `${normalizedType === "LEAD" ? "Lead group" : "Contact group"} ${!requestData.groupId
                    ? normalizedType === "LEAD"
                        ? "added"
                        : "created"
                    : "updated"
                    } successfully.`,
                created: true,
                group: result,
            };
        } catch (error: any) {
            if (error instanceof HttpException) {
                throw error;
            }

            if (error?.code === 11000) {
                throw new HttpException(
                    422,
                    `${requestData?.type || "CONTACT"}`.trim().toUpperCase() === "LEAD"
                        ? "Lead group already exists."
                        : "Contact group already exists."
                );
            }

            throw new HttpException(422, error?.message || "Something went wrong");
        }
    }

    private static buildContactGroupSlug(value: string): string {
        return value
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "-")
            .replace(/^-+|-+$/g, "");
    }

    private static async getNextContactGroupSortOrder(
        ContactGroupModel: any,
        companyId: string
    ): Promise<number> {
        const lastGroup = await ContactGroupModel.findOne({ companyId })
            .sort({ sortOrder: -1 })
            .select("sortOrder")
            .lean();

        return (Number(lastGroup?.sortOrder) || 0) + 1;
    }

    public static async groupListLegacy(
        requestData: any,
        userData: IUser | null | undefined
    ): Promise<{ rows: any[]; total: number; page?: number; limit?: number }> {
        try {
            if (!userData?.companyUuid) {
                throw new HttpException(422, "Company context is required.");
            }

            const page = Number(requestData?.page) || 1;
            const limit = Number(requestData?.limit) || 10;
            const skip = (page - 1) * limit;
            const generatedBy = requestData?.generatedBy;
            const contactType = `${requestData?.type || ""}`.toUpperCase();
            const search = (requestData?.search || "").trim();
            const displayType = `${requestData?.displayType || "listing"}`.trim().toLowerCase();

            const tenantDB = await this.getTenantDBFromUser(userData);
            const ContactGroupModel = tenantDB.models.contact_group;
            const filter: any = {
                companyId: userData.companyUuid,
            };

            if (contactType === "CONTACT") {
                filter["$or"] = [
                    { type: "CONTACT" },
                    { type: { $exists: false } },
                ];

                if (generatedBy) {
                    filter["generatedBy"] = generatedBy;
                }
            } else if (contactType === "LEAD") {
                filter["type"] = "LEAD";
            }

            /**
             * Search by groupName, slug, description, generatedBy, groupMode
             */
            if (search?.trim()) {
                const searchRegex = new RegExp(search.trim(), "i");

                const searchCondition = [
                    { groupName: searchRegex },
                    { slug: searchRegex },
                    { generatedBy: searchRegex },
                    { groupMode: searchRegex },
                ];

                /**
                 * If filter already has $or, wrap both conditions inside $and
                 */
                if (filter["$or"]) {
                    filter["$and"] = [
                        { $or: filter["$or"] },
                        { $or: searchCondition },
                    ];

                    delete filter["$or"];
                } else {
                    filter["$or"] = searchCondition;
                }
            }

            if (displayType === "dropdown") {
                const rows = await ContactGroupModel.find(filter)
                    .sort({ sortOrder: 1, groupName: 1, createdAt: -1 })
                    .select("_id slug groupName generatedBy")
                    .lean();

                return {
                    rows,
                    total: rows.length,
                };
            }

            const ContactModel = tenantDB.models.contact;

            // ================= GROUPS =================
            const [groups, total] = await Promise.all([
                ContactGroupModel.find(filter)
                    .sort({ createdAt: -1 })
                    .skip(skip)
                    .limit(limit)
                    .lean(),

                ContactGroupModel.countDocuments(filter),
            ]);

            if (!groups.length) {
                return { rows: [], total, page, limit };
            }

            const groupIds = groups.map((g: any) => new mongoose.Types.ObjectId(g._id));
            // ================= COUNTS =================
            const counts = await ContactModel.aggregate([
                {
                    $match: {
                        companyId: userData.companyUuid,
                        groupMeta: { $exists: true, $ne: [] },
                    },
                },
                { $unwind: "$groupMeta" },

                {
                    $match: {
                        groupMeta: { $in: groupIds },
                    },
                },

                {
                    $group: {
                        _id: "$groupMeta",

                        contactCount: {
                            $sum: {
                                $cond: [
                                    { $eq: ["$type", "CONTACT"] },
                                    1,
                                    0
                                ]
                            }
                        },

                        leadCount: {
                            $sum: {
                                $cond: [
                                    { $eq: ["$type", "LEAD"] },
                                    1,
                                    0
                                ]
                            }
                        },
                        contactIds: {
                            $addToSet: {
                                $cond: [
                                    { $eq: ["$type", "CONTACT"] },
                                    "$_id",
                                    null
                                ]
                            }
                        },

                        leadIds: {
                            $addToSet: {
                                $cond: [
                                    { $eq: ["$type", "LEAD"] },
                                    "$_id",
                                    null
                                ]
                            }
                        }
                    }
                }
            ]);

            // ================= MAP COUNTS =================
            const countMap = new Map<string, any>();

            counts.forEach((c: any) => {
                countMap.set(String(c._id), {
                    contactCount: c.contactCount || 0,
                    leadCount: c.leadCount || 0,
                    contactIds: (c.contactIds || []).filter(Boolean),
                    leadIds: (c.leadIds || []).filter(Boolean),
                });
            });

            // ================= FINAL RESPONSE =================
            const rows = groups.map((group: any) => {
                const countData = countMap.get(String(group._id)) || {
                    contactCount: 0,
                    leadCount: 0,
                    contactIds: [],
                    leadIds: [],
                };

                return {
                    ...group,
                    contactCount: countData.contactCount,
                    leadCount: countData.leadCount,
                    contactIds: countData.contactIds,
                    leadIds: countData.leadIds,
                };
            });

            return {
                rows,
                total,
                page,
                limit,
            };

        } catch (error: any) {
            console.error(error)
            if (error instanceof HttpException) throw error;

            throw new HttpException(422, error?.message || "Something went wrong");
        }
    }

    public static async groupList(
        requestData: any,
        userData: IUser | null | undefined
    ): Promise<{ rows: any[]; total: number; page?: number; limit?: number }> {
        try {
            if (!userData?.companyUuid) {
                throw new HttpException(422, "Company context is required.");
            }

            const page = Number(requestData?.page) || 1;
            const limit = Number(requestData?.limit) || 10;
            const skip = (page - 1) * limit;
            const generatedBy = requestData?.generatedBy;
            const contactType = `${requestData?.type || ""}`.toUpperCase();
            const search = (requestData?.search || "").trim();
            const displayType = `${requestData?.displayType || "listing"}`.trim().toLowerCase();

            const tenantDB = await this.getTenantDBFromUser(userData);
            const ContactGroupModel = tenantDB.models.contact_group;
            const filter: any = {
                companyId: userData.companyUuid,
                ...(requestData?.client_uuid && { client_uuid: requestData.client_uuid })
            };

            if (contactType === "CONTACT") {
                filter["$or"] = [
                    { type: "CONTACT" },
                    { type: { $exists: false } },
                ];

                if (generatedBy) {
                    filter["generatedBy"] = generatedBy;
                }
            } else if (contactType === "LEAD") {
                filter["type"] = "LEAD";
            }

            /**
             * Search by groupName, slug, description, generatedBy, groupMode
             */
            if (search?.trim()) {
                const searchRegex = new RegExp(search.trim(), "i");

                const searchCondition = [
                    { groupName: searchRegex },
                    { slug: searchRegex },
                    { generatedBy: searchRegex },
                    { groupMode: searchRegex },
                ];

                /**
                 * If filter already has $or, wrap both conditions inside $and
                 */
                if (filter["$or"]) {
                    filter["$and"] = [
                        { $or: filter["$or"] },
                        { $or: searchCondition },
                    ];

                    delete filter["$or"];
                } else {
                    filter["$or"] = searchCondition;
                }
            }

            if (displayType === "dropdown") {
                const rows = await ContactGroupModel.find(filter)
                    .sort({ sortOrder: 1, groupName: 1, createdAt: -1 })
                    .select("_id slug groupName generatedBy")
                    .lean();

                return {
                    rows,
                    total: rows.length,
                };
            }

            const ContactModel = tenantDB.models.contact;

            // ================= GROUPS =================
            const [groups, total] = await Promise.all([
                ContactGroupModel.find(filter)
                    .sort({ createdAt: -1 })
                    .skip(skip)
                    .limit(limit)
                    .lean(),

                ContactGroupModel.countDocuments(filter),
            ]);

            if (!groups.length) {
                return { rows: [], total, page, limit };
            }

            const groupIds = groups.map((g: any) => new mongoose.Types.ObjectId(g._id));
            // ================= COUNTS =================
            const counts = await ContactModel.aggregate([
                {
                    $match: {
                        companyId: userData.companyUuid,
                        groupMeta: { $exists: true, $ne: [] },
                    },
                },
                { $unwind: "$groupMeta" },

                {
                    $match: {
                        groupMeta: { $in: groupIds },
                    },
                },

                {
                    $group: {
                        _id: "$groupMeta",

                        contactCount: {
                            $sum: {
                                $cond: [
                                    { $eq: ["$type", "CONTACT"] },
                                    1,
                                    0
                                ]
                            }
                        },

                        leadCount: {
                            $sum: {
                                $cond: [
                                    { $eq: ["$type", "LEAD"] },
                                    1,
                                    0
                                ]
                            }
                        },
                    }
                }
            ]);

            // ================= MAP COUNTS =================
            const countMap = new Map<string, any>();

            counts.forEach((c: any) => {
                countMap.set(String(c._id), {
                    contactCount: c.contactCount || 0,
                    leadCount: c.leadCount || 0,
                });
            });

            // ================= FINAL RESPONSE =================
            const rows = groups.map((group: any) => {
                const countData = countMap.get(String(group._id)) || {
                    contactCount: 0,
                    leadCount: 0,
                };

                return {
                    ...group,
                    contactCount: countData.contactCount,
                    leadCount: countData.leadCount,
                    contactIds: [],
                    leadIds: [],
                };
            });

            return {
                rows,
                total,
                page,
                limit,
            };

        } catch (error: any) {
            console.error(error)
            if (error instanceof HttpException) throw error;

            throw new HttpException(422, error?.message || "Something went wrong");
        }
    }

    public static async groupContactLeadList(
        requestData: IContactGroupContactLeadListRequest,
        userData: IUser | null | undefined
    ): Promise<{
        _id: Types.ObjectId;
        contactIds: Types.ObjectId[];
        leadIds: Types.ObjectId[];
        total: number;
        totalPages: number;
        page: number;
        limit: number;
    }> {
        try {
            if (!userData?.companyUuid) {
                throw new HttpException(422, "Company context is required.");
            }

            const groupId = `${requestData?.groupId || ""}`.trim();
            const page = Math.max(Number(requestData?.page) || 1, 1);
            const limit = Math.max(Number(requestData?.limit) || 100, 1);
            const skip = (page - 1) * limit;

            if (!groupId) {
                throw new HttpException(422, "Group ID is required.");
            }

            if (!Types.ObjectId.isValid(groupId)) {
                throw new HttpException(422, "Invalid group ID.");
            }

            const tenantDB = await this.getTenantDBFromUser(userData);
            const ContactGroupModel = tenantDB.models.contact_group;
            const ContactModel = tenantDB.models.contact;

            const group: any = await ContactGroupModel.findOne({
                _id: groupId,
                companyId: userData.companyUuid,
            }).select("_id").lean();

            if (!group?._id) {
                throw new HttpException(404, "Contact group not found.");
            }

            const groupObjectId = new Types.ObjectId(groupId);
            const baseMatchQuery: Record<string, any> = {
                companyId: userData.companyUuid,
                $or: [
                    { groupMeta: groupObjectId },
                    { "groupMeta.id": groupObjectId },
                ],
            };

            const [
                total,
                rows,
            ] = await Promise.all([
                ContactModel.countDocuments(baseMatchQuery),
                ContactModel.find(baseMatchQuery)
                    .select("_id type")
                    .sort({ createdAt: -1 })
                    .skip(skip)
                    .limit(limit)
                    .lean(),
            ]);

            const contactIds: Types.ObjectId[] = [];
            const leadIds: Types.ObjectId[] = [];
            const typedRows = (rows || []) as Array<{ _id?: Types.ObjectId; type?: string }>;

            for (const row of typedRows) {
                const rowId = row?._id;

                if (!rowId) {
                    continue;
                }

                if (row.type === "LEAD") {
                    leadIds.push(rowId);
                    continue;
                }

                contactIds.push(rowId);
            }

            return {
                _id: group._id,
                contactIds,
                leadIds,
                total,
                totalPages: total > 0 ? Math.ceil(total / limit) : 0,
                page,
                limit,
            };
        } catch (error: any) {
            if (error instanceof HttpException) {
                throw error;
            }

            throw new HttpException(422, error?.message || "Something went wrong");
        }
    }

    public static async exportContactGroup(
        requestData: IContactGroupExportRequest,
        userData: IUser | null | undefined
    ): Promise<{ fileName: string; mimeType: string; total: number; fileStream?: Readable; fileBuffer?: Buffer }> {
        try {
            if (!userData?.companyUuid) {
                throw new HttpException(422, "Company context is required.");
            }

            const groupId = `${requestData?.groupId || ""}`.trim();

            if (!groupId) {
                throw new HttpException(422, "Group ID is required.");
            }

            const formatInput = `${requestData?.format || "csv"}`.trim().toLowerCase();
            const format: "csv" | "xlsx" = formatInput === "xlsx" ? "xlsx" : "csv";
            const typeInput = `${requestData?.type || ""}`.trim().toUpperCase();
            const typeFilter = typeInput === "CONTACT" || typeInput === "LEAD" ? typeInput : null;

            const tenantDB = await this.getTenantDBFromUser(userData);
            const ContactGroupModel = tenantDB.models.contact_group;
            const ContactModel = tenantDB.models.contact;

            let groupObjectId: Types.ObjectId;
            try {
                groupObjectId = new Types.ObjectId(groupId);
            } catch {
                throw new HttpException(422, "Invalid group ID.");
            }

            if (!Types.ObjectId.isValid(groupObjectId)) {
                throw new HttpException(422, "Invalid group ID.");
            }

            const group: any = await ContactGroupModel.findOne({
                _id: groupObjectId,
                companyId: userData.companyUuid,
            }).select("groupName").lean();

            if (!group) {
                throw new HttpException(404, "Contact group not found.");
            }

            const matchQuery: Record<string, any> = {
                companyId: userData.companyUuid,
                $or: [
                    { groupMeta: groupObjectId },
                    { "groupMeta.id": groupObjectId },
                ],
            };

            if (typeFilter) {
                matchQuery.type = typeFilter;
            }

            const safeGroupName = `${group?.groupName || "group"}`
                .trim()
                .replace(/[^a-zA-Z0-9_-]/g, "_")
                .replace(/_+/g, "_");
            const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
            const fileName = `contacts_${safeGroupName || "group"}_${timestamp}.${format}`;
            const total = await ContactModel.countDocuments(matchQuery);

            if (format === "csv") {
                const contactCursor = ContactModel.find(matchQuery)
                    .select("name contact")
                    .sort({ createdAt: -1 })
                    .lean()
                    .cursor();

                const fileStream = new PassThrough();
                fileStream.write("\uFEFFfirstName,lastName,email,phone\r\n");

                void (async () => {
                    try {
                        for await (const contact of contactCursor as AsyncIterable<any>) {
                            const row = [
                                this.escapeCsvValue(contact?.name?.first || ""),
                                this.escapeCsvValue(contact?.name?.last || ""),
                                this.escapeCsvValue(contact?.contact?.email || ""),
                                this.escapeCsvValue(contact?.contact?.phone || ""),
                            ].join(",");

                            if (!fileStream.write(`${row}\r\n`)) {
                                await new Promise<void>((resolve) => fileStream.once("drain", resolve));
                            }
                        }

                        fileStream.end();
                    } catch (streamError) {
                        fileStream.destroy(streamError as Error);
                    } finally {
                        await contactCursor.close().catch(() => undefined);
                    }
                })();

                return {
                    fileName,
                    mimeType: "text/csv; charset=utf-8",
                    total,
                    fileStream,
                };
            }

            const contacts = await ContactModel.find(matchQuery)
                .select("name contact")
                .sort({ createdAt: -1 })
                .lean();

            const rows = (contacts || []).map((contact: any) => {
                return {
                    firstName: contact?.name?.first || "",
                    lastName: contact?.name?.last || "",
                    email: contact?.contact?.email || "",
                    phone: contact?.contact?.phone || "",
                };
            });

            const worksheet = XLSX.utils.json_to_sheet(rows);
            const workbook = XLSX.utils.book_new();
            XLSX.utils.book_append_sheet(workbook, worksheet, "Contacts");

            if (format === "xlsx") {
                const workbookOutput = XLSX.write(workbook, { type: "buffer", bookType: "xlsx" });
                const fileBuffer = Buffer.isBuffer(workbookOutput)
                    ? workbookOutput
                    : Buffer.from(workbookOutput as any, "binary");
                return {
                    fileName,
                    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    total,
                    fileBuffer,
                };
            }

            const csvContent = XLSX.utils.sheet_to_csv(worksheet);
            const fileBuffer = Buffer.from(`\uFEFF${csvContent}`, "utf8");

            return {
                fileName,
                mimeType: "text/csv; charset=utf-8",
                total,
                fileBuffer,
            };
        } catch (error: any) {
            if (error instanceof HttpException) {
                throw error;
            }

            throw new HttpException(422, error?.message || "Something went wrong");
        }
    }

    public static async deleteContactGroup(requestData: IContactGroupDeleteRequest, userData: IUser | null | undefined): Promise<object> {
        try {
            if (!userData?.companyUuid) {
                throw new HttpException(422, "Company context is required.");
            }

            const groupId = `${requestData?.groupId || ""}`.trim();
            const requestedType = `${requestData?.type || "CONTACT"}`.trim().toUpperCase() === "LEAD" ? "LEAD" : "CONTACT";
            const requestedGroupLabel = requestedType === "LEAD" ? "Lead group" : "Contact group";

            if (!groupId) {
                throw new HttpException(422, "Group ID is required.");
            }

            if (!Types.ObjectId.isValid(groupId)) {
                throw new HttpException(422, "Invalid group ID.");
            }

            const tenantDB = await this.getTenantDBFromUser(userData);
            const ContactGroupModel = tenantDB.models.contact_group;
            const ContactModel = tenantDB.models.contact;

            const group: any = await ContactGroupModel.findOne({
                _id: groupId,
                companyId: userData.companyUuid,
            }).lean();

            if (!group) {
                throw new HttpException(404, `${requestedGroupLabel} not found.`);
            }

            const groupLabel = group?.type === "LEAD" ? "Lead group" : "Contact group";

            if (group?.isDefault || group?.generatedBy === "SYSTEM") {
                throw new HttpException(422, "System generated groups cannot be deleted.");
            }

            const groupObjectId = new Types.ObjectId(groupId);
            const contactUpdateQuery: Record<string, any> = {
                $pull: {
                    groupMeta: {
                        id: groupObjectId,
                    },
                },
            };

            if (userData?.userUuid) {
                contactUpdateQuery.$addToSet = {
                    "meta.updatedBy": userData.userUuid,
                };
            }

            const contactUpdateResult = await ContactModel.updateMany(
                {
                    companyId: userData.companyUuid,
                    "groupMeta.id": groupObjectId,
                },
                contactUpdateQuery
            );

            const deleteResult = await ContactGroupModel.deleteOne({
                _id: groupObjectId,
                companyId: userData.companyUuid,
            });

            if (!deleteResult?.deletedCount) {
                throw new HttpException(404, `${groupLabel} not found.`);
            }

            return {
                message: `${groupLabel} deleted successfully.`,
                deletedGroupId: groupId,
                removedFromContacts: contactUpdateResult?.modifiedCount || 0,
            };
        } catch (error: any) {
            if (error instanceof HttpException) {
                throw error;
            }

            throw new HttpException(422, error?.message || "Something went wrong");
        }
    }
}
