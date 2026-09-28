import { HttpException } from "@/exceptions/HttpException";
import { CrmTokenModel } from "@/models/CrmTokenModel";
import { IUser } from "@/RequestWithUser";
import { Logger } from "@/utils/logger";
import axios, { Method } from "axios";
import * as QueryString from "querystring";
import secret from "@/config/secret";
import fs from "fs";
import path from "path";
import FormData from "form-data";
import { CRMModel } from "@/models/CRMModel";
import moment from "moment";

export class PipeDriveRepository {
  private static readonly TYPE = "PIPEDRIVE";
  private static readonly DEFAULT_API_BASE_URL = "https://api.pipedrive.com/v1";

  private static getPipedriveCredentials(requestData: any = {}): {
    clientId: string;
    clientSecret: string;
    redirectUri: string;
  } {
    const pipedriveDetails = requestData?.pipedrive_details || {};

    return {
      clientId: String(
        pipedriveDetails?.client_id || secret.PIPEDRIVE_CLIENT_ID || "",
      ).trim(),
      clientSecret: String(
        pipedriveDetails?.client_secret || secret.PIPEDRIVE_CLIENT_SECRET || "",
      ).trim(),
      redirectUri: String(
        requestData?.callback_url ||
          secret.PIPEDRIVE_REDIRECT_URL ||
          secret.REDIRECT_URL ||
          "",
      ).trim(),
    };
  }

  private static isObject(value: any): value is Record<string, any> {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value);
  }

  private static toObject(value: any): Record<string, any> {
    return this.isObject(value) ? value : {};
  }

  private static cleanUndefined<T extends Record<string, any>>(value: T): T {
    const cleaned: Record<string, any> = {};
    Object.keys(value).forEach((key) => {
      if (value[key] !== undefined) {
        cleaned[key] = value[key];
      }
    });
    return cleaned as T;
  }

  private static stripMetaFields(
    source: Record<string, any>,
  ): Record<string, any> {
    const sanitized = { ...source };
    [
      "accessToken",
      "access_token",
      "query",
      "params",
      "filters",
      "data",
      "id",
      "personId",
      "person_id",
      "contactId",
      "contact_id",
      "upsertBy",
      "findBy",
      "matchBy",
    ].forEach((key) => {
      delete sanitized[key];
    });
    return sanitized;
  }

  private static getApiBaseUrl(): string {
    const baseUrl = process.env.PIPEDRIVE_BASE_URL || this.DEFAULT_API_BASE_URL;
    return String(baseUrl).replace(/\/+$/, "");
  }

  private static getContactId(requestData: any): string {
    const id =
      requestData?.id ??
      requestData?.personId ??
      requestData?.person_id ??
      requestData?.contactId ??
      requestData?.contact_id ??
      requestData?.data?.id;

    if (id === undefined || id === null || String(id).trim() === "") {
      throw new HttpException(400, "Contact id is required.");
    }

    return encodeURIComponent(String(id).trim());
  }

  private static getRequestParams(requestData: any): Record<string, any> {
    if (!this.isObject(requestData)) {
      return {};
    }

    const source = this.toObject(requestData);
    const merged = {
      ...this.toObject(source.query),
      ...this.toObject(source.params),
      ...this.toObject(source.filters),
      ...this.stripMetaFields(source),
    };

    return this.cleanUndefined(merged);
  }

  private static getUpsertFindParams(requestData: any): Record<string, any> {
    if (!this.isObject(requestData)) {
      return {};
    }

    const source = this.toObject(requestData);
    const explicit = this.cleanUndefined({
      ...this.toObject(source.filters),
      ...this.toObject(source.query),
      ...this.toObject(source.params),
      ...this.toObject(source.upsertBy),
      ...this.toObject(source.findBy),
      ...this.toObject(source.matchBy),
    });

    if (Object.keys(explicit).length > 0) {
      return explicit;
    }

    if (this.isObject(source.data)) {
      return this.cleanUndefined(this.stripMetaFields(source));
    }

    return {};
  }

  private static async resolvePersonPayload(
    requestData: any,
    accessToken: string,
  ): Promise<Record<string, any>> {
    const source = this.toObject(requestData);
    const basePayload = this.isObject(source.data)
      ? this.toObject(source.data)
      : this.stripMetaFields(source);

    const payload = this.cleanUndefined({ ...basePayload });
    if (Object.keys(payload).length === 0) {
      throw new HttpException(400, "Request payload is required.");
    }

    const firstName = String(
      payload.firstname ?? payload.firstName ?? "",
    ).trim();
    const lastName = String(payload.lastname ?? payload.lastName ?? "").trim();

    const fullName = String(
      payload.name ||
        [firstName, lastName].filter((part) => part.length > 0).join(" "),
    ).trim();

    const emailPayload = Array.isArray(payload.email)
      ? payload.email
      : payload.email
        ? [
            {
              value: String(payload.email).trim(),
              primary: true,
            },
          ]
        : undefined;

    const phonePayload = Array.isArray(payload.phone)
      ? payload.phone
      : payload.phone
        ? [
            {
              value: String(payload.phone).trim(),
              primary: true,
            },
          ]
        : undefined;

    const createPayload = this.cleanUndefined({
      name: fullName || undefined,
      email: emailPayload,
      phone: phonePayload,
      org_id: payload.org_id,
      owner_id: payload.owner_id,
      visible_to: payload.visible_to,
      label: payload.label,
      job_title: payload.job_title ?? payload.jobtitle ?? payload.jobTitle,
    });

    const orgName =
      payload.org_name ||
      payload.organization_name ||
      payload.organizationName ||
      payload.company;

    if (orgName && !createPayload.org_id) {
      createPayload.org_id = await this.getOrCreateOrganizationPipeDrive(
        String(orgName),
        accessToken,
      );
    }

    if (!createPayload.name) {
      throw new HttpException(
        400,
        "Contact name is required. Provide name or firstname/lastname.",
      );
    }

    return createPayload;
  }

  private static async resolveAccessToken(
    userData: IUser,
    requestData?: any,
  ): Promise<string> {
    const providedToken = requestData?.accessToken || requestData?.access_token;
    if (providedToken) {
      return String(providedToken).trim();
    }

    const accessToken = await this.getUserPipeDriveToken(
      userData?.userUuid,
      requestData,
    );
    if (!accessToken) {
      throw new HttpException(404, "No Pipedrive access token found for user.");
    }
    return accessToken;
  }

  private static async request(
    method: Method,
    endpoint: string,
    accessToken: string,
    data?: any,
    params?: any,
  ): Promise<any> {
    try {
      const response = await axios({
        method,
        url: `${this.getApiBaseUrl()}${endpoint}`,
        headers: {
          Authorization: `Bearer ${accessToken}`,
          Accept: "application/json",
          "Content-Type": "application/json",
        },
        data,
        params,
      });
      return response.data;
    } catch (error: any) {
      this.throwAxiosError(error, "Pipedrive request error.");
    }
  }

  private static async searchPerson(
    accessToken: string,
    params: Record<string, any>,
  ): Promise<any[]> {
    const response = await this.request(
      "GET",
      "/persons/search",
      accessToken,
      undefined,
      params,
    );
    return response?.data?.items || [];
  }

  public static async findContactByEmail(
    email: string,
    accessToken: string,
  ): Promise<any | null> {
    const term = String(email || "").trim();
    if (!term) {
      return null;
    }

    const items = await this.searchPerson(accessToken, {
      term,
      fields: "email",
      exact_match: true,
      limit: 1,
    });

    return items[0]?.item || null;
  }

  public static async accountDetailByAccessToken(
    accessToken: string,
  ): Promise<any> {
    const response = await this.request("GET", "/users/me", accessToken);
    return response?.data || null;
  }

  public static async Auth(requestData: any = {}): Promise<string> {
    const pipedriveCredentials = this.getPipedriveCredentials(requestData);
    const client_id = pipedriveCredentials.clientId;
    const redirect_uri = pipedriveCredentials.redirectUri;
    if (!client_id || !redirect_uri) {
      throw new HttpException(
        500,
        "Client ID or Redirect URL is not set in environment variables.",
      );
    }

    const params = new URLSearchParams({
      client_id,
      redirect_uri,
      state: this.TYPE,
      response_type: "code",
    });

    return `https://oauth.pipedrive.com/oauth/authorize?${params.toString()}`;
  }

  public static async getToken(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const { code } = requestData || {};
    if (!code) {
      throw new HttpException(400, "Authorization code is required.");
    }

    try {
      const tokenUrl = "https://oauth.pipedrive.com/oauth/token";
      const pipedriveCredentials = this.getPipedriveCredentials(requestData);
      if (
        !pipedriveCredentials.clientId ||
        !pipedriveCredentials.clientSecret ||
        !pipedriveCredentials.redirectUri
      ) {
        throw new HttpException(
          500,
          "Pipedrive Client ID, Client Secret or Redirect URL is not set.",
        );
      }

      const data = QueryString.stringify({
        grant_type: "authorization_code",
        client_id: pipedriveCredentials.clientId,
        client_secret: pipedriveCredentials.clientSecret,
        redirect_uri: pipedriveCredentials.redirectUri,
        code,
      });

      const response = await axios.post(tokenUrl, data, {
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
      });

      if (response.data?.error) {
        return `OAuth token error: ${response.data.error}`;
      }

      const { access_token, refresh_token, expires_in, scope, api_domain } =
        response.data;

      const userInfo = await this.accountDetailByAccessToken(access_token);
      const { company_id, id: pipedriveUserId, company_name } = userInfo || {};

      const tokenInfo = {
        scope,
        api_domain,
        company_id,
        pipedriveUserId,
        company_name,
      };

      const expiresAt = new Date(Date.now() + expires_in * 1000);
      await CrmTokenModel.findOneAndUpdate(
        {
          userId: userData.userUuid,
          companyId: userData.companyUuid,
          siteId: userData.siteUuid,
          type: this.TYPE,
        },
        {
          accessToken: access_token,
          refreshToken: refresh_token,
          expiredAt: expiresAt,
          type: this.TYPE,
          tokenInfo,
          domain: userData.domain,
        },
        { upsert: true, new: true },
      );

      await this.webhookSubscribePipeDrive(api_domain, access_token);
      return response.data;
    } catch (error: any) {
      this.throwAxiosError(error, "Pipedrive token error.");
    }
  }

  public static async webhookSubscribePipeDrive(
    apiDomain: string,
    accessToken: string,
  ): Promise<void> {
    let webhookUrl = secret.PIPEDRIVE_WEBHOOK_URL!;
    if (!webhookUrl) {
      Logger.info(
        "PIPEDRIVE_WEBHOOK_URL is not set in environment variables. Using default QA URL.",
        webhookUrl,
      );
      webhookUrl =
        "https://api-qa.mycountrymobile.com/api/crm/pipedrive/webhook";
    }

    const webhookPayload = {
      subscription_url: webhookUrl,
      event_action: "create",
      event_object: "person",
    };

    const webhookResponse = await axios.post(
      `${apiDomain}/v1/webhooks`,
      webhookPayload,
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
      },
    );

    Logger.info("Webhook created in Pipedrive:", webhookResponse.data);
  }

  public static async createContact(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    try {
      const accessToken = await this.resolveAccessToken(userData, requestData);
      const payload = await this.resolvePersonPayload(requestData, accessToken);

      const { data: contactData }: any = await this.request(
        "POST",
        "/persons",
        accessToken,
        payload,
      );

      return {
        id: contactData?.id,
        createdAt: contactData?.add_time ?? new Date(),
        ownerDetails: contactData?.owner_id ?? null,
      };
    } catch (error: any) {
      this.throwAxiosError(error, "Pipedrive create contact error.");
    }
  }

  public static async getContacts(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const accessToken = await this.resolveAccessToken(userData, requestData);
    const params = this.getRequestParams(requestData);
    return this.request("GET", "/persons", accessToken, undefined, params);
  }

  public static async getContactById(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const accessToken = await this.resolveAccessToken(userData, requestData);
    const id = this.getContactId(requestData);
    const params = this.getRequestParams(requestData);
    return this.request(
      "GET",
      `/persons/${id}`,
      accessToken,
      undefined,
      params,
    );
  }

  public static async updateContact(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const accessToken = await this.resolveAccessToken(userData, requestData);
    const id = this.getContactId(requestData);
    const payload = await this.resolvePersonPayload(requestData, accessToken);
    return this.request("PUT", `/persons/${id}`, accessToken, payload);
  }

  public static async deleteContact(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const accessToken = await this.resolveAccessToken(userData, requestData);
    const id = this.getContactId(requestData);
    const response = await this.request(
      "DELETE",
      `/persons/${id}`,
      accessToken,
    );
    return {
      deleted: Boolean(response?.success),
      id,
      result: response,
    };
  }

  public static async removeContact(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    return this.deleteContact(requestData, userData);
  }

  public static async upsertContact(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const accessToken = await this.resolveAccessToken(userData, requestData);
    const payload = await this.resolvePersonPayload(requestData, accessToken);
    const upsertFilters = this.getUpsertFindParams(requestData);

    const term = String(
      upsertFilters.email ||
        payload.email ||
        upsertFilters.phone ||
        payload.phone ||
        upsertFilters.name ||
        payload.name ||
        "",
    ).trim();

    if (!term) {
      throw new HttpException(
        400,
        "Upsert requires one matching field (email, phone, or name).",
      );
    }

    const fields = String(
      upsertFilters.fields ||
        (upsertFilters.email || payload.email
          ? "email"
          : upsertFilters.phone || payload.phone
            ? "phone"
            : "name"),
    );

    const exactMatchRaw =
      upsertFilters.exact_match ?? upsertFilters.exactMatch ?? true;
    const exactMatch =
      typeof exactMatchRaw === "string"
        ? exactMatchRaw.toLowerCase() === "true"
        : Boolean(exactMatchRaw);

    const items = await this.searchPerson(accessToken, {
      term,
      fields,
      exact_match: exactMatch,
      limit: Number(upsertFilters.limit) > 0 ? Number(upsertFilters.limit) : 1,
    });

    const existingPersonId = items[0]?.item?.id;
    if (existingPersonId) {
      const updated = await this.request(
        "PUT",
        `/persons/${encodeURIComponent(String(existingPersonId))}`,
        accessToken,
        payload,
      );

      return {
        action: "updated",
        id: String(existingPersonId),
        result: updated,
      };
    }

    const created = await this.request(
      "POST",
      "/persons",
      accessToken,
      payload,
    );
    return {
      action: "created",
      id: created?.data?.id ? String(created.data.id) : null,
      result: created,
    };
  }

  public static async getOrCreateOrganizationPipeDrive(
    company: string,
    accessToken: string,
  ): Promise<number> {
    if (!company) {
      throw new Error("Company name is required for organization lookup");
    }

    const searchResp = await axios.get(
      "https://api.pipedrive.com/v1/organizations/search",
      {
        headers: { Authorization: `Bearer ${accessToken}` },
        params: { term: company, fields: "name", exact_match: true },
      },
    );

    const orgs = searchResp.data?.data?.items || [];
    if (orgs.length > 0) {
      return orgs[0].item.id;
    }

    const createResp = await axios.post(
      "https://api.pipedrive.com/v1/organizations",
      { name: company },
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
      },
    );

    return createResp.data.data.id;
  }

  public static async getUserPipeDriveToken(
    userId: string,
    requestData: any = {},
  ): Promise<string | null> {
    const record = await CrmTokenModel.findOne({
      userId,
      type: this.TYPE,
    });


    if (!record) {
      return null;
    }

    const now = new Date();
    if (record.expiredAt && new Date(record.expiredAt) > now) {
      return record.accessToken;
    }

    try {
      const pipedriveCredentials = this.getPipedriveCredentials(requestData);
      if (
        !pipedriveCredentials.clientId ||
        !pipedriveCredentials.clientSecret ||
        !pipedriveCredentials.redirectUri
      ) {
        throw new HttpException(
          500,
          "Pipedrive Client ID, Client Secret or Redirect URL is not set.",
        );
      }

      const refreshResponse = await axios.post(
        "https://oauth.pipedrive.com/oauth/token",
        new URLSearchParams({
          grant_type: "refresh_token",
          client_id: pipedriveCredentials.clientId,
          client_secret: pipedriveCredentials.clientSecret,
          refresh_token: record.refreshToken!,
          redirect_uri: pipedriveCredentials.redirectUri,
        }),
        {
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
        },
      );

      const { access_token, refresh_token, expires_in } = refreshResponse.data;
      record.accessToken = access_token;
      if (refresh_token) {
        record.refreshToken = refresh_token;
      }
      record.expiredAt = new Date(Date.now() + expires_in * 1000);
      record.type = this.TYPE;
      await record.save();

      return access_token;
    } catch (error: any) {
      this.throwAxiosError(error, "Pipedrive token refresh error.");
    }
  }

  public static async getPipedriveContactByPhone(
    phone: string,
    accessToken: string,
  ): Promise<number | null> {
    try {
      const items = await this.searchPerson(accessToken, {
        term: phone,
        fields: "phone",
        exact_match: true,
        limit: 1,
      });
      if (!items.length) {
        return null;
      }

      return items[0]?.item?.id || null;
    } catch {
      return null;
    }
  }

  public static async createCallLog(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    try {

      const accessToken = await this.getUserPipeDriveToken(
        userData?.userUuid,
        requestData,
      );
      if (!accessToken) {
        throw new HttpException(400, "No Pipedrive access token found");
      }

      const normalizedPhone = String(
        requestData?.phone || requestData?.value || "",
      )
        .trim()
        .replace(/^\+/, "");

      const personId = await this.getPipedriveContactByPhone(
        normalizedPhone,
        accessToken,
      );


      const rawStatus = String(requestData?.status || "").trim();
      const normalizedStatus = rawStatus.toUpperCase();
      const allowedOutcomes = [
        "connected",
        "no_answer",
        "left_message",
        "left_voicemail",
        "wrong_number",
        "busy",
      ];
      const outcome = allowedOutcomes.includes(rawStatus.toLowerCase())
        ? rawStatus.toLowerCase()
        : normalizedStatus === "ANSWERED" || normalizedStatus === "COMPLETED"
          ? "connected"
          : normalizedStatus === "NO_ANSWER" || normalizedStatus === "MISSED"
            ? "no_answer"
            : "no_answer";
      const billsec = Number(
        requestData?.billsec ?? requestData?.duration ?? 0,
      );
      const callStartTime = moment(requestData?.time || new Date());
      const callDuration = Number.isFinite(billsec) ? billsec : 0;

      const payload: any = {
        subject: `${requestData?.direction || "Outbound"} Call`,
        from_phone_number: requestData.didNumber || "",
        outcome,
        to_phone_number: normalizedPhone || "",
        duration: callDuration,
        start_time: callStartTime.format("YYYY-MM-DD HH:mm:ss"),
        end_time: callStartTime
          .clone()
          .add(callDuration, "second")
          .format("YYYY-MM-DD HH:mm:ss"),
        note: `Status: ${requestData?.status || ""}\nDirection: ${requestData?.direction || ""}\nPhone: ${requestData?.phone || requestData?.value || ""}\nDID Number: ${requestData?.didNumber || ""}\nExtension: ${requestData?.extension || ""}\nCall UUID: ${requestData?.callID || ""}\nSIP Call ID: ${requestData?.sipcallID || ""}`,
      };

      if (personId) {
        payload.person_id = personId;
      }

      const response = await axios.post(
        "https://api.pipedrive.com/v1/callLogs",
        payload,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
        },
      );

      return response.data;
    } catch (err: any) {
      console.error("PipeDriveRepository ~ createCallLog ~ err:", err);
      this.throwAxiosError(err, "Pipedrive create call log error.");
    }
  }

  public static async accountDetail(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const accessToken = await this.getUserPipeDriveToken(
      userData?.userUuid,
      requestData,
    );
    if (!accessToken) {
      throw new HttpException(404, "No Pipedrive access token found for user.");
    }

    try {
      return this.accountDetailByAccessToken(accessToken);
    } catch (error: any) {
      this.throwAxiosError(error, "Pipedrive account detail error.");
    }
  }

  public static async isConnected(userData: IUser): Promise<any> {
    const { companyUuid, userUuid } = userData;
    const settings = await CRMModel.findOne({
      companyId: companyUuid,
      createdById: userUuid,
      type: this.TYPE,
    });
    return settings?.settings || null;
  }

  public static async disconnect(userData: IUser): Promise<string> {
    const result = await CrmTokenModel.deleteOne({
      companyId: userData.companyUuid,
      userId: userData.userUuid,
      siteId: userData.siteUuid,
      type: this.TYPE,
    });

    if (!result.deletedCount) {
      return "No matching record found to delete";
    }
    await CRMModel.deleteOne({
      companyId: userData.companyUuid,
      createdById: userData.userUuid,
      type: this.TYPE,
    });
    return "App disconnected successfully";
  }

  public static async webhook(requestData: any): Promise<any> {
    try {

      const events = Array.isArray(requestData) ? requestData : [requestData];
      if (!events || events.length === 0) {
        return "No Pipedrive webhook events received.";
      }

      for (const event of events) {
        const { meta } = event;
        const action = meta?.action;
        const object = meta?.entity;

        const account = await CrmTokenModel.findOne({
          "tokenInfo.pipedriveUserId": Number(event.meta.user_id),
          type: this.TYPE,
        });

        if (!account) {
          Logger.warn(
            "PipeDrive Webhook",
            `data not found in hubspot tokens user id is ${event.meta.user_id}`,
          );
        }
        const hubspotSettings = await CRMModel.findOne(
          {
            companyId: account?.companyId,
            createdById: account?.userId,
            type: this.TYPE,
          },
          { settings: 1 },
          { lean: true },
        );

        return {
          success: true,
          contact: action == "delete" ? event.previous : event.data,
          account,
          subscriptionType: `${object}.${action}`,
          belongsTo: this.TYPE,
          settings: hubspotSettings?.settings || null,
        };
      }
    } catch (err: any) {
      console.error("PipeDriveRepository ~ webhook ~ err:", err);
      throw new HttpException(
        500,
        "Unexpected error occurred while processing Pipedrive webhook.",
      );
    }
  }

  public static async getCallLogs(
    phoneNumber: string,
    userData: IUser,
  ): Promise<any> {
    const accessToken = await this.getUserPipeDriveToken(userData?.userUuid);
    if (!accessToken) {
      throw new HttpException(400, "No Pipedrive Access Token Found for user.");
    }

    const baseUrl = process.env.PIPEDRIVE_BASE_URL;
    if (!baseUrl) {
      throw new HttpException(
        500,
        "PIPEDRIVE_BASE_URL is not set in environment variables.",
      );
    }

    const searchRes = await axios.get(`${baseUrl}persons/search`, {
      params: {
        term: phoneNumber,
        fields: "phone",
        exact_match: true,
      },
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    const items = searchRes.data?.data?.items || [];
    if (items.length === 0) {
      return [];
    }

    const personId = items[0].item.id;

    const activitiesRes = await axios.get(`${baseUrl}/activities`, {
      params: {
        type: "call",
        person_id: personId,
        done: 1,
        limit: 50,
        sort: "due_date DESC",
      },
      headers: { Authorization: `Bearer ${accessToken}` },
    });

    return activitiesRes.data?.data || [];
  }

  public static async attachCallRecordingToPipedrive(
    accessToken: string,
    callId: number,
    personId: number,
    recordingPath: string,
  ): Promise<any> {
    try {
      const maxFileSize = 50 * 1024 * 1024;
      const allowedExtensions = [".mp3", ".wav"];

      if (!fs.existsSync(recordingPath)) {
        throw new Error("Recording file not found");
      }

      const ext = path.extname(recordingPath).toLowerCase();
      if (!allowedExtensions.includes(ext)) {
        throw new Error("Only .mp3 or .wav files are allowed");
      }

      const fileStats = fs.statSync(recordingPath);
      if (fileStats.size > maxFileSize) {
        throw new Error("Recording exceeds 50MB limit");
      }

      const fileName = `call_recording_${callId}_${Date.now()}${ext}`;
      const form = new FormData();
      form.append("file", fs.createReadStream(recordingPath), fileName);
      form.append("activity_id", callId.toString());
      form.append("person_id", personId.toString());

      const response = await axios.post(
        "https://api.pipedrive.com/v1/files",
        form,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            ...form.getHeaders(),
          },
        },
      );

      return response.data;
    } finally {
      if (fs.existsSync(recordingPath)) {
        fs.unlinkSync(recordingPath);
      }
    }
  }

  private static throwAxiosError(error: any, fallbackMessage: string): never {
    if (axios.isAxiosError(error)) {
      throw new HttpException(
        error.response?.status || 500,
        `${fallbackMessage} ${JSON.stringify(error.response?.data || error.message)}`,
      );
    }

    throw new HttpException(500, error?.message || fallbackMessage);
  }
}
