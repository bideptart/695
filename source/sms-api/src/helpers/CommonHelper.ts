import moment from "moment";
import secret from "@/config/secret";
import { count } from "sms-length";
import AIUser from "@/models/sqlModels/AiUser";
import { AIApiError, AIApiService } from "@/services/AIApiService";
import { RequestWithUser } from "@/RequestWithUser";
import OmaniChannel from "@/models/sqlModels/OmniChannel";
import User from "@/models/sqlModels/User";
import Company from "@/models/sqlModels/Company";
import os from "os";
import axios from "axios";
import https from "https";

export default class CommonHelper {
  // Check if a character is part of the GSM-7 charset
  public static gsm7Chars =
    "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ`abcdefghijklmnopqrstuvwxyzäöñüà";
  public static gsm7ExtChars = "^{}\\[~]|€";

  public static async sanitizePhoneNumber(fetchPhoneNumber: string, fetchPrefix: any = "") {
    if (fetchPhoneNumber !== undefined && fetchPhoneNumber !== "") {
      const regexCode = /^(?:[0-9] ?){10,13}[0-9]$/;

      let phoneNumber: any = fetchPhoneNumber.replace(/[^0-9]/g, "").trim();
      phoneNumber = (phoneNumber * 1).toString();

      let response: any = {};
      if (phoneNumber.match(regexCode) !== null) {
        response = { phoneNumber: phoneNumber, message: "Valid" };
      } else {
        response = { phoneNumber: phoneNumber, message: "Invalid" };
      }
      return response;
    }
  }

  static async generateUniqueTimeString() {
    const currentTime = moment().unix();
    const randomPart = Math.floor(Math.random() * 90) + 10;
    return `${randomPart.toString()}${currentTime.toString()}`;
  }

  static async ensurePlusPrefix(input: string) {
    if (!input?.startsWith("+")) {
      input = "+" + input;
    }
    return input;
  }

  static async removePlusPrefix(input: string) {
    return input?.startsWith("+") ? input.substring(1) : input;
  }

  public static async isGsm7(text: string) {
    for (const element of text) {
      const char = element;
      if (!this.gsm7Chars.includes(char) && !this.gsm7ExtChars.includes(char)) {
        return false; // Not GSM-7
      }
    }
    return true;
  }

  public static addPlusIfNotExist(number: string) {
    if (typeof number !== "string") return "";

    let cleaned = number.trim().replace(/[^\d+]/g, "");
    cleaned = cleaned.startsWith("+") ? cleaned : `+${cleaned}`;
    return cleaned;
  }

  public static async calculateSegments(message: string) {
    let segmentObj = count(message);
    return {
      encoding: segmentObj?.encoding,
      // characters: segmentObj?.characterPerMessage,
      segmentSize: segmentObj?.characterPerMessage,
      segments: segmentObj?.messages,
    };
  }

  public static escapeRegex(str: string) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); // escape all regex special chars
  }

  public static async getToken(company_uuid: string): Promise<any> {
    try {
      const aiUser = await AIUser.findOne({
        where: { company_uuid: company_uuid },
      });
      if (!aiUser) {
        throw new Error(`AI user not found`);
      }

      const payload = {
        key: aiUser?.api_key,
      };

      try {
        const getToken = await AIApiService.callAIProcess("/api/key/token", payload);

        return getToken;
      } catch (error: any) {
        if (error instanceof AIApiError) {
          console.log(
            `When key add Internal server error message: ${error?.message}`,
            `When key add Internal server error service: ${error?.service}`,
          );
        } else {
          console.log(`When key add Internal server error: ${error?.message}`);
        }
      }
    } catch (error: any) {
      return new Error(error.message || "AI error for add API Key");
    }
  }

  public static async sendAiGeneratedResponse(sms: any) {
    try {
      const getToNumberData: any = await CommonHelper.getOmniToNumberData(sms?.from);

      sms = {
        ...sms,
        to_tenant_uuid: getToNumberData?.tenant_uuid,
        to_user_uuid: getToNumberData?.user_uuid,
        token: getToNumberData?.token,
        number_app_id: getToNumberData?.number_app_id,
        tenant_uuid: getToNumberData?.tenant_uuid,
        user_uuid: getToNumberData?.user_uuid,
      };

      return sms;
    } catch (error: any) {
      console.log(`Omni channel AI generation error: ${error?.message}`);
    }
  }

  public static async getOmniInboundSmsData(decodedData: any): Promise<any> {
    let fromDidNumber: any;
    if (decodedData.omniChannelType === "facebook" || decodedData.omniChannelType === "instagram") {
      fromDidNumber = decodedData?.entry?.[0]?.id; //Facebook Page ID
    }

    if (decodedData.omniChannelType === "whatsapp") {
      fromDidNumber = `${CommonHelper.sanitizePhoneNumber(decodedData?.entry?.[0]?.changes?.[0]?.value?.metadata?.display_phone_number)}`;
    }

    const getOmniChannelDetails = await OmaniChannel.findOne({
      attributes: [
        "uuid",
        "company_uuid",
        "token",
        "type",
        "number_app_id",
        "channel_members",
        "user_uuid",
        "created_at",
      ],
      where: { omni_number: fromDidNumber },
    });
    if (!getOmniChannelDetails) {
      throw new Error("Omni details not found");
    }

    const userUuid = getOmniChannelDetails?.user_uuid ?? undefined;

    let getUsersByExtensions: any[] = [];
    let getUser: any = await User.findOne({
      attributes: [
        "uuid",
        "company_uuid",
        "site_uuid",
        "first_name",
        "last_name",
        "email",
        "phone",
        "caller_id",
        "extension",
        "role",
        "role_uuid",
        "profile",
        "notification_settings",
        "status",
        "socket_status",
        "holiday_start_date",
        "holiday_end_date",
        "created_at",
      ],
      where: { uuid: userUuid },
    });

    if (getUser) {
      const companyUuid = getOmniChannelDetails?.company_uuid ?? undefined;
      const getCompany = await Company.findOne({
        attributes: ["db_name"],
        where: { uuid: companyUuid },
        paranoid: false,
      });
      const domain = getCompany?.db_name
        .replace("mcm_", "")
        .concat(process.env.DOMAIN_SUFFIX ?? "")
        .replace("@", ".");
      getUser = {
        ...getUser.dataValues,
        name: `${getUser?.first_name} ${getUser?.last_name}`,
        domain: domain,
        settings: getUser?.notification_settings,
      };

      getUsersByExtensions.push({
        uuid: getUser?.uuid,
        company_uuid: getUser?.company_uuid,
        site_uuid: getUser?.site_uuid,
        domain: domain,
        extension: getUser?.extension,
      });
    }

    return {
      getOmniChannelDetails,
      getUser,
      getUsersByExtensions,
    };
  }

  public static async getOmniToNumberData(number: string): Promise<object> {
    const getOmniChannelDetails = await OmaniChannel.findOne({
      where: { omni_number: number },
    });

    if (!getOmniChannelDetails) {
      return { tenant_uuid: "", user_uuid: "", token: "", number_app_id: "" };
    }

    if (getOmniChannelDetails?.user_uuid) {
      let getUserDetails = await User.findOne({
        where: { uuid: getOmniChannelDetails?.user_uuid },
      });

      return {
        tenant_uuid: getUserDetails?.company_uuid,
        user_uuid: getUserDetails?.uuid,
        user_name: `${getUserDetails?.first_name} ${getUserDetails?.last_name}`,
        user_profile: getUserDetails?.profile,
        token: getOmniChannelDetails?.token,
        number_app_id: getOmniChannelDetails?.number_app_id,
      };
    }

    return { tenant_uuid: "", user_uuid: "", token: "", number_app_id: "" };
  }

  public static async getClientIp(req: any): Promise<string> {
    const xForwardedFor = req.headers["x-forwarded-for"];
    let ip = "";

    if (typeof xForwardedFor === "string") {
      ip = xForwardedFor.split(",")[0];
    } else if (Array.isArray(xForwardedFor)) {
      ip = xForwardedFor[0];
    } else {
      ip = req.socket.remoteAddress ?? "";
    }

    /* Remove IPv6 prefix if present */
    ip = ip.replace(/^::ffff:/, "");
    if (ip === "::1") {
      ip = "127.0.0.1";
    }
    return ip;
  }

  public static async generateCampaignCode(length = 7) {
    const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
    let out = "";
    for (let i = 0; i < length; i++) {
      out += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return out;
  }

  public static getServerIp = () => {
    const nets = os.networkInterfaces();

    // console.log("network interfaces", nets);
    for (const name of Object.keys(nets)) {
      for (const net of nets[name] || []) {
        if (net.family === "IPv4" && !net.internal) {
          return net.address;
        }
      }
    }
    return null;
  };

  static async sendOtp(to: string, message: string): Promise<object | undefined> {
    const apiToken = secret.SMS_API_TOKEN;
    const messageText = message;
    const destinationAddress = await CommonHelper.removePlusPrefix(to);
    const sourceAddress = await CommonHelper.removePlusPrefix(secret.SMS_SOURCE_ADDRESS);
    const callBackUrl = secret.SMS_CALLBACK_URL || "";
    const userReferenceId = "OTP-" + Date.now();

    console.log("Sending OTP to:", callBackUrl, destinationAddress, messageText);

    const url = secret.SMS_OTP_API_URL || "https://smsapi.mycountrymobile.com/SendSmsV2";

    try {
      const response = await axios.get<any>(url, {
        params: {
          apiToken,
          messageType: 1,
          messageEncoding: 1,
          destinationAddress,
          sourceAddress,
          messageText,
          callBackUrl,
          userReferenceId,
        },
        // Force IPv4
        httpsAgent: new https.Agent({ family: 4, keepAlive: true }),
      });

      console.log("SMS API response:", response.data);
      return response.data;
    } catch (error: any) {
      console.error("Error sending OTP:", error);
    }
  }

  public static async checkGoodAndBadWord(requestData: any): Promise<any> {
    try {
      const { text } = requestData;
      const filter = require("leo-profanity");
      filter.loadDictionary("en");
      console.log("SmsRepository ~ checkGoodAndBadWord:", filter.check(text));

      const isBadWord = filter.check(text);
      if (isBadWord) {
        const cleaned = filter.clean(text);
        return { badWord: true, text: cleaned };
      }
      return { badWord: false, text: null };
    } catch (error: any) {
      console.error("Error checkGoodAndBadWord:", error);
    }
  }
}
