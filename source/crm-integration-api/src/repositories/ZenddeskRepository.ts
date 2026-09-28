import axios, { Method } from "axios";
import { HttpException } from "@/exceptions/HttpException";
import { CrmTokenModel } from "@/models/CrmTokenModel";
import { CRMModel } from "@/models/CRMModel";
import { IUser } from "@/RequestWithUser";
import secret from "@/config/secret";

export class ZenddeskRepository {
  private static readonly TYPE = "ZENDESK";
  private static readonly DEFAULT_BASE_URL = "";
  private static readonly OAUTH_AUTHORIZE_ENDPOINT = "/oauth/authorizations/new";
  private static readonly OAUTH_TOKEN_ENDPOINT = "/oauth2/token";
  private static readonly DEFAULT_OAUTH_SCOPE = "read write";
  private static readonly DEFAULT_TOKEN_EXPIRY_SECONDS = 3600;
  private static readonly USER_AGENT =
    process.env.ZENDESK_USER_AGENT || "mycountrymobile-crm-integration/1.0";
  private static readonly REQUEST_TIMEOUT_MS = Number(
    process.env.ZENDESK_TIMEOUT_MS || 30000,
  );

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

  private static normalizeDomain(domain: string): string {
    if (!domain) {
      throw new HttpException(
        500,
        "Zendesk domain is required. Pass zenddesk_details.domain or set ZENDESK_DOMAIN.",
      );
    }

    const normalizedDomain = domain.replace(/\/+$/, "");
    return /^https?:\/\//i.test(normalizedDomain)
      ? normalizedDomain
      : `https://${normalizedDomain}`;
  }

  private static ensureUser(userData?: IUser): void {
    if (!userData?.userUuid || !userData?.companyUuid) {
      throw new HttpException(401, "Authenticated user context is required.");
    }
  }

  private static getCode(requestData: any): string {
    const code = requestData?.code;
    if (!code || typeof code !== "string") {
      throw new HttpException(400, "Authorization code is required.");
    }
    return code.trim();
  }

  private static getZenddeskCredentials(requestData: any = {}): {
    clientId: string;
    clientSecret: string;
    redirectUri: string;
    domain: string;
  } {
    const zenddeskDetails = requestData?.zenddesk_details || {};

    return {
      clientId: String(
        zenddeskDetails?.client_id || secret.ZENDESK_CLIENT_ID || "",
      ).trim(),
      clientSecret: String(
        zenddeskDetails?.client_secret || secret.ZENDESK_CLIENT_SECRET || "",
      ).trim(),
      redirectUri: String(
        requestData?.callback_url ||
          secret.ZENDESK_REDIRECT_URL ||
          secret.REDIRECT_URL ||
          "",
      ).trim(),
      domain: String(
        zenddeskDetails?.domain || secret.ZENDESK_DOMAIN || "",
      ).trim(),
    };
  }

  private static getRedirectUri(requestData?: any): string {
    const redirectUri = this.getZenddeskCredentials(requestData).redirectUri;

    if (!redirectUri) {
      throw new HttpException(
        500,
        "ZENDESK_REDIRECT_URL (or REDIRECT_URL) is required.",
      );
    }

    return redirectUri;
  }

  private static getOAuthCredentials(
    requestData: any = {},
    options?: { strict?: boolean },
  ): { clientId: string; clientSecret: string; domain: string } | null {
    const zenddeskCredentials = this.getZenddeskCredentials(requestData);
    const clientId = zenddeskCredentials.clientId;
    const clientSecret = zenddeskCredentials.clientSecret;
    const domain = this.normalizeDomain(zenddeskCredentials.domain);

    if (clientId && clientSecret) {
      return {
        clientId,
        clientSecret,
        domain,
      };
    }

    if (options?.strict === false) {
      return null;
    }

    throw new HttpException(
      500,
      "ZENDESK_CLIENT_ID and ZENDESK_CLIENT_SECRET are required.",
    );
  }

  private static buildBasicAuthHeader(
    clientId: string,
    clientSecret: string,
  ): string {
    const encoded = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
    return `Basic ${encoded}`;
  }

  private static isExpired(expiredAt: any): boolean {
    if (!expiredAt) {
      return false;
    }

    const parsed = new Date(expiredAt);
    if (Number.isNaN(parsed.getTime())) {
      return false;
    }

    return parsed <= new Date();
  }

  private static stripMetaFields(source: Record<string, any>): Record<string, any> {
    const sanitized = { ...source };
    [
      "accessToken",
      "access_token",
      "filters",
      "params",
      "query",
      "data",
      "id",
      "contactId",
      "contact_id",
      "zenddesk_details",
      "callback_url",
    ].forEach((key) => {
      delete sanitized[key];
    });

    return sanitized;
  }

  private static getRequestPayload(
    requestData: any,
    options?: { allowEmpty?: boolean },
  ): any {
    if (!this.isObject(requestData)) {
      throw new HttpException(400, "Request payload is required.");
    }

    const source = this.toObject(requestData);
    const payloadSource = this.isObject(source.data)
      ? this.toObject(source.data)
      : this.stripMetaFields(source);

    const payload = this.cleanUndefined(payloadSource);
    if (!options?.allowEmpty && Object.keys(payload).length === 0) {
      throw new HttpException(400, "Request payload is required.");
    }

    return { data: payload };
  }

  private static getRequestParams(requestData: any): Record<string, any> {
    if (!this.isObject(requestData)) {
      return {};
    }

    const source = this.toObject(requestData);
    const merged = {
      ...this.toObject(source.query),
      ...this.stripMetaFields(source),
      ...this.toObject(source.filters),
      ...this.toObject(source.params),
    };

    return this.cleanUndefined(merged);
  }

  private static getUpsertParams(requestData: any): Record<string, any> {
    if (!this.isObject(requestData)) {
      return {};
    }

    const source = this.toObject(requestData);
    const explicitFilters = this.cleanUndefined({
      ...this.toObject(source.query),
      ...this.toObject(source.filters),
      ...this.toObject(source.params),
    });

    if (Object.keys(explicitFilters).length > 0) {
      return explicitFilters;
    }

    // For backward compatibility, when body uses `data` wrapper and filters are
    // sent top-level, treat those top-level fields as upsert query params.
    if (this.isObject(source.data)) {
      return this.cleanUndefined(this.stripMetaFields(source));
    }

    return {};
  }

  private static getContactId(requestData: any): string {
    const id =
      requestData?.id ??
      requestData?.contactId ??
      requestData?.contact_id ??
      requestData?.data?.id;

    if (id === undefined || id === null || String(id).trim() === "") {
      throw new HttpException(400, "Contact id is required.");
    }

    return encodeURIComponent(String(id).trim());
  }

  private static getWebhookEvents(requestData: any): any[] {
    return (Array.isArray(requestData) ? requestData : [requestData]).reduce(
      (events: any[], item: any) => {
        if (Array.isArray(item?.events)) {
          events.push(...item.events);
          return events;
        }
        if (Array.isArray(item?.value)) {
          events.push(...item.value);
          return events;
        }
        if (this.isObject(item)) {
          events.push(item);
        }
        return events;
      },
      [],
    );
  }

  private static getWebhookEventName(event: any): string {
    const eventType = String(
      event?.type || event?.event || event?.action || event?.operation || "",
    ).trim();

    if (eventType.includes("user.deleted") || /delete/i.test(eventType)) {
      return "contact_deleted";
    }
    if (eventType.includes("user.created") || /create|add/i.test(eventType)) {
      return "contact_created";
    }
    if (eventType.includes("user.") || /update|change/i.test(eventType)) {
      return "contact_updated";
    }

    return eventType || "contact_updated";
  }

  private static getWebhookSource(event: any): Record<string, any> {
    return this.toObject(
      event?.detail || event?.contact || event?.user || event?.data || event,
    );
  }

  private static parseZendeskSubjectId(subject: any): string | null {
    const match = String(subject || "").match(/zen:user:(.+)$/);
    return match?.[1] || null;
  }

  private static splitName(name: any): { firstName: string; lastName: string } {
    const normalizedName = String(name || "").trim();
    if (!normalizedName) {
      return { firstName: "", lastName: "" };
    }

    const parts = normalizedName.split(/\s+/);
    return {
      firstName: parts.shift() || "",
      lastName: parts.join(" "),
    };
  }

  private static normalizeWebhookContact(event: any): any {
    const source = this.getWebhookSource(event);
    const currentName =
      event?.type === "zen:event-type:user.name_changed"
        ? event?.event?.current
        : null;
    const name = source?.name || source?.full_name || currentName || "";
    const splitName = this.splitName(name);
    const id =
      source?.id ||
      source?.contact_id ||
      source?.contactId ||
      source?.user_id ||
      source?.userId ||
      this.parseZendeskSubjectId(event?.subject);

    return this.cleanUndefined({
      id,
      contact_id: id,
      crmContactId: id,
      name,
      firstName: source?.firstName || source?.first_name || splitName.firstName,
      lastName: source?.lastName || source?.last_name || splitName.lastName,
      first_name: source?.first_name || source?.firstName || splitName.firstName,
      last_name: source?.last_name || source?.lastName || splitName.lastName,
      email:
        source?.email ||
        source?.primary_email ||
        event?.event?.identity?.value ||
        event?.event?.current?.value,
      phone:
        source?.phone ||
        source?.mobile ||
        source?.phone_number ||
        source?.mobile_phone,
      company:
        source?.company ||
        source?.company_name ||
        source?.organization ||
        source?.organization_name,
      organization_id: source?.organization_id,
      external_id: source?.external_id,
      role: source?.role,
      created_at: source?.created_at,
      updated_at: source?.updated_at,
    });
  }

  private static async getWebhookAccount(
    event: any,
    userData?: IUser,
  ): Promise<any | null> {
    if (userData?.userUuid && userData?.companyUuid) {
      const userAccount = await CrmTokenModel.findOne({
        userId: userData.userUuid,
        companyId: userData.companyUuid,
        type: this.TYPE,
      }).sort({ updatedAt: -1 });

      if (userAccount) {
        return userAccount;
      }
    }

    const accountId = event?.account_id || event?.accountId;
    if (!accountId) {
      return null;
    }

    const accountIdValues = [
      String(accountId),
      Number.isFinite(Number(accountId)) ? Number(accountId) : null,
    ].filter((value) => value !== null);

    return CrmTokenModel.findOne({
      type: this.TYPE,
      $or: [
        { "tokenInfo.account_id": { $in: accountIdValues } },
        { "tokenInfo.resource_owner_id": { $in: accountIdValues } },
      ],
    }).sort({ updatedAt: -1 });
  }

  private static async getAccessToken(
    userData: IUser,
    requestData: any,
  ): Promise<string> {
    const directToken = requestData?.accessToken || requestData?.access_token;
    if (directToken) {
      return String(directToken).trim();
    }

    // this.ensureUser(userData);

    // Newer records are expected to include company/site; keep a fallback for legacy docs.
    const tokenDoc = await CrmTokenModel.findOne({
      userId: "1"//userData.userUuid,
      // companyId: userData.companyUuid,
      // siteId: userData.siteUuid || null,
      // type: this.TYPE,
    }).sort({ updatedAt: -1 });

    const fallbackTokenDoc =
      tokenDoc ||
      (await CrmTokenModel.findOne({
        userId: userData.userUuid,
        type: this.TYPE,
      }).sort({ updatedAt: -1 }));

    // if (fallbackTokenDoc?.accessToken) {
    //   const expired = this.isExpired(fallbackTokenDoc.expiredAt);
    //   if (!expired) {
    //     return fallbackTokenDoc.accessToken;
    //   }

    //   const refreshed = await this.refreshAccessToken(fallbackTokenDoc);
    //   if (refreshed && fallbackTokenDoc.accessToken) {
    //     return fallbackTokenDoc.accessToken;
    //   }
    // }

    // if (process.env.ZENDESK_API_TOKEN || process.env.ZENDESK_SELL_API_TOKEN) {
    //   return String(
    //     process.env.ZENDESK_API_TOKEN || process.env.ZENDESK_SELL_API_TOKEN,
    //   ).trim();
    // }

    if (fallbackTokenDoc?.accessToken) {
      const zenddeskDetails = this.toObject(requestData?.zenddesk_details);
      const hasRequestDomain = Boolean(zenddeskDetails?.domain);
      if (
        this.isObject(requestData) &&
        !hasRequestDomain &&
        fallbackTokenDoc?.tokenInfo?.domain
      ) {
        requestData.zenddesk_details = {
          ...zenddeskDetails,
          domain: fallbackTokenDoc.tokenInfo.domain,
        };
      }
      return fallbackTokenDoc.accessToken;
    }

    throw new HttpException(404, "No Zendesk access token found for user.");
  }

  private static async exchangeOAuthToken(
    formData: Record<string, string>,
    requestData: any = {},
  ): Promise<any> {
    const credentials = this.getOAuthCredentials(requestData)!;
    const payload = new URLSearchParams();
    Object.keys(formData).forEach((key) => {
      payload.set(key, String(formData[key]));
    });

    payload.set("client_id", credentials.clientId);
    payload.set("client_secret", credentials.clientSecret);

    try {
      const response = await axios.post(
        `${credentials.domain}${this.OAUTH_TOKEN_ENDPOINT}`,
        payload.toString(),
        {
          timeout: this.REQUEST_TIMEOUT_MS,
          headers: {
            Accept: "application/json",
            "Content-Type": "application/x-www-form-urlencoded",
            Authorization: this.buildBasicAuthHeader(
              credentials.clientId,
              credentials.clientSecret,
            ),
            "User-Agent": this.USER_AGENT,
          },
        },
      );

      const tokenData = response.data || {};
      if (!tokenData?.access_token) {
        throw new HttpException(
          422,
          `Zendesk OAuth token error: ${JSON.stringify(tokenData)}`,
        );
      }

      return tokenData;
    } catch (error: any) {
      if (error instanceof HttpException) {
        throw error;
      }
      if (axios.isAxiosError(error)) {
        throw new HttpException(
          error.response?.status || 500,
          `Zendesk OAuth token error: ${JSON.stringify(error.response?.data || error.message)}`,
        );
      }
      throw new HttpException(
        500,
        error?.message || "Zendesk OAuth token exchange failed.",
      );
    }
  }

  private static async refreshAccessToken(
    tokenRecord: any,
    requestData: any = {},
  ): Promise<boolean> {
    if (!tokenRecord?.refreshToken) {
      return false;
    }

    const credentials = this.getOAuthCredentials(requestData, {
      strict: false,
    })!;
    if (!credentials) {
      return false;
    }

    try {
      const refreshed = await this.exchangeOAuthToken(
        {
          grant_type: "refresh_token",
          refresh_token: tokenRecord.refreshToken,
        },
        requestData,
      );

      tokenRecord.accessToken = refreshed.access_token;
      if (refreshed.refresh_token) {
        tokenRecord.refreshToken = refreshed.refresh_token;
      }

      const expiresInSec =
        Number(refreshed.expires_in) > 0
          ? Number(refreshed.expires_in)
          : this.DEFAULT_TOKEN_EXPIRY_SECONDS;
      tokenRecord.expiredAt = new Date(Date.now() + expiresInSec * 1000);
      tokenRecord.tokenInfo = {
        ...(tokenRecord.tokenInfo || {}),
        scope: refreshed.scope || tokenRecord?.tokenInfo?.scope || null,
        token_type:
          refreshed.token_type || tokenRecord?.tokenInfo?.token_type || null,
        refreshed_at: new Date().toISOString(),
      };

      await tokenRecord.save();
      return true;
    } catch {
      return false;
    }
  }

  private static async saveOAuthToken(
    userData: IUser,
    tokenResponse: any,
    metadata?: Record<string, any>,
  ): Promise<void> {
    const accessToken = tokenResponse?.access_token;
    if (!accessToken) {
      throw new HttpException(422, "Missing access token in Zendesk response.");
    }

    const filter = {
      userId: userData.userUuid,
      companyId: userData.companyUuid,
      siteId: userData.siteUuid || null,
      type: this.TYPE,
    };

    const existing = await CrmTokenModel.findOne(filter);
    const refreshToken = tokenResponse?.refresh_token || existing?.refreshToken || "";
    const expiresInSec =
      Number(tokenResponse?.expires_in) > 0
        ? Number(tokenResponse.expires_in)
        : this.DEFAULT_TOKEN_EXPIRY_SECONDS;

    const tokenInfo = this.cleanUndefined({
      ...(existing?.tokenInfo || {}),
      scope: tokenResponse?.scope || existing?.tokenInfo?.scope || null,
      token_type:
        tokenResponse?.token_type || existing?.tokenInfo?.token_type || null,
      account_id:
        tokenResponse?.account_id || existing?.tokenInfo?.account_id || null,
      resource_owner_id:
        tokenResponse?.resource_owner_id ||
        existing?.tokenInfo?.resource_owner_id ||
        null,
      redirect_uri:
        metadata?.redirect_uri || existing?.tokenInfo?.redirect_uri || null,
      domain: metadata?.domain || existing?.tokenInfo?.domain || null,
    });

    await CrmTokenModel.findOneAndUpdate(
      filter,
      {
        userId: userData.userUuid,
        companyId: userData.companyUuid,
        siteId: userData.siteUuid || null,
        domain: userData.domain || null,
        accessToken,
        refreshToken,
        expiredAt: new Date(Date.now() + expiresInSec * 1000),
        type: this.TYPE,
        tokenInfo,
      },
      {
        upsert: true,
        new: true,
      },
    );
  }

  public static async Auth(requestData: any, userData?: IUser): Promise<string> {
    void userData;
    const credentials = this.getOAuthCredentials(requestData);
    const redirectUri = this.getRedirectUri(requestData);
    const scope =
      String(requestData?.scope || process.env.ZENDESK_OAUTH_SCOPE || "").trim() ||
      this.DEFAULT_OAUTH_SCOPE;
    const state = String(requestData?.state || this.TYPE).trim() || this.TYPE;

    const params = new URLSearchParams({
      response_type: "code",
      client_id: credentials.clientId,
      redirect_uri: redirectUri,
      state,
    });

    if (scope) {
      params.set("scope", scope);
    }

    return `${credentials.domain}${this.OAUTH_AUTHORIZE_ENDPOINT}?${params.toString()}`;
  }

  public static async getToken(requestData: any, userData: IUser): Promise<any> {
    this.ensureUser(userData);

    const code = this.getCode(requestData);
    const redirectUri = this.getRedirectUri(requestData);
    const credentials = this.getOAuthCredentials(requestData);
    const tokenResponse = await this.exchangeOAuthToken(
      {
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
      },
      requestData,
    );

    await this.saveOAuthToken(userData, tokenResponse, {
      redirect_uri: redirectUri,
      domain: credentials.domain,
    });

    return tokenResponse;
  }

  private static async request(
    method: Method,
    endpoint: string,
    accessToken: string,
    data?: any,
    params?: any,
    requestData: any = {},
  ): Promise<any> {
    try {
      const credentials = this.getOAuthCredentials(requestData);
      const response = await axios({
        method,
        url: `${credentials.domain}${endpoint}`,
        timeout: this.REQUEST_TIMEOUT_MS,
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          Authorization: `Bearer ${accessToken}`,
          "User-Agent": this.USER_AGENT,
        },
        data,
        params,
      });

      if (response.status === 204) {
        return null;
      }

      return response.data || null;
    } catch (error: any) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status || 500;
        const message = error.response?.data || error.message;
        const serializedMessage =
          typeof message === "string" ? message : JSON.stringify(message);
        throw new HttpException(
          status,
          `Zendesk request failed: ${serializedMessage}`,
        );
      }

      throw new HttpException(500, error?.message || "Zendesk request failed.");
    }
  }

  public static async getContacts(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const accessToken = await this.getAccessToken(userData, requestData);
    const params = this.getRequestParams(requestData);
    return this.request(
      "GET",
      "/v2/contacts",
      accessToken,
      undefined,
      params,
      requestData,
    );
  }

  public static async createContact(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const accessToken = await this.getAccessToken(userData, requestData);
    const payload = this.getRequestPayload(requestData);
    return this.request(
      "POST",
      "/v2/contacts",
      accessToken,
      payload,
      undefined,
      requestData,
    );
  }

  public static async getContactById(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const accessToken = await this.getAccessToken(userData, requestData);
    const id = this.getContactId(requestData);
    return this.request(
      "GET",
      `/v2/contacts/${id}`,
      accessToken,
      undefined,
      undefined,
      requestData,
    );
  }

  public static async updateContact(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const accessToken = await this.getAccessToken(userData, requestData);
    const id = this.getContactId(requestData);
    const body = this.toObject(requestData);

    const payload = this.getRequestPayload(body, { allowEmpty: false });
    return this.request(
      "PUT",
      `/v2/contacts/${id}`,
      accessToken,
      payload,
      undefined,
      requestData,
    );
  }

  public static async deleteContact(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const accessToken = await this.getAccessToken(userData, requestData);
    const id = this.getContactId(requestData);

    // Zendesk returns 204 for successful delete; normalize response shape.
    await this.request(
      "DELETE",
      `/v2/contacts/${id}`,
      accessToken,
      undefined,
      undefined,
      requestData,
    );
    return { deleted: true, id };
  }

  public static async upsertContact(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const accessToken = await this.getAccessToken(userData, requestData);
    const params = this.getUpsertParams(requestData);
    const payload = this.getRequestPayload(requestData, { allowEmpty: false });

    if (Object.keys(params).length === 0) {
      throw new HttpException(
        400,
        "At least one upsert filter query parameter is required.",
      );
    }

    return this.request(
      "POST",
      "/v2/contacts/upsert",
      accessToken,
      payload,
      params,
      requestData,
    );
  }

  public static async webhook(
      requestData: any,
      userData?: IUser,
    ): Promise<any> {
      const events = this.getWebhookEvents(requestData);

      try {

        if (events.length === 0) {
          return {
            success: false,
            message: "No Zendesk webhook events received.",
            events,
            belongsTo: this.TYPE,
          };
        }

        const results: any[] = [];
        for (const event of events) {
          const subscriptionType = this.getWebhookEventName(event);
          const contact = this.normalizeWebhookContact(event);
          const account = await this.getWebhookAccount(event, userData);
          const zendeskSettings = account
            ? await CRMModel.findOne(
                {
                  companyId: account.companyId,
                  createdById: account.userId,
                  type: this.TYPE,
                },
                { settings: 1 },
                { lean: true },
              )
            : null;

          if (!account) {
            console.warn(
              "ZenddeskRepository ~ webhook ~ account not found:",
              {
                account_id: event?.account_id || event?.accountId || null,
                subject: event?.subject || null,
              },
            );
          }

          results.push({
            success: true,
            contact,
            account,
            event: subscriptionType,
            subscriptionType,
            rawContact: event,
            belongsTo: this.TYPE,
            settings: zendeskSettings?.settings || null,
          });
        }

        if (results.length === 1) {
          return {
            ...results[0],
            contacts: results[0]?.contact ? [results[0].contact] : [],
            events,
          };
        }

        const successfulResults = results.filter((result) => result.success);
        const contacts = successfulResults
          .map((result) => result.contact)
          .filter(Boolean);
        const subscriptionTypes = [
          ...new Set(
            successfulResults
              .map((result) => result.subscriptionType)
              .filter(Boolean),
          ),
        ];

        return {
          success: successfulResults.length > 0,
          contact: contacts[0] || null,
          contacts,
          event:
            subscriptionTypes.length === 1
              ? subscriptionTypes[0]
              : subscriptionTypes,
          subscriptionType:
            subscriptionTypes.length === 1
              ? subscriptionTypes[0]
              : subscriptionTypes,
          results,
          events,
          belongsTo: this.TYPE,
        };
      } catch (err: any) {
        console.error(
          "ZenddeskRepository ~ webhook ~ error:",
          err?.response?.data || err?.message || err,
        );
        throw new HttpException(
          500,
          "Unexpected error occurred while processing zenddesk webhook.",
        );
      }
    }
}

