import { IUser } from "@/RequestWithUser";
import { HttpException } from "@/utils/HttpException";
import mongoose, { PipelineStage, Types } from "mongoose";
import { BaseTenantRepository } from "./BaseTenantRepository";
import csv from 'csv-parser';
import XLSX from "xlsx";
import * as fs from "fs";
import {
    IGroupList, ILeadList, IPaginatedGroupList, IPaginatedLeadList, IPaginationQuery, ILeadListRequest, IGroupById,
    ILeadGroupSaveRequest, IDeleteGroupSingle, IUpdateLeadRequest,
    IDeleteLeadSingle,
    ILeadGroupGlobalSearchRow,
    ILeadGroupGlobalSearchRequest,
    ILeadGroupGlobalSearchResult
} from "@/interfaces/ILeadRequest";
import { Readable } from "stream";
import path from "path";
import CommonHelper from "@/helpers/CommonHelper";
import { Queues } from "@/queues";
import { defaultJobOptions } from "@/queues/jobOptions";
import { isRedisEnabled } from "@/config/redis";
import { CRMApiService } from "@/services/CRMApiService";
import DatabaseManager from "@/config/DatabaseManager";
import { NatsController } from "@/nats/NatsController";
import { IGroupAuditUser } from "@/models/interfaces/IGroup";


export class LeadRepository extends BaseTenantRepository {
    private static readonly UPLOAD_NAME_MAX_LENGTH = 50;
    private static readonly EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    private static escapeRegex(value: string): string {
        return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }

    private static sanitizeUploadName(value: unknown): string {
        return String(value ?? "")
            .trim()
            .slice(0, LeadRepository.UPLOAD_NAME_MAX_LENGTH);
    }

    private static sanitizeUploadEmail(value: unknown): string {
        const normalizedEmail = String(value ?? "").trim();
        return LeadRepository.EMAIL_REGEX.test(normalizedEmail) ? normalizedEmail : "";
    }

    private static normalizeUploadedLeadRow(row: any, phone: string) {
        return {
            firstName: LeadRepository.sanitizeUploadName(row?.firstName),
            lastName: LeadRepository.sanitizeUploadName(row?.lastName),
            email: LeadRepository.sanitizeUploadEmail(row?.email),
            phone,
        };
    }
    
    private static normalizeGroupObjectIds(
        groupIds: Array<Types.ObjectId | string> = [],
    ): Types.ObjectId[] {
        return Array.from(
            new Set(
                (groupIds || [])
                    .map((id) => String(id))
                    .filter((id) => mongoose.Types.ObjectId.isValid(id)),
            ),
        ).map((id) => new Types.ObjectId(id));
    }

    private static buildGroupMetaFilter(
        groupIds: Array<Types.ObjectId | string> = [],
    ): Record<string, any> {
        const normalizedGroupIds = this.normalizeGroupObjectIds(groupIds);

        if (!normalizedGroupIds.length) {
            return {};
        }

        return { groupMeta: { $in: normalizedGroupIds } };
    }

    private static extractGroupIds(
        groupMeta: Array<Types.ObjectId | string> = [],
    ): string[] {
        return Array.from(
            new Set(
                (groupMeta || [])
                    .filter(Boolean)
                    .map((id) => String(id))
                    .filter((id) => mongoose.Types.ObjectId.isValid(id)),
            ),
        );
    }
    private static buildGroupAuditUser(userData: IUser): IGroupAuditUser {
        return {
            user_uuid: userData?.user_uuid ? String(userData.user_uuid) : null,
            company_uuid: userData?.company_uuid ? String(userData.company_uuid) : null,
            name: userData?.username ? String(userData.username) : null,
            extension: userData?.extension ? String(userData.extension) : null,
        };
    }

    private static async syncGroupLeadCounts(
        ContactModel: any,
        contactGroupModel: any,
        companyUuid: string,
        groupIds: Array<Types.ObjectId | string>,
        updatedBy?: IGroupAuditUser,
    ): Promise<void> {
        const uniqueGroupIds = Array.from(
            new Set(
                (groupIds || [])
                    .map((id) => String(id))
                    .filter((id) => mongoose.Types.ObjectId.isValid(id)),
            ),
        );

        if (!uniqueGroupIds.length) return;

        const updates = await Promise.all(
            uniqueGroupIds.map(async (groupId) => {
                const groupObjectId = new Types.ObjectId(groupId);
                const actualContactCount = await ContactModel.countDocuments({
                    companyId: companyUuid,
                    deletedAt: null,
                    ...this.buildGroupMetaFilter([groupObjectId]),
                });

                const updateSet: Record<string, any> = { contactCount: actualContactCount };

                if (updatedBy) {
                    updateSet.updatedBy = updatedBy;
                }

                return {
                    updateOne: {
                        filter: { _id: groupObjectId },
                        update: { $set: updateSet },
                    },
                };
            }),
        );

        if (updates.length) {
            await contactGroupModel.bulkWrite(updates);
        }
    }

    public static async leadList(requestData: ILeadListRequest, userData: IUser): Promise<IPaginatedLeadList> {
        try {

            const page = Number(requestData?.page) || 1;
            const limit = Number(requestData?.limit) || 25;
            const search = requestData?.search?.toString()?.trim() || "";
            const groupId = requestData?.groupId;
            const skip = (page - 1) * limit;

            const tenantDB = await this.getTenantDBFromUser(userData);
            const ContactModel = tenantDB.models.contact;
            const contactGroupModel = tenantDB.models.contact_group;
            const contactGroupCollectionName = contactGroupModel.collection.name;

            // 1. Precise Match Stage
            const matchStage: Record<string, any> = {
                companyId: String(userData?.company_uuid),
                deletedAt: null,
            };

            // Use a more targeted search if possible; $or with many regex can be slow
            if (search) {
                matchStage.$or = [
                    { "name.first": { $regex: search, $options: "i" } },
                    { "name.middle": { $regex: search, $options: "i" } },
                    { "name.last": { $regex: search, $options: "i" } },
                    { "contact.email": { $regex: search, $options: "i" } },
                    { "contact.phone": { $regex: search, $options: "i" } },
                ];
            }

            // Group based filter
            if (groupId) {
                const groupMetaFilter = this.buildGroupMetaFilter([groupId]);
                if (Object.keys(groupMetaFilter).length) {
                    matchStage.$and = [...(matchStage.$and || []), groupMetaFilter];
                }
            }

            // Optimized Pipeline
            const pipeline: PipelineStage[] = [
                { $match: matchStage },
                {
                    $lookup: {
                        from: contactGroupCollectionName,
                        localField: "groupMeta",
                        foreignField: "_id",
                        as: "groups"
                    }
                },
                {
                    $facet: {
                        rows: [
                            { $sort: { created_at: -1 } },
                            { $skip: skip },
                            { $limit: limit },
                            // Project only necessary fields for the list to save memory
                            {
                                $project: {
                                    _id: 1,
                                    firstName: "$name.first",
                                    middleName: "$name.middle",
                                    lastName: "$name.last",
                                    email: "$contact.email",
                                    phone: "$contact.phone",
                                    company_uuid: "$companyId",
                                    groupId: "$groupMeta",
                                    title: "$profile.title",
                                    company: "$profile.company",
                                    website: "$profile.webpage",
                                    address: 1,
                                    socialMedia: "$social",
                                    fetchContactWhichCrm: "$crm.fetchContactWhichCrm",
                                    pushContactWhichCrm: "$crm.pushContactWhichCrm",
                                    createdAt: 1,
                                }
                            }
                        ],
                        total: [{ $count: "count" }],
                    },
                },
                {
                    $project: {
                        rows: 1,
                        total: { $ifNull: [{ $arrayElemAt: ["$total.count", 0] }, 0] },
                    },
                },
            ];
            // 3. Execution
            const [result] = await ContactModel.aggregate<any>(pipeline);

            const rows: ILeadList[] = result?.rows || [];
            const total: number = result?.total || 0;

            return {
                rows,
                total,
                page,
                limit,
                totalPages: total > 0 ? Math.ceil(total / limit) : 0,
            };

        } catch (error: unknown) {
            if (error instanceof HttpException) throw error;
            if (error instanceof Error) {
                throw new HttpException(422, `${error.message}`);
            }
            throw new HttpException(500, "Internal Server Error");
        }
    }

    public static async updateLead(requestData: IUpdateLeadRequest, userData: IUser): Promise<Boolean> {
        try {
            const tenantDB = await this.getTenantDBFromUser(userData);
            const ContactModel = tenantDB.models.contact;
            const contactGroupModel = tenantDB.models.contact_group;

            const isContactExist = await ContactModel.findOne({
                _id: new mongoose.Types.ObjectId(requestData.leadId),
                companyId: String(userData?.company_uuid),
                deletedAt: null,
            });

            if (!isContactExist) {
                throw Error(`contact lead ID does not exist.`);
            }

            const previousGroupIds = this.extractGroupIds(isContactExist?.groupMeta || []);
            const newGroupIds = (requestData?.groupId || [])
                .map(id => id.toString())
                .filter((id) => mongoose.Types.ObjectId.isValid(id));
            const updatedGroupIds = Array.from(new Set([...newGroupIds]));

            let phone = requestData.phone;
            if (phone) {
                const validated = await CommonHelper.sanitizePhoneNumber(phone, 1);
                if (validated?.message !== "Valid") throw new Error("Invalid phone");
                phone = `+${validated.phoneNumber}`;
            }

            const updatePayload: Record<string, any> = {
                "name.first": requestData?.firstName,
                "name.middle": requestData?.middleName,
                "name.last": requestData?.lastName,
                "contact.email": requestData?.email,
                "contact.phone": phone,
                groupMeta: updatedGroupIds.map((id) => new Types.ObjectId(id)),
                "profile.company": requestData?.company,
                "profile.webpage": requestData?.website,
                "profile.title": requestData?.title,
                "social.twitter": requestData?.twitter,
                "social.facebook": requestData?.facebook,
                "social.linkedin": requestData?.linkedin,
                "address.street": requestData?.street,
                "address.city": requestData?.city,
                "address.state": requestData?.state,
                "address.zipcode": requestData?.zipcode,
                "address.country": requestData?.country,
                "meta.updatedBy": [String(userData?.user_uuid)],
            };

            Object.keys(updatePayload).forEach(
                key =>
                    (updatePayload[key] === undefined || updatePayload[key] === null || Array.isArray(updatePayload[key]) && updatePayload[key].length === 0) &&
                    delete updatePayload[key]
            );

            await ContactModel.findOneAndUpdate(
                {
                    _id: new mongoose.Types.ObjectId(requestData.leadId),
                    companyId: String(userData?.company_uuid),
                    deletedAt: null,
                },
                { $set: updatePayload },
                { returnDocument: "after" }
            );

            await this.syncGroupLeadCounts(
                ContactModel,
                contactGroupModel,
                String(userData.company_uuid),
                [...previousGroupIds, ...updatedGroupIds],
            );

            return true;

        } catch (error: any) {
            throw new HttpException(422, error.message);
        }
    }

    public static async deleteLead(requestData: IDeleteLeadSingle, userData: IUser): Promise<object> {
        try {

            if (!requestData) {
                throw new HttpException(422, `No data received.`);
            }

            if (!Types.ObjectId.isValid(requestData?.leadId) && requestData?.leadId) {
                throw new HttpException(422, `The provided contact ID is invalid.`);
            }

            const tenantDB = await this.getTenantDBFromUser(userData);
            const ContactModel = tenantDB.models.contact;
            const contactGroupModel = tenantDB.models.contact_group;

            if (requestData?.leadId && requestData?.leadId !== '') {

                const contactExists = await ContactModel.exists({
                    _id: requestData?.leadId,
                    companyId: String(userData.company_uuid),
                    deletedAt: null,
                });
                if (!contactExists) {
                    throw new HttpException(404, `Lead does not exist.`);
                }
            }

            const deletedLead = await ContactModel.findOneAndUpdate({
                _id: new Types.ObjectId(String(requestData?.leadId)),
                companyId: String(userData.company_uuid),
                deletedAt: null,
            }, {
                $set: { deletedAt: new Date() },
            }, { returnDocument: "after" });

            if (!deletedLead) {
                throw new HttpException(404, 'Lead not found');
            }

            // Update lead count in group
            const groupIds = this.extractGroupIds(deletedLead.groupMeta || []);

            if (Array.isArray(groupIds) && groupIds.length > 0) {
                await this.syncGroupLeadCounts(
                    ContactModel,
                    contactGroupModel,
                    String(userData.company_uuid),
                    groupIds,
                    this.buildGroupAuditUser(userData),
                );
            }

        } catch (error: any) {
            throw new HttpException(422, error.message);
        }
        return { messages: "Lead deleted successfully." }
    }

    static async addLeadCsvXlsx(requestData: any, userData: any) {
        const file = requestData.file;
        const groupId = requestData.body.groupId;
        const countryPrefix = requestData.body.countryPrefix;
        const strictCountryCode = CommonHelper.parseBooleanUploadOption(requestData.body.strictCountryCode);

        if (!file) throw new HttpException(422, "File is required");

        const allowedColumns = ["firstName", "lastName", "email", "phone"];

        // ---------------- CHECK EXTENSION ----------------
        const name = file.originalname.toLowerCase();
        const isCSV = name.endsWith(".csv");
        const isXLSX = name.endsWith(".xlsx") || name.endsWith(".xls");

        if (!isCSV && !isXLSX) {
            throw new HttpException(422, "Only CSV and XLSX formats are supported");
        }

        // Convert buffer properly
        const buffer = file.buffer?.data
            ? Buffer.from(file.buffer.data)
            : Buffer.from(file.buffer);

        // ---------------- VALIDATE FILE BEFORE QUEUE ----------------
        if (isCSV) {
            // Validate CSV headers
            await new Promise((resolve, reject) => {
                const stream = Readable.from(buffer);

                stream
                    .pipe(csv())
                    .on("headers", (headers) => {
                        const isValid =
                            headers.length === allowedColumns.length &&
                            headers.every((c: any, i: number) => c === allowedColumns[i]);

                        if (!isValid) {
                            return reject(new HttpException(
                                422,
                                `Invalid headers. Allowed: ${allowedColumns.join(", ")}`
                            ));
                        }

                        resolve(true);
                    })
                    .on("error", () =>
                        reject(new HttpException(422, "CSV Parsing Error"))
                    );
            });
        }

        if (isXLSX) {
            try {
                const workbook = XLSX.read(buffer, { type: "buffer" });
                const sheetName = workbook.SheetNames?.[0];

                if (!sheetName) {
                    throw new HttpException(422, "XLSX file has no sheets");
                }

                const sheet = workbook.Sheets[sheetName];
                const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });

                if (!rows.length) {
                    throw new HttpException(422, "XLSX file contains no data");
                }

                const headers = Object.keys(rows[0]);

                const isValid =
                    headers.length === allowedColumns.length &&
                    headers.every((c, i) => c === allowedColumns[i]);

                if (!isValid) {
                    throw new HttpException(
                        422,
                        `Invalid headers. Allowed: ${allowedColumns.join(", ")}`
                    );
                }

            } catch {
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
        let queueData = {
            filePath: tempPath,
            userData,
            groupId,
            countryPrefix,
            strictCountryCode
        };

        if (isRedisEnabled && Queues.LEAD) {
            await Queues.LEAD.add("process", queueData, defaultJobOptions);

            return {
                message: "File is being processed in background",
            };
        }

        const processSummary = await this.processLeadFile(queueData);
        return {
            message: "File processed without Redis queue because REDIS_ENABLED=false",
            result: processSummary,
        };
    }
    static async processLeadFile({ filePath, userData, groupId, countryPrefix, strictCountryCode }: any) {

        let buffer: any;
        const leadSuccessionObj = { success: 0, fail: 0, duplicate: 0 };
        const mainDB = await DatabaseManager.getInstance().getMainDB();
        const UserSessionModel = mainDB.models.user_session;
        const notifyLeadProcessCompletion = async () => {
            try {
                let socketIdArr: any = [];
                const userSession: any = await UserSessionModel.findOne({
                    userUuid: userData?.user_uuid,
                    extension: userData?.extension,
                });
                socketIdArr = socketIdArr.concat(userSession?.socketId || []);

                await NatsController.publishEvent("socket.emitSocketId", {
                    socketId: socketIdArr,
                    emitter: "lead-process-response",
                    payload: leadSuccessionObj,
                });
            } catch (error: any) {
                console.error("Lead process notification failed:", error?.message || error);
            }
        };

        try {
            // ---------------- READ FILE ----------------
            try {
                buffer = fs.readFileSync(filePath);
            } catch {
                console.error("Failed to read file:", filePath);
                await notifyLeadProcessCompletion();
                return leadSuccessionObj;
            }

            const BATCH_SIZE = 10;
            const CRM_CALL_DELAY_MS = 500;
            const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
            let isFirstCRMCall = true;

            const fileName = filePath.toLowerCase();
            const isCSV = fileName.endsWith(".csv");

            const tenantDB = await this.getTenantDBFromUser(userData);
            const ContactModel = tenantDB.models.contact;
            const contactGroupModel = tenantDB.models.contact_group;
            const normalizedGroupIds = Array.isArray(groupId) ? groupId : [groupId];
            const validGroupObjectIds = normalizedGroupIds
                .map((id: any) => String(id))
                .filter((id: string) => mongoose.Types.ObjectId.isValid(id))
                .map((id: string) => new Types.ObjectId(id));

            if (!validGroupObjectIds.length) {
                throw new HttpException(422, "Valid groupId is required");
            }

            const validGroupCount = await contactGroupModel.countDocuments({
                _id: { $in: validGroupObjectIds },
                companyId: String(userData.company_uuid),
                isActive: true,
            });

            if (validGroupCount !== validGroupObjectIds.length) {
                throw new HttpException(422, "One or more contact groups do not exist.");
            }

            // ---------------- CSV PARSER ----------------
            const parseCSV = () =>
                new Promise<any[]>((resolve, reject) => {
                    const rows: any[] = [];
                    let headersValidated = false;

                    Readable.from(buffer)
                        .pipe(csv())
                        .on("headers", () => {
                            headersValidated = true;
                        })
                        .on("data", (data) => {
                            if (!headersValidated) return;

                            if (!countryPrefix) {
                                rows.push(
                                    LeadRepository.normalizeUploadedLeadRow(
                                        data,
                                        data.phone?.toString().trim() || "",
                                    ),
                                );
                                return;
                            }

                            const result: any = CommonHelper.normalizePhoneWithCountryCode(
                                data.phone,
                                countryPrefix,
                                strictCountryCode
                            );

                            if (!result.isValid) {
                                leadSuccessionObj.fail++;
                                return;
                            }

                            rows.push(
                                LeadRepository.normalizeUploadedLeadRow(
                                    data,
                                    result.phone,
                                ),
                            );
                        })
                        .on("end", () => resolve(rows))
                        .on("error", () => reject(new HttpException(422, "CSV Parsing Error")));
                });

            // ---------------- XLSX PARSER ----------------
            const parseXLSX = () =>
                new Promise<any[]>((resolve, reject) => {
                    try {
                        const workbook = XLSX.read(buffer, { type: "buffer" });
                        const sheetName = workbook.SheetNames?.[0];
                        const sheet = workbook.Sheets[sheetName];
                        const rows: any[] = XLSX.utils.sheet_to_json(sheet, { defval: "" });

                        const parsed = rows
                            .map((r) => {
                                if (!countryPrefix) {
                                    return LeadRepository.normalizeUploadedLeadRow(
                                        r,
                                        (r.phone || "").toString().trim(),
                                    );
                                }

                                const result: any = CommonHelper.normalizePhoneWithCountryCode(
                                    r.phone,
                                    countryPrefix,
                                    strictCountryCode
                                );

                                if (!result.isValid) {
                                    leadSuccessionObj.fail++;
                                    return null;
                                }

                                return LeadRepository.normalizeUploadedLeadRow(
                                    r,
                                    result.phone,
                                );
                            })
                            .filter(Boolean);

                        resolve(parsed);
                    } catch {
                        reject(new HttpException(422, "XLSX Parsing Error"));
                    }
                });

            // ---------------- PARSE FILE ----------------
            let parsedRows = [];
            try {
                parsedRows = isCSV ? await parseCSV() : await parseXLSX();
            } catch (err: any) {
                console.error("Parsing failed:", err.message);
                await notifyLeadProcessCompletion();
                return leadSuccessionObj;
            }

            // ---------------- PROCESS BATCHES ----------------
            const seenPhoneKeys = new Set<string>();

            const processBatch = async (batchData: any[]) => {
                const validRecords: any[] = [];

                for (const row of batchData) {
                    try {
                        const phone = CommonHelper.formatToE164(row.phone);
                        const phoneDedupKey = CommonHelper.normalizePhoneForDuplicateCheck(phone);

                        if (!phoneDedupKey) {
                            throw new Error("INVALID_PHONE");
                        }

                        if (seenPhoneKeys.has(phoneDedupKey)) {
                            leadSuccessionObj.duplicate++;
                            continue;
                        }

                        const existing = await ContactModel.findOne({
                            companyId: String(userData?.company_uuid),
                            "contact.phone": { $regex: new RegExp(`${phoneDedupKey}$`) },
                            deletedAt: null,
                            ...this.buildGroupMetaFilter(validGroupObjectIds),
                        }).lean();

                        if (existing) {
                            leadSuccessionObj.duplicate++;
                            continue;
                        }

                        let crmLeadInfo = null;

                        try {
                            if (!isFirstCRMCall) {
                                await delay(CRM_CALL_DELAY_MS);
                            }

                            const requestData = {
                                firstName: row.firstName || "",
                                lastName: row.lastName || "",
                                phone: phone || "",
                                company: row.company || "",
                                email: row.email || "",
                            };

                            const response = await CRMApiService.callCRMApi(
                                "crm/integrated/create-lead",
                                "POST",
                                requestData,
                                userData
                            );

                            crmLeadInfo = response?.data?.data?.result?.results || null;
                            isFirstCRMCall = false;
                        } catch (error: any) {
                            isFirstCRMCall = false;
                            console.error("CRM lead sync failed:", error?.message || error);
                        }

                        seenPhoneKeys.add(phoneDedupKey);
                        validRecords.push({
                            companyId: userData.company_uuid,
                            deletedAt: null,
                            name: {
                                first: row.firstName,
                                middle: null,
                                last: row.lastName,
                            },
                            contact: {
                                email: row.email || null,
                                phone,
                            },
                            profile: {
                                company: row.company || null,
                            },
                            meta: {
                                createdBy: userData.user_uuid,
                                updatedBy: [userData.user_uuid],
                            },
                            groupMeta: validGroupObjectIds,
                            crm: {
                                hubSpotCrmDetails: crmLeadInfo,
                            },
                        });
                    } catch {
                        leadSuccessionObj.fail++;
                    }
                }

                if (validRecords.length) {
                    try {
                        const insertedDocs = await ContactModel.insertMany(validRecords, {
                            ordered: false,
                        });
                        leadSuccessionObj.success += insertedDocs.length;
                    } catch (err: any) {
                        const writeErrors = Array.isArray(err?.writeErrors)
                            ? err.writeErrors
                            : [];

                        if (!writeErrors.length) {
                            leadSuccessionObj.fail += validRecords.length;
                            console.error("Lead insertMany failed:", err?.message || err);
                            return;
                        }

                        const duplicateWriteErrors = writeErrors.filter(
                            (writeError: any) => writeError?.code === 11000,
                        ).length;
                        const failedWriteErrors = writeErrors.length - duplicateWriteErrors;
                        const insertedCount = Math.max(
                            validRecords.length - writeErrors.length,
                            0,
                        );

                        leadSuccessionObj.success += insertedCount;
                        leadSuccessionObj.duplicate += duplicateWriteErrors;
                        leadSuccessionObj.fail += failedWriteErrors;
                    }
                }
            };

            for (let i = 0; i < parsedRows.length; i += BATCH_SIZE) {
                await processBatch(parsedRows.slice(i, i + BATCH_SIZE));
            }

            // ---------------- UPDATE GROUP ----------------
            await this.syncGroupLeadCounts(
                ContactModel,
                contactGroupModel,
                String(userData.company_uuid),
                validGroupObjectIds,
                this.buildGroupAuditUser(userData),
            );

            await notifyLeadProcessCompletion();

            return leadSuccessionObj;

        } catch (err) {
            console.error("Unexpected failure:", err);
            await notifyLeadProcessCompletion();
            return leadSuccessionObj;

        } finally {
            try {
                if (filePath && fs.existsSync(filePath)) {
                    fs.unlinkSync(filePath);
                }
            } catch {
                console.error("❌ Failed to delete temp file:", filePath);
            }
        }
    }

    public static async leadGroupUpsert(requestData: ILeadGroupSaveRequest, userData: IUser): Promise<Boolean> {
        try {
            const { name, groupId } = requestData;
            const { user_uuid, company_uuid, username } = userData;
            const auditUser = this.buildGroupAuditUser(userData);

            const isUpdate = !!groupId;

            // Validate ObjectId if update
            if (isUpdate && !mongoose.Types.ObjectId.isValid(groupId)) {
                throw new HttpException(422, 'The provided Group ID is invalid.');
            }

            const tenantDB = await this.getTenantDBFromUser(userData);
            const contactGroupModel = tenantDB.models.contact_group;

            // Check duplicate group name within the same company
            const nameExists = await contactGroupModel.findOne({
                groupName: name,
                companyId: company_uuid,
                ...(isUpdate && { _id: { $ne: groupId } }),
            });

            if (nameExists) {
                throw new HttpException(422, 'Group already taken for this Company.');
            }

            if (isUpdate) {
                // Update existing group (company-safe)
                const updatedGroup = await contactGroupModel.findOneAndUpdate(
                    { _id: groupId, companyId: company_uuid },
                    {
                        $set: {
                            groupName: name,
                            updatedBy: auditUser,
                        },
                    },
                    {
                        returnDocument: "after",
                        runValidators: true,
                    }
                );

                if (!updatedGroup) {
                    throw new HttpException(404, 'Group does not exist.');
                }
            } else {
                // Create new group
                await contactGroupModel.create({
                    groupName: name,
                    companyId: company_uuid,
                    createdBy: auditUser,
                    updatedBy: auditUser,
                    generatedBy: "COMPANY",
                    groupMode: "STATIC",
                    isDefault: false,
                    isActive: true,
                    contactIds: [],
                    contactCount: 0,
                });
            }

            return true;
        } catch (error: unknown) {
            if (error instanceof HttpException) {
                throw error;
            }

            if (error instanceof Error) {
                throw new HttpException(422, error.message);
            }

            throw new HttpException(500, 'Internal Server Error');
        }
    }

    public static async leadGroupList(requestData: IPaginationQuery, userData: IUser): Promise<IPaginatedGroupList> {
        try {

            const page = Number(requestData?.page) || 1;
            const limit = Number(requestData?.limit) || 25;
            const search = requestData?.search?.toString()?.trim() || "";
            const skip = (page - 1) * limit;

            const tenantDB = await this.getTenantDBFromUser(userData);
            const contactGroupModel = tenantDB.models.contact_group;

            // 1. Precise Match Stage
            const matchStage: Record<string, any> = {
                companyId: String(userData?.company_uuid),
            };

            // Use a more targeted search if possible; $or with many regex can be slow
            if (search) {
                matchStage.$or = [
                    { groupName: { $regex: search, $options: "i" } },
                    { slug: { $regex: search, $options: "i" } },
                ];
            }

            // Optimized Pipeline
            const pipeline: PipelineStage[] = [
                { $match: matchStage },
                {
                    $facet: {
                        rows: [
                            { $sort: { createdAt: -1 } },
                            { $skip: skip },
                            { $limit: limit },
                            // Project only necessary fields for the list to save memory
                            {
                                $project: {
                                    _id: 1,
                                    name: "$groupName",
                                    company_uuid: "$companyId",
                                    createdById: "$createdBy",
                                    createdByName: "$createdBy",
                                    updatedBy: 1,
                                    leadCount: "$contactCount",
                                    contactCount: 1,
                                    createdAt: 1,
                                    updatedAt: 1,
                                }
                            }
                        ],
                        total: [{ $count: "count" }],
                    },
                },
                {
                    $project: {
                        rows: 1,
                        total: { $ifNull: [{ $arrayElemAt: ["$total.count", 0] }, 0] },
                    },
                },
            ];
            // 3. Execution
            const [result] = await contactGroupModel.aggregate<any>(pipeline);

            const rows: IGroupList[] = result?.rows || [];
            const total: number = result?.total || 0;

            return {
                rows,
                total,
                page,
                limit,
                totalPages: total > 0 ? Math.ceil(total / limit) : 0,
            };

        } catch (error: unknown) {
            if (error instanceof HttpException) throw error;
            if (error instanceof Error) {
                throw new HttpException(422, `${error.message}`);
            }
            throw new HttpException(500, "Internal Server Error");
        }
    }

    public static async leadGroupGlobalSearch(
        requestData: ILeadGroupGlobalSearchRequest,
        userData: IUser,
    ): Promise<ILeadGroupGlobalSearchResult> {
        try {
            const limit = Number(requestData?.limit) || 2;
            const searchText = requestData?.searchText?.toString().trim() || "";
            const matchStage: Record<string, any> = {
                company_uuid: userData.company_uuid,
            };

            if (searchText) {
                matchStage.name = {
                    $regex: this.escapeRegex(searchText),
                    $options: "i",
                };
            }

            const tenantDB = await this.getTenantDBFromUser(userData);
            const GroupModel = tenantDB.models.group;
            const rows = await GroupModel.find(matchStage)
                .sort({ createdAt: -1 })
                .limit(limit)
                .select({
                    _id: 1,
                    name: 1,
                    leadCount: 1,
                })
                .lean<ILeadGroupGlobalSearchRow[]>();

            return { rows };
        } catch (error: unknown) {
            if (error instanceof HttpException) throw error;
            if (error instanceof Error) {
                throw new HttpException(422, `${error.message}`);
            }
            throw new HttpException(500, "Internal Server Error");
        }
    }


    public static async leadGroupById(requestData: IGroupById, userData: IUser): Promise<IGroupList> {

        const { groupId } = requestData;

        if (!groupId || !Types.ObjectId.isValid(groupId)) {
            throw new HttpException(400, 'Invalid group id');
        }

        const tenantDB = await this.getTenantDBFromUser(userData);
        const contactGroupModel = tenantDB.models.contact_group;

        const groupDetail: any = await contactGroupModel.findOne({
            _id: groupId,
            companyId: String(userData.company_uuid),
        }).lean();

        if (!groupDetail) {
            throw new HttpException(404, 'Group does not exist');
        }

        return {
            ...groupDetail,
            name: groupDetail.groupName,
            company_uuid: groupDetail.companyId,
            createdById: groupDetail.createdBy,
            createdByName: groupDetail.createdBy,
            leadCount: groupDetail.contactCount,
        };
    }

    public static async deleteGroup(requestData: IDeleteGroupSingle, userData: IUser): Promise<boolean> {
        try {
            const { groupId } = requestData;
            const companyUuid = userData.company_uuid;

            if (!mongoose.Types.ObjectId.isValid(groupId)) {
                throw new HttpException(422, 'Invalid Group ID.');
            }

            const tenantDB = await this.getTenantDBFromUser(userData);
            const contactGroupModel = tenantDB.models.contact_group;

            const deletedGroup = await contactGroupModel.findOneAndDelete({
                _id: groupId,
                companyId: companyUuid,
            });

            if (!deletedGroup) {
                throw new HttpException(404, 'Group does not exist.');
            }

            return true;
        } catch (error: unknown) {
            if (error instanceof HttpException) {
                throw error;
            }

            if (error instanceof Error) {
                throw new HttpException(422, error.message);
            }

            throw new HttpException(500, 'Internal Server Error');
        }
    }
}
