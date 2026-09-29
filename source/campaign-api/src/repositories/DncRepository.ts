import { IContactList, IContactRequest, IContactUuId, IPaginatedContactList } from "@/interfaces/IRequest";
import { IUser } from "@/RequestWithUser";
import { HttpException } from "@/utils/HttpException";
import mongoose, { PipelineStage, Types } from "mongoose";
import { BaseTenantRepository } from "./BaseTenantRepository";
import csv from 'csv-parser';
import XLSX from "xlsx";
import * as fs from "fs";
import { Readable } from "stream";
import path from "path";
import CommonHelper from "@/helpers/CommonHelper";
import { IAddNumberToDNCRequest, IFtcDncSyncRequest, IPaginatedList, IPaginationQuery, IRemoveDncRequest, IVerifyDncRequest } from "@/interfaces/IDncRequest";
import { IDncNumber } from "@/models/interfaces/IDncNumber";
import { Queues } from "@/queues";
import { defaultJobOptions } from "@/queues/jobOptions";
import { isRedisEnabled } from "@/config/redis";
import DatabaseManager from "@/config/DatabaseManager";
import { NatsController } from "@/nats/NatsController";
import axios from "axios";


export class DncRepository extends BaseTenantRepository {
  private static readonly FTC_DNC_ITEMS_PER_PAGE = 50;
  private static readonly FTC_DNC_CREATED_BY = "system-ftc-sync";
  private static readonly FTC_DNC_NAME = "FTC DNC Complaint";
  private static readonly FTC_DNC_MAX_WINDOW_DAYS = 31;
  private static readonly FTC_DNC_REQUEST_TIMEOUT_MS = 30000;

  private static normalizeFtcDate(dateValue: string) {
    const normalizedDate = String(dateValue ?? "").trim();

    if (!normalizedDate) {
      throw new HttpException(422, "createdDateFrom and createdDateTo are required.");
    }

    const parsedDate = new Date(normalizedDate);
    if (Number.isNaN(parsedDate.getTime())) {
      throw new HttpException(422, `Invalid date: ${normalizedDate}`);
    }

    return normalizedDate;
  }

  private static validateFtcConfig() {
    if (!process.env.DNC_URL || !process.env.DNC_API_KEY) {
      throw new HttpException(500, "FTC DNC API configuration is missing.");
    }
  }

  private static async getDncModel() {
    const mainDB = await DatabaseManager.getInstance().getMainDB();
    return mainDB.models.dnc_number;
  }

  private static buildDncScope(companyUuid?: string | null): Record<string, any>[] {
    const scope: Record<string, any>[] = [{ company_uuid: null }];

    if (companyUuid) {
      scope.push({ company_uuid: String(companyUuid) });
    }

    return scope;
  }

  private static getDuplicateDncMessage(existingEntry: any, companyUuid?: string | null): string {
    const normalizedEntry = Array.isArray(existingEntry) ? existingEntry[0] : existingEntry;

    if (!normalizedEntry) {
      return "This phone number is already on the DNC list.";
    }

    if (normalizedEntry.company_uuid === null || normalizedEntry.company_uuid === undefined) {
      return "This phone number already exists in the global DNC list.";
    }

    if (String(normalizedEntry.company_uuid) === String(companyUuid || "")) {
      return "This phone number already exists in your DNC list.";
    }

    return "This phone number is already on the DNC list.";
  }

  private static extractCountryPrefixes(filters: any[] = []): string[] {
    return Array.from(
      new Set(
        filters
          .filter((filter) => String(filter?.key ?? "").trim().toLowerCase() === "country")
          .flatMap((filter) => Array.isArray(filter?.value) ? filter.value : [filter?.value])
          .map((value) => {
            if (value && typeof value === "object") {
              const resolvedValue = value.countryPrefix ?? value.prefix ?? value.value;
              return String(resolvedValue ?? "").trim();
            }

            return String(value ?? "").trim();
          })
          .map((value) => value.replace(/[^\d+]/g, ""))
          .map((value) => {
            if (!value) return "";
            return value.startsWith("+") ? value : `+${value}`;
          })
          .filter(Boolean)
      )
    );
  }

  private static normalizeUploadedDncRow(row: any) {
    return {
      name: String(row?.name ?? "").trim(),
      email: String(row?.email ?? "").trim(),
      phone: String(row?.phone ?? "").trim(),
    };
  }

  private static normalizeDncPhone(
    rawPhone: string,
    countryPrefix?: string,
    strictCountryCode: boolean = false,
  ) {
    const normalizedPhoneInput = countryPrefix
      ? CommonHelper.normalizePhoneWithCountryCode(rawPhone, countryPrefix, strictCountryCode)
      : { isValid: true, phone: rawPhone };

    if (!normalizedPhoneInput.isValid || !normalizedPhoneInput.phone) {
      throw new Error("INVALID_PHONE");
    }

    const phoneWithPlus = CommonHelper.formatToE164(normalizedPhoneInput.phone);
    const duplicateKey = CommonHelper.normalizePhoneForDuplicateCheck(phoneWithPlus);

    if (!duplicateKey) {
      throw new Error("INVALID_PHONE");
    }

    return { phoneWithPlus, duplicateKey };
  }

  private static async fetchFtcDncPage(createdDateFrom: string, createdDateTo: string, offset: number) {
    try {
      this.validateFtcConfig();

      const response = await axios.get(`${process.env.DNC_URL}dnc-complaints`, {
        params: {
          api_key: process.env.DNC_API_KEY,
          created_date_from: `"${createdDateFrom}"`,
          created_date_to: `"${createdDateTo}"`,
          sort_order: "ASC",
          items_per_page: this.FTC_DNC_ITEMS_PER_PAGE,
          offset,
        },
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
        timeout: this.FTC_DNC_REQUEST_TIMEOUT_MS,
      });

      return response.data;
    } catch (error: any) {
      if (error?.response?.status) {
        throw new HttpException(error.response.status, error?.response?.data?.error || "FTC DNC API request failed.");
      }

      throw new HttpException(422, error?.message || "FTC DNC API request failed.");
    }
  }

  private static async syncCampaignNumberDncStatus(
    phoneDedupKey: string,
    isDnc: boolean,
    userData: IUser,
  ) {
    const tenantDB = await this.getTenantDBFromUser(userData);
    const CampaignNumberModel = tenantDB.models.campaign_number;

    await CampaignNumberModel.updateMany(
      {
        company_uuid: String(userData?.company_uuid),
        contactNumber: { $regex: new RegExp(`${phoneDedupKey}$`) },
      },
      {
        $set: { isDnc },
      },
    );
  }

  public static async addNumberToDnc(request: IAddNumberToDNCRequest, userData: IUser): Promise<boolean> {
    try {
      const { company_uuid, user_uuid } = userData;

      const { name, email, phone, source, expires_at } = request;

      const DncNumberModel = await this.getDncModel();

      const normalizedContactNumber = CommonHelper.formatToE164(
        await CommonHelper.ensurePlusPrefix(phone),
      );
      const digits10 = CommonHelper.normalizePhoneForDuplicateCheck(normalizedContactNumber);

      const existing = await DncNumberModel.findOne({
        phone: { $regex: new RegExp(`${digits10}$`) },
        $or: this.buildDncScope(company_uuid),
      });

      if (existing) {
        throw new HttpException(409, this.getDuplicateDncMessage(existing, company_uuid));
      }

      try {
        await DncNumberModel.create({
          company_uuid: company_uuid,
          createdById: user_uuid,
          name: name.trim(),
          type: (company_uuid) ? 'PERSONAL' : 'SYSTEM',
          source: source,
          email: email?.trim().toLowerCase() || null,
          phone: normalizedContactNumber,
          expires_at: expires_at ? new Date(expires_at) : null,
        });
      } catch (error: any) {
        if (error?.code === 11000) {
          const existingDuplicate = await DncNumberModel.findOne({
            phone: normalizedContactNumber,
            $or: this.buildDncScope(company_uuid),
          }).lean();
          throw new HttpException(409, this.getDuplicateDncMessage(existingDuplicate, company_uuid));
        }

        throw error;
      }

      await this.addContactToDnclist(digits10, userData)
      await this.syncCampaignNumberDncStatus(digits10, true, userData);

      return true;
    } catch (error) {
      console.error("Error adding number to DNC:", error);
      throw new HttpException(error.status || 422, error.message || "Unable to add number to DNC.");
    }
  }

  public static async dncList(requestData: IPaginationQuery, userData: IUser): Promise<IPaginatedList> {
    try {

      const page = Number(requestData?.page) || 1;
      const limit = Number(requestData?.limit) || 25;
      const search = requestData?.search?.toString()?.trim() || "";
      const filters = Array.isArray(requestData?.filters) ? requestData.filters : [];
      const createdAtDateFilter: Record<string, Date> = {};
      const from = String(requestData?.filter_date?.from ?? "").trim();
      const to = String(requestData?.filter_date?.to ?? "").trim();

      if (from) {
        const fromDate = new Date(from);
        if (!Number.isNaN(fromDate.getTime())) {
          fromDate.setHours(0, 0, 0, 0);
          createdAtDateFilter.$gte = fromDate;
        }
      }

      if (to) {
        const toDate = new Date(to);
        if (!Number.isNaN(toDate.getTime())) {
          toDate.setHours(23, 59, 59, 999);
          createdAtDateFilter.$lte = toDate;
        }
      }

      const sortKey = requestData.sort?.key || "createdAt";
      const sortOrder = requestData.sort?.desc ? -1 : 1;
      const skip = (page - 1) * limit;

      // 1. Precise Match Stage
      const matchStage: Record<string, any> = {
        $and: [
          {
            $or: [
              { company_uuid: String(userData?.company_uuid) },
            ],
          },
        ],
      };


      if (search) {
        const normalizedSearchDigits = search.replace(/\D/g, "");
        const searchConditions: Record<string, any>[] = [
          { name: { $regex: search, $options: "i" } },
          { email: { $regex: search, $options: "i" } },
        ];

        if (normalizedSearchDigits) {
          searchConditions.push({
            phone: { $regex: new RegExp(`${normalizedSearchDigits.split("").join("\\D*")}$`) },
          });
        } else {
          searchConditions.push({ phone: { $regex: search, $options: "i" } });
        }

        matchStage.$and.push({
          $or: searchConditions,
        });
      }

      const countryPrefixes = this.extractCountryPrefixes(filters);
      if (countryPrefixes.length === 1) {
        matchStage.$and.push({
          phone: { $regex: `^${CommonHelper.escapeRegex(countryPrefixes[0])}` },
        });
      } else if (countryPrefixes.length > 1) {
        matchStage.$and.push({
          $or: countryPrefixes.map((prefix) => ({
            phone: { $regex: `^${CommonHelper.escapeRegex(prefix)}` },
          })),
        });
      }

      if (Object.keys(createdAtDateFilter).length) {
        matchStage.$and.push({
          createdAt: createdAtDateFilter,
        });
      }

      // Optimized Pipeline
      const pipeline: PipelineStage[] = [
        { $match: matchStage },
        {
          $facet: {
            rows: [
              { $sort: { [sortKey]: sortOrder } },
              { $skip: skip },
              { $limit: limit },
              // Project only necessary fields for the list to save memory
              {
                $project: {
                  _id: 1, name: 1, email: 1, phone: 1, type: 1, source: 1, createdAt: 1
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
      const DncNumberModel = await this.getDncModel();

      // 3. Execution
      const [result] = await DncNumberModel.aggregate<any>(pipeline);

      const rows: Partial<IDncNumber[]> = result?.rows || [];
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

  public static async verifyDnc(requestData: IVerifyDncRequest): Promise<{ exists: boolean; record: Partial<IDncNumber> | null }> {
    try {
      const normalizedContactNumber = CommonHelper.formatToE164(
        await CommonHelper.ensurePlusPrefix(requestData.phone),
      );
      const digits10 = CommonHelper.normalizePhoneForDuplicateCheck(normalizedContactNumber);
      const DncNumberModel = await this.getDncModel();

      const record = await DncNumberModel.findOne({
        phone: { $regex: new RegExp(`${digits10}$`) },
      })
        .sort({ company_uuid: 1, createdAt: -1 })
        .select("_id company_uuid createdById name email phone type createdAt updatedAt")
        .lean<Partial<IDncNumber> | null>();

      return {
        exists: Boolean(record),
        record: record || null,
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new HttpException(error.status || 422, error.message || "Unable to verify DNC number.");
    }
  }

  public static async syncFtcDnc(requestData: IFtcDncSyncRequest) {
    try {
      const createdDateFrom = this.normalizeFtcDate(requestData.createdDateFrom);
      const createdDateTo = this.normalizeFtcDate(requestData.createdDateTo);
      const fromDate = new Date(createdDateFrom);
      const toDate = new Date(createdDateTo);

      if (fromDate.getTime() > toDate.getTime()) {
        throw new HttpException(422, "createdDateFrom cannot be greater than createdDateTo.");
      }

      const maxWindowEnd = new Date(fromDate);
      maxWindowEnd.setDate(maxWindowEnd.getDate() + this.FTC_DNC_MAX_WINDOW_DAYS);

      if (toDate.getTime() >= maxWindowEnd.getTime()) {
        throw new HttpException(422, `FTC DNC sync window cannot exceed ${this.FTC_DNC_MAX_WINDOW_DAYS} days.`);
      }

      const DncNumberModel = await this.getDncModel();
      const seenPhones = new Set<string>();

      let offset = 0;
      let pagesFetched = 0;
      let recordsFetched = 0;
      let validPhoneRows = 0;
      let skippedRecords = 0;
      let duplicateRowsInWindow = 0;
      let uniquePhonesInWindow = 0;
      let insertedPhones = 0;
      let existingPhones = 0;

      while (true) {
        const pageData = await this.fetchFtcDncPage(createdDateFrom, createdDateTo, offset);
        const rows = Array.isArray(pageData?.data) ? pageData.data : [];
        pagesFetched++;
        recordsFetched += rows.length;

        if (!rows.length) {
          break;
        }

        const operationsByPhone = new Map<string, string>();

        for (const item of rows) {
          const rawPhone = String(item?.attributes?.["company-phone-number"] ?? "").trim();

          if (!rawPhone) {
            skippedRecords++;
            continue;
          }

          try {
            const { phoneWithPlus } = this.normalizeDncPhone(rawPhone, "+1");
            validPhoneRows++;

            if (seenPhones.has(phoneWithPlus)) {
              duplicateRowsInWindow++;
              continue;
            }

            seenPhones.add(phoneWithPlus);
            operationsByPhone.set(phoneWithPlus, phoneWithPlus);
            uniquePhonesInWindow++;
          } catch {
            skippedRecords++;
          }
        }

        if (operationsByPhone.size) {
          const bulkOperations = Array.from(operationsByPhone.values()).map((phone) => ({
            updateOne: {
              filter: {
                company_uuid: null,
                phone,
              },
              update: {
                $set: {
                  name: this.FTC_DNC_NAME,
                  email: null,
                  type: "SYSTEM",
                  createdById: this.FTC_DNC_CREATED_BY,
                },
                $setOnInsert: {
                  company_uuid: null,
                  phone,
                },
              },
              upsert: true,
            },
          }));

          const bulkResult = await DncNumberModel.bulkWrite(bulkOperations, { ordered: false });
          insertedPhones += bulkResult.upsertedCount || 0;
          existingPhones += bulkOperations.length - (bulkResult.upsertedCount || 0);
        }

        if (rows.length < this.FTC_DNC_ITEMS_PER_PAGE) {
          break;
        }

        offset += this.FTC_DNC_ITEMS_PER_PAGE;
      }

      return {
        createdDateFrom,
        createdDateTo,
        pagesFetched,
        recordsFetched,
        validPhoneRows,
        skippedRecords,
        duplicateRowsInWindow,
        uniquePhonesInWindow,
        insertedPhones,
        existingPhones,
      };
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new HttpException(error.status || 422, error.message || "Unable to sync FTC DNC data.");
    }
  }

  public static async removeDnc(requestData: IRemoveDncRequest, userData: IUser) {
    try {
      const tenantDB = await this.getTenantDBFromUser(userData);
      const DncNumberModel = await this.getDncModel();
      const ContactModel = tenantDB.models.contact;

      const { dncId } = requestData;

      const isContactUuIdExist: Partial<IDncNumber[]> = await DncNumberModel.findOne({
        _id: new mongoose.Types.ObjectId(dncId),
        company_uuid: String(userData?.company_uuid),
      });

      if (!isContactUuIdExist) {
        throw Error(`Dnc number does not exist.`);
      }

      const deletedDnc = await DncNumberModel.findOneAndDelete({
        _id: new mongoose.Types.ObjectId(dncId),
        company_uuid: String(userData?.company_uuid),
      });

      const normalizedDeletedPhone = deletedDnc?.phone
        ? await CommonHelper.normalizePhone(deletedDnc.phone)
        : "";

      if (normalizedDeletedPhone) {
        const remainingDncEntry = await DncNumberModel.findOne({
          phone: { $regex: new RegExp(`${normalizedDeletedPhone}$`) },
          company_uuid: String(userData?.company_uuid),
        }).lean();

        await ContactModel.updateOne(
          {
            companyId: String(userData?.company_uuid),
            "contact.phone": { $regex: new RegExp(`${normalizedDeletedPhone}$`) },
            "flags.is_dnc": true
          },
          {
            $set: { "flags.is_dnc": false }
          }
        );

        if (!remainingDncEntry) {
          await this.syncCampaignNumberDncStatus(normalizedDeletedPhone, false, userData);
        }
      }

      return true;
    } catch (error) {
      throw new HttpException(422, `${error?.message}`);
    }
  }

  static async addDncCsvXlsx(requestData: any, userData: any) {
    const file = requestData.file;
    const countryPrefix = requestData.body.countryPrefix;

    // const userData = JSON.parse(requestData.body.user);
    const strictCountryCode = CommonHelper.parseBooleanUploadOption(requestData.body.strictCountryCode);

    if (!file) throw new HttpException(422, "File is required");

    const allowedColumns = ["name", "email", "phone"];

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
              headers.every((c, i) => c === allowedColumns[i]);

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
        const rows = XLSX.utils.sheet_to_json(sheet, { defval: "" });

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
      countryPrefix,
      strictCountryCode
    }

    if (isRedisEnabled && Queues.DNC) {
      await Queues.DNC.add("process", queueData, defaultJobOptions);

      return {
        message: "File is being processed in background",
      };
    }

    const processSummary = await this.processDncFile(queueData);
    return {
      message: "File processed without Redis queue because REDIS_ENABLED=false",
      result: processSummary,
    };
  }

  static async processDncFile({ filePath, userData, countryPrefix, strictCountryCode }) {
    const mainDB = await DatabaseManager.getInstance().getMainDB();
    const tenantDB = await this.getTenantDBFromUser(userData);
    const UserSessionModel = mainDB.models.user_session;
    const DncNumberModel = await this.getDncModel();
    const DncSuccessionObj = { success: 0, fail: 0, duplicate: 0 };
    const notifyDncProcessCompletion = async () => {
      let socketIdArr: any = [];
      const userSession: any = await UserSessionModel.findOne({
        userUuid: userData?.user_uuid,
        extension: userData?.extension,
      });
      socketIdArr = socketIdArr.concat(userSession?.socketId || []);

      await NatsController.publishEvent("socket.emitSocketId", {
        socketId: socketIdArr,
        emitter: "dnc-process-response",
        payload: DncSuccessionObj,
      });
    };
    let buffer: any;
    try {
      buffer = fs.readFileSync(filePath);
    } catch {
      console.error("Failed to read file:", filePath);
      await notifyDncProcessCompletion();
      return DncSuccessionObj;
    }

    const fileName = filePath.toLowerCase();
    const isCSV = fileName.endsWith(".csv");

    // ---------------- CSV PARSER ----------------
    const parseCSV = () =>
      new Promise<any[]>((resolve, reject) => {
        const rows: any[] = [];
        let headersValidated = false;

        Readable.from(buffer)
          .pipe(csv())
          .on("headers", (headers: string[]) => {
            headersValidated = true;
          })
          .on("data", (data) => {
            if (!headersValidated) return;
            rows.push(this.normalizeUploadedDncRow(data));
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
            .map((r) => this.normalizeUploadedDncRow(r));

          resolve(parsed);
        } catch {
          reject(new HttpException(422, "XLSX Parsing Error"));
        }
      });


    let parsedRows = [];
    try {
      parsedRows = isCSV ? await parseCSV() : await parseXLSX();
    } catch (err) {
      console.error("Parsing failed:", err.message);
      fs.unlinkSync(filePath);
      await notifyDncProcessCompletion();
      return DncSuccessionObj;
    }

    // ---------------- PROCESS ROWS DETERMINISTICALLY ----------------
    const uniqueRowsByPhone = new Map<string, any>();

    for (const row of parsedRows) {
      try {
        const { phoneWithPlus, duplicateKey } = this.normalizeDncPhone(
          row.phone,
          countryPrefix,
          strictCountryCode,
        );

        if (uniqueRowsByPhone.has(duplicateKey)) {
          DncSuccessionObj.duplicate++;
          continue;
        }

        uniqueRowsByPhone.set(duplicateKey, {
          ...row,
          phone: phoneWithPlus,
          duplicateKey,
        });
      } catch {
        DncSuccessionObj.fail++;
      }
    }

    for (const row of uniqueRowsByPhone.values()) {
      try {
        const existing = await DncNumberModel.findOne({
          phone: { $regex: new RegExp(`${row.duplicateKey}$`) },
          $or: this.buildDncScope(userData?.company_uuid),
        }).lean();

        if (existing) {
          DncSuccessionObj.duplicate++;
          continue;
        }

        try {
          await DncNumberModel.create({
            name: row.name,
            email: row.email,
            phone: row.phone,
            type: userData.company_uuid ? 'PERSONAL' : 'SYSTEM',
            company_uuid: userData.company_uuid,
            createdById: userData.user_uuid,
          });
        } catch (err: any) {
          if (err?.code === 11000) {
            DncSuccessionObj.duplicate++;
            continue;
          }

          throw err;
        }

        DncSuccessionObj.success++;

        try {
          await this.addContactToDnclist(row.duplicateKey, userData)
          await this.syncCampaignNumberDncStatus(row.duplicateKey, true, userData);
        } catch (err: any) {
          console.error("Failed to mark contact as DNC:", err?.message || err);
        }
      } catch {
        DncSuccessionObj.fail++;
      }
    }

    // Always delete temp file
    try {
      fs.unlinkSync(filePath);
    } catch {
      console.error("Failed to delete temp file:", filePath);
    }

    await notifyDncProcessCompletion();
    return DncSuccessionObj;
  }

  static async addContactToDnclist(phone: string, userData: IUser) {
    const tenantDB = await this.getTenantDBFromUser(userData);
    const ContactModel = tenantDB.models.contact;
    // Set found contact to blocked
    await ContactModel.updateOne(
      {
        companyId: String(userData?.company_uuid),
        "contact.phone": { $regex: `${phone}$` }, // ends with these digits
        "flags.is_dnc": { $ne: true }
      },
      {
        $set: { "flags.is_dnc": true, "flags.is_vip": false }
      }
    );
  }

}
