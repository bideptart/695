import { HttpException } from "@/exceptions/HttpException";
import { CRMModel } from "@/models/CRMModel";
import { CrmTokenModel } from "@/models/CrmTokenModel";
import { IUser } from "@/RequestWithUser";
import axios from "axios";
import { randomUUID } from "crypto";
import * as QueryString from "querystring";
import secret from "@/config/secret";

export class MondayRepository {
  private static readonly TYPE = "MONDAY";
  private static readonly MONDAY_GRAPHQL_URL = "https://api.monday.com/v2";
  private static readonly MONDAY_API_VERSION = "2025-07";
  private static readonly MONDAY_TOKEN_URL = "https://auth.monday.com/oauth2/token";
  private static readonly MONDAY_DEFAULT_WEBHOOK_URL = process.env.MAIN_API_URL
    ? `${process.env.MAIN_API_URL.replace(/\/+$/, "")}/crm/monday/webhook`
    : "https://api-qa.mycountrymobile.com/api/crm/monday/webhook";
  private static readonly MONDAY_BASE_WEBHOOK_EVENTS = [
    "create_item",
    "change_column_value",
    "create_update",
    "item_deleted",
  ] as const;
  private static readonly MONDAY_BOARD_WEBHOOK_EVENTS = new Set<string>([
    "create_item",
    "change_column_value",
    "change_specific_column_value",
    "create_update",
    "item_deleted",
  ]);

  private static getMondayCredentials(requestData: any = {}): {
    clientId: string;
    clientSecret: string;
    signingSecret: string;
    appId: string;
    appSlug: string;
    redirectUri: string;
  } {
    const mondayDetails = requestData?.monday_details || {};

    return {
      clientId: String(mondayDetails?.client_id || secret.MONDAY_CLIENT_ID || "").trim(),
      clientSecret: String(mondayDetails?.client_secret || secret.MONDAY_CLIENT_SECRET || "").trim(),
      signingSecret: String(mondayDetails?.signing_secret || secret.MONDAY_SIGNING_SECRET || "").trim(),
      appId: String(mondayDetails?.app_id || secret.MONDAY_APP_ID || "").trim(),
      appSlug: String(mondayDetails?.app_slug || secret.MONDAY_APP_SLUG || "").trim(),
      redirectUri: String(requestData?.callback_url || secret.MONDAY_REDIRECT_URL || secret.REDIRECT_URL || "").trim(),
    };
  }

  private static buildBoardWebhookEventResponse(eventType: string, eventPayload: any): any {
    const safePayload = eventPayload && typeof eventPayload === "object" ? eventPayload : {};
    return {
      handled: true,
      category: "board_event",
      event: eventType || safePayload?.type || null,
      board_id: safePayload?.boardId || safePayload?.board_id || safePayload?.boardid || null,
      item_id: safePayload?.itemId || safePayload?.item_id || safePayload?.pulseId || safePayload?.pulse_id || null,
      item_name:
        safePayload?.itemName || safePayload?.item_name || safePayload?.pulseName || safePayload?.pulse_name || null,
      subscription_id: safePayload?.subscriptionId || safePayload?.subscription_id || null,
      column_id: safePayload?.columnId || safePayload?.column_id || null,
      column_title: safePayload?.columnTitle || safePayload?.column_title || null,
      column_type: safePayload?.columnType || safePayload?.column_type || null,
      value: safePayload?.value ?? null,
    };
  }

  private static async findWebhookAccount(eventPayload: any): Promise<any | null> {
    const mondayUserId = String(eventPayload?.userId || eventPayload?.user_id || "").trim();
    const mondayUserEmail = String(eventPayload?.userEmail || eventPayload?.user_email || "").trim();

    const orFilters: any[] = [];
    if (mondayUserId) {
      orFilters.push({ "tokenInfo.me.id": mondayUserId });
      const numericUserId = Number(mondayUserId);
      if (!Number.isNaN(numericUserId)) {
        orFilters.push({ "tokenInfo.me.id": numericUserId });
      }
    }

    if (mondayUserEmail) {
      orFilters.push({ "tokenInfo.me.email": mondayUserEmail });
      orFilters.push({ "tokenInfo.me.email": mondayUserEmail.toLowerCase() });
    }

    if (!orFilters.length) {
      return null;
    }

    return CrmTokenModel.findOne({
      type: this.TYPE,
      $or: orFilters,
    }).lean();
  }

  private static async enrichBoardWebhookEventResponse(eventType: string, eventPayload: any): Promise<any> {
    const result = this.buildBoardWebhookEventResponse(eventType, eventPayload);
    const account = await this.findWebhookAccount(eventPayload);
    const settings = account
      ? await CRMModel.findOne(
          {
            companyId: account?.companyId,
            createdById: account?.userId,
            type: this.TYPE,
          },
          { settings: 1 },
          { lean: true },
        )
      : null;

    return {
      success: true,
      ...result,
      account,
      subscriptionType: result?.event || null,
      belongsTo: this.TYPE,
      settings: settings?.settings || null,
    };
  }

  public static async mondayWebhook(requestData: any): Promise<any> {
    try {
      const eventType = String(requestData?.type || requestData?.event?.type || "").toLowerCase();

      if (eventType === "install") {
        return await this.handleInstallWebhook(requestData);
      }

      if (eventType === "uninstall") {
        return await this.handleUninstallWebhook(requestData);
      }

      const boardEventPayload =
        requestData?.event && typeof requestData?.event === "object" ? requestData.event : requestData;
      const normalizedBoardEventType = String(eventType || boardEventPayload?.type || "").toLowerCase();

      // Support both Monday payload styles:
      // 1) { event: {...} } and 2) { type: 'create_item', event: {...} }.
      if (requestData?.event || this.MONDAY_BOARD_WEBHOOK_EVENTS.has(normalizedBoardEventType)) {
        return await this.enrichBoardWebhookEventResponse(normalizedBoardEventType, boardEventPayload);
      }

      return true;
    } catch (error: any) {
      console.error("MondayRepository ~ mondayWebhook ~ error:", error);
      return true;
    }
  }

  private static async findTokenRecordForLifecycleEvent(requestData: any): Promise<any | null> {
    const data = requestData?.data || {};
    const mondayUserId = String(data?.user_id || "").trim();
    const mondayAccountId = String(data?.account_id || "").trim();
    const mondayUserEmail = String(data?.user_email || "").trim();

    const orFilters: any[] = [];

    if (mondayUserId) {
      orFilters.push({ "tokenInfo.me.id": mondayUserId });
      const numericUserId = Number(mondayUserId);
      if (!Number.isNaN(numericUserId)) {
        orFilters.push({ "tokenInfo.me.id": numericUserId });
      }
    }

    if (mondayAccountId) {
      orFilters.push({ "tokenInfo.account_id": mondayAccountId });
      const numericAccountId = Number(mondayAccountId);
      if (!Number.isNaN(numericAccountId)) {
        orFilters.push({ "tokenInfo.account_id": numericAccountId });
      }
    }

    if (mondayUserEmail) {
      orFilters.push({ "tokenInfo.me.email": mondayUserEmail });
      orFilters.push({ "tokenInfo.me.email": mondayUserEmail.toLowerCase() });
    }

    if (!orFilters.length) {
      return null;
    }

    return CrmTokenModel.findOne({
      type: this.TYPE,
      $or: orFilters,
    })
      .select("userId companyId accessToken subscription")
      .sort({ updatedAt: -1 })
      .lean();
  }

  private static async handleInstallWebhook(requestData: any): Promise<any> {
    const tokenRecord = await this.findTokenRecordForLifecycleEvent(requestData);
    if (!tokenRecord?.userId) {
      return {
        handled: true,
        category: "lifecycle",
        type: "install",
        webhook_setup: false,
        reason: "No matching Monday token found.",
      };
    }

    const accessToken = await this.getUserMondayToken(String(tokenRecord.userId));
    if (!accessToken) {
      return {
        handled: true,
        category: "lifecycle",
        type: "install",
        webhook_setup: false,
        reason: "No access token found for matched Monday user.",
      };
    }

    const boardId = await this.resolveBoardId(accessToken);
    const subscription = await this.ensureBoardWebhooks(accessToken, boardId);

    const createdCount = Array.isArray(subscription?.created) ? subscription.created.length : 0;
    const activeCount = Array.isArray(subscription?.active) ? subscription.active.length : 0;
    const failedCount = Array.isArray(subscription?.failed) ? subscription.failed.length : 0;
    const webhookSetup = createdCount > 0 || activeCount > 0;

    await CrmTokenModel.findOneAndUpdate(
      {
        userId: tokenRecord.userId,
        type: this.TYPE,
      },
      {
        $set: { subscription },
      },
      { new: true },
    );

    return {
      handled: true,
      category: "lifecycle",
      type: "install",
      webhook_setup: webhookSetup,
      ...(failedCount > 0
        ? {
            webhook_setup_warning: `Failed to create ${failedCount} webhook(s).`,
          }
        : {}),
      ...(!webhookSetup
        ? {
            reason: "No webhook subscriptions are active. Check MONDAY_WEBHOOK_URL reachability and board permissions.",
          }
        : {}),
      subscription,
    };
  }

  private static async handleUninstallWebhook(requestData: any): Promise<any> {
    const tokenRecord = await this.findTokenRecordForLifecycleEvent(requestData);
    if (!tokenRecord?.userId) {
      return {
        handled: true,
        category: "lifecycle",
        type: "uninstall",
        disconnected: false,
        reason: "No matching Monday token found.",
      };
    }

    const result = await this.disconnect({
      userUuid: String(tokenRecord.userId),
      companyUuid: String(tokenRecord.companyId || ""),
    });

    return {
      handled: true,
      category: "lifecycle",
      type: "uninstall",
      disconnected: true,
      result,
    };
  }

  public static async Auth(requestData: any, _userData: IUser): Promise<string> {
    const mondayCredentials = this.getMondayCredentials(requestData);
    if (!mondayCredentials.clientId || !mondayCredentials.redirectUri) {
      throw new HttpException(500, "MONDAY_CLIENT_ID and MONDAY_REDIRECT_URL/REDIRECT_URL are required.");
    }
    const params = new URLSearchParams({
      client_id: mondayCredentials.clientId,
      redirect_uri: mondayCredentials.redirectUri,
      response_type: "code",
      state: this.TYPE,
    });

    return `https://auth.monday.com/oauth2/authorize?${params.toString()}`;
  }

  public static async getToken(requestData: any, userData: IUser): Promise<any> {
    const code = requestData.code;

    const tokenResponse = await this.exchangeCodeForToken(code, requestData);

    const me = await this.fetchCurrentUser(tokenResponse?.access_token);

    await this.saveToken(userData, tokenResponse, me);

    return true;
  }

  public static async callback(requestData: any, userData?: IUser): Promise<any> {
    const code = requestData.code;
    const tokenResponse = await this.exchangeCodeForToken(code, requestData);
    const me = await this.fetchCurrentUser(tokenResponse.access_token);

    if (userData?.userUuid) {
      await this.saveToken(userData, tokenResponse, me);
    }

    return {
      ...tokenResponse,
      me,
    };
  }

  public static async createContact(requestData: any, userData: IUser): Promise<any> {
    const accessToken = await this.getUserMondayToken(userData?.userUuid, requestData);
    if (!accessToken) {
      throw new HttpException(404, "No Monday access token found for user.");
    }

    const rawContactData = requestData?.data || requestData?.contact || requestData;
    const contactData = this.normalizeContactData(rawContactData);
    const boardId = await this.resolveBoardId(accessToken);

    const columnValues = await this.resolveCreateContactColumnValues(accessToken, boardId, requestData, contactData);

    const itemName = this.resolveContactName(contactData);
    const groupId = "topics";
    // (requestData?.group_id || requestData?.groupId || "").toString().trim();

    const mutation = groupId
      ? `
        mutation ($boardId: ID!, $groupId: String!, $itemName: String!, $columnVals: JSON!) {
          create_item(board_id: $boardId, group_id: $groupId, item_name: $itemName, column_values: $columnVals) {
            id
            name
          }
        }
      `
      : `
        mutation ($boardId: ID!, $itemName: String!, $columnVals: JSON!) {
          create_item(board_id: $boardId, item_name: $itemName, column_values: $columnVals) {
            id
            name
          }
        }
      `;

    const variables = groupId
      ? {
          boardId,
          groupId,
          itemName,
          columnVals: typeof columnValues === "string" ? columnValues : JSON.stringify(columnValues),
        }
      : {
          boardId,
          itemName,
          columnVals: typeof columnValues === "string" ? columnValues : JSON.stringify(columnValues),
        };

    let data: any;
    try {
      data = await this.mondayGraphQLRequest(accessToken, mutation, variables);
    } catch (error: any) {
      const errorMessage = String(error?.message || "").toLowerCase();
      if (
        error instanceof HttpException &&
        errorMessage.includes("columnvalueexception") &&
        errorMessage.includes("not in the connected boards")
      ) {
        throw new HttpException(
          422,
          "Connect boards column error: account/deal IDs must be monday item IDs from the board(s) connected in that column. Use account_item_id(s)/deal_item_id(s), not external CRM IDs.",
        );
      }
      throw error;
    }
    const createdItem = data?.create_item || {};

    return {
      id: createdItem.id,
      board_id: boardId,
      item_id: createdItem.id,
      item: createdItem,
    };
  }

  public static async updateContact(requestData: any, userData: IUser): Promise<any> {
    const accessToken = await this.getUserMondayToken(userData?.userUuid, requestData);
    if (!accessToken) {
      throw new HttpException(404, "No Monday access token found for user.");
    }

    const itemId = String(
      requestData?.crmContactId ??
        requestData?.contactId ??
        requestData?.contact_id ??
        requestData?.itemId ??
        requestData?.item_id ??
        requestData?.id ??
        "",
    ).trim();

    if (!itemId) {
      throw new HttpException(400, "crmContactId (or contactId/itemId/id) is required.");
    }

    const rawContactData = requestData?.data || requestData?.contact || requestData;
    const contactData = this.normalizeContactData(rawContactData);
    const providedBoardId = String(requestData?.board_id || requestData?.boardId || "").trim();
    const boardId =
      providedBoardId ||
      (await this.resolveBoardIdForItem(accessToken, itemId)) ||
      (await this.resolveBoardId(accessToken));

    const columnValues = await this.resolveCreateContactColumnValues(accessToken, boardId, requestData, contactData);
    const hasColumnValues =
      typeof columnValues === "string"
        ? Boolean(columnValues.trim())
        : Boolean(columnValues && typeof columnValues === "object" && Object.keys(columnValues).length);
    const itemName = this.resolveContactName(contactData);
    const shouldUpdateItemName = itemName && itemName !== "Unnamed Contact";

    if (!hasColumnValues && !shouldUpdateItemName) {
      throw new HttpException(400, "At least one contact field is required to update.");
    }

    let updatedItem: any = null;
    if (hasColumnValues) {
      const mutation = `
        mutation ($boardId: ID!, $itemId: ID!, $columnVals: JSON!) {
          change_multiple_column_values(
            board_id: $boardId,
            item_id: $itemId,
            column_values: $columnVals
          ) {
            id
            name
          }
        }
      `;
      const data = await this.mondayGraphQLRequest(accessToken, mutation, {
        boardId,
        itemId,
        columnVals: typeof columnValues === "string" ? columnValues : JSON.stringify(columnValues),
      });
      updatedItem = data?.change_multiple_column_values || null;
    }

    if (shouldUpdateItemName) {
      const nameMutation = `
        mutation ($boardId: ID!, $itemId: ID!, $itemName: String!) {
          change_simple_column_value(
            board_id: $boardId,
            item_id: $itemId,
            column_id: "name",
            value: $itemName
          ) {
            id
            name
          }
        }
      `;
      const nameData = await this.mondayGraphQLRequest(accessToken, nameMutation, {
        boardId,
        itemId,
        itemName,
      });
      updatedItem = nameData?.change_simple_column_value || updatedItem;
    }

    return {
      id: itemId,
      board_id: boardId,
      item_id: itemId,
      updated: true,
      item: updatedItem,
    };
  }

  public static async getContacts(requestData: any, userData: IUser): Promise<any> {
    const accessToken = await this.getUserMondayToken(userData?.userUuid, requestData);
    if (!accessToken) {
      throw new HttpException(404, "No Monday access token found for user.");
    }

    const boardId = requestData?.board_id || requestData?.boardId || requestData?.id;
    if (!boardId) {
      throw new HttpException(400, "board_id is required.");
    }

    const limit = Number(requestData?.limit || 50);
    const query = `
      query ($boardId: [ID!], $limit: Int!) {
        boards(ids: $boardId) {
          id
          name
          items_page(limit: $limit) {
            items {
              id
              name
              column_values {
                id
                type
                text
                value
                ... on BoardRelationValue {
                  linked_item_ids
                  display_value
                }
                ... on MirrorValue {
                  display_value
                }
                ... on DependencyValue {
                  linked_item_ids
                  display_value
                }
              }
            }
          }
        }
      }
    `;

    const data = await this.mondayGraphQLRequest(accessToken, query, {
      boardId: String(boardId),
      limit: Number.isFinite(limit) && limit > 0 ? limit : 50,
    });

    const board = data?.boards?.[0];
    const contacts = board?.items_page?.items || [];

    return {
      board_id: board?.id || String(boardId),
      board_name: board?.name || null,
      total: contacts.length,
      contacts,
    };
  }

  public static async removeContact(requestData: any, userData: IUser): Promise<any> {
    //
    const accessToken = await this.getUserMondayToken(userData?.userUuid, requestData);
    if (!accessToken) {
      throw new HttpException(404, "No Monday access token found for user.");
    }

    const itemId =
      requestData?.item_id ||
      requestData?.itemId ||
      requestData?.contact_id ||
      requestData?.contactId ||
      requestData?.id;

    if (!itemId) {
      throw new HttpException(400, "item_id is required.");
    }

    const mutation = `
      mutation ($itemId: ID!) {
        delete_item(item_id: $itemId) {
          id
        }
      }
    `;

    const data = await this.mondayGraphQLRequest(accessToken, mutation, {
      itemId: String(itemId),
    });

    return {
      item_id: String(itemId),
      deleted: Boolean(data?.delete_item?.id || data?.delete_item),
    };
  }

  public static async syncContacts(requestData: any, userData: IUser): Promise<any> {
    const addList = Array.isArray(requestData?.add)
      ? requestData.add
      : Array.isArray(requestData?.add_contacts)
        ? requestData.add_contacts
        : [];
    const removeList = Array.isArray(requestData?.remove)
      ? requestData.remove
      : Array.isArray(requestData?.remove_contacts)
        ? requestData.remove_contacts
        : [];

    if (!addList.length && !removeList.length) {
      throw new HttpException(400, "At least one of add/remove contact lists is required.");
    }

    const added: any[] = [];
    const removed: any[] = [];

    for (const contact of addList) {
      try {
        const result = await this.createContact(
          {
            ...requestData,
            data: contact,
          },
          userData,
        );
        added.push({ success: true, result });
      } catch (error: any) {
        added.push({
          success: false,
          error: error?.message || "Failed to add contact.",
          contact,
        });
      }
    }

    for (const removeItem of removeList) {
      const itemId =
        typeof removeItem === "object" ? removeItem?.item_id || removeItem?.itemId || removeItem?.id : removeItem;
      try {
        const result = await this.removeContact(
          {
            ...requestData,
            item_id: itemId,
          },
          userData,
        );
        removed.push({ success: true, result });
      } catch (error: any) {
        removed.push({
          success: false,
          error: error?.message || "Failed to remove contact.",
          item_id: itemId,
        });
      }
    }

    return {
      summary: {
        added_success: added.filter((entry) => entry.success).length,
        added_failed: added.filter((entry) => !entry.success).length,
        removed_success: removed.filter((entry) => entry.success).length,
        removed_failed: removed.filter((entry) => !entry.success).length,
      },
      added,
      removed,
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

  public static async disconnect(
    requestDataOrUserData: any,
    userData?: Pick<IUser, "userUuid" | "companyUuid">,
  ): Promise<any> {
    const requestData = userData ? requestDataOrUserData : {};
    const mondayUserData = userData || requestDataOrUserData;

    const tokenRecord = await CrmTokenModel.findOne({
      userId: mondayUserData.userUuid,
      type: this.TYPE,
    }).lean();

    if (!tokenRecord) {
      return "No Monday integration record found to disconnect.";
    }

    try {
      const accessToken = await this.getUserMondayToken(mondayUserData.userUuid, requestData);
      if (accessToken) {
        const webhookIds = this.extractWebhookIdsFromSubscription(tokenRecord?.subscription);
        if (webhookIds.length > 0) {
          await this.deleteBoardWebhooksByIds(accessToken, webhookIds);
        }
      }
    } catch (error: any) {
      console.error("MondayRepository ~ disconnect ~ webhook cleanup error:", error?.message || error);
    }

    const result = await CrmTokenModel.deleteOne({
      userId: mondayUserData.userUuid,
      type: this.TYPE,
    });

    if (!result.deletedCount) {
      return "No Monday integration record found to disconnect.";
    }
    await CRMModel.deleteOne({
      companyId: mondayUserData.companyUuid,
      createdById: mondayUserData.userUuid,
      type: this.TYPE,
    });
    return "Monday app disconnected successfully.";
  }

  private static async exchangeCodeForToken(code: string, requestData: any = {}): Promise<any> {
    const mondayCredentials = this.getMondayCredentials(requestData);
    if (!mondayCredentials.clientId || !mondayCredentials.clientSecret || !mondayCredentials.redirectUri) {
      throw new HttpException(
        500,
        "MONDAY_CLIENT_ID, MONDAY_CLIENT_SECRET and MONDAY_REDIRECT_URL/REDIRECT_URL are required.",
      );
    }

    const payload = QueryString.stringify({
      // grant_type: "authorization_code",
      client_id: mondayCredentials.clientId,
      client_secret: mondayCredentials.clientSecret,
      redirect_uri: mondayCredentials.redirectUri,
      code,
    });

    try {
      const response = await axios.post(this.MONDAY_TOKEN_URL, payload, {
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
      });

      if (!response.data?.access_token) {
        throw new HttpException(422, `Monday OAuth token error: ${JSON.stringify(response.data)}`);
      }

      return response.data;
    } catch (error: any) {
      if (axios.isAxiosError(error)) {
        throw new HttpException(
          error.response?.status || 500,
          `Monday OAuth token error: ${JSON.stringify(error.response?.data || error.message)}`,
        );
      }
      throw new HttpException(500, error?.message || "Monday OAuth token exchange failed.");
    }
  }

  private static async saveToken(userData: IUser, tokenResponse: any, me?: any): Promise<void> {
    const accessToken = tokenResponse?.access_token;
    if (!accessToken) {
      throw new HttpException(422, "Missing access token from Monday response.");
    }

    const refreshToken = tokenResponse?.refresh_token || "";
    const expiresInSec =
      typeof tokenResponse?.expires_in === "number" && tokenResponse.expires_in > 0
        ? tokenResponse.expires_in
        : 60 * 60 * 24 * 30;
    const expiredAt = new Date(Date.now() + expiresInSec * 1000);

    const tokenFilter = {
      userId: userData.userUuid,
      companyId: userData.companyUuid,
      siteId: userData.siteUuid || null,
      type: this.TYPE,
    };

    await CrmTokenModel.findOneAndUpdate(
      tokenFilter,
      {
        userId: userData.userUuid,
        companyId: userData.companyUuid,
        siteId: userData.siteUuid || null,
        domain: userData.domain || null,
        accessToken,
        refreshToken,
        expiredAt,
        type: this.TYPE,
        tokenInfo: {
          scope: tokenResponse?.scope || null,
          api_domain: tokenResponse?.api_domain || null,
          account_id: tokenResponse?.account_id || null,
          me: me || null,
        },
      },
      {
        upsert: true,
        new: true,
      },
    );

    // Trigger install-style webhook subscription setup immediately after token save.
    try {
      const resp = await this.handleInstallWebhook({
        type: "install",
        data: {
          user_id: me?.id || null,
          user_email: me?.email || null,
          account_id: tokenResponse?.account_id || null,
        },
      });
    } catch (error: any) {
      console.error("MondayRepository ~ saveToken ~ handleInstallWebhook error:", error?.message || error);
    }
  }

  private static getWebhookCallbackUrl(): string {
    const configured = String(process.env.MONDAY_WEBHOOK_URL || "").trim();
    if (configured) {
      return configured;
    }

    const baseUrl = String(process.env.APP_BASE_URL || "").trim();
    if (baseUrl) {
      return `${baseUrl.replace(/\/+$/, "")}/api/v1/monday/webhook`;
    }

    return this.MONDAY_DEFAULT_WEBHOOK_URL;
  }

  private static getSpecificWebhookColumnIdsFromEnv(): string[] {
    const csvIds = String(process.env.MONDAY_WEBHOOK_SPECIFIC_COLUMN_IDS || "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean);

    const directIds = [
      process.env.MONDAY_EMAIL_COLUMN_ID,
      process.env.MONDAY_PHONE_COLUMN_ID,
      process.env.MONDAY_COMPANY_COLUMN_ID,
      process.env.MONDAY_FIRST_NAME_COLUMN_ID,
      process.env.MONDAY_LAST_NAME_COLUMN_ID,
      process.env.MONDAY_STATUS_COLUMN_ID,
    ]
      .map((id) => String(id || "").trim())
      .filter(Boolean);

    return Array.from(new Set([...csvIds, ...directIds]));
  }

  private static normalizeWebhookConfig(config: any): string {
    if (config === undefined || config === null || config === "") {
      return "";
    }
    if (typeof config !== "string") {
      return JSON.stringify(config);
    }
    try {
      return JSON.stringify(JSON.parse(config));
    } catch (_error) {
      return config.trim();
    }
  }

  private static extractWebhookIdsFromSubscription(subscription: any): string[] {
    const rawEntries: any[] = [];

    if (Array.isArray(subscription)) {
      rawEntries.push(...subscription);
    }
    if (Array.isArray(subscription?.created)) {
      rawEntries.push(...subscription.created);
    }
    if (Array.isArray(subscription?.active)) {
      rawEntries.push(...subscription.active);
    }

    const ids = rawEntries
      .map((entry: any) => String(entry?.id || entry?.webhook_id || entry || "").trim())
      .filter(Boolean);

    return Array.from(new Set(ids));
  }

  private static async deleteBoardWebhook(accessToken: string, webhookId: string): Promise<boolean> {
    const mutation = `
      mutation ($webhookId: ID!) {
        delete_webhook(id: $webhookId) {
          id
          board_id
        }
      }
    `;

    try {
      const data = await this.mondayGraphQLRequest(accessToken, mutation, {
        webhookId: String(webhookId),
      });
      return Boolean(data?.delete_webhook?.id || data?.delete_webhook);
    } catch (error: any) {
      console.warn(`MondayRepository ~ deleteBoardWebhook ~ failed for webhook ${webhookId}:`, error?.message || error);
      return false;
    }
  }

  private static async deleteBoardWebhooksByIds(accessToken: string, webhookIds: string[]): Promise<void> {
    for (const webhookId of webhookIds) {
      await this.deleteBoardWebhook(accessToken, webhookId);
    }
  }

  private static async getExistingWebhooks(
    accessToken: string,
    boardId: string,
  ): Promise<Array<{ id: string; event: string; config?: string | null }>> {
    const query = `
      query ($boardId: ID!) {
        webhooks(app_webhooks_only: true, board_id: $boardId) {
          id
          event
          config
        }
      }
    `;
    try {
      const data = await this.mondayGraphQLRequest(accessToken, query, {
        boardId: String(boardId),
      });
      return Array.isArray(data?.webhooks) ? data.webhooks : [];
    } catch (error: any) {
      console.warn("MondayRepository ~ getExistingWebhooks ~ unable to fetch webhooks:", error?.message || error);
      return [];
    }
  }

  private static hasWebhook(
    existingWebhooks: Array<{ event?: string; config?: string | null }>,
    event: string,
    normalizedConfig: string,
  ): boolean {
    return existingWebhooks.some(
      (webhook) =>
        String(webhook?.event || "").toLowerCase() === event.toLowerCase() &&
        this.normalizeWebhookConfig(webhook?.config) === normalizedConfig,
    );
  }

  private static escapeGraphQLString(value: string): string {
    return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  }

  private static extractErrorMessage(error: any): string {
    if (error instanceof HttpException) {
      return error.message;
    }

    if (axios.isAxiosError(error)) {
      const responseData = error.response?.data;
      if (typeof responseData === "string") {
        return responseData;
      }
      if (responseData) {
        return JSON.stringify(responseData);
      }
      return error.message;
    }

    return error?.message || String(error);
  }

  private static async createBoardWebhook(
    accessToken: string,
    boardId: string,
    webhookUrl: string,
    event: string,
    config?: Record<string, any>,
  ): Promise<any> {
    const configArg = config ? `, config: "${this.escapeGraphQLString(JSON.stringify(config))}"` : "";
    const mutation = `
      mutation ($boardId: ID!, $webhookUrl: String!) {
        create_webhook(
          board_id: $boardId,
          url: $webhookUrl,
          event: ${event}${configArg}
        ) {
          id
          board_id
        }
      }
    `;
    const variables = {
      boardId: String(boardId),
      webhookUrl,
    };
    const idempotencyKey = randomUUID();

    const data = await this.mondayGraphQLRequest(accessToken, mutation, variables, {
      "Idempotency-Key": idempotencyKey,
    });

    return data?.create_webhook || null;
  }

  private static async resolveSpecificWebhookColumnIds(accessToken: string, boardId: string): Promise<string[]> {
    const fromEnv = this.getSpecificWebhookColumnIdsFromEnv();
    if (fromEnv.length > 0) {
      return fromEnv;
    }

    try {
      const columns = await this.getBoardColumns(accessToken, boardId);
      const candidates = columns
        .filter((column: any) => {
          const type = String(column?.type || "").toLowerCase();
          const title = String(column?.title || "").toLowerCase();
          return (
            type === "email" ||
            type === "phone" ||
            title.includes("email") ||
            title.includes("phone") ||
            title.includes("mobile")
          );
        })
        .map((column: any) => String(column?.id || "").trim())
        .filter(Boolean);

      return Array.from(new Set(candidates));
    } catch (_error) {
      return [];
    }
  }

  private static async ensureBoardWebhooks(accessToken: string, boardId: string): Promise<any> {
    const webhookUrl = this.getWebhookCallbackUrl();
    const existingWebhooks = await this.getExistingWebhooks(accessToken, boardId);
    const createdWebhooks: any[] = [];
    const failedWebhooks: Array<{
      event: string;
      config: Record<string, any> | null;
      message: string;
    }> = [];

    for (const event of this.MONDAY_BASE_WEBHOOK_EVENTS) {
      if (this.hasWebhook(existingWebhooks, event, "")) {
        continue;
      }

      try {
        const created = await this.createBoardWebhook(accessToken, boardId, webhookUrl, event);
        if (created?.id) {
          createdWebhooks.push({ ...created, event, config: null });
          existingWebhooks.push({
            id: String(created.id),
            event,
            config: null,
          });
        } else {
          failedWebhooks.push({
            event,
            config: null,
            message: "Webhook was not created (empty create_webhook response).",
          });
        }
      } catch (error: any) {
        const message = this.extractErrorMessage(error);
        failedWebhooks.push({
          event,
          config: null,
          message,
        });
        console.warn(
          `MondayRepository ~ ensureBoardWebhooks ~ failed to create webhook for event '${event}':`,
          message,
        );
      }
    }

    const specificColumnIds = await this.resolveSpecificWebhookColumnIds(accessToken, boardId);
    for (const columnId of specificColumnIds) {
      const config = { columnId };
      const normalizedConfig = this.normalizeWebhookConfig(config);
      if (this.hasWebhook(existingWebhooks, "change_specific_column_value", normalizedConfig)) {
        continue;
      }

      try {
        const created = await this.createBoardWebhook(
          accessToken,
          boardId,
          webhookUrl,
          "change_specific_column_value",
          config,
        );
        if (created?.id) {
          createdWebhooks.push({
            ...created,
            event: "change_specific_column_value",
            config,
          });
          existingWebhooks.push({
            id: String(created.id),
            event: "change_specific_column_value",
            config: JSON.stringify(config),
          });
        } else {
          failedWebhooks.push({
            event: "change_specific_column_value",
            config,
            message: "Webhook was not created (empty create_webhook response).",
          });
        }
      } catch (error: any) {
        const message = this.extractErrorMessage(error);
        failedWebhooks.push({
          event: "change_specific_column_value",
          config,
          message,
        });
        console.warn(
          `MondayRepository ~ ensureBoardWebhooks ~ failed to create webhook for change_specific_column_value (${columnId}):`,
          message,
        );
      }
    }

    return {
      board_id: String(boardId),
      webhook_url: webhookUrl,
      created: createdWebhooks,
      failed: failedWebhooks,
      active: existingWebhooks.map((webhook: any) => ({
        id: String(webhook?.id || ""),
        event: webhook?.event || null,
        config: webhook?.config || null,
      })),
      synced_at: new Date().toISOString(),
    };
  }

  public static async getUserMondayToken(userId: string, requestData: any = {}): Promise<string | null> {
    const tokenRecord = await CrmTokenModel.findOne({
      userId,
      type: this.TYPE,
    });

    if (!tokenRecord) {
      return null;
    }

    const now = new Date();
    if (!tokenRecord.expiredAt || new Date(tokenRecord.expiredAt) > now) {
      return tokenRecord.accessToken;
    }

    if (!tokenRecord.refreshToken) {
      return tokenRecord.accessToken;
    }

    const mondayCredentials = this.getMondayCredentials(requestData);
    if (!mondayCredentials.clientId || !mondayCredentials.clientSecret) {
      return tokenRecord.accessToken;
    }

    try {
      const refreshPayload = QueryString.stringify({
        grant_type: "refresh_token",
        client_id: mondayCredentials.clientId,
        client_secret: mondayCredentials.clientSecret,
        refresh_token: tokenRecord.refreshToken,
      });

      const refreshResponse = await axios.post(this.MONDAY_TOKEN_URL, refreshPayload, {
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
        },
      });

      const refreshedToken = refreshResponse.data?.access_token;
      if (!refreshedToken) {
        return tokenRecord.accessToken;
      }

      tokenRecord.accessToken = refreshedToken;
      if (refreshResponse.data?.refresh_token) {
        tokenRecord.refreshToken = refreshResponse.data.refresh_token;
      }
      if (typeof refreshResponse.data?.expires_in === "number" && refreshResponse.data.expires_in > 0) {
        tokenRecord.expiredAt = new Date(Date.now() + refreshResponse.data.expires_in * 1000);
      }

      await tokenRecord.save();
      return tokenRecord.accessToken;
    } catch (_error) {
      return tokenRecord.accessToken;
    }
  }

  public static async fetchCurrentUser(accessToken: string): Promise<any> {
    const query = `
      query {
        me {
          id
          name
          email
        }
      }
    `;
    const data = await this.mondayGraphQLRequest(accessToken, query);
    return data?.me || null;
  }

  private static async resolveBoardId(accessToken: string): Promise<string> {
    const boardName = String(process.env.MONDAY_DEFAULT_BOARD_NAME || "").trim();

    try {
      const foundBoardId = await this.findBoardByName(accessToken, boardName);
      if (foundBoardId) {
        return String(foundBoardId);
      }

      const createdBoard = await this.createBoard(accessToken, boardName);
      if (!createdBoard?.id) {
        throw new HttpException(422, "Unable to create Monday board.");
      }
      return String(createdBoard.id);
    } catch (error: any) {
      if (error instanceof HttpException && String(error.message).toLowerCase().includes("unauthorized")) {
        throw new HttpException(
          403,
          "Monday token is not authorized to list/create boards. Pass board_id explicitly or set MONDAY_DEFAULT_BOARD_ID.",
        );
      }
      throw error;
    }
  }

  private static async resolveBoardIdForItem(accessToken: string, itemId: string): Promise<string | null> {
    const query = `
      query ($itemId: [ID!]) {
        items(ids: $itemId) {
          id
          board {
            id
          }
        }
      }
    `;

    try {
      const data = await this.mondayGraphQLRequest(accessToken, query, {
        itemId: [String(itemId)],
      });
      const boardId = data?.items?.[0]?.board?.id;
      return boardId ? String(boardId) : null;
    } catch (error: any) {
      console.warn(
        "MondayRepository ~ resolveBoardIdForItem ~ unable to resolve board from item:",
        error?.message || error,
      );
      return null;
    }
  }

  private static async findBoardByName(accessToken: string, boardName: string): Promise<number | null> {
    const query = `
      query {
        boards {
          id
          name
          type
        }
      }
    `;
    const data = await this.mondayGraphQLRequest(accessToken, query);
    const foundBoard = data?.boards?.find(
      (board: any) => String(board?.name || "").toLowerCase() === String(boardName).toLowerCase(),
    );
    return foundBoard ? Number(foundBoard.id) : null;
  }

  // private static async createBoardLegacy(
  //   accessToken: string,
  //   boardName: string,
  // ): Promise<any> {
  //   const mutation = `
  //     mutation ($boardName: String!) {
  //       create_board(board_name: $boardName, board_kind: public) {
  //         id
  //         name
  //       }
  //     }
  //   `;
  //   const data = await this.mondayGraphQLRequest(accessToken, mutation, {
  //     boardName,
  //   });
  //   return data?.create_board;
  // }

  private static async createBoard(accessToken: string, boardName: string): Promise<any> {
    // Step 1: Create the board
    const createBoardMutation = `
    mutation ($boardName: String!) {
      create_board(board_name: $boardName, board_kind: public) {
        id
        name
      }
    }
  `;

    const boardData = await this.mondayGraphQLRequest(accessToken, createBoardMutation, {
      boardName,
    });

    const boardId = boardData?.create_board?.id;

    if (!boardId) {
      throw new Error("Failed to create board");
    }

    // Step 2: Add Phone and Email columns
    const addColumnsMutation = `
    mutation ($boardId: ID!) {
      phone: create_column(
        board_id: $boardId,
        title: "Phone",
        column_type: phone
      ) {
        id
        title
        type
      }
      email: create_column(
        board_id: $boardId,
        title: "Email",
        column_type: email
      ) {
        id
        title
        type
      }
    }
  `;

    await this.mondayGraphQLRequest(accessToken, addColumnsMutation, {
      boardId,
    });

    // Return board info with column IDs
    return boardData?.create_board;
  }

  private static async getBoardColumns(accessToken: string, boardId: string): Promise<any[]> {
    const query = `
      query ($boardId: [ID!]) {
        boards(ids: $boardId) {
          id
          columns {
            id
            title
            type
          }
        }
      }
    `;
    const data = await this.mondayGraphQLRequest(accessToken, query, {
      boardId,
    });
    const board = data?.boards?.[0];
    if (!board) {
      throw new HttpException(404, "Monday board not found.");
    }
    return board.columns || [];
  }

  private static buildColumnValues(columns: any[], contactData: any): Record<string, any> {
    const values: Record<string, any> = {};

    const resolveColumnId = (titles: string[]): string | undefined => {
      const column = columns.find((entry: any) =>
        titles.some((title) =>
          String(entry?.title || "")
            .toLowerCase()
            .includes(title.toLowerCase()),
        ),
      );
      return column?.id;
    };

    if (contactData?.email) {
      const columnId = resolveColumnId(["email"]);
      if (columnId) {
        values[columnId] = {
          email: contactData.email,
          text: contactData.email,
        };
      }
    }

    if (contactData?.phone) {
      const columnId = resolveColumnId(["phone", "mobile", "telephone"]);
      if (columnId) {
        values[columnId] = contactData.phone;
      }
    }

    if (contactData?.company) {
      const columnId = resolveColumnId(["company", "organization", "account"]);
      if (columnId) {
        values[columnId] = contactData.company;
      }
    }

    if (contactData?.firstName) {
      const columnId = resolveColumnId(["first name", "firstname", "given name"]);
      if (columnId) {
        values[columnId] = contactData.firstName;
      }
    }

    if (contactData?.lastName) {
      const columnId = resolveColumnId(["last name", "lastname", "surname", "family name"]);
      if (columnId) {
        values[columnId] = contactData.lastName;
      }
    }

    if (contactData?.jobTitle) {
      const columnId = resolveColumnId(["job title", "designation", "role", "title"]);
      if (columnId) {
        values[columnId] = contactData.jobTitle;
      }
    }

    return values;
  }

  private static async resolveCreateContactColumnValues(
    accessToken: string,
    boardId: string,
    requestData: any,
    contactData: any,
  ): Promise<Record<string, any> | string> {
    const providedColumnValues =
      requestData?.column_values ||
      requestData?.columnValues ||
      contactData?.column_values ||
      contactData?.columnValues;
    if (typeof providedColumnValues === "string" && providedColumnValues.trim()) {
      return providedColumnValues;
    }
    if (providedColumnValues && typeof providedColumnValues === "object" && !Array.isArray(providedColumnValues)) {
      return providedColumnValues;
    }

    const mappedValues: Record<string, any> = {};

    const emailColumnId =
      requestData?.email_column_id || requestData?.emailColumnId || process.env.MONDAY_EMAIL_COLUMN_ID;
    const phoneColumnId =
      requestData?.phone_column_id || requestData?.phoneColumnId || process.env.MONDAY_PHONE_COLUMN_ID;
    const companyColumnId =
      requestData?.company_column_id || requestData?.companyColumnId || process.env.MONDAY_COMPANY_COLUMN_ID;
    const firstNameColumnId =
      requestData?.first_name_column_id || requestData?.firstNameColumnId || process.env.MONDAY_FIRST_NAME_COLUMN_ID;
    const lastNameColumnId =
      requestData?.last_name_column_id || requestData?.lastNameColumnId || process.env.MONDAY_LAST_NAME_COLUMN_ID;
    const titleColumnId =
      requestData?.title_column_id || requestData?.titleColumnId || process.env.MONDAY_TITLE_COLUMN_ID;
    const statusColumnId =
      requestData?.status_column_id || requestData?.statusColumnId || process.env.MONDAY_STATUS_COLUMN_ID;
    const notesColumnId =
      requestData?.notes_column_id || requestData?.notesColumnId || process.env.MONDAY_NOTES_COLUMN_ID;
    const accountRelationColumnId =
      requestData?.account_relation_column_id ||
      requestData?.accountRelationColumnId ||
      process.env.MONDAY_ACCOUNT_RELATION_COLUMN_ID ||
      "contact_account";
    const dealRelationColumnId =
      requestData?.deal_relation_column_id ||
      requestData?.dealRelationColumnId ||
      process.env.MONDAY_DEAL_RELATION_COLUMN_ID ||
      "contact_deal";

    let resolvedEmailColumnId = emailColumnId;
    let resolvedPhoneColumnId = phoneColumnId;
    if ((contactData?.email && !resolvedEmailColumnId) || (contactData?.phone && !resolvedPhoneColumnId)) {
      try {
        const columns = await this.getBoardColumns(accessToken, boardId);
        const findColumnId = (typeHints: string[], titleHints: string[]): string | undefined => {
          const byType = columns.find((entry: any) => typeHints.includes(String(entry?.type || "").toLowerCase()));
          if (byType?.id) {
            return String(byType.id);
          }
          const byTitle = columns.find((entry: any) =>
            titleHints.some((hint) =>
              String(entry?.title || "")
                .toLowerCase()
                .includes(hint.toLowerCase()),
            ),
          );
          return byTitle?.id ? String(byTitle.id) : undefined;
        };

        if (!resolvedEmailColumnId) {
          resolvedEmailColumnId = findColumnId(["email"], ["email"]);
        }
        if (!resolvedPhoneColumnId) {
          resolvedPhoneColumnId = findColumnId(["phone", "text", "long_text"], ["phone", "mobile", "telephone"]);
        }
      } catch (error: any) {
        if (!(error instanceof HttpException && String(error.message).toLowerCase().includes("unauthorized"))) {
          throw error;
        }
      }
    }

    if (resolvedEmailColumnId && contactData?.email) {
      mappedValues[String(resolvedEmailColumnId)] = {
        email: contactData.email,
        text: contactData.email,
      };
    }

    if (resolvedPhoneColumnId && contactData?.phone) {
      mappedValues[String(resolvedPhoneColumnId)] = contactData.phone;
    }

    if (companyColumnId && contactData?.company) {
      mappedValues[String(companyColumnId)] = contactData.company;
    }

    if (firstNameColumnId && contactData?.firstName) {
      mappedValues[String(firstNameColumnId)] = contactData.firstName;
    }

    if (lastNameColumnId && contactData?.lastName) {
      mappedValues[String(lastNameColumnId)] = contactData.lastName;
    }

    const titleId =
      contactData?.titleId ??
      contactData?.title_id ??
      contactData?.jobTitleId ??
      contactData?.job_title_id ??
      requestData?.titleId ??
      requestData?.title_id ??
      requestData?.jobTitleId ??
      requestData?.job_title_id;
    const titleLabel =
      contactData?.title ??
      contactData?.jobTitle ??
      contactData?.jobtitle ??
      contactData?.job_title ??
      requestData?.title ??
      requestData?.jobTitle ??
      requestData?.jobtitle ??
      requestData?.job_title;
    if (titleColumnId) {
      if (titleId !== undefined && titleId !== null && String(titleId).trim() !== "") {
        mappedValues[String(titleColumnId)] = { ids: [titleId] };
      } else if (titleLabel) {
        mappedValues[String(titleColumnId)] = { labels: [String(titleLabel)] };
      }
    }

    const statusIndex =
      contactData?.statusIndex ??
      contactData?.status_index ??
      contactData?.priorityIndex ??
      contactData?.priority_index ??
      requestData?.statusIndex ??
      requestData?.status_index ??
      requestData?.priorityIndex ??
      requestData?.priority_index;
    const statusLabel = contactData?.status ?? contactData?.priority ?? requestData?.status ?? requestData?.priority;
    if (statusColumnId) {
      if (statusIndex !== undefined && statusIndex !== null && String(statusIndex).trim() !== "") {
        mappedValues[String(statusColumnId)] = { index: Number(statusIndex) };
      } else if (statusLabel) {
        mappedValues[String(statusColumnId)] = { label: String(statusLabel) };
      }
    }

    const notesValue =
      contactData?.notes ??
      contactData?.description ??
      contactData?.bio ??
      requestData?.notes ??
      requestData?.description ??
      requestData?.bio;
    if (notesColumnId && notesValue !== undefined && notesValue !== null) {
      mappedValues[String(notesColumnId)] = { text: String(notesValue) };
    }

    const accountItemIds = this.normalizeLinkedItemIds(
      contactData?.account_item_ids ??
        contactData?.accountItemIds ??
        contactData?.account_item_id ??
        contactData?.accountItemId ??
        requestData?.account_item_ids ??
        requestData?.accountItemIds ??
        requestData?.account_item_id ??
        requestData?.accountItemId,
    );
    const accountRelationValue = this.buildBoardRelationValue(accountItemIds);
    if (accountRelationColumnId && accountRelationValue.item_ids.length) {
      mappedValues[String(accountRelationColumnId)] = this.buildBoardRelationValue(accountItemIds);
    }

    const dealItemIds = this.normalizeLinkedItemIds(
      contactData?.deal_item_ids ??
        contactData?.dealItemIds ??
        contactData?.deal_item_id ??
        contactData?.dealItemId ??
        requestData?.deal_item_ids ??
        requestData?.dealItemIds ??
        requestData?.deal_item_id ??
        requestData?.dealItemId,
    );
    const dealRelationValue = this.buildBoardRelationValue(dealItemIds);
    if (dealRelationColumnId && dealRelationValue.item_ids.length) {
      mappedValues[String(dealRelationColumnId)] = this.buildBoardRelationValue(dealItemIds);
    }

    const customColumnValues =
      requestData?.custom_column_values ||
      requestData?.customColumnValues ||
      contactData?.custom_column_values ||
      contactData?.customColumnValues;
    if (customColumnValues && typeof customColumnValues === "object" && !Array.isArray(customColumnValues)) {
      Object.assign(mappedValues, customColumnValues);
    }

    if (Object.keys(mappedValues).length > 0) {
      return mappedValues;
    }

    const resolveByTitle = String(process.env.MONDAY_RESOLVE_COLUMNS_BY_TITLE || "true").toLowerCase() === "true";
    if (!resolveByTitle) {
      return {};
    }

    try {
      const columns = await this.getBoardColumns(accessToken, boardId);
      return this.buildColumnValues(columns, contactData);
    } catch (error: any) {
      if (error instanceof HttpException && String(error.message).toLowerCase().includes("unauthorized")) {
        return {};
      }
      throw error;
    }
  }

  private static normalizeLinkedItemIds(value: any): Array<number | string> {
    if (value === undefined || value === null || value === "") {
      return [];
    }

    if (Array.isArray(value)) {
      return value
        .map((item) => (typeof item === "string" ? item.trim() : item))
        .filter((item) => item !== "" && item !== null && item !== undefined);
    }

    if (typeof value === "string" && value.includes(",")) {
      return value
        .split(",")
        .map((item) => item.trim())
        .filter((item) => item.length > 0);
    }

    return [value];
  }

  private static buildBoardRelationValue(ids: Array<number | string>): any {
    const normalizedIds = ids
      .map((id) => (typeof id === "number" ? id : Number(String(id || "").trim())))
      .filter((id) => Number.isFinite(id) && id > 0);

    return {
      item_ids: normalizedIds,
    };
  }

  private static resolveContactName(contactData: any): string {
    return (
      contactData?.name ||
      [contactData?.firstName, contactData?.lastName, contactData?.lastname].filter(Boolean).join(" ").trim() ||
      contactData?.email ||
      contactData?.phone ||
      "Unnamed Contact"
    );
  }

  private static normalizeContactData(contactData: any): any {
    const data = contactData && typeof contactData === "object" ? contactData : {};
    return {
      ...data,
      firstName: data?.firstName ?? data?.first_name ?? data?.firstname ?? data?.name?.first,
      lastName: data?.lastName ?? data?.last_name ?? data?.lastname ?? data?.name?.last,
      email: data?.email ?? data?.Email ?? data?.contact?.email,
      phone: data?.phone ?? data?.Phone,
      company: data?.company ?? data?.Company ?? data?.profile?.company,
      jobTitle: data?.jobTitle ?? data?.job_title ?? data?.jobtitle ?? data?.title ?? data?.Title,
    };
  }

  private static async mondayGraphQLRequest(
    accessToken: string,
    query: string,
    variables: Record<string, any> = {},
    extraHeaders: Record<string, string> = {},
  ): Promise<any> {
    try {
      const requestBody = {
        query,
        variables,
      };
      const requestHeaders = {
        Authorization: accessToken,
        "Content-Type": "application/json",
        "API-Version": this.MONDAY_API_VERSION,
        ...extraHeaders,
      };

      const response = await axios.post(this.MONDAY_GRAPHQL_URL, requestBody, {
        headers: requestHeaders,
      });

      const requestId = response?.data?.extensions?.request_id;

      if (response.data?.errors?.length) {
        const firstError = response.data.errors[0];
        const errorCode = firstError?.extensions?.code || "UNKNOWN";
        const errorPath = Array.isArray(firstError?.path) ? firstError.path.join(".") : "query";
        const requestIdSuffix = requestId ? ` (request_id: ${requestId})` : "";
        console.error("MondayRepository ~ mondayGraphQLRequest ~ response:", response?.data);
        throw new HttpException(
          422,
          `Monday API error [${errorCode}] at ${errorPath}${requestIdSuffix}: ${firstError?.message || "Unknown error"}`,
        );
      }

      return response?.data?.data || response.data;
    } catch (error: any) {
      if (error instanceof HttpException) {
        throw error;
      }
      if (axios.isAxiosError(error)) {
        const requestId = error.response?.data?.extensions?.request_id;
        const requestIdSuffix = requestId ? ` (request_id: ${requestId})` : "";
        throw new HttpException(
          error.response?.status || 500,
          `Monday API error${requestIdSuffix}: ${JSON.stringify(error.response?.data || error.message)}`,
        );
      }
      throw new HttpException(500, error?.message || "Unexpected Monday API error.");
    }
  }

  public static async createCallLog(requestData: any, userData: IUser): Promise<any> {
    const accessToken = await this.getUserMondayToken(userData?.userUuid, requestData);

    if (!accessToken) {
      throw new HttpException(404, "No Monday access token found for user.");
    }

    const callData = requestData?.callData || requestData || {};
    const phone = String(callData?.phone || callData?.value || "").trim();
    if (!phone) {
      throw new HttpException(400, "phone is required in requestData.");
    }
    const boardId = await this.resolveBoardId(accessToken);

    if (!boardId) {
      throw new HttpException(400, "board_id is required. Pass board_id in request or set MONDAY_CALLS_BOARD_ID.");
    }

    const groupId = (requestData?.group_id || requestData?.groupId || "").toString().trim();
    const direction = String(callData?.direction || "Outbound").trim();
    const status = String(callData?.status || "UNKNOWN").trim();
    const callTime = String(callData?.time || new Date().toISOString()).trim();
    const billsec = Number(callData?.billsec ?? callData?.duration ?? 0);
    const didNumber = String(callData?.didNumber || "").trim();
    const itemName = `${direction} Call - ${phone}`;

    const providedColumnValues = requestData?.column_values || requestData?.columnValues;
    let columnValues: any =
      providedColumnValues && typeof providedColumnValues === "object" && !Array.isArray(providedColumnValues)
        ? { ...providedColumnValues }
        : {};

    const statusColumnId =
      requestData?.status_column_id || requestData?.statusColumnId || process.env.MONDAY_CALL_STATUS_COLUMN_ID;
    const phoneColumnId =
      requestData?.phone_column_id || requestData?.phoneColumnId || process.env.MONDAY_CALL_PHONE_COLUMN_ID;
    const directionColumnId =
      requestData?.direction_column_id || requestData?.directionColumnId || process.env.MONDAY_CALL_DIRECTION_COLUMN_ID;
    const durationColumnId =
      requestData?.duration_column_id || requestData?.durationColumnId || process.env.MONDAY_CALL_DURATION_COLUMN_ID;
    const timeColumnId =
      requestData?.time_column_id || requestData?.timeColumnId || process.env.MONDAY_CALL_TIME_COLUMN_ID;

    if (statusColumnId && !columnValues[String(statusColumnId)]) {
      columnValues[String(statusColumnId)] = { label: status };
    }
    if (phoneColumnId && !columnValues[String(phoneColumnId)]) {
      columnValues[String(phoneColumnId)] = phone;
    }
    if (directionColumnId && !columnValues[String(directionColumnId)]) {
      columnValues[String(directionColumnId)] = direction;
    }
    if (durationColumnId && !columnValues[String(durationColumnId)]) {
      columnValues[String(durationColumnId)] = billsec;
    }
    if (timeColumnId && !columnValues[String(timeColumnId)]) {
      columnValues[String(timeColumnId)] = callTime;
    }

    const mutation = groupId
      ? `
        mutation ($boardId: ID!, $groupId: String!, $itemName: String!, $columnVals: JSON!) {
          create_item(board_id: $boardId, group_id: $groupId, item_name: $itemName, column_values: $columnVals) {
            id
            name
          }
        }
      `
      : `
        mutation ($boardId: ID!, $itemName: String!, $columnVals: JSON!) {
          create_item(board_id: $boardId, item_name: $itemName, column_values: $columnVals) {
            id
            name
          }
        }
      `;

    const columnVals =
      typeof providedColumnValues === "string" ? providedColumnValues : JSON.stringify(columnValues || {});

    const variables = groupId
      ? {
          boardId,
          groupId,
          itemName,
          columnVals,
        }
      : {
          boardId,
          itemName,
          columnVals,
        };

    const data = await this.mondayGraphQLRequest(accessToken, mutation, variables);
    const createdItem = data?.create_item || {};

    const updateBody = `Status: ${status}\nDirection: ${direction}\nPhone: ${phone}\nDID Number: ${didNumber}\nExtension: ${callData?.extension || ""}\nDuration: ${billsec}\nTime: ${callTime}\nCall UUID: ${callData?.callID || ""}\nSIP Call ID: ${callData?.sipcallID || ""}`;
    if (createdItem?.id) {
      const updateMutation = `
        mutation ($itemId: ID!, $body: String!) {
          create_update(item_id: $itemId, body: $body) {
            id
          }
        }
      `;
      await this.mondayGraphQLRequest(accessToken, updateMutation, {
        itemId: String(createdItem.id),
        body: updateBody,
      });
    }

    const result = {
      board_id: String(boardId),
      item_id: createdItem?.id || null,
      item: createdItem,
    };

    return result;
  }
}
