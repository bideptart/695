import { HttpException } from "@/exceptions/HttpException";
import { CrmTokenModel } from "@/models/CrmTokenModel";
import { IUser } from "@/RequestWithUser";
import axios from "axios";
import mongoose from "mongoose";
import * as QueryString from "querystring";
import secret from "@/config/secret";
import { CRMModel } from "@/models/CRMModel";
import { Logger } from "@/utils/logger";
import moment from "moment";

export class ZohoRepository {
  private static readonly TYPE = "ZOHO";

  private static getZohoCredentials(requestData: any = {}): {
    clientId: string;
    clientSecret: string;
    redirectUri: string;
  } {
    const zohoDetails = requestData?.zoho_details || {};

    return {
      clientId: String(
        zohoDetails?.client_id || secret.ZOHO_CLIENT_ID || "",
      ).trim(),
      clientSecret: String(
        zohoDetails?.client_secret || secret.ZOHO_CLIENT_SECRET || "",
      ).trim(),
      redirectUri: String(
        requestData?.callback_url ||
          secret.ZOHO_REDIRECT_URL ||
          secret.REDIRECT_URL ||
          "",
      ).trim(),
    };
  }

  public static async Auth(requestData: any = {}): Promise<string> {
    const zohoCredentials = this.getZohoCredentials(requestData);
    const client_id = zohoCredentials.clientId;
    const redirect_uri = zohoCredentials.redirectUri;
    if (!client_id || !redirect_uri) {
      throw new HttpException(
        500,
        "Client ID or Redirect URL is not set in environment variables.",
      );
    }

    // const scopes = [
    //   "ZohoCalendar.calendar.ALL",
    //   "ZohoCalendar.event.ALL",
    //   "ZohoMeeting.meeting.ALL",
    //   "ZohoCRM.users.ALL",
    //   "ZohoCRM.users.READ",
    //   "ZohoCRM.modules.ALL",
    //   "ZohoAssist.webhooks.ALL",
    // ].join(",");
    const scopes = [
      "ZohoCRM.users.READ",
      "ZohoCRM.modules.Contacts.ALL",
      "ZohoCRM.modules.Calls.ALL",
      "ZohoCRM.settings.ALL",
      "ZohoCRM.notifications.CREATE",
    ].join(",");

    const authParams = new URLSearchParams({
      scope: scopes,
      client_id,
      response_type: "code",
      access_type: "offline",
      redirect_uri,
      prompt: "consent",
      state: this.TYPE,
    });

    return `${this.getZohoAccountsUrl()}/oauth/v2/auth?${authParams.toString()}`;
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
      const accountsUrl = this.getZohoAccountsUrl();
      const tokenUrl = `${accountsUrl}/oauth/v2/token`;
      const zohoCredentials = this.getZohoCredentials(requestData);
      if (
        !zohoCredentials.clientId ||
        !zohoCredentials.clientSecret ||
        !zohoCredentials.redirectUri
      ) {
        throw new HttpException(
          500,
          "Zoho Client ID, Client Secret or Redirect URL is not set in environment variables.",
        );
      }

      const data = new URLSearchParams({
        grant_type: "authorization_code",
        client_id: zohoCredentials.clientId,
        client_secret: zohoCredentials.clientSecret,
        redirect_uri: zohoCredentials.redirectUri,
        code,
      });

      const response = await axios.post(tokenUrl, data, {
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
      });

      if (response.data?.error) {
        return `OAuth token error: ${response.data.error}`;
      }

      const { access_token, refresh_token, scope, api_domain } = response.data;
      const expiresInSec = Number(response.data?.expires_in_sec);
      const expiresInRaw = Number(response.data?.expires_in);
      let expiresInMs: number | null = null;
      if (Number.isFinite(expiresInSec) && expiresInSec > 0) {
        expiresInMs = expiresInSec * 1000;
      } else if (Number.isFinite(expiresInRaw) && expiresInRaw > 0) {
        expiresInMs = expiresInRaw > 86400 ? expiresInRaw : expiresInRaw * 1000;
      }
      if (!access_token || !expiresInMs) {
        throw new HttpException(
          502,
          `Invalid Zoho token response: ${JSON.stringify(response.data)}`,
        );
      }
      const expiresAt = new Date(Date.now() + expiresInMs);

      const userInfoResp = await axios.get(
        `${this.getZohoApiBaseUrl()}/users?type=CurrentUser`,
        {
          headers: { Authorization: `Zoho-oauthtoken ${access_token}` },
        },
      );

      const tokenInfo = {
        scope,
        api_domain,
        accounts_server: accountsUrl,
        user: userInfoResp.data?.users?.[0] || {},
      };

      const query = {
        userId: userData.userUuid,
        companyId: userData.companyUuid,
        siteId: userData.siteUuid,
        type: this.TYPE,
      };

      const tokenRecord = await CrmTokenModel.findOneAndUpdate(
        query,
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

      const subscription = await this.setupWebhook(access_token);
      tokenRecord.subscription = subscription;
      await tokenRecord.save();

      return {
        ...response.data,
        subscription,
      };
    } catch (error: any) {
      console.error("ZohoRepository ~ getCrmTokenModel ~ error", error);
      this.throwAxiosError(error, "Zoho token error.");
    }
  }

  public static async createContact(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    try {
      const inputContactData =
        requestData?.data || requestData?.contact || requestData || {};
      const { email, firstName, lastName, phone, company } = inputContactData;
      const data: any = {
        Email: email,
        First_Name: firstName,
        Last_Name: lastName,
        Phone: phone,
        Department: company,
      };
      const accessToken = await this.getUserZOHOToken(
        userData?.userUuid,
        requestData,
      );
      if (!accessToken) {
        return "No Access Token Found";
      }

      if (!email && phone) {
        const zDigits = String(phone).replace(/[^0-9]/g, "");
        const zVariants = [String(phone)];
        if (zDigits.length > 10) {
          zVariants.push(zDigits.slice(-10));
        }
        for (const zV of zVariants) {
          const zMatch = await this.getZohoContactByPhone(zV, accessToken);
          if (zMatch) {
            data.id = zMatch;
            break;
          }
        }
      }

      const response = await axios.post(
        `${this.getZohoApiBaseUrl()}/Contacts/upsert`,
        { data: [data], duplicate_check_fields: ["Email"] },
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
        },
      );

      const createdContact = response?.data?.data[0]?.details;

      return {
        id: createdContact?.id,
        createdAt: createdContact?.Created_Time ?? new Date(),
        ownerDetails: createdContact?.Created_By ?? null,
      };
    } catch (error: any) {
      this.throwAxiosError(error, "Zoho create contact error.");
    }
  }

  public static async updateContact(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const contactId = this.resolveContactId(requestData);
    const payload = this.resolveContactPayload(requestData);

    if (Object.keys(payload).length === 0) {
      throw new HttpException(400, "At least one contact field is required.");
    }

    const accessToken = await this.getUserZOHOToken(
      userData?.userUuid,
      requestData,
    );
    if (!accessToken) {
      return "No Access Token Found";
    }

    try {
      const response = await axios.put(
        `${this.getZohoApiBaseUrl()}/Contacts/${encodeURIComponent(contactId)}`,
        { data: [payload] },
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
        },
      );

      const updatedContact = response?.data?.data?.[0]?.details || {};
      return {
        id: updatedContact?.id || contactId,
        updated: true,
        result: response.data,
      };
    } catch (error: any) {
      this.throwAxiosError(error, "Zoho update contact error.");
    }
  }

  public static async deleteContact(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const contactId = String(
      requestData?.id ??
        requestData?.contact_id ??
        requestData?.contactId ??
        requestData?.object_id ??
        requestData?.objectId ??
        "",
    ).trim();

    if (!contactId) {
      throw new HttpException(400, "Contact id is required.");
    }

    const accessToken = await this.getUserZOHOToken(
      userData?.userUuid,
      requestData,
    );
    if (!accessToken) {
      return "No Access Token Found";
    }

    try {
      await axios.delete(
        `${this.getZohoApiBaseUrl()}/Contacts/${encodeURIComponent(contactId)}`,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
        },
      );

      return {
        id: contactId,
        deleted: true,
      };
    } catch (error: any) {
      this.throwAxiosError(error, "Zoho delete contact error.");
    }
  }

  public static async getZohoContactByPhone(
    phone: string,
    accessToken: string,
  ): Promise<string | null> {
    try {
      const response = await axios.get(
        `${this.getZohoApiBaseUrl()}/Contacts/search`,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
          params: {
            phone,
          },
        },
      );

      if (response.data?.data?.length === 0) {
        return null;
      }

      const contact = response.data?.data?.[0];
      return contact?.id || null;
    } catch (_error) {
      return null;
    }
  }

  public static async createCallLog(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    try {
      const callData = requestData?.callData || requestData || {};
      const phone = String(callData?.phone || callData?.value || "").trim();
      const accessToken = await this.getUserZOHOToken(
        userData?.userUuid,
        requestData,
      );
      if (!accessToken) {
        return "No Access Token Found";
      }

      const contactZohoId = await this.getZohoContactByPhone(
        phone,
        accessToken,
      );

      const rawTime = String(callData?.time || new Date()).trim();
      const callStartTime = moment(rawTime).format("YYYY-MM-DDTHH:mm:ssZ");
      const billsec = Number(callData?.billsec ?? callData?.duration ?? 0);

      const payload = {
        data: [
          {
            Subject: `${callData.direction} Call`,
            Call_Type: callData.direction,
            Call_Start_Time: callStartTime,
            Call_Duration: String(Number.isFinite(billsec) ? billsec : 0),
            Call_Result: callData.status || "Completed",
            Description:
              callData.description ||
              `Status: ${callData.status || ""}\nDirection: ${callData.direction || ""}\nPhone: ${phone}\nDID Number: ${callData.didNumber || ""}\nExtension: ${callData.extension || ""}\nCall UUID: ${callData.callID || ""}\nSIP Call ID: ${callData.sipcallID || ""}`,
            Who_Id: contactZohoId || undefined,
            Phone: phone,
          },
        ],
      };


      const response = await axios.post(
        `${this.getZohoApiBaseUrl()}/Calls`,
        payload,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
        },
      );


      return response.data;
    } catch (error: any) {
      console.error("ZohoRepository ~ createCallLog ~ error:", error);
      this.throwAxiosError(error, "Zoho create call log error.");
    }
  }

  public static async getUserZOHOToken(
    userId: string,
    requestData: any = {},
  ): Promise<string | null> {
    const record = await CrmTokenModel.findOne({ userId, type: this.TYPE });

    if (!record) {
      return null;
    }

    const now = new Date();
    if (
      record.accessToken &&
      record.expiredAt &&
      !Number.isNaN(new Date(record.expiredAt).getTime()) &&
      new Date(record.expiredAt) > now
    ) {
      return record.accessToken;
    }

    if (!record.refreshToken) {
      throw new HttpException(
        401,
        "Zoho refresh token missing. Please reconnect Zoho integration.",
      );
    }

    try {
      const zohoCredentials = this.getZohoCredentials(requestData);
      if (!zohoCredentials.clientId || !zohoCredentials.clientSecret) {
        throw new HttpException(
          500,
          "Zoho Client ID or Client Secret is not set.",
        );
      }

      const refreshResponse = await axios.post(
        `${record.tokenInfo?.accounts_server || this.getZohoAccountsUrl()}/oauth/v2/token`,
        new URLSearchParams({
          grant_type: "refresh_token",
          client_id: zohoCredentials.clientId,
          client_secret: zohoCredentials.clientSecret,
          refresh_token: record.refreshToken!,
        }),
        {
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
        },
      );

      const refreshData = refreshResponse.data || {};
      const accessToken = refreshData?.access_token;
      const refreshToken = refreshData?.refresh_token;
      const expiresInSec = Number(refreshData?.expires_in_sec);
      const expiresInRaw = Number(refreshData?.expires_in);

      let expiresInMs: number | null = null;
      if (Number.isFinite(expiresInSec) && expiresInSec > 0) {
        expiresInMs = expiresInSec * 1000;
      } else if (Number.isFinite(expiresInRaw) && expiresInRaw > 0) {
        // Zoho returns either seconds or milliseconds depending on API/DC.
        expiresInMs = expiresInRaw > 86400 ? expiresInRaw : expiresInRaw * 1000;
      }

      if (!accessToken || !expiresInMs) {
        throw new HttpException(
          502,
          `Invalid Zoho token refresh response: ${JSON.stringify(refreshData)}`,
        );
      }

      record.accessToken = accessToken;
      if (refreshToken) {
        record.refreshToken = refreshToken;
      }
      record.expiredAt = new Date(Date.now() + expiresInMs);
      record.type = this.TYPE;
      await record.save();

      return accessToken;
    } catch (error: any) {
      this.throwAxiosError(error, "Zoho token refresh error.");
    }
  }

  public static async accountDetail(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const accessToken = await this.getUserZOHOToken(
      userData?.userUuid,
      requestData,
    );
    if (!accessToken) {
      throw new HttpException(404, "No Zoho access token found for user.");
    }

    try {
      const userInfoResp = await axios.get(
        `${this.getZohoApiBaseUrl()}/users?type=CurrentUser`,
        {
          headers: { Authorization: `Zoho-oauthtoken ${accessToken}` },
        },
      );

      const { user, ...rest } = userInfoResp.data?.users?.[0] || {};
      return { user, ...rest };
    } catch (error: any) {
      this.throwAxiosError(error, "Zoho account detail error.");
    }
  }

  public static async webhook(
    requestData: any,
    userData?: IUser,
  ): Promise<any> {
    try {
      const { channel_id, token, created_by_user_id } = requestData;
      const channelId = Number(channel_id);
      const account =
        (channel_id || token
          ? await CrmTokenModel.findOne({
              type: this.TYPE,
              ...(Number.isFinite(channelId)
                ? { "subscription.channel_id": channelId }
                : {}),
              ...(token ? { "subscription.token": token } : {}),
            })
          : null) ||
        (created_by_user_id
          ? await CrmTokenModel.findOne({
              "tokenInfo.user.id": created_by_user_id,
              type: this.TYPE,
            })
          : null);

      

      if (!account) {
        Logger.warn(
          "Zoho",
          `No Zoho account found for channel_id = ${channel_id}, created_by_user_id = ${created_by_user_id}`,
        );
      }

      const contact = await this.resolveWebhookContact(requestData, account);

      const zohoSettings = account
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
      const event = contact?.event || requestData?.event || requestData?.operation;
      const ids = this.uniqueValues([
        contact?.contact_id,
        contact?.id,
        ...(Array.isArray(requestData?.ids) ? requestData.ids : []),
      ]);

      return {
        success: true,
        contact,
        contacts: contact ? [contact] : [],
        event,
        subscriptionType: event,
        ids,
        contactIds: ids,
        rawContact: requestData,
        account,
        belongsTo: this.TYPE,
        settings: zohoSettings?.settings || null,
      };

      // const collection = mongoose.connection.collection("webhooks");
      // const events = Array.isArray(requestData) ? requestData : [requestData];

      // if (!events || events.length === 0) {
      //   return "No Zoho webhook events received.";
      // }

      // const results: any[] = [];
      // for (const event of events) {
      //   const result = await collection.insertOne({
      //     data: event,
      //     subscriptionType: "contact.added",
      //     type: this.TYPE,
      //     receivedAt: new Date(),
      //     userId: userData?.userUuid,
      //   });
      //   results.push(result.insertedId);
      // }

      // return { success: true, saved: results.length };
    } catch (_err: any) {
      throw new HttpException(
        500,
        "Unexpected error occurred while processing Zoho webhook.",
      );
    }
  }

  public static async renewWebhookSubscriptions(): Promise<any> {
    const todayEnd = moment().endOf("day").format("YYYY-MM-DDTHH:mm:ssZ");
    const records = await CrmTokenModel.find({
      type: this.TYPE,
      "subscription.channel_expiry": { $lte: todayEnd },
    });

    let renewed = 0;
    let failed = 0;
    const results: any[] = [];

    for (const record of records) {
      try {
        const accessToken = await this.getUserZOHOToken(record.userId);
        if (!accessToken) {
          failed += 1;
          results.push({
            id: record._id,
            renewed: false,
            message: "No access token found.",
          });
          continue;
        }

        const subscription = await this.setupWebhook(accessToken);
        record.subscription = subscription;
        await record.save();

        renewed += 1;
        results.push({
          id: record._id,
          renewed: true,
          subscription,
        });
      } catch (error: any) {
        failed += 1;
        console.error(
          "ZohoRepository ~ renewWebhookSubscriptions ~ error:",
          error?.response?.data || error?.message || error,
        );
        results.push({
          id: record._id,
          renewed: false,
          message: error?.message || "Webhook renewal failed.",
        });
      }
    }

    return {
      total: records.length,
      renewed,
      failed,
      results,
    };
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

  private static resolveContactPayload(requestData: any): Record<string, any> {
    const data = requestData?.data || requestData?.contact || requestData || {};

    return this.cleanUndefined({
      Email: data?.Email ?? data?.email ?? requestData?.contact?.email,
      First_Name:
        data?.First_Name ??
        data?.firstName ??
        data?.first_name ??
        data?.name?.first ??
        requestData?.name?.first,
      Last_Name:
        data?.Last_Name ??
        data?.lastName ??
        data?.last_name ??
        data?.name?.last ??
        requestData?.name?.last,
      Phone: data?.Phone ?? data?.phone,
      Department:
        data?.Department ??
        data?.company ??
        data?.profile?.company ??
        requestData?.profile?.company,
    });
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

  private static cleanUndefined<T extends Record<string, any>>(value: T): T {
    const cleaned: Record<string, any> = {};
    Object.keys(value).forEach((key) => {
      if (value[key] !== undefined) {
        cleaned[key] = value[key];
      }
    });
    return cleaned as T;
  }

  private static async resolveWebhookContact(
    requestData: any,
    account: any,
  ): Promise<any> {
    const recordId =
      requestData?.id ||
      requestData?.ids?.[0] ||
      requestData?.affected_values?.[0]?.record_id;

    if (!requestData?.channel_id) {
      return requestData;
    }

    const event = this.resolveZohoWebhookEvent(requestData?.operation);
    if (!account || !recordId || event === "contact_deleted") {
      return {
        ...requestData,
        contact_id: recordId,
        id: recordId,
        event,
      };
    }

    const accessToken = await this.getUserZOHOToken(account.userId);
    if (!accessToken) {
      return {
        ...requestData,
        contact_id: recordId,
        id: recordId,
        event,
      };
    }

    try {
      const response = await axios.get(
        `${this.getZohoApiBaseUrl()}/Contacts/${encodeURIComponent(recordId)}`,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
        },
      );
      const contact = response.data?.data?.[0] || {};

      return {
        created_by_user_id: contact?.Created_By?.id,
        contact_id: contact?.id || recordId,
        id: contact?.id || recordId,
        First_Name: contact?.First_Name,
        Last_Name: contact?.Last_Name,
        Email: contact?.Email,
        Phone: contact?.Phone,
        Mobile: contact?.Mobile,
        first_name: contact?.First_Name,
        last_name: contact?.Last_Name,
        email: contact?.Email,
        phone: contact?.Phone,
        mobile: contact?.Mobile,
        event,
      };
    } catch (error: any) {
      console.error(
        "ZohoRepository ~ resolveWebhookContact ~ error:",
        error?.response?.data || error?.message || error,
      );
      return {
        ...requestData,
        contact_id: recordId,
        id: recordId,
        event,
      };
    }
  }

  private static resolveZohoWebhookEvent(operation: string): string {
    if (operation === "insert") {
      return "contact_created";
    }
    if (operation === "update") {
      return "contact_updated";
    }
    if (operation === "delete") {
      return "contact_deleted";
    }

    return operation || "contact_updated";
  }

  private static uniqueValues(values: any[]): any[] {
    return Array.from(
      new Set(values.filter((value) => value !== null && value !== undefined && value !== "")),
    );
  }

  private static async setupWebhook(accessToken: string): Promise<any> {
    const channelId = Date.now();
    const token = `zoho_${channelId}`;
    const channelExpiry = moment()
      .add(6, "days")
      .format("YYYY-MM-DDTHH:mm:ssZ");
    const payload = {
      watch: [
        {
          channel_id: channelId,
          events: ["Contacts.create", "Contacts.edit", "Contacts.delete"],
          notify_url: this.getZohoWebhookUrl(),
          token,
          return_affected_field_values: true,
          channel_expiry: channelExpiry,
        },
      ],
    };

    const response = await axios.post(
      `${this.getZohoApiV8BaseUrl()}/actions/watch`,
      payload,
      {
        headers: {
          Authorization: `Zoho-oauthtoken ${accessToken}`,
          "Content-Type": "application/json",
        },
      },
    );

    return {
      channel_id: channelId,
      token,
      notify_url: this.getZohoWebhookUrl(),
      channel_expiry: channelExpiry,
      response: response.data,
    };
  }

  private static getZohoAccountsUrl(): string {
    return process.env.ZOHO_ACCOUNTS_URL || "https://accounts.zoho.com";
  }

  private static getZohoApiBaseUrl(): string {
    return `${process.env.ZOHO_API_BASE_URL || "https://www.zohoapis.com"}/crm/v2`;
  }

  private static getZohoApiV8BaseUrl(): string {
    return `${process.env.ZOHO_API_BASE_URL || "https://www.zohoapis.com"}/crm/v8`;
  }

  private static getZohoWebhookUrl(): string {
    const baseUrl = secret.MAIN_API_URL || '';
    return `${baseUrl.replace(/\/+$/, "")}/crm/zoho/webhook`;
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
