import { HttpException } from "@/exceptions/HttpException";
import { CrmTokenModel } from "@/models/CrmTokenModel";
import { IUser } from "@/RequestWithUser";
import axios from "axios";
import secret from "@/config/secret";
import { createHash } from "crypto";
import { CRMModel } from "@/models/CRMModel";
import { Logger } from "@/utils/logger";

export class SalesforceRepository {
  private static readonly TYPE = "SALESFORCE";
  private static readonly DEFAULT_LOGIN_URL = "https://login.salesforce.com";
  private static readonly DEFAULT_API_VERSION = "v60.0";
  private static readonly DEFAULT_TOKEN_EXPIRY_SECONDS = 3600;

  private static getSalesforceCredentials(requestData: any = {}): {
    clientId: string;
    clientSecret: string;
    redirectUri: string;
  } {
    const salesforceDetails = requestData?.salesforce_details || {};

    return {
      clientId: String(
        salesforceDetails?.client_id || secret.SALESFORCE_CLIENT_ID || "",
      ).trim(),
      clientSecret: String(
        salesforceDetails?.client_secret ||
          secret.SALESFORCE_CLIENT_SECRET ||
          "",
      ).trim(),
      redirectUri: String(
        requestData?.callback_url ||
          secret.SALESFORCE_REDIRECT_URL ||
          secret.REDIRECT_URL ||
          "",
      ).trim(),
    };
  }

  public static async AuthLegacy(requestData: any): Promise<string> {
    const salesforceCredentials = this.getSalesforceCredentials(requestData);
    const clientId = salesforceCredentials.clientId;
    const redirectUri = salesforceCredentials.redirectUri;
    if (!clientId || !redirectUri) {
      throw new HttpException(
        500,
        "SALESFORCE_CLIENT_ID and SALESFORCE_REDIRECT_URL/REDIRECT_URL are required.",
      );
    }

    const params = new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: redirectUri,
      state: this.TYPE,
      prompt: "consent",
      scope: "api refresh_token offline_access",
    });

    const codeVerifier = (process.env.SALESFORCE_CODE_VERIFIER || "").trim();
    if (codeVerifier) {
      this.validateCodeVerifier(codeVerifier);
      params.set("code_challenge", this.getCodeChallenge(codeVerifier));
      params.set("code_challenge_method", "S256");
    }

    return `https://login.salesforce.com/services/oauth2/authorize?${params.toString()}`;
  }

  public static async Auth(requestData: any = {}): Promise<string> {
    const salesforceCredentials = this.getSalesforceCredentials(requestData);
    const clientId = salesforceCredentials.clientId;
    const redirectUri = salesforceCredentials.redirectUri;

    if (!clientId || !redirectUri) {
      throw new HttpException(
        500,
        "SALESFORCE_CLIENT_ID and SALESFORCE_REDIRECT_URL/REDIRECT_URL are required.",
      );
    }

    const params = new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: redirectUri,
      state: this.TYPE,
      prompt: "consent",
      scope: "api refresh_token offline_access",
    });

    return `https://login.salesforce.com/services/oauth2/authorize?${params.toString()}`;
  }

  public static async getTokenLgacy(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const code = requestData.code;

    const tokenResponse = await this.exchangeCodeForToken(code, requestData);
    await this.saveTokenRecord(tokenResponse, userData);

    const identity = await this.fetchIdentity(
      tokenResponse.access_token,
      tokenResponse.id,
    );
    return {
      ...tokenResponse,
      identity,
    };
  }

  public static async getSalesforceToken(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    let { code } = requestData;
    if (!code) {
      throw new HttpException(400, "Authorization code is required.");
    }
    const tokenUrl: string =
      "https://login.salesforce.com/services/oauth2/token";
    const type = "SALESFORCE";

    const salesforceCredentials = this.getSalesforceCredentials(requestData);
    if (
      !salesforceCredentials.clientId ||
      !salesforceCredentials.clientSecret ||
      !salesforceCredentials.redirectUri
    ) {
      throw new HttpException(
        500,
        "SALESFORCE_CLIENT_ID, SALESFORCE_CLIENT_SECRET and SALESFORCE_REDIRECT_URL/REDIRECT_URL are required.",
      );
    }

    const data = {
      grant_type: "authorization_code",
      client_id: salesforceCredentials.clientId,
      client_secret: salesforceCredentials.clientSecret,
      redirect_uri: salesforceCredentials.redirectUri,
      code: decodeURIComponent(code),
    };

    const response = await axios.post(tokenUrl, data, {
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
    });

    if (response.data?.error) {
      return `OAuth token error: ${response.data.error}`;
    }

    const identityPath = String(response.data?.id || "").trim();
    const parsedIdentity = this.parseSalesforceIdentityPath(identityPath);
    const salesforceUserId = parsedIdentity.userId;
    const salesforceOrgId = parsedIdentity.organizationId;

    await this.logSalesforceOrganizationDetails({
      accessToken: response.data?.access_token,
      instanceUrl: response.data?.instance_url,
      identityPath,
      salesforceOrgId,
      salesforceUserId,
    });

    const tokenData = {
      ...response.data,
      id: salesforceUserId || response.data?.id || null,
      id_path: identityPath || null,
    };

    const {
      access_token,
      refresh_token,
      instance_url,
      id,
      id_path,
      issued_at,
      signature,
    } = tokenData;

    const expires_in = 3600; // Salesforce tokens are valid for 1 hour
    const expires_at = new Date(Date.now() + expires_in * 1000);

    // Save to DB (update or create)
    await CrmTokenModel.findOneAndUpdate(
      {
        userId: userData?.userUuid,
        type,
        companyId: userData?.companyUuid,
        siteId: userData?.siteUuid,
      },
      {
        accessToken: access_token,
        refreshToken: refresh_token,
        expiredAt: expires_at,
        type,
        tokenInfo: {
          instance_url,
          id,
          id_path,
          issued_at,
          signature,
        },
        domain: userData.domain,
      },
      { upsert: true, new: true },
    );

    return tokenData;
  }

  public static async callback(
    requestData: any,
    userData?: IUser,
  ): Promise<any> {
    const code = requestData?.code;
    const tokenResponse = await this.exchangeCodeForToken(code, requestData);

    if (userData?.userUuid && userData?.companyUuid) {
      await this.saveTokenRecord(tokenResponse, userData);
    }

    const identity = await this.fetchIdentity(
      tokenResponse.access_token,
      tokenResponse.id,
    );
    return {
      ...tokenResponse,
      identity,
    };
  }

  public static async createContact(
    requestData: any,
    userData?: IUser,
  ): Promise<any> {
    const payload = this.resolveContactPayload(requestData);
    if (!payload.LastName) {
      throw new HttpException(
        400,
        "LastName is required to create Salesforce contact.",
      );
    }

    const result = await this.runWithResolvedConnection(
      requestData,
      userData,
      async (connection) => {
        const response = await axios.post(
          `${connection.instanceUrl}/services/data/${connection.apiVersion}/sobjects/Contact`,
          payload,
          {
            headers: this.salesforceHeaders(connection.accessToken),
          },
        );
        return response.data;
      },
    );


    return {
      success: Boolean(result?.success),
      id: result?.id || null,
      errors: result?.errors || [],
    };
  }

  public static async updateContact(
    requestData: any,
    userData?: IUser,
  ): Promise<any> {
    const contactId = this.resolveContactId(requestData);
    const payload = this.resolveContactPayload(requestData);

    if (Object.keys(payload).length === 0) {
      throw new HttpException(400, "At least one contact field is required.");
    }

    await this.runWithResolvedConnection(
      requestData,
      userData,
      async (connection) => {
        await axios.patch(
          `${connection.instanceUrl}/services/data/${connection.apiVersion}/sobjects/Contact/${encodeURIComponent(contactId)}`,
          payload,
          {
            headers: this.salesforceHeaders(connection.accessToken),
          },
        );
        return true;
      },
    );

    return {
      success: true,
      id: contactId,
      updated: true,
    };
  }

  public static async getContact(
    requestData: any,
    userData?: IUser,
  ): Promise<any> {
    const contactId = this.resolveContactId(requestData);

    return this.runWithResolvedConnection(
      requestData,
      userData,
      async (connection) => {
        const response = await axios.get(
          `${connection.instanceUrl}/services/data/${connection.apiVersion}/sobjects/Contact/${encodeURIComponent(String(contactId))}`,
          {
            headers: this.salesforceHeaders(connection.accessToken),
          },
        );
        return response.data;
      },
    );
  }

  public static async listContacts(
    requestData: any,
    userData?: IUser,
  ): Promise<any> {
    const limit = Math.min(Math.max(Number(requestData?.limit) || 50, 1), 200);
    const nextRecordsUrl =
      requestData?.nextRecordsUrl || requestData?.next_records_url;

    const filters: string[] = [];
    if (requestData?.email) {
      filters.push(`Email = '${this.escapeSOQL(String(requestData.email))}'`);
    }
    if (requestData?.phone) {
      filters.push(`Phone = '${this.escapeSOQL(String(requestData.phone))}'`);
    }
    if (requestData?.lastName) {
      filters.push(
        `LastName = '${this.escapeSOQL(String(requestData.lastName))}'`,
      );
    }
    if (requestData?.firstName) {
      filters.push(
        `FirstName = '${this.escapeSOQL(String(requestData.firstName))}'`,
      );
    }

    return this.runWithResolvedConnection(
      requestData,
      userData,
      async (connection) => {
        if (nextRecordsUrl) {
          const nextPath = String(nextRecordsUrl).trim();
          const normalizedPath = nextPath.startsWith("/")
            ? nextPath
            : `/${nextPath}`;
          const response = await axios.get(
            `${connection.instanceUrl}${normalizedPath}`,
            {
              headers: this.salesforceHeaders(connection.accessToken),
            },
          );
          return this.normalizeContactListResponse(response.data);
        }

        const whereClause = filters.length
          ? `WHERE ${filters.join(" AND ")}`
          : "";
        const query = `
                SELECT Id, FirstName, LastName, Email, Phone, AccountId, Title, Department, MailingCity, MailingCountry, CreatedDate, LastModifiedDate
                FROM Contact
                ${whereClause}
                ORDER BY LastModifiedDate DESC
                LIMIT ${limit}
            `
          .replace(/\s+/g, " ")
          .trim();

        const response = await axios.get(
          `${connection.instanceUrl}/services/data/${connection.apiVersion}/query`,
          {
            headers: this.salesforceHeaders(connection.accessToken),
            params: { q: query },
          },
        );

        return this.normalizeContactListResponse(response.data);
      },
    );
  }

  public static async removeContact(
    requestData: any,
    userData?: IUser,
  ): Promise<any> {
    const contactId = this.resolveContactId(requestData);

    await this.runWithResolvedConnection(
      requestData,
      userData,
      async (connection) => {
        await axios.delete(
          `${connection.instanceUrl}/services/data/${connection.apiVersion}/sobjects/Contact/${encodeURIComponent(String(contactId))}`,
          {
            headers: this.salesforceHeaders(connection.accessToken),
          },
        );
        return true;
      },
    );

    return {
      id: String(contactId),
      deleted: true,
    };
  }

  public static async searchContact(
    requestData: any,
    userData?: IUser,
  ): Promise<any> {
    const contactId =
      requestData?.crmContactId ||
      requestData?.id ||
      requestData?.contact_id ||
      requestData?.contactId;
    if (contactId) {
      return this.getContact(requestData, userData);
    }

    return this.listContacts(requestData, userData);
  }

  public static async accountDetail(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const tokenRecord = await this.getUserSalesforceRecord(
      userData.userUuid,
      requestData,
    );
    if (!tokenRecord) {
      throw new HttpException(
        404,
        "Salesforce is not connected for this user.",
      );
    }

    return this.runWithActiveConnection(requestData, userData, async (connection) => {
      const [identity, me] = await Promise.all([
        this.fetchIdentity(
          connection.accessToken,
          tokenRecord?.tokenInfo?.id_path || tokenRecord?.tokenInfo?.id,
        ),
        // axios.get(
        //     `${connection.instanceUrl}/services/data/${connection.apiVersion}/chatter/users/me`,
        //     {
        //         headers: this.salesforceHeaders(connection.accessToken),
        //     },
        // ),
        await axios.get(
          `${process.env.SALESFORCE_LOGIN_URL}/services/oauth2/userinfo`,
          {
            headers: {
              Authorization: `Bearer ${connection.accessToken}`,
            },
          },
        ),
      ]);

      const connectedAppOwner = await this.fetchConnectedAppOwnerDetails(
        connection.accessToken,
        connection.instanceUrl,
        requestData?.salesforce_details?.client_id ||
          requestData?.clientId ||
          requestData?.client_id,
      );


      return {
        identity,
        user: me.data,
        email: me?.data?.email,
        instance_url: connection.instanceUrl,
        connectedAppOwner,
      };
    });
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
      userId: userData.userUuid,
      companyId: userData.companyUuid,
      siteId: userData.siteUuid || "",
      type: this.TYPE,
    });

    if (!result.deletedCount) {
      return "No Salesforce integration found to disconnect.";
    }
    await CRMModel.deleteOne({
      companyId: userData.companyUuid,
      createdById: userData.userUuid,
      type: this.TYPE,
    });
    return "Salesforce app disconnected successfully.";
  }

  public static async getUserSalesforceToken(
    userId: string,
    requestData: any = {},
  ): Promise<string | null> {
    const record = await this.getUserSalesforceRecord(userId, requestData);
    return record?.accessToken || null;
  }

  public static async createCallLog(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const callData = requestData?.callData || requestData || {};
    const phone = String(callData?.phone || callData?.value || "").trim();
    if (!phone) {
      throw new HttpException(400, "phone is required in requestData.");
    }

    const direction =
      String(callData?.direction || "Outbound").toLowerCase() === "inbound"
        ? "Inbound"
        : "Outbound";
    const status = String(callData?.status || "UNKNOWN").trim();
    const didNumber = String(callData?.didNumber || "").trim();
    const durationSeconds = Number(
      callData?.billsec ?? callData?.duration ?? 0,
    );

    const rawTime = String(callData?.time || "").trim();
    const callDateTime = rawTime
      ? new Date(rawTime.replace(" ", "T"))
      : new Date();
    const validCallDate = Number.isNaN(callDateTime.getTime())
      ? new Date()
      : callDateTime;
    const activityDate = validCallDate.toISOString().slice(0, 10);

    return this.runWithResolvedConnection(
      requestData,
      userData,
      async (connection) => {

        const queryUrl = `${connection.instanceUrl}/services/data/${connection.apiVersion}/query`;
        const headers = this.salesforceHeaders(connection.accessToken);


        let whoId: string | null = null;
        const safePhone = this.escapeSOQL(phone);

        try {
          const contactQuery = `SELECT Id FROM Contact WHERE Phone = '${safePhone}' OR MobilePhone = '${safePhone}' ORDER BY LastModifiedDate DESC LIMIT 1`;
          const contactResponse = await axios.get(queryUrl, {
            headers,
            params: { q: contactQuery },
          });
          whoId = contactResponse?.data?.records?.[0]?.Id || null;
        } catch (_error) {
          whoId = null;
        }

        if (!whoId) {
          try {
            const leadQuery = `SELECT Id FROM Lead WHERE Phone = '${safePhone}' OR MobilePhone = '${safePhone}' ORDER BY LastModifiedDate DESC LIMIT 1`;
            const leadResponse = await axios.get(queryUrl, {
              headers,
              params: { q: leadQuery },
            });
            whoId = leadResponse?.data?.records?.[0]?.Id || null;
          } catch (_error) {
            whoId = null;
          }
        }

        const taskPayload = this.cleanUndefined({
          Subject: `${direction} Call - ${phone}`,
          Status:
            status.toUpperCase() === "ANSWERED" ||
            status.toUpperCase() === "COMPLETED"
              ? "Completed"
              : "Not Started",
          Priority: "Normal",
          ActivityDate: activityDate,
          Description: `Status: ${status}\nDirection: ${direction}\nPhone: ${phone}\nDID Number: ${didNumber}\nExtension: ${callData?.extension || ""}\nDuration: ${durationSeconds}\nTime: ${rawTime || validCallDate.toISOString()}\nCall UUID: ${callData?.callID || ""}\nSIP Call ID: ${callData?.sipcallID || ""}`,
          WhoId: whoId || undefined,
          Type: "Call",
          CallType: direction,
          CallDurationInSeconds: Number.isFinite(durationSeconds)
            ? durationSeconds
            : 0,
          CallDisposition: status,
        });

        let createResponse: any;
        try {
          createResponse = await axios.post(
            `${connection.instanceUrl}/services/data/${connection.apiVersion}/sobjects/Task`,
            taskPayload,
            { headers },
          );
        } catch (error: any) {
          const apiErrors = Array.isArray(error?.response?.data)
            ? error.response.data
            : [];
          const firstError = apiErrors?.[0] || {};
          const code = String(firstError?.errorCode || "");

          const canFallback =
            code === "INVALID_FIELD" ||
            code === "INVALID_OR_NULL_FOR_RESTRICTED_PICKLIST" ||
            code === "FIELD_INTEGRITY_EXCEPTION";

          if (!canFallback) {
            this.throwAxiosError(error, "Salesforce create call log failed.");
          }

          const fallbackPayload = this.cleanUndefined({
            Subject: taskPayload.Subject,
            Status: taskPayload.Status,
            Priority: taskPayload.Priority,
            ActivityDate: taskPayload.ActivityDate,
            Description: taskPayload.Description,
            WhoId: taskPayload.WhoId,
          });

          createResponse = await axios.post(
            `${connection.instanceUrl}/services/data/${connection.apiVersion}/sobjects/Task`,
            fallbackPayload,
            { headers },
          );
        }

        const result = {
          success: Boolean(createResponse?.data?.success),
          id: createResponse?.data?.id || null,
          errors: createResponse?.data?.errors || [],
          whoId,
        };

        return result;
      },
    );
  }

  public static async webhook(requestData: any): Promise<any> {
    const account = await CrmTokenModel.findOne({
      "tokenInfo.id": requestData?.owner_id,
      type: this.TYPE,
    });

    const salesforceSettings = await CRMModel.findOne(
      {
        companyId: account?.companyId,
        createdById: account?.userId,
        type: this.TYPE,
      },
      { settings: 1 },
      { lean: true },
    );

    if (requestData?.event == "contact_deleted") {
      return {
        success: true,
        contact: { id: requestData?.contact_id },
        account,
        subscriptionType: requestData?.event,
        belongsTo: this.TYPE,
        settings: salesforceSettings?.settings || null,
      };
    }

    return {
      success: true,
      contact: {
        id: requestData?.contact_id,
        first_name: requestData?.first_name,
        last_name: requestData?.last_name,
        phone: requestData?.phone || requestData?.mobile,
        email: requestData?.email,
      },
      account,
      subscriptionType: requestData?.event,
      belongsTo: this.TYPE,
      settings: salesforceSettings?.settings || null,
    };
  }

  /**
   * Backend-driven replacement for the Apex-trigger webhook: polls every connected
   * Salesforce org for Contacts modified since that org's last successful sync and
   * feeds each one into the same webhook() handler used for inbound callouts.
   */
  public static async pollAllOrgs(): Promise<void> {
    const orgs = await CrmTokenModel.find({ type: this.TYPE });
    Logger.info(
      "SalesforcePollingJob",
      `Starting poll cycle for ${orgs.length} connected Salesforce org(s).`,
    );

    for (const record of orgs) {
      const orgLabel = `userId=${record.userId} companyId=${record.companyId}`;
      try {
        await this.pollOrgContacts(record);
      } catch (error: any) {
        const errorMessage =
          error?.response?.data ? JSON.stringify(error.response.data) : error?.message || error;
        Logger.error(
          "SalesforcePollingJob",
          `Skipping org (${orgLabel}) after unexpected error: ${errorMessage}`,
        );
      }
    }
  }

  private static async pollOrgContacts(record: any): Promise<void> {
    const orgLabel = `userId=${record.userId} companyId=${record.companyId}`;
    const now = new Date();

    if (record.expiredAt && new Date(record.expiredAt) <= now) {
      if (!record.refreshToken) {
        Logger.warn(
          "SalesforcePollingJob",
          `Skipping org (${orgLabel}): access token expired and no refresh token is stored. Customer needs to reconnect.`,
        );
        return;
      }
      try {
        await this.refreshAccessToken(record, {});
      } catch (error: any) {
        Logger.error(
          "SalesforcePollingJob",
          `Skipping org (${orgLabel}): token refresh failed - ${error?.message || error}`,
        );
        return;
      }
    }

    const instanceUrl = record?.tokenInfo?.instance_url;
    if (!instanceUrl) {
      Logger.warn(
        "SalesforcePollingJob",
        `Skipping org (${orgLabel}): no instance_url stored on the token record.`,
      );
      return;
    }

    const sinceDate: Date = record.lastSyncedAt || record.createdAt || new Date(0);
    // Salesforce SOQL datetime literals must not include milliseconds or quotes.
    const sinceLiteral = sinceDate.toISOString().split(".")[0] + "Z";
    const apiVersion = this.getApiVersion();
    const headers = this.salesforceHeaders(record.accessToken);
    const query = `SELECT Id, FirstName, LastName, Email, Phone, LastModifiedDate FROM Contact WHERE LastModifiedDate > ${sinceLiteral} ORDER BY LastModifiedDate ASC`
      .replace(/\s+/g, " ")
      .trim();

    let nextUrl: string | null = `${instanceUrl}/services/data/${apiVersion}/query`;
    let nextParams: Record<string, string> | undefined = { q: query };
    let totalFound = 0;
    let processedCount = 0;
    let errorCount = 0;
    let maxLastModified: Date | null = null;

    try {
      while (nextUrl) {
        const response: any = await axios.get(nextUrl, {
          headers,
          params: nextParams,
        });
        const records: any[] = Array.isArray(response.data?.records)
          ? response.data.records
          : [];
        totalFound += records.length;

        for (const contact of records) {
          try {
            // Forward to the same public endpoint the Apex-trigger callout used to hit,
            // so the full downstream chain (contacts2WaySync gate -> ContactApiService ->
            // TenantApiService) runs exactly as it does for a real inbound webhook.
            // Calling SalesforceRepository.webhook() in-process would skip all of that,
            // since it only looks up account/settings and never persists the contact.
            await axios.post(this.getMainApiWebhookUrl(), {
              owner_id: record?.tokenInfo?.id,
              event: "contact_synced",
              contact_id: contact.Id,
              first_name: contact.FirstName,
              last_name: contact.LastName,
              phone: contact.Phone,
              email: contact.Email,
            });
            processedCount += 1;
          } catch (contactError: any) {
            errorCount += 1;
            Logger.error(
              "SalesforcePollingJob",
              `Org (${orgLabel}): failed to process contact ${contact?.Id}: ${contactError?.message || contactError}`,
            );
          }

          const modifiedDate = contact?.LastModifiedDate
            ? new Date(contact.LastModifiedDate)
            : null;
          if (
            modifiedDate &&
            !Number.isNaN(modifiedDate.getTime()) &&
            (!maxLastModified || modifiedDate > maxLastModified)
          ) {
            maxLastModified = modifiedDate;
          }
        }

        if (!response.data?.done && response.data?.nextRecordsUrl) {
          const nextPath = String(response.data.nextRecordsUrl);
          nextUrl = `${instanceUrl}${nextPath.startsWith("/") ? nextPath : `/${nextPath}`}`;
          nextParams = undefined;
        } else {
          nextUrl = null;
        }
      }
    } catch (error: any) {
      const errorMessage = axios.isAxiosError(error)
        ? JSON.stringify(error.response?.data || error.message)
        : error?.message || error;
      Logger.error(
        "SalesforcePollingJob",
        `Org (${orgLabel}): Salesforce query failed - ${errorMessage}`,
      );
      return;
    }

    record.lastSyncedAt = maxLastModified || now;
    await record.save();

    Logger.info(
      "SalesforcePollingJob",
      `Org (${orgLabel}): found ${totalFound} contact(s), processed ${processedCount}, errors ${errorCount}. lastSyncedAt -> ${record.lastSyncedAt.toISOString()}.`,
    );
  }

  private static async runWithActiveConnection<T>(
    requestData: any,
    userData: IUser,
    handler: (connection: {
      accessToken: string;
      instanceUrl: string;
      apiVersion: string;
    }) => Promise<T>,
  ): Promise<T> {
    let connection = await this.getActiveConnection(userData, requestData);

    try {
      return await handler(connection);
    } catch (error: any) {
      if (!this.isInvalidSessionError(error)) {
        this.throwAxiosError(error, "Salesforce API request failed.");
      }

      const tokenRecord = await this.getUserSalesforceRecord(
        userData.userUuid,
        requestData,
      );
      if (!tokenRecord) {
        throw new HttpException(
          404,
          "Salesforce is not connected for this user.",
        );
      }

      await this.refreshAccessToken(tokenRecord, requestData);
      connection = {
        accessToken: tokenRecord.accessToken,
        instanceUrl: tokenRecord?.tokenInfo?.instance_url,
        apiVersion: this.getApiVersion(),
      };

      if (!connection.instanceUrl) {
        throw new HttpException(
          500,
          "Salesforce instance URL is missing in saved token.",
        );
      }

      try {
        return await handler(connection);
      } catch (retryError: any) {
        this.throwAxiosError(retryError, "Salesforce API request failed.");
      }
    }
  }

  private static async runWithResolvedConnection<T>(
    requestData: any,
    userData: IUser | undefined,
    handler: (connection: {
      accessToken: string;
      instanceUrl: string;
      apiVersion: string;
    }) => Promise<T>,
  ): Promise<T> {
    const directConnection = this.resolveDirectConnection(requestData);
    if (directConnection) {
      try {
        return await handler(directConnection);
      } catch (error: any) {
        this.throwAxiosError(error, "Salesforce API request failed.");
      }
    }

    if (!userData?.userUuid || !userData?.companyUuid) {
      throw new HttpException(
        401,
        "Authenticated user context is required. If CRMAuth is disabled, pass access_token and instance_url in request body.",
      );
    }

    return this.runWithActiveConnection(requestData, userData, handler);
  }

  private static async getActiveConnection(
    userData: IUser,
    requestData: any = {},
  ): Promise<{ accessToken: string; instanceUrl: string; apiVersion: string }> {
    const tokenRecord = await this.getUserSalesforceRecord(
      userData?.userUuid,
      requestData,
    );
    if (!tokenRecord) {
      throw new HttpException(
        404,
        "Salesforce is not connected for this user.",
      );
    }

    const instanceUrl = tokenRecord?.tokenInfo?.instance_url;
    if (!instanceUrl) {
      throw new HttpException(
        500,
        "Salesforce instance URL is missing in saved token.",
      );
    }

    return {
      accessToken: tokenRecord.accessToken,
      instanceUrl,
      apiVersion: this.getApiVersion(),
    };
  }

  private static async getUserSalesforceRecord(
    userId: string,
    requestData: any = {},
  ): Promise<any | null> {
    const record = await CrmTokenModel.findOne({
      userId,
      type: this.TYPE,
    });

    if (!record) {
      return null;
    }

    const now = new Date();
    if (
      record.expiredAt &&
      new Date(record.expiredAt) <= now &&
      record.refreshToken
    ) {
      await this.refreshAccessToken(record, requestData);
    }

    return record;
  }

  private static async exchangeCodeForToken(
    code: string,
    requestData: any = {},
  ): Promise<any> {
    const salesforceCredentials = this.getSalesforceCredentials(requestData);
    const clientId = salesforceCredentials.clientId;
    const clientSecret = salesforceCredentials.clientSecret;
    const redirectUri = salesforceCredentials.redirectUri;

    if (!clientId || !clientSecret || !redirectUri) {
      throw new HttpException(
        500,
        "SALESFORCE_CLIENT_ID, SALESFORCE_CLIENT_SECRET and SALESFORCE_REDIRECT_URL/REDIRECT_URL are required.",
      );
    }

    const params = new URLSearchParams({
      grant_type: "authorization_code",
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      code,
    });

    const codeVerifier = (process.env.SALESFORCE_CODE_VERIFIER || "").trim();
    if (codeVerifier) {
      this.validateCodeVerifier(codeVerifier);
      params.set("code_verifier", codeVerifier);
    }

    try {
      const response = await axios.post(
        `https://login.salesforce.com/services/oauth2/token`,
        params.toString(),
        {
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
          },
        },
      );

      if (!response.data?.access_token) {
        throw new HttpException(
          422,
          `Salesforce OAuth token error: ${JSON.stringify(response.data)}`,
        );
      }

      return response.data;
    } catch (error: any) {
      this.throwAxiosError(error, "Salesforce token exchange failed.");
    }
  }

  private static async refreshAccessToken(
    record: any,
    requestData: any = {},
  ): Promise<void> {
    if (!record?.refreshToken) {
      throw new HttpException(
        400,
        "Salesforce refresh token is missing. Reconnect Salesforce.",
      );
    }

    const salesforceCredentials = this.getSalesforceCredentials(requestData);
    const clientId = salesforceCredentials.clientId;
    const clientSecret = salesforceCredentials.clientSecret;
    if (!clientId || !clientSecret) {
      throw new HttpException(
        500,
        "SALESFORCE_CLIENT_ID and SALESFORCE_CLIENT_SECRET are required.",
      );
    }

    const params = new URLSearchParams({
      grant_type: "refresh_token",
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: record.refreshToken,
    });

    try {
      const response = await axios.post(
        `https://login.salesforce.com/services/oauth2/token`,
        params.toString(),
        {
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
          },
        },
      );

      const tokenData = response.data || {};
      if (!tokenData.access_token) {
        throw new HttpException(
          422,
          `Salesforce refresh token error: ${JSON.stringify(tokenData)}`,
        );
      }

      const expiresInSec =
        Number(tokenData.expires_in) > 0
          ? Number(tokenData.expires_in)
          : this.DEFAULT_TOKEN_EXPIRY_SECONDS;

      record.accessToken = tokenData.access_token;
      if (tokenData.refresh_token) {
        record.refreshToken = tokenData.refresh_token;
      }
      record.expiredAt = new Date(Date.now() + expiresInSec * 1000);
      record.type = this.TYPE;
      record.tokenInfo = {
        ...(record.tokenInfo || {}),
        instance_url: tokenData.instance_url || record?.tokenInfo?.instance_url,
        id: tokenData.id || record?.tokenInfo?.id,
        issued_at: tokenData.issued_at || record?.tokenInfo?.issued_at,
        signature: tokenData.signature || record?.tokenInfo?.signature,
        token_type: tokenData.token_type || record?.tokenInfo?.token_type,
        scope: tokenData.scope || record?.tokenInfo?.scope,
      };

      await record.save();
    } catch (error: any) {
      this.throwAxiosError(error, "Salesforce token refresh failed.");
    }
  }

  private static async saveTokenRecord(
    tokenResponse: any,
    userData: IUser,
  ): Promise<void> {
    const accessToken = tokenResponse?.access_token;
    if (!accessToken) {
      throw new HttpException(
        422,
        "Salesforce access token missing in oauth response.",
      );
    }

    const filter = {
      userId: userData.userUuid,
      companyId: userData.companyUuid,
      siteId: userData.siteUuid || null,
      type: this.TYPE,
    };

    const existing = await CrmTokenModel.findOne(filter);
    const refreshToken =
      tokenResponse?.refresh_token || existing?.refreshToken || "";
    const expiresInSec =
      Number(tokenResponse?.expires_in) > 0
        ? Number(tokenResponse.expires_in)
        : this.DEFAULT_TOKEN_EXPIRY_SECONDS;
    const parsedIdentity = this.parseSalesforceIdentityPath(tokenResponse?.id);

    await this.logSalesforceOrganizationDetails({
      accessToken,
      instanceUrl:
        tokenResponse?.instance_url || existing?.tokenInfo?.instance_url,
      identityPath: tokenResponse?.id,
      salesforceOrgId: parsedIdentity.organizationId,
      salesforceUserId: parsedIdentity.userId,
    });

    const tokenInfo = this.cleanUndefined({
      instance_url:
        tokenResponse?.instance_url || existing?.tokenInfo?.instance_url,
      id: tokenResponse?.id || existing?.tokenInfo?.id,
      issued_at: tokenResponse?.issued_at || existing?.tokenInfo?.issued_at,
      signature: tokenResponse?.signature || existing?.tokenInfo?.signature,
      token_type: tokenResponse?.token_type || existing?.tokenInfo?.token_type,
      scope: tokenResponse?.scope || existing?.tokenInfo?.scope,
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

  private static resolveContactPayload(requestData: any): Record<string, any> {
    const data = requestData?.data || requestData?.contact || requestData || {};

    const payload = this.cleanUndefined({
      FirstName:
        data?.FirstName ??
        data?.firstName ??
        data?.first_name ??
        data?.name?.first ??
        requestData?.name?.first,
      LastName:
        data?.LastName ??
        data?.lastName ??
        data?.last_name ??
        data?.name?.last ??
        requestData?.name?.last,
      Email: data?.Email ?? data?.email ?? requestData?.contact?.email,
      Phone: data?.Phone ?? data?.phone,
      Title: data?.Title ?? data?.title,
      Department:
        data?.Department ??
        data?.department ??
        data?.company ??
        data?.profile?.company ??
        requestData?.profile?.company,
      AccountId: data?.AccountId ?? data?.accountId,
      MailingStreet: data?.MailingStreet ?? data?.mailingStreet,
      MailingCity: data?.MailingCity ?? data?.mailingCity,
      MailingState: data?.MailingState ?? data?.mailingState,
      MailingPostalCode: data?.MailingPostalCode ?? data?.mailingPostalCode,
      MailingCountry: data?.MailingCountry ?? data?.mailingCountry,
      Description: data?.Description ?? data?.description,
    });

    const customFields = data?.custom_fields || data?.customFields;
    if (
      customFields &&
      typeof customFields === "object" &&
      !Array.isArray(customFields)
    ) {
      Object.assign(payload, customFields);
    }

    return payload;
  }

  private static resolveContactId(requestData: any): string {
    const data = requestData?.data || requestData?.contact || {};
    const contactId =
      requestData?.crmContactId ??
      requestData?.contactId ??
      requestData?.contact_id ??
      requestData?.id ??
      requestData?.objectId ??
      requestData?.object_id ??
      requestData?.salesforceContactId ??
      data?.crmContactId ??
      data?.contactId ??
      data?.contact_id ??
      data?.id;

    if (
      contactId === undefined ||
      contactId === null ||
      String(contactId).trim() === ""
    ) {
      throw new HttpException(400, "crmContactId or contactId is required.");
    }

    return String(contactId).trim();
  }

  private static normalizeContactListResponse(data: any): any {
    return {
      total: Number(data?.totalSize || 0),
      done: Boolean(data?.done),
      nextRecordsUrl: data?.nextRecordsUrl || null,
      contacts: Array.isArray(data?.records) ? data.records : [],
      raw: data,
    };
  }

  private static async fetchIdentity(
    accessToken: string,
    identityUrl?: string,
  ): Promise<any> {
    if (!identityUrl) {
      return null;
    }

    try {
      const response = await axios.get(identityUrl, {
        headers: this.salesforceHeaders(accessToken),
      });
      return response.data;
    } catch (_error) {
      return null;
    }
  }

  private static async logSalesforceOrganizationDetails(params: {
    accessToken?: string;
    instanceUrl?: string;
    identityPath?: string;
    salesforceOrgId?: string | null;
    salesforceUserId?: string | null;
  }): Promise<void> {
    const accessToken = String(params.accessToken || "").trim();
    const instanceUrl = String(params.instanceUrl || "")
      .trim()
      .replace(/\/+$/, "");

    if (!accessToken) {
      return;
    }

    const identity = await this.fetchIdentity(accessToken, params.identityPath);
    const organizationDetails: any = {
      organizationId:
        params.salesforceOrgId || identity?.organization_id || null,
      organizationName: null,
      organizationType: null,
      instanceName: null,
      instanceUrl: instanceUrl || null,
      generatedFrom: {
        username: identity?.username || null,
        email: identity?.email || null,
      },
    };

    if (instanceUrl) {
      const queryUrl = `${instanceUrl}/services/data/${this.getApiVersion()}/query`;
      const headers = this.salesforceHeaders(accessToken);

      try {
        const organizationResponse = await axios.get(queryUrl, {
          headers,
          params: {
            q: "SELECT Id, Name, InstanceName, OrganizationType FROM Organization LIMIT 1",
          },
        });
        const organization = organizationResponse?.data?.records?.[0] || null;
        if (organization) {
          organizationDetails.organizationId =
            organization.Id || organizationDetails.organizationId;
          organizationDetails.organizationName = organization.Name || null;
          organizationDetails.instanceName = organization.InstanceName || null;
          organizationDetails.organizationType =
            organization.OrganizationType || null;
        }
      } catch (error: any) {
      }

      const connectedAppOwnerDetails = await this.fetchConnectedAppOwnerDetails(
        accessToken,
        instanceUrl,
      );
      if (connectedAppOwnerDetails) {
        organizationDetails.connectedAppOwner = connectedAppOwnerDetails;
      }
    }

  }

  private static async fetchConnectedAppOwnerDetails(
    accessToken: string,
    instanceUrl: string,
    clientIdOverride?: string,
  ): Promise<any> {
    const clientId = String(
      clientIdOverride || secret.SALESFORCE_CLIENT_ID || "",
    ).trim();
    if (!clientId) {
      return {
        foundInAuthorizedOrg: false,
        reason: "SALESFORCE_CLIENT_ID is missing.",
      };
    }

    const apiVersion = this.getApiVersion();
    const escapedClientId = this.escapeSOQL(clientId);
    const toolingQueryUrl = `${instanceUrl}/services/data/${apiVersion}/tooling/query`;
    const headers = this.salesforceHeaders(accessToken);

    const connectedAppQueries = [
      `SELECT Id, Name, DeveloperName, MasterLabel, ContactEmail, ContactPhone, CreatedById, CreatedDate, LastModifiedById, LastModifiedDate FROM ConnectedApplication WHERE ConsumerKey = '${escapedClientId}'`,
      `SELECT Id, Name, CreatedById, CreatedDate FROM ConnectedApplication WHERE ConsumerKey = '${escapedClientId}'`,
    ];

    let connectedApp: any = null;
    let lastLookupError: any = null;

    for (const q of connectedAppQueries) {
      try {
        const response = await axios.get(toolingQueryUrl, {
          headers,
          params: { q },
        });
        connectedApp = response?.data?.records?.[0] || null;
        lastLookupError = null;
        break;
      } catch (error: any) {
        lastLookupError = error?.response?.data || error?.message || error;
      }
    }

    if (!connectedApp) {
      return {
        foundInAuthorizedOrg: false,
        reason:
          "Connected App was not found in this authorized org. It may be owned by another Salesforce org.",
        lookupError: lastLookupError || null,
      };
    }

    let owner: any = null;
    if (connectedApp.CreatedById) {
      try {
        const userResponse = await axios.get(
          `${instanceUrl}/services/data/${apiVersion}/query`,
          {
            headers,
            params: {
              q: `SELECT Id, Name, Username, Email FROM User WHERE Id = '${this.escapeSOQL(String(connectedApp.CreatedById))}' LIMIT 1`,
            },
          },
        );
        const user = userResponse?.data?.records?.[0] || null;
        owner = user
          ? {
              id: user.Id,
              name: user.Name,
              username: user.Username,
              email: user.Email,
            }
          : null;
      } catch (error: any) {
        owner = {
          lookupError: error?.response?.data || error?.message || error,
        };
      }
    }

    return {
      foundInAuthorizedOrg: true,
      app: {
        id: connectedApp.Id,
        name:
          connectedApp.Name ||
          connectedApp.MasterLabel ||
          connectedApp.DeveloperName ||
          null,
        developerName: connectedApp.DeveloperName || null,
        contactEmail: connectedApp.ContactEmail || null,
        contactPhone: connectedApp.ContactPhone || null,
        createdById: connectedApp.CreatedById || null,
        createdDate: connectedApp.CreatedDate || null,
        lastModifiedById: connectedApp.LastModifiedById || null,
        lastModifiedDate: connectedApp.LastModifiedDate || null,
      },
      owner,
    };
  }

  private static parseSalesforceIdentityPath(identityPath?: string): {
    organizationId: string | null;
    userId: string | null;
  } {
    const segments = String(identityPath || "")
      .replace(/\/+$/, "")
      .split("/")
      .filter(Boolean);

    return {
      organizationId:
        segments.length >= 2 ? segments[segments.length - 2] : null,
      userId: segments.length >= 1 ? segments[segments.length - 1] : null,
    };
  }

  private static getApiVersion(): string {
    return (
      process.env.SALESFORCE_API_VERSION || this.DEFAULT_API_VERSION
    ).trim();
  }

  private static getMainApiWebhookUrl(): string {
    const baseUrl = String(secret.MAIN_API_URL || "").replace(/\/+$/, "");
    if (!baseUrl) {
      throw new HttpException(
        500,
        "MAIN_API_URL is not configured; cannot forward polled Salesforce contacts.",
      );
    }
    return `${baseUrl}/crm/salesforce/webhook`;
  }

  private static resolveDirectConnection(
    requestData: any,
  ): { accessToken: string; instanceUrl: string; apiVersion: string } | null {
    const accessToken = requestData?.access_token || requestData?.accessToken;
    const instanceUrl =
      requestData?.instance_url ||
      requestData?.instanceUrl ||
      process.env.SALESFORCE_INSTANCE_URL ||
      process.env.SALESFORCE_MY_DOMAIN_URL;

    if (!accessToken && !instanceUrl) {
      return null;
    }

    if (!accessToken || !instanceUrl) {
      throw new HttpException(
        400,
        "When CRMAuth is disabled, pass access_token and instance_url (your Salesforce My Domain URL), or set SALESFORCE_INSTANCE_URL.",
      );
    }

    return {
      accessToken: String(accessToken),
      instanceUrl: String(instanceUrl).replace(/\/+$/, ""),
      apiVersion: this.getApiVersion(),
    };
  }

  private static validateCodeVerifier(verifier: string): void {
    if (verifier.length < 43 || verifier.length > 128) {
      throw new HttpException(
        500,
        "SALESFORCE_CODE_VERIFIER must be between 43 and 128 characters.",
      );
    }
  }

  private static getCodeChallenge(verifier: string): string {
    const digest = createHash("sha256").update(verifier).digest("base64");
    return digest.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  private static salesforceHeaders(
    accessToken: string,
  ): Record<string, string> {
    return {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    };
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

  private static escapeSOQL(value: string): string {
    return String(value).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
  }

  private static isInvalidSessionError(error: any): boolean {
    if (!axios.isAxiosError(error)) {
      return false;
    }

    const responseData = error.response?.data;
    const firstError = Array.isArray(responseData)
      ? responseData[0]
      : responseData;
    const errorCode = firstError?.errorCode;
    return errorCode === "INVALID_SESSION_ID";
  }

  private static throwAxiosError(error: any, fallbackMessage: string): never {
    if (error instanceof HttpException) {
      throw error;
    }

    if (axios.isAxiosError(error)) {
      const status = error.response?.status || 500;
      const errorData = error.response?.data || error.message;
      throw new HttpException(
        status,
        `${fallbackMessage} ${JSON.stringify(errorData)}`,
      );
    }

    throw new HttpException(500, error?.message || fallbackMessage);
  }
}
