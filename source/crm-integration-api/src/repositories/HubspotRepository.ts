import { HttpException } from "@/exceptions/HttpException";
import secret from "@/config/secret";
import { CrmTokenModel } from "@/models/CrmTokenModel";
import { IUser } from "@/RequestWithUser";
import CRMAxiosService from "@/services/CRMAxiosService";
import { Logger } from "@/utils/logger";
import axios from "axios";
import FormData from "form-data";
import fs from "fs";
import { CRMModel } from "@/models/CRMModel";

export class HubspotRepository {
  private static readonly TYPE = "HUBSPOT";

  private static getHubspotCredentials(requestData: any = {}): {
    appId: string;
    clientId: string;
    clientSecret: string;
    developerApiKey: string;
    redirectUri: string;
  } {
    const hubspotDetails = requestData?.hubspot_details || {};

    return {
      appId: String(
        hubspotDetails?.app_id ||
          secret.HUBSPOT_DEVELOPER_APP_ID ||
          secret.HUBSPOT_APP_ID ||
          "",
      ).trim(),
      clientId: String(
        hubspotDetails?.client_id || secret.HUBSPOT_CLIENT_ID || "",
      ).trim(),
      clientSecret: String(
        hubspotDetails?.client_secret || secret.HUBSPOT_CLIENT_SECRET || "",
      ).trim(),
      developerApiKey: String(
        hubspotDetails?.developer_api_key ||
          secret.HUBSPOT_DEVELOPER_API_KEY ||
          "",
      ).trim(),
      redirectUri: String(
        requestData?.callback_url ||
          secret.HUBSPOT_REDIRECT_URL ||
          secret.REDIRECT_URL ||
          "",
      ).trim(),
    };
  }

  private static async getUserHubspotToken(
    userId: string,
    requestData: any = {},
  ): Promise<string | null> {
    const record = await CrmTokenModel.findOne({ userId, type: this.TYPE });
    if (!record) {
      return null;
    }

    const now = new Date();
    if (record.expiredAt && new Date(record.expiredAt) > now) {
      return record.accessToken;
    }

    if (!record.refreshToken) {
      throw new HttpException(
        401,
        "HubSpot refresh token missing. Please reconnect HubSpot integration.",
      );
    }

    const hubspotCredentials = this.getHubspotCredentials(requestData);
    if (!hubspotCredentials.clientId || !hubspotCredentials.clientSecret) {
      throw new HttpException(
        500,
        "HubSpot Client ID or Client Secret is not set.",
      );
    }

    try {
      const tokenUrl: string = `${secret.HUBSPOT_API_URL}/oauth/v1/token`;
      const payload = new URLSearchParams({
        grant_type: "refresh_token",
        client_id: hubspotCredentials.clientId,
        client_secret: hubspotCredentials.clientSecret,
        refresh_token: record.refreshToken,
      });

      const response = await axios.post(tokenUrl, payload, {
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
      });

      const { access_token, refresh_token, expires_in } = response.data;
      record.accessToken = access_token;
      if (refresh_token) {
        record.refreshToken = refresh_token;
      }
      record.expiredAt = new Date(Date.now() + expires_in * 1000);
      await record.save();

      return access_token;
    } catch (error: any) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status || 500;
        const errorData = error.response?.data || error.message;
        throw new HttpException(
          status,
          `HubSpot token refresh error: ${JSON.stringify(errorData)}`,
        );
      }
      throw new HttpException(500, error.message || error);
    }
  }

  public static async Auth(requestData: any, userData: IUser): Promise<any> {
    try {
      const hubspotCredentials = this.getHubspotCredentials(requestData);
      const client_id = hubspotCredentials.clientId;
      const redirect_uri = hubspotCredentials.redirectUri;

      if (!client_id || !redirect_uri) {
        throw new HttpException(
          500,
          "Client ID or Redirect URL is not set in environment variables.",
        );
      }

      const scopes = [
        "account-info.security.read",
        "crm.objects.contacts.read",
        "crm.objects.contacts.write",
        "crm.objects.leads.read",
        "crm.objects.leads.write",
        "crm.objects.owners.read",
        "crm.schemas.contacts.read",
        "oauth",
        "scheduler.meetings.meeting-link.read",
        "settings.users.read",
      ].join("+");

      let url = `https://app.hubspot.com/oauth/authorize?client_id=${client_id}&scope=${scopes}&redirect_uri=${redirect_uri}&type=${this.TYPE}&state=${this.TYPE}`;

      return url;
    } catch (error: any) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status || 500;
        const errorData = error.response?.data || error.message;
        console.error("HubSpot token error:", errorData);

        throw new HttpException(
          status,
          `HubSpot token error: ${JSON.stringify(errorData)}`,
        );
      }
      console.error("Unexpected error:", error.message || error);
      throw new HttpException(500, error.message || error);
    }
  }

  public static async getToken(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    try {
      let { code } = requestData;
      if (!code) {
        throw new HttpException(400, "Authorization code is required.");
      }
      const tokenUrl: string = `${secret.HUBSPOT_API_URL}/oauth/v1/token`;
      const type = "HUBSPOT";
      const hubspotCredentials = this.getHubspotCredentials(requestData);
      if (
        !hubspotCredentials.clientId ||
        !hubspotCredentials.clientSecret ||
        !hubspotCredentials.redirectUri
      ) {
        throw new HttpException(
          500,
          "HubSpot Client ID, Client Secret or Redirect URL is not set.",
        );
      }

      const data = {
        grant_type: "authorization_code",
        client_id: hubspotCredentials.clientId,
        client_secret: hubspotCredentials.clientSecret,
        redirect_uri: hubspotCredentials.redirectUri,
        code,
      };

      const response = await axios.post(tokenUrl, data, {
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
      });
      const responseData = response.data;

      const { access_token, refresh_token, expires_in } = responseData;

      const expires_at = new Date(Date.now() + expires_in * 1000);

      const tokenInfo = await this.getTokenInfo(access_token);

      await CrmTokenModel.findOneAndUpdate(
        {
          userId: userData?.userUuid,
          companyId: userData?.companyUuid,
          siteId: userData?.siteUuid,
          type,
        },
        {
          domain: userData?.domain,
          accessToken: access_token,
          refreshToken: refresh_token,
          expiredAt: expires_at,
          type,
          tokenInfo,
        },
        { upsert: true, new: true },
      );

      return true;
    } catch (error: any) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status || 500;
        const errorData = error.response?.data || error.message;
        console.error(`${this.TYPE} token error:`, errorData);
        throw new HttpException(
          status,
          `${this.TYPE} token error: ${JSON.stringify(errorData)}`,
        );
      }
      console.error("Unexpected error getToken:", error.message || error);
      throw new HttpException(500, error.message || error);
    }
  }

  public static async createContact(
    requestData: any,
    userData: IUser,
  ): Promise<any> {

    const { email, firstName, lastName, phone, company } = requestData;

    const accessToken = await this.getUserHubspotToken(userData.userUuid, requestData);


    if (accessToken === null) {
      return "No Access Token Found";
    }

    try {
      const response = await axios.post(
        "https://api.hubapi.com/crm/v3/objects/contacts",
        {
          properties: {
            email,
            firstname: firstName,
            lastname: lastName,
            phone,
            company,
          },
        },
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
        },
      );


      return response.data;
    } catch (error: any) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status || 500;
        const errorData = error.response?.data || error.message;
        console.error("HubSpot token error:", errorData);
        throw new HttpException(
          status,
          `HubSpot token error: ${JSON.stringify(errorData)}`,
        );
      }
      console.error("Unexpected error:", error.message || error);
      throw new HttpException(500, "Unexpected error occurred.");
    }
  }

  public static async updateContact(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const accessToken = await this.getUserHubspotToken(userData?.userUuid, requestData);
    if (accessToken === null) {
      return "No Access Token Found";
    }

    const contactId = this.resolveContactId(requestData);
    const properties = this.resolveContactProperties(requestData);

    if (Object.keys(properties).length === 0) {
      throw new HttpException(400, "At least one contact field is required.");
    }

    try {
      const response = await CRMAxiosService.axiosApi(
        `crm/v3/objects/contacts/${encodeURIComponent(contactId)}`,
        { properties },
        accessToken,
        "PATCH",
      );

      return {
        id: response?.id || contactId,
        updated: true,
        result: response,
      };
    } catch (error: any) {
      console.error("HubspotRepository ~ updateContact ~ error:", error);
      if (error instanceof HttpException) {
        throw error;
      }

      if (axios.isAxiosError(error)) {
        const status = error.response?.status || 500;
        const errorData = error.response?.data || error.message;
        throw new HttpException(
          status,
          `HubSpot update contact error: ${JSON.stringify(errorData)}`,
        );
      }
      throw new HttpException(
        500,
        `Unexpected error occurred. ${error.message || error}`,
      );
    }
  }

  public static async removeContact(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const accessToken = await this.getUserHubspotToken(userData?.userUuid, requestData);
    if (accessToken === null) {
      return "No Access Token Found";
    }

    const contactId = this.resolveContactId(requestData);
    try {
      await CRMAxiosService.axiosApi(
        `crm/v3/objects/contacts/${encodeURIComponent(contactId)}`,
        {},
        accessToken,
        "DELETE",
      );

      return {
        id: contactId,
        deleted: true,
      };
    } catch (error: any) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status || 500;
        const errorData = error.response?.data || error.message;
        throw new HttpException(
          status,
          `HubSpot remove contact error: ${JSON.stringify(errorData)}`,
        );
      }
      throw new HttpException(
        500,
        `Unexpected error occurred. ${error.message || error}`,
      );
    }
  }

  public static async searchContact(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const { properties } = requestData;
    const accessToken = await this.getUserHubspotToken(userData?.userUuid, requestData);
    if (accessToken === null) {
      return "No Access Token Found";
    }

    try {
      let payload: any = {};
      if (properties.email) {
        payload = {
          filterGroups: [
            {
              filters: [
                {
                  propertyName: "email",
                  operator: "EQ",
                  value: properties.email,
                },
              ],
            },
          ],
        };
      } else {
        payload = {
          filterGroups: [
            {
              filters: [
                {
                  propertyName: "hs_object_id",
                  operator: "EQ",
                  value: properties.objectId,
                },
              ],
            },
          ],
        };
      }

      const response = await CRMAxiosService.axiosApi(
        "crm/v3/objects/contacts/search",
        payload,
        accessToken,
      );

      return response.results;
    } catch (error: any) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status || 500;
        const errorData = error.response?.data || error.message;
        console.error("HubSpot get contact error:", errorData);

        throw new HttpException(
          status,
          `HubSpot token error: ${JSON.stringify(errorData)}`,
        );
      }
      console.error("Unexpected error:", error.message || error);
      throw new HttpException(
        500,
        `Unexpected error occurred. ${error.message || error}`,
      );
    }
  }

  public static async searchContactMultiple(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const { properties } = requestData;
    const filterGroups = properties.map((property: any) => ({
      filters: [
        { propertyName: "email", operator: "EQ", value: property.email },
      ],
    }));

    const accessToken = await this.getUserHubspotToken(userData.userUuid, requestData);
    if (accessToken === null) {
      return "No Access Token Found";
    }

    try {
      const response = await CRMAxiosService.axiosApi(
        "crm/v3/objects/contacts/search",
        { filterGroups },
        accessToken,
      );
      return response;
    } catch (error: any) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status || 500;
        const errorData = error.response?.data || error.message;
        console.error("HubSpot token error:", errorData);

        throw new HttpException(
          status,
          `HubSpot token error: ${JSON.stringify(errorData)}`,
        );
      }
      console.error(
        "searchContactHubspotMultiple error:",
        error.message || error,
      );
      throw new HttpException(500, "Unexpected error occurred.");
    }
  }

  public static async searchContactByObjectId(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const { objectId } = requestData;
    const accessToken = await this.getUserHubspotToken(userData?.userUuid, requestData);
    if (accessToken === null) {
      return "No Access Token Found";
    }

    try {
      const response = await CRMAxiosService.axiosApi(
        `crm/v3/objects/contacts/${objectId}`,
        {},
        accessToken,
        "GET",
      );
      return response;
    } catch (error: any) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status || 500;
        const errorData = error.response?.data || error.message;
        console.error("HubSpot get contact error:", errorData);
        throw new HttpException(
          status,
          `HubSpot token error: ${JSON.stringify(errorData)}`,
        );
      }
      console.error("Unexpected error:", error.message || error);
      throw new HttpException(
        500,
        `Unexpected error occurred. ${error.message || error}`,
      );
    }
  }

  public static async contactInfo(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const { contact_id } = requestData;
    const accessToken = await this.getUserHubspotToken(userData?.userUuid, requestData);
    if (accessToken === null) {
      return "No Access Token Found";
    }

    const url = `https://api.hubapi.com/crm/v3/objects/contacts/${contact_id}`;
    try {
      const response = await axios.get(url, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        params: {
          properties: "firstname,lastname,email,phone,mobilephone",
        },
      });

      return response.data.properties;
    } catch (error: any) {
      console.error("Error handling HubSpot webhook:", error);
      throw new HttpException(500, "Unexpected error occurred.");
    }
  }

  public static async logCall(requestData: any, userData: IUser): Promise<any> {
    const { toNumber, notes, fromNumber, durationMs } = requestData;
    const accessToken = await this.getUserHubspotToken(userData?.userUuid, requestData);
    if (accessToken === null) {
      return "No Access Token Found Hubspot";
    }

    const contactId = await this.findContactIdByPhone(toNumber, accessToken);
    const body: any = {
      properties: {
        hs_timestamp: new Date().toISOString(),
        hs_call_title: `Call with ${toNumber}`,
        hs_call_body: notes,
        hs_call_from_number: fromNumber,
        hs_call_to_number: toNumber,
        hs_call_status: "COMPLETED",
        hs_call_duration: durationMs,
      },
      associations: [],
    };

    if (contactId) {
      body.associations.push({
        to: { id: contactId },
        types: [
          {
            associationCategory: "HUBSPOT_DEFINED",
            associationTypeId: 194,
          },
        ],
      });
    }

    return CRMAxiosService.axiosApi("crm/v3/objects/calls", body, accessToken);
  }

  public static async createMultipleContacts(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const { contacts } = requestData;
    const accessToken = await this.getUserHubspotToken(userData?.userUuid, requestData);
    if (accessToken === null) {
      Logger.warn("HUBSPOT", "No access token found in db");
      return "No Access Token Found Hubspot";
    }

    try {
      const response = await axios.post(
        "https://api.hubapi.com/crm/v3/objects/contacts/batch/create",
        {
          inputs: contacts.map((contact: any) => ({
            properties: {
              email: contact.email,
              firstname: contact.firstname,
              lastname: contact.lastname,
              phone: contact.phone,
              company: contact.company,
            },
          })),
        },
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
        },
      );

      Logger.info("HUBSPOT", "multiple contact created");
      return response.data;
    } catch (error: any) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status || 500;
        const errorData = error.response?.data || error.message;
        throw new HttpException(
          status,
          `HubSpot token refresh error: ${JSON.stringify(errorData)}`,
        );
      }
      throw new HttpException(500, "Unexpected error occurred.");
    }
  }

  public static async accountDetail(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const accessToken = await this.getUserHubspotToken(
      userData?.userUuid,
      requestData,
    );
    if (!accessToken) {
      throw new HttpException(404, "No HubSpot access token found for user.");
    }
    return this.getTokenInfo(accessToken);
  }

  public static async accountDetailByToken(requestData: any): Promise<any> {
    return this.getTokenInfo(requestData?.access_token);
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

  public static async disconnect(userData: IUser): Promise<any> {
    const { companyUuid, userUuid } = userData;

    try {
      const match = await CrmTokenModel.findOne({
        companyId: companyUuid,
        userId: userUuid,
        type: this.TYPE,
      });

      if (!match) {
        return "No matching record found to delete";
      }

      await CrmTokenModel.deleteOne({
        companyId: companyUuid,
        userId: userUuid,
        type: this.TYPE,
      });
      await CRMModel.deleteOne({
        companyId: companyUuid,
        createdById: userUuid,
        type: this.TYPE,
      });

      return "App disconnected successfully";
    } catch (error: any) {
      console.error("Error handling HubSpot disconnect:", error);
      throw new HttpException(500, "Unexpected error occurred.");
    }
  }

  public static async webhook(requestData: any): Promise<any> {
    const events = (Array.isArray(requestData) ? requestData : [requestData])
      .reduce((eventList: any[], item: any) => {
        if (Array.isArray(item?.events)) {
          eventList.push(...item.events);
          return eventList;
        }
        eventList.push(item);
        return eventList;
      }, []);

    try {
      const creationTypes = ["contact.creation"];
      const propertyChangeTypes = ["contact.propertyChange"];
      const deletionTypes = ["contact.deletion"];
      const supportedTypes = [
        ...creationTypes,
        ...propertyChangeTypes,
        ...deletionTypes,
        "object.creation",
        "object.propertyChange",
        "object.deletion",
      ];

      const normalizeSubscriptionType = (subscriptionType: string): string => {
        if (subscriptionType === "object.creation") {
          return "contact.creation";
        }
        if (subscriptionType === "object.propertyChange") {
          return "contact.propertyChange";
        }
        if (subscriptionType === "object.deletion") {
          return "contact.deletion";
        }
        return subscriptionType;
      };

      const isContactEvent = (item: any): boolean => {
        if (!String(item?.subscriptionType || "").startsWith("object.")) {
          return true;
        }
        return !item?.objectTypeId || item.objectTypeId === "0-1";
      };

      const getEventPriority = (subscriptionType: string): number => {
        if (deletionTypes.includes(subscriptionType)) {
          return 3;
        }
        if (creationTypes.includes(subscriptionType)) {
          return 2;
        }
        if (propertyChangeTypes.includes(subscriptionType)) {
          return 1;
        }
        return 0;
      };

      const groupedEvents = new Map<string, any>();
      for (const item of events) {
        if (
          !supportedTypes.includes(item?.subscriptionType) ||
          !item?.objectId ||
          !isContactEvent(item)
        ) {
          continue;
        }

        const normalizedSubscriptionType = normalizeSubscriptionType(
          item.subscriptionType,
        );
        const normalizedEvent = {
          ...item,
          originalSubscriptionType: item.subscriptionType,
          subscriptionType: normalizedSubscriptionType,
        };
        const groupKey = `${item?.portalId || ""}:${item.objectId}`;
        const existing = groupedEvents.get(groupKey);
        if (
          !existing ||
          getEventPriority(normalizedSubscriptionType) >
          getEventPriority(existing.subscriptionType)
        ) {
          groupedEvents.set(groupKey, normalizedEvent);
        }
      }

      if (groupedEvents.size === 0) {
        return {
          success: false,
          message: "No supported HubSpot contact webhook event received.",
          events,
        };
      }

      const results: any[] = [];
      for (const event of groupedEvents.values()) {
        const { objectId, subscriptionType, portalId, changeSource, sourceId } =
          event;

        Logger.info(
          "webhookHubSpot",
          `event data ${event?.eventId},${objectId},${changeSource},${subscriptionType}`,
        );

        const hubspotAccount = await CrmTokenModel.findOne({
          "tokenInfo.hub_id": Number(portalId),
          type: this.TYPE,
        });

        if (!hubspotAccount) {
          Logger.warn(
            "HUBSPOT",
            `No HubSpot account found for portalId = ${portalId}`,
          );
          results.push({
            success: false,
            message: `No HubSpot account found for portalId = ${portalId}`,
            event,
          });
          continue;
        }

        const hubspotSettings = await CRMModel.findOne(
          {
            companyId: hubspotAccount?.companyId,
            createdById: hubspotAccount?.userId,
            type: this.TYPE,
          },
          { settings: 1 },
          { lean: true },
        );

        if (deletionTypes.includes(subscriptionType)) {
          results.push({
            success: true,
            contact: { id: objectId },
            hubspotAccount,
            subscriptionType,
            changeSource,
            sourceId,
            event,
            events,
            belongsTo: this.TYPE,
            settings: hubspotSettings?.settings || null,
          });
          continue;
        }

        const accessToken = await this.getUserHubspotToken(hubspotAccount.userId);
        if (!accessToken) {
          results.push({
            success: false,
            message: "No HubSpot access token found for webhook account.",
            event,
          });
          continue;
        }

        const response = await axios.get(
          `https://api.hubapi.com/crm/v3/objects/contacts/${objectId}?properties=email,firstname,lastname,phone,company`,
          { headers: { Authorization: `Bearer ${accessToken}` } },
        );

        results.push({
          success: true,
          contact: response.data,
          hubspotAccount,
          subscriptionType,
          changeSource,
          sourceId,
          event,
          events,
          belongsTo: this.TYPE,
          settings: hubspotSettings?.settings || null,
        });
      }

      if (results.length === 1) {
        return results[0];
      }

      const successfulResults = results.filter((result: any) => result.success);
      const contacts = successfulResults
        .map((result: any) => result.contact)
        .filter(Boolean);
      const subscriptionTypes = [
        ...new Set(
          successfulResults
            .map((result: any) => result.subscriptionType)
            .filter(Boolean),
        ),
      ];

      return {
        success: successfulResults.length > 0,
        contacts,
        subscriptionType:
          subscriptionTypes.length === 1
            ? subscriptionTypes[0]
            : subscriptionTypes,
        results,
        events,
        belongsTo: this.TYPE,
      };
    } catch (error: any) {
      const errorMessage = axios.isAxiosError(error)
        ? JSON.stringify(error.response?.data || error.message)
        : error?.message || String(error);

      Logger.error("HUBSPOT Webhook error", errorMessage);

      return {
        success: false,
        message: "HubSpot webhook processing failed.",
        error: errorMessage,
        belongsTo: this.TYPE,
        events,
      };
    }
  }

  public static async findContactByPhone(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    return this.logCall(requestData, userData);
  }

  public static async dialerConfiguration(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const accessToken = await this.getUserHubspotToken(userData?.userUuid, requestData);
    if (accessToken === null) {
      throw new HttpException(400, "No HubSpot Access Token Found for user.");
    }

    const hubspotCredentials = this.getHubspotCredentials(requestData);
    const APP_ID = hubspotCredentials.appId;
    const DEVELOPER_API_KEY = hubspotCredentials.developerApiKey;
    if (!APP_ID || !DEVELOPER_API_KEY) {
      throw new HttpException(
        500,
        "HubSpot App ID or Developer API Key is not set.",
      );
    }

    const data = {
      name: "Ucaas Dialer",
      url: "https://callvisit-qa.mycountrymobile.com",
      height: 450,
      width: 300,
      isReady: true,
      supportsCustomObjects: true,
      supportsInboundCalling: true,
      usesCallingWindow: true,
    };

    return CRMAxiosService.axiosApi(
      `crm/v3/extensions/calling/${APP_ID}/settings?hapikey=${DEVELOPER_API_KEY}`,
      data,
      accessToken,
      "POST",
    );
  }

  public static async dialerConfigurationDelete(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const accessToken = await this.getUserHubspotToken(userData?.userUuid, requestData);
    if (accessToken === null) {
      throw new HttpException(400, "No HubSpot Access Token Found for user.");
    }

    const hubspotCredentials = this.getHubspotCredentials(requestData);
    const APP_ID = hubspotCredentials.appId;
    const DEVELOPER_API_KEY = hubspotCredentials.developerApiKey;
    if (!APP_ID || !DEVELOPER_API_KEY) {
      throw new HttpException(
        500,
        "HubSpot App ID or Developer API Key is not set.",
      );
    }

    const data = {
      name: "Ucaas Dialer",
      url: "https://dialer-qa.mycountrymobile.com",
      height: 450,
      width: 300,
      isReady: true,
      supportsCustomObjects: true,
      supportsInboundCalling: true,
      usesCallingWindow: true,
    };

    return CRMAxiosService.axiosApi(
      `crm/v3/extensions/calling/${APP_ID}/settings?hapikey=${DEVELOPER_API_KEY}`,
      data,
      accessToken,
      "DELETE",
    );
  }

  public static async uploadCallRecord(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const accessToken = await this.getUserHubspotToken(userData?.userUuid, requestData);
    if (accessToken === null) {
      throw new HttpException(400, "No HubSpot Access Token Found for user.");
    }

    const form = new FormData();
    form.append("file", fs.createReadStream("public/call.mp3"));
    form.append("folderPath", "/public");
    form.append("options", JSON.stringify({ access: "PUBLIC_NOT_INDEXABLE" }));

    return CRMAxiosService.axiosApi(
      "files/v3/files",
      form,
      accessToken,
      "POST",
      form.getHeaders(),
    );
  }

  public static async createCallLog(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const accessToken = await this.getUserHubspotToken(userData?.userUuid, requestData);
    if (accessToken === null) {
      throw new HttpException(400, "No HubSpot Access Token Found for user.");
    }

    const phone = String(requestData?.phone || requestData?.value || "").trim();
    const status = String(requestData?.status || "UNKNOWN")
      .trim()
      .toUpperCase();
    const direction = String(requestData?.direction || "Outbound")
      .trim()
      .toUpperCase();
    const durationSeconds = Number(
      requestData?.billsec ?? requestData?.duration ?? 0,
    );
    const callTime = new Date(requestData?.time || new Date());
    const callStatus = status === "ANSWERED" ? "COMPLETED" : "NO_ANSWER";
    const callDirection = direction === "INBOUND" ? "INBOUND" : "OUTBOUND";

    let hubspotContactId: string | null = null;
    if (phone) {
      try {
        hubspotContactId = await this.findContactIdByPhone(phone, accessToken);
      } catch (error: any) {
        Logger.warn(
          "HUBSPOT",
          `Contact lookup failed while creating call log: ${error?.message || error}`,
        );
      }
    }

    const callPayload: any = {
      properties: this.cleanUndefined({
        hs_call_title: `${requestData?.direction || "Outbound"} Call - ${requestData?.name || phone || "Unknown"}`,
        hs_call_direction: callDirection,
        hs_call_status: callStatus,
        hs_call_duration: Number.isFinite(durationSeconds)
          ? durationSeconds * 1000
          : 0,
        hs_call_from_number: requestData?.didNumber || undefined,
        hs_call_to_number: phone || undefined,
        hs_timestamp: Number.isNaN(callTime.getTime())
          ? new Date().toISOString()
          : callTime.toISOString(),
        hs_call_body: `
Call Status: ${status}
Extension: ${requestData?.extension || ""}
Forwarded To: ${requestData?.name || ""}
Billsec: ${requestData?.billsec ?? ""}
Call UUID: ${requestData?.callID || ""}
SIP Call ID: ${requestData?.sipcallID || ""}
        `.trim(),
      }),
    };

    if (hubspotContactId) {
      callPayload.associations = [
        {
          to: { id: hubspotContactId },
          types: [
            {
              associationCategory: "HUBSPOT_DEFINED",
              associationTypeId: 194,
            },
          ],
        },
      ];
    }

    const response = await CRMAxiosService.axiosApi(
      "crm/v3/objects/calls",
      callPayload,
      accessToken,
      "POST",
    );

    return response;
  }

  private static async getTokenInfo(
    accessToken: string,
  ): Promise<object | null> {
    try {
      const me = await axios.get(
        `https://api.hubapi.com/oauth/v1/access-tokens/${accessToken}`,
      );
      const { user, hub_domain, scopes, user_id, app_id, hub_id } = me.data;
      return {
        user,
        hub_domain,
        scopes,
        user_id,
        app_id,
        hub_id,
      };
    } catch (error: any) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status || 500;
        const errorData = error.response?.data || error.message;
        throw new HttpException(
          status,
          `HubSpot token refresh error: ${JSON.stringify(errorData)}`,
        );
      }
      throw new HttpException(500, "Unexpected error occurred.");
    }
  }

  private static async checkHubspotConnection(
    accessToken: string,
  ): Promise<boolean> {
    try {
      await axios.get("https://api.hubapi.com/integrations/v1/me", {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
      });
      return true;
    } catch (error: any) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status || 500;
        if (status === 401) {
          return false;
        }
      }
      return false;
    }
  }

  private static resolveContactId(requestData: any): string {
    const data = requestData?.data || requestData?.contact || {};
    const id =
      requestData?.crmContactId ??
      requestData?.id ??
      requestData?.contact_id ??
      requestData?.contactId ??
      requestData?.object_id ??
      requestData?.objectId ??
      requestData?.hs_object_id ??
      data?.crmContactId ??
      data?.id ??
      data?.contact_id ??
      data?.contactId ??
      data?.object_id ??
      data?.objectId;

    if (id === undefined || id === null || String(id).trim() === "") {
      throw new HttpException(
        400,
        "id or contact_id/contactId/object_id/objectId is required.",
      );
    }

    return String(id).trim();
  }

  private static resolveContactProperties(
    requestData: any,
  ): Record<string, any> {
    const data = requestData?.data || requestData?.contact || requestData || {};

    return this.cleanUndefined({
      email: data?.email ?? data?.Email ?? requestData?.contact?.email,
      firstname:
        data?.firstname ??
        data?.firstName ??
        data?.first_name ??
        data?.name?.first ??
        requestData?.name?.first,
      lastname:
        data?.lastname ??
        data?.lastName ??
        data?.last_name ??
        data?.name?.last ??
        requestData?.name?.last,
      phone: data?.phone ?? data?.Phone,
      company:
        data?.company ??
        data?.Company ??
        data?.profile?.company ??
        requestData?.profile?.company,
    });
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

  private static async findContactIdByPhone(
    toNumber: string,
    accessToken: string,
  ): Promise<any> {
    try {
      const payload = {
        filterGroups: [
          {
            filters: [
              {
                propertyName: "phone",
                operator: "EQ",
                value: toNumber,
              },
            ],
          },
        ],
      };

      const response = await CRMAxiosService.axiosApi(
        "crm/v3/objects/contacts/search",
        payload,
        accessToken,
      );

      if (response.results.length > 0) {
        return response.results[0].id;
      }
      return null;
    } catch (error: any) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status || 500;
        const errorData = error.response?.data || error.message;
        throw new HttpException(
          status,
          `HubSpot token refresh error: ${JSON.stringify(errorData)}`,
        );
      }
      throw new HttpException(
        500,
        `Unexpected error findContactByPhone ${error.message || error}.`,
      );
    }
  }
}

