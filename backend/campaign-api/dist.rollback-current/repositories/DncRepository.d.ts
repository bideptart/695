import { IUser } from "@/RequestWithUser";
import { BaseTenantRepository } from "./BaseTenantRepository";
import { IAddNumberToDNCRequest, IFtcDncSyncRequest, IPaginatedList, IPaginationQuery, IRemoveDncRequest, IVerifyDncRequest } from "@/interfaces/IDncRequest";
import { IDncNumber } from "@/models/interfaces/IDncNumber";
export declare class DncRepository extends BaseTenantRepository {
    private static readonly FTC_DNC_ITEMS_PER_PAGE;
    private static readonly FTC_DNC_CREATED_BY;
    private static readonly FTC_DNC_NAME;
    private static readonly FTC_DNC_MAX_WINDOW_DAYS;
    private static readonly FTC_DNC_REQUEST_TIMEOUT_MS;
    private static normalizeFtcDate;
    private static validateFtcConfig;
    private static getDncModel;
    private static buildDncScope;
    private static getDuplicateDncMessage;
    private static extractCountryPrefixes;
    private static normalizeUploadedDncRow;
    private static normalizeDncPhone;
    private static fetchFtcDncPage;
    private static syncCampaignNumberDncStatus;
    static addNumberToDnc(request: IAddNumberToDNCRequest, userData: IUser): Promise<boolean>;
    static dncList(requestData: IPaginationQuery, userData: IUser): Promise<IPaginatedList>;
    static verifyDnc(requestData: IVerifyDncRequest): Promise<{
        exists: boolean;
        record: Partial<IDncNumber> | null;
    }>;
    static syncFtcDnc(requestData: IFtcDncSyncRequest): Promise<{
        createdDateFrom: string;
        createdDateTo: string;
        pagesFetched: number;
        recordsFetched: number;
        validPhoneRows: number;
        skippedRecords: number;
        duplicateRowsInWindow: number;
        uniquePhonesInWindow: number;
        insertedPhones: number;
        existingPhones: number;
    }>;
    static removeDnc(requestData: IRemoveDncRequest, userData: IUser): Promise<boolean>;
    static addDncCsvXlsx(requestData: any, userData: any): Promise<{
        message: string;
        result?: undefined;
    } | {
        message: string;
        result: {
            success: number;
            fail: number;
            duplicate: number;
        };
    }>;
    static processDncFile({ filePath, userData, countryPrefix, strictCountryCode }: {
        filePath: any;
        userData: any;
        countryPrefix: any;
        strictCountryCode: any;
    }): Promise<{
        success: number;
        fail: number;
        duplicate: number;
    }>;
    static addContactToDnclist(phone: string, userData: IUser): Promise<void>;
}
