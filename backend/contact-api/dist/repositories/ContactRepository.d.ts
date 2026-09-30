import { ContactSearchRequest, IAddAIContactRequest, IContactActivityListRequest, IContactActivityNoteSaveRequest, IContactFindOrCreateRequest, IContactGroupAddRequest, IContactGroupContactLeadListRequest, IContactGroupDeleteRequest, IContactGroupExportRequest, IContactRequest, IContactSyncRequest, IContactTagUpdateRequest, IContactUuId, IContactWebhookRequest, IPaginatedContactList, IPaginationQuery } from "@/interfaces/IContactRequest";
import { IHook, IUser } from "@/RequestWithUser";
import { Types } from "mongoose";
import { BaseTenantRepository } from "./BaseTenantRepository";
import { Readable } from "stream";
export declare class ContactRepository extends BaseTenantRepository {
    private static escapeCsvValue;
    private static getTagFromFlags;
    private static normalizeTag;
    private static applyTagToFlags;
    private static getCrmDetailsPayload;
    private static isIntegrationWebhook;
    private static resolveContactFlags;
    static list(requestData: IPaginationQuery, userData: IUser | null | undefined): Promise<IPaginatedContactList>;
    static bulkUpsert(requestData: IContactRequest, userData: IUser | null | undefined): Promise<object | void>;
    static processBulkUpsertContacts({ requestData, contacts, userData, }: {
        requestData: IContactRequest;
        contacts: any[];
        userData: IUser | null | undefined;
    }): Promise<{
        total: number;
        success: number;
        failed: number;
    }>;
    static upsertLegacy(requestData: IContactRequest, userData: IUser | null | undefined): Promise<object | void>;
    static upsert(requestData: IContactRequest, userData: IUser | null | undefined): Promise<object | void>;
    private static normalizeExtraPhones;
    private static safeE164;
    static addPhone(requestData: {
        contact_id: string;
        phone: string;
        label?: string;
    }, userData: IUser | undefined): Promise<object | null>;
    static removePhone(requestData: {
        contact_id: string;
        phone: string;
    }, userData: IUser | undefined): Promise<object | null>;
    private static buildPhoneVariants;
    private static buildPhoneDuplicateRegex;
    private static buildWebhookContactLookupFilters;
    private static findWebhookContactFallback;
    private static buildMondayWebhookContactLookupFilters;
    private static syncWebhookCrmContacts;
    private static saveWebhookContact;
    private static buildWebhookCrmMeta;
    private static splitWebhookName;
    private static tryFormatWebhookPhone;
    private static extractMondayColumnValue;
    private static normalizeMondayWebhook;
    private static mergeCrmDetails;
    private static resolveGroupMeta;
    private static resolveGoogleBulkGroupMeta;
    static delete(requestData: IContactUuId, userData: IUser | null | undefined): Promise<object>;
    static contactSearch(request: ContactSearchRequest, hookData: IHook | null | undefined): Promise<object | boolean | null>;
    static contactInfo(request: ContactSearchRequest, userData: IUser | null | undefined): Promise<object | boolean | null>;
    static hubspotWebhook(requestData: IContactWebhookRequest, userData: IUser | null | undefined): Promise<object | void>;
    static hubspotWebhookLegacy(requestData: IContactWebhookRequest, userData: IUser | null | undefined): Promise<object | void>;
    static zohoWebhookLegacy(requestData: any, userData: IUser | null | undefined): Promise<object | void>;
    static zohoWebhook(requestData: any, userData: IUser | null | undefined): Promise<object | void>;
    static pipedriveWebhookLegacy(requestData: IContactWebhookRequest, userData: IUser | null | undefined): Promise<object | void>;
    static pipedriveWebhook(requestData: IContactWebhookRequest, userData: IUser | null | undefined): Promise<object | void>;
    static msTeamsWebhookLegacy(requestData: any, userData: IUser | null | undefined): Promise<object | void>;
    static msTeamsWebhook(requestData: any, userData: IUser | null | undefined): Promise<object | void>;
    static salesforceWebhookLegacy(requestData: any, userData: IUser | null | undefined): Promise<object | void>;
    static salesforceWebhook(requestData: any, userData: IUser | null | undefined): Promise<object | void>;
    static mondayWebhook(requestData: any, userData: IUser | null | undefined): Promise<object | void>;
    static zenddeskWebhook(requestData: any, userData: IUser | null | undefined): Promise<object | void>;
    private static formatToE164;
    static sync(requestDataArray: IContactSyncRequest[], userData: IUser | undefined): Promise<object | void>;
    static updateTag(requestData: IContactTagUpdateRequest, userData: IUser | null | undefined): Promise<object>;
    static sourceUpdate(requestData: {
        contact_uuid: string;
        source: "LEAD" | "CONTACT";
    }, userData: IUser | null | undefined): Promise<object>;
    static addContactCsvXlsx(requestData: any, userData: any): Promise<{
        message: string;
    }>;
    static processContactFile({ filePath, userData, type, belongsTo }: any): Promise<{
        success: number;
        fail: number;
        duplicate: number;
    }>;
    static addContactCsvXlsxOptimized(requestData: any, userData: IUser): Promise<{
        message: string;
    }>;
    private static normalizePhoneWithCountryCode;
    private static parseUploadDob;
    static processContactFileOptimized({ filePath, userData, type, belongsTo, strictCountryCode, countryPrefix, }: any): Promise<{
        success: number;
        fail: number;
        duplicate: number;
    }>;
    private static parseUploadPayload;
    private static parseBooleanUploadOption;
    private static getFileBuffer;
    private static normalizeUploadHeader;
    private static sanitizeUploadName;
    private static sanitizeUploadEmail;
    /** The consent columns of an uploaded row as the stored object. */
    private static consentFromUpload;
    private static readonly UPLOAD_HEADER_ALIASES;
    private static uploadKeyOf;
    private static mapUploadHeaders;
    private static validateUploadHeaders;
    private static parseUploadRows;
    static addAiContact(request: IAddAIContactRequest): Promise<object>;
    static contactActivityNoteSave(request: IContactActivityNoteSaveRequest, userData: IUser): Promise<object | boolean>;
    static contactActivityList(request: IContactActivityListRequest, userData: IUser): Promise<object | boolean>;
    static contactActivityCallSave(request: any, userData: IUser): Promise<object | boolean>;
    static callNotesBySipCallId(request: any, userData: IUser): Promise<any>;
    static getCallNotes(request: any, userData: IUser): Promise<any>;
    static upsertContactGroup(requestData: IContactGroupAddRequest, userData: IUser | null | undefined): Promise<object>;
    private static buildContactGroupSlug;
    private static getNextContactGroupSortOrder;
    static groupListLegacy(requestData: any, userData: IUser | null | undefined): Promise<{
        rows: any[];
        total: number;
        page?: number;
        limit?: number;
    }>;
    static groupList(requestData: any, userData: IUser | null | undefined): Promise<{
        rows: any[];
        total: number;
        page?: number;
        limit?: number;
    }>;
    static groupContactLeadList(requestData: IContactGroupContactLeadListRequest, userData: IUser | null | undefined): Promise<{
        _id: Types.ObjectId;
        contactIds: Types.ObjectId[];
        leadIds: Types.ObjectId[];
        total: number;
        totalPages: number;
        page: number;
        limit: number;
    }>;
    static exportContactGroup(requestData: IContactGroupExportRequest, userData: IUser | null | undefined): Promise<{
        fileName: string;
        mimeType: string;
        total: number;
        fileStream?: Readable;
        fileBuffer?: Buffer;
    }>;
    static deleteContactGroup(requestData: IContactGroupDeleteRequest, userData: IUser | null | undefined): Promise<object>;
    static findOrCreate(request: IContactFindOrCreateRequest, userData: IUser | null | undefined): Promise<object>;
    private static splitContactName;
    private static randomContactName;
}
