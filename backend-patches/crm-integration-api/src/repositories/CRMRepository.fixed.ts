import { HttpException } from "@/exceptions/HttpException";
import { IUser } from "@/RequestWithUser";
import { CRMModel, CRMType } from "../models/CRMModel"; // Import Mongoose model
import CommonHelper from "../helpers/CommonHelper";
import secret from "@/config/secret";
import axios from "axios";
import * as QueryString from "querystring";
import { CrmTokenModel } from "@/models/CrmTokenModel";
import path from "path";
import fs from "fs";
import mongoose from "mongoose";
import e from "express";
import { Logger } from "../utils/logger";
import { createHash, randomUUID } from "crypto";
import { web } from "webpack";
import { match } from "assert";
import CRMHelper from "@/helpers/CRMHelper";
import CRMAxiosService from "@/services/CRMAxiosService";
import FormData from "form-data";
import { MSRepository } from "./MSRepository";
import { PipeDriveRepository } from "./PipeDriveRepository";
import { ZohoRepository } from "./ZohoRepository";
import { MondayRepository } from "./MondayRepository";
import { SalesforceRepository } from "./SalesforceRepository";
import { HubspotRepository } from "./HubspotRepository";

export class CRMRepository {
  static validTypes: string[] = [
    "HUBSPOT",
    "ZOHO",
    "PIPEDRIVE",
    "MONDAY",
    "SALESFORCE",
    "MS",
    "MS_TEAMS",
  ];

  public static async getToken(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    let { type } = requestData; // Default value for type

    type = (requestData.type || "").toUpperCase();

    let tokenUrl: string;
    let data: string;
    try {
      if (type === "HUBSPOT") {
        // const hubspot = await CRMHelper.getHubspotToken(requestData, userData);
        // return hubspot;
      } else if (type === "ZOHO") {
        const zoho = await this.getZohoToken(requestData, userData);
        return zoho;
      } else if (type === "PIPEDRIVE") {
        const pipedrive = await this.getPipedriveToken(requestData, userData);
        return pipedrive;
      } else if (type === "MONDAY") {
        const monday = await this.getMondayToken(requestData, userData);
        return monday;
      } else if (type === "SALESFORCE") {
        const salesforce = await this.getSalesforceToken(requestData, userData);
        return salesforce;
      } else if (type === "MS") {
        const ms = await MSRepository.getMSToken(requestData, userData);
        return ms;
      }
    } catch (error: any) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status || 500;
        const errorData = error.response?.data || error.message;
        console.error(`${type} token error:`, errorData);
        throw new HttpException(
          status,
          `${type} token error: ${JSON.stringify(errorData)}`,
        );
      } else {
        console.error("Unexpected error getToken:", error.message || error);
        throw new HttpException(500, error.message || error);
      }
    }
  }

  // public static async getHubspotToken(requestData: any, userData: IUser): Promise<any> {

  //     let { code } = requestData
  //     if (!code) {
  //         throw new HttpException(400, 'Authorization code is required.');
  //     }
  //     const tokenUrl: string = 'https://api.hubapi.com/oauth/v1/token';
  //     const type = 'HUBSPOT';

  //     const data = QueryString.stringify({
  //         grant_type: 'authorization_code',
  //         client_id: secret.CLIENT_ID,
  //         client_secret: secret.CLIENT_SECRET,
  //         redirect_uri: secret.REDIRECT_URL,
  //         code,
  //     });


  //     const response = await axios.post(tokenUrl, data, {
  //         headers: {
  //             'Content-Type': 'application/x-www-form-urlencoded',
  //         },
  //     });
  //     const responseData = response.data;

  //     // if (responseData?.error) {
  //     //     //  return `OAuth token error: ${responseData.error}`;
  //     //     throw new HttpException(400, `OAuth token error: ${responseData.error}`);
  //     // }

  //     if (!responseData?.access_token) {
  //         throw new HttpException(400, `OAuth token error: ${responseData.error || "No access token returned"}`);
  //     }

  //     const {
  //         access_token,
  //         refresh_token,
  //         expires_in,
  //     } = responseData;

  //     const expires_at = new Date(Date.now() + expires_in * 1000);

  //     const tokenInfo = await this.getTokenInfo(access_token);

  //     await CrmTokenModel.findOneAndUpdate(
  //         { userId: userData.userUuid, companyId: userData.companyUuid, siteId: userData.siteUuid, type },
  //         {
  //             domain: userData.domain,
  //             accessToken: access_token,
  //             refreshToken: refresh_token,
  //             expiredAt: expires_at,
  //             type,
  //             tokenInfo,
  //         },
  //         { upsert: true, new: true }
  //     );

  //     return responseData;

  // }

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
    const verifier = process.env.SALESFORCE_CODE_VERIFIER;
    if (!verifier || verifier.length < 43 || verifier.length > 128) {
      throw new HttpException(
        500,
        "SALESFORCE_CODE_VERIFIER must be configured with length 43-128.",
      );
    }

    const data = QueryString.stringify({
      grant_type: "authorization_code",
      client_id: process.env.SALESFORCE_CLIENT_ID,
      client_secret: process.env.SALESFORCE_CLIENT_SECRET,
      redirect_uri: secret.REDIRECT_URL,
      code: decodeURIComponent(code),
      code_verifier: verifier,
    });


    const response = await axios.post(tokenUrl, data, {
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
    });

    if (response.data?.error) {
      return `OAuth token error: ${response.data.error}`;
    }

    const {
      access_token,
      refresh_token,
      instance_url,
      id,
      issued_at,
      signature,
    } = response.data;

    const expires_in = 3600; // Salesforce tokens are valid for 1 hour
    const expires_at = new Date(Date.now() + expires_in * 1000);

    // Save to DB (update or create)
    await CrmTokenModel.findOneAndUpdate(
      {
        userId: userData.userUuid,
        type,
        companyId: userData.companyUuid,
        siteId: userData.siteUuid,
      },
      {
        accessToken: access_token,
        refreshToken: refresh_token,
        expiredAt: expires_at,
        type,
        tokenInfo: { instance_url, id, issued_at, signature },
        domain: userData.domain,
      },
      { upsert: true, new: true },
    );

    return response.data;
  }

  public static async getZohoToken(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    return ZohoRepository.getToken(requestData, userData);
  }

  public static async getPipedriveToken(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    return PipeDriveRepository.getToken(requestData, userData);
  }

  public static async webhookSubscribePipeDrive(
    api_domain: string,
    access_token: string,
  ): Promise<any> {
    return PipeDriveRepository.webhookSubscribePipeDrive(
      api_domain,
      access_token,
    );
  }

  public static async getMondayToken(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    let { code } = requestData;
    if (!code) {
      throw new HttpException(400, "Authorization code is required.");
    }
    const tokenUrl: string = "https://auth.monday.com/oauth2/token";
    const type = "MONDAY";

    const data = QueryString.stringify({
      grant_type: "authorization_code",
      client_id: process.env.MONDAY_CLIENT_ID,
      client_secret: process.env.MONDAY_CLIENT_SECRET,
      redirect_uri: secret.REDIRECT_URL,
      code,
    });
    Logger.info("Monday token request data:", data);


    const response = await axios.post(tokenUrl, data, {
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
    });

    Logger.info("Monday token response:", response.data);
    // if (response.data?.error) {
    //     return `OAuth token error: ${response.data.error}`;
    //     //throw new HttpException(400, `OAuth token error: ${response.data.error}`);
    // }
    //return response.data;

    const { access_token, refresh_token, expires_in, scope, api_domain } =
      response.data;

    const tokenInfo = {
      scope,
      api_domain,
    };

    const expires_at = new Date(Date.now() + expires_in * 1000);

    // Save to DB (update or create)
    await CrmTokenModel.findOneAndUpdate(
      {
        userId: userData.userUuid,
        type,
        companyId: userData.companyUuid,
        siteId: userData.siteUuid,
      },
      {
        accessToken: access_token,
        refreshToken: refresh_token,
        expiredAt: expires_at,
        type,
        tokenInfo,
        domain: userData.domain,
      },
      { upsert: true, new: true },
    );

    return response.data;
  }

  public static async settings(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    // try {
    const { settings, type, id } = requestData;

    // If ID is provided, update the document with that _id
    if (id) {
      const crmSettingsExist = await CRMModel.findOne({
        _id: new mongoose.Types.ObjectId(id), // âœ… Use _id
        type,
        /* Scoped to the owner. Without these two keys the filter matched on
           _id and type alone, so any signed-in caller holding an integration's
           id could reach it -- including one belonging to another company. The
           frontend hands that id back to the browser. These are the same two
           keys settingsGet filters on four lines below. */
        companyId: userData.companyUuid,
        createdById: userData.userUuid,
      });
      if (!crmSettingsExist) {
        /* Deliberately the same 404 as a genuinely missing row. "Not yours"
           and "not there" are one answer to someone who should not have it. */
        throw new HttpException(
          404,
          "CRM settings record not found with given id.",
        );
      }
      const crmSettings = await CRMModel.findOneAndUpdate(
        {
          _id: new mongoose.Types.ObjectId(id), // âœ… Use _id
          type,
          /* The same scope again rather than trusting the findOne above. The
             two run as separate queries with nothing holding them together,
             so the write must stand on its own: between the check and the
             update the row can be moved, re-owned or deleted. This is the
             query that actually changes another company's data. */
          companyId: userData.companyUuid,
          createdById: userData.userUuid,
        },
        {
          $set: {
            settings,
            type,
          },
        },
        {
          new: true,
          lean: true,
        },
      );
      return crmSettings;
    } else {
      // No ID provided, create new settings
      const crmSettings = await CRMModel.create({
        companyId: userData.companyUuid,
        siteId: userData.siteUuid,
        createdById: userData.userUuid,
        type,
        settings,
      });

      return crmSettings;
    }
    // } catch (error: any) {
    //     console.error("settings error:", error.message || error);
    //     throw new HttpException(500, `Unexpected error occurred ${error.message}`);
    // }
  }

  public static async settingsGet(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    let { type } = requestData;
    type = (type || "").toUpperCase();

    const query = {
      companyId: userData.companyUuid,
      //  siteId: userData.siteUuid || null,
      createdById: userData.userUuid,
      type,
    };


    const crmSettings = await CRMModel.findOne(query).lean();

    let account_detail: any = null;
    if (type == "HUBSPOT") {
      const accessToken = await CRMHelper.getUserHubspotToken(
        userData?.userUuid,
        "HUBSPOT",
      );
      if (accessToken) {
        requestData.accessToken = accessToken;
        account_detail = await this.accountDetail(requestData);
      } else {
      }
    } else if (type == "PIPEDRIVE") {
      const accessToken = await this.getUserPipeDriveToken(userData?.userUuid);
      if (accessToken) {
        requestData.accessToken = accessToken;
        account_detail = await this.accountDetail(requestData);
      } else {
      }
    } else if (type == "MONDAY") {
      const accessToken = await this.getUserMondayToken(userData?.userUuid);
      if (accessToken) {
        requestData.accessToken = accessToken;
        account_detail = await this.accountDetail(requestData);
      } else {
      }
    } else if (type == "SALESFORCE") {
      account_detail = await SalesforceRepository.accountDetail({}, userData);
    } else if (type == "ZOHO") {
      const accessToken = await this.getUserZOHOToken(userData?.userUuid);
      if (accessToken) {
        requestData.accessToken = accessToken;
        account_detail = await this.accountDetail(requestData);
      } else {
      }
    } else if (type == "MS_TEAMS") {
      const accessToken = await MSRepository.getUserMSToken(userData?.userUuid);
      if (accessToken) {
        account_detail = await MSRepository.getTokenInfo(accessToken);
      } else {
      }
    }

    return {
      crmSettings,
      email:
        account_detail?.email ||
        account_detail?.user ||
        account_detail?.user_id ||
        null,
    };
  }

  public static async settingsGetAll(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const query = {
      companyId: userData.companyUuid,
      //  siteId: userData.siteUuid || null,
      createdById: userData.userUuid,
    };


    const crmSettings = await CRMModel.find(query);

    return crmSettings;
  }

  public static async createCallLog(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const crmSettings = await this.settingsGetAll(requestData, userData);
    const enabledSettings = crmSettings.filter(
      (setting: any) =>
        setting?.type && setting?.settings?.syncCallLogs === true,
    );

    if (enabledSettings.length === 0) {
      return {
        success: false,
        message: "No CRM integrations have call log sync enabled.",
        results: [],
      };
    }

    const handlers: Record<string, () => Promise<any>> = {
      [CRMType.HUBSPOT]: () =>
        HubspotRepository.createCallLog(requestData, userData),
      [CRMType.ZOHO]: () => ZohoRepository.createCallLog(requestData, userData),
      [CRMType.PIPEDRIVE]: () =>
        PipeDriveRepository.createCallLog(requestData, userData),
      [CRMType.MONDAY]: () =>
        MondayRepository.createCallLog(requestData, userData),
      [CRMType.SALESFORCE]: () =>
        SalesforceRepository.createCallLog(requestData, userData),
      [CRMType.MS_TEAMS]: () =>
        MSRepository.createCallLog(requestData, userData),
    };

    const results: any[] = [];
    const crmRecordIds: Record<string, string | null> = {};
    for (const setting of enabledSettings) {
      const rawType = String(setting.type).toUpperCase();
      const type = rawType === "MS" ? CRMType.MS_TEAMS : rawType;
      const createLog = handlers[type];
      const idKey = this.getCallLogCrmRecordIdKey(type);

      if (!createLog) {
        results.push({
          success: false,
          type,
          error: `Call log sync is not supported for ${type}.`,
        });
        continue;
      }

      try {
        const result = await createLog();
        const crmRecordId = this.extractCallLogCrmRecordId(type, result);
        if (idKey) {
          crmRecordIds[idKey] = crmRecordId;
        }

        results.push({
          success: true,
          type,
          crmRecordId,
          result,
        });
      } catch (error: any) {
        const errorMessage = axios.isAxiosError(error)
          ? JSON.stringify(error.response?.data || error.message)
          : error?.message || String(error);

        Logger.error(
          "CRM createCallLog",
          `${type} call log failed: ${errorMessage}`,
        );
        results.push({
          success: false,
          type,
          error: errorMessage,
        });
      }
    }

    return {
      success: results.some((result) => result.success),
      ...crmRecordIds,
      results,
    };
  }

  private static getCallLogCrmRecordIdKey(type: string): string | null {
    switch (String(type || "").toUpperCase()) {
      case CRMType.HUBSPOT:
        return "hubspotId";
      case CRMType.ZOHO:
        return "zohoId";
      case CRMType.PIPEDRIVE:
        return "pipedriveId";
      case CRMType.MONDAY:
        return "mondayId";
      case CRMType.SALESFORCE:
        return "salesforceId";
      case CRMType.MS_TEAMS:
        return "msTeamsId";
      default:
        return null;
    }
  }

  private static extractCallLogCrmRecordId(
    type: string,
    result: any,
  ): string | null {
    const normalizedType = String(type || "").toUpperCase();
    let crmRecordId: any = null;

    switch (normalizedType) {
      case CRMType.HUBSPOT:
        crmRecordId = result?.id;
        break;
      case CRMType.ZOHO:
        crmRecordId = result?.data?.[0]?.details?.id || result?.data?.[0]?.id;
        break;
      case CRMType.PIPEDRIVE:
        crmRecordId = result?.data?.id || result?.id;
        break;
      case CRMType.MONDAY:
        crmRecordId = result?.item_id || result?.item?.id;
        break;
      case CRMType.SALESFORCE:
        crmRecordId = result?.id;
        break;
      case CRMType.MS_TEAMS:
        crmRecordId = result?.message_id || result?.message?.id;
        break;
      default:
        crmRecordId = result?.id;
        break;
    }

    const value = String(crmRecordId ?? "").trim();
    return value || null;
  }

  // //when array of contacts check
  // public static async searchContactHubspotMultiple(
  //   requestData: any,
  //   userData: IUser,
  // ): Promise<any> {
  //   let { properties } = requestData;

  //   const filterGroups = properties.map((property: any) => ({
  //     filters: [
  //       { propertyName: "email", operator: "EQ", value: property.email },
  //     ],
  //   }));

  //   const accessToken = await CRMHelper.getUserHubspotToken(userData?.userUuid);
  //   //const accessToken = await CRMHelper.getUserHubspotToken("063d19fa-70ea-49f6-ae57-a181ce9123a5");
  //   if (accessToken === null) {
  //     return "No Access Token Found";
  //   }

  //   try {
  //     const response = await CRMAxiosService.axiosApi(
  //       "crm/v3/objects/contacts/search",
  //       { filterGroups },
  //       accessToken,
  //     );

  //     return response.data;
  //   } catch (error: any) {
  //     // Safe Axios error handling
  //     if (axios.isAxiosError(error)) {
  //       const status = error.response?.status || 500;
  //       const errorData = error.response?.data || error.message;
  //       console.error("HubSpot token error:", errorData);

  //       throw new HttpException(
  //         status,
  //         `HubSpot token error: ${JSON.stringify(errorData)}`,
  //       );
  //     } else {
  //       // Non-Axios errors
  //       console.error(
  //         "searchContactHubspotMultiple error:",
  //         error.message || error,
  //       );
  //       throw new HttpException(500, "Unexpected error occurred.");
  //     }
  //   }
  // }

  // //when single contact check
  // public static async searchContactHubspot(
  //   requestData: any,
  //   userData: IUser,
  // ): Promise<any> {
  //   let { properties } = requestData;

  //   const accessToken = await CRMHelper.getUserHubspotToken(userData?.userUuid);
  //   //const accessToken = await CRMHelper.getUserHubspotToken("063d19fa-70ea-49f6-ae57-a181ce9123a5");
  //   if (accessToken === null) {
  //     return "No Access Token Found";
  //   }
  //   try {
  //     let payload: any = {};
  //     if (properties.email) {
  //       payload = {
  //         filterGroups: [
  //           {
  //             filters: [
  //               {
  //                 propertyName: "email",
  //                 operator: "EQ",
  //                 value: properties.email,
  //               },
  //             ],
  //           },
  //         ],
  //       };
  //     } else {
  //       payload = {
  //         filterGroups: [
  //           {
  //             filters: [
  //               {
  //                 propertyName: "hs_object_id",
  //                 operator: "EQ",
  //                 value: properties.objectId,
  //               },
  //             ],
  //           },
  //         ],
  //       };
  //     }

  //     const response = await CRMAxiosService.axiosApi(
  //       "crm/v3/objects/contacts/search",
  //       payload,
  //       accessToken,
  //     );

  //     return response.results; //return contact id
  //   } catch (error: any) {
  //     // Safe Axios error handling
  //     if (axios.isAxiosError(error)) {
  //       const status = error.response?.status || 500;
  //       const errorData = error.response?.data || error.message;
  //       console.error("HubSpot get conatct error:", errorData);
  //       //Logger.error('searchContactHubspot', `error while searching hubspot conatct ${errorData}`)

  //       throw new HttpException(
  //         status,
  //         `HubSpot token error: ${JSON.stringify(errorData)}`,
  //       );
  //     } else {
  //       // Non-Axios errors
  //       console.error("Unexpected error:", error.message || error);
  //       throw new HttpException(
  //         500,
  //         `Unexpected error occurred. ${error.message || error}`,
  //       );
  //     }
  //   }
  // }

  // public static async searchContactByObjectIdHubspot(
  //   requestData: any,
  //   userData: IUser,
  // ): Promise<any> {
  //   const { objectId } = requestData;

  //   const accessToken = await CRMHelper.getUserHubspotToken(userData?.userUuid);
  //   //const accessToken = await CRMHelper.getUserHubspotToken("063d19fa-70ea-49f6-ae57-a181ce9123a5");
  //   if (accessToken === null) {
  //     return "No Access Token Found";
  //   }
  //   try {
  //     const response = await CRMAxiosService.axiosApi(
  //       `crm/v3/objects/contacts/${objectId}`,
  //       {},
  //       accessToken,
  //       "GET",
  //     );

  //     return response; //return contact id
  //   } catch (error: any) {
  //     // Safe Axios error handling
  //     if (axios.isAxiosError(error)) {
  //       const status = error.response?.status || 500;
  //       const errorData = error.response?.data || error.message;
  //       console.error("HubSpot get conatct error:", errorData);
  //       //Logger.error('searchContactHubspot', `error while searching hubspot conatct ${errorData}`)

  //       throw new HttpException(
  //         status,
  //         `HubSpot token error: ${JSON.stringify(errorData)}`,
  //       );
  //     } else {
  //       // Non-Axios errors
  //       console.error("Unexpected error:", error.message || error);
  //       throw new HttpException(
  //         500,
  //         `Unexpected error occurred. ${error.message || error}`,
  //       );
  //     }
  //   }
  // }

  // public static async createContact(
  //   requestData: any,
  //   userData: IUser,
  // ): Promise<any> {
  //   let { properties: contactData } = requestData;

  //   const accessToken = await CRMHelper.getUserHubspotToken(userData?.userUuid);
  //   //const accessToken = await CRMHelper.getUserHubspotToken("063d19fa-70ea-49f6-ae57-a181ce9123a5");
  //   if (accessToken === null) {
  //     return "No Access Token Found";
  //   }

  //   try {
  //     const response = await axios.post(
  //       "https://api.hubapi.com/crm/v3/objects/contacts",
  //       {
  //         properties: contactData,
  //       },
  //       {
  //         headers: {
  //           Authorization: `Bearer ${accessToken}`,
  //           "Content-Type": "application/json",
  //         },
  //       },
  //     );

  //     return response.data;
  //   } catch (error: any) {
  //     // Safe Axios error handling
  //     if (axios.isAxiosError(error)) {
  //       const status = error.response?.status || 500;
  //       const errorData = error.response?.data || error.message;
  //       console.error("HubSpot token error:", errorData);

  //       throw new HttpException(
  //         status,
  //         `HubSpot token error: ${JSON.stringify(errorData)}`,
  //       );
  //     } else {
  //       // Non-Axios errors
  //       console.error("Unexpected error:", error.message || error);
  //       throw new HttpException(500, "Unexpected error occurred.");
  //     }
  //   }
  // }

  public static async createContactZoho(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    return ZohoRepository.createContact(requestData, userData);
  }

  public static async createContactPipeDrive(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    return PipeDriveRepository.createContact(requestData, userData);
  }

  public static async createMondayBoard(
    accessToken: string,
    name: string,
  ): Promise<any> {
    const mutation = `
                            mutation {
                            create_board(board_name: "${name}", board_kind: public) {
                                id
                            }
                            }
                        `;

    const response = await axios.post(
      "https://api.monday.com/v2",
      { query: mutation },
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
      },
    );

    return response.data.data.create_board;
  }

  public static async findMondayBoardByName(
    accessToken: string,
    boardName: string,
  ): Promise<number | null> {
    const query = `
                        query {
                        boards {
                            id
                            name
                        }
                        }
                    `;

    const response = await axios.post(
      "https://api.monday.com/v2",
      { query },
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
      },
    );

    const board = response.data?.data?.boards?.find(
      (b: any) => b.name.toLowerCase() === boardName.toLowerCase(),
    );

    return board ? board.id : null;
  }

  public static async getBoardColumns(
    accessToken: string,
    boardId: string,
  ): Promise<any> {
    const query = `
                query {
                boards(ids: ${boardId}) {
                    columns {
                    id
                    title
                    type
                    }
                }
                }
            `;

    const response = await axios.post(
      "https://api.monday.com/v2",
      { query },
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
      },
    );

    return response.data.data.boards[0].columns;
  }

  public static async createContactMonday(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    try {
      const { data } = requestData;
      const accessToken = await this.getUserMondayToken(userData?.userUuid);
      if (!accessToken) return "No Access Token Found";

      const boardName = "Capanicus Contacts Code2";
      const existingBoardId = await this.findMondayBoardByName(
        accessToken,
        boardName,
      );

      const boardId =
        existingBoardId ||
        (await this.createMondayBoard(accessToken, boardName)).id;

      const columns = await this.getBoardColumns(accessToken, boardId);

      const getColumnIdByTitle = (title: string) => {
        const col = columns.find((c: any) =>
          c.title.toLowerCase().includes(title.toLowerCase()),
        );
        return col?.id;
      };

      const columnValues: any = {};

      if (data.email) {
        const emailColId = getColumnIdByTitle("email");
        if (emailColId)
          columnValues[emailColId] = { email: data.email, text: data.email };
      }

      if (data.phone) {
        const phoneColId = getColumnIdByTitle("phone");
        if (phoneColId) columnValues[phoneColId] = data.phone;
      }

      if (data.company) {
        const companyColId = getColumnIdByTitle("company");
        if (companyColId) columnValues[companyColId] = data.company;
      }

      const itemName = data.name || "Unnamed Contact";

      const mutation = `
      mutation ($boardId: ID!, $itemName: String!, $columnVals: JSON!) {
        create_item(board_id: $boardId, item_name: $itemName, column_values: $columnVals) {
          id
        }
      }
    `;

      const response = await axios.post(
        "https://api.monday.com/v2",
        {
          query: mutation,
          variables: {
            boardId,
            itemName,
            columnVals: JSON.stringify(columnValues),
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
      console.error("Error:", error?.response?.data || error.message);
      throw new Error("Failed to create contact in Monday.");
    }
  }

  public static async fetchMondayContacts(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    try {
      const { board_id } = requestData;



      const accessToken = await this.getUserMondayToken(userData?.userUuid);
      if (accessToken === null) {
        return "No Access Token Found Monday";
      }

      const query = `
                    query ($board_id: [ID!]) {
                    boards(ids: $board_id) {
                        items {
                        id
                        name
                        column_values {
                            id
                            text
                        }
                        }
                    }
                    }
                `;

      const variables = { board_id };

      const response = await axios.post(
        "https://api.monday.com/v2",
        { query, variables },
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
        },
      );

      const items = response.data?.data?.boards[0]?.items || [];

      return items;
    } catch (error: any) {
      // Safe Axios error handling
      if (axios.isAxiosError(error)) {
        const status = error.response?.status || 500;
        const errorData = error.response?.data || error.message;
        console.error("HubSpot token error:", errorData);

        throw new HttpException(
          status,
          `HubSpot token error: ${JSON.stringify(errorData)}`,
        );
      } else {
        // Non-Axios errors
        console.error("Unexpected error:", error.message || error);
        throw new HttpException(500, "Unexpected error occurred.");
      }
    }
  }

  //Refresh Token dude
  // static async getUserHubspotToken(userId: string): Promise<string | null> {
  //     const record = await CrmTokenModel.findOne({ userId, type: "HUBSPOT" });

  //     if (!record) return null;

  //     const now = new Date();

  //     // If token is still valid, return it
  //     if (record.expiredAt && new Date(record.expiredAt) > now) {
  //         return record.accessToken;
  //     }

  //     // Token expired, refresh it
  //     try {
  //         const refreshResponse = await axios.post(
  //             'https://api.hubapi.com/oauth/v1/token',
  //             new URLSearchParams({
  //                 grant_type: 'refresh_token',
  //                 client_id: process.env.CLIENT_ID!,
  //                 client_secret: process.env.CLIENT_SECRET!,
  //                 refresh_token: record.refreshToken,
  //             }),
  //             {
  //                 headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  //             }
  //         );

  //         const { access_token, refresh_token, expires_in } = refreshResponse.data;

  //         // Update the DB record with new tokens and expiration
  //         record.accessToken = access_token;
  //         if (refresh_token) record.refreshToken = refresh_token;
  //         record.expiredAt = new Date(Date.now() + expires_in * 1000);

  //         await record.save();

  //         return access_token;
  //     } catch (error: any) {
  //         if (axios.isAxiosError(error)) {
  //             const status = error.response?.status || 500;
  //             const errorData = error.response?.data || error.message;
  //             console.error('HubSpot token refresh error:', errorData);

  //             throw new HttpException(status, `HubSpot token refresh error: ${JSON.stringify(errorData)}`);
  //         } else {
  //             console.error('Unexpected error getUserHubspotToken:', error.message || error);
  //             throw new HttpException(500, error.message || error);
  //         }
  //     }
  // }
  static async getUserZOHOToken(userId: string): Promise<string | null> {
    return ZohoRepository.getUserZOHOToken(userId);
  }
  static async getUserPipeDriveToken(userId: string): Promise<string | null> {
    return PipeDriveRepository.getUserPipeDriveToken(userId);
  }
  static async getUserMondayToken(userId: string): Promise<string | null> {
    return await MondayRepository.getUserMondayToken(userId);
  }
  static async getTokenInfo(accessToken: string): Promise<object | null> {
    try {
      const me = await axios.get(
        `https://api.hubapi.com/oauth/v1/access-tokens/${accessToken}`,
      );

      const { user, hub_domain, scopes, user_id, app_id, hub_id } = me.data;

      const tokenInfo = {
        user,
        hub_domain,
        scopes,
        user_id,
        app_id,
        hub_id,
      };

      return tokenInfo;
    } catch (error: any) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status || 500;
        const errorData = error.response?.data || error.message;
        console.error("HubSpot token refresh error:", errorData);

        throw new HttpException(
          status,
          `HubSpot token refresh error: ${JSON.stringify(errorData)}`,
        );
      } else {
        console.error("Unexpected error:", error.message || error);
        throw new HttpException(500, "Unexpected error occurred.");
      }
    }
  }
  static async accountDetail(
    requestData: any,
  ): Promise<object | null | undefined> {
    try {
      const { accessToken, type } = requestData;

      const validTypes = [
        "ZOHO",
        "PIPEDRIVE",
        "HUBSPOT",
        CRMType.MONDAY,
        CRMType.SALESFORCE,
        CRMType.ZENDESK,
      ];
      if (!validTypes.includes(type.toUpperCase())) {
        throw new HttpException(
          400,
          "Invalid CRM type specified for token info.",
        );
      }
      if (type.toUpperCase() == "ZOHO") {
        const userInfoResp = await axios.get(
          "https://www.zohoapis.com/crm/v2/users?type=CurrentUser",
          {
            headers: { Authorization: `Zoho-oauthtoken ${accessToken}` },
          },
        );

        const { user, ...rest } = userInfoResp.data?.users?.[0] || {};
        return { user, ...rest };
      } else if (type.toUpperCase() == "PIPEDRIVE") {
        return PipeDriveRepository.accountDetailByAccessToken(accessToken);
      } else if (type.toUpperCase() == "HUBSPOT") {
        const userInfoResp = await axios.get(
          `https://api.hubapi.com/oauth/v1/access-tokens/${accessToken}`,
          {
            headers: { Authorization: `Bearer ${accessToken}` },
          },
        );
        return userInfoResp.data;
      } else if (type.toUpperCase() == CRMType.MONDAY) {
        const userInfoResp = MondayRepository.fetchCurrentUser(accessToken);
        return userInfoResp;
      } else if (type.toUpperCase() == CRMType.SALESFORCE) {
        const userInfoResp = await axios.get(
          `https://login.salesforce.com/services/oauth2/userinfo`,
          {
            headers: {
              Authorization: `Bearer ${accessToken}`,
            },
          },
        );
        return userInfoResp.data;
      }
    } catch (error: any) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status || 500;
        const errorData = error.response?.data || error.message;
        console.error("HubSpot token refresh error:", errorData);

        throw new HttpException(
          status,
          `HubSpot token refresh error: ${JSON.stringify(errorData)}`,
        );
      } else {
        console.error("Unexpected error:", error.message || error);
        throw new HttpException(500, error.message || error);
      }
    }
  }

  // public static async saveToken(requestData: any, userData: IUser): Promise<any> {
  //     try {

  //         const {
  //             access_token,
  //             refresh_token,
  //             expires_in,
  //         } = requestData

  //         const expires_at = new Date(Date.now() + expires_in * 1000);

  //         // Save to DB (update or create)
  //         await CrmTokenModel.findOneAndUpdate(
  //             { userId: userData.userUuid },
  //             { accessToken: access_token, refreshToken: refresh_token, expiredAt: expires_at },
  //             { upsert: true, new: true }
  //         );

  //         return "Token saved successfully";

  //     } catch (error: any) {
  //         // Safe Axios error handling
  //         if (axios.isAxiosError(error)) {
  //             const status = error.response?.status || 500;
  //             const errorData = error.response?.data || error.message;
  //             console.error('HubSpot token error:', errorData);

  //             throw new HttpException(status, `HubSpot token error: ${JSON.stringify(errorData)}`);
  //         } else {
  //             // Non-Axios errors
  //             console.error('Unexpected error:', error.message || error);
  //             throw new HttpException(500, 'Unexpected error occurred.');
  //         }
  //     }
  // }
  public static async isConnected(
    _requestData: any,
    userData: IUser,
  ): Promise<any> {
    try {
      const result = await CrmTokenModel.aggregate([
        { $match: { userId: userData.userUuid } },
        { $group: { _id: "$type" } },
        {
          $project: {
            _id: 0,
            is_connected: { $literal: true },
            is_integrated: { $literal: true },
            type: "$_id",
          },
        },
      ]);

      const mondayAppUrl = process.env.MONDAY_CLIENT_ID
        ? `https://auth.monday.com/oauth2/authorize?${new URLSearchParams({
            client_id: process.env.MONDAY_CLIENT_ID,
            response_type: "install",
          }).toString()}`
        : null;

      if (result.length > 0) {
        const mondayIndex = result.findIndex((item) => item.type === "MONDAY");
        if (mondayIndex === -1) {
          result.push({
            is_connected: false,
            is_integrated: false,
            type: "MONDAY",
            app_url: mondayAppUrl,
          });
        } else {
          result[mondayIndex] = {
            ...result[mondayIndex],
            app_url: mondayAppUrl,
          };
        }
        return result;
      }

      return [
        {
          is_connected: false,
          is_integrated: false,
          type: "HUBSPOT",
        },
        {
          is_connected: false,
          is_integrated: false,
          type: "MONDAY",
          app_url: mondayAppUrl,
        },
      ];
    } catch (error: any) {
      if (error?.status) {
        throw error;
      }
      console.error("Unexpected error:", error.message || error);
      throw new HttpException(500, error.message || error);
    }
  }

  public static async checkHubspotConnection(
    accessToken: string,
  ): Promise<boolean> {
    try {
      const response = await axios.get(
        "https://api.hubapi.com/integrations/v1/me",
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
        },
      );


      return true; // token is valid
    } catch (error: any) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status || 500;
        if (status === 401) {
          return false; // token expired or invalid
        }
      }
      return false;
    }
  }

  public static async webhookOLD(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const events = requestData;
    const collection = mongoose.connection.collection("webhooks");

    try {
      if (!Array.isArray(events) || events.length === 0) {
        return "No events received.";
      }

      for (const event of events) {
        const {
          objectId, // HubSpot contact ID
          subscriptionType,
          portalId,
          occurredAt,
          changeSource,
        } = event;

        //  if (subscriptionType.startsWith("contact.")) {
        if (subscriptionType === "contact.creation") {
          await collection.insertOne({
            data: event,
            subscriptionType,
            type: "HUBSPOT",
            receivedAt: new Date(),
            occurredAt,
          });
          if (changeSource === "CRM_UI") {
            const hubspotAccount = await CrmTokenModel.findOne({
              "tokenInfo.hub_id": portalId,
              type: "HUBSPOT",
            });
            if (!hubspotAccount) {
              console.warn(`No user found for HubSpot portal ${portalId}`);
              return;
            }

            // const accessToken = await CRMHelper.getUserHubspotToken(userData.userUuid);
            const accessToken = hubspotAccount.accessToken;
            const userId = hubspotAccount.userId;

            // fetch contact details
            const response = await axios.get(
              `https://api.hubapi.com/crm/v3/objects/contacts/${objectId}?properties=email,firstname,lastname,phone,company`,
              {
                headers: { Authorization: `Bearer ${accessToken}` },
              },
            );

            const contact = response.data;

            const collection2 =
              mongoose.connection.collection("contacts_webhook");
            await collection2.insertOne({
              crmType: "HUBSPOT",
              crmId: contact.id,
              email: contact.properties.email,
              firstName: contact.properties.firstname,
              lastName: contact.properties.lastname,
              phone: contact.properties.phone,
              company: contact.properties.company,
              createdById: userId,
            });
          }
        }
      }

      return events;
    } catch (err) {
      console.error("Error handling HubSpot webhook:", err);
      throw new HttpException(500, "Unexpected error occurred.");
    }
  }

  public static async getHubspotContact(
    contactId: string,
    accessToken: string,
  ) {
    try {
      const response = await axios.get(
        `https://api.hubapi.com/crm/v3/objects/contacts/${contactId}?properties=email,firstname,lastname,phone,company`,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
        },
      );
      const data = response.data;
      const collection = mongoose.connection.collection("contacts_webhook");
      await collection.insertOne({
        data,
        type: "HUBSPOT",
      });
    } catch (error: any) {
      console.error(
        "Error fetching HubSpot contact:",
        error.response?.data || error.message,
      );
      throw new HttpException(500, "Failed to fetch HubSpot contact.");
    }
  }

  public static async findContactByPhone(
    toNumber: string,
    accessToken: string,
  ): Promise<any> {
    try {
      const phoneNumber = toNumber;
      const payload = {
        filterGroups: [
          {
            filters: [
              {
                propertyName: "phone",
                operator: "EQ",
                value: phoneNumber,
              },
            ],
          },
        ],
      };

      const res = await CRMAxiosService.axiosApi(
        "crm/v3/objects/contacts/search",
        payload,
        accessToken,
      );


      if (res.results.length > 0) {
        return res.results[0].id; // return contactId
      }
      return null;
    } catch (error: any) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status || 500;
        const errorData = error.response?.data || error.message;
        console.error("HubSpot token refresh error:", errorData);

        throw new HttpException(
          status,
          `HubSpot token refresh error: ${JSON.stringify(errorData)}`,
        );
      } else {
        console.error("Unexpected error:", error.message || error);
        throw new HttpException(
          500,
          `Unexpected error findContactByPhone ${error.message || error}.`,
        );
      }
    }
  }

  //hubspot call logs
  public static async logCall(requestData: any, userData: IUser): Promise<any> {
    const { toNumber, notes, fromNumber, durationMs } = requestData;


    const accessToken = await CRMHelper.getUserHubspotToken(
      userData?.userUuid,
      "HUBSPOT",
    );
    if (accessToken === null) {
      return "No Access Token Found Hubspot";
    }
    const contactId: any = await CRMRepository.findContactByPhone(
      toNumber,
      accessToken,
    );

    // try {
    const body: any = {
      properties: {
        hs_timestamp: new Date().toISOString(),
        hs_call_title: `Call with ${toNumber}`,
        hs_call_body: notes,
        hs_call_from_number: fromNumber,
        hs_call_to_number: toNumber,
        hs_call_status: "COMPLETED", // or NO_ANSWER, BUSY, etc.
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
            associationTypeId: 194, // âœ… Call â†’ Contact
          },
        ],
      });
    }

    const res = await CRMAxiosService.axiosApi(
      "crm/v3/objects/calls",
      body,
      accessToken,
    );

    return res;
    // } catch (error: any) {
    //     if (axios.isAxiosError(error)) {
    //         const status = error.response?.status || 500;
    //         const errorData = error.response?.data || error.message;
    //         console.error('HubSpot token refresh error:', errorData);

    //         throw new HttpException(status, `HubSpot token refresh error: ${JSON.stringify(errorData)}`);
    //     } else {
    //         console.error('Unexpected error:', error.message || error);
    //         throw new HttpException(500, error.message || error

    //         );
    //     }
    // }
  }

  //WEBHOOKS

  // public static async webhookHubSpot(requestData: any): Promise<any> {
  //   const events = Array.isArray(requestData) ? requestData : [requestData];
  //   const webhooksCollection = mongoose.connection.collection("webhooks");
  //   const contactsCollection2 =
  //     mongoose.connection.collection("contacts_webhook");
  //   const contactsCollection = mongoose.connection.collection("contacts");
  //   try {
  //     for (const event of events) {
  //       const { eventId, objectId, subscriptionType, portalId, changeSource } =
  //         event;
  //       Logger.info(
  //         "webhookHubSpot",
  //         `event data ${eventId},${objectId},${changeSource},${subscriptionType}`,
  //       );

  //       if (
  //         (subscriptionType === "object.creation" ||
  //           subscriptionType === "object.propertyChange" ||
  //           subscriptionType === "contact.creation") &&
  //         changeSource == "CRM_UI"
  //       ) {
  //         Logger.info(
  //           "HUBSPOT",
  //           `Webhook received for contactId = ${objectId}, eventId = ${eventId}`,
  //         );

  //         const hubspotAccount = await CrmTokenModel.findOne({
  //           "tokenInfo.hub_id": Number(portalId),
  //           type: "HUBSPOT",
  //         });

  //         if (!hubspotAccount) {
  //           Logger.warn(
  //             "HUBSPOT",
  //             `No HubSpot account found for portalId = ${portalId}`,
  //           );
  //           continue;
  //         }

  //         const accessToken = await CRMHelper.getUserHubspotToken(
  //           hubspotAccount.userId,
  //         );

  //         // ðŸ”Ž Fetch full contact details
  //         const response = await axios.get(
  //           `https://api.hubapi.com/crm/v3/objects/contacts/${objectId}?properties=email,firstname,lastname,phone,company`,
  //           { headers: { Authorization: `Bearer ${accessToken}` } },
  //         );

  //         const contact = response.data;

  //         return {
  //           success: true,
  //           contact,
  //           hubspotAccount,
  //           subscriptionType,
  //           belongsTo: "HUBSPOT",
  //         };
  //       }
  //     }
  //   } catch (err: any) {
  //     Logger.error("HUBSPOT Webhook error", `${err.message || err}`);
  //   }
  // }

  public static async webhookZoho(
    requestData: any,
    userData?: IUser,
  ): Promise<any> {
    return ZohoRepository.webhook(requestData, userData);
  }
  public static async webhookPipeDrive(
    requestData: any,
    userData?: IUser,
  ): Promise<any> {
    return PipeDriveRepository.webhook(requestData);
  }

  //not used yet
  // public static async createMultipleContacts(
  //   requestData: any,
  //   userData: IUser,
  // ): Promise<any> {
  //   const { contacts } = requestData;


  //   // const user_id = "063d19fa-70ea-49f6-ae57-a181ce9123a5";
  //   const user_id = userData?.userUuid;

  //   const accessToken = await CRMHelper.getUserHubspotToken(user_id);
  //   if (accessToken === null) {
  //     Logger.warn("HUBSPOT", `No access token found in db`);
  //     return "No Access Token Found Hubspot";
  //   }

  //   try {
  //     const response = await axios.post(
  //       "https://api.hubapi.com/crm/v3/objects/contacts/batch/create",
  //       {
  //         inputs: contacts.map((contact) => ({
  //           properties: {
  //             email: contact.email,
  //             firstname: contact.firstname,
  //             lastname: contact.lastname,
  //             phone: contact.phone,
  //             company: contact.company,
  //           },
  //         })),
  //       },
  //       {
  //         headers: {
  //           Authorization: `Bearer ${accessToken}`,
  //           "Content-Type": "application/json",
  //         },
  //       },
  //     );

  //     Logger.info("HUBSPOT", `mutiple contact created`);
  //     return response.data;
  //   } catch (error: any) {
  //     if (axios.isAxiosError(error)) {
  //       const status = error.response?.status || 500;
  //       const errorData = error.response?.data || error.message;
  //       console.error("HubSpot token refresh error:", errorData);

  //       throw new HttpException(
  //         status,
  //         `HubSpot token refresh error: ${JSON.stringify(errorData)}`,
  //       );
  //     } else {
  //       console.error("Unexpected error:", error.message || error);
  //       throw new HttpException(500, "Unexpected error occurred.");
  //     }
  //   }
  // }

  //not used yet
  // public static async contactInfo(
  //   requestData: any,
  //   userData: IUser,
  // ): Promise<any> {
  //   const { contact_id } = requestData;
  //   const accessToken = await CRMHelper.getUserHubspotToken(userData?.userUuid);
  //   if (accessToken === null) {
  //     return "No Access Token Found";
  //   }
  //   const collection = mongoose.connection.collection("webhooks");

  //   const url = `https://api.hubapi.com/crm/v3/objects/contacts/${contact_id}`;
  //   try {
  //     const response = await axios.get(url, {
  //       headers: {
  //         Authorization: `Bearer ${accessToken}`,
  //       },
  //       params: {
  //         properties: "firstname,lastname,email,phone,mobilephone",
  //       },
  //     });

  //     const props = response.data.properties;

  //     return props;
  //   } catch (err) {
  //     console.error("Error handling HubSpot webhook:", err);
  //     throw new HttpException(500, "Unexpected error occurred.");
  //   }
  // }
  public static async disconnect(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const { type } = requestData;
    const { companyUuid, userUuid } = userData;


    try {
      const match = await CrmTokenModel.findOne({
        companyId: companyUuid,
        userId: userUuid,
        type,
      });

      if (!match) return "No matching record found to delete";

      await CrmTokenModel.deleteOne({
        companyId: companyUuid,
        userId: userUuid,
        type,
      });

      return "App disconnected successfully";
    } catch (err) {
      console.error("Error handling HubSpot webhook:", err);
      throw new HttpException(500, "Unexpected error occurred.");
    }
  }

  public static async callback(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const { code } = requestData;

    if (!code) {
      throw new HttpException(500, "missing code.");
    }

    try {
      const tokenResponse = await axios.post(
        "https://auth.monday.com/oauth2/token",
        null,
        {
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          params: {
            client_id: process.env.MONDAY_CLIENT_ID,
            client_secret: process.env.MONDAY_CLIENT_SECRET,
            code,
            redirect_uri: process.env.REDIRECT_URL,
            // redirect_uri: "http://localhost:3000/api/crm/callback",
            grant_type: "authorization_code",
          },
        },
      );

      const { access_token } = tokenResponse.data;

      // OPTIONAL: Fetch user info
      const userResponse = await axios.post(
        "https://api.monday.com/v2",
        { query: `{ me { id name email } }` },
        {
          headers: { Authorization: access_token },
        },
      );

      const user = userResponse.data.data.me;
      return tokenResponse.data;
    } catch (error: any) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status || 500;
        const errorData = error.response?.data || error.message;
        console.error("Monday token error:", errorData);
        throw new HttpException(
          status,
          `Monday token error: ${JSON.stringify(errorData)}`,
        );
      }

      console.error("Unexpected error:", error.message || error);
      throw new HttpException(500, error.message || error);
    }
  }

  public static async createContactIntegratedCRM(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    try {
      const {
        email,
        firstName: firstname,
        lastName: lastname,
        phone,
        company,
        belongsTo,
      } = requestData;

      // Get userâ€™s connected CRMs
      const tokenRecords = await CrmTokenModel.find({
        userId: userData.userUuid,
      });

      const results: any[] = [];

      for (const record of tokenRecords) {
        //check contact exist or not
        // const accessToken = record.accessToken;
        // const existing = await this.findContactInCRM(record.type, email, accessToken);

        // if (existing) {
        //     results.push({ type: record.type, contactId: existing.id, message: "Already exists" });
        //     continue; // Skip creation
        // }
        try {
          if (record.type === "HUBSPOT" && belongsTo === "HUBSPOT") {
            //get settings
            const mergedData = { ...requestData, type: record.type };
            const settings = await this.settingsGet(mergedData, userData);

            // if (settings.settings.createNewContacts) {
            // const response = await this.createContact(
            //   {
            //     properties: {
            //       email,
            //       firstname,
            //       lastname,
            //       phone,
            //       company,
            //     },
            //   },
            //   userData,
            // );
            // results.push({ type: "HUBSPOT", contactId: response.id });
            //  }
          }

          if (record.type === "ZOHO" && belongsTo === "ZOHO") {
            const response = await this.createContactZoho(
              {
                data: {
                  Email: email,
                  First_Name: firstname,
                  Last_Name: lastname,
                  Phone: phone,
                  Account_Name: company,
                },
              },
              userData,
            );

            results.push({
              type: "ZOHO",
              contactId: response.data[0].details.id,
            });
          }

          if (record.type === "PIPEDRIVE" && belongsTo === "PIPEDRIVE") {
            const response = await this.createContactPipeDrive(
              {
                data: {
                  name: `${firstname} ${lastname}`,
                  email,
                  phone,
                  org_name: company,
                },
              },
              userData,
            );

            results.push({ type: "PIPEDRIVE", contactId: response.data.id });
          }
        } catch (err: any) {
          // Differentiate which CRM failed
          console.error(
            `âŒ Error while creating contact in ${record.type}:`,
            err?.response?.data || err.message,
          );
          Logger.error(
            `âŒ Error while creating contact in ${record.type}:`,
            err?.response?.data || err.message,
          );

          results.push({
            type: record.type,
            error: err?.response?.data || err.message,
          });

          // continue loop, don't throw immediately so other CRMs still run
          continue;
        }
      }
      Logger.info(`contact created:`, "contact created on crm success fully");
      return { success: true, results };
    } catch (error) {
    }
  }

  static async getOrCreateOrganizationPipeDrive(
    company: string,
    accessToken: string,
  ): Promise<number> {
    return PipeDriveRepository.getOrCreateOrganizationPipeDrive(
      company,
      accessToken,
    );
  }

  //if contact exist or not in crm not yet used
  public static async findContactInCRM(
    type: string,
    email: string,
    accessToken: string,
  ): Promise<any | null> {
    try {
      if (type === "HUBSPOT") {
        const response = await axios.get(
          `https://api.hubapi.com/crm/v3/objects/contacts/search`,
          {
            headers: {
              Authorization: `Bearer ${accessToken}`,
              "Content-Type": "application/json",
            },
            data: {
              filterGroups: [
                {
                  filters: [
                    { propertyName: "email", operator: "EQ", value: email },
                  ],
                },
              ],
              properties: ["email", "firstname", "lastname"],
            },
          },
        );
        return response.data.results?.[0] || null;
      }

      if (type === "ZOHO") {
        const response = await axios.get(
          `https://www.zohoapis.com/crm/v2/Contacts/search?email=${encodeURIComponent(email)}`,
          {
            headers: { Authorization: `Zoho-oauthtoken ${accessToken}` },
          },
        );
        return response.data.data?.[0] || null;
      }

      if (type === "PIPEDRIVE") {
        return PipeDriveRepository.findContactByEmail(email, accessToken);
      }

      return null;
    } catch (err: any) {
      console.error(
        `${type} findContact error:`,
        err.response?.data || err.message,
      );
      return null;
    }
  }

  public static async getAllCRMTokens(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    // Get userâ€™s connected CRMs
    const data = await CrmTokenModel.find({ userId: userData.userUuid });
    return data;
  }
  public static async refreshToken(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    // Get userâ€™s connected CRMs
    const tokenRecords = await CrmTokenModel.find({
      userId: userData.userUuid,
    });

    const results: any[] = [];

    for (const record of tokenRecords) {
      try {
        if (record.type === "HUBSPOT") {
          const response = await CRMHelper.getUserHubspotToken(
            userData.userUuid,
            record.type,
          );

          results.push({ type: "HUBSPOT", accessToken: response });
        }

        if (record.type === "ZOHO") {
          const response = await this.getUserZOHOToken(userData.userUuid);

          results.push({ type: "ZOHO", accessToken: response });
        }

        if (record.type === "PIPEDRIVE") {
          const response = await this.getUserPipeDriveToken(userData.userUuid);

          results.push({ type: "PIPEDRIVE", accessToken: response });
        }
      } catch (err: any) {
        // Differentiate which CRM failed
        console.error(
          `âŒ Error while creating contact in ${record.type}:`,
          err?.response?.data || err.message,
        );

        results.push({
          type: record.type,
          error: err?.response?.data || err.message,
        });

        // continue loop, don't throw immediately so other CRMs still run
        continue;
      }
    }

    return results;
  }

  public static async deleteLogs(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const logsDir = path.resolve(__dirname, "../../logs");
    const fileName = requestData.file;

    if (!fileName) {
      throw new HttpException(
        400,
        "File name required in query param as file=crm-2025-08-28.log.",
      );
    }

    const logFile = path.join(logsDir, fileName);

    if (!fs.existsSync(logFile)) {
      throw new HttpException(400, "Log file not found.");
    }

    fs.unlinkSync(logFile); // delete file
    return `Log file ${fileName} deleted successfully âœ…`;
  }

  public static async getPipedriveCallLogs(
    phoneNumber: string,
    userData: IUser,
  ): Promise<any> {
    return PipeDriveRepository.getCallLogs(phoneNumber, userData);
  }
  public static async getZohoCallLogs(
    phoneNumber: string,
    userData: IUser,
  ): Promise<any> {
    return [];
  }

  public static async getHubSpotCallLogs(
    phoneNumber: string,
    userData: IUser,
  ): Promise<any> {
    const accessToken = await CRMHelper.getUserHubspotToken(
      userData?.userUuid,
      "HUBSPOT",
    );
    if (accessToken === null) {
      throw new HttpException(400, "No HubSpot Access Token Found for user.");
    }

    // Step 1: Find contact by phone number
    const searchRes = await axios.post(
      `https://api.hubapi.com/crm/v3/objects/contacts/search`,
      {
        filterGroups: [
          {
            filters: [
              { propertyName: "phone", operator: "EQ", value: phoneNumber },
            ],
          },
        ],
        properties: ["email", "firstname", "lastname", "phone"],
        limit: 1,
      },
      {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
      },
    );

    if (searchRes.data.results.length > 0) {
      return searchRes.data.results[0];
    }
    return null;
  }
  public static async getHubSpotCallLogsAll(
    userData: IUser,
    limit: number = 10,
  ): Promise<any> {
    const accessToken = await CRMHelper.getUserHubspotToken(
      userData?.userUuid,
      "HUBSPOT",
    );
    if (accessToken === null) {
      throw new HttpException(400, "No HubSpot Access Token Found for user.");
    }
    const searchRes = await CRMAxiosService.axiosApi(
      `crm/v3/objects/calls?limit=${limit}`,
      {},
      accessToken,
      "GET",
    );

    if (searchRes.results.length > 0) {
      return searchRes.results;
    }
    return null;
  }

  public static async callLogs(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    try {
      const { phoneNumber, type } = requestData;
      if (!phoneNumber) {
        throw new HttpException(
          400,
          "phoneNumber is required in request body.",
        );
      }
      const validTypes = ["HUBSPOT", "ZOHO", "PIPEDRIVE", "MS_TEAMS"];
      if (
        type &&
        type.toUpperCase() &&
        !validTypes.includes(type.toUpperCase())
      ) {
        throw new HttpException(
          400,
          `type must be one of ${validTypes.join(", ")}`,
        );
      }
      switch (type.toUpperCase()) {
        case "HUBSPOT":
          return await this.getHubSpotCallLogs(phoneNumber, userData);
        case "ZOHO":
          return await this.getZohoCallLogs(phoneNumber, userData);
        case "PIPEDRIVE":
          return await this.getPipedriveCallLogs(phoneNumber, userData);
        case "MS_TEAMS":
          return await MSRepository.getCallLogs(requestData, userData);
        default:
          throw new HttpException(
            400,
            "type is required and must be one of HUBSPOT, ZOHO, PIPEDRIVE, MS_TEAMS.",
          );
      }
    } catch (error: any) {
      console.error(
        "Failed to fetch call logs:",
        error.response?.data || error.message,
      );
      throw new HttpException(500, error.response?.data || error.message);
    }
  }
  public static async callLogsAll(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    try {
      const { phoneNumber, type } = requestData;

      switch (type.toUpperCase()) {
        case "HUBSPOT":
          return await this.getHubSpotCallLogsAll(userData, requestData.limit);
        case "ZOHO":
          return await this.getZohoCallLogs(phoneNumber, userData);
        case "PIPEDRIVE":
          return await this.getPipedriveCallLogs(phoneNumber, userData);
        case "MS_TEAMS":
          return await MSRepository.getCallLogs(requestData, userData);
        default:
          throw new HttpException(
            400,
            `type is required and must be one of ${this.validTypes.join(", ")}.`,
          );
      }
    } catch (error: any) {
      console.error(
        "Failed to fetch call logs:",
        error.response?.data || error.message,
      );
      throw new HttpException(500, error.response?.data || error.message);
    }
  }
  // public static async dialerConfigurationHubspot(
  //   requestData: any,
  //   userData: IUser,
  // ): Promise<any> {
  //   const accessToken = await CRMHelper.getUserHubspotToken(userData?.userUuid);
  //   if (accessToken === null) {
  //     throw new HttpException(400, "No HubSpot Access Token Found for user.");
  //   }

  //   const APP_ID = `${secret.HUBSPOT_DEVELOPER_APP_ID}`;
  //   const DEVELOPER_API_KEY = `${secret.HUBSPOT_DEVELOPER_API_KEY}`;

  //   const data = {
  //     name: "Ucaas Dialer",
  //     url: "https://callvisit-qa.mycountrymobile.com",
  //     height: 450,
  //     width: 300,
  //     isReady: true,
  //     supportsCustomObjects: true,
  //     supportsInboundCalling: true,
  //     usesCallingWindow: true,
  //   };

  //   const searchRes = await CRMAxiosService.axiosApi(
  //     `crm/v3/extensions/calling/${APP_ID}/settings?hapikey=${DEVELOPER_API_KEY}`,
  //     data,
  //     accessToken,
  //     "POST",
  //   );

  //   return searchRes;
  // }
  // public static async dialerConfigurationHubspotDelete(
  //   requestData: any,
  //   userData: IUser,
  // ): Promise<any> {
  //   const accessToken = await CRMHelper.getUserHubspotToken(userData?.userUuid);
  //   if (accessToken === null) {
  //     throw new HttpException(400, "No HubSpot Access Token Found for user.");
  //   }

  //   const APP_ID = `${secret.HUBSPOT_DEVELOPER_APP_ID}`;
  //   const DEVELOPER_API_KEY = `${secret.HUBSPOT_DEVELOPER_API_KEY}`;

  //   const data = {
  //     name: "Ucaas Dialer",
  //     url: "https://dialer-qa.mycountrymobile.com",
  //     height: 450,
  //     width: 300,
  //     isReady: true,
  //     supportsCustomObjects: true,
  //     supportsInboundCalling: true,
  //     usesCallingWindow: true,
  //   };

  //   const searchRes = await CRMAxiosService.axiosApi(
  //     `crm/v3/extensions/calling/${APP_ID}/settings?hapikey=${DEVELOPER_API_KEY}`,
  //     data,
  //     accessToken,
  //     "DELETE",
  //   );

  //   return searchRes;
  // }
  // public static async uploadCallRecord(
  //   requestData: any,
  //   userData: IUser,
  // ): Promise<any> {
  //   const accessToken = await CRMHelper.getUserHubspotToken(userData?.userUuid);
  //   if (accessToken === null) {
  //     throw new HttpException(400, "No HubSpot Access Token Found for user.");
  //   }

  //   const form = new FormData();
  //   form.append("file", fs.createReadStream("public/call.mp3"));
  //   form.append("folderPath", "/public");
  //   form.append("options", JSON.stringify({ access: "PUBLIC_NOT_INDEXABLE" }));

  //   const searchRes = await CRMAxiosService.axiosApi(
  //     `files/v3/files`,
  //     form,
  //     accessToken,
  //     "POST",
  //     form.getHeaders(),
  //   );

  //   return searchRes;
  // }
  // public static async createCallLogHubspot(
  //   requestData: any,
  //   userData: IUser,
  // ): Promise<any> {
  //   const accessToken = await CRMHelper.getUserHubspotToken(userData?.userUuid);
  //   if (accessToken === null) {
  //     throw new HttpException(400, "No HubSpot Access Token Found for user.");
  //   }
  //   const { callData } = requestData;
  //   const callStatus =
  //     callData.status === "ANSWERED" ? "COMPLETED" : "NO_ANSWER";


  //   const HUBSPOT_CONTACT_ID = await CRMRepository.findContactByPhone(
  //     callData?.destination_number,
  //     accessToken,
  //   );
  //   if (!HUBSPOT_CONTACT_ID) {
  //     throw new HttpException(
  //       400,
  //       `No HubSpot Contact Found for this phone number.${callData?.destination_number}`,
  //     );
  //   }

  //   const callPayload = {
  //     properties: {
  //       hs_call_title: `Outbound Call - ${callData.forward_name || "Unknown"}`,
  //       hs_call_direction: callData.direction.toUpperCase(), // 'OUTBOUND'
  //       hs_call_status: callStatus, // 'COMPLETED'
  //       hs_call_duration: Number(callData.billsectotal), // 183
  //       hs_call_from_number: callData.via_did || callData.caller_id_number,
  //       hs_call_to_number: callData.destination_number,
  //       hs_timestamp: callData.start_stamp,
  //       hs_call_body: `
  //                               Call Status: ${callData.status}
  //                               Extension: ${callData.extension}
  //                               Forwarded To: ${callData.forward_name}
  //                               Charge: $${callData.charge}
  //                               Call UUID: ${callData.xml_cdr_uuid}
  //                               SIP Call ID: ${callData.sipcall_id}
  //                                   `.trim(),
  //     },

  //     associations: [
  //       {
  //         to: { id: HUBSPOT_CONTACT_ID }, // ðŸ”´ REQUIRED
  //         types: [
  //           {
  //             associationCategory: "HUBSPOT_DEFINED",
  //             associationTypeId: 194, // Contact
  //           },
  //         ],
  //       },
  //     ],
  //   };
  //   const searchRes = await CRMAxiosService.axiosApi(
  //     `crm/v3/objects/calls`,
  //     callPayload,
  //     accessToken,
  //     "POST",
  //   );
  //   return searchRes;
  // }

  public static async salesforceCallback(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const { code } = requestData;

    if (!code) {
      throw new HttpException(500, "missing code.");
    }

    try {
      const verifier = process.env.SALESFORCE_CODE_VERIFIER;
      if (!verifier || verifier.length < 43 || verifier.length > 128) {
        throw new HttpException(
          500,
          "SALESFORCE_CODE_VERIFIER must be configured with length 43-128.",
        );
      }
      const params = new URLSearchParams({
        grant_type: "authorization_code",
        code: String(code),
        client_id: process.env.SALESFORCE_CLIENT_ID!,
        client_secret: process.env.SALESFORCE_CLIENT_SECRET!,
        redirect_uri: process.env.SALESFORCE_REDIRECT_URI!,
        code_verifier: verifier,
      });

      const response = await axios.post(
        `${process.env.SALESFORCE_LOGIN_URL}/services/oauth2/token`,
        params.toString(),
        {
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
          },
        },
      );


      return response.data;
    } catch (error: any) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status || 500;
        const errorData = error.response?.data || error.message;
        console.error("Salesforce token error:", errorData);
        throw new HttpException(
          status,
          `Salesforce token error: ${JSON.stringify(errorData)}`,
        );
      }

      console.error("Unexpected error:", error.message || error);
      throw new HttpException(500, error.message || error);
    }
  }
}
