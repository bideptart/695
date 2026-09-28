import { HttpException } from "@/exceptions/HttpException";
import { IUser } from "@/RequestWithUser";
import secret from "@/config/secret";
import axios from "axios";
import * as QueryString from "querystring";
import { CrmTokenModel } from "@/models/CrmTokenModel";
import { CRMModel } from "@/models/CRMModel";

export class MSRepository {
  // private static MSUrl: string = `${secret.MS_API_URL}`;
  private static readonly TYPE: string = "MS_TEAMS";
  private static readonly MS_CONSUMER_TENANT_ID =
    "9188040d-6c67-4c5b-b112-36a304b66dad";

  private static getMSTeamsCredentials(requestData: any = {}): {
    clientId: string;
    clientSecret: string;
    redirectUri: string;
    authority: string;
  } {
    const azureDetails =
      requestData?.azure_details || requestData?.azureDetails || {};

    return {
      clientId: String(
        azureDetails?.clientId || secret.MSTEAMS_CLIENT_ID || "",
      ).trim(),
      clientSecret: String(
        azureDetails?.clientSecret || secret.MSTEAMS_CLIENT_SECRET || "",
      ).trim(),
      redirectUri: String(
        requestData?.callback_url || secret.REDIRECT_URL || "",
      ).trim(),
      authority: String(
        azureDetails?.authority || secret.MSTEAMS_AUTHORITY || "",
      ).trim(),
    };
  }

  private static getGraphHeaders(accessToken: string): Record<string, string> {
    return {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      Prefer: 'IdType="ImmutableId"',
    };
  }

  private static normalizePhone(value: any): string {
    return String(value || "")
      .replace(/[^0-9]/g, "")
      .trim();
  }

  private static isPhoneMatch(left: any, right: any): boolean {
    const leftPhone = this.normalizePhone(left);
    const rightPhone = this.normalizePhone(right);
    return Boolean(
      leftPhone &&
      rightPhone &&
      (leftPhone === rightPhone ||
        leftPhone.endsWith(rightPhone) ||
        rightPhone.endsWith(leftPhone)),
    );
  }

  private static readTeamsTarget(source: any = {}): {
    chatId: string;
    teamId: string;
    channelId: string;
  } {
    const read = (obj: any, keys: string[]): string => {
      if (!obj || typeof obj !== "object") {
        return "";
      }
      for (const key of keys) {
        const value = String(obj?.[key] || "").trim();
        if (value) {
          return value;
        }
      }
      return "";
    };

    const target = {
      chatId: read(source, ["chatId", "chatID", "chat_id"]),
      teamId: read(source, ["teamId", "teamID", "team_id"]),
      channelId: read(source, ["channelId", "channelID", "channel_id"]),
    };

    if (target.chatId || (target.teamId && target.channelId)) {
      return target;
    }

    if (source?.teamsTarget && typeof source.teamsTarget === "object") {
      return this.readTeamsTarget(source.teamsTarget);
    }

    if (source?.additionalData && typeof source.additionalData === "object") {
      return this.readTeamsTarget(source.additionalData);
    }

    return { chatId: "", teamId: "", channelId: "" };
  }

  private static hasTeamsTarget(target: {
    chatId?: string;
    teamId?: string;
    channelId?: string;
  }): boolean {
    return Boolean(target?.chatId || (target?.teamId && target?.channelId));
  }

  private static getTeamsGraphHeaders(
    accessToken: string,
  ): Record<string, string> {
    return {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    };
  }

  private static readEmail(source: any = {}): string {
    const email = String(
      source?.teamsUserEmail ||
        source?.email ||
        source?.userPrincipalName ||
        source?.contact?.email ||
        "",
    ).trim();

    if (email) {
      return email;
    }

    if (Array.isArray(source?.emailAddresses)) {
      const firstEmail = source.emailAddresses.find((item: any) =>
        String(item?.address || "").trim(),
      );
      return String(firstEmail?.address || "").trim();
    }

    return "";
  }

  private static readTeamsUserIdentity(source: any = {}): {
    userId: string;
    tenantId: string;
  } {
    const read = (keys: string[]): string => {
      for (const key of keys) {
        const value = String(source?.[key] || "").trim();
        if (value) {
          return value;
        }
      }
      return "";
    };

    return {
      userId: read([
        "teamsUserId",
        "teams_user_id",
        "externalUserId",
        "external_user_id",
        "aadUserId",
        "azureUserId",
      ]),
      tenantId: read([
        "teamsTenantId",
        "teams_tenant_id",
        "externalTenantId",
        "external_tenant_id",
        "tenantId",
        "tenant_id",
      ]),
    };
  }

  private static escapeODataString(value: any): string {
    return String(value || "").replace(/'/g, "''");
  }

  private static async findExistingTeamsChat(
    accessToken: string,
    params: { email?: string; userId?: string },
    diagnostics?: any[],
  ): Promise<{ chatId: string; teamId: string; channelId: string } | null> {
    const headers = this.getTeamsGraphHeaders(accessToken);
    const email = String(params?.email || "")
      .trim()
      .toLowerCase();
    const userId = String(params?.userId || "").trim();
    let nextUrl =
      "https://graph.microsoft.com/v1.0/me/chats?$expand=members&$top=50";

    try {
      while (nextUrl) {
        const chatsResponse = await axios.get(nextUrl, { headers });
        

        const chats = Array.isArray(chatsResponse?.data?.value)
          ? chatsResponse.data.value
          : [];
        const chatSummaries = chats.map((chat: any) => ({
          id: chat?.id || "",
          chatType: chat?.chatType || "",
          tenantId: chat?.tenantId || "",
          webUrl: chat?.webUrl || "",
          members: (Array.isArray(chat?.members) ? chat.members : []).map(
            (member: any) => ({
              id: member?.id || "",
              userId: member?.userId || "",
              tenantId: member?.tenantId || "",
              displayName: member?.displayName || "",
              email: member?.email || "",
              userPrincipalName: member?.userPrincipalName || "",
              roles: member?.roles || [],
              odataType: member?.["@odata.type"] || "",
            }),
          ),
        }));
        
        const existingChat = chats.find((chat: any) => {
          if (chat?.chatType && chat.chatType !== "oneOnOne") {
            return false;
          }

          const members = Array.isArray(chat?.members) ? chat.members : [];
          return members.some((member: any) => {
          const memberUserId = String(member?.userId || "").trim();
          const memberEmail = String(member?.email || "")
            .trim()
            .toLowerCase();
          const memberUserPrincipalName = String(
            member?.userPrincipalName || "",
          )
            .trim()
            .toLowerCase();
          const memberDisplayName = String(member?.displayName || "")
            .trim()
            .toLowerCase();
          return Boolean(
            (userId && memberUserId === userId) ||
              (email &&
                [memberEmail, memberUserPrincipalName, memberDisplayName]
                  .filter(Boolean)
                  .includes(email)),
          );
        });
        });

        if (existingChat?.id) {
          return {
            chatId: String(existingChat.id).trim(),
            teamId: "",
            channelId: "",
          };
        }

        nextUrl = String(chatsResponse?.data?.["@odata.nextLink"] || "").trim();
      }
    } catch (error: any) {
      this.addGraphDiagnostic(
        diagnostics,
        "resolve_teams_target.find_existing_chat",
        error,
      );
      console.error(
        "MSRepository ~ findExistingTeamsChat ~ error:",
        error?.response?.data || error?.message || error,
      );
    }

    return null;
  }

  private static isAzureAdObjectId(value: any): boolean {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      String(value || "").trim(),
    );
  }

  private static isMicrosoftConsumerTenant(tenantId: any): boolean {
    return (
      String(tenantId || "")
        .trim()
        .toLowerCase() === this.MS_CONSUMER_TENANT_ID
    );
  }

  private static getMicrosoftAccountType(params: {
    id?: any;
    tenantId?: any;
  }): "work_or_school" | "personal_microsoft" {
    if (this.isMicrosoftConsumerTenant(params?.tenantId)) {
      return "personal_microsoft";
    }

    return this.isAzureAdObjectId(params?.id)
      ? "work_or_school"
      : "personal_microsoft";
  }

  private static describeGraphAccount(
    user: any = {},
    requestedEmail = "",
  ): any {
    const id = String(user?.id || "").trim();
    const mail = String(user?.mail || "")
      .trim()
      .toLowerCase();
    const userPrincipalName = String(user?.userPrincipalName || "")
      .trim()
      .toLowerCase();
    const requested = String(requestedEmail || "")
      .trim()
      .toLowerCase();
    const accountType = this.getMicrosoftAccountType({ id });

    return {
      requestedEmail: requested || null,
      returnedId: id || null,
      returnedMail: mail || null,
      returnedUserPrincipalName: userPrincipalName || null,
      displayName: user?.displayName || null,
      accountType,
      isAzureAdObjectId: this.isAzureAdObjectId(id),
      matchesRequestedEmail: requested
        ? [mail, userPrincipalName].filter(Boolean).includes(requested)
        : null,
    };
  }

  private static decodeJwtPayload(token: any): any | null {
    const value = String(token || "").trim();
    const payload = value.split(".")?.[1];
    if (!payload) {
      return null;
    }

    try {
      const normalizedPayload = payload
        .replace(/-/g, "+")
        .replace(/_/g, "/")
        .padEnd(Math.ceil(payload.length / 4) * 4, "=");
      return JSON.parse(
        Buffer.from(normalizedPayload, "base64").toString("utf8"),
      );
    } catch (error: any) {
      console.error(
        "MSRepository ~ decodeJwtPayload ~ error:",
        error?.message || error,
      );
      return null;
    }
  }

  private static summarizeMSTokenResponse(responseData: any = {}): any {
    const grantedScopes = String(responseData?.scope || "")
      .split(/\s+/)
      .map((scope) => scope.trim())
      .filter(Boolean);
    const requiredTeamsScopes = [
      "Chat.Create",
      "Chat.ReadWrite",
      "ChatMessage.Send",
      "ChannelMessage.Send",
      "Team.ReadBasic.All",
      "User.ReadBasic.All",
    ];
    const missingTeamsScopes = requiredTeamsScopes.filter(
      (scope) => !grantedScopes.includes(scope),
    );
    const idTokenPayload = this.decodeJwtPayload(responseData?.id_token);
    const oid = String(idTokenPayload?.oid || "").trim();

    return {
      tokenType: responseData?.token_type || null,
      expiresIn: responseData?.expires_in || null,
      extExpiresIn: responseData?.ext_expires_in || null,
      grantedScopes,
      missingTeamsScopes,
      hasAccessToken: Boolean(responseData?.access_token),
      hasRefreshToken: Boolean(responseData?.refresh_token),
      hasIdToken: Boolean(responseData?.id_token),
      idToken: {
        tenantId: idTokenPayload?.tid || null,
        oid: oid || null,
        preferredUsername: idTokenPayload?.preferred_username || null,
        email: idTokenPayload?.email || null,
        name: idTokenPayload?.name || null,
        accountType: this.getMicrosoftAccountType({
          id: oid,
          tenantId: idTokenPayload?.tid,
        }),
      },
      teamsCapability:
        missingTeamsScopes.length === 0
          ? "available"
          : "limited_or_unavailable",
    };
  }

  private static summarizeStoredMSTokenInfo(tokenInfo: any = {}): any {
    const diagnostics = tokenInfo?.tokenDiagnostics || {};
    const idToken = diagnostics?.idToken || {};

    return {
      connectedUserId: tokenInfo?.id || null,
      connectedDisplayName: tokenInfo?.displayName || null,
      connectedEmail: tokenInfo?.email || null,
      tenantId: idToken?.tenantId || null,
      accountType: idToken?.accountType || null,
      grantedScopes: diagnostics?.grantedScopes || [],
      missingTeamsScopes: diagnostics?.missingTeamsScopes || [],
      teamsCapability: diagnostics?.teamsCapability || null,
    };
  }

  private static classifyGraphError(error: any): {
    category: string;
    status: number | null;
    code: string;
    message: string;
  } {
    const status = error?.response?.status || null;
    const graphError =
      error?.response?.data?.error || error?.response?.data || {};
    const code = String(graphError?.code || "").trim();
    const message = String(
      graphError?.message || error?.message || "Unknown Microsoft Graph error",
    ).trim();
    const codeText = `${code} ${message}`.toLowerCase();

    let category = "unknown";
    if (
      status === 401 ||
      codeText.includes("invalidauthenticationtoken") ||
      codeText.includes("invalid authentication token")
    ) {
      category = "auth";
    } else if (
      status === 403 ||
      codeText.includes("authorization_requestdenied") ||
      codeText.includes("accessdenied") ||
      codeText.includes("forbidden") ||
      codeText.includes("insufficient privileges") ||
      codeText.includes("permission")
    ) {
      category = "permission";
    } else if (status === 404 || codeText.includes("resourcenotfound")) {
      category = "not_found";
    } else if (status === 400) {
      category = "bad_request";
    } else if (status && status >= 500) {
      category = "microsoft_graph";
    } else if (
      ["ENOTFOUND", "ECONNRESET", "ETIMEDOUT", "ECONNABORTED"].includes(
        String(error?.code || ""),
      )
    ) {
      category = "network";
    }

    return { category, status, code, message };
  }

  private static addGraphDiagnostic(
    diagnostics: any[] | undefined,
    stage: string,
    error: any,
  ): void {
    if (!diagnostics) {
      return;
    }

    diagnostics.push({
      stage,
      ...this.classifyGraphError(error),
    });
  }

  private static summarizeGraphDiagnostics(diagnostics: any[] = []): string {
    if (!diagnostics.length) {
      return "No Microsoft Graph diagnostic details were captured.";
    }

    const priority = [
      "auth",
      "permission",
      "identity_mismatch",
      "personal_account",
      "not_found",
      "bad_request",
      "network",
      "microsoft_graph",
      "same_user",
      "data",
      "unknown",
    ];
    const primary =
      priority
        .map((category) =>
          diagnostics.find((item) => item?.category === category),
        )
        .find(Boolean) || diagnostics[0];

    return JSON.stringify({
      likelyCause: primary?.category || "unknown",
      failedStage: primary?.stage || "",
      graphStatus: primary?.status || null,
      graphCode: primary?.code || "",
      graphMessage: primary?.message || "",
      diagnostics,
    });
  }

  private static addUnresolvedTeamsTargetDiagnostic(
    diagnostics: any[],
    stage: string,
    source: any = {},
  ): void {
    if (
      diagnostics.length ||
      this.hasTeamsTarget(this.readTeamsTarget(source))
    ) {
      return;
    }

    diagnostics.push({
      stage,
      category: "data",
      status: null,
      code: "",
      message:
        "Teams target was not resolved. Contact saved in Outlook, but call logs need a Teams/Azure AD user email or explicit chatId/teamId/channelId.",
    });
  }

  private static async resolveTeamsTarget(
    accessToken: string,
    source: any = {},
    existingTarget?: { chatId: string; teamId: string; channelId: string },
    diagnostics?: any[],
  ): Promise<{ chatId: string; teamId: string; channelId: string }> {
    const teamsTarget = existingTarget || this.readTeamsTarget(source);
    
    if (this.hasTeamsTarget(teamsTarget)) {
      return teamsTarget;
    }

    const email = this.readEmail(source);

    if (!email) {
      diagnostics?.push({
        stage: "resolve_teams_target.email",
        category: "data",
        status: null,
        code: "",
        message: "No email found to resolve a Teams user.",
      });
      return teamsTarget;
    }

    const headers = this.getTeamsGraphHeaders(accessToken);
    let meResponse: any;
    let teamsUserResponse: any;
    const requestedTeamsIdentity = this.readTeamsUserIdentity(source);

    try {
      meResponse = await axios.get("https://graph.microsoft.com/v1.0/me", {
        headers,
      });
    } catch (error: any) {
      this.addGraphDiagnostic(
        diagnostics,
        "resolve_teams_target.get_me",
        error,
      );
      console.error(
        "MSRepository ~ resolveTeamsTarget ~ get me error:",
        error?.response?.data || error?.message || error,
      );
      return teamsTarget;
    }

    const connectedUser = meResponse?.data || {};
    const connectedUserId = String(connectedUser?.id || "").trim();
    const connectedAccountType = this.describeGraphAccount(connectedUser);
    
    if (!this.isAzureAdObjectId(connectedUserId)) {
      diagnostics?.push({
        stage: "resolve_teams_target.connected_account",
        category: "personal_account",
        status: null,
        code: "",
        message:
          "Connected Microsoft account appears to be a personal Outlook/MSA account. Continuing Teams lookup, but this account may not be able to resolve work/school Teams users from another tenant. Provide chatId/teamId/channelId if automatic lookup fails.",
      });
    }

    const existingChatByEmail = await this.findExistingTeamsChat(
      accessToken,
      {
        email,
        userId: requestedTeamsIdentity.userId,
      },
      diagnostics,
    );
    if (existingChatByEmail?.chatId) {
      return existingChatByEmail;
    }

    if (requestedTeamsIdentity.userId) {
      teamsUserResponse = {
        data: {
          id: requestedTeamsIdentity.userId,
          mail: email,
          userPrincipalName: email,
          displayName: source?.displayName || source?.name || email,
        },
      };
      
    } else {
      try {
        teamsUserResponse = await axios.get(
          `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(email)}`,
          { headers },
        );
      } catch (error: any) {
        console.error(
          "MSRepository ~ resolveTeamsTarget ~ get teams user error:",
          error?.response?.data || error?.message || error,
        );
        try {
          const escapedEmail = this.escapeODataString(email);
          const userSearchUrl =
            `https://graph.microsoft.com/v1.0/users?` +
            `$filter=mail eq '${escapedEmail}' or userPrincipalName eq '${escapedEmail}'` +
            `&$select=id,displayName,mail,userPrincipalName`;
          const userSearchResponse = await axios.get(userSearchUrl, { headers });
          const users = Array.isArray(userSearchResponse?.data?.value)
            ? userSearchResponse.data.value
            : [];
          if (users?.[0]?.id) {
            teamsUserResponse = { data: users[0] };
          } else {
            const graphError = this.classifyGraphError(error);
            diagnostics?.push({
              stage: "resolve_teams_target.get_teams_user",
              ...graphError,
              message:
                graphError.category === "not_found"
                  ? `Teams/Azure AD user '${email}' was not found by id, mail, or userPrincipalName. For external/federated Teams users, provide teamsUserId and teamsTenantId, or provide chatId/teamId/channelId.`
                  : graphError.message,
            });
            return teamsTarget;
          }
        } catch (searchError: any) {
          const graphError = this.classifyGraphError(searchError);
          diagnostics?.push({
            stage: "resolve_teams_target.search_teams_user",
            ...graphError,
            message:
              graphError.category === "not_found"
                ? `Teams/Azure AD user '${email}' was not found. For external/federated Teams users, provide teamsUserId and teamsTenantId, or provide chatId/teamId/channelId.`
                : graphError.message,
          });
          console.error(
            "MSRepository ~ resolveTeamsTarget ~ search teams user error:",
            searchError?.response?.data || searchError?.message || searchError,
          );
          return teamsTarget;
        }
      }
    }

    const me = meResponse?.data || {};
    const teamsUser = teamsUserResponse?.data || {};
    const meId = String(me?.id || "").trim();
    const teamsUserId = String(teamsUser?.id || "").trim();
    const targetAccountType = this.describeGraphAccount(teamsUser, email);
    

    if (!meId || !teamsUserId) {
      diagnostics?.push({
        stage: "resolve_teams_target.user_ids",
        category: "data",
        status: null,
        code: "",
        message:
          "Microsoft Graph did not return both current user and contact user ids.",
      });
      return teamsTarget;
    }

    if (targetAccountType.matchesRequestedEmail === false) {
      diagnostics?.push({
        stage: "resolve_teams_target.target_identity_mismatch",
        category: "identity_mismatch",
        status: null,
        code: "",
        message:
          "Microsoft Graph returned a different account than the requested Teams email. Chat creation skipped to avoid sending Teams messages to the wrong user.",
        requestedEmail: targetAccountType.requestedEmail,
        returnedMail: targetAccountType.returnedMail,
        returnedUserPrincipalName: targetAccountType.returnedUserPrincipalName,
        returnedAccountType: targetAccountType.accountType,
      });
      
      return teamsTarget;
    }

    if (meId === teamsUserId) {
      diagnostics?.push({
        stage: "resolve_teams_target.same_user",
        category: "same_user",
        status: null,
        code: "",
        message:
          "Matched Outlook contact email resolves to the connected MS user. A Teams one-on-one chat target cannot be created for the connected user talking to themselves. Use a different Teams/Azure AD user email or provide chatId/teamId/channelId.",
      });
      
      return teamsTarget;
    }

    const existingChatByUserId = await this.findExistingTeamsChat(
      accessToken,
      { email, userId: teamsUserId },
      diagnostics,
    );
    if (existingChatByUserId?.chatId) {
      return existingChatByUserId;
    }

    try {
      const targetMemberRole = String(
        source?.teamsUserRole || source?.teams_user_role || "owner",
      ).trim();
      const targetMember: any = {
        "@odata.type": "#microsoft.graph.aadUserConversationMember",
        roles: [targetMemberRole || "owner"],
        "user@odata.bind": `https://graph.microsoft.com/v1.0/users('${teamsUserId}')`,
      };

      if (requestedTeamsIdentity.userId) {
        targetMember.userId = requestedTeamsIdentity.userId;
      }
      if (requestedTeamsIdentity.tenantId) {
        targetMember.tenantId = requestedTeamsIdentity.tenantId;
      }

      const createChatPayload = {
        chatType: "oneOnOne",
        members: [
          {
            "@odata.type": "#microsoft.graph.aadUserConversationMember",
            roles: ["owner"],
            "user@odata.bind": `https://graph.microsoft.com/v1.0/users('${meId}')`,
          },
          targetMember,
        ],
      };
      
      const createChatResponse = await axios.post(
        "https://graph.microsoft.com/v1.0/chats",
        createChatPayload,
        { headers },
      );
      
      const chatId = String(createChatResponse?.data?.id || "").trim();
      
      return chatId ? { chatId, teamId: "", channelId: "" } : teamsTarget;
    } catch (error: any) {
      this.addGraphDiagnostic(
        diagnostics,
        "resolve_teams_target.create_chat",
        error,
      );
      console.error(
        "MSRepository ~ resolveTeamsTarget ~ error:",
        error?.response?.data || error?.message || error,
      );
      return teamsTarget;
    }
  }

  private static async findMSContactByEmailOrPhone(
    accessToken: string,
    searchData: { email?: string; phone?: string },
  ): Promise<any | null> {
    const email = String(searchData?.email || "")
      .trim()
      .toLowerCase();
    const phone = String(searchData?.phone || "").trim();

    if (!email && !phone) {
      return null;
    }

    let url =
      "https://graph.microsoft.com/v1.0/me/contacts?$top=100&$select=id,displayName,givenName,surname,emailAddresses,businessPhones,mobilePhone,homePhones,companyName,categories";
    let pageCount = 0;

    while (url && pageCount < 5) {
      const response = await axios.get(url, {
        headers: this.getGraphHeaders(accessToken),
      });

      const contacts = Array.isArray(response?.data?.value)
        ? response.data.value
        : [];
      const matchedContact = contacts.find((contact: any) => {
        const emailMatch =
          email &&
          Array.isArray(contact?.emailAddresses) &&
          contact.emailAddresses.some(
            (entry: any) =>
              String(entry?.address || "")
                .trim()
                .toLowerCase() === email,
          );

        const phoneValues = [
          ...(Array.isArray(contact?.businessPhones)
            ? contact.businessPhones
            : []),
          ...(Array.isArray(contact?.homePhones) ? contact.homePhones : []),
          contact?.mobilePhone,
        ];
        const phoneMatch =
          phone &&
          phoneValues.some((contactPhone: any) =>
            this.isPhoneMatch(contactPhone, phone),
          );

        return Boolean(emailMatch || phoneMatch);
      });

      if (matchedContact?.id) {
        return matchedContact;
      }

      url = response?.data?.["@odata.nextLink"] || "";
      pageCount += 1;
    }

    return null;
  }

  public static async auth(requestData: any = {}): Promise<any> {
    const msCredentials = this.getMSTeamsCredentials(requestData);

    if (!msCredentials.clientId || !msCredentials.redirectUri) {
      throw new HttpException(
        500,
        "MS Teams Client ID or Redirect URL is not configured.",
      );
    }

    const params = new URLSearchParams({
      client_id: msCredentials.clientId,
      response_type: "code",
      redirect_uri: msCredentials.redirectUri,
      response_mode: "query",
      scope: [
        "openid",
        "profile",
        "email",
        "offline_access",
        "User.Read",
        "Contacts.ReadWrite",
        "Team.ReadBasic.All",
        "ChannelMessage.Send",
        "Calendars.ReadWrite",
        "Chat.Create",
        "Chat.ReadWrite",
        "ChatMessage.Send",
        "User.ReadBasic.All",
        "User.Read.All",
        "Directory.Read.All",
      ].join(" "),
      state: "MS_TEAMS",
      prompt: "select_account",
    });

    const authorityUrl = msCredentials.authority;

    return `${authorityUrl}/oauth2/v2.0/authorize?${params.toString()}`;
  }

  public static async getMSToken(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    let { code } = requestData;
    const msCredentials = this.getMSTeamsCredentials(requestData);
    const authorityUrl = msCredentials.authority;
    const tokenUrl: string = `${authorityUrl}/oauth2/v2.0/token`;
    const type = this.TYPE;

    if (
      !msCredentials.clientId ||
      !msCredentials.clientSecret ||
      !msCredentials.redirectUri
    ) {
      throw new HttpException(
        500,
        "MS Teams Client ID, Client Secret, or Redirect URL is not configured.",
      );
    }

    const data = QueryString.stringify({
      grant_type: "authorization_code",
      client_id: msCredentials.clientId,
      client_secret: msCredentials.clientSecret,
      redirect_uri: msCredentials.redirectUri,
      code,
    });

    const response = await axios.post(tokenUrl, data, {
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
      },
    });
    const responseData = response.data;
    const tokenDiagnostics = this.summarizeMSTokenResponse(responseData);
    

    if (responseData?.error) {
      return `OAuth token error: ${responseData.error}`;
    }

    if (!responseData?.access_token) {
      throw new HttpException(
        400,
        `OAuth token error: ${responseData.error || "No access token returned"}`,
      );
    }

    const { access_token, refresh_token, expires_in } = responseData;

    const expires_at = new Date(Date.now() + expires_in * 1000);

    const webhookSubscription = await this.setupHook(userData, access_token);
    
    const tokenInfo = {
      ...((await this.getTokenInfo(access_token)) || {}),
      tokenDiagnostics,
    };

    await CrmTokenModel.findOneAndUpdate(
      {
        userId: userData.userUuid,
        companyId: userData.companyUuid,
        siteId: userData.siteUuid,
        type,
      },
      {
        domain: userData.domain,
        accessToken: access_token,
        refreshToken: refresh_token,
        expiredAt: expires_at,
        type,
        tokenInfo,
        subscription: {
          ...webhookSubscription,
          expirationDateTime: new Date(webhookSubscription.expirationDateTime),
        },
      },
      { upsert: true, new: true },
    );

    return responseData;
  }

  static async getTokenInfo(accessToken: string): Promise<object | null> {
    try {
      const me = await axios.get(`https://graph.microsoft.com/v1.0/me`, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
      });

      const { id, displayName, mail: email } = me.data;

      const tokenInfo = {
        id,
        displayName,
        email,
      };

      return tokenInfo;
    } catch (error: any) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status || 500;
        const errorData = error.response?.data || error.message;
        console.error("MSRepository ~ getTokenInfo ~ error:", errorData);

        throw new HttpException(
          status,
          `MS token info error: ${JSON.stringify(errorData)}`,
        );
      } else {
        console.error(
          "MSRepository ~ getTokenInfo ~ error:",
          error?.message || error,
        );
        throw new HttpException(500, "Unexpected error occurred.");
      }
    }
  }

  public static async accountDetail(userData: IUser): Promise<any> {
    const record = await CrmTokenModel.findOne({
      userId: userData.userUuid,
      type: this.TYPE,
    });

    if (!record) {
      throw new HttpException(404, "No MS integration token found for user.");
    }
    return MSRepository.getTokenInfo(record.accessToken);
  }

  public static async createContact(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const tokenRecord = await this.getUserMSTokenRecord(
      userData?.userUuid,
      requestData,
    );
    
    const accessToken = tokenRecord?.accessToken;
    if (!accessToken) {
      throw new HttpException(404, "No MS access token found for user.");
    }

    const input = requestData || {};
    const firstName = String(input?.firstName || "").trim();
    const lastName = String(input?.lastName || "").trim();
    const fullName = `${firstName} ${lastName}`.trim();
    const email = String(input?.email || "").trim();
    const phone = String(input?.phone || "").trim();
    const company = String(input?.company || "");
    const jobTitle = String(input?.jobtitle || "");
    const graphDiagnostics: any[] = [];
    let teamsTarget = this.readTeamsTarget(input);
    
    teamsTarget = await this.resolveTeamsTarget(
      accessToken,
      input,
      teamsTarget,
      graphDiagnostics,
    );
    
    const graphHeaders = this.getGraphHeaders(accessToken);

    const contactPayload: any = {
      givenName: firstName,
      surname: lastName,
      displayName: fullName,
      companyName: company,
      jobTitle,
      businessPhones: [phone],
      emailAddresses: [
        {
          address: email,
          name: fullName || email,
        },
      ],
    };
    if (this.hasTeamsTarget(teamsTarget)) {
      contactPayload.personalNotes = JSON.stringify(teamsTarget);
    }
    

    try {
      const response = await axios.post(
        "https://graph.microsoft.com/v1.0/me/contacts",
        contactPayload,
        {
          headers: graphHeaders,
        },
      );

      const contact = response?.data || {};
      this.addUnresolvedTeamsTargetDiagnostic(
        graphDiagnostics,
        "create_contact.resolve_teams_target",
        input,
      );
      
      return {
        id: contact?.id || null,
        displayName: contact?.displayName || null,
        createdDateTime: contact?.createdDateTime || null,
        teamsTarget: this.hasTeamsTarget(teamsTarget) ? teamsTarget : null,
        teamsDiagnostics: graphDiagnostics,
        tokenDiagnostics: this.summarizeStoredMSTokenInfo(
          tokenRecord?.tokenInfo,
        ),
        contact,
      };
    } catch (error: any) {
      console.error(
        "MSRepository ~ createContact ~ error:",
        error?.response?.data || error?.message || error,
      );
      if (axios.isAxiosError(error)) {
        const status = error.response?.status || 500;
        this.addGraphDiagnostic(
          graphDiagnostics,
          "create_contact.create_outlook_contact",
          error,
        );

        throw new HttpException(
          status,
          `MS create contact error: ${this.summarizeGraphDiagnostics(graphDiagnostics)}`,
        );
      }
      throw new HttpException(
        500,
        error?.message || "Unexpected MS create contact error.",
      );
    }
  }

  public static async updateContact(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const graphDiagnostics: any[] = [];
    try {
      const contactId = String(
        requestData?.crmContactId ??
          requestData?.contactId ??
          requestData?.contact_id ??
          requestData?.id ??
          "",
      ).trim();

      if (!contactId) {
        throw new HttpException(400, "crmContactId is required.");
      }

      const tokenRecord = await this.getUserMSTokenRecord(
        userData?.userUuid,
        requestData,
      );
      
      const accessToken = tokenRecord?.accessToken;
      if (!accessToken) {
        throw new HttpException(404, "No MS access token found for user.");
      }

      const graphHeaders = this.getGraphHeaders(accessToken);
      const buildContactUrl = (targetContactId: string): string =>
        `https://graph.microsoft.com/v1.0/me/contacts/${encodeURIComponent(targetContactId)}`;

      const hasValue = (value: any): boolean =>
        value !== undefined && value !== null;

      const firstName = hasValue(requestData?.firstName)
        ? String(requestData.firstName).trim()
        : hasValue(requestData?.name?.first)
          ? String(requestData.name.first).trim()
          : undefined;
      const lastName = hasValue(requestData?.lastName)
        ? String(requestData.lastName).trim()
        : hasValue(requestData?.name?.last)
          ? String(requestData.name.last).trim()
          : undefined;
      const email = hasValue(requestData?.email)
        ? String(requestData.email).trim()
        : hasValue(requestData?.contact?.email)
          ? String(requestData.contact.email).trim()
          : undefined;
      const phone = hasValue(requestData?.phone)
        ? String(requestData.phone).trim()
        : undefined;
      const company = hasValue(requestData?.company)
        ? String(requestData.company).trim()
        : hasValue(requestData?.profile?.company)
          ? String(requestData.profile.company).trim()
          : undefined;
      const belongsTo = hasValue(requestData?.belongsTo)
        ? String(requestData.belongsTo).trim()
        : undefined;
      let teamsTargetSource = { ...requestData, email };
      let teamsTarget = this.readTeamsTarget(teamsTargetSource);
      
      if (
        !this.hasTeamsTarget(teamsTarget) &&
        !this.readEmail(teamsTargetSource)
      ) {
        try {
          const existingContact = await axios.get(buildContactUrl(contactId), {
            headers: graphHeaders,
          });
          teamsTargetSource = {
            ...teamsTargetSource,
            ...(existingContact?.data || {}),
          };
        } catch (lookupError: any) {
          this.addGraphDiagnostic(
            graphDiagnostics,
            "update_contact.get_existing_contact",
            lookupError,
          );
          console.error(
            "MSRepository ~ updateContact ~ existing contact lookup error:",
            lookupError?.response?.data || lookupError?.message || lookupError,
          );
        }
      }
      teamsTarget = await this.resolveTeamsTarget(
        accessToken,
        teamsTargetSource,
        teamsTarget,
        graphDiagnostics,
      );
      
      const contactPayload: any = {};
      if (firstName !== undefined) {
        contactPayload.givenName = firstName;
      }
      if (lastName !== undefined) {
        contactPayload.surname = lastName;
      }
      if (company !== undefined) {
        contactPayload.companyName = company;
      }
      if (phone !== undefined) {
        contactPayload.businessPhones = phone ? [phone] : [];
      }

      const displayName = [firstName, lastName]
        .filter((namePart) => namePart !== undefined && namePart !== "")
        .join(" ")
        .trim();
      if (displayName) {
        contactPayload.displayName = displayName;
      }
      if (email !== undefined) {
        contactPayload.emailAddresses = email
          ? [
              {
                address: email,
                name: displayName || email,
              },
            ]
          : [];
      }
      if (belongsTo) {
        contactPayload.categories = [belongsTo];
      }
      if (this.hasTeamsTarget(teamsTarget)) {
        contactPayload.personalNotes = JSON.stringify(teamsTarget);
      }
      
      if (!Object.keys(contactPayload).length) {
        throw new HttpException(
          400,
          "At least one contact field is required to update.",
        );
      }

      const patchContact = async (targetContactId: string): Promise<void> => {
        await axios.patch(buildContactUrl(targetContactId), contactPayload, {
          headers: graphHeaders,
        });
      };

      let resolvedContactId = contactId;
      try {
        await patchContact(contactId);
      } catch (patchError: any) {
        console.error(
          "MSRepository ~ updateContact ~ patchContact error:",
          patchError?.response?.data || patchError?.message || patchError,
        );
        const isMissingGraphContact =
          axios.isAxiosError(patchError) && patchError.response?.status === 404;

        if (!isMissingGraphContact) {
          this.addGraphDiagnostic(
            graphDiagnostics,
            "update_contact.patch_contact",
            patchError,
          );
          throw patchError;
        }

        let fallbackContact: any = null;
        try {
          fallbackContact = await this.findMSContactByEmailOrPhone(
            accessToken,
            {
              email,
              phone,
            },
          );
        } catch (fallbackLookupError: any) {
          this.addGraphDiagnostic(
            graphDiagnostics,
            "update_contact.find_fallback_contact",
            fallbackLookupError,
          );
          throw fallbackLookupError;
        }

        if (!fallbackContact?.id) {
          this.addGraphDiagnostic(
            graphDiagnostics,
            "update_contact.patch_contact",
            patchError,
          );
          throw patchError;
        }

        resolvedContactId = String(fallbackContact.id);
        try {
          await patchContact(resolvedContactId);
        } catch (fallbackPatchError: any) {
          this.addGraphDiagnostic(
            graphDiagnostics,
            "update_contact.patch_fallback_contact",
            fallbackPatchError,
          );
          throw fallbackPatchError;
        }
      }

      let updatedContact: any = null;
      try {
        updatedContact = await axios.get(buildContactUrl(resolvedContactId), {
          headers: graphHeaders,
        });
      } catch (fetchUpdatedError: any) {
        this.addGraphDiagnostic(
          graphDiagnostics,
          "update_contact.get_updated_contact",
          fetchUpdatedError,
        );
        throw fetchUpdatedError;
      }
      this.addUnresolvedTeamsTargetDiagnostic(
        graphDiagnostics,
        "update_contact.resolve_teams_target",
        teamsTargetSource,
      );

      return {
        id: resolvedContactId,
        updated: true,
        requestedContactId: contactId,
        teamsTarget: this.hasTeamsTarget(teamsTarget) ? teamsTarget : null,
        teamsDiagnostics: graphDiagnostics,
        tokenDiagnostics: this.summarizeStoredMSTokenInfo(
          tokenRecord?.tokenInfo,
        ),
        contact: updatedContact?.data || null,
      };
    } catch (error: any) {
      console.error(
        "MSRepository ~ updateContact ~ error:",
        error?.response?.data || error?.message || error,
      );

      if (error instanceof HttpException) {
        throw error;
      }

      if (axios.isAxiosError(error)) {
        const status = error.response?.status || 500;

        throw new HttpException(
          status,
          `MS update contact error: ${this.summarizeGraphDiagnostics(graphDiagnostics)}`,
        );
      }

      throw new HttpException(
        500,
        error?.message || "Unexpected MS update contact error.",
      );
    }
  }

  public static async createContactLegacy(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    try {
      const accessToken = await this.getUserMSToken(userData?.userUuid);

      if (!accessToken) {
        throw new HttpException(404, "No MS access token found for user.");
      }

      const input = requestData || {};

      const firstName = String(input?.firstName || "").trim();
      const lastName = String(input?.lastName || "").trim();
      const fullName =
        `${firstName} ${lastName}`.trim() || String(input?.name || "").trim();

      const email = String(input?.email || "")
        .trim()
        .toLowerCase();
      const phone = String(input?.phone || "").trim();

      if (!email) {
        throw new HttpException(400, "email is required.");
      }

      const companyName = String(input?.company || "").trim();
      const jobTitle = String(input?.jobtitle || "").trim();

      const graphHeaders = {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      };

      const safeRequest = async (
        callback: () => Promise<any>,
      ): Promise<any | null> => {
        try {
          return await callback();
        } catch {
          return null;
        }
      };

      const buildTeamsTarget = (data: any = {}) => ({
        chatId: String(data?.chatId || "").trim(),
        teamId: String(data?.teamId || "").trim(),
        channelId: String(data?.channelId || "").trim(),
        teamsUserId: String(data?.teamsUserId || "").trim(),
        teamsUserEmail: String(data?.teamsUserEmail || "").trim(),
      });

      let teamsTarget = buildTeamsTarget(input);

      /*
            |--------------------------------------------------------------------------
            | Fetch Logged In User
            |--------------------------------------------------------------------------
            */

      const meResponse = await safeRequest(() =>
        axios.get("https://graph.microsoft.com/v1.0/me", {
          headers: graphHeaders,
        }),
      );

      const me = meResponse?.data || null;

      /*
            |--------------------------------------------------------------------------
            | Check Teams User Exists
            |--------------------------------------------------------------------------
            */

      // const teamsUserResponse = await safeRequest(() => {
      //     return axios.get(
      //         `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(email)}`,
      //         { headers: graphHeaders },
      //     );
      // },
      // );
      const targetEmail = email.replace(/'/g, "''");

      const filter = `mail eq '${targetEmail}' or userPrincipalName eq '${targetEmail}'`;

      const userSearchUrl = `https://graph.microsoft.com/v1.0/users/${email}`;


      const teamsUserResponse = await axios.get(userSearchUrl, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
          ConsistencyLevel: "eventual",
        },
      });

      const teamsUser = teamsUserResponse?.data || null;


      return teamsUser;
      /*
            |--------------------------------------------------------------------------
            | Create Teams One-To-One Chat
            |--------------------------------------------------------------------------
            */




      if (
        !teamsTarget.chatId &&
        teamsUser?.id &&
        me?.id &&
        teamsUser.id !== me.id
      ) {
        const existingChatResponse = await safeRequest(() =>
          axios.get("https://graph.microsoft.com/v1.0/me/chats?$top=200", {
            headers: graphHeaders,
          }),
        );

        const existingChats = Array.isArray(existingChatResponse?.data?.value)
          ? existingChatResponse.data.value
          : [];

        const existingChat = existingChats.find((chat: any) => {
          const members = Array.isArray(chat?.members) ? chat.members : [];

          return members.some(
            (member: any) =>
              String(member?.userId || "").trim() ===
              String(teamsUser.id || "").trim(),
          );
        });

        if (existingChat?.id) {
          teamsTarget.chatId = String(existingChat.id).trim();
        } else {
          const createChatResponse = await safeRequest(() =>
            axios.post(
              "https://graph.microsoft.com/v1.0/chats",
              {
                chatType: "oneOnOne",
                members: [
                  {
                    "@odata.type": "#microsoft.graph.aadUserConversationMember",
                    roles: ["owner"],
                    "user@odata.bind": `https://graph.microsoft.com/v1.0/users('${me.id}')`,
                  },
                  {
                    "@odata.type": "#microsoft.graph.aadUserConversationMember",
                    roles: ["owner"],
                    "user@odata.bind": `https://graph.microsoft.com/v1.0/users('${teamsUser.id}')`,
                  },
                ],
              },
              { headers: graphHeaders },
            ),
          );
          teamsTarget.chatId = String(
            createChatResponse?.data?.id || "",
          ).trim();
        }

        teamsTarget.teamsUserId = String(teamsUser?.id || "").trim();
        teamsTarget.teamsUserEmail = email;
      }

      /*
            |--------------------------------------------------------------------------
            | Contact Payload
            |--------------------------------------------------------------------------
            */

      const hasTeamsTarget = Boolean(
        teamsTarget.chatId || (teamsTarget.teamId && teamsTarget.channelId),
      );
      const contactPayload: any = {
        givenName: firstName,
        surname: lastName,
        displayName: fullName || email,
        companyName,
        jobTitle,
        ...(phone ? { businessPhones: [phone] } : {}),
        emailAddresses: [
          {
            address: email,
            name: fullName || email,
          },
        ],
        ...(hasTeamsTarget
          ? { personalNotes: JSON.stringify(teamsTarget) }
          : {}),
      };

      /*
            |--------------------------------------------------------------------------
            | Create Outlook Contact
            |--------------------------------------------------------------------------
            */

      const contactResponse = await axios.post(
        "https://graph.microsoft.com/v1.0/me/contacts",
        contactPayload,
        { headers: graphHeaders },
      );
      const contact = contactResponse?.data || {};

      /*
            |--------------------------------------------------------------------------
            | Save Teams Metadata Extension
            |--------------------------------------------------------------------------
            */

      if (hasTeamsTarget && contact?.id) {
        const extensionId = "com.mycountrymobile.crm.msteams.target";
        await safeRequest(() =>
          axios.post(
            `https://graph.microsoft.com/v1.0/me/contacts/${encodeURIComponent(String(contact.id))}/extensions`,
            {
              "@odata.type": "#microsoft.graph.openTypeExtension",

              extensionName: extensionId,

              ...teamsTarget,
            },
            { headers: graphHeaders },
          ),
        );
      }

      return {
        success: true,
        contactId: contact?.id || null,
        displayName: contact?.displayName || fullName || null,
        email,
        phone,
        teamsUserExists: Boolean(teamsUser?.id),
        teamsUserId: teamsTarget?.teamsUserId || null,
        chatCreated: Boolean(teamsTarget?.chatId),
        chatId: teamsTarget?.chatId || null,
        contact,
      };
    } catch (error: any) {
      if (axios.isAxiosError(error)) {
        const status = error.response?.status || 500;

        const errorData = error.response?.data || error.message;

        const graphErrorCode = String(error.response?.data?.error?.code || "");

        if (status === 403 && graphErrorCode === "ErrorAccessDenied") {
          throw new HttpException(
            403,
            "MS Graph access denied. Required scopes: Contacts.ReadWrite, Chat.ReadWrite, User.ReadBasic.All. Reconnect integration and retry.",
          );
        }

        throw new HttpException(
          status,
          `MS create contact error: ${JSON.stringify(errorData)}`,
        );
      }

      throw new HttpException(
        500,
        error?.message || "Unexpected MS create contact error.",
      );
    }
  }

  public static async deleteContact(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const contactId = String(
      requestData?.crmContactId ??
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

    const accessToken = await this.getUserMSToken(
      userData?.userUuid,
      requestData,
    );
    if (!accessToken) {
      throw new HttpException(404, "No MS access token found for user.");
    }

    try {
      await axios.delete(
        `https://graph.microsoft.com/v1.0/me/contacts/${encodeURIComponent(contactId)}`,
        {
          headers: this.getGraphHeaders(accessToken),
        },
      );

      return {
        id: contactId,
        deleted: true,
      };
    } catch (error: any) {
      console.error(
        "MSRepository ~ deleteContact ~ error:",
        error?.response?.data || error?.message || error,
      );
      if (axios.isAxiosError(error)) {
        const status = error.response?.status || 500;
        const errorData = error.response?.data || error.message;
        throw new HttpException(
          status,
          `MS delete contact error: ${JSON.stringify(errorData)}`,
        );
      }
      throw new HttpException(
        500,
        error?.message || "Unexpected MS delete contact error.",
      );
    }
  }

  public static async webhook(requestData: any, queryData?: any): Promise<any> {
    try {
      const token =
        queryData?.validationToken || requestData?.value[0]?.clientState;
      if (!Object.keys(requestData).length && token) {
        return token;
      }
      const [userId, companyId] = token.split("_");
      const accessToken: any = await this.getUserMSToken(userId);
      const notification = requestData?.value[0];


      const contactId = notification.resourceData.id;
      const resource = notification.resource;

      // Users/4bbc4d20b577d5c6/Contacts/{id}

      const graphUrl = `https://graph.microsoft.com/v1.0/${resource}`;

      const contactRes =
        notification?.changeType != "deleted"
          ? await axios.get(graphUrl, {
              headers: this.getGraphHeaders(accessToken),
            })
          : { data: { id: notification?.resourceData?.id } };

      const account = await CrmTokenModel.findOne({
        userId: userId,
        companyId: companyId,
        type: this.TYPE,
      });

      const msSettings = await CRMModel.findOne(
        {
          companyId: account?.companyId,
          createdById: account?.userId,
          type: "MS_TEAMS",
        },
        { settings: 1 },
        { lean: true },
      );

      return {
        success: true,
        contact: contactRes?.data,
        account,
        subscriptionType: notification?.changeType,
        belongsTo: this.TYPE,
        settings: msSettings?.settings || null,
      };
    } catch (err: any) {
      console.error(
        "MSRepository ~ webhook ~ error:",
        err?.response?.data || err?.message || err,
      );
      throw new HttpException(
        500,
        "Unexpected error occurred while processing MS webhook.",
      );
    }
  }

  public static async createCallLog(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const tokenRecord = await this.getUserMSTokenRecord(
      userData?.userUuid,
      requestData,
    );
    const accessToken = tokenRecord?.accessToken;
    if (!accessToken) {
      throw new HttpException(404, "No MS access token found for user.");
    }

    const callData = requestData?.callData || requestData || {};
    const phone = String(
      callData?.phone || callData?.value || callData?.phoneNumber || "",
    ).trim();
    if (!phone) {
      throw new HttpException(400, "phone is required in requestData.");
    }

    const graphDiagnostics: any[] = [];
    const direction = String(callData?.direction || "Outbound").trim();
    const status = String(callData?.status || "UNKNOWN").trim();
    const callTime = String(callData?.time || new Date().toISOString()).trim();
    const didNumber = String(callData?.didNumber || "").trim();
    const duration = Number(callData?.billsec ?? callData?.duration ?? 0);

    const normalizePhone = (value: string): string =>
      String(value || "")
        .replace(/[^0-9]/g, "")
        .trim();
    const isPhoneMatch = (left: string, right: string): boolean => {
      const a = normalizePhone(left);
      const b = normalizePhone(right);
      return Boolean(a && b && (a === b || a.endsWith(b) || b.endsWith(a)));
    };
    const readTarget = (
      source: any,
    ): { chatId: string; teamId: string; channelId: string } => {
      const read = (obj: any, keys: string[]): string => {
        if (!obj || typeof obj !== "object") {
          return "";
        }
        for (const key of keys) {
          const value = String(obj?.[key] || "").trim();
          if (value) {
            return value;
          }
        }
        return "";
      };

      const direct = {
        chatId: read(source, ["chatId", "chatID", "chat_id"]),
        teamId: read(source, ["teamId", "teamID", "team_id"]),
        channelId: read(source, ["channelId", "channelID", "channel_id"]),
      };
      if (direct.chatId || direct.teamId || direct.channelId) {
        return direct;
      }

      if (
        source &&
        typeof source === "object" &&
        source.additionalData &&
        typeof source.additionalData === "object"
      ) {
        return {
          chatId: read(source.additionalData, ["chatId", "chatID", "chat_id"]),
          teamId: read(source.additionalData, ["teamId", "teamID", "team_id"]),
          channelId: read(source.additionalData, [
            "channelId",
            "channelID",
            "channel_id",
          ]),
        };
      }

      return { chatId: "", teamId: "", channelId: "" };
    };

    let matchedContact: any = null;
    let nextUrl =
      "https://graph.microsoft.com/v1.0/me/contacts" +
      "?$top=200" +
      "&$select=id,displayName,mobilePhone,businessPhones,homePhones,emailAddresses,personalNotes";
    while (nextUrl && !matchedContact) {
      const response = await axios.get(nextUrl, {
        headers: this.getGraphHeaders(accessToken),
      });

      const contacts = Array.isArray(response?.data?.value)
        ? response.data.value
        : [];

      matchedContact =
        contacts.find((contact: any) => {
          const contactPhones: string[] = [
            String(contact?.mobilePhone || "").trim(),
            ...(Array.isArray(contact?.businessPhones)
              ? contact.businessPhones
              : []
            ).map((item: any) => String(item || "").trim()),
            ...(Array.isArray(contact?.homePhones)
              ? contact.homePhones
              : []
            ).map((item: any) => String(item || "").trim()),
          ].filter(Boolean);

          return contactPhones.some((contactPhone) =>
            isPhoneMatch(contactPhone, phone),
          );
        }) || null;

      nextUrl = String(response?.data?.["@odata.nextLink"] || "").trim();
    }

    let contactTarget = readTarget(matchedContact);
    
    if (
      matchedContact &&
      !contactTarget.chatId &&
      (!contactTarget.teamId || !contactTarget.channelId)
    ) {
      const notes = String(matchedContact?.personalNotes || "").trim();
      if (notes) {
        try {
          const parsed = JSON.parse(notes);
          const target = readTarget(parsed);
          if (target.chatId || (target.teamId && target.channelId)) {
            contactTarget = target;
          }
        } catch (error: any) {
          console.error(
            "MSRepository ~ createCallLog ~ personalNotes parse error:",
            error?.message || error,
          );
          const chatMatch = notes.match(/chat[_\s-]*id\s*[:=]\s*([^\s,;]+)/i);
          const teamMatch = notes.match(/team[_\s-]*id\s*[:=]\s*([^\s,;]+)/i);
          const channelMatch = notes.match(
            /channel[_\s-]*id\s*[:=]\s*([^\s,;]+)/i,
          );
          contactTarget = {
            chatId: String(chatMatch?.[1] || "").trim(),
            teamId: String(teamMatch?.[1] || "").trim(),
            channelId: String(channelMatch?.[1] || "").trim(),
          };
        }
      }
    }

    if (
      matchedContact &&
      !contactTarget.chatId &&
      (!contactTarget.teamId || !contactTarget.channelId)
    ) {
      const teamsTargetSource = {
        ...matchedContact,
        teamsUserEmail:
          callData?.teamsUserEmail ||
          requestData?.teamsUserEmail ||
          callData?.teams_user_email ||
          requestData?.teams_user_email ||
          "",
        teamsUserId:
          callData?.teamsUserId ||
          requestData?.teamsUserId ||
          callData?.teams_user_id ||
          requestData?.teams_user_id ||
          "",
        teamsTenantId:
          callData?.teamsTenantId ||
          requestData?.teamsTenantId ||
          callData?.teams_tenant_id ||
          requestData?.teams_tenant_id ||
          "",
        teamsUserRole:
          callData?.teamsUserRole ||
          requestData?.teamsUserRole ||
          callData?.teams_user_role ||
          requestData?.teams_user_role ||
          "",
      };
      
      contactTarget = await this.resolveTeamsTarget(
        accessToken,
        teamsTargetSource,
        contactTarget,
        graphDiagnostics,
      );
    }

    const chatId = String(
      contactTarget.chatId || callData?.chatId || requestData?.chatId || "",
    ).trim();
    const teamId = String(
      contactTarget.teamId || callData?.teamId || requestData?.teamId || "",
    ).trim();
    const channelId = String(
      contactTarget.channelId ||
        callData?.channelId ||
        requestData?.channelId ||
        "",
    ).trim();
    
    const messageContent =
      `Call Log\n` +
      `Status: ${status}\n` +
      `Direction: ${direction}\n` +
      `Phone: ${phone}\n` +
      `DID Number: ${didNumber}\n` +
      `Extension: ${callData?.extension || ""}\n` +
      `Duration: ${Number.isFinite(duration) ? duration : 0}\n` +
      `Time: ${callTime}\n` +
      `Call UUID: ${callData?.callID || ""}\n` +
      `SIP Call ID: ${callData?.sipcallID || ""}`;

    if (!chatId && (!teamId || !channelId)) {
      throw new HttpException(
        400,
        `No Teams chat or channel target found for MS call log. ${this.summarizeGraphDiagnostics(graphDiagnostics)}`,
      );
    }

    const payload = {
      body: {
        contentType: "text",
        content: messageContent,
      },
    };

    try {
      const url = chatId
        ? `https://graph.microsoft.com/v1.0/chats/${encodeURIComponent(chatId)}/messages`
        : `https://graph.microsoft.com/v1.0/teams/${encodeURIComponent(teamId)}/channels/${encodeURIComponent(channelId)}/messages`;

      const response = await axios.post(url, payload, {
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json",
        },
      });

      const result = {
        logged: true,
        target_type: chatId ? "chat" : "channel",
        target_id: chatId || `${teamId}/${channelId}`,
        contact_id: matchedContact?.id || null,
        message_id: response?.data?.id || null,
        message: response?.data || null,
      };

      return result;
    } catch (error: any) {
      console.error(
        "MSRepository ~ createCallLog ~ error:",
        error?.response?.data || error?.message || error,
      );
      if (axios.isAxiosError(error)) {
        const statusCode = error.response?.status || 500;
        this.addGraphDiagnostic(
          graphDiagnostics,
          chatId
            ? "create_call_log.send_chat_message"
            : "create_call_log.send_channel_message",
          error,
        );
        throw new HttpException(
          statusCode,
          `MS create call log error: ${this.summarizeGraphDiagnostics(graphDiagnostics)}`,
        );
      }

      throw new HttpException(
        500,
        error?.message || "Unexpected MS create call log error.",
      );
    }
  }

  public static async getCallLogs(
    requestData: any,
    userData: IUser,
  ): Promise<any> {
    const accessToken = await this.getUserMSToken(
      userData?.userUuid,
      requestData,
    );
    if (!accessToken) {
      throw new HttpException(404, "No MS access token found for user.");
    }

    const phoneNumber = String(
      requestData?.phoneNumber || requestData?.phone || "",
    ).trim();
    const limit = Math.max(1, Math.min(Number(requestData?.limit) || 25, 100));
    const chatId = String(requestData?.chatId || "").trim();

    if (!chatId) {
      throw new HttpException(
        400,
        "chatId is required to fetch MS Teams call logs from chat messages.",
      );
    }

    try {
      const response = await axios.get(
        `https://graph.microsoft.com/v1.0/chats/${encodeURIComponent(chatId)}/messages?$top=${limit}`,
        {
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json",
          },
        },
      );

      const messages = Array.isArray(response?.data?.value)
        ? response.data.value
        : [];
      const filtered = phoneNumber
        ? messages.filter((msg: any) =>
            String(msg?.body?.content || "")
              .toLowerCase()
              .includes(phoneNumber.toLowerCase()),
          )
        : messages;

      return {
        total: filtered.length,
        chatId,
        messages: filtered,
      };
    } catch (error: any) {
      console.error(
        "MSRepository ~ getCallLogs ~ error:",
        error?.response?.data || error?.message || error,
      );
      if (axios.isAxiosError(error)) {
        const statusCode = error.response?.status || 500;
        const errorData = error.response?.data || error.message;
        throw new HttpException(
          statusCode,
          `MS get call logs error: ${JSON.stringify(errorData)}`,
        );
      }

      throw new HttpException(
        500,
        error?.message || "Unexpected MS get call logs error.",
      );
    }
  }

  public static async isConnected(userData: IUser): Promise<any> {
    const settings = await CRMModel.findOne({
      createdById: userData?.userUuid,
      type: this.TYPE,
    });

    return settings?.settings;
  }

  public static async disconnect(userData: IUser): Promise<any> {
    const { companyUuid, userUuid } = userData;
    const type = this.TYPE;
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
      await CRMModel.findOne({
        createdById: userData?.userUuid,
        type: this.TYPE,
      });
      return "App disconnected successfully";
    } catch (err: any) {
      console.error(
        "MSRepository ~ disconnect ~ error:",
        err?.response?.data || err?.message || err,
      );
      throw new HttpException(500, "Unexpected error occurred.");
    }
  }

  public static async getUserMSTokenRecord(
    userId: string,
    requestData: any = {},
  ): Promise<any | null> {
    const tokenRecord = await CrmTokenModel.findOne({
      userId,
      type: this.TYPE,
    });

    if (!tokenRecord) {
      return null;
    }

    const now = new Date();
    if (!tokenRecord.expiredAt || new Date(tokenRecord.expiredAt) > now) {
      return tokenRecord;
    }

    if (!tokenRecord.refreshToken) {
      return tokenRecord;
    }

    const msCredentials = this.getMSTeamsCredentials(requestData);
    if (
      !msCredentials.clientId ||
      !msCredentials.clientSecret ||
      !msCredentials.redirectUri
    ) {
      return tokenRecord;
    }

    try {
      const authorityUrl = msCredentials.authority;
      const refreshPayload = QueryString.stringify({
        grant_type: "refresh_token",
        client_id: msCredentials.clientId,
        client_secret: msCredentials.clientSecret,
        refresh_token: tokenRecord.refreshToken,
        redirect_uri: msCredentials.redirectUri,
      });


      const refreshResponse = await axios.post(
        `${authorityUrl}/oauth2/v2.0/token`,
        refreshPayload,
        {
          headers: {
            "Content-Type": "application/x-www-form-urlencoded",
          },
        },
      );

      const refreshedToken = refreshResponse.data?.access_token;
      if (!refreshedToken) {
        return tokenRecord.accessToken;
      }

      tokenRecord.accessToken = refreshedToken;
      if (refreshResponse.data?.refresh_token) {
        tokenRecord.refreshToken = refreshResponse.data.refresh_token;
      }
      if (
        typeof refreshResponse.data?.expires_in === "number" &&
        refreshResponse.data.expires_in > 0
      ) {
        tokenRecord.expiredAt = new Date(
          Date.now() + refreshResponse.data.expires_in * 1000,
        );
      }

      await tokenRecord.save();
      return tokenRecord;
    } catch (error: any) {
      console.error(
        "MSRepository ~ getUserMSToken ~ refresh error:",
        error?.response?.data || error?.message || error,
      );
      return tokenRecord;
    }
  }

  public static async getUserMSToken(
    userId: string,
    requestData: any = {},
  ): Promise<string | null> {
    const tokenRecord = await this.getUserMSTokenRecord(userId, requestData);
    return tokenRecord?.accessToken || null;
  }

  public static async setupHook(
    userData: IUser,
    accessToken?: string,
  ): Promise<string | any> {
    if (!accessToken) {
      const accessTokenFromDb = await this.getUserMSToken(userData?.userUuid);
      accessToken = accessTokenFromDb!;
      if (!accessTokenFromDb) {
        throw new HttpException(
          404,
          "No MS access token found for webhook setup.",
        );
      }
    }
    const validationSecret = `${userData.userUuid}_${userData.companyUuid}`;
    const baseUrl =
      secret.NODE_ENV == "development"
        ? "https://api-qa.mycountrymobile.com"
        : "https://beta-ucaas-api.mycountrymobile.com";
    const notificationUrl = `${baseUrl}/api/crm/ms_teams/outlook/webhook`;



    try {
      // const response = await axios.post(
      //     "https://graph.microsoft.com/v1.0/subscriptions",
      //     {
      //         changeType: "created,updated,deleted",
      //         notificationUrl,
      //         resource: "me/contacts",
      //         expirationDateTime: new Date(Date.now() + 2 * 24 * 60 * 60 * 1000
      //         ).toISOString(),
      //         clientState: "40009de798be"
      //     },
      //     {
      //         headers: {
      //             Authorization: `Bearer ${accessToken}`,
      //             "Content-Type": "application/json",
      //         },
      //     },
      // );

      const response = await fetch(
        "https://graph.microsoft.com/v1.0/subscriptions",
        {
          method: "POST",
          headers: this.getGraphHeaders(accessToken),
          body: JSON.stringify({
            changeType: "created,updated,deleted",
            notificationUrl,
            resource: "me/contacts",
            expirationDateTime: new Date(
              Date.now() + 2 * 24 * 60 * 60 * 1000,
            ).toISOString(),
            clientState: validationSecret,
          }),
        },
      );

      const data = await response.json();

      if (!response.ok || data?.error) {
        throw new HttpException(
          response.status || 500,
          `MS setup hook error: ${JSON.stringify(data?.error || data)}`,
        );
      }

      return data;
    } catch (error: any) {
      console.error(
        "MSRepository ~ setupHook ~ error:",
        error?.response?.data || error?.message || error,
      );

      if (error instanceof HttpException) {
        throw error;
      }

      if (axios.isAxiosError(error)) {
        throw new HttpException(
          error.response?.status || 500,
          `MS setup hook error: ${JSON.stringify(error.response?.data || error.message)}`,
        );
      }
      throw new HttpException(
        500,
        error?.message || "Unexpected MS setup hook error.",
      );
    }
  }
}
